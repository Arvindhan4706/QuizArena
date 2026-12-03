import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const origin = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

function createSocket() {
  return io(origin, { transports: ['websocket'], reconnection: false, timeout: 5000 });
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
    socket.timeout(4000).emit(event, payload, (timeoutError, response) => {
      if (timeoutError) reject(timeoutError);
      else resolve(response);
    });
  });
}

async function runFullLifecycleTest() {
  console.log('\nStarting Full Lifecycle E2E Test...');

  // 0. Register & Authenticate Host
  console.log('0. Registering & Authenticating Host...');
  const hostEmail = `e2e.host.${Date.now()}@arena.test`;
  const hostPass = 'ArenaMaster!123';
  await fetch(`${origin}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: hostEmail, password: hostPass, name: 'E2E Host' }),
  });
  const loginRes = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: hostEmail, password: hostPass }),
  });
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const match = setCookie.match(/(?:quizarena_session|arena_session)=([^;]+)/);
  const cookie = match ? `quizarena_session=${match[1]}` : '';
  const sessionToken = match ? match[1] : undefined;

  // 1. Test Quiz Creation API
  console.log('1. Testing Quiz Creation via /api/quizzes...');
  const quizPayload = {
    title: 'E2E Lifecycle Curriculum Quiz',
    description: 'Testing full platform cycle from creation to history',
    subject: 'Science',
    difficulty: 'Medium',
    questions: [
      {
        prompt: 'What gas do plants absorb during photosynthesis?',
        options: ['Oxygen', 'Carbon Dioxide', 'Nitrogen', 'Argon'],
        correctIndex: 1,
        explanation: 'Plants absorb carbon dioxide (CO2) from the air to produce glucose.',
        hints: ['It is what humans exhale.'],
        timeLimit: 15,
      },
    ],
  };

  const createRes = await fetch(`${origin}/api/quizzes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(quizPayload),
  });
  const createData = await createRes.json();
  assert.equal(createRes.ok, true, createData.error);
  assert.ok(createData.quiz.id);
  console.log(`  ✓ Quiz created with ID: ${createData.quiz.id}`);

  // 2. Test Realtime Host Room Creation
  console.log('2. Testing Host Room Creation via Socket.IO...');
  const host = createSocket();
  const player1 = createSocket();
  const player2 = createSocket();

  try {
    await Promise.all([connect(host), connect(player1), connect(player2)]);

    const roomRes = await emitAck(host, 'room:create', {
      quizId: createData.quiz.id,
      sessionToken,
      mode: 'speed',
      maxPlayers: 10,
      hostName: 'E2E Host',
    });
    assert.equal(roomRes.ok, true, roomRes.error);
    const code = roomRes.code;
    console.log(`  ✓ Room created with PIN: ${code}`);

    // 3. Players Join
    console.log('3. Testing Players Joining Room...');
    const p1Join = await emitAck(player1, 'player:join', { code, nickname: 'Alex', avatar: '🚀' });
    const p2Join = await emitAck(player2, 'player:join', { code, nickname: 'Sam', avatar: '🦊' });
    assert.equal(p1Join.ok, true);
    assert.equal(p2Join.ok, true);
    console.log('  ✓ Players Alex and Sam joined successfully');

    // 4. Game Start
    console.log('4. Starting Game Round...');
    const startRes = await emitAck(host, 'game:start', { code });
    assert.equal(startRes.ok, true);

    // 5. Submit Answers
    console.log('5. Submitting Player Answers...');
    const ans1 = await emitAck(player1, 'game:answer', { code, answerIndex: 1 }); // Correct
    const ans2 = await emitAck(player2, 'game:answer', { code, answerIndex: 0 }); // Wrong
    assert.equal(ans1.ok, true);
    assert.equal(ans2.ok, true);

    // 6. Complete Session & Record History
    console.log('6. Advancing to Final Results and Recording History...');
    await emitAck(host, 'game:next', { code }); // Concludes quiz

    const historyRes = await fetch(`${origin}/api/history`, { headers: { Cookie: cookie } });
    const historyData = await historyRes.json();
    assert.equal(historyRes.ok, true);
    assert.ok(Array.isArray(historyData.games));
    const recordedGame = historyData.games.find((game) => game.roomCode === code) || historyData.games[0];
    assert.ok(recordedGame?.id);
    console.log(`  ✓ Game recorded in durable history with Session ID: ${recordedGame.id}`);

    // 7. Verify History Fetch
    const listRes = await fetch(`${origin}/api/history`, { headers: { Cookie: cookie } });
    const listData = await listRes.json();
    assert.equal(listRes.ok, true);
    assert.ok(listData.games.some((g) => g.roomCode === code));
    console.log('  ✓ Verified game appears in global history feed');

    const meRes = await fetch(`${origin}/api/auth/me`, { headers: { Cookie: cookie } });
    const meData = await meRes.json();
    assert.equal(meRes.ok, true);
    assert.ok((meData.user.achievements || []).some((achievement) => achievement.achievement?.id === 'first-game'));
    assert.equal(meData.user.gamesPlayed, 1);
    console.log('  ✓ Verified first-match achievement is earned and exposed from the server');

    console.log('\n🎉 Full Lifecycle E2E Test Passed Successfully!\n');
  } finally {
    host.disconnect();
    player1.disconnect();
    player2.disconnect();
  }
}

runFullLifecycleTest().catch((err) => {
  console.error('Lifecycle test failed:', err);
  process.exit(1);
});
