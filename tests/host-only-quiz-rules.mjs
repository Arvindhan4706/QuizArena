/**
 * host-only-quiz-rules.mjs
 *
 * Product rule test suite: Host-Created Quizzes Only
 *
 * Verifies that Quiz Arena enforces the mandatory product rule:
 *   - No predefined/platform quizzes in production
 *   - Unauthenticated users cannot host rooms
 *   - Authenticated hosts can only host their own quizzes
 *   - Guests can join via PIN without registering
 *   - Quiz content is loaded from the authoritative DB (never client-submitted)
 *   - AI drafts are not auto-published
 *   - Correct answers remain hidden until game locks
 */

import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const BASE_URL = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function createClient() {
  return io(BASE_URL, { transports: ['websocket'], reconnection: false, timeout: 5000 });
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
    socket.timeout(6000).emit(event, payload, (timeoutError, response) => {
      if (timeoutError) reject(timeoutError);
      else resolve(response);
    });
  });
}

function stateStream(socket) {
  let latest = null;
  const waiters = [];
  socket.on('room:state', (state) => {
    latest = state;
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].predicate(state)) {
        waiters[i].resolve(state);
        waiters.splice(i, 1);
      }
    }
  });
  return {
    get latest() { return latest; },
    waitFor(predicate, timeoutMs = 6000) {
      if (latest && predicate(latest)) return Promise.resolve(latest);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === wrapped);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error(`Timed out: ${predicate.toString()}`));
        }, timeoutMs);
        function wrapped(v) { clearTimeout(timer); resolve(v); }
        waiters.push({ predicate, resolve: wrapped });
      });
    },
  };
}

async function apiGet(path, { cookie } = {}) {
  const headers = {};
  if (cookie) headers['Cookie'] = cookie;
  const res = await fetch(`${BASE_URL}${path}`, { headers });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function apiPost(path, body, { cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers['Cookie'] = cookie;
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** Register a fresh test user and return { cookie, userId, name } */
async function registerTestUser(suffix = Date.now()) {
  const email = `test.host.${suffix}@quiz-arena-test.local`;
  const name = `TestHost_${suffix}`;
  const { status, body } = await apiPost('/api/auth/register', {
    email,
    password: 'ValidPass!1',
    name,
  });
  if (status !== 201 && status !== 200) {
    throw new Error(`Register failed (${status}): ${JSON.stringify(body)}`);
  }
  // body should contain the session cookie — but we need to log in to get the cookie
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'ValidPass!1' }),
  });
  const loginData = await loginRes.json().catch(() => ({}));
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const sbAccess = setCookie.match(/qa_sb_access=([^;]+)/);
  const sbRefresh = setCookie.match(/qa_sb_refresh=([^;]+)/);
  const legacyMatch = setCookie.match(/(?:quizarena_session|arena_session)=([^;]+)/);
  if (!sbAccess && !legacyMatch) throw new Error('Login did not set session cookie');
  const cookie = sbAccess
    ? [`qa_sb_access=${sbAccess[1]}`, sbRefresh ? `qa_sb_refresh=${sbRefresh[1]}` : null].filter(Boolean).join('; ')
    : `quizarena_session=${legacyMatch[1]}`;
  const token = sbAccess ? sbAccess[1] : legacyMatch[1];
  const userId = loginData?.user?.id || body?.user?.id;
  return { cookie, token, userId, name };
}

/** Create a quiz for the given auth cookie and return the quizId */
async function createTestQuiz(cookie, suffix = Date.now()) {
  const { status, body } = await apiPost('/api/quizzes', {
    title: `HostOnly Test Quiz ${suffix}`,
    description: 'Created by host-only test suite',
    subject: 'General',
    difficulty: 'Easy',
    questions: [
      {
        prompt: 'What is 2 + 2?',
        options: ['3', '4', '5', '6'],
        correctIndex: 1,
        timeLimit: 10,
        hints: ['Think basic arithmetic'],
        explanation: '2 + 2 = 4',
      },
      {
        prompt: 'What colour is the sky on a clear day?',
        options: ['Green', 'Red', 'Blue', 'Yellow'],
        correctIndex: 2,
        timeLimit: 10,
        hints: ['Look up'],
        explanation: 'The sky appears blue due to Rayleigh scattering.',
      },
    ],
  }, { cookie });
  if (status !== 201 && status !== 200) {
    throw new Error(`Create quiz failed (${status}): ${JSON.stringify(body)}`);
  }
  const id = body?.quiz?.id || body?.id;
  if (!id) throw new Error('No quiz ID returned from create endpoint');
  return id;
}

