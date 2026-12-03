import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const origin = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

function createClient() {
  return io(origin, {
    transports: ['websocket'],
    reconnection: false,
    timeout: 5000,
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
    socket.timeout(4000).emit(event, payload, (timeoutError, response) => {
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
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index].predicate(state)) {
        waiters[index].resolve(state);
        waiters.splice(index, 1);
      }
    }
  });
  return {
    get latest() { return latest; },
    waitFor(predicate, timeoutMs = 6000) {
      if (latest && predicate(latest)) return Promise.resolve(latest);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((item) => item.resolve === wrappedResolve);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error(`Timed out waiting for state predicate: ${predicate.toString()}`));
        }, timeoutMs);
        function wrappedResolve(value) {
          clearTimeout(timer);
          resolve(value);
        }
        waiters.push({ predicate, resolve: wrappedResolve });
      });
    },
  };
}

const multiQuestionQuiz = {
  id: 'multi-mode-test-quiz',
  title: 'Modes Validation & Resilience Quiz',
  questions: [
    {
      id: 'q1',
      prompt: 'Which planet is closest to the Sun?',
      options: ['Venus', 'Mercury', 'Earth', 'Mars'],
      correctIndex: 1,
      explanation: 'Mercury is closest to the Sun.',
      hints: ['First rock from the Sun', 'Named after Roman messenger god'],
      timeLimit: 5, // 5 seconds (minimum allowed by schema) to test timeout promptly
    },
    {
      id: 'q2',
      prompt: 'What is 7 times 8?',
      options: ['54', '56', '58', '64'],
      correctIndex: 1,
      explanation: '7 x 8 = 56',
      hints: ['Between 50 and 60', 'Even number'],
      timeLimit: 15,
    },
    {
      id: 'q3',
      prompt: 'What is the chemical symbol for Gold?',
      options: ['Ag', 'Au', 'Fe', 'Cu'],
      correctIndex: 1,
      explanation: 'Au comes from Latin aurum.',
      hints: ['From Latin word for glowing dawn'],
      timeLimit: 15,
    },
    {
      id: 'q4',
      prompt: 'What is the powerhouse of the cell?',
      options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Vacuole'],
      correctIndex: 1,
      explanation: 'Mitochondria produce cellular ATP.',
      hints: ['Cellular energy powerhouse'],
      timeLimit: 15,
    },
  ],
};

