import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { RateLimiter } from '../server/rateLimiter.mjs';

const ORIGIN = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

function client() {
  return io(ORIGIN, { transports: ['websocket'], reconnection: false, autoConnect: false, timeout: 5000 });
}

function connect(s) {
  return new Promise((res, rej) => {
    s.once('connect', res);
    s.once('connect_error', rej);
    s.connect();
  });
}

function emitAck(s, ev, payload) {
  return new Promise((res, rej) => {
    s.timeout(5000).emit(ev, payload, (err, r) => (err ? rej(err) : res(r)));
  });
}

async function main() {
  console.log('=== Andzee Rate-Limiter Eviction & Large-Room Pagination Tests ===');

  // 1. Unit test: Key-flood cannot evict active throttled violator OR active legitimate user
  const rl = new RateLimiter(60_000, 3, 25);
  assert.equal(rl.check('legit-user', 1), true);
  assert.equal(rl.check('attacker-1', 1), true);
  assert.equal(rl.check('attacker-1', 1), true);
  assert.equal(rl.check('attacker-1', 1), true);
  assert.equal(rl.check('attacker-1', 1), false, 'Attacker must be blocked at >3');

  // Flood 100 dummy keys -> exceeds maxKeys (25), must fail-closed without evicting active records
  for (let i = 0; i < 100; i += 1) {
    rl.check(`dummy-${i}`, 1);
  }
  assert.equal(rl.clients.size, 25, 'Map size must stay strictly bounded at maxKeys=25');
  assert.equal(rl.check('attacker-1', 1), false, 'Active violator must NOT be evicted by key flooding');
  assert.equal(rl.check('legit-user', 1), true, 'Legitimate user active record must still work within limit');
  console.log('✓ 1. Bounded RateLimiter preserves active violators & legitimate users under key-flood attack');

  // 2. Integration test: 45-player room snapshot truncates to 30, while room:players_page exposes all 45
  const host = client();
  const players = Array.from({ length: 45 }, () => client());
  await connect(host);
  await Promise.all(players.map(connect));
  try {
    const created = await emitAck(host, 'room:create', {
      quiz: {
        id: 'pg-test',
        title: 'Large Room Pagination Quiz',
        questions: [{ id: 'q1', prompt: '1+1?', options: ['1', '2'], correctIndex: 1, timeLimit: 15 }],
      },
      mode: 'speed',
      maxPlayers: 100,
      hostName: 'PageHost',
      _testFixture: true,
    });
    assert.equal(created.ok, true);
    const code = created.code;

    await Promise.all(players.map((p, i) => emitAck(p, 'player:join', { code, nickname: `PageP${i}`, avatar: 'kaelen' })));

    const snapAck = await emitAck(host, 'room:request_state', { code });
    assert.equal(snapAck.ok, true);
    assert.equal(snapAck.state.playerCount, 45);
    assert.equal(snapAck.state.players.length, 30);
    assert.equal(snapAck.state.playersTruncated, true);

    const p1 = await emitAck(host, 'room:players_page', { code, page: 1, pageSize: 30 });
    const p2 = await emitAck(host, 'room:players_page', { code, page: 2, pageSize: 30 });
    const pInvalid = await emitAck(host, 'room:players_page', { code, page: -5, pageSize: 999 });
    const pCross = await emitAck(players[0], 'room:players_page', { code: 'ZZZZZZ', page: 1 });
    assert.equal(p1.ok, true);
    assert.equal(p2.ok, true);
    assert.equal(p1.totalPages, 2);
    assert.equal(p1.players.length, 30);
    assert.equal(p2.players.length, 15);
    assert.equal(p2.players[14].rank, 45);
    assert.equal(p1.players[0].token, undefined, 'Pagination must never expose player session tokens');
    assert.equal(pInvalid.page, 1, 'Negative page must clamp safely to 1');
    assert.equal(pInvalid.players.length, 45, 'Oversized pageSize must clamp safely to <=50');
    assert.equal(pCross.ok, false, 'Cross-room pagination must be rejected');
    console.log('✓ 2. Large room (45 players) keeps snapshot compact (30), clamps invalid pages, blocks cross-room access, and serves all 45 players');
  } finally {
    host.disconnect();
    players.forEach((p) => p.disconnect());
  }
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
