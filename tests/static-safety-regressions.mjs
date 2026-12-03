import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

const api = read('server/api.mjs');
const db = read('server/db.mjs');
const rooms = read('server/rooms.mjs');
const engine = read('server/engine.mjs');
const serverEntry = read('server.mjs');

// Open-source purity: zero commercial billing, institutional entitlements, or stock quizzes
assert(!fs.existsSync(path.join(root, 'frontend/pricing.html')), 'Commercial pricing page must remain removed.');
assert(!fs.existsSync(path.join(root, 'frontend/organizations.html')), 'Institutional organizations page must remain removed.');
assert(!api.includes('/api/payments'), 'Commercial payment endpoints must not exist.');
assert(!api.includes('/api/organizations'), 'Institutional organization endpoints must not exist.');

// Security & Integrity Invariants
assert(!api.includes("role: z.enum(['user', 'creator', 'educator'])"), 'Registration must not accept client-controlled elevated roles.');
assert(!db.includes('writeFileSync'), 'Local persistence must use non-blocking atomic writes.');
assert(!rooms.includes('u.name.toLowerCase() === p.nickname.toLowerCase()'), 'XP attribution must not match accounts by nickname.');
assert(rooms.includes('rewardLedger'), 'Completed-game rewards must have a durable idempotency ledger.');
assert(api.includes("pathname === '/api/quizzes/import'") && api.includes('correctIndex'), 'CSV import must validate answer indexes.');
assert(api.includes("pathname === '/api/history'") && api.includes('getSessionContext') && api.includes('getGamesForUser'), 'History listing must require authentication and verified user ownership.');
assert(api.includes('405') && api.includes('authoritative game server'), 'Client-submitted game history must be rejected.');
assert(api.includes('getGamesForUser(ctx.user.id, limit)'), 'History endpoint must honor bounded limit.');
assert(api.includes("pathname === '/api/ai/generate'") && api.includes('Authentication required'), 'AI draft generation must require authenticated user.');
assert(api.includes("pathname === '/api/reports'") && api.includes('checkRateLimit'), 'Report submission must be rate limited.');
assert(api.includes('const safeUser = {') && api.includes('user: safeUser'), 'Admin user mutations must whitelist safe fields rather than return credential-bearing records.');
assert(api.includes('Unable to process the request'), 'Unexpected API failures must use a generic public response.');
assert(engine.includes('resolveSessionUser') && engine.includes('verifyHostQuizOwnership'), 'Room creation must bind quiz ownership cleanly.');
assert(serverEntry.includes('X-Content-Type-Options') && serverEntry.includes('X-Frame-Options'), 'HTTP server must set security headers.');

if (failures.length) {
  console.error('Static safety regressions failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else {
  console.log('Static safety regressions passed.');
}
