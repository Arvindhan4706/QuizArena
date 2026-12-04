/**
 * Andzee — Centralized Sound Effects & Real-Time Room Participant Roster Test Suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { io as ioClient } from 'socket.io-client';

const ORIGIN = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function api(urlPath, { method = 'GET', body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: ORIGIN };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${ORIGIN}${urlPath}`, {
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

function connectSocket(cookie) {
  return new Promise((resolve, reject) => {
    const s = ioClient(ORIGIN, {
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

function loadFrontendSoundHarness({ storageSeed = {}, audioSupported = true, startSuspended = true, fetchReject = true } = {}) {
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'frontend', 'js', 'app.js'), 'utf8');
  const store = new Map(Object.entries(storageSeed));
  let ctxCount = 0;
  let resumeCalls = 0;
  let stopCount = 0;
  const scheduledVoices = [];

  class FakeAudioContext {
    constructor() {
      ctxCount += 1;
      this.state = startSuspended ? 'suspended' : 'running';
      this.currentTime = 1.0;
      this.destination = {};
    }
    resume() {
      resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    createOscillator() {
      const voice = {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() { scheduledVoices.push(voice); },
        stop() { stopCount += 1; if (typeof voice.onended === 'function') voice.onended(); },
        onended: null,
      };
      return voice;
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
      };
    }
    decodeAudioData() {
      return Promise.reject(new Error('decode_error'));
    }
  }

  const docListeners = {};
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Map,
    Set,
    JSON,
    Promise,
    URL,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    location: { pathname: '/', search: '', origin: ORIGIN },
    matchMedia: () => ({ matches: false }),
    fetch: fetchReject
      ? () => Promise.resolve({ ok: false, status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) })
      : () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    document: {
      hidden: false,
      addEventListener: (ev, fn) => {
        if (!docListeners[ev]) docListeners[ev] = [];
        docListeners[ev].push(fn);
      },
      removeEventListener() {},
      getElementById: () => null,
      createElement: () => ({ style: {}, className: '', querySelector: () => ({}), prepend() {}, appendChild() {}, remove() {} }),
      body: { prepend() {}, appendChild() {} },
    },
  };
  sandbox.window = sandbox;
  if (audioSupported) {
    sandbox.AudioContext = FakeAudioContext;
  }

  vm.runInNewContext(appSource, sandbox, { filename: 'frontend/js/app.js' });
  return {
    QA: sandbox.window.QA,
    store,
    docListeners,
    sandbox,
    metrics: () => ({ ctxCount, resumeCalls, stopCount, scheduledCount: scheduledVoices.length }),
  };
}

async function testSoundSystem() {
  // 1. Lazy init / autoplay / unlock
  const h1 = loadFrontendSoundHarness({ startSuspended: true });
  assert.equal(h1.metrics().ctxCount, 0, 'AudioContext must not initialize eagerly before user interaction');
  h1.QA.sound.unlock();
  assert.equal(h1.metrics().ctxCount, 1, 'AudioContext should initialize on unlock');
  assert.equal(h1.metrics().resumeCalls, 1, 'Suspended AudioContext should attempt resume on interaction');

  // 2. Sound enabled plays core gameplay events cleanly & deduplicates repeated events
  h1.QA.sound.setActiveRoom('ABC234');
  assert.equal(h1.QA.sound.play('player_join', { dedupeKey: 'e1', cooldownMs: 5000 }), true);
  assert.equal(h1.QA.sound.play('player_join', { dedupeKey: 'e1', cooldownMs: 5000 }), false, 'Duplicate eventId/dedupeKey must be suppressed');
  assert.equal(h1.QA.sound.play('game_start', { dedupeKey: 's1' }), true);
  assert.equal(h1.QA.sound.play('tick', { dedupeKey: 't5' }), true);
  assert.equal(h1.QA.sound.play('final_tick', { dedupeKey: 't3' }), true);
  const stopsBeforeAnswer = h1.metrics().stopCount;
  assert.equal(h1.QA.sound.play('correct', { dedupeKey: 'c1' }), true);
  assert.ok(h1.metrics().stopCount > stopsBeforeAnswer, 'Playing answer sound must stop active countdown ticks to avoid overlap');
  assert.equal(h1.QA.sound.play('wrong', { dedupeKey: 'w1' }), true);
  assert.equal(h1.QA.sound.play('timer_end', { dedupeKey: 'te1' }), true);
  assert.equal(h1.QA.sound.play('eliminated', { dedupeKey: 'el1' }), true);
  assert.equal(h1.QA.sound.play('winner', { dedupeKey: 'win1' }), true);
  assert.equal(h1.QA.sound.play('podium', { dedupeKey: 'pod1' }), true);
  assert.equal(h1.QA.sound.play('host_action', { dedupeKey: 'ha1' }), true);

  // 3. Room close audio cleanup stops voices and blocks post-close room cues
  h1.QA.sound.play('room_closed', { dedupeKey: 'closed1' });
  h1.QA.sound.cleanupRoomAudio('ABC234');
  assert.equal(h1.QA.sound.play('tick', { dedupeKey: 'after_close' }), false, 'Sounds must not play after room closes');

  // 4. Sound disabled & volume persistence
  h1.QA.sound.setActiveRoom('XYZ789');
  h1.QA.sound.setEnabled(false);
  assert.equal(h1.QA.sound.play('game_start', { dedupeKey: 'disabled_check' }), false, 'Muted user must not hear forced sounds');
  h1.QA.sound.setVolume(0.42);
  assert.equal(h1.store.get('qa_sound_enabled'), 'false');
  assert.equal(h1.store.get('qa_sound_volume'), '0.42');

  // Reload harness from persisted localStorage
  const h2 = loadFrontendSoundHarness({
    storageSeed: { qa_sound_enabled: 'false', qa_sound_volume: '0.42' },
    startSuspended: false,
  });
  assert.equal(h2.QA.sound.getSettings().enabled, false);
  assert.equal(h2.QA.sound.getSettings().volume, 0.42);
  h2.QA.sound.setEnabled(true);
  assert.equal(h2.QA.sound.getSettings().muted, false);

  // 5. Missing audio asset graceful fallback + unsupported AudioContext non-blocking
  const hAsset = loadFrontendSoundHarness({ startSuspended: false, fetchReject: true });
  assert.equal(hAsset.QA.sound.play('player_join', { assetUrl: '/missing-sound.wav', dedupeKey: 'missing1' }), true);
  await new Promise((r) => setTimeout(r, 30));

  const hNoAudio = loadFrontendSoundHarness({ audioSupported: false });
  assert.equal(hNoAudio.QA.sound.unlock(), false);
  assert.equal(hNoAudio.QA.sound.play('correct'), false, 'Unsupported AudioContext must fail silently without throwing');

  console.log('✓ Sound system unit checks (lazy unlock, autoplay, events, dedupe, non-overlap, room cleanup, persistence, missing asset & fallback) passed');
}

async function testParticipantRosterSync() {
  const suffix = Date.now().toString(36).slice(-4);
  const hostRes = await api('/api/auth/guest', { method: 'POST', body: { nickname: `RosHost_${suffix}` } });
  const qRes = await api('/api/quizzes', {
    method: 'POST',
    cookie: hostRes.cookie,
    body: {
      title: `Roster Sync Quiz ${suffix}`,
      subject: 'General',
      difficulty: 'Easy',
      questions: [{ prompt: 'Roster Sync Q1?', options: ['Alpha', 'Beta'], correctIndex: 0, timeLimit: 20 }],
    },
  });
  const quizId = qRes.data.quiz.id;
  const hostToken = hostRes.cookie.match(/quizarena_session=([^;]+)/)?.[1];

  const sHost = await connectSocket(hostRes.cookie);
  const sP1 = await connectSocket();
  const sP2 = await connectSocket();
  const sSpec = await connectSocket();
  const sOutsider = await connectSocket();

  try {
    const roomRes = await emitAck(sHost, 'room:create', {
      quizId,
      sessionToken: hostToken,
      mode: 'speed',
      maxPlayers: 20,
      hostName: `Host_${suffix}`,
      randomizeOptions: false,
    });
    assert.equal(roomRes.ok, true);
    const code = roomRes.code;

    const hostEvents = [];
    const p1Events = [];
    sHost.on('room:roster_event', (e) => hostEvents.push(e));
    sP1.on('room:roster_event', (e) => p1Events.push(e));

    // P1 joins
    const j1 = await emitAck(sP1, 'player:join', { code, nickname: 'NovaOne', avatar: 'kaelen' });
    assert.equal(j1.ok, true);
    assert.equal(j1.state.participantCount, 2);
    assert.equal(j1.state.playerCount, 1);
    assert.equal(j1.state.host.role, 'host');
    assert.equal(j1.state.host.isHost, true);
    assert.ok(j1.state.participants.some((p) => p.id === 'host' && p.isHost === true));
    assert.ok(j1.state.participants.some((p) => p.id === j1.participantId && p.nickname === 'NovaOne'));
    // Secrets never exposed in roster snapshot
    for (const p of j1.state.participants) {
      assert.equal(p.token, undefined);
      assert.equal(p.userId, undefined);
      assert.equal(p.socketId, undefined);
    }

    // Wait briefly for roster events to deliver
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(hostEvents.some((e) => e.type === 'joined' && e.participantId === j1.participantId));
    assert.ok(!p1Events.some((e) => e.type === 'joined' && e.participantId === j1.participantId), 'Joiner must not receive own join event');

    // P2 joins + Spectator joins
    const j2 = await emitAck(sP2, 'player:join', { code, nickname: 'NovaTwo', avatar: 'sora' });
    assert.equal(j2.ok, true);
    const specAck = await emitAck(sSpec, 'room:spectate', { code });
    assert.equal(specAck.ok, true);
    assert.equal(specAck.state.spectatorCount, 1);
    assert.equal(specAck.state.playerCount, 2);
    assert.equal(specAck.state.participantCount, 3);
    assert.ok(p1Events.some((e) => e.type === 'joined' && e.participantId === j2.participantId));

    // Display-name update propagates and rejects collisions/spectator/outsider/cross-room
    const badSpecRename = await emitAck(sSpec, 'player:rename', { code, nickname: 'BadSpec' });
    assert.equal(badSpecRename.ok, false);
    const badOutRename = await emitAck(sOutsider, 'player:rename', { code, nickname: 'Intruder' });
    assert.equal(badOutRename.ok, false);
    const dupRename = await emitAck(sP1, 'player:rename', { code, nickname: 'NovaTwo' });
    assert.equal(dupRename.ok, false, 'Collision with existing player name must be rejected');

    const okRename = await emitAck(sP1, 'player:rename', { code, nickname: 'NovaPrime' });
    assert.equal(okRename.ok, true);
    assert.equal(okRename.nickname, 'NovaPrime');
    const hostStateAfterRename = await emitAck(sHost, 'room:request_state', { code });
    assert.ok(hostStateAfterRename.state.participants.some((p) => p.id === j1.participantId && p.nickname === 'NovaPrime'));

    // Cross-room request rejected
    const crossLeak = await emitAck(sOutsider, 'room:request_state', { code });
    assert.equal(crossLeak.ok, false);

    // P2 disconnect -> reconnecting state, then reconnect -> no duplicate & emits reconnected (not joined)
    const joinCountBeforeReconn = hostEvents.filter((e) => e.type === 'joined').length;
    sP2.disconnect();
    await new Promise((r) => setTimeout(r, 80));
    const afterDisc = await emitAck(sHost, 'room:request_state', { code });
    assert.equal(afterDisc.state.players.find((p) => p.id === j2.participantId)?.connectionState, 'reconnecting');

    const sP2Re = await connectSocket();
    const rej2 = await emitAck(sP2Re, 'player:join', { code, nickname: 'NovaTwo', avatar: 'sora', token: j2.token });
    assert.equal(rej2.ok, true);
    assert.equal(rej2.participantId, j2.participantId);
    assert.equal(rej2.state.playerCount, 2, 'Reconnect must not duplicate player count');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(hostEvents.filter((e) => e.type === 'joined').length, joinCountBeforeReconn, 'Reconnect must not re-emit joined');

    // P1 leaves voluntarily
    const lvAck = await emitAck(sP1, 'player:leave', { code });
    assert.equal(lvAck.ok, true);
    const afterLv = await emitAck(sHost, 'room:request_state', { code });
    assert.equal(afterLv.state.playerCount, 1);
    assert.equal(afterLv.state.participantCount, 2);
    assert.ok(hostEvents.some((e) => e.type === 'left' && e.participantId === j1.participantId));

    // Host closes room -> cleans up roster & blocks further events
    const clAck = await emitAck(sHost, 'room:close', { code });
    assert.equal(clAck.ok, true);
    const afterCloseRename = await emitAck(sP2Re, 'player:rename', { code, nickname: 'Ghost' });
    assert.equal(afterCloseRename.ok, false);

    sP2Re.disconnect();
    console.log('✓ Participant roster real-time checks (host/YOU data, join/leave, rename, reconnect no-dup, anti-leak & room close) passed');
  } finally {
    sHost.disconnect();
    sP1.disconnect();
    sP2.disconnect();
    sSpec.disconnect();
    sOutsider.disconnect();
  }
}

async function run() {
  console.log('=== Andzee Sound Effects & Real-Time Participant Roster Test Suite ===');
  await testSoundSystem();
  await testParticipantRosterSync();
}

run().catch((err) => {
  console.error('SOUND & ROSTER SUITE FAILED:', err);
  process.exit(1);
});
