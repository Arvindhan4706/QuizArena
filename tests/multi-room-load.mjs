import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const origin = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';
const ROOM_COUNT = 3;
const PLAYERS_PER_ROOM = 5;

function client() { return io(origin, { transports: ['websocket'], reconnection: false, timeout: 8000 }); }
function connect(socket) { return new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); }); }
function emit(socket, event, payload) {
  return new Promise((resolve, reject) => socket.timeout(5000).emit(event, payload, (error, response) => error ? reject(error) : resolve(response)));
}

async function run() {
  const rooms = Array.from({ length: ROOM_COUNT }, () => ({ host: client(), players: Array.from({ length: PLAYERS_PER_ROOM }, () => client()), states: [] }));
  const started = Date.now();
  try {
    await Promise.all(rooms.flatMap((room) => [connect(room.host), ...room.players.map(connect)]));
    const quiz = { id: 'multi-room-load-fixture', title: 'Isolated Load Fixture', questions: [{ id: 'q1', prompt: '2 + 2?', options: ['3', '4'], correctIndex: 1, timeLimit: 15 }] };
    await Promise.all(rooms.map(async (room, roomIndex) => {
      room.players.forEach((socket) => socket.on('room:state', (state) => room.states.push(state)));
      const created = await emit(room.host, 'room:create', { quiz, mode: 'speed', maxPlayers: PLAYERS_PER_ROOM, hostName: `Load Host ${roomIndex + 1}`, _testFixture: true });
      assert.equal(created.ok, true);
      room.code = created.code;
      const joins = await Promise.all(room.players.map((socket, index) => emit(socket, 'player:join', { code: room.code, nickname: `R${roomIndex + 1}P${index + 1}`, avatar: '⭐' })));
      joins.forEach((result) => assert.equal(result.ok, true));
      const ready = await Promise.all(room.players.map((socket) => emit(socket, 'player:ready', { code: room.code, ready: true })));
      ready.forEach((result) => assert.equal(result.ok, true));
      assert.equal((await emit(room.host, 'room:request_state', { code: room.code })).state.players.filter((player) => player.ready).length, PLAYERS_PER_ROOM);
      assert.equal((await emit(room.host, 'game:start', { code: room.code })).ok, true);
      const answers = await Promise.all(room.players.map((socket) => emit(socket, 'game:answer', { code: room.code, answerIndex: 1 })));
      answers.forEach((result) => assert.equal(result.ok, true));
      const state = await emit(room.host, 'room:request_state', { code: room.code });
      assert.equal(state.ok, true);
      assert.equal(state.state.playerCount, PLAYERS_PER_ROOM);
      assert.equal(state.state.answeredCount, PLAYERS_PER_ROOM);
      room.finalState = state.state;
    }));
    const elapsed = Date.now() - started;
    const synchronized = rooms.filter((room) => room.states.some((state) => state.code === room.code && state.playerCount === PLAYERS_PER_ROOM && state.answeredCount === PLAYERS_PER_ROOM)).length;
    console.log(`Multi-room load passed: ${ROOM_COUNT} rooms, ${ROOM_COUNT * PLAYERS_PER_ROOM} players, ${synchronized}/${ROOM_COUNT} rooms synchronized, ${elapsed}ms total.`);
  } finally {
    rooms.forEach((room) => { room.host.disconnect(); room.players.forEach((socket) => socket.disconnect()); });
  }
}

run().catch((error) => { console.error('Multi-room load failed:', error); process.exit(1); });
