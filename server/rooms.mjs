import { randomInt, randomUUID } from 'node:crypto';
import { getCorrectIndices } from './schemas.mjs';
import { SpeedRushEngine } from './modes/speedRush.mjs';
import { MysteryQuestEngine } from './modes/mysteryQuest.mjs';
import { SurvivalArenaEngine } from './modes/survivalArena.mjs';
import { TeamClashEngine } from './modes/teamClash.mjs';
import { localStore } from './db.mjs';
import { syncUserProgressionToPostgres } from './postgres.mjs';
import { normalizeAntiCheatConfig, buildShuffledQuestions, getPlayerOptionOrder, computeMatchSeal } from './antiCheat.mjs';
import { logger } from './logger.mjs';

const PIN_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const ACHIEVEMENT_CATALOG = [
  { id: 'first-game', title: 'First Flight', description: 'Complete your first multiplayer match.', badgeIcon: '🚀', xpReward: 50 },
  { id: 'five-games', title: 'Arena Regular', description: 'Complete five multiplayer matches.', badgeIcon: '🎮', xpReward: 100 },
  { id: 'first-win', title: 'Victory Lap', description: 'Win your first multiplayer match.', badgeIcon: '🏆', xpReward: 75 },
  { id: 'speed-champion', title: 'Speed Champion', description: 'Win a Speed Rush match.', badgeIcon: '⚡', xpReward: 100 },
  { id: 'team-player', title: 'Team Player', description: 'Complete a Team Clash match.', badgeIcon: '🤝', xpReward: 75 },
];

function ensureAchievementCatalog(dbData) {
  if (!Array.isArray(dbData.achievements)) dbData.achievements = [];
  for (const achievement of ACHIEVEMENT_CATALOG) {
    if (!dbData.achievements.some((item) => item.id === achievement.id)) dbData.achievements.push(achievement);
  }
  if (!Array.isArray(dbData.userAchievements)) dbData.userAchievements = [];
}

function unlockAchievement(dbData, userId, achievementId, unlockedAt) {
  if (!userId || dbData.userAchievements.some((item) => item.userId === userId && item.achievementId === achievementId)) return false;
  dbData.userAchievements.push({ id: randomUUID(), userId, achievementId, unlockedAt });
  const achievement = dbData.achievements.find((item) => item.id === achievementId);
  const profile = (dbData.userProfiles || []).find((item) => item.userId === userId);
  if (achievement?.xpReward && profile) {
    profile.xp = (profile.xp || 0) + achievement.xpReward;
    profile.level = Math.floor(profile.xp / 250) + 1;
  }
  return true;
}

