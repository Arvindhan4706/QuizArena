import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';

const SECURE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateSecureCode(length = 6) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SECURE_CODE_ALPHABET[randomInt(0, SECURE_CODE_ALPHABET.length)];
  }
  return out;
}
import { hashToken } from './auth.mjs';
import { getRuntimeDataDir } from './env.mjs';
import {
  pgDeleteQuiz,
  pgDeleteSession,
  pgLoadCloudAppState,
  pgUpsertChallenge,
  pgUpsertQuiz,
  pgUpsertSession,
  pgUpsertUser,
} from './postgres.mjs';

const DATA_DIR = getRuntimeDataDir();
const DATA_FILE = path.join(DATA_DIR, 'local-quiz-arena.json');

// Persist user accounts, sessions, profiles, achievements, and all user-created/community records
// (quizzes, questions, versions, classrooms, assignments, tournaments, friendships, clans, match history, and audit/report logs).
const PERSISTED_KEYS = [
  'users',
  'userSessions',
  'authTokens',
  'userProfiles',
  'achievements',
  'userAchievements',
  'categories',
  'quizzes',
  'questions',
  'quizVersions',
  'gameSessions',
  'gameParticipants',
  'classrooms',
  'classroomMembers',
  'classroomAssignments',
  'classroomAssignmentProgress',
  'tournaments',
  'friendships',
  'clans',
  'rewardLedger',
  'contentReports',
  'auditLogs',
  'challenges',
];

const DEFAULT_CATEGORIES = [
  { id: 'science', name: 'Science & Cosmos', slug: 'science', description: 'Space, physics, nature, and discovery', icon: '🚀', color: 'lime' },
  { id: 'culture', name: 'Culture & Heritage', slug: 'culture', description: 'Regional culture, arts, and traditions', icon: '🏛️', color: 'coral' },
  { id: 'mathematics', name: 'Mathematics & Logic', slug: 'math', description: 'Mental math, patterns, geometry, and riddles', icon: '∿', color: 'violet' },
  { id: 'history', name: 'World History', slug: 'history', description: 'Civilizations and milestones', icon: '📜', color: 'blue' },
  { id: 'technology', name: 'Technology & Coding', slug: 'tech', description: 'Computing, web development, algorithms, and AI', icon: '⚡', color: 'yellow' },
];

const DEFAULT_ACHIEVEMENTS = [
  { id: 'first-game', title: 'First Flight', description: 'Complete your first multiplayer match.', badgeIcon: '🚀', xpReward: 50 },
  { id: 'five-games', title: 'Arena Regular', description: 'Complete five multiplayer matches.', badgeIcon: '🎮', xpReward: 100 },
  { id: 'first-win', title: 'Victory Lap', description: 'Win your first multiplayer match.', badgeIcon: '🏆', xpReward: 75 },
  { id: 'speed-champion', title: 'Speed Champion', description: 'Win a Speed Rush match.', badgeIcon: '⚡', xpReward: 100 },
  { id: 'team-player', title: 'Team Player', description: 'Complete a Team Clash match.', badgeIcon: '🤝', xpReward: 75 },
];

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

class LocalStore {
  constructor() {
    this.saveQueue = Promise.resolve();
    this.data = this.load();
    this.ensureDefaults();
    this.hydratedFromCloud = false;
  }

  async hydrateFromPostgres() {
    if (this.hydratedFromCloud) return;
    const cloud = await pgLoadCloudAppState();
    if (!cloud) return;
    let changed = false;

    for (const u of cloud.users || []) {
      if (!u?.id) continue;
      if (!this.data.users.some((x) => x.id === u.id || (u.email && x.email?.toLowerCase() === u.email.toLowerCase()))) {
        this.data.users.push(u);
        changed = true;
      }
    }
    for (const p of cloud.profiles || []) {
      if (!p?.userId) continue;
      if (!this.data.userProfiles.some((x) => x.userId === p.userId)) {
        this.data.userProfiles.push(p);
        changed = true;
      }
    }
    for (const s of cloud.sessions || []) {
      if (!s?.tokenHash) continue;
      if (!this.data.userSessions.some((x) => x.tokenHash === s.tokenHash)) {
        this.data.userSessions.push(s);
        changed = true;
      }
    }
    for (const qz of cloud.quizzes || []) {
      if (!qz?.id) continue;
      const { questions, ...quizRow } = qz;
      const idx = this.data.quizzes.findIndex((x) => x.id === qz.id);
      if (idx < 0) {
        this.data.quizzes.push(quizRow);
        if (Array.isArray(questions)) {
          this.data.questions = this.data.questions.filter((q) => q.quizId !== qz.id);
          for (const q of questions) this.data.questions.push({ ...q, quizId: qz.id });
        }
        changed = true;
      }
    }
    for (const ch of cloud.challenges || []) {
      if (!ch?.id) continue;
      if (!this.data.challenges.some((x) => x.id === ch.id)) {
        this.data.challenges.push(ch);
        changed = true;
      }
    }

    this.hydratedFromCloud = true;
    if (changed) this.save();
  }

  ensureDefaults() {
    if (!Array.isArray(this.data.achievements)) this.data.achievements = [];
    for (const a of DEFAULT_ACHIEVEMENTS) {
      if (!this.data.achievements.some((item) => item.id === a.id)) this.data.achievements.push(a);
    }
    if (!Array.isArray(this.data.categories) || this.data.categories.length === 0) {
      this.data.categories = [...DEFAULT_CATEGORIES];
    }
    for (const key of [
      'users', 'userSessions', 'quizzes', 'questions', 'gameSessions', 'gameParticipants',
      'userProfiles', 'userAchievements', 'classrooms', 'classroomMembers', 'classroomAssignments',
      'classroomAssignmentProgress', 'auditLogs', 'contentReports', 'rewardLedger',
      'authTokens', 'analyticsEvents', 'errorLogs', 'quizVersions', 'tournaments', 'friendships', 'clans',
      'matchCheckpoints', 'challenges',
    ]) {
      if (!Array.isArray(this.data[key])) this.data[key] = [];
    }
  }

