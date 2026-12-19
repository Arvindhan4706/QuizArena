import type {
  GameSettings,
  GameState,
  ModeId,
  Player,
  PublicGameState,
  Question,
  Quiz,
  TeamId,
} from "./types";
import { AVATARS, BOT_NAMES, clamp, pick, shuffle, uid } from "./meta";

export const INTRO_MS = 4200;
export const PREVIEW_MS = 4500;
export const CLUE_PENALTY = 35;

export function createGame(quiz: Quiz, mode: ModeId, settings: GameSettings, pin: string): GameState {
  const now = Date.now();
  return {
    pin,
    quizId: quiz.id,
    quizTitle: quiz.title || "Untitled quiz",
    quizCover: quiz.cover,
    questions: quiz.questions.map((q) => ({ ...q, options: [...q.options], correct: [...q.correct] })),
    mode,
    settings,
    phase: "lobby",
    qIndex: 0,
    phaseStartedAt: now,
    phaseEndsAt: null,
    players: [],
    locked: false,
    teamStreak: { crimson: 0, cobalt: 0 },
    teamBonus: { crimson: 0, cobalt: 0 },
    fastestId: null,
    endedEarly: false,
    createdAt: now,
  };
}

export function makePlayer(
  name: string,
  avatar: string,
  isBot: boolean,
  settings: GameSettings,
  opts: { id?: string; skill?: number } = {}
): Player {
  return {
    id: opts.id || uid(isBot ? "bot_" : "p_"),
    name: name.trim().slice(0, 16),
    avatar,
    isBot,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    lives: settings.lives,
    eliminated: false,
    answers: {},
    lastPoints: 0,
    lastCorrect: null,
    lastBonus: [],
    powerUps: { fifty: true, boost: true },
    boostActive: false,
    fiftyRemoved: [],
    revealedClues: [],
    rank: 0,
    prevRank: 0,
    joinedAt: Date.now(),
    skill: opts.skill,
  };
}

export function makeBot(s: GameState): Player {
  const taken = new Set(s.players.map((p) => p.name.toLowerCase()));
  const free = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
  const name = free.length ? pick(free) : `Bot${Math.floor(Math.random() * 900 + 100)}`;
  const base = s.settings.botSkill === "easy" ? 0.45 : s.settings.botSkill === "hard" ? 0.8 : 0.62;
  return makePlayer(name, pick(AVATARS), true, s.settings, { skill: clamp(base + Math.random() * 0.15, 0.3, 0.95) });
}

export function addPlayer(s: GameState, p: Player): { state: GameState; error?: string } {
  if (s.phase !== "lobby") return { state: s, error: "This game has already started." };
  if (s.locked) return { state: s, error: "The host has locked this room." };
  if (s.players.length >= s.settings.maxPlayers) return { state: s, error: "This room is full." };
  if (!p.name) return { state: s, error: "Please enter a nickname." };
  if (s.players.some((x) => x.name.toLowerCase() === p.name.toLowerCase()))
    return { state: s, error: "That nickname is already taken." };
  return { state: { ...s, players: [...s.players, p] } };
}

export function removePlayer(s: GameState, id: string): GameState {
  return { ...s, players: s.players.filter((p) => p.id !== id) };
}

function shuffleOptions(q: Question): Question {
  if (q.type === "truefalse") return q;
  const order = shuffle(q.options.map((_, i) => i));
  return { ...q, options: order.map((i) => q.options[i]), correct: q.correct.map((c) => order.indexOf(c)) };
}

export function startGame(s: GameState): GameState {
  let questions = s.questions;
  if (s.settings.shuffleQuestions) questions = shuffle(questions);
  if (s.settings.shuffleOptions) questions = questions.map(shuffleOptions);
  let players = s.players.map((p) => ({ ...p, lives: s.settings.lives }));
  if (s.mode === "team") {
    const order = shuffle(players.map((p) => p.id));
    players = players.map((p) => ({ ...p, team: (order.indexOf(p.id) % 2 === 0 ? "crimson" : "cobalt") as TeamId }));
  }
  const now = Date.now();
  return { ...s, questions, players, phase: "intro", qIndex: 0, phaseStartedAt: now, phaseEndsAt: now + INTRO_MS, locked: true };
}

