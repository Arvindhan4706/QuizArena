import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const stitchCss = read('frontend/css/stitch.css');
const appJs = read('frontend/js/app.js');
const authJs = read('frontend/js/auth.js');
const roomJs = read('frontend/js/room.js');
const pagesJs = read('frontend/js/pages.js');
const createHtml = read('frontend/create.html');
const joinHtml = read('frontend/join.html');
const registerHtml = read('frontend/register.html');

const checks = [
  [stitchCss.includes('prefers-reduced-motion:reduce') || stitchCss.includes('prefers-reduced-motion: reduce'), 'Reduced-motion media query is present in compiled Stitch CSS.'],
  [stitchCss.includes('.room-workspace .question-answer-grid'), 'Gameplay answer controls collapse to a single mobile column cleanly.'],
  [roomJs.includes('role="timer"'), 'Gameplay timer has a semantic timer role.'],
  [roomJs.includes("socket.on('connect', connectToRoom)"), 'Room joins are retried automatically after Socket.IO reconnect.'],
  [roomJs.includes('selectedAnswerIdx === null'), 'Rapid duplicate answer submissions are locked once answered.'],
  [appJs.includes('Skip to main content'), 'Global skip-to-content link is injected on every page.'],
  [appJs.includes('aria-label="Mobile quick navigation"'), 'Mobile navigation bar has an accessible landmark label.'],
  [createHtml.includes('role="status"'), 'Quiz builder feedback uses a live status announcement.'],
  [joinHtml.includes('for="join-code"') && joinHtml.includes('for="join-nick"'), 'PIN and player nickname inputs have associated labels.'],
  [authJs.includes("nextUrl.startsWith('/')") && authJs.includes("!nextUrl.startsWith('//')"), 'Post-login redirects reject protocol-relative external destinations.'],
  [registerHtml.includes('autocomplete="new-password"'), 'Registration form provides explicit browser autocomplete hints.'],
  [pagesJs.includes('ensureGuestSession') && pagesJs.includes('/api/classrooms'), 'Guest-first entry and classrooms integration are wired gracefully.'],
  [['speed', 'mystery', 'survival', 'team'].every((mode) => pagesJs.includes(`${mode}:`) || appJs.includes(`${mode}:`)), 'All four competitive mode definitions are connected across the frontend.'],
];

const failures = checks.filter(([ok]) => !ok).map(([, message]) => message);
if (failures.length) {
  console.error('Static accessibility regressions failed:');
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log(`Static accessibility regressions passed: ${checks.length} checks.`);