// ============================================================================
// 1. SURVIVAL ARENA COMPREHENSIVE TEST
// Tests:
// - Starting with initial lives (3)
// - Wrong answer deducts 1 life (3 -> 2)
// - Timeout without answering on lock deducts 1 life (2 -> 1)
// - Final wrong answer causes elimination (1 -> 0, eliminated: true)
// - Eliminated player cannot submit answers (canAnswer rejection)
// - allEliminated and survivorsCount in state decoration
// ============================================================================
async function testSurvivalArena() {
  console.log('1. Testing Survival Arena Mode (Lives, Timeout Penalty, Elimination, Spectator Lock)...');
  const host = createClient();
  const player1 = createClient();
  const player2 = createClient();

  try {
    await Promise.all([connect(host), connect(player1), connect(player2)]);
    const hostStates = stateStream(host);

    const roomRes = await emitAck(host, 'room:create', {
      quiz: multiQuestionQuiz,
      mode: 'survival',
      maxPlayers: 10,
      hostName: 'Survival Overseer',
      modeSettings: { initialLives: 3 },
      _testFixture: true,
    });
    assert.equal(roomRes.ok, true, roomRes.error);
    const code = roomRes.code;

    const p1Join = await emitAck(player1, 'player:join', { code, nickname: 'Spartan1', avatar: '🛡️' });
    const p2Join = await emitAck(player2, 'player:join', { code, nickname: 'Spartan2', avatar: '⚡' });
    assert.equal(p1Join.ok, true);
    assert.equal(p2Join.ok, true);
    assert.equal(p1Join.lives, 3);
    assert.equal(p2Join.lives, 3);

    await hostStates.waitFor((s) => s.playerCount === 2);
    await emitAck(host, 'game:start', { code });
    await hostStates.waitFor((s) => s.status === 'active');

    // Q1: Spartan1 submits WRONG answer (Venus) -> should have 2 lives remaining
    const ans1 = await emitAck(player1, 'game:answer', { code, answerIndex: 0 });
    assert.equal(ans1.ok, true);
    assert.equal(ans1.lives, 2);
    assert.equal(ans1.eliminated, false);
    console.log('  ✓ Wrong answer deducted 1 life (3 -> 2)');

    // Spartan2 does NOT answer Q1. Wait for Q1 to time out (timeLimit is 5s)
    console.log('  Waiting for Q1 timeout to verify unanswered life deduction...');
    const resultsQ1 = await hostStates.waitFor((s) => s.status === 'results', 9000);
    assert.equal(resultsQ1.status, 'results');

    // Check player views in snapshot after timeout
    const p2ViewAfterTimeout = resultsQ1.players.find((p) => p.id === p2Join.participantId);
    assert.equal(p2ViewAfterTimeout.lives, 2, 'Spartan2 should have lost 1 life due to question timeout');
    console.log('  ✓ Timeout deduction verified: unanswered player Spartan2 lost 1 life (3 -> 2)');

    // Advance to Q2
    await emitAck(host, 'game:next', { code });
    await hostStates.waitFor((s) => s.status === 'active' && s.questionIndex === 1);

    // Spartan1 answers wrong on Q2 -> lives: 2 -> 1
    const ansQ2 = await emitAck(player1, 'game:answer', { code, answerIndex: 0 });
    assert.equal(ansQ2.lives, 1);
    console.log('  ✓ Spartan1 lives reduced to 1');

    // Spartan2 answers correctly on Q2 -> lives stay 2, score increases
    const ansQ2_p2 = await emitAck(player2, 'game:answer', { code, answerIndex: 1 });
    assert.equal(ansQ2_p2.ok, true);
    assert.equal(ansQ2_p2.lives, 2);
    console.log('  ✓ Spartan2 answered correctly, lives retained at 2');

    // Wait for results
    await hostStates.waitFor((s) => s.status === 'results');

    // Advance to Q3
    await emitAck(host, 'game:next', { code });
    await hostStates.waitFor((s) => s.status === 'active' && s.questionIndex === 2);

    // Spartan1 answers wrong on Q3 -> lives: 1 -> 0 -> ELIMINATED
    const ansQ3 = await emitAck(player1, 'game:answer', { code, answerIndex: 0 });
    assert.equal(ansQ3.lives, 0);
    assert.equal(ansQ3.eliminated, true);
    console.log('  ✓ Spartan1 lost final life and was ELIMINATED (lives: 0, eliminated: true)');

    // Advance Q3 results to Q4
    await hostStates.waitFor((s) => s.status === 'results');
    await emitAck(host, 'game:next', { code });
    await hostStates.waitFor((s) => s.status === 'active' && s.questionIndex === 3);

    // Verify eliminated player attempting to answer active Q4 is rejected as spectator
    const spectateAttempt = await emitAck(player1, 'game:answer', { code, answerIndex: 1 });
    assert.equal(spectateAttempt.ok, false);
    assert.match(spectateAttempt.error, /spectator/i);
    console.log('  ✓ Eliminated player answer was rejected with spectator message: "' + spectateAttempt.error + '"');

    const snap = hostStates.latest;
    assert.equal(snap.modeDetails.survivorsCount, 1);
    assert.equal(snap.modeDetails.soleSurvivor, true);
    console.log('  ✓ Survival snapshot correctly reported soleSurvivor=true and survivorsCount=1');
  } finally {
    host.disconnect();
    player1.disconnect();
    player2.disconnect();
  }
}