export function beginQuestion(s: GameState, i: number): GameState {
  const now = Date.now();
  return {
    ...s,
    phase: "question",
    qIndex: i,
    phaseStartedAt: now,
    phaseEndsAt: now + PREVIEW_MS,
    fastestId: null,
    players: s.players.map((p) => ({
      ...p,
      fiftyRemoved: [],
      revealedClues: [],
      boostActive: false,
      lastPoints: 0,
      lastCorrect: null,
      lastBonus: [],
    })),
  };
}

export function beginAnswering(s: GameState): GameState {
  const now = Date.now();
  const q = s.questions[s.qIndex];
  return { ...s, phase: "answering", phaseStartedAt: now, phaseEndsAt: now + q.timeLimit * 1000 };
}

export function activePlayers(s: GameState): Player[] {
  return s.players.filter((p) => !p.eliminated);
}

export function answeredCount(s: GameState): number {
  return s.players.filter((p) => p.answers[s.qIndex]).length;
}

export function allAnswered(s: GameState): boolean {
  const active = activePlayers(s);
  return active.length > 0 && active.every((p) => p.answers[s.qIndex]);
}

function updatePlayer(s: GameState, id: string, fn: (p: Player) => Player): GameState {
  return { ...s, players: s.players.map((p) => (p.id === id ? fn(p) : p)) };
}

export function submitAnswer(s: GameState, playerId: string, choice: number, now = Date.now()): GameState | null {
  if (s.phase !== "answering") return null;
  const p = s.players.find((x) => x.id === playerId);
  const q = s.questions[s.qIndex];
  if (!p || p.eliminated || p.answers[s.qIndex] || !q) return null;
  if (choice < 0 || choice >= q.options.length || p.fiftyRemoved.includes(choice)) return null;
  const timeMs = clamp(now - s.phaseStartedAt, 0, q.timeLimit * 1000);
  return updatePlayer(s, playerId, (pl) => ({
    ...pl,
    answers: { ...pl.answers, [s.qIndex]: { choice, timeMs, correct: q.correct.includes(choice) } },
  }));
}

export function canUsePowerUps(s: GameState, p: Player | undefined): boolean {
  return !!p && !p.eliminated && (s.phase === "question" || s.phase === "answering") && !p.answers[s.qIndex];
}

export function applyFifty(s: GameState, playerId: string): GameState | null {
  const p = s.players.find((x) => x.id === playerId);
  const q = s.questions[s.qIndex];
  if (!q || !canUsePowerUps(s, p) || !p!.powerUps.fifty || q.options.length <= 2) return null;
  const wrong = q.options.map((_, i) => i).filter((i) => !q.correct.includes(i));
  const removeCount = Math.min(wrong.length, q.options.length - 2);
  const removed = shuffle(wrong).slice(0, removeCount);
  return updatePlayer(s, playerId, (pl) => ({ ...pl, fiftyRemoved: removed, powerUps: { ...pl.powerUps, fifty: false } }));
}

export function applyBoost(s: GameState, playerId: string): GameState | null {
  const p = s.players.find((x) => x.id === playerId);
  if (!canUsePowerUps(s, p) || !p!.powerUps.boost) return null;
  return updatePlayer(s, playerId, (pl) => ({ ...pl, boostActive: true, powerUps: { ...pl.powerUps, boost: false } }));
}

