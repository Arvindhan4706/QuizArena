import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { setupSocketEngine } from '../server/engine.mjs';

const TEST_QUIZ = {
  id: 'classroom-test-quiz',
  title: 'Classroom Control Quiz',
  questions: [
    {
      id: 'q1',
      prompt: 'Which planet has the most moons?',
      options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'],
      correctIndex: 1,
      timeLimit: 10,
    },
    {
      id: 'q2',
      prompt: 'What is 7 * 8?',
      options: ['54', '56', '64', '49'],
      correctIndex: 1,
      timeLimit: 10,
    },
    {
      id: 'q3',
      prompt: 'Capital of Japan?',
      options: ['Osaka', 'Kyoto', 'Tokyo', 'Nagoya'],
      correctIndex: 2,
      timeLimit: 10,
    },
  ],
};

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    function handler(data) {
      if (predicate(data)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(data);
      }
    }
    socket.on(event, handler);
  });
}

async function connectClient(port) {
  const s = ClientIO(`http://127.0.0.1:${port}`, { transports: ['websocket'] });
  await new Promise((resolve, reject) => {
    s.once('connect', resolve);
    s.once('connect_error', reject);
  });
  return s;
}

async function run() {
  const httpServer = createServer();
  const io = new SocketIOServer(httpServer, { cors: { origin: '*' } });
  const roomManager = setupSocketEngine(io);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();

  const host = await connectClient(port);
  const p1 = await connectClient(port);
  const p2 = await connectClient(port);
  const p3 = await connectClient(port);
  const smartboard = await connectClient(port);

  try {
    // 1. 4-Digit Numeric PIN & Collision Avoidance
    const createRes = await emitAck(host, 'room:create', {
      _testFixture: true,
      quiz: TEST_QUIZ,
      mode: 'speed',
      maxPlayers: 25,
      displayMode: 'smartboard_only',
      progressionMode: 'manual',
      smartBoardMode: true,
    });
    assert.equal(createRes.ok, true, 'room:create should succeed');
    const code = createRes.code;
    assert.match(code, /^\d{4}$/, `PIN must be exactly 4 numeric digits, got: ${code}`);

    // Verify collision uniqueness across additional generated rooms
    const codes = new Set([code]);
    for (let i = 0; i < 8; i += 1) {
      const c = roomManager.generatePin();
      assert.match(c, /^\d{4}$/);
      assert.ok(!codes.has(c), 'generatePin must not collide with existing active room');
    }

    // Verify invalid non-4-digit PIN rejection
    const badJoin = await emitAck(p1, 'player:join', { code: 'AB12', nickname: 'Bad', avatar: 'fox' });
    assert.equal(badJoin.ok, false, 'Alphanumeric PIN must be rejected');

    // 2. Join 3 Players + Smartboard Spectator + Pre-Launch Settings Verified
    const j1 = await emitAck(p1, 'player:join', { code, nickname: 'Rahul', avatar: 'fox' });
    const j2 = await emitAck(p2, 'player:join', { code, nickname: 'Maya', avatar: 'astro' });
    const j3 = await emitAck(p3, 'player:join', { code, nickname: 'Alex', avatar: 'robot' });
    assert.equal(j1.ok && j2.ok && j3.ok, true);

    const sbJoin = await emitAck(smartboard, 'room:spectate', { code });
    assert.equal(sbJoin.ok, true);
    assert.equal(sbJoin.state.displayMode, 'smartboard_only');
    assert.equal(sbJoin.state.progressionMode, 'manual');
    assert.equal(sbJoin.state.smartBoardMode, true);

    // Players cannot alter host settings
    const unauthorizedSb = await emitAck(p1, 'host:smartboard', { code, smartBoardMode: false });
    assert.equal(unauthorizedSb.ok, false);

    // 3. Start Question 1 & Verify Anti-Cheat Visibility, Real-Time Alerts, & Smartboard OFF/ON
    const p1Id = j1.participantId || j1.playerId;
    const alertPromise = waitForEvent(host, 'host:cheat_alert', (a) => a.playerId === p1Id);
    let p2ReceivedCheat = false;
    p2.on('host:cheat_alert', () => { p2ReceivedCheat = true; });

    const startRes = await emitAck(host, 'game:start', { code });
    assert.equal(startRes.ok, true);

    // Ensure correctIndex is withheld during active question
    const activeState = (await emitAck(p1, 'room:request_state', { code })).state;
    assert.equal(activeState.status, 'active');
    assert.equal(activeState.currentQuestion.correctIndex, undefined, 'correctIndex must not be exposed during active question');

    // Player switches tab -> Host receives alert immediately, P2 does NOT
    const actRes = await emitAck(p1, 'player:activity', { code, activityType: 'tab_switch' });
    assert.equal(actRes.ok, true);
    const alert = await alertPromise;
    assert.equal(alert.playerName, 'Rahul');
    assert.equal(alert.questionNumber, 1);
    assert.equal(alert.totalViolations, 1);
    assert.equal(p2ReceivedCheat, false, 'Other players must not receive host cheat alerts');

    // Host warns Rahul -> Rahul receives warning
    const warnPromise = waitForEvent(p1, 'player:warning');
    const warnRes = await emitAck(host, 'host:cheat_action', { code, alertId: alert.id, playerId: p1Id, action: 'warn' });
    assert.equal(warnRes.ok, true);
    const warnMsg = await warnPromise;
    assert.ok(warnMsg.message.toLowerCase().includes('warning'));

    // Smartboard OFF mid-question -> state updates WITHOUT pausing or rejecting answers
    const sbOffRes = await emitAck(host, 'host:smartboard', { code, smartBoardMode: false });
    assert.equal(sbOffRes.ok, true);
    assert.equal(sbOffRes.smartBoardMode, false);

    const a1 = await emitAck(p1, 'game:answer', { code, answerIndex: 1, questionId: 'q1' });
    const a2 = await emitAck(p2, 'game:answer', { code, answerIndex: 0, questionId: 'q1' });
    const a3 = await emitAck(p3, 'game:answer', { code, answerIndex: 1, questionId: 'q1' });
    assert.equal(a1.ok && a2.ok && a3.ok, true, 'Players must still answer smoothly while Smartboard is OFF');

    // Turn Smartboard back ON mid-match
    const sbOnRes = await emitAck(host, 'host:smartboard', { code, smartBoardMode: true });
    assert.equal(sbOnRes.smartBoardMode, true);

    // Reveal Answer & Check Intermediate Leaderboard + Manual Progression Hold
    await emitAck(host, 'host:reveal', { code });
    const q1Results = (await emitAck(host, 'room:request_state', { code })).state;
    assert.equal(q1Results.status, 'results');
    assert.equal(q1Results.currentQuestion.correctIndex, 1);
    assert.equal(q1Results.players[0].score > 0, true);

    // 4. Switch Progression Mode Mid-Quiz (Manual -> Auto) & verify Answer Poll Graph -> Top 5 Scoreboard -> Auto-Advance to Q2
    const scoreboardPromise = waitForEvent(
      smartboard,
      'room:state',
      (s) => s.status === 'results' && s.questionIndex === 0 && s.resultsStage === 'scoreboard',
      2500
    );
    const progRes = await emitAck(host, 'host:progression', { code, progressionMode: 'auto', autoAdvanceDelayMs: 2000 });
    assert.equal(progRes.ok, true);
    assert.equal(progRes.progressionMode, 'auto');
    assert.equal(progRes.resultsStage, 'graph', 'Auto progression must start on answer poll graph stage');

    const sbStage = await scoreboardPromise;
    assert.equal(sbStage.resultsStage, 'scoreboard', 'Auto progression must show Top 5 scoreboard before next question');

    // Wait for automatic transition to Question 2
    const q2Active = await waitForEvent(smartboard, 'room:state', (s) => s.status === 'active' && s.questionIndex === 1, 3500);
    assert.equal(q2Active.questionIndex, 1, 'Auto progression must load Question 2');

    // Switch back to Manual mid-quiz before Q2 finishes
    await emitAck(host, 'host:progression', { code, progressionMode: 'manual' });
    await emitAck(p1, 'game:answer', { code, answerIndex: 1, questionId: 'q2' });
    await emitAck(host, 'host:reveal', { code });

    // Confirm Manual holds at graph stage and syncs manual switch to scoreboard
    await new Promise((r) => setTimeout(r, 400));
    const heldState = (await emitAck(host, 'room:request_state', { code })).state;
    assert.equal(heldState.status, 'results', 'Manual progression must wait for host');
    assert.equal(heldState.resultsStage, 'graph', 'Manual reveal starts on answer poll graph');

    const manualSbPromise = waitForEvent(
      smartboard,
      'room:state',
      (s) => s.status === 'results' && s.questionIndex === 1 && s.resultsStage === 'scoreboard',
      2000
    );
    const stageRes = await emitAck(host, 'host:results_stage', { code, stage: 'scoreboard' });
    assert.equal(stageRes.ok, true);
    const manualSb = await manualSbPromise;
    assert.equal(manualSb.resultsStage, 'scoreboard', 'Manual scoreboard toggle must sync to smartboard');

    // End quiz to test Sequential Top 3 Winner Reveal
    const endRes = await emitAck(host, 'host:end', { code });
    assert.equal(endRes.ok, true);

    const finishedInitial = (await emitAck(smartboard, 'room:request_state', { code })).state;
    assert.equal(finishedInitial.status, 'completed');
    assert.equal(finishedInitial.podiumStage, 0);
    assert.equal(finishedInitial.revealedPodium.length, 0, 'Must NOT reveal all 3 winners at the beginning');

    // Step 1 -> 3rd place
    await emitAck(host, 'host:podium_next', { code });
    const stage1 = (await emitAck(smartboard, 'room:request_state', { code })).state;
    assert.equal(stage1.podiumStage, 1);
    assert.equal(stage1.revealedPodium.length, 1);
    assert.equal(stage1.revealedPodium[0].rank, 3);

    // Step 2 -> 2nd place
    await emitAck(host, 'host:podium_next', { code });
    const stage2 = (await emitAck(smartboard, 'room:request_state', { code })).state;
    assert.equal(stage2.podiumStage, 2);
    assert.equal(stage2.revealedPodium.length, 2);
    assert.equal(stage2.revealedPodium[1].rank, 2);

    // Reconnection check during reveal must preserve stage 2
    const reconnRes = await emitAck(host, 'host:reconnect', { code, token: createRes.hostToken });
    assert.equal(reconnRes.ok, true);
    assert.equal(reconnRes.state.podiumStage, 2, 'Reconnect must not reset podium reveal sequence');

    // Step 3 -> Champion (#1)
    await emitAck(host, 'host:podium_next', { code });
    const stage3 = (await emitAck(smartboard, 'room:request_state', { code })).state;
    assert.equal(stage3.podiumStage, 3);
    assert.equal(stage3.revealedPodium.length, 3);
    assert.equal(stage3.revealedPodium[2].rank, 1);

    console.log('✓ All Classroom & Host Control Enhancement checks passed (4-digit PIN, 3 display modes, Smartboard ON/OFF, Auto/Manual mid-quiz switch, Real-time Anti-Cheat alerts, Sequential 3rd->2nd->1st podium reveal)');
  } finally {
    host.close();
    p1.close();
    p2.close();
    p3.close();
    smartboard.close();
    roomManager.shutdown();
    io.close();
    httpServer.close();
  }
}

run().catch((err) => {
  console.error('✗ classroom-enhancements.mjs failed:', err);
  process.exit(1);
});
