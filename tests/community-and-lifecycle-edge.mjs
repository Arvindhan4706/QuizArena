import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const ORIGIN = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';

async function req(route, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${ORIGIN}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, body: data, cookie: nextCookie };
}

function connect(sock) {
  return new Promise((res, rej) => {
    sock.once('connect', res);
    sock.once('connect_error', rej);
    sock.connect();
  });
}

function emitAck(sock, ev, payload) {
  return new Promise((res, rej) => {
    sock.timeout(5000).emit(ev, payload, (err, r) => (err ? rej(err) : res(r)));
  });
}

async function main() {
  console.log('=== Andzee Community Controls, Room Leave/Close & Team HUD Data Test ===');
  const ts = Date.now();
  const g1 = await req('/api/auth/guest', { method: 'POST', body: { nickname: `HostEdge_${ts}` } });
  const g2 = await req('/api/auth/guest', { method: 'POST', body: { nickname: `PeerEdge_${ts}` } });
  assert.equal(g1.status, 200);
  assert.equal(g2.status, 200);

  // 1. Guest friend add by nickname, accept, and remove
  const frAdd = await req('/api/social/friends', { method: 'POST', cookie: g1.cookie, body: { target: `PeerEdge_${ts}` } });
  assert.equal(frAdd.status, 201);
  const fid = frAdd.body.friendship.id;
  const frAcc = await req('/api/social/friends', { method: 'PATCH', cookie: g2.cookie, body: { friendshipId: fid, action: 'accept' } });
  assert.equal(frAcc.status, 200);
  const frRem = await req('/api/social/friends', { method: 'PATCH', cookie: g1.cookie, body: { friendshipId: fid, action: 'remove' } });
  assert.equal(frRem.status, 200);
  const graphAfter = await req('/api/social/friends', { cookie: g1.cookie });
  assert.equal(graphAfter.body.friendships.some((f) => f.id === fid), false);
  console.log('✓ 1. Guest friend add-by-nickname, accept, and remove verified');

  // 2. Clan create, join, and leave
  const cCreate = await req('/api/social/clans', { method: 'POST', cookie: g1.cookie, body: { name: `Squad_${ts}`, tag: 'SQD' } });
  assert.equal(cCreate.status, 201);
  const clanId = cCreate.body.clan.id;
  const cJoin = await req('/api/social/clans', { method: 'POST', cookie: g2.cookie, body: { action: 'join', inviteCode: cCreate.body.clan.inviteCode } });
  assert.equal(cJoin.status, 200);
  const cLeave = await req('/api/social/clans', { method: 'POST', cookie: g2.cookie, body: { action: 'leave', clanId } });
  assert.equal(cLeave.status, 200);
  const g2Social = await req('/api/social/friends', { cookie: g2.cookie });
  assert.equal(g2Social.body.clans.some((c) => c.id === clanId), false);
  console.log('✓ 2. Clan create, join, and leave verified');

  // 3. Tournament create and organizer cancel
  const qRes = await req('/api/quizzes', {
    method: 'POST',
    cookie: g1.cookie,
    body: {
      title: `Cancel Tour Quiz ${ts}`,
      subject: 'General',
      difficulty: 'Easy',
      questions: [{ prompt: '3+3?', options: ['5', '6'], correctIndex: 1, timeLimit: 10 }],
    },
  });
  const tCreate = await req('/api/tournaments', { method: 'POST', cookie: g1.cookie, body: { title: `Cup ${ts}`, quizId: qRes.body.quiz.id, format: 'knockout', mode: 'team' } });
  assert.equal(tCreate.status, 201);
  const tCancelUnauth = await req('/api/tournaments', { method: 'PATCH', cookie: g2.cookie, body: { action: 'cancel', tournamentId: tCreate.body.tournament.id } });
  assert.equal(tCancelUnauth.status, 403);
  const tCancel = await req('/api/tournaments', { method: 'PATCH', cookie: g1.cookie, body: { action: 'cancel', tournamentId: tCreate.body.tournament.id } });
  assert.equal(tCancel.status, 200);
  assert.equal(tCancel.body.tournament.status, 'cancelled');
  console.log('✓ 3. Tournament organizer cancel + non-organizer 403 verified');

  // 4. Team Clash modeDetails.teams payload, player:leave, and host room:close
  const hTok = g1.cookie.match(/quizarena_session=([^;]+)/)?.[1];
  const hSock = io(ORIGIN, { transports: ['websocket'], reconnection: false, autoConnect: false, extraHeaders: { cookie: g1.cookie } });
  const pSock1 = io(ORIGIN, { transports: ['websocket'], reconnection: false, autoConnect: false, extraHeaders: { cookie: g2.cookie } });
  const pSock2 = io(ORIGIN, { transports: ['websocket'], reconnection: false, autoConnect: false });
  await Promise.all([connect(hSock), connect(pSock1), connect(pSock2)]);
  try {
    const cr = await emitAck(hSock, 'room:create', { quizId: qRes.body.quiz.id, sessionToken: hTok, mode: 'team', maxPlayers: 10 });
    assert.equal(cr.ok, true);
    const j1 = await emitAck(pSock1, 'player:join', { code: cr.code, nickname: 'CrimsonOne', avatar: 'kaelen' });
    const j2 = await emitAck(pSock2, 'player:join', { code: cr.code, nickname: 'AzureOne', avatar: 'sora' });
    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);
    assert.ok(Array.isArray(j2.state?.modeDetails?.teams) && j2.state.modeDetails.teams.length === 2, 'Team Clash snapshot must expose modeDetails.teams');

    const leaveAck = await emitAck(pSock1, 'player:leave', { code: cr.code });
    assert.equal(leaveAck.ok, true);
    const snapAfterLeave = await emitAck(hSock, 'room:request_state', { code: cr.code });
    assert.equal(snapAfterLeave.state.playerCount, 1);

    const closedEvt = new Promise((res) => pSock2.once('room:closed', res));
    const closeAck = await emitAck(hSock, 'room:close', { code: cr.code });
    assert.equal(closeAck.ok, true);
    const closed = await closedEvt;
    assert.equal(closed.code, cr.code);
    console.log('✓ 4. Team Clash modeDetails.teams, player:leave, and host room:close verified');
  } finally {
    hSock.close();
    pSock1.close();
    pSock2.close();
    await req('/api/auth/delete', { method: 'POST', cookie: g1.cookie, body: { confirmation: 'DELETE' } });
    await req('/api/auth/delete', { method: 'POST', cookie: g2.cookie, body: { confirmation: 'DELETE' } });
  }
}

main().catch((err) => {
  console.error('❌ Edge lifecycle test failed:', err);
  process.exit(1);
});
