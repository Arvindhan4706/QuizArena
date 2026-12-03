import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { io } from 'socket.io-client';
import { syncUserProgressionToPostgres } from '../server/postgres.mjs';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const LOCAL_DB_FILE = path.resolve(process.cwd(), 'data', 'local-quiz-arena.json');

async function req(route, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, body: data, cookie: nextCookie };
}

function createSocket(cookie) {
  return io(BASE_URL, {
    transports: ['websocket'],
    reconnection: false,
    timeout: 5000,
    ...(cookie ? { extraHeaders: { cookie } } : {}),
  });
}

function connect(socket) {
  return new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
    socket.connect();
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(4000).emit(event, payload, (timeoutErr, response) => {
      if (timeoutErr) reject(timeoutErr);
      else resolve(response);
    });
  });
}

async function runGuestMatch({ guestCookie, hostCookie, quizId, scoreWinner = true }) {
  const hostSocket = createSocket(hostCookie);
  const playerSocket = createSocket(guestCookie);
  await Promise.all([connect(hostSocket), connect(playerSocket)]);
  try {
    const tokenMatch = (hostCookie || '').match(/(?:quizarena_session|arena_session)=([^;]+)/);
    const created = await emitAck(hostSocket, 'room:create', {
      quizId,
      sessionToken: tokenMatch ? tokenMatch[1] : undefined,
      mode: 'speed',
      maxPlayers: 10,
      hostName: 'ArenaHost',
    });
    assert.equal(created.ok, true, created.error);
    const code = created.code;

    const joined = await emitAck(playerSocket, 'player:join', {
      code,
      nickname: 'GuestChampion',
      avatar: 'sora',
    });
    assert.equal(joined.ok, true, joined.error);

    const started = await emitAck(hostSocket, 'game:start', { code });
    assert.equal(started.ok, true, started.error);

    const answered = await emitAck(playerSocket, 'game:answer', {
      code,
      answerIndex: scoreWinner ? 1 : 0,
    });
    assert.equal(answered.ok, true, answered.error);

    const finished = await emitAck(hostSocket, 'game:next', { code });
    assert.equal(finished.ok, true, finished.error);
    return code;
  } finally {
    hostSocket.close();
    playerSocket.close();
  }
}

