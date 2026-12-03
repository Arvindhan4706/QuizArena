import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const OUTBOX_FILE = path.resolve(process.cwd(), 'data', 'dev-email-outbox.json');

async function req(route, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, body: data, cookie: nextCookie };
}

function readLatestTokenFromOutbox(email, kind) {
  assert.ok(fs.existsSync(OUTBOX_FILE), 'Expected dev-email-outbox.json to exist');
  const entries = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8'));
  const match = entries.find((e) => e.to?.toLowerCase() === email.toLowerCase() && e.kind === kind);
  assert.ok(match, `No ${kind} email found in outbox for ${email}`);
  const tokenMatch = match.text.match(/token=([A-Za-z0-9%_-]+)/);
  assert.ok(tokenMatch, `Token URL missing in ${kind} email text`);
  return decodeURIComponent(tokenMatch[1]);
}

async function main() {
  console.log('=== Quiz Arena Production Readiness & Security Verification ===');

  const ts = Date.now();
  const aliceEmail = `sec_alice_${ts}@example.com`;
  const bobEmail = `sec_bob_${ts}@example.com`;
  const pass1 = 'SecurePass123!';
  const pass2 = 'RotatedPass456!';

  // 1. Register Alice & Bob
  const regAlice = await req('/api/auth/register', {
    method: 'POST',
    body: { email: aliceEmail, password: pass1, name: 'Alice Security', avatar: 'kaelen' },
  });
  assert.equal(regAlice.status, 200);
  assert.equal(regAlice.body.user.emailVerified, false);
  const aliceCookie = regAlice.cookie;
  assert.ok(aliceCookie, 'Expected session cookie on register');

  const regBob = await req('/api/auth/register', {
    method: 'POST',
    body: { email: bobEmail, password: pass1, name: 'Bob Security', avatar: 'sora' },
  });
  assert.equal(regBob.status, 200);

  // 2. Email verification + cooldown + single-use token invalidation
  const resendEarly = await req('/api/auth/resend-verification', {
    method: 'POST',
    cookie: aliceCookie,
  });
  assert.equal(resendEarly.status, 200);

  const resendCooldown = await req('/api/auth/resend-verification', {
    method: 'POST',
    cookie: aliceCookie,
  });
  assert.equal(resendCooldown.status, 429, 'Resend verification should enforce 60s cooldown');
  assert.ok(resendCooldown.headers.get('retry-after'), '429 response must include Retry-After header');

  const verifyToken = readLatestTokenFromOutbox(aliceEmail, 'email_verification');
  const verifyRes = await req('/api/auth/verify-email', {
    method: 'POST',
    body: { token: verifyToken },
  });
  assert.equal(verifyRes.status, 200);

  const verifyReuse = await req('/api/auth/verify-email', {
    method: 'POST',
    body: { token: verifyToken },
  });
  assert.equal(verifyReuse.status, 400, 'Verification token must be single-use');

  const meAfterVerify = await req('/api/auth/me', { cookie: aliceCookie });
  assert.equal(meAfterVerify.status, 200);
  assert.equal(meAfterVerify.body.user.emailVerified, true);
  console.log('  ✓ Email verification, 60s resend cooldown (429 + Retry-After), and single-use invalidation');

  // 3. Non-enumerating Forgot Password + Reset Password + Session Invalidation
  const forgotReal = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: aliceEmail },
  });
  const forgotMissing = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: `nonexistent_${ts}@example.com` },
  });
  assert.equal(forgotReal.status, 200);
  assert.equal(forgotMissing.status, 200);
  assert.equal(forgotReal.body.message, forgotMissing.body.message, 'Forgot password must not enumerate accounts');

  const resetToken = readLatestTokenFromOutbox(aliceEmail, 'password_reset');
  const resetRes = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { token: resetToken, password: pass2 },
  });
  assert.equal(resetRes.status, 200);

  const resetReuse = await req('/api/auth/reset-password', {
    method: 'POST',
    body: { token: resetToken, password: pass1 },
  });
  assert.equal(resetReuse.status, 400, 'Reset token must be invalidated after use');

  const oldSessionCheck = await req('/api/auth/me', { cookie: aliceCookie });
  assert.equal(oldSessionCheck.status, 401, 'Old session must be invalidated after password reset');

  const loginNew = await req('/api/auth/login', {
    method: 'POST',
    body: { email: aliceEmail, password: pass2 },
  });
  assert.equal(loginNew.status, 200);
  const newAliceCookie = loginNew.cookie;
  console.log('  ✓ Password reset (non-enumerating, single-use token, full session invalidation)');

  // 4. Brute-force login lockout (5 failed attempts -> 429 + Retry-After)
  let lockedRes = null;
  for (let i = 0; i < 6; i += 1) {
    lockedRes = await req('/api/auth/login', {
      method: 'POST',
      body: { email: bobEmail, password: 'WrongPassword999' },
    });
  }
  assert.equal(lockedRes.status, 429, 'Repeated invalid logins must lock account with HTTP 429');
  assert.ok(lockedRes.headers.get('retry-after'), 'Lockout 429 must include Retry-After header');
  console.log('  ✓ Brute-force login lockout verified (429 + Retry-After)');

  // 5. Unauthorized Admin & Error/Analytics access checks
  const unauthBackup = await req('/api/admin/backups');
  assert.equal(unauthBackup.status, 403, 'Non-admin cannot access backups');
  const userBackup = await req('/api/admin/backups', { cookie: newAliceCookie });
  assert.equal(userBackup.status, 403, 'Standard user cannot access admin backups');
  const userDiag = await req('/api/admin/diagnostics', { cookie: newAliceCookie });
  assert.equal(userDiag.status, 403, 'Standard user cannot access admin diagnostics');
  const errorPost = await req('/api/errors', {
    method: 'POST',
    body: { source: 'window_error', message: 'Test sanitized diagnostic', path: '/profile' },
  });
  assert.equal(errorPost.status, 200);
  console.log('  ✓ Admin backup & diagnostic endpoints reject unauthorized users (403)');

  // 6. Account Deletion with confirmation + password verification + isolation
  const badDelete = await req('/api/auth/delete', {
    method: 'POST',
    cookie: newAliceCookie,
    body: { password: 'WrongPassword1', confirmation: 'DELETE' },
  });
  assert.equal(badDelete.status, 401);

  const okDelete = await req('/api/auth/delete', {
    method: 'POST',
    cookie: newAliceCookie,
    body: { password: pass2, confirmation: 'DELETE' },
  });
  assert.equal(okDelete.status, 200);

  const deletedMe = await req('/api/auth/me', { cookie: newAliceCookie });
  assert.equal(deletedMe.status, 401, 'Deleted user session must be invalidated');

  const bobMe = await req('/api/auth/me', { cookie: regBob.cookie });
  assert.equal(bobMe.status, 200, 'Deleting Alice must not delete Bob');
  console.log('  ✓ Account deletion requires password + DELETE confirmation and preserves other users');

  // 7. Database Backup & Restore Integrity Verification
  const backupOut = execFileSync(process.execPath, ['scripts/backup-db.mjs'], { encoding: 'utf8' });
  const nameMatch = backupOut.match(/(quizarena-backup-[A-Za-z0-9._-]+\.json)/);
  assert.ok(nameMatch, `Expected backup filename in CLI output: ${backupOut}`);
  const backupName = nameMatch[1];

  const dataFile = path.resolve(process.cwd(), 'data', 'local-quiz-arena.json');
  const originalSnapshot = fs.readFileSync(dataFile, 'utf8');
  const mutated = JSON.parse(originalSnapshot);
  mutated.users.push({ id: 'corrupt-test-marker', email: 'marker@example.com' });
  fs.writeFileSync(dataFile, JSON.stringify(mutated), 'utf8');

  execFileSync(process.execPath, ['scripts/restore-db.mjs', backupName], { encoding: 'utf8' });
  const restored = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(
    restored.users.some((u) => u.id === 'corrupt-test-marker'),
    false,
    'Restore must overwrite mutated state with verified backup snapshot'
  );
  console.log(`  ✓ Backup & restore integrity verified (${backupName})`);

  // 8. Custom Error Pages & Routes HTTP Check
  for (const route of ['/forgot-password', '/reset-password', '/verify-email', '/forbidden', '/maintenance', '/privacy', '/terms']) {
    const res = await fetch(`${BASE_URL}${route}`);
    assert.equal(res.status, 200, `Expected 200 for ${route}, got ${res.status}`);
  }
  console.log('  ✓ Auth recovery, forbidden, maintenance, and legal routes return HTTP 200');
  console.log('=== ALL PRODUCTION READINESS CHECKS PASSED ===');
}

main().catch((err) => {
  console.error('PRODUCTION READINESS TEST FAILED:', err);
  process.exit(1);
});