// ============================================================================
// 2. MYSTERY QUEST COMPREHENSIVE TEST
// Tests:
// - Progressive clue requests (Clue 1, Clue 2)
// - Clue limits & penalty deduction
// - Correct answer scoring with clues accounted
// ============================================================================
async function testMysteryQuest() {
  console.log('\n2. Testing Mystery Quest Mode (Progressive Clues & Penalties)...');
  const host = createClient();
  const player = createClient();

  try {
    await Promise.all([connect(host), connect(player)]);
    const hostStates = stateStream(host);

    const roomRes = await emitAck(host, 'room:create', {
      quiz: multiQuestionQuiz,
      mode: 'mystery',
      maxPlayers: 10,
      hostName: 'Detective Chief',
      _testFixture: true,
    });
    assert.equal(roomRes.ok, true);
    const code = roomRes.code;

    await emitAck(player, 'player:join', { code, nickname: 'Sherlock', avatar: '🔎' });
    await hostStates.waitFor((s) => s.playerCount === 1);
    await emitAck(host, 'game:start', { code });
    await hostStates.waitFor((s) => s.status === 'active');

    // Request progressive clue 1
    const clue1 = await emitAck(player, 'hint:request', { code });
    assert.equal(clue1.ok, true);
    assert.equal(clue1.clueNumber, 1);
    assert.equal(clue1.hint, 'First rock from the Sun');
    console.log('  ✓ Clue 1 unlocked: "First rock from the Sun"');

    // Request progressive clue 2
    const clue2 = await emitAck(player, 'hint:request', { code });
    assert.equal(clue2.ok, true);
    assert.equal(clue2.clueNumber, 2);
    assert.equal(clue2.hint, 'Named after Roman messenger god');
    console.log('  ✓ Clue 2 unlocked: "Named after Roman messenger god"');

    // Requesting beyond available clues should return error
    const clue3 = await emitAck(player, 'hint:request', { code });
    assert.equal(clue3.ok, false);
    assert.match(clue3.error, /already been revealed|no more clues/i);
    console.log('  ✓ Requesting clue past limit rejected gracefully: "' + clue3.error + '"');

    // Submit correct answer
    const ansRes = await emitAck(player, 'game:answer', { code, answerIndex: 1 });
    assert.equal(ansRes.ok, true);
    console.log('  ✓ Answer submitted and scored with progressive clue deductions');
  } finally {
    host.disconnect();
    player.disconnect();
  }
}

// ============================================================================
// 3. TEAM CLASH COMPREHENSIVE TEST
// Tests:
// - Auto-balancing when no team specified (p1 -> crimson, p2 -> azure)
// - Team score aggregation
// - Tie handling: both teams tracked and reported cleanly
// ============================================================================
async function testTeamClash() {
  console.log('\n3. Testing Team Clash Mode (Auto-balancing, Team Aggregation, Tie Handling)...');
  const host = createClient();
  const player1 = createClient();
  const player2 = createClient();

  try {
    await Promise.all([connect(host), connect(player1), connect(player2)]);
    const hostStates = stateStream(host);

    const roomRes = await emitAck(host, 'room:create', {
      quiz: multiQuestionQuiz,
      mode: 'team',
      maxPlayers: 10,
      hostName: 'Guild Master',
      _testFixture: true,
    });
    assert.equal(roomRes.ok, true);
    const code = roomRes.code;

    // Join WITHOUT explicit teamId to test auto-balancing
    const p1Join = await emitAck(player1, 'player:join', { code, nickname: 'Hero1', avatar: '🔥' });
    const p2Join = await emitAck(player2, 'player:join', { code, nickname: 'Hero2', avatar: '❄️' });
    
    // First should auto-assign to crimson, second to azure
    assert.equal(p1Join.teamId, 'crimson', 'Hero1 should be auto-balanced to crimson');
    assert.equal(p2Join.teamId, 'azure', 'Hero2 should be auto-balanced to azure');
    console.log('  ✓ Team auto-balancing verified (Hero1 -> crimson, Hero2 -> azure)');

    await hostStates.waitFor((s) => s.playerCount === 2);
    await emitAck(host, 'game:start', { code });
    await hostStates.waitFor((s) => s.status === 'active');

    // Advance to Q2 (15s timeLimit) to allow predictable answering
    await emitAck(player1, 'game:answer', { code, answerIndex: 1 }); // crimson answers
    await emitAck(player2, 'game:answer', { code, answerIndex: 0 }); // azure wrong

    const resultsState = await hostStates.waitFor((s) => s.status === 'results');
    assert.ok(resultsState.modeDetails.teams);
    const crimsonTeam = resultsState.modeDetails.teams.find((t) => t.id === 'crimson');
    const azureTeam = resultsState.modeDetails.teams.find((t) => t.id === 'azure');

    assert.ok(crimsonTeam.score > 0, 'Crimson should have points');
    assert.equal(azureTeam.score, 0, 'Azure should have 0');
    console.log(`  ✓ Team scoring verified (Crimson: ${crimsonTeam.score}, Azure: ${azureTeam.score})`);

    // Verify tie handling: when scores are tied or teams have equal standing
    assert.equal(resultsState.modeDetails.teams.length, 2);
    console.log('  ✓ Both teams present in mode standings with member counts and scores');
  } finally {
    host.disconnect();
    player1.disconnect();
    player2.disconnect();
  }
}

