import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const origin = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';
const NUM_PLAYERS = 30; // Test with 30 simultaneous players

function createClient() {
  return io(origin, {
    transports: ['websocket'],
    reconnection: false,
    timeout: 8000,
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
    socket.timeout(5000).emit(event, payload, (timeoutError, response) => {
      if (timeoutError) reject(timeoutError);
      else resolve(response);
    });
  });
}

async function runLoadTest() {
  console.log(`\n======================================================`);
  console.log(`  QUIZ ARENA REALTIME LOAD TEST (${NUM_PLAYERS} CONCURRENT PLAYERS)`);
  console.log(`======================================================\n`);

  const host = createClient();
  const players = Array.from({ length: NUM_PLAYERS }, () => createClient());

  let totalEmits = 0;
  let successfulAcks = 0;
  let failedPackets = 0;
  const playerStates = new Map(); // socketIdx -> latest received state

  try {
    // Set up state listeners on all players to measure actual synchronization
    players.forEach((pSocket, idx) => {
      pSocket.on('room:state', (st) => {
        playerStates.set(idx, st);
      });
    });

    // 1. Connection Phase
    const tStartConn = Date.now();
    let connErrors = 0;
    await Promise.all(
      [connect(host), ...players.map(async (p) => {
        try {
          await connect(p);
        } catch {
          connErrors += 1;
        }
      })]
    );
    const connDuration = Date.now() - tStartConn;
    console.log(`✓ Phase 1: Connected 1 Host + ${NUM_PLAYERS - connErrors}/${NUM_PLAYERS} Players in ${connDuration}ms (Avg ${(connDuration / (NUM_PLAYERS + 1)).toFixed(1)}ms / socket)`);

    // 2. Room Creation
    const quiz = {
      id: 'load-test-quiz',
      title: 'High Concurrency Load Test',
      questions: [
        {
          id: 'lq1',
          prompt: 'What is 2 + 2?',
          options: ['3', '4', '5', '6'],
          correctIndex: 1,
          timeLimit: 15,
        },
      ],
    };

    totalEmits += 1;
    const roomRes = await emitAck(host, 'room:create', {
      quiz,
      mode: 'speed',
      maxPlayers: 50,
      hostName: 'LoadTestHost',
      _testFixture: true,
    });
    successfulAcks += 1;
    assert.equal(roomRes.ok, true, 'Failed to create room: ' + roomRes.error);
    const code = roomRes.code;
    console.log(`✓ Phase 2: Room ${code} created`);

    // 3. Parallel Join
    const tStartJoin = Date.now();
    const joinLatencies = [];

    const joinPromises = players.map(async (playerSocket, idx) => {
      totalEmits += 1;
      const t0 = Date.now();
      try {
        const res = await emitAck(playerSocket, 'player:join', {
          code,
          nickname: `Player_${idx + 1}`,
          avatar: ['🚀', '🦊', '⭐', '🐙', '🐸', '🍊'][idx % 6],
        });
        joinLatencies.push(Date.now() - t0);
        if (res.ok) {
          successfulAcks += 1;
        } else {
          failedPackets += 1;
        }
        assert.equal(res.ok, true, res.error);
      } catch (err) {
        failedPackets += 1;
        throw err;
      }
    });

    await Promise.all(joinPromises);
    const joinTotalTime = Date.now() - tStartJoin;
    const avgJoinLatency = (joinLatencies.reduce((a, b) => a + b, 0) / joinLatencies.length).toFixed(1);
    const maxJoinLatency = Math.max(...joinLatencies);

    console.log(`✓ Phase 3: ${NUM_PLAYERS} players joined in ${joinTotalTime}ms (Mean latency: ${avgJoinLatency}ms, Max: ${maxJoinLatency}ms)`);

    // 4. Start Game
    totalEmits += 1;
    const startRes = await emitAck(host, 'game:start', { code });
    successfulAcks += 1;
    assert.equal(startRes.ok, true);
    console.log(`✓ Phase 4: Host broadcasted game:start`);

    // Wait 250ms for broadcasts to propagate to all sockets
    await new Promise((r) => setTimeout(r, 250));

    // 5. Burst Answer Submission (All players answer concurrently)
    const tStartAnswer = Date.now();
    const answerLatencies = [];

    const answerPromises = players.map(async (playerSocket, idx) => {
      totalEmits += 1;
      const delay = Math.floor(Math.random() * 80);
      await new Promise((r) => setTimeout(r, delay));
      const t0 = Date.now();
      try {
        const ansRes = await emitAck(playerSocket, 'game:answer', {
          code,
          answerIndex: idx % 2 === 0 ? 1 : 0, // 50% correct, 50% incorrect
        });
        answerLatencies.push(Date.now() - t0);
        if (ansRes.ok) {
          successfulAcks += 1;
        } else {
          failedPackets += 1;
        }
        assert.equal(ansRes.ok, true, ansRes.error);
      } catch (err) {
        failedPackets += 1;
        throw err;
      }
    });

    await Promise.all(answerPromises);
    const answerTotalTime = Date.now() - tStartAnswer;
    const avgAnswerLatency = (answerLatencies.reduce((a, b) => a + b, 0) / answerLatencies.length).toFixed(1);
    const maxAnswerLatency = Math.max(...answerLatencies);

    console.log(`✓ Phase 5: ${NUM_PLAYERS} answers submitted in parallel in ${answerTotalTime}ms (Mean latency: ${avgAnswerLatency}ms, Max: ${maxAnswerLatency}ms)`);

    // 6. Verify State Snapshot Integrity across Host and all Players
    totalEmits += 1;
    const stateRes = await emitAck(host, 'room:request_state', { code });
    successfulAcks += 1;
    assert.equal(stateRes.ok, true);
    assert.equal(stateRes.state.playerCount, NUM_PLAYERS);
    assert.equal(stateRes.state.answeredCount, NUM_PLAYERS);

    // Measure actual state synchronization across all 30 player sockets
    let syncedClients = 0;
    players.forEach((_, idx) => {
      const pState = playerStates.get(idx);
      if (
        pState &&
        pState.code === code &&
        pState.playerCount === NUM_PLAYERS &&
        pState.questionIndex === 0
      ) {
        syncedClients += 1;
      }
    });

    const measuredSyncRate = ((syncedClients / NUM_PLAYERS) * 100).toFixed(1);
    const measuredLossRate = ((failedPackets / totalEmits) * 100).toFixed(1);

    console.log(`\n======================================================`);
    console.log(`  MEASURED LOAD TEST METRICS:`);
    console.log(`  - Concurrency Target: ${NUM_PLAYERS} Simultaneous Connected Sockets`);
    console.log(`  - Total Requests Sent: ${totalEmits}`);
    console.log(`  - Successful Acks: ${successfulAcks}`);
    console.log(`  - Failed/Dropped Requests: ${failedPackets}`);
    console.log(`  - Measured Request Failure Rate: ${measuredLossRate}%`);
    console.log(`  - Connection Mean Latency: ${(connDuration / (NUM_PLAYERS + 1)).toFixed(1)}ms`);
    console.log(`  - Join Mean Latency: ${avgJoinLatency}ms (Max: ${maxJoinLatency}ms)`);
    console.log(`  - Answer Submission Mean Latency: ${avgAnswerLatency}ms (Max: ${maxAnswerLatency}ms)`);
    console.log(`  - Realtime Synchronization: ${syncedClients}/${NUM_PLAYERS} clients (${measuredSyncRate}%) verified in sync`);
    console.log(`======================================================\n`);
  } finally {
    host.disconnect();
    players.forEach((p) => p.disconnect());
  }
}

runLoadTest().catch((err) => {
  console.error('Load test error:', err);
  process.exit(1);
});
