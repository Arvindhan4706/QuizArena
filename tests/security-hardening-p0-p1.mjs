import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getClientIp, isTrustedProxy } from '../server/auth.mjs';
import { validateEnvironment } from '../server/env.mjs';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

// 1. Trusted-proxy IP handling
const prevProxies = process.env.TRUSTED_PROXIES;
delete process.env.TRUSTED_PROXIES;
assert.equal(isTrustedProxy('127.0.0.1'), false);
assert.equal(
  getClientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '198.51.100.10' } }),
  '198.51.100.10',
  'Must ignore X-Forwarded-For when TRUSTED_PROXIES is unset'
);

process.env.TRUSTED_PROXIES = 'loopback,10.0.0.5';
assert.equal(isTrustedProxy('127.0.0.1'), true);
assert.equal(isTrustedProxy('198.51.100.10'), false);
assert.equal(
  getClientIp({ headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.5' }, socket: { remoteAddress: '10.0.0.5' } }),
  '203.0.113.9',
  'Must trust X-Forwarded-For from configured trusted proxy'
);
assert.equal(
  getClientIp({ headers: { 'x-forwarded-for': '203.0.113.9' }, socket: { remoteAddress: '198.51.100.10' } }),
  '198.51.100.10',
  'Must ignore X-Forwarded-For from untrusted peer'
);
if (prevProxies === undefined) delete process.env.TRUSTED_PROXIES;
else process.env.TRUSTED_PROXIES = prevProxies;

// 2. Production email delivery guard
const prevEnv = process.env.NODE_ENV;
const prevResend = process.env.RESEND_API_KEY;
const prevAllow = process.env.ALLOW_DEV_OUTBOX;
process.env.NODE_ENV = 'production';
delete process.env.RESEND_API_KEY;
delete process.env.ALLOW_DEV_OUTBOX;
const prodNoEmail = validateEnvironment();
assert.equal(prodNoEmail.valid, false, 'Production without email provider must fail validation');
assert.ok(prodNoEmail.errors.some((e) => e.includes('SMTP_* or RESEND_API_KEY')));

process.env.ALLOW_DEV_OUTBOX = 'true';
const prodExplicitDisable = validateEnvironment();
assert.equal(prodExplicitDisable.valid, true, 'Production with explicit ALLOW_DEV_OUTBOX=true must pass with warning');
if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
if (prevResend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = prevResend;
if (prevAllow === undefined) delete process.env.ALLOW_DEV_OUTBOX; else process.env.ALLOW_DEV_OUTBOX = prevAllow;

// 3. CSPRNG invite code check in server/db.mjs
const dbSrc = fs.readFileSync('server/db.mjs', 'utf8');
assert.ok(dbSrc.includes('randomInt'), 'server/db.mjs must use crypto.randomInt');
assert.equal(dbSrc.includes('Math.random()'), false, 'server/db.mjs must not use Math.random()');

// 4. Content-Security-Policy header + admin bootstrap route check
const res = await fetch(`${BASE}/`);
const csp = res.headers.get('content-security-policy') || '';
assert.ok(csp.includes("default-src 'self'"), 'CSP header must be present');
assert.ok(csp.includes('ws: wss:'), 'CSP must allow Socket.IO WebSockets');
assert.ok(csp.includes('fonts.googleapis.com') && csp.includes('fonts.gstatic.com'), 'CSP must allow Google Fonts');

const bootRes = await fetch(`${BASE}/api/admin/bootstrap`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ secret: 'invalid' }),
});
assert.ok([401, 403, 409, 503].includes(bootRes.status), `Expected protected bootstrap status, got ${bootRes.status}`);

console.log('✓ security-hardening-p0-p1.mjs passed (trusted-proxy IP, prod email guard, CSPRNG invite codes, CSP, admin bootstrap)');
