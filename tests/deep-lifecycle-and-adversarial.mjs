/**
 * Andzee — Deep Community Lifecycle, Room Security & Adversarial Edge-Case Suite
 *
 * Covers:
 *  1. Friends: nickname/ID lookup, duplicate, self-request, invalid/empty ID,
 *     unauthorized removal, unsupported action, and accept-after-sender-deleted.
 *  2. Clans: create, join, non-member leave (403), leader transfer when leader leaves,
 *     simultaneous leaves (Promise.all) & empty-clan cleanup.
 *  3. Tournaments: organizer cancel, non-organizer 403, duplicate cancel, join/start
 *     after cancel, completed tournament cancel rejection, invalid ID, unsupported action.
 *  4. Room lifecycle & security: non-host room:close rejected, simultaneous player:leave,
 *     answer-after-leave rejected, cross-room access rejected, mid-game room:close with
 *     bot timers cleared, duplicate close rejected, stale socket events rejected.
 *  5. Adversarial gameplay & rate-limiter: Survival elimination answer rejection,
 *     post-game answer rejection, invalid answer payload, duplicate answer, and
 *     capacity-exhausted RateLimiter preserving legitimate user state.
 */
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { RateLimiter } from '../server/rateLimiter.mjs';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function api(path, { method = 'GET', body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: BASE };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const nextCookie = setCookie ? setCookie.split(';')[0] : cookie;
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data, cookie: nextCookie };
}

async function createGuest(nickname) {
  const res = await api('/api/auth/guest', { method: 'POST', body: { nickname } });
  assert.ok(res.status === 200 || res.status === 201, `Guest creation failed for ${nickname}: ${JSON.stringify(res.data)}`);
  return { user: res.data.user, cookie: res.cookie };
}

