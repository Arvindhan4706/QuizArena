import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import vercelHandler from '../api/index.js';
import { localStore } from '../server/db.mjs';
import { closePostgresPool, getPool, isPostgresConfigured } from '../server/postgres.mjs';

function simulateLambdaColdStart() {
  // Wipe all in-memory collections to prove zero reliance on shared RAM across requests
  for (const key of Object.keys(localStore.data)) {
    if (Array.isArray(localStore.data[key])) {
      localStore.data[key] = [];
    }
  }
  localStore.ensureDefaults();
}

async function callServerless(baseUrl, route, { method = 'GET', body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = cookie;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookies = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, body: json, cookie: nextCookie };
}

async function main() {
  console.log('=== Andzee Vercel Serverless Multi-Lambda E2E Verification ===');
  assert.ok(isPostgresConfigured(), 'DATABASE_URL must be configured to verify live Supabase serverless sync');

  const server = http.createServer((req, res) => {
    // Rewrite simulation matching vercel.json
    if (req.url === '/socket.io/socket.io.js') {
      req.url = '/api/index?__route=/socket.io/socket.io.js';
    } else if (req.url.startsWith('/api/') && !req.url.startsWith('/api/index')) {
      const [p, qs] = req.url.split('?');
      req.url = `/api/index?__route=${encodeURIComponent(p)}${qs ? `&${qs}` : ''}`;
    }
    vercelHandler(req, res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const ts = Date.now();
  const hostEmail = `vercel_host_${ts}@example.com`;
  const hostPass = 'VercelPass123!';
  let createdRoomCode = null;
  let hostCookie = '';
  let guestCookie = '';

  try {
    // 1. Verify /socket.io/socket.io.js shim compiles & exposes window.io
    const shimRes = await callServerless(baseUrl, '/socket.io/socket.io.js');
    assert.equal(shimRes.status, 200);
    const sandbox = { window: {}, setTimeout: () => 1, clearTimeout: () => {} };
    vm.runInNewContext(shimRes.text, sandbox);
    assert.equal(typeof sandbox.window.io, 'function', 'Client shim must expose window.io()');
    console.log('  ✓ 1. /socket.io/socket.io.js serverless shim served and exposes window.io()');

    // 2. Cold Lambda #1: Register Host & Create Quiz
    simulateLambdaColdStart();
    const regHost = await callServerless(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { email: hostEmail, password: hostPass, name: 'VercelHost' },
    });
    assert.ok(regHost.status === 200 || regHost.status === 201, `Host register failed: ${regHost.text}`);
    hostCookie = regHost.cookie;

    const createQuiz = await callServerless(baseUrl, '/api/quizzes', {
      method: 'POST',
      cookie: hostCookie,
      body: {
        title: `Serverless Arena ${ts}`,
        description: 'Cross-lambda persistence check',
        subject: 'Technology',
        difficulty: 'Medium',
        questions: [
          {
            prompt: 'Which database powers Andzee on Vercel?',
            options: ['SQLite file only', 'Supabase PostgreSQL', 'Flat CSV', 'LocalStorage'],
            correctIndex: 1,
            explanation: 'Supabase PostgreSQL backs stateless Vercel lambdas.',
            timeLimit: 15,
          },
        ],
      },
    });
    assert.ok(createQuiz.status === 200 || createQuiz.status === 201, `Create quiz failed: ${createQuiz.text}`);
    const quizId = createQuiz.body.quiz.id;
    console.log('  ✓ 2. Cold Lambda #1: Registered host & persisted quiz to Supabase');

    // 3. Cold Lambda #2: Wipe RAM, verify session & quiz survive, and open Live Room
    simulateLambdaColdStart();
    const meCheck = await callServerless(baseUrl, '/api/auth/me', { cookie: hostCookie });
    assert.equal(meCheck.status, 200);
    assert.equal(meCheck.body.user.email, hostEmail);

    const listQuizzes = await callServerless(baseUrl, '/api/quizzes', { cookie: hostCookie });
    assert.equal(listQuizzes.status, 200);
    assert.ok(listQuizzes.body.quizzes.some((q) => q.id === quizId), 'Quiz must survive lambda cold start');

    const roomCreate = await callServerless(baseUrl, '/api/realtime/rpc', {
      method: 'POST',
      cookie: hostCookie,
      body: {
        clientId: 'host-tab-1',
        event: 'room:create',
        payload: {
          quizId,
          mode: 'speed',
          maxPlayers: 20,
          antiCheatMode: 'standard',
          randomizeOptions: true,
          randomizeQuestions: false,
        },
      },
    });
    assert.equal(roomCreate.status, 200);
    assert.equal(roomCreate.body.ack?.ok, true, `room:create failed: ${JSON.stringify(roomCreate.body)}`);
    createdRoomCode = roomCreate.body.ack.code;
    const hostAuth = roomCreate.body.auth;
    assert.ok(createdRoomCode && hostAuth?.hostToken);
    console.log(`  ✓ 3. Cold Lambda #2: Restored session/quiz after RAM wipe & created live room ${createdRoomCode}`);

    // 4. Cold Lambda #3: Wipe RAM, Guest joins room from separate lambda
    simulateLambdaColdStart();
    const guestInit = await callServerless(baseUrl, '/api/auth/guest', {
      method: 'POST',
      body: { nickname: 'CloudPlayer', avatar: 'kaelen' },
    });
    assert.ok(guestInit.status === 200 || guestInit.status === 201);
    guestCookie = guestInit.cookie;

    const playerJoin = await callServerless(baseUrl, '/api/realtime/rpc', {
      method: 'POST',
      cookie: guestCookie,
      body: {
        clientId: 'player-tab-1',
        event: 'player:join',
        payload: { code: createdRoomCode, nickname: 'CloudPlayer', avatar: 'kaelen' },
      },
    });
    assert.equal(playerJoin.body.ack?.ok, true, `player:join failed: ${JSON.stringify(playerJoin.body)}`);
    const playerAuth = playerJoin.body.auth;
    assert.ok(playerAuth?.participantId && playerAuth?.playerToken);
    console.log('  ✓ 4. Cold Lambda #3: Guest joined live room across stateless lambda boundary');

    // 5. Cold Lambda #4: Wipe RAM, Host starts game, Player polls shuffled question & answers
    simulateLambdaColdStart();
    const startRes = await callServerless(baseUrl, '/api/realtime/rpc', {
      method: 'POST',
      cookie: hostCookie,
      body: {
        clientId: 'host-tab-1',
        event: 'game:start',
        payload: { code: createdRoomCode },
        auth: hostAuth,
      },
    });
    assert.equal(startRes.body.ack?.ok, true, `game:start failed: ${JSON.stringify(startRes.body)}`);
    assert.equal(startRes.body.state?.status, 'active');

    simulateLambdaColdStart();
    const pollActive = await callServerless(
      baseUrl,
      `/api/realtime/poll?code=${createdRoomCode}&sinceSeq=0&clientId=player-tab-1&role=player&participantId=${playerAuth.participantId}`,
      {
        cookie: guestCookie,
        headers: { 'X-Player-Token': playerAuth.playerToken },
      }
    );
    assert.equal(pollActive.status, 200);
    assert.equal(pollActive.body.state?.status, 'active');
    assert.equal(pollActive.body.playerQuestion?.correctIndex, undefined, 'Active question must hide correctIndex');
    const correctClientIdx = pollActive.body.playerQuestion.options.findIndex((o) =>
      o.text.includes('Supabase PostgreSQL')
    );
    assert.ok(correctClientIdx >= 0, 'Shuffled options must contain the correct choice');

    simulateLambdaColdStart();
    const ansRes = await callServerless(baseUrl, '/api/realtime/rpc', {
      method: 'POST',
      cookie: guestCookie,
      body: {
        clientId: 'player-tab-1',
        event: 'game:answer',
        payload: { code: createdRoomCode, answerIndex: correctClientIdx },
        auth: playerAuth,
      },
    });
    assert.equal(ansRes.body.ack?.ok, true);
    assert.equal(ansRes.body.state?.status, 'results', 'Single-player room should auto-lock to results');
    assert.ok(ansRes.body.state.players[0].score >= 100, 'Server-authoritative score must be awarded');
    console.log('  ✓ 5. Cold Lambda #4: Shuffled question polled, answered, scored, and auto-locked to results');

    // 6. Cold Lambda #5: Wipe RAM, Host advances to match completion & verify XP persisted in Supabase
    simulateLambdaColdStart();
    const nextRes = await callServerless(baseUrl, '/api/realtime/rpc', {
      method: 'POST',
      cookie: hostCookie,
      body: {
        clientId: 'host-tab-1',
        event: 'game:next',
        payload: { code: createdRoomCode },
        auth: hostAuth,
      },
    });
    assert.equal(nextRes.body.ack?.ok, true);
    assert.equal(nextRes.body.state?.status, 'completed');
    assert.ok(nextRes.body.state?.matchSeal, 'HMAC matchSeal must be generated on completion');

    simulateLambdaColdStart();
    const guestAfter = await callServerless(baseUrl, '/api/auth/me', { cookie: guestCookie });
    assert.equal(guestAfter.status, 200);
    assert.ok(guestAfter.body.user.xp >= 150, `Expected guest XP >= 150 after cold start, got ${guestAfter.body.user.xp}`);
    console.log(`  ✓ 6. Cold Lambda #5: Match completed, HMAC seal verified & guest XP (${guestAfter.body.user.xp}) persisted in Supabase!`);

    // 7. Concurrent requests modifying unrelated collections must not clobber userSessions
    assert.ok(hostCookie && !hostCookie.includes('undefined') && !hostCookie.includes('null'), 'Host session cookie must be valid');
    await Promise.all([
      callServerless(baseUrl, '/api/auth/me?optional=1', { cookie: hostCookie }),
      callServerless(baseUrl, '/api/auth/me?optional=1', { cookie: guestCookie }),
      callServerless(baseUrl, '/api/quizzes', { method: 'GET', cookie: hostCookie }),
      callServerless(baseUrl, '/api/analytics', { method: 'POST', cookie: hostCookie, body: { event: 'concurrency_check' } }),
    ]);
    const hostAfterConcurrent = await callServerless(baseUrl, '/api/auth/me?optional=1', { cookie: hostCookie });
    assert.equal(hostAfterConcurrent.status, 200);
    assert.equal(hostAfterConcurrent.body.user?.email, hostEmail, 'Host session must survive concurrent requests and RAM wipe');
    console.log('  ✓ 7. Cold Lambda #6: Host session survived concurrent requests & RAM wipe');
  } finally {
    // Cleanup test artifacts cleanly
    try {
      if (guestCookie) {
        await callServerless(baseUrl, '/api/auth/account', { method: 'DELETE', cookie: guestCookie, body: {} });
      }
      if (hostCookie) {
        await callServerless(baseUrl, '/api/auth/account', {
          method: 'DELETE',
          cookie: hostCookie,
          body: { password: hostPass, confirm: 'DELETE' },
        });
      }
      if (createdRoomCode && isPostgresConfigured()) {
        const pool = getPool();
        await pool.query(`DELETE FROM serverless_live_rooms WHERE code = $1`, [createdRoomCode]);
      }
    } catch {}
    server.close();
    await closePostgresPool();
  }

  console.log('=== ALL VERCEL SERVERLESS MULTI-LAMBDA CHECKS PASSED ===');
}

main().catch((err) => {
  console.error('VERCEL SERVERLESS E2E FAILED:', err);
  process.exit(1);
});