/** Authored clues, topped up with auto-generated ones so every question has 3. */
export function getClues(q: Question): string[] {
  const clues = q.clues.filter((c) => c.trim());
  const correctText = q.options[q.correct[0]] || "";
  const wrong = q.options.filter((_, i) => !q.correct.includes(i));
  const auto: string[] = [];
  if (q.type === "truefalse") {
    auto.push("Read the statement carefully. One detail decides it.");
  } else {
    if (wrong[0]) auto.push(`It is NOT “${wrong[0]}”.`);
    if (correctText) auto.push(`The answer starts with “${correctText.trim().charAt(0).toUpperCase()}”.`);
    if (wrong[1]) auto.push(`It is NOT “${wrong[1]}” either.`);
  }
  return [...clues, ...auto].slice(0, 3);
}

export function revealClue(s: GameState, playerId: string): GameState | null {
  if (s.mode !== "mystery") return null;
  const p = s.players.find((x) => x.id === playerId);
  const q = s.questions[s.qIndex];
  if (!q || !p || p.eliminated || s.phase !== "answering" || p.answers[s.qIndex]) return null;
  const all = getClues(q);
  if (p.revealedClues.length >= all.length) return null;
  return updatePlayer(s, playerId, (pl) => ({ ...pl, revealedClues: [...pl.revealedClues, all[pl.revealedClues.length]] }));
}