async function main() {
  console.log('=== Quiz Arena Guest-First Identity & Account Linking Test Suite ===');
  const ts = Date.now();

  // 1. First-time guest entry with zero email/password
  const gCreate = await req('/api/auth/guest', {
    method: 'POST',
    body: { nickname: `GuestRunner_${ts}`, avatar: 'sora' },
  });
  assert.equal(gCreate.status, 200);
  assert.equal(gCreate.body.ok, true);
  assert.equal(gCreate.body.restored, false);
  assert.equal(gCreate.body.user.isGuest, true);
  assert.equal(gCreate.body.user.accountLinked, false);
  assert.ok(gCreate.cookie.includes('quizarena_session='), 'HttpOnly session cookie must be issued');
  assert.match(gCreate.body.recoveryCode || '', /^QA-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
  let guestCookie = gCreate.cookie;
  const recovery1 = gCreate.body.recoveryCode;
  const guestId = gCreate.body.user.id;
  console.log('✓ 1. First-time guest created without login barrier + revocable cookie & recovery code');

  // 2. Returning guest identity recognized across calls & client spoof IDs ignored
  const me1 = await req('/api/auth/me', { cookie: guestCookie });
  assert.equal(me1.status, 200);
  assert.equal(me1.body.user.id, guestId);
  assert.equal(me1.body.user.nickname, `GuestRunner_${ts}`);

  // Tampered client profile patch cannot overwrite XP, totalPoints, level, achievements, unlockedRewards
  const spoofPatch = await req('/api/auth/profile', {
    method: 'PATCH',
    cookie: guestCookie,
    body: {
      id: 'spoof-admin-id',
      nickname: `NovaGuest_${ts}`,
      avatar: 'kaelen',
      xp: 999999,
      totalPoints: 888888,
      level: 99,
      achievements: ['first-win'],
      unlockedRewards: ['reward:god-mode'],
      isGuest: false,
      accountLinked: true,
    },
  });
  assert.equal(spoofPatch.status, 200);
  assert.equal(spoofPatch.body.user.id, guestId);
  assert.equal(spoofPatch.body.user.nickname, `NovaGuest_${ts}`);
  assert.equal(spoofPatch.body.user.xp, 0);
  assert.equal(spoofPatch.body.user.totalPoints, 0);
  assert.equal(spoofPatch.body.user.level, 1);
  assert.equal(spoofPatch.body.user.isGuest, true);
  assert.equal(spoofPatch.body.user.accountLinked, false);
  assert.equal(spoofPatch.body.user.unlockedRewards.length, 0);
  console.log('✓ 2. Returning guest restored & server rejects client-submitted XP/points/level/rewards');

  // 3. Recovery code restoration revokes prior cookie & rotates recovery code
  const recRes = await req('/api/auth/guest/recover', {
    method: 'POST',
    body: { recoveryCode: recovery1 },
  });
  assert.equal(recRes.status, 200);
  assert.equal(recRes.body.user.id, guestId);
  assert.ok(recRes.cookie.includes('quizarena_session='));
  assert.notEqual(recRes.body.recoveryCode, recovery1);

  const oldCookieCheck = await req('/api/auth/me', { cookie: guestCookie });
  assert.equal(oldCookieCheck.status, 401, 'Old cookie must be invalidated after recovery');
  const reusedRec = await req('/api/auth/guest/recover', {
    method: 'POST',
    body: { recoveryCode: recovery1 },
  });
  assert.equal(reusedRec.status, 401, 'Rotated recovery code cannot be replayed');
  guestCookie = recRes.cookie;
  const recovery2 = recRes.body.recoveryCode;
  console.log('✓ 3. Recovery code restores identity, revokes old session cookie, and rotates code');

  // 4. Manual revocation/rotation invalidates stolen cookie immediately
  const stolenCookie = guestCookie;
  const rotRes = await req('/api/auth/guest/rotate', { method: 'POST', cookie: guestCookie });
  assert.equal(rotRes.status, 200);
  assert.ok(rotRes.cookie.includes('quizarena_session='));
  guestCookie = rotRes.cookie;
  const stolenCheck = await req('/api/auth/me', { cookie: stolenCookie });
  assert.equal(stolenCheck.status, 401, 'Rotated/revoked cookie must immediately fail');
  console.log('✓ 4. Manual credential rotation revokes previous token');

  // 5. Real match progression, concurrent match completions, & strict persistence boundary
  const hostQuizRes = await req('/api/quizzes', {
    method: 'POST',
    cookie: guestCookie,
    body: {
      title: `Guest Ephemeral Arena Quiz ${ts}`,
      description: 'Should remain only in RAM',
      subject: 'Science',
      difficulty: 'Easy',
      questions: [
        {
          prompt: 'Which element has symbol O?',
          options: ['Gold', 'Oxygen', 'Osmium', 'Oganesson'],
          correctIndex: 1,
          explanation: 'O stands for Oxygen.',
          timeLimit: 10,
        },
      ],
    },
  });
  assert.ok(hostQuizRes.status === 200 || hostQuizRes.status === 201, `Quiz create status ${hostQuizRes.status}`);
  const quizId = hostQuizRes.body.quiz.id;

  // Create second guest host so guest plays independently and concurrently
  const hostGuest = await req('/api/auth/guest', { method: 'POST', body: { nickname: `HostG_${ts}` } });
  const hostQuiz2 = await req('/api/quizzes', {
    method: 'POST',
    cookie: hostGuest.cookie,
    body: {
      title: `Guest Host Quiz B ${ts}`,
      description: 'Ephemeral quiz',
      subject: 'General',
      difficulty: 'Easy',
      questions: [{ prompt: '2+2?', options: ['3', '4', '5', '6'], correctIndex: 1, timeLimit: 10 }],
    },
  });

  await Promise.all([
    runGuestMatch({ guestCookie, hostCookie: hostGuest.cookie, quizId: hostQuiz2.body.quiz.id, scoreWinner: true }),
    runGuestMatch({ guestCookie, hostCookie: guestCookie, quizId, scoreWinner: true }),
  ]);

  const afterMatches = await req('/api/auth/me', { cookie: guestCookie });
  assert.equal(afterMatches.status, 200);
  assert.ok(afterMatches.body.user.xp >= 150, `Expected real match XP, got ${afterMatches.body.user.xp}`);
  assert.ok(afterMatches.body.user.totalPoints > 0, `Expected real match points, got ${afterMatches.body.user.totalPoints}`);
  assert.ok(afterMatches.body.user.unlockedRewards.includes('reward:first-match'));
  assert.ok(afterMatches.body.user.unlockedRewards.includes('reward:winner-crown'));
  assert.ok(afterMatches.body.user.achievements.some((a) => a.id === 'first-game' || a.achievementId === 'first-game'));
  const savedXpAfterMatches = afterMatches.body.user.xp;
  const savedPointsAfterMatches = afterMatches.body.user.totalPoints;

  // Verify persistence boundary on disk: NO quiz questions, NO match history, NO active rooms in local JSON
  assert.ok(fs.existsSync(LOCAL_DB_FILE), 'Local store JSON should exist after completed matches');
  const persistedJson = JSON.parse(fs.readFileSync(LOCAL_DB_FILE, 'utf8'));
  const allowedKeys = new Set(['users', 'userSessions', 'authTokens', 'userProfiles', 'achievements', 'userAchievements']);
  for (const k of Object.keys(persistedJson)) {
    assert.ok(allowedKeys.has(k), `Unexpected ephemeral key persisted to disk: ${k}`);
  }
  assert.equal(persistedJson.quizzes, undefined);
  assert.equal(persistedJson.matchHistories, undefined);
  console.log(`✓ 5. Concurrent match rewards persisted (${savedXpAfterMatches} XP, ${savedPointsAfterMatches} pts) & non-player data excluded from disk`);

  // 6. Optional Account Linking to new email -> preserves progress & allows login from second device
  const linkedEmail = `linked_guest_${ts}@example.com`;
  const linkedPass = 'LinkedStrongPass9!';
  const linkNewRes = await req('/api/auth/link-account', {
    method: 'POST',
    cookie: guestCookie,
    body: { email: linkedEmail, password: linkedPass, name: `LinkedChamp_${ts}` },
  });
  assert.equal(linkNewRes.status, 200);
  assert.equal(linkNewRes.body.linkedMode, 'upgraded_guest');
  assert.equal(linkNewRes.body.user.isGuest, false);
  assert.equal(linkNewRes.body.user.accountLinked, true);
  assert.equal(linkNewRes.body.user.xp, savedXpAfterMatches);
  assert.equal(linkNewRes.body.user.totalPoints, savedPointsAfterMatches);
  guestCookie = linkNewRes.cookie;

  // Second device login using newly linked credentials restores identical progression
  const secondDeviceLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: linkedEmail, password: linkedPass },
  });
  assert.equal(secondDeviceLogin.status, 200);
  const secondDeviceMe = await req('/api/auth/me', { cookie: secondDeviceLogin.cookie });
  assert.equal(secondDeviceMe.body.user.id, guestId);
  assert.equal(secondDeviceMe.body.user.xp, savedXpAfterMatches);
  assert.equal(secondDeviceMe.body.user.totalPoints, savedPointsAfterMatches);
  console.log('✓ 6. Optional account linking upgrades guest without losing XP/points/achievements');

  // 7. Existing Account Collision + Wrong Password rejection + Safe Merge Strategy
  const secondGuest = await req('/api/auth/guest', { method: 'POST', body: { nickname: `SecondGuest_${ts}`, avatar: 'valeria' } });
  const sgCookie = secondGuest.cookie;
  await runGuestMatch({ guestCookie: sgCookie, hostCookie: hostGuest.cookie, quizId: hostQuiz2.body.quiz.id, scoreWinner: true });
  const sgMe = await req('/api/auth/me', { cookie: sgCookie });
  const sgXp = sgMe.body.user.xp;
  const sgPoints = sgMe.body.user.totalPoints;

  const wrongPwCollision = await req('/api/auth/link-account', {
    method: 'POST',
    cookie: sgCookie,
    body: { email: linkedEmail, password: 'WrongPassword123!' },
  });
  assert.equal(wrongPwCollision.status, 401);

  const collisionPrompt = await req('/api/auth/link-account', {
    method: 'POST',
    cookie: sgCookie,
    body: { email: linkedEmail, password: linkedPass },
  });
  assert.equal(collisionPrompt.status, 409);
  assert.equal(collisionPrompt.body.collision, true);
  assert.ok(collisionPrompt.body.guestSummary && collisionPrompt.body.targetSummary);

  const mergedRes = await req('/api/auth/link-account', {
    method: 'POST',
    cookie: sgCookie,
    body: { email: linkedEmail, password: linkedPass, mergeStrategy: 'merge_keep_target' },
  });
  assert.equal(mergedRes.status, 200);
  assert.equal(mergedRes.body.user.id, guestId);
  assert.equal(mergedRes.body.user.xp, savedXpAfterMatches + sgXp);
  assert.equal(mergedRes.body.user.totalPoints, savedPointsAfterMatches + sgPoints);
  const uniqueAchIds = new Set(mergedRes.body.user.achievements.map((a) => a.id));
  assert.equal(uniqueAchIds.size, mergedRes.body.user.achievements.length, 'Merged achievements must be deduplicated');
  console.log('✓ 7. Existing account collision verifies ownership, rejects bad password, and merges progression safely');

  // 8. Safe Unlink restores guest mode with fresh recovery code while keeping progression
  const unlinkRes = await req('/api/auth/unlink-account', {
    method: 'POST',
    cookie: mergedRes.cookie,
    body: { password: linkedPass },
  });
  assert.equal(unlinkRes.status, 200);
  assert.equal(unlinkRes.body.user.isGuest, true);
  assert.equal(unlinkRes.body.user.accountLinked, false);
  assert.equal(unlinkRes.body.user.xp, savedXpAfterMatches + sgXp);
  assert.match(unlinkRes.body.recoveryCode || '', /^QA-[A-F0-9]{4}-/);
  const loginAfterUnlink = await req('/api/auth/login', {
    method: 'POST',
    body: { email: linkedEmail, password: linkedPass },
  });
  assert.equal(loginAfterUnlink.status, 401, 'Unlinked profile can no longer log in via unlinked email/password');
  console.log('✓ 8. Safe account unlink preserves XP/achievements and issues new guest recovery code');

  // 9. Account Deletion revokes sessions immediately for guest profiles
  const delRes = await req('/api/auth/delete', {
    method: 'POST',
    cookie: unlinkRes.cookie,
    body: { confirmation: 'DELETE' },
  });
  assert.equal(delRes.status, 200);
  const afterDeleteMe = await req('/api/auth/me', { cookie: unlinkRes.cookie });
  assert.equal(afterDeleteMe.status, 401);
  // Cleanup helper host guest
  await req('/api/auth/delete', { method: 'POST', cookie: hostGuest.cookie, body: { confirmation: 'DELETE' } });
  console.log('✓ 9. Guest deletion works without password and revokes active session');

  // 10. Supabase outage / misconfiguration fallback test
  const prevUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://invalid:invalid@127.0.0.1:1/nonexistent';
  const pgFallback = await syncUserProgressionToPostgres(
    { id: 'test-id', name: 'Guest', nickname: 'Guest', isGuest: true, accountLinked: false, avatar: 'kaelen', role: 'user' },
    { xp: 100, totalPoints: 500, level: 2, currentStreak: 1, bestStreak: 1, gamesPlayed: 1, gamesWon: 1, unlockedRewards: ['reward:first-match'] },
    []
  );
  if (prevUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prevUrl;
  assert.equal(pgFallback.ok, false);
  assert.equal(pgFallback.syncStatus?.state, 'pending_retry');
  console.log('✓ 10. Cloud DB outage degrades gracefully & marks syncStatus=pending_retry');

  // 11. Duplicate nickname auto-disambiguation, Guest logout revocation, Shared Leaderboard & Sync Status
  const dupG1 = await req('/api/auth/guest', { method: 'POST', body: { nickname: `HostDup_${ts}` } });
  const dupG2 = await req('/api/auth/guest', { method: 'POST', body: { nickname: `PlayerDup_${ts}` } });
  const dupQuiz = await req('/api/quizzes', {
    method: 'POST',
    cookie: dupG1.cookie,
    body: {
      title: `Dup Nick Room ${ts}`,
      subject: 'General',
      difficulty: 'Easy',
      questions: [{ prompt: '1+1?', options: ['1', '2'], correctIndex: 1, timeLimit: 10 }],
    },
  });
  assert.ok(dupQuiz.status === 200 || dupQuiz.status === 201);
  const hTokenMatch = dupG1.cookie.match(/(?:quizarena_session|arena_session)=([^;]+)/);
  const hSock = createSocket(dupG1.cookie);
  const pSock1 = createSocket(dupG2.cookie);
  const pSock2 = createSocket();
  await Promise.all([connect(hSock), connect(pSock1), connect(pSock2)]);
  try {
    const rCreated = await emitAck(hSock, 'room:create', {
      quizId: dupQuiz.body.quiz.id,
      sessionToken: hTokenMatch ? hTokenMatch[1] : undefined,
      mode: 'speed',
      maxPlayers: 10,
      hostName: 'ArenaHost',
    });
    assert.equal(rCreated.ok, true);
    const j1 = await emitAck(pSock1, 'player:join', { code: rCreated.code, nickname: 'TwinNick', avatar: 'kaelen' });
    const j2 = await emitAck(pSock2, 'player:join', { code: rCreated.code, nickname: 'TwinNick', avatar: 'sora' });
    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);
    assert.equal(j1.nickname, 'TwinNick');
    assert.equal(j2.nickname, 'TwinNick #2');

    // Play round to verify guest shows up alongside linked users on shared leaderboard
    await emitAck(hSock, 'game:start', { code: rCreated.code });
    await emitAck(pSock1, 'game:answer', { code: rCreated.code, answerIndex: 1 });
    await emitAck(hSock, 'game:next', { code: rCreated.code });
  } finally {
    hSock.close();
    pSock1.close();
    pSock2.close();
  }

  const lbRes = await req('/api/leaderboard?limit=50&scope=all');
  assert.equal(lbRes.status, 200);
  assert.ok(lbRes.body.leaderboard.some((row) => row.userId === dupG2.body.user.id && row.isGuest === true), 'Guest must appear on shared global leaderboard');

  const syncCheck = await req('/api/auth/sync', { method: 'POST', cookie: dupG2.cookie });
  assert.equal(syncCheck.status, 200);
  assert.equal(syncCheck.body.syncStatus.state, 'local_only');

  const logoutRes = await req('/api/auth/logout', { method: 'POST', cookie: dupG2.cookie });
  assert.equal(logoutRes.status, 200);
  const afterLogoutMe = await req('/api/auth/me', { cookie: dupG2.cookie });
  assert.equal(afterLogoutMe.status, 401, 'Guest logout must revoke server session immediately');

  await req('/api/auth/delete', { method: 'POST', cookie: dupG1.cookie, body: { confirmation: 'DELETE' } });
  await req('/api/auth/delete', { method: 'POST', cookie: dupG2.cookie, body: { confirmation: 'DELETE' } }).catch(() => {});
  console.log('✓ 11. Duplicate nickname auto-disambiguation, shared guest leaderboard, local_only syncStatus & logout revocation verified');

  // Unused variable guard
  assert.ok(recovery2);
  console.log('\n🎉 All 11 Guest-First Identity & Account Linking checks PASSED!');
}

main().catch((err) => {
  console.error('❌ Guest identity test failed:', err);
  process.exit(1);
});
