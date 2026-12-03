import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { io } from 'socket.io-client';
import { applyMigrations, closePostgresPool, getPool, isPostgresConfigured } from '../server/postgres.mjs';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

function rawHttpPostWithOrigin(route, origin, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(BASE_URL + route);
    const data = JSON.stringify(body);
    const r = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        Origin: origin,
      },
    }, (res) => {
      res.resume();
      resolve({ status: res.statusCode });
    });
    r.on('error', reject);
    r.write(data);
    r.end();
  });
}

async function req(route, { method = 'GET', body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = cookie;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, body: json, text, cookie: nextCookie };
}

function emitAck(sock, ev, payload) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout on ${ev}`)), 6000);
    sock.emit(ev, payload, (res) => { clearTimeout(t); resolve(res); });
  });
}

async function main() {
  console.log('=== Quiz Arena Phase 1-8 Security, RLS, Migration & Rematch Tests ===');

  // 1. SQL Migration & RLS Static Integrity
  const s1 = fs.readFileSync(path.resolve('supabase/migrations/001_initial_schema.sql'), 'utf8');
  const s2 = fs.readFileSync(path.resolve('supabase/migrations/002_rls_policies.sql'), 'utf8');
  const expectedTables = [
    'profiles', 'user_settings', 'user_preferences', 'user_sessions', 'auth_tokens',
    'user_xp', 'user_streaks', 'achievements', 'user_achievements',
  ];
  for (const tbl of expectedTables) {
    assert.ok(s1.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing SQL table: ${tbl}`);
    assert.ok(s2.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS enablement: ${tbl}`);
  }
  assert.ok(!s1.includes('CREATE TABLE IF NOT EXISTS quizzes'), 'Quizzes table must not be persisted to SQL storage');
  assert.ok(!s1.includes('CREATE TABLE IF NOT EXISTS game_sessions'), 'Game sessions must not be persisted to SQL storage');
  console.log(`  ✓ Verified ${expectedTables.length} minimal persisted SQL tables (login + profile/XP/level/achievements only) & RLS`);

  // 2. Origin CSRF enforcement + Password Change & Session Rotation
  const ts = Date.now();
  const aliceEmail = `rls_alice_${ts}@example.com`;
  const bobEmail = `rls_bob_${ts}@example.com`;
  const pass1 = 'SecurePass123!';
  const pass2 = 'RotatedPass456!';

  const csrfRejected = await rawHttpPostWithOrigin('/api/auth/register', 'https://evil-attacker.example', {
    email: aliceEmail, password: pass1, name: 'Alice',
  });
  assert.equal(csrfRejected.status, 403, 'Cross-origin POST with mismatched Origin must be rejected');

  const regA = await req('/api/auth/register', { method: 'POST', body: { email: aliceEmail, password: pass1, name: 'Alice Owner' } });
  const regB = await req('/api/auth/register', { method: 'POST', body: { email: bobEmail, password: pass1, name: 'Bob Outsider' } });
  assert.equal(regA.status, 200);
  assert.equal(regB.status, 200);

  const chPw = await req('/api/auth/change-password', {
    method: 'POST',
    cookie: regA.cookie,
    body: { currentPassword: pass1, newPassword: pass2 },
  });
  assert.equal(chPw.status, 200);
  const rotatedCookie = chPw.cookie;
  assert.ok(rotatedCookie && rotatedCookie !== regA.cookie, 'Password change must issue rotated session cookie');
  const staleCheck = await req('/api/auth/me', { cookie: regA.cookie });
  assert.equal(staleCheck.status, 401, 'Old session must be invalidated on password change');
  console.log('  ✓ Origin CSRF check + Change Password with session rotation verified');

  // 3. Quiz CSV Export, Classroom Authorization & Server-Graded Practice Attempt
  const qRes = await req('/api/quizzes', {
    method: 'POST',
    cookie: rotatedCookie,
    body: {
      title: 'Supabase Migration Security Quiz',
      subject: 'Science',
      difficulty: 'Medium',
      questions: [{ prompt: '=SUM(1+1) formula test', options: ['Safe A', 'Safe B'], correctIndex: 0, timeLimit: 15 }],
    },
  });
  assert.equal(qRes.status, 200);
  const qid = qRes.body.quiz.id;

  const bobQuizRead = await req(`/api/quizzes/${qid}`, { cookie: regB.cookie });
  assert.equal(bobQuizRead.status, 403, 'Outsider cannot read creator quiz');
  const csvExp = await req(`/api/quizzes/${qid}/export`, { cookie: rotatedCookie });
  assert.equal(csvExp.status, 200);
  assert.ok(csvExp.text.includes("'=SUM(1+1)"), 'CSV export must neutralize formula injection');

  const clsRes = await req('/api/classrooms', { method: 'POST', cookie: rotatedCookie, body: { name: 'Security Class', subject: 'Science' } });
  assert.equal(clsRes.status, 201);
  const cid = clsRes.body.classroom.id;
  const assignRes = await req(`/api/classrooms/${cid}/assignments`, { method: 'POST', cookie: rotatedCookie, body: { quizId: qid } });
  assert.equal(assignRes.status, 201);
  const aid = assignRes.body.assignment.id;

  // Bob is NOT a member yet -> rejected
  const unauthAssign = await req(`/api/classrooms/${cid}/assignments`, { cookie: regB.cookie });
  assert.equal(unauthAssign.status, 403);
  const unauthAttempt = await req(`/api/classrooms/${cid}/assignments/${aid}/attempt`, { method: 'POST', cookie: regB.cookie, body: { answers: [0] } });
  assert.equal(unauthAttempt.status, 403);

  // Bob joins classroom -> correct answer key hidden + attempt graded server-side
  await req('/api/classrooms/join', { method: 'POST', cookie: regB.cookie, body: { code: clsRes.body.classroom.code } });
  const stuAssign = await req(`/api/classrooms/${cid}/assignments`, { cookie: regB.cookie });
  assert.equal(stuAssign.status, 200);
  assert.equal(stuAssign.body.assignments[0].quiz.questions[0].correctIndex, undefined, 'Student assignment view must hide correctIndex');
  const okAttempt = await req(`/api/classrooms/${cid}/assignments/${aid}/attempt`, { method: 'POST', cookie: regB.cookie, body: { answers: [0] } });
  assert.equal(okAttempt.status, 200);
  assert.equal(okAttempt.body.result.score, 100);
  console.log('  ✓ Quiz CSV export (anti-formula injection), cross-user isolation & classroom grading verified');

  // 4. Rematch second-match persistence verification
  const hostSock = io(BASE_URL, { transports: ['websocket'], extraHeaders: { Cookie: rotatedCookie } });
  const bobSock = io(BASE_URL, { transports: ['websocket'], extraHeaders: { Cookie: regB.cookie } });
  try {
    await Promise.all([new Promise((r) => hostSock.on('connect', r)), new Promise((r) => bobSock.on('connect', r))]);
    const created = await emitAck(hostSock, 'room:create', { quizId: qid, mode: 'speed', maxPlayers: 5 });
    assert.equal(created.ok, true);
    const code = created.code;
    await emitAck(bobSock, 'player:join', { code, nickname: 'BobR', avatar: 'sora' });

    // Match 1
    await emitAck(hostSock, 'game:start', { code });
    await emitAck(bobSock, 'game:answer', { code, answerIndex: 0 });
    await new Promise((r) => setTimeout(r, 200));
    await emitAck(hostSock, 'game:next', { code });
    await new Promise((r) => setTimeout(r, 250));
    const hist1 = await req('/api/history?limit=10', { cookie: rotatedCookie });
    const count1 = hist1.body.games.filter((g) => g.roomCode === code).length;
    assert.equal(count1, 1);

    // Rematch -> Match 2 must ALSO persist!
    const rem = await emitAck(hostSock, 'game:rematch', { code });
    assert.equal(rem.ok, true);
    await emitAck(hostSock, 'game:start', { code });
    await emitAck(bobSock, 'game:answer', { code, answerIndex: 0 });
    await new Promise((r) => setTimeout(r, 200));
    await emitAck(hostSock, 'game:next', { code });
    await new Promise((r) => setTimeout(r, 250));
    const hist2 = await req('/api/history?limit=10', { cookie: rotatedCookie });
    const count2 = hist2.body.games.filter((g) => g.roomCode === code).length;
    assert.equal(count2, 2, 'Rematch completion must persist as a second match history record');
    console.log('  ✓ Rematch second-game history & reward persistence verified');
  } finally {
    hostSock.disconnect();
    bobSock.disconnect();
  }

  // 5. Verify disk file ONLY saves login details & profile/points/level/achievements
  const diskFile = path.resolve('data', 'local-quiz-arena.json');
  assert.ok(fs.existsSync(diskFile), 'Expected persisted local store file to exist');
  const savedOnDisk = JSON.parse(fs.readFileSync(diskFile, 'utf8'));
  const allowedDiskKeys = ['users', 'userSessions', 'authTokens', 'userProfiles', 'achievements', 'userAchievements'];
  assert.deepEqual(Object.keys(savedOnDisk).sort(), [...allowedDiskKeys].sort(), 'Disk file must ONLY contain login & profile/XP/level/achievement collections');
  const bobProfileOnDisk = savedOnDisk.userProfiles.find((p) => p.userId === regB.body.user.id);
  assert.ok(bobProfileOnDisk && bobProfileOnDisk.xp > 0 && bobProfileOnDisk.level >= 1, 'Player points/XP & level must be persisted to disk');
  assert.ok(savedOnDisk.userAchievements.some((a) => a.userId === regB.body.user.id), 'Unlocked achievements must be persisted to disk');
  assert.equal(savedOnDisk.quizzes, undefined, 'Quizzes must not be persisted to disk');
  assert.equal(savedOnDisk.gameSessions, undefined, 'Match sessions must not be persisted to disk');
  assert.equal(savedOnDisk.classrooms, undefined, 'Classrooms must not be persisted to disk');
  console.log('  ✓ Verified disk file saves ONLY login credentials, profiles, XP points, level, and achievements');

  // 6. Optional Live PostgreSQL / Supabase Migration & RLS Isolation Test (only if DATABASE_URL set)
  if (isPostgresConfigured()) {
    await applyMigrations();
    const pool = getPool();
    const aId = regA.body.user.id;
    const bId = regB.body.user.id;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO profiles (id, email, name, role) VALUES ($1, $2, 'RLSA', 'user') ON CONFLICT (id) DO NOTHING`, [aId, aliceEmail]);
      await client.query(`INSERT INTO profiles (id, email, name, role) VALUES ($1, $2, 'RLSB', 'user') ON CONFLICT (id) DO NOTHING`, [bId, bobEmail]);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [bId]);
      const leakedProfile = await client.query(`SELECT id FROM profiles WHERE id = $1`, [aId]);
      assert.equal(leakedProfile.rowCount, 0, 'RLS must prevent Bob from reading Alice private login profile');
      await client.query('ROLLBACK');
      console.log('  ✓ Live PostgreSQL / Supabase RLS isolation verified');
    } finally {
      client.release();
      await closePostgresPool();
    }
  } else {
    console.log('  • Skipped live PostgreSQL RLS query check (DATABASE_URL not configured in environment)');
  }

  console.log('=== ALL SECURITY, RLS & REMATCH CHECKS PASSED ===');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