function connectSocket(cookie) {
  return new Promise((resolve, reject) => {
    const s = ioClient(BASE, {
      transports: ['websocket'],
      extraHeaders: cookie ? { Cookie: cookie } : {},
      reconnection: false,
    });
    const timer = setTimeout(() => { s.disconnect(); reject(new Error('Socket connect timeout')); }, 5000);
    s.on('connect', () => { clearTimeout(timer); resolve(s); });
    s.on('connect_error', (err) => { clearTimeout(timer); reject(err); });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

async function testFriendsDeep() {
  const suffix = Date.now().toString(36).slice(-4);
  const a = await createGuest(`FrA_${suffix}`);
  const b = await createGuest(`FrB_${suffix}`);
  const c = await createGuest(`FrC_${suffix}`);
  const doomed = await createGuest(`FrDoom_${suffix}`);

  // Invalid / empty / self friend requests
  const emptyRes = await api('/api/social/friends', { method: 'POST', cookie: a.cookie, body: { target: '   ' } });
  assert.equal(emptyRes.status, 400);
  const missingRes = await api('/api/social/friends', { method: 'POST', cookie: a.cookie, body: { target: 'nonexistent-user-xyz' } });
  assert.equal(missingRes.status, 400);
  const selfRes = await api('/api/social/friends', { method: 'POST', cookie: a.cookie, body: { target: a.user.id } });
  assert.equal(selfRes.status, 400);

  // Send by nickname + duplicate idempotency
  const req1 = await api('/api/social/friends', { method: 'POST', cookie: a.cookie, body: { target: b.user.nickname } });
  assert.equal(req1.status, 201);
  const reqDup = await api('/api/social/friends', { method: 'POST', cookie: a.cookie, body: { target: b.user.id } });
  assert.equal(reqDup.status, 201);
  assert.equal(reqDup.data.alreadyExists, true);
  const fid = req1.data.friendship.id;

  // Unauthorized third party C cannot accept or remove A-B friendship
  const unauthAccept = await api('/api/social/friends', { method: 'PATCH', cookie: c.cookie, body: { friendshipId: fid, action: 'accept' } });
  assert.equal(unauthAccept.status, 403);
  const unauthRemove = await api('/api/social/friends', { method: 'PATCH', cookie: c.cookie, body: { friendshipId: fid, action: 'remove' } });
  assert.equal(unauthRemove.status, 403);

  // Unsupported action rejected
  const badAction = await api('/api/social/friends', { method: 'PATCH', cookie: b.cookie, body: { friendshipId: fid, action: 'elevate' } });
  assert.equal(badAction.status, 403);

  // Requester A cannot accept their own outgoing request
  const selfAccept = await api('/api/social/friends', { method: 'PATCH', cookie: a.cookie, body: { friendshipId: fid, action: 'accept' } });
  assert.equal(selfAccept.status, 403);

  // Recipient B accepts, then removes
  const acc = await api('/api/social/friends', { method: 'PATCH', cookie: b.cookie, body: { friendshipId: fid, action: 'accept' } });
  assert.equal(acc.status, 200);
  const rem = await api('/api/social/friends', { method: 'PATCH', cookie: a.cookie, body: { friendshipId: fid, action: 'remove' } });
  assert.equal(rem.status, 200);

  // Accept after sender deleted
  const doomedReq = await api('/api/social/friends', { method: 'POST', cookie: doomed.cookie, body: { target: b.user.id } });
  assert.equal(doomedReq.status, 201);
  const delRes = await api('/api/auth/delete', { method: 'POST', cookie: doomed.cookie, body: { confirmation: 'DELETE' } });
  assert.equal(delRes.status, 200);
  const staleAccept = await api('/api/social/friends', { method: 'PATCH', cookie: b.cookie, body: { friendshipId: doomedReq.data.friendship.id, action: 'accept' } });
  assert.equal(staleAccept.status, 403, 'Accepting request from deleted sender must fail');

  console.log('✓ 1. Friends deep lifecycle (nickname/ID, self/dup/invalid, unauthorized 403, deleted-sender rejection) verified');
}

async function testClansDeep() {
  const suffix = Date.now().toString(36).slice(-4);
  const leader = await createGuest(`ClLead_${suffix}`);
  const m2 = await createGuest(`ClM2_${suffix}`);
  const m3 = await createGuest(`ClM3_${suffix}`);
  const outsider = await createGuest(`ClOut_${suffix}`);

  const created = await api('/api/social/clans', {
    method: 'POST',
    cookie: leader.cookie,
    body: { name: `EdgeClan_${suffix}`, tag: 'EDG' },
  });
  assert.equal(created.status, 201);
  const clan = created.data.clan;

  // M2 and M3 join
  const j2 = await api('/api/social/clans', { method: 'POST', cookie: m2.cookie, body: { action: 'join', inviteCode: clan.inviteCode } });
  assert.equal(j2.status, 200);
  const j3 = await api('/api/social/clans', { method: 'POST', cookie: m3.cookie, body: { action: 'join', inviteCode: clan.inviteCode } });
  assert.equal(j3.status, 200);

  // Outsider leave rejected with 403; invalid clanId returns 404
  const outLeave = await api('/api/social/clans', { method: 'POST', cookie: outsider.cookie, body: { action: 'leave', clanId: clan.id } });
  assert.equal(outLeave.status, 403);
  const badLeave = await api('/api/social/clans', { method: 'POST', cookie: m2.cookie, body: { action: 'leave', clanId: 'no-such-clan' } });
  assert.equal(badLeave.status, 404);

  // Leader leaves -> leadership transfers to M2
  const leadLeave = await api('/api/social/clans', { method: 'POST', cookie: leader.cookie, body: { action: 'leave', clanId: clan.id } });
  assert.equal(leadLeave.status, 200);
  const m2Graph = await api('/api/social/friends', { cookie: m2.cookie });
  const updatedClan = m2Graph.data.clans.find((c) => c.id === clan.id);
  assert.ok(updatedClan, 'Clan should still exist after leader leaves');
  assert.equal(updatedClan.ownerId, m2.user.id, 'Leadership must transfer to next member');
  assert.equal(updatedClan.members.find((m) => m.userId === m2.user.id)?.role, 'leader');

  // Simultaneous leaves by M2 and M3 -> empty clan cleanup
  const [l2, l3] = await Promise.all([
    api('/api/social/clans', { method: 'POST', cookie: m2.cookie, body: { action: 'leave', clanId: clan.id } }),
    api('/api/social/clans', { method: 'POST', cookie: m3.cookie, body: { action: 'leave', clanId: clan.id } }),
  ]);
  assert.equal(l2.status, 200);
  assert.equal(l3.status, 200);

  // Joining cleaned-up clan by invite code now fails with 404
  const rejoinDeleted = await api('/api/social/clans', { method: 'POST', cookie: outsider.cookie, body: { action: 'join', inviteCode: clan.inviteCode } });
  assert.equal(rejoinDeleted.status, 404, 'Empty clan should be cleaned up');

  console.log('✓ 2. Clans deep lifecycle (non-member 403, leader transfer, simultaneous leave & empty cleanup) verified');
}

async function testTournamentsDeep() {
  const suffix = Date.now().toString(36).slice(-4);
  const org = await createGuest(`TrOrg_${suffix}`);
  const p1 = await createGuest(`TrP1_${suffix}`);
  const p2 = await createGuest(`TrP2_${suffix}`);

  const qRes = await api('/api/quizzes', {
    method: 'POST',
    cookie: org.cookie,
    body: {
      title: `Tourn Quiz ${suffix}`,
      subject: 'General',
      difficulty: 'Easy',
      questions: [{ prompt: 'What is 1 + 1?', options: ['2', '3'], correctIndex: 0, timeLimit: 15 }],
    },
  });
  assert.ok(qRes.status === 200 || qRes.status === 201);
  const quizId = qRes.data.quiz.id;

  // Tournament 1: cancel edge cases
  const t1Res = await api('/api/tournaments', {
    method: 'POST',
    cookie: org.cookie,
    body: { title: `CancelCup_${suffix}`, quizId, format: 'knockout', mode: 'speed', maxParticipants: 4 },
  });
  assert.equal(t1Res.status, 201);
  const t1 = t1Res.data.tournament;

  // Register P1 and P2
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: p1.cookie, body: { action: 'join', tournamentIdOrCode: t1.id } })).status, 200);
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: p2.cookie, body: { action: 'join', tournamentIdOrCode: t1.id } })).status, 200);

  // Non-organizer cancel -> 403; unsupported action -> 400; invalid ID -> 403
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: p1.cookie, body: { action: 'cancel', tournamentId: t1.id } })).status, 403);
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'bogus', tournamentId: t1.id } })).status, 400);
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'cancel', tournamentId: 'bad-id' } })).status, 403);

  // Organizer cancels -> 200; duplicate cancel -> 403; join cancelled -> 400; start cancelled -> 403
  const c1 = await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'cancel', tournamentId: t1.id } });
  assert.equal(c1.status, 200);
  assert.equal(c1.data.tournament.status, 'cancelled');
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'cancel', tournamentId: t1.id } })).status, 403);
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'join', tournamentIdOrCode: t1.id } })).status, 400);
  assert.equal((await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'start', tournamentId: t1.id } })).status, 403);

  // Tournament 2: complete then attempt cancel -> 403
  const t2Res = await api('/api/tournaments', {
    method: 'POST',
    cookie: org.cookie,
    body: { title: `FinishCup_${suffix}`, quizId, format: 'knockout', mode: 'speed', maxParticipants: 4 },
  });
  const t2 = t2Res.data.tournament;
  await api('/api/tournaments', { method: 'PATCH', cookie: p1.cookie, body: { action: 'join', tournamentIdOrCode: t2.id } });
  await api('/api/tournaments', { method: 'PATCH', cookie: p2.cookie, body: { action: 'join', tournamentIdOrCode: t2.id } });
  const started = await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'start', tournamentId: t2.id } });
  assert.equal(started.status, 200);
  const matchId = started.data.tournament.matches[0].id;
  const recorded = await api('/api/tournaments', {
    method: 'PATCH',
    cookie: org.cookie,
    body: { action: 'record_winner', tournamentId: t2.id, matchId, winnerId: p1.user.id },
  });
  assert.equal(recorded.status, 200);
  assert.equal(recorded.data.tournament.status, 'completed');
  assert.equal(recorded.data.tournament.winnerId, p1.user.id);

  // Cannot cancel completed tournament
  const cancelCompleted = await api('/api/tournaments', { method: 'PATCH', cookie: org.cookie, body: { action: 'cancel', tournamentId: t2.id } });
  assert.equal(cancelCompleted.status, 403);

  console.log('✓ 3. Tournaments deep lifecycle (cancel auth, dup cancel, post-cancel blocks, completed-cancel 403) verified');
}