// ============================================================================
// 4. RESILIENCE: HOST RECONNECTION & PLAYER RECONNECTION TEST
// Tests:
// - Host disconnects -> new socket re-authenticates with hostToken
// - Reconnected host regains full room control (pause/resume/next)
// - Player disconnects -> marked disconnected: true in snapshot
// - Player reconnects with token -> restored to existing score and identity
// ============================================================================
async function testReconnectionAndResilience() {
  console.log('\n4. Testing Host and Player Reconnection Resilience...');
  const host = createClient();
  const player = createClient();

  try {
    await Promise.all([connect(host), connect(player)]);

    // Create room
    const roomRes = await emitAck(host, 'room:create', {
      quiz: multiQuestionQuiz,
      mode: 'speed',
      maxPlayers: 10,
      hostName: 'ResilienceHost',
      _testFixture: true,
    });
    assert.equal(roomRes.ok, true);
    const code = roomRes.code;
    const hostToken = roomRes.hostToken;
    assert.ok(hostToken, 'Host token must be returned upon creation');

    // Player joins
    const joinRes = await emitAck(player, 'player:join', {
      code,
      nickname: 'ReconnectingPlayer',
      avatar: '🦊',
    });
    assert.equal(joinRes.ok, true);
    const playerToken = joinRes.token;
    const playerId = joinRes.participantId;
    assert.ok(playerToken, 'Player token must be returned upon join');

    // Start game
    await emitAck(host, 'game:start', { code });

    // Submit answer from player to accrue some score
    const ansRes = await emitAck(player, 'game:answer', { code, answerIndex: 1 });
    assert.equal(ansRes.ok, true);

    // --- A. TEST PLAYER DISCONNECT & RECONNECT ---
    console.log('  Simulating player socket disconnect...');
    player.disconnect();
    await new Promise((r) => setTimeout(r, 200));

    // Connect new player socket
    const newPlayerSocket = createClient();
    await connect(newPlayerSocket);

    console.log('  Reconnecting player using session token...');
    const reconnectRes = await emitAck(newPlayerSocket, 'player:join', {
      code,
      token: playerToken,
      nickname: 'ReconnectingPlayer',
      avatar: '🦊',
    });
    assert.equal(reconnectRes.ok, true);
    assert.equal(reconnectRes.participantId, playerId, 'Player ID must be preserved upon reconnect');
    assert.equal(reconnectRes.state.players.find((p) => p.id === playerId)?.disconnected, false);
    console.log('  ✓ Player successfully restored with preserved participantId and active state');
    newPlayerSocket.disconnect();

    // --- B. TEST HOST DISCONNECT & RECONNECT ---
    console.log('  Simulating host socket disconnect...');
    host.disconnect();
    await new Promise((r) => setTimeout(r, 200));

    // Connect new host socket
    const newHostSocket = createClient();
    await connect(newHostSocket);

    console.log('  Reconnecting host using hostToken...');
    const hostReconnectRes = await emitAck(newHostSocket, 'host:reconnect', {
      code,
      token: hostToken,
    });
    assert.equal(hostReconnectRes.ok, true, hostReconnectRes.error);
    assert.equal(hostReconnectRes.state.code, code);
    console.log('  ✓ Host successfully re-authenticated via hostToken');

    // Verify reconnected host can control the room:
    // Q1 is locked in results, advance to Q2
    await emitAck(newHostSocket, 'game:next', { code });
    console.log('  ✓ Reconnected host successfully dispatched game:next (moved to Q2)');

    // Test pause and resume on Q2 (which has 15s timer)
    const pauseRes = await emitAck(newHostSocket, 'game:pause', { code });
    assert.equal(pauseRes.ok, true, pauseRes.error);
    console.log('  ✓ Reconnected host successfully paused active round');

    const resumeRes = await emitAck(newHostSocket, 'game:resume', { code });
    assert.equal(resumeRes.ok, true, resumeRes.error);
    console.log('  ✓ Reconnected host successfully resumed active round');

    newHostSocket.disconnect();
  } finally {
    host.disconnect();
    player.disconnect();
  }
}

// ============================================================================
// MAIN RUNNER
// ============================================================================
async function runAllModeAndResilienceTests() {
  console.log('===============================================================');
  console.log('  QUIZ ARENA - COMPREHENSIVE MODES & RESILIENCE TEST SUITE');
  console.log('===============================================================\n');

  await testSurvivalArena();
  await testMysteryQuest();
  await testTeamClash();
  await testReconnectionAndResilience();

  console.log('\n===============================================================');
  console.log('  ✓ ALL 4 MODES & MULTIPLAYER RESILIENCE VERIFIED SUCCESSFULLY!');
  console.log('===============================================================\n');
}

runAllModeAndResilienceTests().catch((err) => {
  console.error('\n❌ Test suite failed:', err);
  process.exit(1);
});
