import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const BASE = process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://127.0.0.1:3000';
const ROOT = process.cwd();

async function checkPage(route, expectedMarkers) {
  const res = await fetch(`${BASE}${route}`);
  assert.equal(res.status, 200, `${route} must return HTTP 200`);
  const html = await res.text();
  for (const marker of expectedMarkers) {
    assert.ok(html.includes(marker), `${route} missing expected marker: ${marker}`);
  }
}

function testThemeAndSoundManager() {
  const appCode = fs.readFileSync(path.join(ROOT, 'frontend/js/app.js'), 'utf8');
  const storage = new Map();
  const attrs = new Map();
  const listeners = new Map();
  const docEl = {
    setAttribute(k, v) { attrs.set(k, String(v)); },
    removeAttribute(k) { attrs.delete(k); },
    getAttribute(k) { return attrs.get(k) || null; },
  };
  const win = {
    location: { pathname: '/', search: '', origin: BASE, href: `${BASE}/` },
    localStorage: {
      getItem(k) { return storage.has(k) ? storage.get(k) : null; },
      setItem(k, v) { storage.set(k, String(v)); },
      removeItem(k) { storage.delete(k); },
    },
    matchMedia() { return { matches: false, addEventListener() {} }; },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener() {},
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    scrollY: 0,
  };
  const doc = {
    documentElement: docEl,
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
    hidden: false,
    readyState: 'loading',
    addEventListener() {},
    removeEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, remove() {} }; },
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    localStorage: win.localStorage,
    navigator: { userAgent: 'node-test' },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Promise,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, user: null }) }),
  });
  win.window = win;
  win.document = doc;

  vm.runInContext(appCode, ctx);
  assert.ok(win.QA, 'window.QA must initialize');
  assert.ok(win.QA.theme, 'QA.theme must exist');
  assert.ok(win.QA.sound, 'QA.sound must exist');

  // Color palettes (including Cyber Cyan + new Crimson/Amber/Arctic/Magenta)
  assert.equal(win.QA.theme.THEMES.length, 10);
  win.QA.theme.setTheme('crimson');
  assert.equal(win.QA.theme.getTheme().id, 'crimson');
  assert.equal(attrs.get('data-theme'), 'crimson');

  win.QA.theme.setTheme('arctic');
  assert.equal(win.QA.theme.getTheme().id, 'arctic');
  assert.equal(attrs.get('data-theme'), 'arctic');

  // Reduced motion preference
  win.QA.theme.setReducedMotion(true);
  assert.equal(win.QA.theme.getReducedMotion(), true);
  assert.equal(attrs.get('data-reduced-motion'), 'true');
  win.QA.theme.setReducedMotion(false);
  assert.equal(win.QA.theme.getReducedMotion(), false);
  assert.equal(attrs.get('data-reduced-motion'), 'false');

  // Background music controls
  win.QA.sound.setMusicVolume(0.42);
  assert.equal(win.QA.sound.getMusicVolume(), 0.42);
  win.QA.sound.setMusicEnabled(true);
  assert.equal(win.QA.sound.isMusicEnabled(), true);
  win.QA.sound.setMusicEnabled(false);
  assert.equal(win.QA.sound.isMusicEnabled(), false);
}

function testStaticArenaAndCreatorUpgrades() {
  const roomJs = fs.readFileSync(path.join(ROOT, 'frontend/js/room.js'), 'utf8');
  assert.ok(roomJs.includes('qa-opt-tile'), 'room.js must apply gaming answer tile styling');
  assert.ok(roomJs.includes('qa-opt-badge-'), 'room.js must apply colored A/B/C/D answer badges');
  assert.ok(roomJs.includes('copy-code-btn'), 'room.js must include direct Copy PIN button');
  assert.ok(roomJs.includes('qa-fullscreen-btn'), 'room.js must include Fullscreen toggle');
  assert.ok(roomJs.includes('qa-bgm-toggle-btn'), 'room.js must include BGM toggle');

  const createJs = fs.readFileSync(path.join(ROOT, 'frontend/js/create.js'), 'utf8');
  assert.ok(createJs.includes('beforeunload'), 'create.js must include unsaved changes guard');
}

async function run() {
  await checkPage('/', ['pin-form', 'game-pin', '/css/stitch-tailwind.css', '/js/stitch-wire.js']);
  await checkPage('/discover', ['quiz-search', 'category-filters', 'quizzes-grid', '/js/stitch-wire.js']);
  await checkPage('/practice', ['category-grid', 'difficulty-toggle', 'start-drill-btn', '/js/stitch-wire.js']);
  await checkPage('/collection', ['cosmetics-heading', 'history-heading', '/js/stitch-wire.js']);
  await checkPage('/settings', ['theme-swatches', 'sfx-slider', 'save-btn', '/js/stitch-wire.js']);
  await checkPage('/modes', ['quizzes-grid', 'quiz-search', '/js/stitch-wire.js']);
  await checkPage('/profile', ['cosmetics-heading', 'history-heading', '/js/stitch-wire.js']);
  await checkPage('/friends', ['friends-root']);
  await checkPage('/tournaments', ['tournaments-root']);
  await checkPage('/classrooms', ['classrooms-root']);
  await checkPage('/library', ['quiz-search', 'quiz-grid', '/js/stitch-wire.js']);
  await checkPage('/create', ['question-list', 'question-prompt', 'add-question-btn', '/js/stitch-wire.js']);
  await checkPage('/join', ['join-form', 'join-code', 'join-nick', '/js/stitch-wire.js']);
  await checkPage('/host', ['quiz-search', 'quiz-list', 'mode-grid', '/js/stitch-wire.js']);

  testThemeAndSoundManager();
  testStaticArenaAndCreatorUpgrades();

  console.log('✓ frontend-gaming-pages.mjs passed (14 routes + Stitch markers + theme/appearance/reduced-motion/BGM + arena/creator checks)');
}

run().catch((err) => {
  console.error('✗ frontend-gaming-pages.mjs failed:', err);
  process.exit(1);
});