export function updateDailyStreak(profile, now) {
  const date = now.toISOString().slice(0, 10);
  if (profile.lastActivityDate === date) return;
  const previous = profile.lastActivityDate ? new Date(`${profile.lastActivityDate}T00:00:00.000Z`) : null;
  const current = new Date(`${date}T00:00:00.000Z`);
  const daysSincePrevious = previous ? Math.round((current.getTime() - previous.getTime()) / 86400000) : Infinity;
  profile.currentStreak = daysSincePrevious === 1 ? (profile.currentStreak || 0) + 1 : 1;
  profile.highestStreak = Math.max(profile.highestStreak || 0, profile.currentStreak);
  profile.lastActivityDate = date;
}

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map(); // code -> room
    // Prune stale/completed rooms & abandoned disconnected lobby players every 5 minutes
    this.cleanupInterval = setInterval(() => this.pruneStaleRooms(), 5 * 60 * 1000);
    if (typeof this.cleanupInterval.unref === 'function') this.cleanupInterval.unref();
  }

  generatePin() {
    for (let i = 0; i < 200; i += 1) {
      const candidate = String(randomInt(0, 10000)).padStart(4, '0');
      if (!this.rooms.has(candidate)) return candidate;
    }
    for (let n = 0; n < 10000; n += 1) {
      const candidate = String(n).padStart(4, '0');
      if (!this.rooms.has(candidate)) return candidate;
    }
    throw new Error('All 4-digit room PINs are currently active.');
  }

  createRoom({ quiz, mode, maxPlayers, hostName, hostAvatar, modeSettings, antiCheatMode, randomizeQuestions, randomizeOptions, smartBoardMode = true, displayMode = 'smartboard_only', progressionMode = 'manual', autoAdvanceDelayMs = 10000 }) {
    let code = this.generatePin();
    let attempts = 0;
    while (this.rooms.has(code) && attempts < 20) {
      code = this.generatePin();
      attempts += 1;
    }
    if (this.rooms.has(code)) {
      throw new Error('Could not allocate a unique 4-digit room PIN. Please try again.');
    }

    const hostToken = randomUUID();
    const ac = normalizeAntiCheatConfig({ antiCheatMode, randomizeQuestions, randomizeOptions });
    const preparedQuestions = buildShuffledQuestions(code, quiz.questions, ac.randomizeQuestions);
    const room = {
      code,
      quiz: {
        id: quiz.id,
        title: quiz.title,
        questions: preparedQuestions,
      },
      mode,
      maxPlayers,
      hostName,
      hostAvatar: hostAvatar || 'dr-evelyn',
      hostToken,
      hostSocketId: null,
      modeSettings: modeSettings || {},
      antiCheatMode: ac.antiCheatMode,
      settingsLocked: ac.settingsLocked,
      randomizeOptions: ac.randomizeOptions,
      randomizeQuestions: ac.randomizeQuestions,
      isLocked: false,
      smartBoardMode: smartBoardMode !== false,
      displayMode: ['smartboard_only', 'player_and_smartboard', 'smartboard_question_private_options'].includes(displayMode) ? displayMode : 'smartboard_only',
      progressionMode: progressionMode === 'auto' ? 'auto' : 'manual',
      autoAdvanceDelayMs: Math.max(2000, Math.min(30000, Number(autoAdvanceDelayMs) || 10000)),
      autoAdvanceAt: null,
      autoAdvanceTimer: null,
      resultsStage: null,
      resultsStageEndsAt: null,
      previousRanks: new Map(),
      podiumStage: 0,
      podiumAuto: false,
      podiumTimer: null,
      withIntro: false,
      introTimer: null,
      introStartedAt: null,
      introEndsAt: null,
      previewStartedAt: null,
      previewEndsAt: null,
      cheatAlerts: [],
      lastCheatByPlayer: new Map(),
      kickedIds: new Set(),
      kickedDeviceIds: new Set(),
      questionStats: {},
      securityFlagCount: 0,
      seenNonces: new Set(),
      matchSeal: null,
      players: new Map(), // playerId -> player
      spectators: new Set(), // socket.id
      mutedPlayers: new Set(),
      status: 'lobby', // 'lobby' | 'active' | 'paused' | 'results' | 'completed'
      questionIndex: 0,
      currentQuestionStartedAt: null,
      deadlineAt: null,
      answers: {}, // playerId -> answer object
      hintsUsed: {}, // playerId -> boolean
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      matchRound: 1,
      persisted: false,
      timer: null,
      engine: null,
    };

    // Instantiate appropriate game mode engine
    switch (mode) {
      case 'mystery':
        room.engine = new MysteryQuestEngine(room);
        break;
      case 'survival':
        room.engine = new SurvivalArenaEngine(room);
        break;
      case 'team':
        room.engine = new TeamClashEngine(room);
        break;
      case 'speed':
      default:
        room.engine = new SpeedRushEngine(room);
        break;
    }

    this.rooms.set(code, room);
    return room;
  }

  getRoom(rawCode) {
    if (!rawCode) return null;
    return this.rooms.get(String(rawCode).trim().toUpperCase()) || null;
  }

  publicQuestion(room) {
    const question = room.quiz.questions[room.questionIndex];
    if (!question) return null;
    const active = room.status === 'active' || room.status === 'paused';
    const revealed = room.status === 'results';

    const qType = question.type || 'mcq';
    const stat = room.questionStats?.[question.id] || null;
    const optionCounts = revealed && (qType === 'mcq' || qType === 'poll')
      ? (question.options || []).map((_, idx) =>
          Object.values(room.answers || {}).filter((a) => a && a.answerIndex === idx).length
        )
      : null;
    const responseBreakdown = revealed && stat?.responses
      ? Object.entries(stat.responses)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 20)
          .map(([label, count]) => ({ label, count }))
      : null;

    return {
      id: question.id,
      type: qType,
      prompt: question.prompt,
      options: (room.randomizeOptions && (qType === 'mcq' || qType === 'ordering'))
        ? []
        : (question.options || []).map((text, index) => ({
            id: `${question.id}:${index}`,
            text,
          })),
      optionsRandomized: Boolean(room.randomizeOptions && (qType === 'mcq' || qType === 'ordering')),
      optionCount: (question.options || []).length,
      durationMs: question.timeLimit * 1000,
      points: 100,
      deadlineAt: active ? room.deadlineAt : null,
      hintsAvailable: (question.hints || []).length,
      ...(qType === 'slider' ? {
        sliderMin: Number.isFinite(question.sliderMin) ? question.sliderMin : 0,
        sliderMax: Number.isFinite(question.sliderMax) ? question.sliderMax : 100,
        sliderTolerance: Number.isFinite(question.sliderTolerance) ? question.sliderTolerance : 5,
      } : {}),
      ...(question.mediaUrl
        ? {
            mediaType: question.mediaType || 'image',
            mediaUrl: question.mediaUrl,
          }
        : {}),
      // Answers and explanations are strictly withheld until revealed in results
      ...(revealed ? {
        correctIndex: getCorrectIndices(question)[0],
        correctIndices: getCorrectIndices(question),
        explanation: question.explanation || '',
        ...(optionCounts ? { optionCounts } : {}),
        ...(qType === 'type_answer' ? { acceptedAnswers: question.acceptedAnswers || [] } : {}),
        ...(qType === 'slider' ? { sliderCorrect: Number.isFinite(question.sliderCorrect) ? question.sliderCorrect : 50 } : {}),
        ...(qType === 'ordering' ? { correctOrder: (question.options || []).map((t) => t) } : {}),
        ...(responseBreakdown ? { responseBreakdown } : {}),
      } : {}),
    };
  }

  getPlayerQuestionPayload(room, player = null) {
    const question = room.quiz.questions[room.questionIndex];
    if (!question) return null;
    const revealed = room.status === 'results';
    const order = getPlayerOptionOrder(
      room.code,
      question.id,
      player?.id || null,
      question.options.length,
      Boolean(room.randomizeOptions && player)
    );
    const own = player ? room.answers[player.id] : null;
    return {
      code: room.code,
      questionIndex: room.questionIndex,
      questionId: question.id,
      options: order.map((canonicalIdx, clientIdx) => ({
        id: `${question.id}:${clientIdx}`,
        text: question.options[canonicalIdx],
      })),
      ...(revealed ? {
        correctIndex: order.indexOf(getCorrectIndices(question)[0]),
        correctIndices: getCorrectIndices(question).map((ci) => order.indexOf(ci)).filter((idx) => idx >= 0),
        explanation: question.explanation || '',
      } : {}),
      ...(own ? {
        ownAnswer: {
          answerIndex: own.clientAnswerIndex ?? order.indexOf(own.answerIndex),
          isCorrect: own.isCorrect,
        },
      } : {}),
    };
  }

  emitPersonalizedQuestions(room, targetSocket = null, targetPlayer = null) {
    if (!room?.randomizeOptions) return;
    if (targetSocket) {
      const payload = this.getPlayerQuestionPayload(room, targetPlayer);
      if (payload) targetSocket.emit('player:question', payload);
      return;
    }
    if (room.hostSocketId) {
      const hs = this.io.sockets.sockets.get(room.hostSocketId);
      if (hs) {
        const hostPayload = this.getPlayerQuestionPayload(room, null);
        if (hostPayload) hs.emit('player:question', hostPayload);
      }
    }
    for (const sid of room.spectators || []) {
      const ss = this.io.sockets.sockets.get(sid);
      if (ss) {
        const specPayload = this.getPlayerQuestionPayload(room, null);
        if (specPayload) ss.emit('player:question', specPayload);
      }
    }
    for (const player of room.players.values()) {
      if (player.isBot || !player.socketId || player.disconnected) continue;
      const ps = this.io.sockets.sockets.get(player.socketId);
      if (ps) {
        const pPayload = this.getPlayerQuestionPayload(room, player);
        if (pPayload) ps.emit('player:question', pPayload);
      }
    }
  }

  getSnapshot(room) {
    const rawPlayers = [...room.players.values()];
    // Sort players by score descending, then by joinedAt ascending
    rawPlayers.sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);

    const cappedPlayers = rawPlayers.length > 40 ? rawPlayers.slice(0, 30) : rawPlayers;
    const players = cappedPlayers.map((player, idx) => {
      const currentRank = idx + 1;
      const prevRank = room.previousRanks instanceof Map ? room.previousRanks.get(player.id) : null;
      const rankDelta = typeof prevRank === 'number' ? prevRank - currentRank : 0;
      const hist = Array.isArray(player.answerHistory) ? player.answerHistory : [];
      const correctCount = hist.filter((h) => !h.isSurvey && h.isCorrect).length;
      const ownAns = room.answers?.[player.id] || null;
      let pView = {
        id: player.id,
        nickname: player.nickname,
        avatar: player.avatar,
        role: 'player',
        isHost: false,
        isBot: Boolean(player.isBot),
        score: player.score,
        streak: player.streak || 0,
        bestStreak: player.bestStreak || player.highestStreak || player.streak || 0,
        correctCount,
        lastPoints: ownAns ? Number(ownAns.points || 0) : 0,
        rank: currentRank,
        rankDelta,
        answered: Boolean(ownAns),
        disconnected: Boolean(player.disconnected),
        connectionState: player.disconnected ? 'reconnecting' : 'online',
        ready: Boolean(player.ready),
        violationCount: player.violationCount || 0,
        warned: Boolean(player.warned),
        ...(room.status === 'results' ? {
          lastCorrect: ownAns?.isCorrect ?? false,
        } : {}),
      };
      if (room.engine && typeof room.engine.decoratePlayer === 'function') {
        pView = room.engine.decoratePlayer(player, pView);
      }
      return pView;
    });

    // Determine fastest correct respondent for this question (for yellow Fastest Finger badge)
    let fastestId = null;
    if (room.status === 'results' && room.answers) {
      let bestTime = Infinity;
      for (const [pid, ans] of Object.entries(room.answers)) {
        if (ans && ans.isCorrect && !ans.isSurvey) {
          const ts = Number(ans.submittedAt || Infinity);
          if (ts < bestTime) {
            bestTime = ts;
            fastestId = pid;
          }
        }
      }
    }

    const stage = Math.max(0, Math.min(3, Number(room.podiumStage || 0)));
    const revealedPodium = [];
    if (room.status === 'completed') {
      if (stage >= 1 && rawPlayers[2]) revealedPodium.push({ rank: 3, id: rawPlayers[2].id, nickname: rawPlayers[2].nickname, avatar: rawPlayers[2].avatar, score: rawPlayers[2].score });
      if (stage >= 2 && rawPlayers[1]) revealedPodium.push({ rank: 2, id: rawPlayers[1].id, nickname: rawPlayers[1].nickname, avatar: rawPlayers[1].avatar, score: rawPlayers[1].score });
      if (stage >= 3 && rawPlayers[0]) revealedPodium.push({ rank: 1, id: rawPlayers[0].id, nickname: rawPlayers[0].nickname, avatar: rawPlayers[0].avatar, score: rawPlayers[0].score });
    }

    const hostParticipant = {
      id: 'host',
      nickname: room.hostName,
      avatar: room.hostAvatar || 'dr-evelyn',
      role: 'host',
      isHost: true,
      connectionState: room.hostDisconnected ? 'reconnecting' : 'online',
    };

    let snapshot = {
      code: room.code,
      quizTitle: room.quiz.title,
      mode: room.mode,
      status: room.status,
      hostName: room.hostName,
      host: hostParticipant,
      participantCount: 1 + rawPlayers.length,
      participants: [hostParticipant, ...players],
      playerCount: rawPlayers.length,
      playersTruncated: rawPlayers.length > 40,
      maxPlayers: room.maxPlayers,
      players,
      questionIndex: room.questionIndex,
      totalQuestions: room.quiz.questions.length,
      currentQuestion: room.status === 'lobby' || room.status === 'intro' || room.status === 'completed'
        ? null
        : this.publicQuestion(room),
      answeredCount: Object.keys(room.answers).length,
      fastestId,
      introStartedAt: room.status === 'intro' ? (room.introStartedAt || null) : null,
      introEndsAt: room.status === 'intro' ? (room.introEndsAt || null) : null,
      previewStartedAt: room.status === 'question' ? (room.previewStartedAt || null) : null,
      previewEndsAt: room.status === 'question' ? (room.previewEndsAt || null) : null,
      currentQuestionStartedAt: room.status === 'active' ? (room.currentQuestionStartedAt || null) : null,
      spectatorCount: room.spectators ? room.spectators.size : 0,
      connected: true,
      hostDisconnected: Boolean(room.hostDisconnected),
      antiCheat: {
        mode: room.antiCheatMode || 'standard',
        settingsLocked: Boolean(room.settingsLocked),
        randomizeOptions: Boolean(room.randomizeOptions),
        randomizeQuestions: Boolean(room.randomizeQuestions),
        roomLocked: Boolean(room.isLocked),
        flaggedCount: room.securityFlagCount || 0,
        verifiedScoring: true,
      },
      matchSeal: room.matchSeal || null,
      smartBoardMode: Boolean(room.smartBoardMode),
      displayMode: room.displayMode || 'smartboard_only',
      progressionMode: room.progressionMode || 'manual',
      autoAdvanceDelayMs: room.autoAdvanceDelayMs || 10000,
      autoAdvanceAt: room.autoAdvanceAt || null,
      resultsStage: room.status === 'results' ? (room.resultsStage || 'graph') : null,
      resultsStageEndsAt: room.status === 'results' ? (room.resultsStageEndsAt || null) : null,
      podiumStage: Number(room.podiumStage || 0),
      podiumAuto: Boolean(room.podiumAuto),
      revealedPodium,
      cheatAlertCount: Array.isArray(room.cheatAlerts) ? room.cheatAlerts.filter((a) => !a.dismissed).length : 0,
      ...(room.status === 'completed' ? {
        teacherReport: {
          students: rawPlayers.map((p, idx) => {
            const hist = Array.isArray(p.answerHistory) ? p.answerHistory : [];
            const graded = hist.filter((h) => !h.isSurvey);
            const correct = graded.filter((h) => h.isCorrect).length;
            return {
              rank: idx + 1,
              nickname: p.nickname,
              score: p.score || 0,
              correct,
              totalGraded: graded.length,
              accuracyPct: graded.length ? Math.round((correct / graded.length) * 100) : 0,
              violations: p.violationCount || 0,
              status: p.disconnected ? 'Disconnected' : 'Online',
            };
          }),
          questions: (room.quiz.questions || []).map((q, idx) => {
            const st = room.questionStats?.[q.id] || { answered: 0, correct: 0, responses: {} };
            const top = Object.entries(st.responses || {}).sort((a, b) => b[1] - a[1])[0];
            return {
              number: idx + 1,
              id: q.id,
              type: q.type || 'mcq',
              prompt: q.prompt,
              answered: st.answered || 0,
              correct: st.correct || 0,
              correctPct: st.answered ? Math.round((st.correct / st.answered) * 100) : 0,
              topResponse: top ? `${top[0]} (${top[1]})` : '',
            };
          }),
        },
      } : {}),
      serverNow: Date.now(),
      lastActivityAt: room.lastActivityAt,
    };

    if (room.engine && typeof room.engine.decorateSnapshot === 'function') {
      snapshot = room.engine.decorateSnapshot(snapshot);
    }

    return snapshot;
  }

  broadcast(room, immediate = true) {
    room.lastActivityAt = Date.now();
    if (immediate) {
      if (room.broadcastTimer) {
        clearTimeout(room.broadcastTimer);
        room.broadcastTimer = null;
      }
      this.io.to(room.code).emit('room:state', this.getSnapshot(room));
      return;
    }
    if (room.broadcastTimer) return;
    const delay = room.players.size > 40 ? 45 : 25;
    room.broadcastTimer = setTimeout(() => {
      room.broadcastTimer = null;
      if (this.rooms.has(room.code)) {
        this.io.to(room.code).emit('room:state', this.getSnapshot(room));
      }
    }, delay);
  }

  clearAutoAdvance(room) {
    if (room?.autoAdvanceTimer) {
      clearTimeout(room.autoAdvanceTimer);
      room.autoAdvanceTimer = null;
    }
    if (room) {
      room.autoAdvanceAt = null;
      room.resultsStageEndsAt = null;
    }
  }

  scheduleAutoAdvance(room) {
    this.clearAutoAdvance(room);
    if (!room || room.status !== 'results' || room.progressionMode !== 'auto') return;
    const totalDelay = Math.max(2000, Math.min(30000, Number(room.autoAdvanceDelayMs) || 10000));

    // If already on the Top 5 scoreboard stage, count down to the next question
    if (room.resultsStage === 'scoreboard') {
      const scoreboardMs = Math.max(1000, Math.ceil(totalDelay / 2));
      const endsAt = Date.now() + scoreboardMs;
      room.resultsStageEndsAt = endsAt;
      room.autoAdvanceAt = endsAt;
      room.autoAdvanceTimer = setTimeout(async () => {
        room.autoAdvanceTimer = null;
        room.autoAdvanceAt = null;
        room.resultsStageEndsAt = null;
        if (!this.rooms.has(room.code)) return;
        if (room.status !== 'results' || room.progressionMode !== 'auto') return;
        room.questionIndex += 1;
        await this.startQuestion(room);
      }, scoreboardMs);
      return;
    }

    // Stage 1: Show answer distribution poll / graph, then transition to Top 5 scoreboard
    const graphMs = Math.max(1000, Math.floor(totalDelay / 2));
    const scoreboardMs = Math.max(1000, totalDelay - graphMs);
    const now = Date.now();
    room.resultsStage = 'graph';
    room.resultsStageEndsAt = now + graphMs;
    room.autoAdvanceAt = now + graphMs + scoreboardMs;
    room.autoAdvanceTimer = setTimeout(() => {
      room.autoAdvanceTimer = null;
      if (!this.rooms.has(room.code)) return;
      if (room.status !== 'results' || room.progressionMode !== 'auto') return;
      const stageEndsAt = Date.now() + scoreboardMs;
      room.resultsStage = 'scoreboard';
      room.resultsStageEndsAt = stageEndsAt;
      room.autoAdvanceAt = stageEndsAt;
      this.broadcast(room);
      // Stage 2: After Top 5 scoreboard, advance to the next question (or final podium)
      room.autoAdvanceTimer = setTimeout(async () => {
        room.autoAdvanceTimer = null;
        room.autoAdvanceAt = null;
        room.resultsStageEndsAt = null;
        if (!this.rooms.has(room.code)) return;
        if (room.status !== 'results' || room.progressionMode !== 'auto') return;
        room.questionIndex += 1;
        await this.startQuestion(room);
      }, scoreboardMs);
    }, graphMs);
  }

  setResultsStage(room, stage) {
    if (!room || room.status !== 'results') return false;
    const nextStage = stage === 'scoreboard' ? 'scoreboard' : 'graph';
    room.resultsStage = nextStage;
    if (room.progressionMode === 'auto') {
      this.scheduleAutoAdvance(room);
    } else {
      this.clearAutoAdvance(room);
    }
    this.broadcast(room);
    return true;
  }

  clearPodiumTimer(room) {
    if (room?.podiumTimer) {
      clearTimeout(room.podiumTimer);
      room.podiumTimer = null;
    }
  }

  advancePodium(room) {
    if (!room || room.status !== 'completed') return 0;
    const next = Math.min(3, Number(room.podiumStage || 0) + 1);
    room.podiumStage = next;
    if (next >= 3) {
      room.podiumAuto = false;
      this.clearPodiumTimer(room);
    }
    this.broadcast(room);
    return next;
  }

  setPodiumAuto(room, enabled) {
    this.clearPodiumTimer(room);
    if (!room || room.status !== 'completed') return false;
    room.podiumAuto = Boolean(enabled) && Number(room.podiumStage || 0) < 3;
    if (room.podiumAuto) {
      const step = () => {
        if (!this.rooms.has(room.code) || room.status !== 'completed' || !room.podiumAuto) return;
        const stage = this.advancePodium(room);
        if (stage < 3 && room.podiumAuto) {
          room.podiumTimer = setTimeout(step, 3200);
        }
      };
      room.podiumTimer = setTimeout(step, room.podiumStage === 0 ? 800 : 3200);
    }
    this.broadcast(room);
    return room.podiumAuto;
  }

  clearIntroTimer(room) {
    if (room?.introTimer) {
      clearTimeout(room.introTimer);
      room.introTimer = null;
    }
    if (room) {
      room.introStartedAt = null;
      room.introEndsAt = null;
      room.previewStartedAt = null;
      room.previewEndsAt = null;
    }
  }

  startIntro(room, durationMs = 4200) {
    this.clearAutoAdvance(room);
    this.clearIntroTimer(room);
    if (room.timer) { clearTimeout(room.timer); room.timer = null; }
    room.withIntro = true;
    room.status = 'intro';
    room.questionIndex = 0;
    const now = Date.now();
    room.introStartedAt = now;
    room.introEndsAt = now + durationMs;
    this.broadcast(room);
    room.introTimer = setTimeout(() => {
      room.introTimer = null;
      if (!this.rooms.has(room.code) || room.status !== 'intro') return;
      void this.startQuestion(room);
    }, durationMs);
  }

  beginActiveQuestion(room) {
    this.clearIntroTimer(room);
    const question = room.quiz.questions[room.questionIndex];
    if (!question) {
      void this.finishMatch(room);
      return;
    }
    room.status = 'active';
    room.currentQuestionStartedAt = Date.now();
    room.deadlineAt = room.currentQuestionStartedAt + question.timeLimit * 1000;
    if (room.engine && typeof room.engine.onQuestionStart === 'function') {
      room.engine.onQuestionStart();
    }
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => this.lockQuestion(room), question.timeLimit * 1000);
    this.saveCheckpoint(room);
    this.emitPersonalizedQuestions(room);
    this.broadcast(room);
  }

  async finishMatch(room) {
    if (!room) return;
    if (room.timer) { clearTimeout(room.timer); room.timer = null; }
    this.clearIntroTimer(room);
    this.clearAutoAdvance(room);
    this.clearPodiumTimer(room);
    room.status = 'completed';
    room.currentQuestionStartedAt = null;
    room.deadlineAt = null;
    room.resultsStage = null;
    room.resultsStageEndsAt = null;
    room.podiumStage = 0;
    room.podiumAuto = false;
    await this.persistCompletedGame(room);
    this.broadcast(room);
  }

  async startQuestion(room) {
    this.clearAutoAdvance(room);
    this.clearIntroTimer(room);
    const question = room.quiz.questions[room.questionIndex];
    if (!question) {
      await this.finishMatch(room);
      return;
    }

    const sortedBefore = [...room.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
    room.previousRanks = new Map(sortedBefore.map((p, idx) => [p.id, idx + 1]));

    room.resultsStage = null;
    room.resultsStageEndsAt = null;
    room.answers = {};
    room.hintsUsed = {};
    room.seenNonces = new Set();

    // When the room was launched with the Solo-matching intro/preview flow, show the question preview card first
    if (room.withIntro) {
      const previewMs = 3000;
      const now = Date.now();
      room.status = 'question';
      room.previewStartedAt = now;
      room.previewEndsAt = now + previewMs;
      room.deadlineAt = null;
      this.broadcast(room);
      room.introTimer = setTimeout(() => {
        room.introTimer = null;
        if (!this.rooms.has(room.code) || room.status !== 'question') return;
        this.beginActiveQuestion(room);
      }, previewMs);
      return;
    }

    this.beginActiveQuestion(room);
  }

  lockQuestion(room) {
    if (room.status !== 'active') return;
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }

    room.status = 'results';
    room.lockedAt = Date.now();
    room.resultsStage = 'graph';
    room.resultsStageEndsAt = null;

    if (room.engine && typeof room.engine.onQuestionLock === 'function') {
      room.engine.onQuestionLock();
    }

    if (room.progressionMode === 'auto') {
      this.scheduleAutoAdvance(room);
    }

    this.saveCheckpoint(room);
    this.emitPersonalizedQuestions(room);
    this.broadcast(room);
  }

  saveCheckpoint(room) {
    try {
      if (!room || room.status === 'completed') return;
      localStore.saveMatchCheckpoint({
        roomCode: room.code,
        hostUserId: room.hostUserId || null,
        hostToken: room.hostToken,
        hostName: room.hostName,
        quiz: room.quiz,
        mode: room.mode,
        maxPlayers: room.maxPlayers,
        modeSettings: room.modeSettings || {},
        status: room.status,
        questionIndex: room.questionIndex,
        matchRound: room.matchRound || 1,
        players: [...room.players.values()].map((p) => ({
          id: p.id, token: p.token, userId: p.userId || null, nickname: p.nickname, avatar: p.avatar,
          score: p.score, streak: p.streak || 0, lives: p.lives, eliminated: Boolean(p.eliminated),
          teamId: p.teamId || null, ready: Boolean(p.ready), isBot: Boolean(p.isBot), answerHistory: p.answerHistory || [],
        })),
      });
    } catch {}
  }

  restoreCheckpoints() {
    try {
      for (const cp of localStore.getMatchCheckpoints()) {
        if (this.rooms.has(cp.roomCode) || !cp.quiz?.questions?.length) continue;
        const room = this.createRoom({ quiz: cp.quiz, mode: cp.mode, maxPlayers: cp.maxPlayers || 30, hostName: cp.hostName || 'Host', modeSettings: cp.modeSettings });
        this.rooms.delete(room.code);
        room.code = cp.roomCode;
        room.hostUserId = cp.hostUserId || null;
        room.hostToken = cp.hostToken;
        room.hostDisconnected = true;
        room.questionIndex = cp.questionIndex || 0;
        room.matchRound = cp.matchRound || 1;
        room.status = cp.status === 'active' ? 'results' : (cp.status || 'lobby');
        for (const p of cp.players || []) {
          room.players.set(p.id, { ...p, socketId: null, disconnected: !p.isBot, joinedAt: Date.now() });
        }
        this.rooms.set(room.code, room);
      }
    } catch (err) {
      logger.warn('checkpoint_restore_warning', { error: err?.message || 'skip' });
    }
  }

  pruneStaleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      // Remove disconnected lobby players who did not reconnect within 10 minutes
      if (room.status === 'lobby') {
        for (const [pid, player] of room.players.entries()) {
          if (!player.isBot && player.disconnected && now - (player.disconnectedAt || player.joinedAt || now) > 10 * 60 * 1000) {
            room.players.delete(pid);
          }
        }
      }
      const hasConnectedParticipant = (!room.hostDisconnected && Boolean(room.hostSocketId))
        || [...room.players.values()].some((p) => !p.isBot && !p.disconnected);
      const isCompletedStale = room.status === 'completed' && now - room.lastActivityAt > 15 * 60 * 1000;
      const isEmptyAbandoned = !hasConnectedParticipant && now - room.lastActivityAt > 10 * 60 * 1000;
      const isInactiveStale = now - room.lastActivityAt > 60 * 60 * 1000;
      if (isCompletedStale || isEmptyAbandoned || isInactiveStale) {
        if (room.timer) clearTimeout(room.timer);
        if (room.broadcastTimer) clearTimeout(room.broadcastTimer);
        localStore.deleteMatchCheckpoint(code);
        this.rooms.delete(code);
      }
    }
  }

  async persistCompletedGame(room) {
    if (room.persisted) return;
    room.persisted = true;

    try {
      const completionTime = new Date();
      const dbData = localStore.data;
      ensureAchievementCatalog(dbData);

      const rawPlayers = [...room.players.values()];
      rawPlayers.sort((a, b) => b.score - a.score);

      const sessionId = randomUUID();
      const sessionRecord = {
        id: sessionId,
        roomCode: room.code,
        quizId: room.quiz.id,
        quizTitle: room.quiz.title,
        mode: room.mode,
        hostName: room.hostName,
        hostUserId: room.hostUserId || null,
        playerCount: rawPlayers.length,
        totalQuestions: room.quiz.questions.length,
        status: 'completed',
        startedAt: new Date(room.createdAt).toISOString(),
        endedAt: new Date().toISOString(),
      };

      if (!dbData.gameSessions) dbData.gameSessions = [];
      dbData.gameSessions.unshift(sessionRecord);

      if (!dbData.gameParticipants) dbData.gameParticipants = [];
      if (!dbData.rewardLedger) dbData.rewardLedger = [];
      const sessionParticipants = rawPlayers.map((p, idx) => ({
        id: randomUUID(),
        sessionId,
        nickname: p.nickname,
        avatar: p.avatar,
        userId: p.userId || null,
        answers: p.answerHistory || [],
        score: p.score,
        rank: idx + 1,
        teamId: p.teamId || null,
      }));
      sessionRecord.antiCheatMode = room.antiCheatMode || 'standard';
      room.matchSeal = computeMatchSeal(sessionRecord, sessionParticipants);
      sessionRecord.matchSeal = room.matchSeal;

      let hadTrackedUsers = false;
      rawPlayers.forEach((p, idx) => {
        dbData.gameParticipants.push(sessionParticipants[idx]);

        // Award XP only to a participant bound to an authenticated user. Never
        // infer account identity from a nickname, which is guest-controlled.
        // Room codes are unique for the lifetime of a match and remain stable
        // across a retry of the completion handler.
        const rewardKey = `${room.code}:r${room.matchRound || 1}:${p.userId || `guest:${p.id}`}`;
        const alreadyRewarded = dbData.rewardLedger.some((entry) => entry.key === rewardKey);
        if (p.userId && !alreadyRewarded && dbData.users && dbData.userProfiles) {
          const user = dbData.users.find((u) => u.id === p.userId);
          if (user) {
            const profile = dbData.userProfiles.find((pr) => pr.userId === user.id);
            if (profile) {
              hadTrackedUsers = true;
              const gained = Math.round(100 + p.score / 2);
              const completedBefore = profile.gamesPlayed || 0;
              const unlockedAt = completionTime.toISOString();
              profile.xp = (profile.xp || 0) + gained;
              profile.totalPoints = (profile.totalPoints || 0) + (p.score || 0);
              updateDailyStreak(profile, completionTime);
              profile.level = Math.floor(profile.xp / 250) + 1;
              profile.gamesPlayed = completedBefore + 1;
              if (idx === 0) profile.gamesWon = (profile.gamesWon || 0) + 1;
              if (!profile.modeStats) profile.modeStats = {};
              const modeStats = profile.modeStats[room.mode] || { games: 0, wins: 0, totalScore: 0 };
              modeStats.games += 1;
              modeStats.totalScore += p.score || 0;
              if (idx === 0) modeStats.wins += 1;
              profile.modeStats[room.mode] = modeStats;
              profile.lastActiveAt = unlockedAt;
              if (!Array.isArray(profile.unlockedRewards)) profile.unlockedRewards = [];
              const addReward = (rid) => { if (!profile.unlockedRewards.includes(rid)) profile.unlockedRewards.push(rid); };
              addReward('reward:first-match');
              if (idx === 0) addReward('reward:winner-crown');
              if (profile.level >= 2) addReward('reward:level-2');
              if (profile.level >= 5) addReward('reward:level-5');
              unlockAchievement(dbData, user.id, 'first-game', unlockedAt);
              if (profile.gamesPlayed >= 5) unlockAchievement(dbData, user.id, 'five-games', unlockedAt);
              if (idx === 0) unlockAchievement(dbData, user.id, 'first-win', unlockedAt);
              if (room.mode === 'speed' && idx === 0) unlockAchievement(dbData, user.id, 'speed-champion', unlockedAt);
              if (room.mode === 'team') unlockAchievement(dbData, user.id, 'team-player', unlockedAt);
              dbData.rewardLedger.push({
                key: rewardKey,
                sessionId,
                userId: p.userId,
                xp: gained,
                points: p.score || 0,
                createdAt: new Date().toISOString(),
              });
              syncUserProgressionToPostgres(user, profile, localStore.getUserAchievements(user.id)).catch(() => {});
            }
          }
        }
      });

      // Hosts also complete a match. Award their first-match achievement even
      // when they do not join the player roster as a participant.
      if (room.hostUserId && dbData.users && dbData.userProfiles) {
        const hostProfile = dbData.userProfiles.find((profile) => profile.userId === room.hostUserId);
        if (hostProfile) {
          hadTrackedUsers = true;
          updateDailyStreak(hostProfile, completionTime);
          const hostAlsoPlayed = rawPlayers.some((player) => player.userId === room.hostUserId);
          if (!hostAlsoPlayed) {
            const hostGamesBefore = hostProfile.gamesPlayed || 0;
            hostProfile.gamesPlayed = hostGamesBefore + 1;
            if (!hostProfile.modeStats) hostProfile.modeStats = {};
            const hostModeStats = hostProfile.modeStats[room.mode] || { games: 0, wins: 0, totalScore: 0 };
            hostModeStats.games += 1;
            hostProfile.modeStats[room.mode] = hostModeStats;
            unlockAchievement(dbData, room.hostUserId, 'first-game', completionTime.toISOString());
            if (hostProfile.gamesPlayed >= 5) unlockAchievement(dbData, room.hostUserId, 'five-games', completionTime.toISOString());
          }
        }
      }

      // Increment quiz plays
      if (dbData.quizzes) {
        const q = dbData.quizzes.find((item) => item.id === room.quiz.id);
        if (q) q.plays = (q.plays || 0) + 1;
      }

      if (hadTrackedUsers) {
        await localStore.save();
        await localStore.flush();
      }
      localStore.deleteMatchCheckpoint(room.code);
    } catch (err) {
      logger.error('game_completion_persistence_failed', { error: err?.message || 'unknown error', roomCode: room.code });
    }
  }

  clearCheckpoint(roomCode) {
    try {
      localStore.deleteMatchCheckpoint(roomCode);
    } catch {}
  }

  resetRoomForRematch(room) {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
    this.clearIntroTimer(room);
    this.clearAutoAdvance(room);
    this.clearPodiumTimer(room);
    room.status = 'lobby';
    room.persisted = false;
    room.matchRound = (room.matchRound || 1) + 1;
    room.questionIndex = 0;
    room.currentQuestionStartedAt = null;
    room.deadlineAt = null;
    room.resultsStage = null;
    room.resultsStageEndsAt = null;
    room.answers = {};
    room.hintsUsed = {};
    room.podiumStage = 0;
    room.podiumAuto = false;
    room.previousRanks = new Map();
    room.cheatAlerts = [];

    for (const player of room.players.values()) {
      player.score = 0;
      player.streak = 0;
      player.eliminated = false;
      player.lives = room.modeSettings?.initialLives || 3;
      player.powerupUsed = false;
      player.doubleNext = false;
      player.answerHistory = [];
    }

    switch (room.mode) {
      case 'mystery':
        room.engine = new MysteryQuestEngine(room);
        break;
      case 'survival':
        room.engine = new SurvivalArenaEngine(room);
        break;
      case 'team':
        room.engine = new TeamClashEngine(room);
        for (const p of room.players.values()) {
          if (typeof room.engine.assignPlayer === 'function') {
            room.engine.assignPlayer(p);
          }
        }
        break;
      case 'speed':
      default:
        room.engine = new SpeedRushEngine(room);
        break;
    }

    this.broadcast(room);
  }

  shutdown() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    for (const room of this.rooms.values()) {
      if (room.timer) {
        clearTimeout(room.timer);
        room.timer = null;
      }
      this.clearIntroTimer(room);
      this.clearAutoAdvance(room);
      this.clearPodiumTimer(room);
      if (room.broadcastTimer) {
        clearTimeout(room.broadcastTimer);
        room.broadcastTimer = null;
      }
    }
    this.rooms.clear();
  }
}