export function rankPlayers(players: Player[], mode: ModeId): Player[] {
  return [...players].sort((a, b) => {
    if (mode === "survival") {
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
      const ea = a.eliminatedAt ?? Infinity;
      const eb = b.eliminatedAt ?? Infinity;
      if (ea !== eb) return eb - ea;
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.joinedAt - b.joinedAt;
  });
}

export function finalizeQuestion(s: GameState): GameState {
  const q = s.questions[s.qIndex];
  const limit = q.timeLimit * 1000;
  const qi = s.qIndex;

  let fastest: Player | null = null;
  for (const p of s.players) {
    const a = p.answers[qi];
    if (!p.eliminated && a?.correct && (!fastest || a.timeMs < fastest.answers[qi].timeMs)) fastest = p;
  }

  const teamStreak = { ...s.teamStreak };
  const teamBonus = { ...s.teamBonus };
  if (s.mode === "team") {
    (["crimson", "cobalt"] as TeamId[]).forEach((t) => {
      const members = s.players.filter((p) => p.team === t && !p.eliminated);
      const right = members.filter((p) => p.answers[qi]?.correct).length;
      teamStreak[t] = members.length && right / members.length >= 0.5 ? teamStreak[t] + 1 : 0;
      teamBonus[t] = Math.min(250, 50 * teamStreak[t]);
    });
  }

  const players = s.players.map((orig) => {
    if (orig.eliminated) return { ...orig, lastPoints: 0, lastCorrect: null, lastBonus: [], boostActive: false };
    const p: Player = { ...orig };
    const a = p.answers[qi];
    const correct = !!a?.correct;
    const bonus: string[] = [];
    let pts = 0;
    if (correct && a) {
      pts = Math.round(1000 * (1 - clamp(a.timeMs / limit, 0, 1) / 2));
      if (q.points === "double") pts *= 2;
      if (q.points === "none") pts = 0;
      p.streak += 1;
      p.bestStreak = Math.max(p.bestStreak, p.streak);
      p.correctCount += 1;
      if (s.mode === "speed" && pts > 0) {
        const mult = Math.min(2.5, 1 + 0.25 * (p.streak - 1));
        if (mult > 1) {
          pts = Math.round(pts * mult);
          bonus.push(`${mult}x streak`);
        }
        if (fastest?.id === p.id) {
          pts += 100;
          bonus.push("Fastest finger +100");
        }
      }
      if (s.mode === "team" && p.team && teamBonus[p.team] > 0 && pts > 0) {
        pts += teamBonus[p.team];
        bonus.push(`Team streak +${teamBonus[p.team]}`);
      }
      if (p.boostActive && pts > 0) {
        pts *= 2;
        bonus.push("2x Boost");
      }
    } else {
      p.streak = 0;
      if (s.mode === "survival") {
        p.lives = Math.max(0, p.lives - 1);
        bonus.push("−1 life");
        if (p.lives === 0) {
          p.eliminated = true;
          p.eliminatedAt = qi;
        }
      }
    }
    if (s.mode === "mystery" && p.revealedClues.length) {
      const pen = CLUE_PENALTY * p.revealedClues.length;
      pts -= pen;
      bonus.push(`Clues −${pen}`);
    }
    p.score = Math.max(0, p.score + pts);
    p.lastPoints = pts;
    p.lastCorrect = correct;
    p.lastBonus = bonus;
    p.boostActive = false;
    return p;
  });

  const ranked = rankPlayers(players, s.mode);
  const withRanks = players.map((p) => {
    const r = ranked.findIndex((x) => x.id === p.id) + 1;
    return { ...p, prevRank: p.rank || r, rank: r };
  });

  return {
    ...s,
    players: withRanks,
    teamStreak,
    teamBonus,
    fastestId: fastest?.id ?? null,
    phase: "reveal",
    phaseStartedAt: Date.now(),
    phaseEndsAt: null,
  };
}

export function isGameOver(s: GameState): boolean {
  if (s.qIndex >= s.questions.length - 1) return true;
  if (s.mode === "survival") {
    const alive = activePlayers(s).length;
    if (alive === 0) return true;
    if (s.players.length > 1 && alive <= 1) return true;
  }
  return false;
}

export function toScoreboard(s: GameState): GameState {
  return { ...s, phase: "scoreboard", phaseStartedAt: Date.now(), phaseEndsAt: null };
}

export function toPodium(s: GameState): GameState {
  const early = s.qIndex < s.questions.length - 1;
  return { ...s, phase: "podium", phaseStartedAt: Date.now(), phaseEndsAt: null, endedEarly: early };
}

export function teamScore(s: { players: Player[] }, t: TeamId): number {
  return s.players.filter((p) => p.team === t).reduce((sum, p) => sum + p.score, 0);
}

/** Decide what a bot will do this question. */
export function planBot(s: GameState, bot: Player, difficulty: string) {
  const q = s.questions[s.qIndex];
  const limit = q.timeLimit * 1000;
  const skill = clamp((bot.skill ?? 0.6) + (difficulty === "Easy" ? 0.08 : difficulty === "Hard" ? -0.1 : 0), 0.2, 0.97);
  const willAnswer = Math.random() > 0.04;
  const correct = Math.random() < skill;
  const frac = 0.1 + Math.random() * (1.15 - skill) * 0.75;
  const delay = clamp(frac * limit, 900, limit - 300);
  return {
    willAnswer,
    correct,
    delay,
    useFifty: bot.powerUps.fifty && q.options.length > 2 && Math.random() < 0.12,
    useBoost: bot.powerUps.boost && Math.random() < 0.12,
    clues: s.mode === "mystery" ? (Math.random() < 0.35 ? (Math.random() < 0.4 ? 2 : 1) : 0) : 0,
  };
}

export function botChoice(s: GameState, bot: Player, correct: boolean): number {
  const q = s.questions[s.qIndex];
  const allowed = q.options.map((_, i) => i).filter((i) => !bot.fiftyRemoved.includes(i));
  const pool = allowed.filter((i) => (correct ? q.correct.includes(i) : !q.correct.includes(i)));
  return pick(pool.length ? pool : allowed);
}

/** Strip answers & clue text from what we broadcast while a question is live. */
export function toPublic(s: GameState): PublicGameState {
  const q = s.questions[s.qIndex];
  const live = s.phase === "lobby" || s.phase === "intro" || s.phase === "question" || s.phase === "answering";
  const { questions, ...rest } = s;
  return {
    ...rest,
    totalQuestions: questions.length,
    question:
      s.phase === "lobby" || !q
        ? null
        : {
            id: q.id,
            type: q.type,
            text: q.text,
            options: q.options,
            correct: live ? null : q.correct,
            timeLimit: q.timeLimit,
            points: q.points,
            clueCount: getClues(q).length,
            media: q.media,
          },
  };
}