// ─── Test cases ───────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
    failures.push({ name, error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 1: No predefined quizzes visible without authentication
// ─────────────────────────────────────────────────────────────────────────────
async function testNoPredefinedQuizzes() {
  console.log('\n[Rule 1] No predefined platform quizzes');

  await test('GET /api/quizzes without auth returns empty array', async () => {
    const { status, body } = await apiGet('/api/quizzes');
    assert.equal(status, 200, `Expected 200, got ${status}`);
    const quizzes = body?.quizzes ?? body;
    assert.ok(Array.isArray(quizzes), 'Response should be an array or contain quizzes array');
    // Unauthenticated should get empty array — no platform quizzes
    assert.equal(quizzes.length, 0, `Expected 0 quizzes for unauthenticated user, got ${quizzes.length}`);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 2: Unauthenticated room creation is rejected
// ─────────────────────────────────────────────────────────────────────────────
async function testUnauthenticatedHostRejected() {
  console.log('\n[Rule 2] Unauthenticated host cannot create a room');
  const sock = createClient();
  try {
    await connect(sock);
    await test('room:create without auth (and without _testFixture) is rejected', async () => {
      const result = await emitAck(sock, 'room:create', {
        quizId: 'some-quiz-id',
        mode: 'speed',
        maxPlayers: 10,
        hostName: 'UnauthHost',
        // No _testFixture, no sessionToken → must be rejected
      });
      assert.equal(result.ok, false, 'Should reject unauthenticated room creation');
      assert.ok(
        /auth|login|register/i.test(result.error),
        `Error should mention authentication, got: ${result.error}`,
      );
    });
  } finally {
    sock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 3: Authenticated host can create a room using their own quiz
// ─────────────────────────────────────────────────────────────────────────────
async function testAuthenticatedHostCanCreate() {
  console.log('\n[Rule 3] Authenticated host can create room with their own quiz');
  const user = await registerTestUser(`rule3_${Date.now()}`);
  const quizId = await createTestQuiz(user.cookie);
  const sessionToken = user.token;

  const sock = createClient();
  try {
    await connect(sock);
    await test('Authenticated host creates room with server-side quiz loading', async () => {
      const result = await emitAck(sock, 'room:create', {
        quizId,
        sessionToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(result.ok, true, `Room creation failed: ${result.error}`);
      assert.ok(result.code, 'Room code should be returned');
      assert.ok(result.hostToken, 'Host token should be returned');
      assert.ok(result.quizTitle, 'Quiz title should be included in response');
    });
  } finally {
    sock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 4: Host cannot host another user's quiz
// ─────────────────────────────────────────────────────────────────────────────
async function testHostCannotUseOthersQuiz() {
  console.log('\n[Rule 4] Host cannot host another user\'s quiz');
  const owner = await registerTestUser(`rule4_owner_${Date.now()}`);
  const thief = await registerTestUser(`rule4_thief_${Date.now()}`);
  const quizId = await createTestQuiz(owner.cookie);
  const thiefToken = thief.token;

  const sock = createClient();
  try {
    await connect(sock);
    await test('Attempting to host another user\'s quiz is rejected with 403', async () => {
      const result = await emitAck(sock, 'room:create', {
        quizId,
        sessionToken: thiefToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(result.ok, false, 'Should reject hosting another user\'s quiz');
      assert.ok(
        /unauthorized|only host|you can only/i.test(result.error),
        `Expected ownership error, got: ${result.error}`,
      );
    });
  } finally {
    sock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 5: Guest can join a room via PIN without an account
// ─────────────────────────────────────────────────────────────────────────────
async function testGuestCanJoinWithPIN() {
  console.log('\n[Rule 5] Guest can join via PIN without registering');
  const hostUser = await registerTestUser(`rule5_${Date.now()}`);
  const quizId = await createTestQuiz(hostUser.cookie);
  const sessionToken = hostUser.token;

  const hostSock = createClient();
  const guestSock = createClient();
  try {
    await Promise.all([connect(hostSock), connect(guestSock)]);
    let roomCode = null;

    await test('Host creates room, guest joins via PIN with no session token', async () => {
      const created = await emitAck(hostSock, 'room:create', {
        quizId,
        sessionToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(created.ok, true, `Room creation failed: ${created.error}`);
      roomCode = created.code;

      const joined = await emitAck(guestSock, 'player:join', {
        code: roomCode,
        nickname: 'GuestPlayer',
        avatar: '👾',
        // No sessionToken — guest join must work
      });
      assert.equal(joined.ok, true, `Guest join failed: ${joined.error}`);
      assert.ok(joined.participantId, 'Guest should receive a participant ID');
      assert.ok(joined.token, 'Guest should receive a reconnect token');
    });
  } finally {
    hostSock.disconnect();
    guestSock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 6: Empty quiz is rejected
// ─────────────────────────────────────────────────────────────────────────────
async function testEmptyQuizRejected() {
  console.log('\n[Rule 6] Quiz with no questions cannot be hosted');
  const hostUser = await registerTestUser(`rule6_${Date.now()}`);
  const sessionToken = hostUser.token;

  // Create a quiz with zero questions
  const { status, body } = await apiPost('/api/quizzes', {
    title: 'Empty Quiz for Rejection Test',
    description: 'No questions',
    subject: 'General',
    difficulty: 'Easy',
    questions: [],
  }, { cookie: hostUser.cookie });
  // Some implementations may reject at creation time; accommodate both paths
  const emptyQuizId = body?.quiz?.id || body?.id;
  if (!emptyQuizId) {
    // If creation itself is rejected with 0 questions, that's also valid
    await test('Empty quiz rejected at creation (0 questions)', async () => {
      assert.ok(status >= 400, `Expected rejection of empty quiz, got status ${status}`);
    });
    return;
  }

  const sock = createClient();
  try {
    await connect(sock);
    await test('Hosting an empty quiz (0 questions) is rejected at room creation', async () => {
      const result = await emitAck(sock, 'room:create', {
        quizId: emptyQuizId,
        sessionToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(result.ok, false, 'Should reject hosting quiz with no questions');
      assert.ok(
        /question|no questions|empty/i.test(result.error),
        `Expected "no questions" error, got: ${result.error}`,
      );
    });
  } finally {
    sock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 7: Correct answers remain hidden until game locks
// ─────────────────────────────────────────────────────────────────────────────
async function testAnswersHiddenUntilLock() {
  console.log('\n[Rule 7] Correct answers hidden from room state during active question');
  const hostUser = await registerTestUser(`rule7_${Date.now()}`);
  const quizId = await createTestQuiz(hostUser.cookie);
  const sessionToken = hostUser.token;

  const hostSock = createClient();
  const playerSock = createClient();
  try {
    await Promise.all([connect(hostSock), connect(playerSock)]);
    const hostStates = stateStream(hostSock);

    await test('Active question state does not expose correctIndex or explanation', async () => {
      const created = await emitAck(hostSock, 'room:create', {
        quizId,
        sessionToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(created.ok, true, `Room creation failed: ${created.error}`);
      const code = created.code;

      await emitAck(playerSock, 'player:join', { code, nickname: 'Spy', avatar: '🔍' });
      await hostStates.waitFor((s) => s.playerCount === 1);

      await emitAck(hostSock, 'game:start', { code });
      const activeState = await hostStates.waitFor((s) => s.status === 'active');

      assert.equal(
        Object.hasOwn(activeState.currentQuestion, 'correctIndex'),
        false,
        'correctIndex must not be in active question state',
      );
      assert.equal(
        Object.hasOwn(activeState.currentQuestion, 'explanation'),
        false,
        'explanation must not be in active question state',
      );
    });

    await test('Correct answer revealed only after question locks (results phase)', async () => {
      const code = hostStates.latest?.code || hostSock.data?.roomCode;
      if (!code) return; // depends on previous test passing

      // Both answer, triggering lock
      await emitAck(playerSock, 'game:answer', { code, answerIndex: 2 });
      const resultsState = await hostStates.waitFor((s) => s.status === 'results', 8000);
      assert.ok(
        Object.hasOwn(resultsState.currentQuestion, 'correctIndex'),
        'correctIndex must be in results state',
      );
    });
  } finally {
    hostSock.disconnect();
    playerSock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 8: AI generate endpoint does NOT auto-publish; produces drafts only
// ─────────────────────────────────────────────────────────────────────────────
async function testAIDoesNotAutoPublish() {
  console.log('\n[Rule 8] AI generate endpoint returns draft questions, not published quizzes');
  const { cookie } = await registerTestUser(`rule8_${Date.now()}`);

  await test('POST /api/ai/generate returns draft structure (not saved quiz ID)', async () => {
    const { status, body } = await apiPost('/api/ai/generate', {
      topic: 'Basic arithmetic',
      count: 2,
      difficulty: 'Easy',
    }, { cookie });
    // May get 200 (success) or 503 (AI capacity) — both acceptable; what must NOT happen
    // is a 201 that creates a new quiz record and returns a quizId
    if (status === 200 || status === 207) {
      // Success — verify the response is draft questions, not a saved quiz
      const hasQuizId = body?.quizId || body?.quiz?.id;
      assert.ok(!hasQuizId, 'AI generate must NOT return a saved quiz ID');
      const hasQuestions = body?.questions || body?.drafts;
      assert.ok(hasQuestions, 'AI generate should return draft questions array');
    } else if (status === 503 || status === 429) {
      console.log(`    (AI provider returned ${status} — capacity/rate-limit; draft test skipped)`);
    } else if (status === 401) {
      // Some implementations require auth for AI — that's fine
      assert.ok(false, `AI endpoint rejected auth cookie — check auth middleware (${status})`);
    } else if (status === 404) {
      console.log('    (AI endpoint not found — skipping; feature may not be deployed)');
    } else {
      // 400, 500, etc — unexpected
      assert.ok(false, `Unexpected status ${status}: ${JSON.stringify(body)}`);
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 9: Host quiz library — only the creator's quizzes are returned
// ─────────────────────────────────────────────────────────────────────────────
async function testHostLibraryIsolation() {
  console.log('\n[Rule 9] Host library only returns the creator\'s own quizzes');
  const alice = await registerTestUser(`rule9_alice_${Date.now()}`);
  const bob = await registerTestUser(`rule9_bob_${Date.now()}`);

  const aliceQuizId = await createTestQuiz(alice.cookie, `alice_${Date.now()}`);
  await createTestQuiz(bob.cookie, `bob_${Date.now()}`); // Bob's quiz — should not appear for Alice

  await test('Alice only sees her own quiz, not Bob\'s', async () => {
    const { status, body } = await apiGet('/api/quizzes', { cookie: alice.cookie });
    assert.equal(status, 200);
    const quizzes = body?.quizzes ?? body;
    assert.ok(Array.isArray(quizzes), 'Should return array');
    const quizIds = quizzes.map((q) => q.id);
    assert.ok(quizIds.includes(aliceQuizId), 'Alice\'s quiz should be in her library');
    // All returned quizzes must be Alice's (creatorId check)
    for (const q of quizzes) {
      assert.ok(
        !q.creatorId || q.creatorId === alice.userId,
        `Quiz ${q.id} has creatorId ${q.creatorId} but expected ${alice.userId}`,
      );
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// RULE 10: Non-existent quiz ID is rejected
// ─────────────────────────────────────────────────────────────────────────────
async function testNonExistentQuizRejected() {
  console.log('\n[Rule 10] Non-existent quiz ID is rejected at room creation');
  const hostUser = await registerTestUser(`rule10_${Date.now()}`);
  const sessionToken = hostUser.token;

  const sock = createClient();
  try {
    await connect(sock);
    await test('room:create with a made-up quizId returns error', async () => {
      const result = await emitAck(sock, 'room:create', {
        quizId: 'this-id-does-not-exist-in-db',
        sessionToken,
        mode: 'speed',
        maxPlayers: 10,
      });
      assert.equal(result.ok, false, 'Should reject non-existent quiz');
      assert.ok(
        /not found|library|create a quiz/i.test(result.error),
        `Expected "not found" error, got: ${result.error}`,
      );
    });
  } finally {
    sock.disconnect();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Runner
// ─────────────────────────────────────────────────────────────────────────────

console.log('═══════════════════════════════════════════════════════════');
console.log('  Quiz Arena — Host-Only Product Rule Test Suite');
console.log('═══════════════════════════════════════════════════════════');
console.log(`  Target: ${BASE_URL}`);

try {
  await testNoPredefinedQuizzes();
  await testUnauthenticatedHostRejected();
  await testAuthenticatedHostCanCreate();
  await testHostCannotUseOthersQuiz();
  await testGuestCanJoinWithPIN();
  await testEmptyQuizRejected();
  await testAnswersHiddenUntilLock();
  await testAIDoesNotAutoPublish();
  await testHostLibraryIsolation();
  await testNonExistentQuizRejected();
} finally {
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  if (failures.length > 0) {
    console.log('\n  Failures:');
    for (const f of failures) {
      console.log(`    ✗ ${f.name}`);
      console.log(`      ${f.error}`);
    }
  }
  console.log('═══════════════════════════════════════════════════════════');
  if (failed > 0) process.exit(1);
}
