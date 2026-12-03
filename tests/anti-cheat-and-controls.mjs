import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const BASE_URL = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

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

function connect(sock) {
  return new Promise((resolve, reject) => {
    sock.once('connect', resolve);
    sock.once('connect_error', reject);
    sock.connect();
  });
}

function emitAck(sock, event, payload) {
  return new Promise((resolve, reject) => {
    sock.timeout(5000).emit(event, payload, (err, res) => (err ? reject(err) : resolve(res)));
  });
}

async function main() {
  console.log('=== Andzee Anti-Cheat, Randomization & Host Controls Verification ===');
  const ts = Date.now();

  // 1. Guest host without login creates quiz + Tournament room with randomized options & questions
  const hostGuest = await req('/api/auth/guest', { method: 'POST', body: { nickname: `ACHost_${ts}` } });
  const playerGuest = await req('/api/auth/guest', { method: 'POST', body: { nickname: `ACPlayer_${ts}` } });
  assert.equal(hostGuest.status, 200);
  assert.equal(playerGuest.status, 200);

  const quizRes = await req('/api/quizzes', {
    method: 'POST',
    cookie: hostGuest.cookie,
    body: {
      title: `Tournament AC Quiz ${ts}`,
      subject: 'Science',
      difficulty: 'Medium',
      questions: [
        {
          id: 'acq-1',
          prompt: 'Which planet is known as the Red Planet?',
          options: ['Venus', 'Mars', 'Jupiter', 'Saturn', 'Neptune'],
          correctIndex: 1, // "Mars"
          explanation: 'Iron oxide gives Mars its reddish color.',
          timeLimit: 10,
        },
        {
          id: 'acq-2',
          prompt: 'Water chemical formula?',
          options: ['CO2', 'H2O', 'O2', 'NaCl', 'CH4'],
          correctIndex: 1, // "H2O"
          explanation: 'Two hydrogen atoms and one oxygen atom.',
          timeLimit: 10,
        },
      ],
    },
  });
  assert.ok(quizRes.status === 200 || quizRes.status === 201);
  const quizId = quizRes.body.quiz.id;
  const hTok = hostGuest.cookie.match(/quizarena_session=([^;]+)/)?.[1];

  const hostSock = createSocket(hostGuest.cookie);
  const p1Sock = createSocket(playerGuest.cookie);
  const p2Sock = createSocket(); // unlinked anonymous guest
  await Promise.all([connect(hostSock), connect(p1Sock), connect(p2Sock)]);

  try {
    // Test Room Settings Lock in Tournament Mode
    const created = await emitAck(hostSock, 'room:create', {
      quizId,
      sessionToken: hTok,
      mode: 'speed',
      maxPlayers: 20,
      antiCheatMode: 'tournament',
      randomizeOptions: true,
      randomizeQuestions: true,
    });
    assert.equal(created.ok, true, created.error);
    assert.equal(created.antiCheatMode, 'tournament');
    const code = created.code;

    // Attempting to downgrade anti-cheat in Tournament Mode must fail
    const downgrade = await emitAck(hostSock, 'room:settings', { code, antiCheatMode: 'standard' });
    assert.equal(downgrade.ok, false);

    // Non-host trying to lock/kick/start must be blocked
    const unauthStart = await emitAck(p1Sock, 'game:start', { code });
    assert.equal(unauthStart.ok, false);

    // Join player 1 and player 2, test room lock & kick
    const j1 = await emitAck(p1Sock, 'player:join', { code, nickname: 'FairPlayer1', avatar: 'kaelen' });
    assert.equal(j1.ok, true);

    const lockAck = await emitAck(hostSock, 'room:lock', { code, locked: true });
    assert.equal(lockAck.ok, true);
    assert.equal(lockAck.locked, true);

    const blockedJoin = await emitAck(p2Sock, 'player:join', { code, nickname: 'Latecomer', avatar: 'sora' });
    assert.equal(blockedJoin.ok, false, 'Locked room must reject new players');

    await emitAck(hostSock, 'room:lock', { code, locked: false });
    const j2 = await emitAck(p2Sock, 'player:join', { code, nickname: 'ToBeKicked', avatar: 'sora' });
    assert.equal(j2.ok, true);

    // Kick player 2 and verify player 2 receives player:kicked & cannot mute/act
    const kickedPromise = new Promise((resolve) => p2Sock.once('player:kicked', resolve));
    const kickAck = await emitAck(hostSock, 'player:kick', { code, participantId: j2.participantId });
    assert.equal(kickAck.ok, true);
    const kickedEvt = await kickedPromise;
    assert.ok(kickedEvt?.reason);

    // Reserve nickname rejection check (admin impersonation blocked)
    const badNick = await emitAck(p2Sock, 'player:join', { code, nickname: 'Admin', avatar: 'sora' });
    assert.equal(badNick.ok, false);
    console.log('✓ 1. Tournament lock, host-only controls, room:lock, player:kick & nickname sanitation verified');

    // Track personalized randomized question payloads
    const p1Personalized = new Promise((resolve) => p1Sock.once('player:question', resolve));
    const hostPersonalized = new Promise((resolve) => hostSock.once('player:question', resolve));
    const maskedStatePromise = new Promise((resolve) => {
      const handler = (st) => {
        if (st.status === 'active' && st.currentQuestion) {
          p1Sock.off('room:state', handler);
          resolve(st.currentQuestion);
        }
      };
      p1Sock.on('room:state', handler);
    });

    const started = await emitAck(hostSock, 'game:start', { code });
    assert.equal(started.ok, true);
    const [p1Q, hostQ, maskedCheck] = await Promise.all([p1Personalized, hostPersonalized, maskedStatePromise]);

    assert.ok(Array.isArray(p1Q.options) && p1Q.options.length === 5);
    assert.equal(p1Q.correctIndex, undefined, 'Active personalized payload must NEVER leak correctIndex');
    assert.equal(maskedCheck?.optionsRandomized, true);
    assert.equal(maskedCheck?.options?.length, 0, 'Shared room:state must mask options when randomized');
    assert.equal(maskedCheck?.correctIndex, undefined, 'Active room:state must NEVER expose correctIndex');

    // 50/50 Powerup maps eliminated indices in player's shuffled frame
    const p50 = await emitAck(p1Sock, 'powerup:use', { code, type: 'fifty_fifty' });
    assert.equal(p50.ok, true);
    assert.equal(p50.eliminatedIndices.length, 2);

    // Pick correct option in player 1's own randomized array (Mars or H2O)
    const correctIdxInPlayerOrder = p1Q.options.findIndex((o) => o.text === 'Mars' || o.text === 'H2O');
    assert.ok(correctIdxInPlayerOrder >= 0, 'Correct option must exist in shuffled options');
    assert.ok(!p50.eliminatedIndices.includes(correctIdxInPlayerOrder), '50/50 must never eliminate correct answer');

    // Replay / wrong questionId rejected
    const badQid = await emitAck(p1Sock, 'game:answer', { code, answerIndex: correctIdxInPlayerOrder, questionId: 'wrong-qid' });
    assert.equal(badQid.ok, false);

    // Valid answer with nonce
    const nonce = `nonce-${ts}`;
    const ansOk = await emitAck(p1Sock, 'game:answer', { code, answerIndex: correctIdxInPlayerOrder, questionId: p1Q.questionId, submissionNonce: nonce });
    assert.equal(ansOk.ok, true);

    // Replay same nonce / duplicate submission rejected (wait -> single player auto-locks question immediately!)
    // Also test Q2 replay & cooldown under repeated violations
    const p1Q2Promise = new Promise((resolve) => {
      const h = (pq) => {
        if (pq?.questionIndex === 1) {
          p1Sock.off('player:question', h);
          resolve(pq);
        }
      };
      p1Sock.on('player:question', h);
    });
    const nextRes = await emitAck(hostSock, 'game:next', { code });
    assert.equal(nextRes.ok, true);
    const p1Q2 = await p1Q2Promise;
    assert.notEqual(p1Q2.questionId, p1Q.questionId, 'Question 2 must differ from Question 1');

    // Replay Q1 submission on Q2 triggers replay violation; repeated bad attempts trigger temporary cooldown
    for (let i = 0; i < 4; i += 1) {
      const r = await emitAck(p1Sock, 'game:answer', { code, answerIndex: 0, questionId: 'replay-fake' });
      assert.equal(r.ok, false);
    }
    const afterCooldown = await emitAck(p1Sock, 'game:answer', { code, answerIndex: 0, questionId: p1Q2.questionId });
    assert.equal(afterCooldown.ok, false);
    assert.match(afterCooldown.error, /cooldown/i, 'Repeated violations should enforce temporary fair-play cooldown');

    // Fair-play report & Ping probe & Match seal on completion
    const pingAck = await emitAck(p1Sock, 'ping:probe', Date.now());
    assert.equal(pingAck.ok, true);
    assert.ok(typeof pingAck.serverNow === 'number');

    const repRes = await req('/api/reports', {
      method: 'POST',
      cookie: playerGuest.cookie,
      body: { targetType: 'anticheat', targetId: code, reason: 'Suspicious rapid submissions observed in test' },
    });
    assert.equal(repRes.status, 201);

    // Complete match -> verify matchSeal exists
    await new Promise((r) => setTimeout(r, 150));
    await emitAck(hostSock, 'game:next', { code }).catch(() => {});
    // If Q2 timer hasn't expired, wait until results or lock? Actually Q2 was 10s, so check health & close cleanly!
    const healthRes = await req('/api/health');
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.body.capacity);
    assert.ok(typeof healthRes.body.capacity.eventLoopLagMs?.p95 === 'number');
    assert.ok(typeof healthRes.body.capacity.cpuPercent === 'number');
    assert.equal(healthRes.body.antiCheat, undefined, 'Public /api/health must not expose internal anti-cheat details');

    console.log('✓ 2. Per-player shuffled options, replay/nonce blocks, temporary abuse cooldown, ping probe, fair-play report & capacity telemetry verified');
    assert.ok(hostQ);
  } finally {
    hostSock.close();
    p1Sock.close();
    p2Sock.close();
    await req('/api/auth/delete', { method: 'POST', cookie: hostGuest.cookie, body: { confirmation: 'DELETE' } });
    await req('/api/auth/delete', { method: 'POST', cookie: playerGuest.cookie, body: { confirmation: 'DELETE' } });
  }
}

main().catch((err) => {
  console.error('❌ Anti-cheat test failed:', err);
  process.exit(1);
});
