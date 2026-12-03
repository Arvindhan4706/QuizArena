import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const origin = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';
const host = io(origin, { transports: ['websocket'], reconnection: false, timeout: 5000 });
const playerOne = io(origin, { transports: ['websocket'], reconnection: false, timeout: 5000 });
const playerTwo = io(origin, { transports: ['websocket'], reconnection: false, timeout: 5000 });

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
    waitFor(predicate, timeoutMs = 4000) {
      if (latest && predicate(latest)) return Promise.resolve(latest);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((item) => item.resolve === wrappedResolve);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('Timed out waiting for room state'));
        }, timeoutMs);
        function wrappedResolve(value) { clearTimeout(timer); resolve(value); }
        waiters.push({ predicate, resolve: wrappedResolve });
      });
    },
  };
}

const hostStates = stateStream(host);
const playerOneStates = stateStream(playerOne);
const playerTwoStates = stateStream(playerTwo);

try {
  await Promise.all([connect(host), connect(playerOne), connect(playerTwo)]);
  const quiz = {
    id: 'smoke-test', title: 'Realtime smoke test', questions: [
      { id: 'q1', prompt: 'Which option is correct?', options: ['No', 'Yes'], correctIndex: 1, explanation: 'The server kept this hidden until lock.', hints: ['Try the second choice.'], timeLimit: 20 },
      { id: 'q2', prompt: 'Can a hint be requested?', options: ['No', 'Yes'], correctIndex: 1, explanation: 'Hints are granted by the server.', hints: ['This hint costs 25 points.'], timeLimit: 20 },
    ],
  };
  const created = await emitAck(host, 'room:create', { quiz, mode: 'speed', maxPlayers: 8, hostName: 'Smoke host', _testFixture: true });
  assert.equal(created.ok, true, created.error);
  const code = created.code;

  const one = await emitAck(playerOne, 'player:join', { code, nickname: 'Tester One', avatar: '🚀' });
  const two = await emitAck(playerTwo, 'player:join', { code, nickname: 'Tester Two', avatar: '🦊' });
  assert.equal(one.ok, true, one.error);
  assert.equal(two.ok, true, two.error);
  await hostStates.waitFor((state) => state.playerCount === 2);

  assert.equal((await emitAck(host, 'game:start', { code })).ok, true);
  const firstQuestion = await hostStates.waitFor((state) => state.status === 'active');
  assert.equal(Object.hasOwn(firstQuestion.currentQuestion, 'correctIndex'), false, 'answer key leaked before lock');
  assert.equal(Object.hasOwn(firstQuestion.currentQuestion, 'explanation'), false, 'explanation leaked before lock');

  assert.equal((await emitAck(playerOne, 'game:answer', { code, answerIndex: 1 })).ok, true);
  const duplicate = await emitAck(playerOne, 'game:answer', { code, answerIndex: 0 });
  assert.equal(duplicate.ok, false, 'duplicate answer was accepted');
  assert.equal((await emitAck(playerTwo, 'game:answer', { code, answerIndex: 0 })).ok, true);
  const firstResult = await hostStates.waitFor((state) => state.status === 'results');
  assert.equal(firstResult.currentQuestion.correctIndex, 1);
  assert.equal(firstResult.currentQuestion.explanation, 'The server kept this hidden until lock.');
  assert.ok(firstResult.players.find((player) => player.nickname === 'Tester One').score >= 100);
  assert.equal(firstResult.players.find((player) => player.nickname === 'Tester Two').score, 0);

  assert.equal((await emitAck(host, 'game:next', { code })).ok, true);
  await hostStates.waitFor((state) => state.status === 'active' && state.questionIndex === 1);
  const hint = await emitAck(playerOne, 'hint:request', { code });
  assert.equal(hint.ok, true, hint.error);
  assert.equal(hint.penalty, 25);
  assert.equal(hint.hint, 'This hint costs 25 points.');
  assert.equal((await emitAck(playerOne, 'game:answer', { code, answerIndex: 1 })).ok, true);
  assert.equal((await emitAck(playerTwo, 'game:answer', { code, answerIndex: 1 })).ok, true);
  await hostStates.waitFor((state) => state.status === 'results' && state.questionIndex === 1);
  assert.equal((await emitAck(host, 'game:next', { code })).ok, true);
  const completed = await hostStates.waitFor((state) => state.status === 'completed');
  assert.equal(completed.questionIndex, 2);
  console.log(`Realtime smoke test passed for room ${code}: join, hidden key, duplicate rejection, hint, scoring, results, completion.`);
} finally {
  host.disconnect();
  playerOne.disconnect();
  playerTwo.disconnect();
}
