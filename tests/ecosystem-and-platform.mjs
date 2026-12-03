import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function api(route, { method = 'GET', body, cookie } = {}) {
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

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting ack for ${event}`)), 6000);
    socket.emit(event, payload, (res) => {
      clearTimeout(t);
      resolve(res);
    });
  });
}

async function registerUser(tag) {
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: `eco_${tag}_${Date.now()}@example.com`,
      password: 'EcosystemPass123!',
      name: `User ${tag}`,
      avatar: 'kaelen',
    },
  });
  assert.equal(res.status, 200);
  return { user: res.body.user, cookie: res.cookie };
}

async function main() {
  console.log('=== Quiz Arena Ecosystem & Platform Feature Verification ===');
  const alice = await registerUser('alice');
  const bob = await registerUser('bob');

  // 1. Create Quiz with Media URL + Check Version History & Share Token + Analyzer
  const createdQuiz = await api('/api/quizzes', {
    method: 'POST',
    cookie: alice.cookie,
    body: {
      title: 'Ecosystem Media & Versioning Quiz',
      subject: 'Science',
      difficulty: 'Medium',
      questions: [
        {
          prompt: 'Which gas makes up most of Earth atmosphere?',
          options: ['Oxygen', 'Nitrogen', 'Carbon Dioxide', 'Argon'],
          correctIndex: 1,
          explanation: 'Nitrogen makes up roughly 78% of Earths atmosphere.',
          hints: ['Atomic number 7'],
          timeLimit: 20,
          mediaType: 'image',
          mediaUrl: '/images/stitch/arena-stadium.jpg',
        },
        {
          prompt: 'Water boils at 100C at sea level.',
          options: ['True', 'False'],
          correctIndex: 0,
          explanation: 'Standard atmospheric boiling point is 100C.',
          hints: ['Basic physics'],
          timeLimit: 15,
        },
      ],
    },
  });
  assert.equal(createdQuiz.status, 200);
  const quizId = createdQuiz.body.quiz.id;

  const versions = await api(`/api/quizzes/${quizId}/versions`, { cookie: alice.cookie });
  assert.equal(versions.status, 200);
  assert.ok(versions.body.versions.length >= 1, 'Expected version snapshot recorded on save');

  const share = await api(`/api/quizzes/${quizId}/versions`, { method: 'POST', cookie: alice.cookie });
  assert.equal(share.status, 200);
  assert.ok(share.body.shareToken, 'Expected private shareToken');

  const analysis = await api('/api/ai/analyze', {
    method: 'POST',
    cookie: alice.cookie,
    body: { questions: createdQuiz.body.quiz.questions },
  });
  assert.equal(analysis.status, 200);
  assert.equal(analysis.body.totalAnalyzed, 2);
  console.log('  ✓ Media quiz saved, version history tracked, share token created, analyzer verified');

  // 2. Spectator Mode, Power-Ups (50/50 + Double Points) & Rematch
  const hostSock = io(BASE_URL, { transports: ['websocket'] });
  const playerSock = io(BASE_URL, { transports: ['websocket'] });
  const spectatorSock = io(BASE_URL, { transports: ['websocket'] });

  try {
    await Promise.all([
      new Promise((r) => hostSock.on('connect', r)),
      new Promise((r) => playerSock.on('connect', r)),
      new Promise((r) => spectatorSock.on('connect', r)),
    ]);

    const roomRes = await emitAck(hostSock, 'room:create', {
      quizId,
      mode: 'speed',
      maxPlayers: 10,
      quiz: createdQuiz.body.quiz,
      _testFixture: true,
    });
    assert.equal(roomRes.ok, true);
    const code = roomRes.code;

    const joinRes = await emitAck(playerSock, 'player:join', { code, nickname: 'Ace1', avatar: 'kaelen' });
    assert.equal(joinRes.ok, true);

    const specRes = await emitAck(spectatorSock, 'room:spectate', { code });
    assert.equal(specRes.ok, true);
    assert.equal(specRes.state.spectatorCount, 1);

    await emitAck(hostSock, 'game:start', { code });

    // Power-up 50/50
    const pUp = await emitAck(playerSock, 'powerup:use', { code, type: 'fifty_fifty' });
    assert.equal(pUp.ok, true);
    assert.equal(pUp.eliminatedIndices.length, 2);
    assert.equal(pUp.eliminatedIndices.includes(1), false, '50/50 must never eliminate correct answer');

    // Second power-up in same match rejected
    const pUpAgain = await emitAck(playerSock, 'powerup:use', { code, type: 'double_points' });
    assert.equal(pUpAgain.ok, false);

    // Finish match & test Rematch
    await emitAck(playerSock, 'game:answer', { code, answerIndex: 1 });
    await new Promise((r) => setTimeout(r, 250));
    await emitAck(hostSock, 'game:next', { code });
    await new Promise((r) => setTimeout(r, 200));
    await emitAck(playerSock, 'game:answer', { code, answerIndex: 0 });
    await new Promise((r) => setTimeout(r, 250));
    await emitAck(hostSock, 'game:next', { code });
    await new Promise((r) => setTimeout(r, 250));

    const rematch = await emitAck(hostSock, 'game:rematch', { code });
    assert.equal(rematch.ok, true, 'Host rematch should reset completed match back to lobby');
    console.log('  ✓ Spectator mode, server-side 50/50 power-up, and host rematch verified');
  } finally {
    hostSock.disconnect();
    playerSock.disconnect();
    spectatorSock.disconnect();
  }

  // 3. Tournaments (Create, Join, Start Bracket, Record Winner)
  const trCreate = await api('/api/tournaments', {
    method: 'POST',
    cookie: alice.cookie,
    body: { title: 'Annual Championship', format: 'knockout', quizId },
  });
  assert.equal(trCreate.status, 201);
  const trId = trCreate.body.tournament.id;

  await api('/api/tournaments', { method: 'PATCH', cookie: alice.cookie, body: { action: 'join', tournamentIdOrCode: trId } });
  await api('/api/tournaments', { method: 'PATCH', cookie: bob.cookie, body: { action: 'join', tournamentIdOrCode: trId } });

  const trStart = await api('/api/tournaments', { method: 'PATCH', cookie: alice.cookie, body: { action: 'start', tournamentId: trId } });
  assert.equal(trStart.status, 200);
  const matchId = trStart.body.tournament.matches[0].id;

  const trWin = await api('/api/tournaments', {
    method: 'PATCH',
    cookie: alice.cookie,
    body: { action: 'record_winner', tournamentId: trId, matchId, winnerId: alice.user.id },
  });
  assert.equal(trWin.status, 200);
  assert.equal(trWin.body.tournament.status, 'completed');
  console.log('  ✓ Knockout tournament bracket & winner completion verified');

  // 4. Friends, Clans, Challenges, Scoped Leaderboard & Organizations
  const frReq = await api('/api/social/friends', {
    method: 'POST',
    cookie: alice.cookie,
    body: { target: bob.user.email },
  });
  assert.equal(frReq.status, 201);
  const frAccept = await api('/api/social/friends', {
    method: 'PATCH',
    cookie: bob.cookie,
    body: { friendshipId: frReq.body.friendship.id, action: 'accept' },
  });
  assert.equal(frAccept.status, 200);

  const clanCreate = await api('/api/social/clans', {
    method: 'POST',
    cookie: alice.cookie,
    body: { action: 'create', name: 'Apex Scholars', tag: 'APEX' },
  });
  assert.equal(clanCreate.status, 201);
  const clanJoin = await api('/api/social/clans', {
    method: 'POST',
    cookie: bob.cookie,
    body: { action: 'join', inviteCode: clanCreate.body.clan.inviteCode },
  });
  assert.equal(clanJoin.status, 200);

  const challenges = await api('/api/challenges', { cookie: alice.cookie });
  assert.equal(challenges.status, 200);
  assert.ok(challenges.body.challenges.length >= 4);

  const weeklyLb = await api('/api/leaderboard?scope=weekly');
  assert.equal(weeklyLb.status, 200);
  console.log('  ✓ Friends, Clans, Challenges, and Weekly Leaderboard verified');

  for (const route of ['/tournaments', '/friends', '/classrooms']) {
    const r = await fetch(`${BASE_URL}${route}`);
    assert.equal(r.status, 200, `Route ${route} should return 200`);
  }
  console.log('=== ALL STAGE 3-6 ECOSYSTEM CHECKS PASSED ===');
}

main().catch((err) => {
  console.error('ECOSYSTEM TEST FAILED:', err);
  process.exit(1);
});