  load() {
    const base = {
      users: [], userSessions: [], categories: [...DEFAULT_CATEGORIES], quizzes: [], questions: [],
      gameSessions: [], gameParticipants: [], userProfiles: [], achievements: [...DEFAULT_ACHIEVEMENTS],
      userAchievements: [], classrooms: [], classroomMembers: [], classroomAssignments: [],
      classroomAssignmentProgress: [], auditLogs: [], contentReports: [], rewardLedger: [],
      authTokens: [], analyticsEvents: [], errorLogs: [], quizVersions: [], tournaments: [],
      friendships: [], clans: [], matchCheckpoints: [],
    };
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(DATA_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
        for (const key of PERSISTED_KEYS) {
          if (Array.isArray(parsed?.[key])) base[key] = parsed[key];
        }
      }
    } catch {
      // ignore corrupted read
    }
    return base;
  }

  save() {
    if (this._writing) {
      this._pendingSave = true;
      return this.saveQueue;
    }
    this._writing = true;
    const runWrite = async () => {
      try {
        do {
          this._pendingSave = false;
          const out = {};
          for (const key of PERSISTED_KEYS) {
            out[key] = this.data[key] || [];
          }
          const snapshot = JSON.stringify(out);
          const temporaryFile = `${DATA_FILE}.tmp`;
          await fs.promises.mkdir(DATA_DIR, { recursive: true });
          await fs.promises.writeFile(temporaryFile, snapshot, 'utf-8');
          await fs.promises.rename(temporaryFile, DATA_FILE);
        } while (this._pendingSave);
      } catch (err) {
        console.error('Failed to write local database file:', err);
      } finally {
        this._writing = false;
      }
    };
    this.saveQueue = this.saveQueue.then(runWrite, runWrite);
    return this.saveQueue;
  }

  async flush() {
    await this.saveQueue;
  }

  exportSnapshot() {
    const out = {};
    for (const key of PERSISTED_KEYS) {
      out[key] = this.data[key] || [];
    }
    return JSON.parse(JSON.stringify(out));
  }

  restoreSnapshot(snapshot) {
    const next = this.load();
    for (const key of PERSISTED_KEYS) {
      if (Array.isArray(snapshot?.[key])) next[key] = snapshot[key];
    }
    this.data = next;
    this.ensureDefaults();
    this.save();
  }

  // --- Users & Auth ---
  findUserByEmail(email) {
    const lower = String(email || '').trim().toLowerCase();
    if (!lower) return null;
    return this.data.users.find((u) => typeof u.email === 'string' && u.email.toLowerCase() === lower) || null;
  }

  findUserByRecoveryHash(recoveryCodeHash) {
    if (!recoveryCodeHash) return null;
    return this.data.users.find((u) => u.recoveryCodeHash === recoveryCodeHash) || null;
  }

  findUserById(id) {
    return this.data.users.find((u) => u.id === id) || null;
  }

  createUser({ email, passwordHash, name, nickname, role = 'user', avatar = 'kaelen', isGuest = false, accountLinked = true, recoveryCodeHash = null }) {
    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      email: email ? String(email).trim().toLowerCase() : null,
      passwordHash: passwordHash || null,
      nickname: nickname || name,
      name,
      role,
      avatar,
      isGuest: Boolean(isGuest),
      accountLinked: Boolean(accountLinked),
      linkedAt: accountLinked ? now : null,
      linkedFromGuestId: null,
      recoveryCodeHash,
      emailVerified: false,
      emailVerifiedAt: null,
      onboardingCompleted: false,
      analyticsOptOut: false,
      region: 'global',
      timezone: 'UTC',
      locale: 'en',
      preferences: {},
      createdAt: now,
      updatedAt: now,
    };
    this.data.users.push(user);
    const prof = {
      userId: user.id,
      xp: 0,
      totalPoints: 0,
      level: 1,
      unlockedRewards: [],
      currentStreak: 0,
      highestStreak: 0,
      gamesPlayed: 0,
      gamesWon: 0,
      modeStats: {},
      lastActiveAt: now,
    };
    this.data.userProfiles.push(prof);
    this.save();
    void pgUpsertUser(user, prof);
    return user;
  }

  createGuestUser({ nickname, avatar = 'kaelen', recoveryCodeHash }) {
    return this.createUser({
      email: null,
      passwordHash: null,
      name: nickname,
      nickname,
      role: 'user',
      avatar,
      isGuest: true,
      accountLinked: false,
      recoveryCodeHash,
    });
  }

  rotateGuestCredential(userId, newRecoveryCodeHash) {
    const user = this.findUserById(userId);
    if (!user) return null;
    user.recoveryCodeHash = newRecoveryCodeHash;
    user.updatedAt = new Date().toISOString();
    this.data.userSessions = this.data.userSessions.filter((s) => s.userId !== userId);
    this.save();
    return user;
  }

  linkGuestToNewEmail(guestId, { email, passwordHash, name }) {
    const guest = this.findUserById(guestId);
    if (!guest) return { ok: false, error: 'Guest identity not found.' };
    if (this.findUserByEmail(email)) return { ok: false, collision: true, error: 'Account with this email already exists.' };
    const now = new Date().toISOString();
    guest.email = String(email).trim().toLowerCase();
    guest.passwordHash = passwordHash;
    if (name && name.trim().length >= 2) guest.name = name.trim();
    guest.isGuest = false;
    guest.accountLinked = true;
    guest.linkedAt = now;
    guest.updatedAt = now;
    this.save();
    return { ok: true, user: guest };
  }

  linkGuestToExistingUser(guestId, targetUserId, mergeStrategy) {
    const guest = this.findUserById(guestId);
    const target = this.findUserById(targetUserId);
    if (!guest || !target || guest.id === target.id) return { ok: false, error: 'Invalid merge source or destination.' };
    const gProf = this.getUserProfile(guestId);
    const tProf = this.getUserProfile(targetUserId);
    const now = new Date().toISOString();

    if (tProf && gProf) {
      if (mergeStrategy === 'keep_guest_progress') {
        tProf.xp = gProf.xp || 0;
        tProf.totalPoints = gProf.totalPoints || 0;
        tProf.gamesPlayed = gProf.gamesPlayed || 0;
        tProf.gamesWon = gProf.gamesWon || 0;
        tProf.currentStreak = gProf.currentStreak || 0;
        tProf.highestStreak = Math.max(tProf.highestStreak || 0, gProf.highestStreak || 0);
        tProf.modeStats = gProf.modeStats || {};
      } else {
        // Explicit default safe additive merge: keep target identity, sum points & XP
        tProf.xp = (tProf.xp || 0) + (gProf.xp || 0);
        tProf.totalPoints = (tProf.totalPoints || 0) + (gProf.totalPoints || 0);
        tProf.gamesPlayed = (tProf.gamesPlayed || 0) + (gProf.gamesPlayed || 0);
        tProf.gamesWon = (tProf.gamesWon || 0) + (gProf.gamesWon || 0);
        tProf.currentStreak = Math.max(tProf.currentStreak || 0, gProf.currentStreak || 0);
        tProf.highestStreak = Math.max(tProf.highestStreak || 0, gProf.highestStreak || 0);
      }
      tProf.level = Math.floor(tProf.xp / 250) + 1;
      tProf.unlockedRewards = [...new Set([...(tProf.unlockedRewards || []), ...(gProf.unlockedRewards || [])])];
      tProf.lastActiveAt = now;
    }

    // Union achievements without duplicating achievement_id on destination user
    const existingTargetAch = new Set(
      this.data.userAchievements.filter((a) => a.userId === targetUserId).map((a) => a.achievementId)
    );
    for (const ga of this.data.userAchievements.filter((a) => a.userId === guestId)) {
      if (!existingTargetAch.has(ga.achievementId)) {
        this.data.userAchievements.push({ id: randomUUID(), userId: targetUserId, achievementId: ga.achievementId, unlockedAt: ga.unlockedAt });
        existingTargetAch.add(ga.achievementId);
      }
    }
    this.data.userAchievements = this.data.userAchievements.filter((a) => a.userId !== guestId);

    // Transfer in-memory authored quizzes/classrooms/sessions seamlessly during active session
    for (const qz of this.data.quizzes) { if (qz.creatorId === guestId) { qz.creatorId = targetUserId; qz.creatorName = target.name; } }
    for (const gs of this.data.gameSessions) { if (gs.hostUserId === guestId) gs.hostUserId = targetUserId; }
    for (const gp of this.data.gameParticipants) { if (gp.userId === guestId) gp.userId = targetUserId; }

    target.linkedFromGuestId = guestId;
    target.accountLinked = true;
    target.isGuest = false;
    target.linkedAt = target.linkedAt || now;
    target.updatedAt = now;

    // Remove temporary duplicate guest user & profile cleanly
    this.data.userSessions = this.data.userSessions.filter((s) => s.userId !== guestId);
    this.data.authTokens = this.data.authTokens.filter((t) => t.userId !== guestId);
    this.data.userProfiles = this.data.userProfiles.filter((p) => p.userId !== guestId);
    this.data.users = this.data.users.filter((u) => u.id !== guestId);
    this.save();
    return { ok: true, user: target };
  }

  unlinkAccount(userId, newRecoveryCodeHash) {
    const user = this.findUserById(userId);
    if (!user) return null;
    const now = new Date().toISOString();
    user.email = null;
    user.passwordHash = null;
    user.emailVerified = false;
    user.emailVerifiedAt = null;
    user.isGuest = true;
    user.accountLinked = false;
    user.unlinkedAt = now;
    user.recoveryCodeHash = newRecoveryCodeHash;
    user.updatedAt = now;
    this.data.userSessions = this.data.userSessions.filter((s) => s.userId !== userId);
    this.save();
    return user;
  }

  createSession(userId, rawToken, expiresAt) {
    const session = {
      id: randomUUID(),
      userId,
      tokenHash: hashToken(rawToken),
      expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
      createdAt: new Date().toISOString(),
    };
    this.data.userSessions.push(session);
    this.save();
    void pgUpsertSession(session);
    return session;
  }

  findSessionByToken(rawToken) {
    if (!rawToken) return null;
    const hashed = hashToken(rawToken);
    const session = this.data.userSessions.find((s) => s.tokenHash === hashed || s.token === rawToken);
    if (!session) return null;
    if (new Date(session.expiresAt) < new Date()) {
      this.data.userSessions = this.data.userSessions.filter((s) => s.id !== session.id);
      this.save();
      return null;
    }
    const user = this.findUserById(session.userId);
    return user ? { session, user } : null;
  }

  deleteSession(rawToken) {
    if (!rawToken) return;
    const hashed = hashToken(rawToken);
    this.data.userSessions = this.data.userSessions.filter((s) => s.tokenHash !== hashed && s.token !== rawToken);
    this.save();
    void pgDeleteSession(hashed);
  }

  deleteAllUserSessions(userId) {
    this.data.userSessions = this.data.userSessions.filter((s) => s.userId !== userId);
    this.save();
  }

  listUserSessions(userId) {
    const now = Date.now();
    this.data.userSessions = this.data.userSessions.filter((s) => new Date(s.expiresAt).getTime() > now);
    return this.data.userSessions
      .filter((s) => s.userId === userId)
      .map((s) => ({ id: s.id, createdAt: s.createdAt, expiresAt: s.expiresAt }));
  }

  revokeUserSessionById(userId, sessionId) {
    const before = this.data.userSessions.length;
    this.data.userSessions = this.data.userSessions.filter((s) => !(s.userId === userId && s.id === sessionId));
    if (this.data.userSessions.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  createAuthToken({ userId, type, tokenHash, expiresAt }) {
    const now = new Date().toISOString();
    for (const t of this.data.authTokens) {
      if (t.userId === userId && t.type === type && !t.usedAt) t.usedAt = now;
    }
    const record = {
      id: randomUUID(),
      userId,
      type,
      tokenHash,
      expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
      usedAt: null,
      createdAt: now,
    };
    this.data.authTokens.unshift(record);
    if (this.data.authTokens.length > 500) this.data.authTokens = this.data.authTokens.slice(0, 500);
    this.save();
    return record;
  }

  consumeAuthToken(type, tokenHash) {
    const now = new Date();
    const match = this.data.authTokens.find(
      (t) => t.type === type && t.tokenHash === tokenHash && !t.usedAt && new Date(t.expiresAt) > now
    );
    if (!match) return null;
    match.usedAt = now.toISOString();
    this.save();
    return { userId: match.userId };
  }

  markEmailVerified(userId) {
    const user = this.findUserById(userId);
    if (!user) return null;
    user.emailVerified = true;
    user.emailVerifiedAt = new Date().toISOString();
    user.updatedAt = new Date().toISOString();
    this.save();
    return user;
  }

  updateUserPassword(userId, passwordHash) {
    const user = this.findUserById(userId);
    if (!user) return null;
    user.passwordHash = passwordHash;
    user.updatedAt = new Date().toISOString();
    this.save();
    return user;
  }

  updateUserProfile(userId, updates) {
    const user = this.findUserById(userId);
    if (!user) return null;
    if (typeof updates.name === 'string') user.name = updates.name;
    if (typeof updates.nickname === 'string') user.nickname = updates.nickname;
    if (typeof updates.avatar === 'string') user.avatar = updates.avatar;
    if (typeof updates.onboardingCompleted === 'boolean') user.onboardingCompleted = updates.onboardingCompleted;
    if (typeof updates.analyticsOptOut === 'boolean') user.analyticsOptOut = updates.analyticsOptOut;
    if (typeof updates.region === 'string') user.region = updates.region;
    if (typeof updates.timezone === 'string') user.timezone = updates.timezone;
    if (typeof updates.locale === 'string') user.locale = updates.locale;
    if (updates.preferences) user.preferences = { ...(user.preferences || {}), ...updates.preferences };
    user.updatedAt = new Date().toISOString();
    this.save();
    return user;
  }

  // --- Quizzes & Versions ---
  getQuizzes(filter = {}) {
    let list = [...this.data.quizzes];
    if (filter.creatorId || filter.creatorEmail) {
      const em = filter.creatorEmail ? String(filter.creatorEmail).trim().toLowerCase() : null;
      list = list.filter((q) =>
        (filter.creatorId && q.creatorId === filter.creatorId) ||
        (em && q.creatorEmail && q.creatorEmail.toLowerCase() === em)
      );
    }
    if (!filter.includeArchived) list = list.filter((q) => !q.isArchived);
    if (filter.subject && filter.subject !== 'All games' && filter.subject !== 'All') {
      list = list.filter((q) => q.subject?.toLowerCase() === filter.subject.toLowerCase());
    }
    if (filter.category) {
      list = list.filter((q) => q.categoryId?.toLowerCase() === filter.category.toLowerCase());
    }
    if (filter.search) {
      const s = filter.search.toLowerCase();
      list = list.filter(
        (q) =>
          q.title?.toLowerCase().includes(s) ||
          q.description?.toLowerCase().includes(s) ||
          q.subject?.toLowerCase().includes(s)
      );
    }
    return list.map((quiz) => ({
      ...quiz,
      questions: this.data.questions
        .filter((q) => q.quizId === quiz.id)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    }));
  }

  getPublicQuizzes(filter = {}) {
    let list = this.data.quizzes.filter((q) => !q.isArchived && q.isPublished !== false);
    if (filter.subject && filter.subject !== 'All games' && filter.subject !== 'All') {
      list = list.filter((q) => q.subject?.toLowerCase() === filter.subject.toLowerCase());
    }
    if (filter.category) {
      list = list.filter((q) => q.categoryId?.toLowerCase() === filter.category.toLowerCase());
    }
    if (filter.search) {
      const s = filter.search.toLowerCase();
      list = list.filter(
        (q) =>
          q.title?.toLowerCase().includes(s) ||
          q.description?.toLowerCase().includes(s) ||
          q.subject?.toLowerCase().includes(s) ||
          q.creatorName?.toLowerCase().includes(s)
      );
    }
    list.sort((a, b) => (b.plays || 0) - (a.plays || 0) || new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    return list.map((quiz) => {
      const { creatorEmail: _email, shareToken: _tok, ...safeQuiz } = quiz;
      return {
        ...safeQuiz,
        questions: this.data.questions
          .filter((q) => q.quizId === quiz.id)
          .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
      };
    });
  }

  getQuizById(id) {
    const quiz = this.data.quizzes.find((q) => q.id === id);
    if (!quiz) return null;
    return {
      ...quiz,
      questions: this.data.questions
        .filter((q) => q.quizId === quiz.id)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    };
  }

  saveQuiz(quizData) {
    const quizId = quizData.id || `quiz-${Date.now()}`;
    const existingIndex = this.data.quizzes.findIndex((q) => q.id === quizId);
    const prev = existingIndex >= 0 ? this.data.quizzes[existingIndex] : null;
    const now = new Date().toISOString();

    const quizRecord = {
      id: quizId,
      title: quizData.title,
      description: quizData.description || '',
      categoryId: quizData.categoryId || (quizData.subject || 'general').toLowerCase(),
      subject: quizData.subject || 'Science',
      difficulty: quizData.difficulty || 'Medium',
      creatorId: prev ? (prev.creatorId ?? quizData.creatorId ?? null) : (quizData.creatorId || null),
      creatorEmail: prev ? (prev.creatorEmail ?? quizData.creatorEmail ?? null) : (quizData.creatorEmail || null),
      creatorName: prev ? (prev.creatorName ?? quizData.creatorName ?? 'Arena Host') : (quizData.creatorName || 'Arena Host'),
      isPublished: quizData.isPublished ?? true,
      plays: prev ? prev.plays || 0 : 0,
      isArchived: prev ? Boolean(prev.isArchived) : false,
      coverUrl: quizData.coverUrl !== undefined ? String(quizData.coverUrl || '') : (prev?.coverUrl || ''),
      shareToken: prev?.shareToken || null,
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now,
    };

    if (existingIndex >= 0) this.data.quizzes[existingIndex] = quizRecord;
    else this.data.quizzes.unshift(quizRecord);

    this.data.questions = this.data.questions.filter((q) => q.quizId !== quizId);
    quizData.questions.forEach((q, index) => {
      this.data.questions.push({
        id: q.id || `${quizId}-q${index + 1}`,
        quizId,
        type: q.type || 'mcq',
        prompt: q.prompt,
        options: Array.isArray(q.options) ? q.options : [],
        correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
        correctIndices: Array.isArray(q.correctIndices) && q.correctIndices.length > 0 ? q.correctIndices : [Number.isInteger(q.correctIndex) ? q.correctIndex : 0],
        acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [],
        ...(Number.isFinite(q.sliderMin) ? { sliderMin: q.sliderMin } : {}),
        ...(Number.isFinite(q.sliderMax) ? { sliderMax: q.sliderMax } : {}),
        ...(Number.isFinite(q.sliderCorrect) ? { sliderCorrect: q.sliderCorrect } : {}),
        ...(Number.isFinite(q.sliderTolerance) ? { sliderTolerance: q.sliderTolerance } : {}),
        explanation: q.explanation || '',
        hints: q.hints || [],
        timeLimit: q.timeLimit || 20,
        mediaType: q.mediaType || 'none',
        mediaUrl: q.mediaUrl || '',
        orderIndex: index,
      });
    });

    const versions = this.data.quizVersions.filter((v) => v.quizId === quizId);
    this.data.quizVersions.unshift({
      id: randomUUID(),
      quizId,
      versionNumber: versions.length + 1,
      snapshot: {
        title: quizRecord.title,
        description: quizRecord.description,
        subject: quizRecord.subject,
        difficulty: quizRecord.difficulty,
        questions: quizData.questions,
      },
      publishedAt: now,
    });

    this.save();
    const fullQuiz = this.getQuizById(quizId);
    void pgUpsertQuiz(fullQuiz);
    return fullQuiz;
  }

  deleteQuiz(quizId, actorId) {
    const quiz = this.data.quizzes.find((q) => q.id === quizId);
    if (!quiz) return { ok: false, error: 'Quiz not found' };
    const user = actorId ? this.findUserById(actorId) : null;
    const emailMatch = Boolean(user?.email && quiz.creatorEmail && user.email.toLowerCase() === quiz.creatorEmail.toLowerCase());
    if (actorId && quiz.creatorId !== actorId && !emailMatch && user?.role !== 'admin') {
      return { ok: false, error: 'Unauthorized to delete this quiz' };
    }
    this.data.quizzes = this.data.quizzes.filter((q) => q.id !== quizId);
    this.data.questions = this.data.questions.filter((q) => q.quizId !== quizId);
    this.save();
    void pgDeleteQuiz(quizId);
    return { ok: true };
  }

  duplicateQuiz(quizId, actorId) {
    const existing = this.getQuizById(quizId);
    if (!existing) return { ok: false, error: 'Quiz not found' };
    const user = this.findUserById(actorId);
    const emailMatch = Boolean(user?.email && existing.creatorEmail && user.email.toLowerCase() === existing.creatorEmail.toLowerCase());
    const isPublic = existing.isPublished !== false && !existing.isArchived;
    if (existing.creatorId !== actorId && !emailMatch && user?.role !== 'admin' && !isPublic) {
      return { ok: false, error: 'Unauthorized to duplicate this quiz' };
    }
    const newId = `quiz-${Date.now()}`;
    const cloned = this.saveQuiz({
      id: newId,
      title: `${existing.title} (Copy)`,
      description: existing.description,
      coverUrl: existing.coverUrl || '',
      categoryId: existing.categoryId,
      subject: existing.subject,
      difficulty: existing.difficulty,
      creatorId: actorId,
      creatorEmail: user?.email || null,
      creatorName: user?.name || existing.creatorName,
      questions: (existing.questions || []).map((q, idx) => ({ ...q, id: `${newId}-q${idx + 1}` })),
      isPublished: true,
    });
    return { ok: true, quiz: cloned };
  }

  /* ==================== SELF-PACED CHALLENGES / HOMEWORK ==================== */
  createChallenge({ quiz, title, creatorId, creatorName, deadlineAt = null, allowLate = false }) {
    if (!Array.isArray(this.data.challenges)) this.data.challenges = [];
    let code = String(randomInt(1000, 10000));
    let tries = 0;
    while (this.data.challenges.some((c) => c.code === code) && tries < 30) {
      code = String(randomInt(1000, 10000));
      tries += 1;
    }
    const now = new Date().toISOString();
    const record = {
      id: randomUUID(),
      code,
      quizId: quiz.id,
      title: String(title || quiz.title || 'Self-Paced Challenge').trim().slice(0, 180),
      creatorId,
      creatorName: creatorName || 'Host',
      deadlineAt: deadlineAt || null,
      allowLate: Boolean(allowLate),
      questions: (quiz.questions || []).map((q, idx) => ({ ...q, orderIndex: idx })),
      attempts: [],
      createdAt: now,
    };
    this.data.challenges.unshift(record);
    this.save();
    void pgUpsertChallenge(record);
    return record;
  }

  getChallengeByCode(rawCode) {
    const code = String(rawCode || '').trim();
    if (!Array.isArray(this.data.challenges)) return null;
    return this.data.challenges.find((c) => c.code === code) || null;
  }

  listChallengesByCreator(creatorId) {
    if (!Array.isArray(this.data.challenges)) return [];
    return this.data.challenges
      .filter((c) => c.creatorId === creatorId)
      .map((c) => ({
        id: c.id,
        code: c.code,
        quizId: c.quizId,
        title: c.title,
        deadlineAt: c.deadlineAt,
        allowLate: Boolean(c.allowLate),
        questionCount: (c.questions || []).length,
        attemptCount: (c.attempts || []).length,
        createdAt: c.createdAt,
      }));
  }

  recordChallengeAttempt(code, attempt) {
    const ch = this.getChallengeByCode(code);
    if (!ch) return null;
    if (!Array.isArray(ch.attempts)) ch.attempts = [];
    const entry = { id: randomUUID(), submittedAt: new Date().toISOString(), ...attempt };
    ch.attempts.push(entry);
    this.save();
    void pgUpsertChallenge(ch);
    return entry;
  }

  archiveQuiz(quizId, actorId) {
    const quiz = this.data.quizzes.find((q) => q.id === quizId);
    if (!quiz) return { ok: false, error: 'Quiz not found' };
    const user = this.findUserById(actorId);
    const emailMatch = Boolean(user?.email && quiz.creatorEmail && user.email.toLowerCase() === quiz.creatorEmail.toLowerCase());
    if (quiz.creatorId !== actorId && !emailMatch && user?.role !== 'admin') {
      return { ok: false, error: 'Unauthorized to archive this quiz' };
    }
    quiz.isArchived = !quiz.isArchived;
    quiz.updatedAt = new Date().toISOString();
    this.save();
    const full = this.getQuizById(quizId);
    void pgUpsertQuiz(full);
    return { ok: true, isArchived: quiz.isArchived, quiz: full };
  }

  patchQuiz(quizId, actorId, updates = {}) {
    const quiz = this.data.quizzes.find((q) => q.id === quizId);
    if (!quiz) return { ok: false, status: 404, error: 'Quiz not found' };
    const user = this.findUserById(actorId);
    const emailMatch = Boolean(user?.email && quiz.creatorEmail && user.email.toLowerCase() === quiz.creatorEmail.toLowerCase());
    if (quiz.creatorId !== actorId && !emailMatch && user?.role !== 'admin') {
      return { ok: false, status: 403, error: 'Unauthorized to modify this quiz' };
    }

    const now = new Date().toISOString();
    if (updates.title !== undefined) quiz.title = updates.title;
    if (updates.description !== undefined) quiz.description = updates.description;
    if (updates.subject !== undefined) {
      quiz.subject = updates.subject;
      quiz.categoryId = (updates.subject || 'general').toLowerCase();
    }
    if (updates.difficulty !== undefined) quiz.difficulty = updates.difficulty;
    if (updates.coverUrl !== undefined) quiz.coverUrl = String(updates.coverUrl || '');
    if (typeof updates.isPublished === 'boolean') quiz.isPublished = updates.isPublished;
    if (typeof updates.isArchived === 'boolean') quiz.isArchived = updates.isArchived;
    quiz.updatedAt = now;

    if (Array.isArray(updates.questions)) {
      this.data.questions = this.data.questions.filter((q) => q.quizId !== quizId);
      updates.questions.forEach((q, index) => {
        this.data.questions.push({
          id: q.id || `${quizId}-q${index + 1}`,
          quizId,
          type: q.type || 'mcq',
          prompt: q.prompt,
          options: Array.isArray(q.options) ? q.options : [],
          correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
          correctIndices: Array.isArray(q.correctIndices) && q.correctIndices.length > 0 ? q.correctIndices : [Number.isInteger(q.correctIndex) ? q.correctIndex : 0],
          acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [],
          ...(Number.isFinite(q.sliderMin) ? { sliderMin: q.sliderMin } : {}),
          ...(Number.isFinite(q.sliderMax) ? { sliderMax: q.sliderMax } : {}),
          ...(Number.isFinite(q.sliderCorrect) ? { sliderCorrect: q.sliderCorrect } : {}),
          ...(Number.isFinite(q.sliderTolerance) ? { sliderTolerance: q.sliderTolerance } : {}),
          explanation: q.explanation || '',
          hints: q.hints || [],
          timeLimit: q.timeLimit || 20,
          mediaType: q.mediaType || 'none',
          mediaUrl: q.mediaUrl || '',
          orderIndex: index,
        });
      });
    }

    if (updates.title !== undefined || updates.description !== undefined || Array.isArray(updates.questions)) {
      const fullAfter = this.getQuizById(quizId);
      const versions = this.data.quizVersions.filter((v) => v.quizId === quizId);
      this.data.quizVersions.unshift({
        id: randomUUID(),
        quizId,
        versionNumber: versions.length + 1,
        snapshot: {
          title: fullAfter.title,
          description: fullAfter.description,
          subject: fullAfter.subject,
          difficulty: fullAfter.difficulty,
          questions: fullAfter.questions,
        },
        publishedAt: now,
      });
    }

    this.save();
    const updated = this.getQuizById(quizId);
    void pgUpsertQuiz(updated);
    return { ok: true, quiz: updated, isArchived: Boolean(updated.isArchived) };
  }

  getQuizVersions(quizId, actorId) {
    const quiz = this.getQuizById(quizId);
    const actor = this.findUserById(actorId);
    if (!quiz || (quiz.creatorId !== actorId && actor?.role !== 'admin')) {
      return { ok: false, error: 'Unauthorized or quiz not found.' };
    }
    return { ok: true, versions: this.data.quizVersions.filter((v) => v.quizId === quizId) };
  }

  getOrCreateShareToken(quizId, actorId) {
    const quiz = this.data.quizzes.find((q) => q.id === quizId);
    const actor = this.findUserById(actorId);
    if (!quiz || (quiz.creatorId !== actorId && actor?.role !== 'admin')) {
      return { ok: false, error: 'Unauthorized or quiz not found.' };
    }
    if (!quiz.shareToken) {
      quiz.shareToken = randomUUID().replace(/-/g, '').slice(0, 16);
      this.save();
    }
    return { ok: true, shareToken: quiz.shareToken };
  }

  // --- Games & Achievements ---
  getRecentGames(limit = 10) {
    return this.data.gameSessions.slice(0, limit);
  }

  getGamesForUser(userId, limit = 15) {
    const participantSessionIds = new Set(
      this.data.gameParticipants.filter((p) => p.userId === userId).map((p) => p.sessionId)
    );
    return this.data.gameSessions
      .filter((game) => game.hostUserId === userId || participantSessionIds.has(game.id))
      .slice(0, limit);
  }

  getGameDetails(sessionId) {
    const session = this.data.gameSessions.find((item) => item.id === sessionId);
    if (!session) return null;
    return {
      session,
      participants: this.data.gameParticipants.filter((item) => item.sessionId === sessionId),
    };
  }

  getUserProfile(userId) {
    return this.data.userProfiles.find((p) => p.userId === userId) || null;
  }

  getUserAchievements(userId) {
    const earned = this.data.userAchievements.filter((item) => item.userId === userId);
    return earned
      .map((item) => ({
        ...item,
        achievement: this.data.achievements.find((a) => a.id === item.achievementId) || null,
      }))
      .filter((item) => item.achievement);
  }

  getAchievementProgress(userId) {
    const profile = this.getUserProfile(userId);
    const earned = new Set(this.data.userAchievements.filter((item) => item.userId === userId).map((item) => item.achievementId));
    const gamesPlayed = profile?.gamesPlayed || 0;
    const gamesWon = profile?.gamesWon || 0;
    return this.data.achievements.map((achievement) => {
      const target = achievement.id === 'five-games' ? 5 : 1;
      const current = achievement.id === 'five-games' ? gamesPlayed : achievement.id === 'first-win' ? gamesWon : earned.has(achievement.id) ? target : 0;
      return { achievement, current: Math.min(current, target), target, unlocked: earned.has(achievement.id) };
    });
  }

  addXp(userId, xpAmount) {
    const profile = this.getUserProfile(userId);
    if (profile) {
      profile.xp += xpAmount;
      profile.level = Math.floor(profile.xp / 250) + 1;
      profile.lastActiveAt = new Date().toISOString();
      this.save();
    }
  }

  // --- Classrooms (Open-source for educators) ---
  createClassroom({ educatorId, name, subject }) {
    const code = generateSecureCode(6);
    const classroom = {
      id: randomUUID(),
      educatorId,
      name,
      code,
      subject,
      createdAt: new Date().toISOString(),
    };
    this.data.classrooms.push(classroom);
    this.save();
    return classroom;
  }

  getClassroomsForEducator(educatorId) {
    return this.data.classrooms.filter((c) => c.educatorId === educatorId);
  }

  getClassroomByCode(code) {
    return this.data.classrooms.find((c) => c.code.toUpperCase() === String(code || '').trim().toUpperCase()) || null;
  }

  joinClassroom(userId, code) {
    const classroom = this.getClassroomByCode(code);
    if (!classroom) return { ok: false, error: 'Classroom with that invite code was not found.' };
    if (this.data.classroomMembers.some((m) => m.classroomId === classroom.id && m.studentId === userId)) {
      return { ok: true, classroom, alreadyMember: true };
    }
    const membership = { id: randomUUID(), classroomId: classroom.id, studentId: userId, joinedAt: new Date().toISOString() };
    this.data.classroomMembers.push(membership);
    this.save();
    return { ok: true, classroom, membership };
  }

  getClassroomMembers(classroomId) {
    return this.data.classroomMembers
      .filter((m) => m.classroomId === classroomId)
      .map((m) => {
        const user = this.findUserById(m.studentId);
        const profile = user ? this.getUserProfile(user.id) : null;
        return {
          id: m.id,
          studentId: m.studentId,
          joinedAt: m.joinedAt,
          name: user?.name || 'Student',
          studentName: user?.name || 'Student',
          avatar: user?.avatar || 'kaelen',
          xp: profile?.xp || 0,
          level: profile?.level || 1,
        };
      });
  }

  getClassroomResults(classroomId, viewerId) {
    const classroom = this.data.classrooms.find((c) => c.id === classroomId);
    if (!classroom) return { ok: false, error: 'Classroom not found.' };
    const isEducator = classroom.educatorId === viewerId;
    const isMember = this.data.classroomMembers.some((m) => m.classroomId === classroomId && m.studentId === viewerId);
    if (!isEducator && !isMember) return { ok: false, error: 'You are not a member of this classroom.' };
    const quizIds = new Set(this.data.classroomAssignments.filter((a) => a.classroomId === classroomId).map((a) => a.quizId));
    const sessions = this.data.gameSessions.filter((s) => quizIds.has(s.quizId));
    const sessionIds = new Set(sessions.map((s) => s.id));
    const participants = this.data.gameParticipants.filter((p) => sessionIds.has(p.sessionId));
    return {
      ok: true,
      sessions,
      participants: isEducator ? participants : participants.filter((p) => p.userId === viewerId),
    };
  }

  getClassroomAnalytics(classroomId, viewerId) {
    const classroom = this.data.classrooms.find((c) => c.id === classroomId);
    if (!classroom) return { ok: false, error: 'Classroom not found.' };
    if (classroom.educatorId !== viewerId) return { ok: false, error: 'Only the classroom educator can view analytics.' };
    const members = this.data.classroomMembers.filter((m) => m.classroomId === classroomId);
    const assignments = this.data.classroomAssignments.filter((a) => a.classroomId === classroomId);
    const quizIds = new Set(assignments.map((a) => a.quizId));
    const sessions = this.data.gameSessions.filter((s) => quizIds.has(s.quizId));
    const participants = this.data.gameParticipants.filter((p) => sessions.some((s) => s.id === p.sessionId));
    const studentMap = new Map();
    for (const p of participants) {
      if (!p.userId) continue;
      const cur = studentMap.get(p.userId) || { games: 0, totalScore: 0 };
      cur.games += 1;
      cur.totalScore += p.score || 0;
      studentMap.set(p.userId, cur);
    }
    const memberMetrics = members.map((m) => {
      const u = this.findUserById(m.studentId);
      const stat = studentMap.get(m.studentId) || { games: 0, totalScore: 0 };
      return {
        studentId: m.studentId,
        name: u?.name || 'Student',
        gamesPlayed: stat.games,
        averageScore: stat.games ? Math.round(stat.totalScore / stat.games) : 0,
      };
    });
    return {
      ok: true,
      classroom: { id: classroom.id, name: classroom.name, subject: classroom.subject, code: classroom.code },
      totalMembers: members.length,
      totalAssignments: assignments.length,
      totalSessions: sessions.length,
      summary: { enrolledStudents: members.length, assignments: assignments.length, completedMatches: sessions.length },
      assignments: assignments.map((a) => ({
        ...a,
        completions: sessions.filter((s) => s.quizId === a.quizId).length,
      })),
      totals: { memberCount: members.length, assignmentCount: assignments.length, completedMatches: sessions.length },
      memberMetrics,
    };
  }

  createClassroomAssignment({ classroomId, quizId, educatorId, dueAt }) {
    const classroom = this.data.classrooms.find((c) => c.id === classroomId);
    if (!classroom) return { ok: false, error: 'Classroom not found.' };
    if (classroom.educatorId !== educatorId) return { ok: false, error: 'Only the classroom owner can assign quizzes.' };
    const quiz = this.getQuizById(quizId);
    if (!quiz) return { ok: false, error: 'Quiz not found.' };
    if (quiz.creatorId !== educatorId) return { ok: false, error: 'You can only assign quizzes you created.' };
    const assignment = {
      id: randomUUID(),
      classroomId,
      quizId,
      quizTitle: quiz.title,
      educatorId,
      status: 'assigned',
      dueAt: dueAt || null,
      createdAt: new Date().toISOString(),
    };
    this.data.classroomAssignments.unshift(assignment);
    this.save();
    return { ok: true, assignment };
  }

  getClassroomAssignments(classroomId, viewerId) {
    const raw = this.data.classroomAssignments.filter((a) => a.classroomId === classroomId);
    if (viewerId === undefined) return raw;
    const classroom = this.data.classrooms.find((c) => c.id === classroomId);
    if (!classroom) return { ok: false, error: 'Classroom not found.' };
    const isEducator = classroom.educatorId === viewerId;
    const isMember = this.data.classroomMembers.some((m) => m.classroomId === classroomId && m.studentId === viewerId);
    if (!isEducator && !isMember) return { ok: false, error: 'Unauthorized.' };
    return {
      ok: true,
      assignments: raw.map((a) => {
        const quiz = this.getQuizById(a.quizId);
        const safeQuiz = quiz && !isEducator
          ? { ...quiz, questions: (quiz.questions || []).map(({ correctIndex, explanation, ...rest }) => rest) }
          : quiz;
        return { ...a, quiz: safeQuiz };
      }),
    };
  }

  closeClassroomAssignment(assignmentId, educatorId) {
    const assignment = this.data.classroomAssignments.find((a) => a.id === assignmentId);
    if (!assignment) return { ok: false, error: 'Assignment not found.' };
    if (assignment.educatorId !== educatorId) return { ok: false, error: 'Unauthorized.' };
    assignment.status = 'closed';
    assignment.closedAt = new Date().toISOString();
    this.save();
    return { ok: true, assignment };
  }

  submitClassroomAssignmentAttempt({ classroomId, assignmentId, studentId, answers }) {
    const classroom = this.data.classrooms.find((c) => c.id === classroomId);
    if (!classroom) return { ok: false, error: 'Classroom not found.' };
    const isMember = classroom.educatorId === studentId || this.data.classroomMembers.some((m) => m.classroomId === classroomId && m.studentId === studentId);
    if (!isMember) return { ok: false, error: 'Join this classroom before submitting assignments.' };
    const assignment = this.data.classroomAssignments.find((a) => a.id === assignmentId && a.classroomId === classroomId);
    if (!assignment) return { ok: false, error: 'Assignment not found.' };
    if (assignment.status === 'closed') return { ok: false, error: 'This assignment is closed.' };
    const quiz = this.getQuizById(assignment.quizId);
    if (!quiz || !quiz.questions?.length) return { ok: false, error: 'Assigned quiz is unavailable.' };

    const submitted = Array.isArray(answers) ? answers : [];
    let correctCount = 0;
    const review = quiz.questions.map((q, idx) => {
      const chosen = Number(submitted[idx]);
      const allowed = Array.isArray(q.correctIndices) && q.correctIndices.length > 0 ? q.correctIndices : [q.correctIndex];
      const isCorrect = Number.isInteger(chosen) && allowed.includes(chosen);
      if (isCorrect) correctCount += 1;
      return { questionId: q.id, chosen: Number.isInteger(chosen) ? chosen : null, correctIndex: q.correctIndex, correctIndices: allowed, isCorrect };
    });
    const totalQuestions = quiz.questions.length;
    const score = Math.round((correctCount / totalQuestions) * 100);
    const existingIdx = this.data.classroomAssignmentProgress.findIndex((r) => r.assignmentId === assignmentId && r.studentId === studentId);
    const record = {
      id: existingIdx >= 0 ? this.data.classroomAssignmentProgress[existingIdx].id : randomUUID(),
      assignmentId,
      classroomId,
      studentId,
      score,
      correctCount,
      totalQuestions,
      answers: review,
      submittedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) this.data.classroomAssignmentProgress[existingIdx] = record;
    else this.data.classroomAssignmentProgress.unshift(record);
    this.save();
    return { ok: true, result: record };
  }

  saveMatchCheckpoint(checkpoint) {
    // Keep temporary live match state strictly in server memory (no disk/DB writes).
    if (!Array.isArray(this.data.matchCheckpoints)) this.data.matchCheckpoints = [];
    const idx = this.data.matchCheckpoints.findIndex((c) => c.roomCode === checkpoint.roomCode);
    const entry = { ...checkpoint, updatedAt: new Date().toISOString() };
    if (idx >= 0) this.data.matchCheckpoints[idx] = entry;
    else this.data.matchCheckpoints.push(entry);
    return entry;
  }

  deleteMatchCheckpoint(roomCode) {
    if (!Array.isArray(this.data.matchCheckpoints)) return;
    this.data.matchCheckpoints = this.data.matchCheckpoints.filter((c) => c.roomCode !== roomCode);
  }

  getMatchCheckpoints() {
    const cutoff = Date.now() - 60 * 60 * 1000;
    return (this.data.matchCheckpoints || []).filter((c) => new Date(c.updatedAt || 0).getTime() >= cutoff);
  }

  getAdminOverview() {
    return {
      quizzes: this.data.quizzes.slice(0, 100).map((q) => ({ id: q.id, title: q.title, subject: q.subject, difficulty: q.difficulty, creatorName: q.creatorName, plays: q.plays || 0, isArchived: Boolean(q.isArchived) })),
      classrooms: this.data.classrooms.slice(0, 100).map((c) => ({ id: c.id, name: c.name, code: c.code, subject: c.subject, memberCount: this.data.classroomMembers.filter((m) => m.classroomId === c.id).length })),
      tournaments: this.data.tournaments.slice(0, 100).map((t) => ({ id: t.id, title: t.title, format: t.format, status: t.status, participants: (t.participants || []).length, inviteCode: t.inviteCode })),
    };
  }

  // --- Moderation, Admin & Deletion ---
  deleteUser(userId) {
    const ownedClassroomIds = this.data.classrooms.filter((c) => c.educatorId === userId).map((c) => c.id);
    const ownedQuizIds = this.data.quizzes.filter((q) => q.creatorId === userId).map((q) => q.id);
    this.data.users = this.data.users.filter((u) => u.id !== userId);
    this.data.userSessions = this.data.userSessions.filter((s) => s.userId !== userId);
    this.data.userProfiles = this.data.userProfiles.filter((p) => p.userId !== userId);
    this.data.quizzes = this.data.quizzes.filter((q) => !ownedQuizIds.includes(q.id));
    this.data.questions = this.data.questions.filter((q) => !ownedQuizIds.includes(q.quizId));
    this.data.classrooms = this.data.classrooms.filter((c) => c.educatorId !== userId);
    this.data.classroomMembers = this.data.classroomMembers.filter((m) => m.studentId !== userId && !ownedClassroomIds.includes(m.classroomId));
    this.data.classroomAssignments = this.data.classroomAssignments.filter(
      (a) => a.educatorId !== userId && !ownedClassroomIds.includes(a.classroomId) && !ownedQuizIds.includes(a.quizId)
    );
    this.data.friendships = this.data.friendships.filter((f) => f.requesterId !== userId && f.addresseeId !== userId);
    this.data.authTokens = this.data.authTokens.filter((t) => t.userId !== userId);
    this.save();
    return true;
  }

  createReport({ reporterId, targetType, targetId, reason }) {
    const report = {
      id: randomUUID(),
      reporterId: reporterId || null,
      targetType,
      targetId,
      reason,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.data.contentReports.unshift(report);
    this.save();
    return report;
  }

  getReports(status) {
    return status ? this.data.contentReports.filter((r) => r.status === status) : this.data.contentReports;
  }

  updateReportStatus(reportId, status) {
    const r = this.data.contentReports.find((item) => item.id === reportId);
    if (r) {
      r.status = status;
      this.save();
    }
    return r || null;
  }

  getAllUsers(search = '') {
    const q = search.trim().toLowerCase();
    return this.data.users
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.role.toLowerCase().includes(q))
      .map((u) => {
        const profile = this.getUserProfile(u.id);
        return {
          id: u.id, email: u.email, name: u.name, role: u.role,
          suspendedAt: u.suspendedAt || null, avatar: u.avatar, createdAt: u.createdAt,
          xp: profile?.xp || 0, level: profile?.level || 1,
        };
      });
  }

  updateUserRole(userId, newRole) {
    const user = this.findUserById(userId);
    if (!user) return null;
    user.role = newRole;
    user.updatedAt = new Date().toISOString();
    this.save();
    return user;
  }

  updateUserSuspension(userId, suspended, reason) {
    const user = this.findUserById(userId);
    if (!user) return null;
    user.suspendedAt = suspended ? new Date().toISOString() : null;
    user.suspensionReason = suspended ? (reason || 'Suspended by administrator') : null;
    user.updatedAt = new Date().toISOString();
    this.save();
    return user;
  }

  getAuditLogs(limit = 100) {
    return this.data.auditLogs.slice(0, Math.min(200, Math.max(1, limit)));
  }

  logAudit(actorId, action, targetType, targetId, metadata = {}) {
    const log = { id: randomUUID(), actorId, action, targetType, targetId, metadata, createdAt: new Date().toISOString() };
    this.data.auditLogs.unshift(log);
    this.save();
    return log;
  }

  // --- Analytics, Diagnostics & Intelligence ---
  recordAnalyticsEvent({ event, mode = null, role = null }) {
    const record = { id: randomUUID(), event, mode, role, createdAt: new Date().toISOString() };
    this.data.analyticsEvents.unshift(record);
    if (this.data.analyticsEvents.length > 2000) this.data.analyticsEvents = this.data.analyticsEvents.slice(0, 2000);
    this.save();
    return record;
  }

  getAnalyticsSummary() {
    const byEvent = {};
    const byMode = {};
    for (const item of this.data.analyticsEvents) {
      byEvent[item.event] = (byEvent[item.event] || 0) + 1;
      if (item.mode) byMode[item.mode] = (byMode[item.mode] || 0) + 1;
    }
    return { totalEvents: this.data.analyticsEvents.length, byEvent, byMode, recent: this.data.analyticsEvents.slice(0, 25) };
  }

  recordErrorLog({ level = 'error', source, message, correlationId = null, path: routePath = null }) {
    const record = {
      id: randomUUID(),
      level,
      source,
      message: String(message).slice(0, 400),
      correlationId,
      path: routePath ? String(routePath).slice(0, 200) : null,
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    this.data.errorLogs.unshift(record);
    if (this.data.errorLogs.length > 1000) this.data.errorLogs = this.data.errorLogs.slice(0, 1000);
    this.save();
    return record;
  }

  getErrorLogs(limit = 50) {
    return this.data.errorLogs.slice(0, Math.min(200, Math.max(1, limit)));
  }

  resolveErrorLog(id) {
    const entry = this.data.errorLogs.find((e) => e.id === id);
    if (entry) {
      entry.resolved = true;
      this.save();
    }
    return entry || null;
  }

  getProductIntelligence() {
    const now = Date.now();
    const dau = this.data.userProfiles.filter((p) => now - new Date(p.lastActiveAt || 0).getTime() <= 86400_000).length;
    const mau = this.data.userProfiles.filter((p) => now - new Date(p.lastActiveAt || 0).getTime() <= 30 * 86400_000).length;
    const activated = this.data.userProfiles.filter((p) => (p.gamesPlayed || 0) > 0).length;
    return {
      totalUsers: this.data.users.length,
      dau,
      mau,
      activationRatePct: this.data.users.length > 0 ? Math.round((activated / this.data.users.length) * 100) : 0,
      totalQuizzes: this.data.quizzes.length,
      totalMatches: this.data.gameSessions.length,
      totalTournaments: this.data.tournaments.length,
    };
  }

  // --- Rankings, Challenges, Tournaments, Social ---
  getLeaderboard(limit = 10) {
    return this.getLeaderboardScoped(limit, { scope: 'all', region: 'global' });
  }

  getLeaderboardScoped(limit = 10, { scope = 'all', region = 'global' } = {}) {
    const regLower = String(region || 'global').toLowerCase();
    const cutoff = scope === 'weekly' ? Date.now() - 7 * 86400_000 : scope === 'seasonal' ? Date.now() - 90 * 86400_000 : 0;

    if (scope === 'all') {
      return [...this.data.userProfiles]
        .filter((p) => {
          // Hide brand-new / zero-activity test accounts from the public leaderboard
          if ((p.xp || 0) <= 0 && (p.totalPoints || 0) <= 0 && (p.gamesPlayed || 0) <= 0) return false;
          const u = this.findUserById(p.userId);
          if (!u) return false;
          if (regLower === 'global') return true;
          return (u.region || 'global').toLowerCase() === regLower;
        })
        .sort((a, b) => (b.xp || 0) - (a.xp || 0) || (b.totalPoints || 0) - (a.totalPoints || 0))
        .slice(0, limit)
        .map((p, i) => {
          const u = this.findUserById(p.userId);
          return {
            rank: i + 1, userId: p.userId, name: u?.nickname || u?.name || 'Player', avatar: u?.avatar || 'kaelen',
            region: u?.region || 'global', xp: p.xp || 0, totalPoints: p.totalPoints || 0, level: p.level || 1,
            gamesPlayed: p.gamesPlayed || 0, gamesWon: p.gamesWon || 0, streak: p.currentStreak || 0,
            isGuest: Boolean(u?.isGuest), accountLinked: Boolean(u?.accountLinked),
          };
        });
    }

    const recentIds = new Set(
      this.data.gameSessions.filter((s) => new Date(s.endedAt || s.startedAt).getTime() >= cutoff).map((s) => s.id)
    );
    const xpMap = new Map();
    for (const p of this.data.gameParticipants) {
      if (p.userId && recentIds.has(p.sessionId)) {
        xpMap.set(p.userId, (xpMap.get(p.userId) || 0) + Math.max(10, Math.round((p.score || 0) * 0.25)));
      }
    }
    return [...xpMap.entries()]
      .map(([userId, xp]) => ({ userId, xp, u: this.findUserById(userId), profile: this.getUserProfile(userId) }))
      .filter((r) => r.u && (regLower === 'global' || (r.u.region || 'global').toLowerCase() === regLower))
      .sort((a, b) => b.xp - a.xp)
      .slice(0, limit)
      .map((r, i) => ({
        rank: i + 1, userId: r.userId, name: r.u.nickname || r.u.name, avatar: r.u.avatar || 'kaelen',
        region: r.u.region || 'global', xp: r.xp, totalPoints: r.profile?.totalPoints || 0, level: r.profile?.level || 1,
        gamesWon: r.profile?.gamesWon || 0, streak: r.profile?.currentStreak || 0,
        isGuest: Boolean(r.u?.isGuest), accountLinked: Boolean(r.u?.accountLinked),
      }));
  }

  getUserChallenges(userId) {
    const profile = this.getUserProfile(userId);
    const quizzesCount = this.data.quizzes.filter((q) => q.creatorId === userId).length;
    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = Date.now() - 7 * 86400_000;
    const isMember = (s) => s.hostUserId === userId || this.data.gameParticipants.some((p) => p.sessionId === s.id && p.userId === userId);
    const matchesToday = this.data.gameSessions.filter((s) => String(s.endedAt || s.startedAt).slice(0, 10) === today && isMember(s)).length;
    const matchesWeek = this.data.gameSessions.filter((s) => new Date(s.endedAt || s.startedAt).getTime() >= weekAgo && isMember(s)).length;

    return [
      { id: 'daily-match', cadence: 'daily', title: 'Daily Arena Contender', description: 'Complete or host 1 live match today.', progress: Math.min(1, matchesToday), target: 1, completed: matchesToday >= 1, rewardLabel: '+50 Match XP' },
      { id: 'weekly-author', cadence: 'weekly', title: 'Quiz Architect', description: 'Author at least 2 original quizzes in Studio.', progress: Math.min(2, quizzesCount), target: 2, completed: quizzesCount >= 2, rewardLabel: 'Creator Badge' },
      { id: 'weekly-warrior', cadence: 'weekly', title: 'Weekly Five', description: 'Complete 5 live matches this week.', progress: Math.min(5, matchesWeek), target: 5, completed: matchesWeek >= 5, rewardLabel: 'Seasonal Emblem' },
      { id: 'streak-keeper', cadence: 'weekly', title: 'Daily Streak Keeper', description: 'Maintain a 3-day active streak.', progress: Math.min(3, profile?.currentStreak || 0), target: 3, completed: (profile?.currentStreak || 0) >= 3, rewardLabel: 'Aura Flair' },
    ];
  }

  createTournament({ organizerId, organizerName, title, format = 'knockout', quizId, isPrivate = false, maxParticipants = 8, region = 'global' }) {
    const quiz = this.getQuizById(quizId);
    if (!quiz || quiz.creatorId !== organizerId) {
      return { ok: false, error: 'You can only attach quizzes you authored to a tournament.' };
    }
    const inviteCode = `TRN${generateSecureCode(5)}`;
    const tournament = {
      id: randomUUID(),
      title,
      format,
      organizerId,
      organizerName,
      quizId: quiz.id,
      quizTitle: quiz.title,
      inviteCode,
      isPrivate: Boolean(isPrivate),
      maxParticipants: Math.min(32, Math.max(2, maxParticipants)),
      region,
      status: 'registration',
      participants: [],
      matches: [],
      winnerId: null,
      createdAt: new Date().toISOString(),
    };
    this.data.tournaments.unshift(tournament);
    this.save();
    return { ok: true, tournament };
  }

  listTournaments(viewerId = null) {
    return this.data.tournaments.filter(
      (t) => !t.isPrivate || (viewerId && (t.organizerId === viewerId || t.participants.some((p) => p.userId === viewerId)))
    );
  }

  joinTournament(tournamentIdOrCode, user) {
    const t = this.data.tournaments.find(
      (item) => item.id === tournamentIdOrCode || item.inviteCode.toUpperCase() === String(tournamentIdOrCode).trim().toUpperCase()
    );
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.status !== 'registration') return { ok: false, error: 'Tournament registration is closed.' };
    if (t.participants.some((p) => p.userId === user.id)) return { ok: true, tournament: t, alreadyJoined: true };
    if (t.participants.length >= t.maxParticipants) return { ok: false, error: 'Tournament bracket is full.' };
    t.participants.push({ userId: user.id, name: user.name, avatar: user.avatar || 'kaelen', wins: 0, points: 0, eliminated: false });
    this.save();
    return { ok: true, tournament: t };
  }

  startTournament(tournamentId, actorId) {
    const t = this.data.tournaments.find((item) => item.id === tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.organizerId !== actorId) return { ok: false, error: 'Only the tournament organizer can start the bracket.' };
    if (t.status !== 'registration') return { ok: false, error: 'Tournament cannot be started in its current state.' };
    if (t.participants.length < 2) return { ok: false, error: 'Need at least 2 competitors to start.' };
    const matches = [];
    if (t.format === 'league') {
      for (let i = 0; i < t.participants.length; i += 1) {
        for (let j = i + 1; j < t.participants.length; j += 1) {
          matches.push({ id: randomUUID(), round: 1, playerAId: t.participants[i].userId, playerBId: t.participants[j].userId, winnerId: null, status: 'pending' });
        }
      }
    } else {
      for (let i = 0; i < t.participants.length; i += 2) {
        const a = t.participants[i];
        const b = t.participants[i + 1] || null;
        matches.push({ id: randomUUID(), round: 1, playerAId: a.userId, playerBId: b ? b.userId : null, winnerId: b ? null : a.userId, status: b ? 'pending' : 'completed' });
      }
    }
    t.matches = matches;
    t.status = 'active';
    this.save();
    return { ok: true, tournament: t };
  }

  recordTournamentMatchWinner(tournamentId, matchId, winnerId, actorId) {
    const t = this.data.tournaments.find((item) => item.id === tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.organizerId !== actorId) return { ok: false, error: 'Only the organizer can record results.' };
    if (t.status !== 'active') return { ok: false, error: 'Cannot record results unless tournament is active.' };
    const match = t.matches.find((m) => m.id === matchId);
    if (!match) return { ok: false, error: 'Match not found.' };
    if (winnerId !== match.playerAId && winnerId !== match.playerBId) {
      return { ok: false, error: 'Winner must be a participant in this match.' };
    }
    match.winnerId = winnerId;
    match.status = 'completed';
    const w = t.participants.find((p) => p.userId === winnerId);
    if (w) { w.wins += 1; w.points += 100; }
    const loserId = match.playerAId === winnerId ? match.playerBId : match.playerAId;
    if (loserId && t.format === 'knockout') {
      const l = t.participants.find((p) => p.userId === loserId);
      if (l) l.eliminated = true;
    }
    if (!t.matches.some((m) => m.status === 'pending')) {
      if (t.format === 'league') {
        const sorted = [...t.participants].sort((a, b) => b.wins - a.wins || b.points - a.points);
        t.winnerId = sorted[0]?.userId || null;
        t.status = 'completed';
      } else {
        const survivors = t.participants.filter((p) => !p.eliminated);
        if (survivors.length <= 1) {
          t.winnerId = survivors[0]?.userId || winnerId;
          t.status = 'completed';
        } else {
          const nextRound = Math.max(...t.matches.map((m) => m.round)) + 1;
          for (let i = 0; i < survivors.length; i += 2) {
            const a = survivors[i];
            const b = survivors[i + 1] || null;
            t.matches.push({ id: randomUUID(), round: nextRound, playerAId: a.userId, playerBId: b ? b.userId : null, winnerId: b ? null : a.userId, status: b ? 'pending' : 'completed' });
          }
        }
      }
      if (t.status === 'completed' && t.winnerId) this.addXp(t.winnerId, 150);
    }
    this.save();
    return { ok: true, tournament: t };
  }

  cancelTournament(tournamentId, actorId) {
    const t = this.data.tournaments.find((item) => item.id === tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found.' };
    if (t.organizerId !== actorId) return { ok: false, error: 'Only the organizer can cancel this tournament.' };
    if (t.status === 'completed') return { ok: false, error: 'Completed tournaments cannot be cancelled.' };
    if (t.status === 'cancelled') return { ok: false, error: 'Tournament is already cancelled.' };
    t.status = 'cancelled';
    this.save();
    return { ok: true, tournament: t };
  }

  sendFriendRequest(requesterId, targetIdentifier) {
    const cleaned = String(targetIdentifier || '').trim();
    if (!cleaned) return { ok: false, error: 'Player identifier is required.' };
    const target = this.findUserById(cleaned)
      || this.findUserByEmail(cleaned)
      || this.data.users.find((u) => (u.nickname || u.name || '').toLowerCase() === cleaned.toLowerCase());
    if (!target) return { ok: false, error: 'Player not found.' };
    if (target.id === requesterId) return { ok: false, error: 'You cannot add yourself.' };
    const existing = this.data.friendships.find(
      (f) => (f.requesterId === requesterId && f.addresseeId === target.id) || (f.requesterId === target.id && f.addresseeId === requesterId)
    );
    if (existing) {
      if (existing.status === 'blocked') return { ok: false, error: 'Connection unavailable.' };
      return { ok: true, friendship: existing, alreadyExists: true };
    }
    const friendship = { id: randomUUID(), requesterId, addresseeId: target.id, status: 'pending', createdAt: new Date().toISOString() };
    this.data.friendships.unshift(friendship);
    this.save();
    return { ok: true, friendship };
  }

  updateFriendship(userId, friendshipId, action) {
    const f = this.data.friendships.find((item) => item.id === friendshipId);
    if (!f || (f.requesterId !== userId && f.addresseeId !== userId)) {
      return { ok: false, error: 'Not authorized to update this connection.' };
    }
    if (action === 'decline' || action === 'remove') {
      this.data.friendships = this.data.friendships.filter((item) => item.id !== friendshipId);
    } else if (action === 'accept') {
      if (f.addresseeId !== userId) return { ok: false, error: 'Only the recipient can accept a request.' };
      if (f.status === 'blocked') return { ok: false, error: 'Connection unavailable.' };
      if (!this.findUserById(f.requesterId)) {
        this.data.friendships = this.data.friendships.filter((item) => item.id !== friendshipId);
        this.save();
        return { ok: false, error: 'Sender no longer exists.' };
      }
      f.status = 'accepted';
    } else if (action === 'block') {
      f.status = 'blocked';
      f.blockedBy = userId;
    } else {
      return { ok: false, error: 'Unsupported friendship action.' };
    }
    this.save();
    return { ok: true };
  }

  getSocialGraph(userId) {
    const friendships = this.data.friendships
      .filter((f) => f.requesterId === userId || f.addresseeId === userId)
      .map((f) => {
        const peerId = f.requesterId === userId ? f.addresseeId : f.requesterId;
        const peer = this.findUserById(peerId);
        const profile = peer ? this.getUserProfile(peer.id) : null;
        return {
          id: f.id,
          status: f.status,
          direction: f.requesterId === userId ? 'outgoing' : 'incoming',
          peer: peer ? { id: peer.id, name: peer.name, avatar: peer.avatar, level: profile?.level || 1, xp: profile?.xp || 0 } : null,
        };
      })
      .filter((item) => item.peer);
    const clans = this.data.clans.filter((c) => c.members.some((m) => m.userId === userId));
    return { friendships, clans };
  }

  createClan(owner, { name, tag, description = '' }) {
    const inviteCode = `CLN${generateSecureCode(4)}`;
    const clan = {
      id: randomUUID(),
      name,
      tag: tag.toUpperCase(),
      description,
      inviteCode,
      ownerId: owner.id,
      members: [{ userId: owner.id, name: owner.name, avatar: owner.avatar || 'kaelen', role: 'leader' }],
      createdAt: new Date().toISOString(),
    };
    this.data.clans.unshift(clan);
    this.save();
    return { ok: true, clan };
  }

  joinClan(user, inviteCode) {
    const clan = this.data.clans.find((c) => c.inviteCode.toUpperCase() === String(inviteCode || '').trim().toUpperCase());
    if (!clan) return { ok: false, error: 'Clan invite code not found.' };
    if (!clan.members.some((m) => m.userId === user.id)) {
      clan.members.push({ userId: user.id, name: user.name, avatar: user.avatar || 'kaelen', role: 'member' });
      this.save();
    }
    return { ok: true, clan };
  }

  leaveClan(userId, clanId) {
    const clan = this.data.clans.find((c) => c.id === clanId);
    if (!clan) return { ok: false, notFound: true, error: 'Clan not found.' };
    if (!clan.members.some((m) => m.userId === userId)) {
      return { ok: false, forbidden: true, error: 'You are not a member of this clan.' };
    }
    clan.members = clan.members.filter((m) => m.userId !== userId);
    if (clan.members.length === 0) {
      this.data.clans = this.data.clans.filter((c) => c.id !== clanId);
    } else if (clan.ownerId === userId) {
      clan.ownerId = clan.members[0].userId;
      clan.members[0].role = 'leader';
    }
    this.save();
    return { ok: true };
  }
}

export const localStore = new LocalStore();