async function testRoomLifecycleAndAdversarial() {
  const host = await createGuest(`RmHost_${Date.now().toString(36).slice(-3)}`);
  const qRes = await api('/api/quizzes', {
    method: 'POST',
    cookie: host.cookie,
    body: {
      title: 'Survival & Lifecycle Quiz',
      subject: 'General',
      difficulty: 'Easy',
      questions: [
        { prompt: 'Survival Question One?', options: ['Right', 'Wrong'], correctIndex: 0, timeLimit: 20 },
        { prompt: 'Survival Question Two?', options: ['Right', 'Wrong'], correctIndex: 0, timeLimit: 20 },
        { prompt: 'Survival Question Three?', options: ['Right', 'Wrong'], correctIndex: 0, timeLimit: 20 },
        { prompt: 'Survival Question Four?', options: ['Right', 'Wrong'], correctIndex: 0, timeLimit: 20 },
      ],
    },
  });
  assert.ok(qRes.status === 200 || qRes.status === 201);
  const quizId = qRes.data.quiz.id;
  const hostToken = host.cookie.match(/quizarena_session=([^;]+)/)?.[1];

  const sHost = await connectSocket(host.cookie);
  const sP1 = await connectSocket();
  const sP2 = await connectSocket();
  const sP3 = await connectSocket();
  const sOtherHost = await connectSocket(host.cookie);

  try {
    // Create Room A (Survival) and Room B (Speed)
    const rA = await emitAck(sHost, 'room:create', { quizId, sessionToken: hostToken, mode: 'survival', hostName: 'HostA', maxPlayers: 10, randomizeOptions: false });
    assert.equal(rA.ok, true, `rA create failed: ${JSON.stringify(rA)}`);
    const rB = await emitAck(sOtherHost, 'room:create', { quizId, sessionToken: hostToken, mode: 'speed', hostName: 'HostB', maxPlayers: 10, randomizeOptions: false });
    assert.equal(rB.ok, true, `rB create failed: ${JSON.stringify(rB)}`);

    const j1 = await emitAck(sP1, 'player:join', { code: rA.code, nickname: 'SurvPlayer', avatar: 'kaelen' });
    const j2 = await emitAck(sP2, 'player:join', { code: rA.code, nickname: 'Leaver1', avatar: 'sora' });
    const j3 = await emitAck(sP3, 'player:join', { code: rA.code, nickname: 'Leaver2', avatar: 'dev' });
    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);
    assert.equal(j3.ok, true);

    // Non-host cannot close Room A
    const badClose = await emitAck(sP1, 'room:close', { code: rA.code });
    assert.equal(badClose.ok, false);

    // Simultaneous player:leave by P2 and P3
    const [lv2, lv3] = await Promise.all([
      emitAck(sP2, 'player:leave', { code: rA.code }),
      emitAck(sP3, 'player:leave', { code: rA.code }),
    ]);
    assert.equal(lv2.ok, true);
    assert.equal(lv3.ok, true);

    // Start Survival Arena
    const started = await emitAck(sHost, 'game:start', { code: rA.code });
    assert.equal(started.ok, true);

    // Answer after leaving (P2) -> rejected
    const afterLeaveAns = await emitAck(sP2, 'game:answer', { code: rA.code, answerIndex: 0 });
    assert.equal(afterLeaveAns.ok, false);

    // Cross-room answer attempt (P1 tries to answer in Room B) -> rejected
    const crossRoomAns = await emitAck(sP1, 'game:answer', { code: rB.code, answerIndex: 0 });
    assert.equal(crossRoomAns.ok, false);

    // Invalid answer payload -> rejected
    const badPayload = await emitAck(sP1, 'game:answer', { code: rA.code, answerIndex: 99 });
    assert.equal(badPayload.ok, false);

    // Burn all 3 lives of P1 in Survival Arena (Q1, Q2, Q3 wrong)
    for (let q = 0; q < 3; q++) {
      const wrong = await emitAck(sP1, 'game:answer', { code: rA.code, answerIndex: 1 });
      assert.equal(wrong.ok, true, `Wrong answer ${q + 1} should register`);
      // Duplicate answer rejected
      const dup = await emitAck(sP1, 'game:answer', { code: rA.code, answerIndex: 0 });
      assert.equal(dup.ok, false, 'Duplicate answer must be rejected');
      if (q < 2) {
        await emitAck(sHost, 'game:next', { code: rA.code });
      }
    }

    // Advance to Q4 -> P1 is now eliminated (0 lives), answer must be rejected!
    await emitAck(sHost, 'game:next', { code: rA.code });
    const elimAns = await emitAck(sP1, 'game:answer', { code: rA.code, answerIndex: 0 });
    assert.equal(elimAns.ok, false, 'Eliminated player answer must be rejected');

    // Finish Room A via game:next -> answer after game completion rejected
    await emitAck(sHost, 'game:next', { code: rA.code });
    const postEndAns = await emitAck(sP1, 'game:answer', { code: rA.code, answerIndex: 0 });
    assert.equal(postEndAns.ok, false, 'Post-game answer must be rejected');

    // Mid-game room:close with bots on Room B -> room:closed emitted, duplicate close rejected, stale event rejected
    await emitAck(sOtherHost, 'host:add_bot', { code: rB.code });
    await emitAck(sOtherHost, 'game:start', { code: rB.code });
    const closedPromise = new Promise((resolve) => {
      sOtherHost.once('room:closed', (payload) => resolve(payload));
    });
    const closeOk = await emitAck(sOtherHost, 'room:close', { code: rB.code });
    assert.equal(closeOk.ok, true);
    const closedEvt = await closedPromise;
    assert.equal(closedEvt.code, rB.code);

    // Duplicate close rejected
    const dupClose = await emitAck(sOtherHost, 'room:close', { code: rB.code });
    assert.equal(dupClose.ok, false);

    // Stale socket event on closed room rejected
    const staleNext = await emitAck(sOtherHost, 'game:next', { code: rB.code });
    assert.equal(staleNext.ok, false);

    console.log('✓ 4. Room lifecycle & adversarial security (simultaneous leave, cross-room, elimination, post-game, mid-game close & stale events) verified');
  } finally {
    sHost.disconnect();
    sP1.disconnect();
    sP2.disconnect();
    sP3.disconnect();
    sOtherHost.disconnect();
  }
}

function testRateLimiterCapacityIsolation() {
  const rl = new RateLimiter(10_000, 3, 50);
  assert.equal(rl.check('legit-user', 1), true);
  assert.equal(rl.check('legit-user', 1), true);
  // Flood 100 unique keys to exhaust capacity
  for (let i = 0; i < 100; i++) {
    rl.check(`flood-${i}`, 1);
  }
  // Legitimate user still has 1 remaining request (not corrupted/evicted), then 4th is blocked
  assert.equal(rl.check('legit-user', 1), true, 'Legitimate user state preserved under capacity exhaustion');
  assert.equal(rl.check('legit-user', 1), false, 'Legitimate user still accurately rate-limited on 4th hit');
  // New unknown identity rejected predictably at capacity
  assert.equal(rl.check('brand-new-attacker', 1), false, 'Unknown key rejected when at capacity');
  console.log('✓ 5. RateLimiter capacity-exhaustion isolation verified');
}

async function run() {
  console.log('=== Andzee Deep Community, Room Lifecycle & Adversarial Edge-Case Suite ===');
  await testFriendsDeep();
  await testClansDeep();
  await testTournamentsDeep();
  await testRoomLifecycleAndAdversarial();
  testRateLimiterCapacityIsolation();
}

run().catch((err) => {
  console.error('DEEP LIFECYCLE SUITE FAILED:', err);
  process.exit(1);
});
