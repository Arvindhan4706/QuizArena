(() => {
  'use strict';

  const STITCH_AVATARS = [
    { id: 'kaelen', name: 'Kaelen', role: 'Arena Striker', accent: '#C7F36B', image: '/images/stitch/avatars/kaelen.jpg', moods: { default: '⚡', win: '🔥', streak: '🚀', oops: '😤' } },
    { id: 'sora', name: 'Sora', role: 'Mystery Strategist', accent: '#8BA9D9', image: '/images/stitch/avatars/sora.jpg', moods: { default: '🔍', win: '✨', streak: '🎯', oops: '🤔' } },
    { id: 'dev', name: 'Dev', role: 'Speed Architect', accent: '#F4B84A', image: '/images/stitch/avatars/dev.jpg', moods: { default: '🚀', win: '🏆', streak: '⚡', oops: '😵' } },
    { id: 'valeria', name: 'Valeria', role: 'Apex Challenger', accent: '#FF786B', image: '/images/stitch/avatars/valeria.jpg', moods: { default: '🔥', win: '👑', streak: '💥', oops: '😬' } },
    { id: 'dr-evelyn', name: 'Dr. Evelyn', role: 'Host Lead', accent: '#C7F36B', image: '/images/stitch/avatars/dr-evelyn.jpg', moods: { default: '🎓', win: '🌟', streak: '💡', oops: '📘' } },
    { id: 'ren', name: 'Ren', role: 'Survivalist', accent: '#8BA9D9', image: '/images/stitch/avatars/ren.jpg', moods: { default: '🛡️', win: '🏅', streak: '💪', oops: '🫠' } },
    { id: 'freya', name: 'Freya', role: 'Team Captain', accent: '#C7F36B', image: '/images/stitch/avatars/freya.jpg', moods: { default: '⚔️', win: '🎉', streak: '🔥', oops: '🙈' } },
    { id: 'tariq', name: 'Tariq', role: 'Quiz Master', accent: '#F4B84A', image: '/images/stitch/avatars/tariq.svg', moods: { default: '💎', win: '🥇', streak: '✨', oops: '😅' } },
    { id: 'ananya', name: 'Ananya', role: 'Code Prodigy', accent: '#C7F36B', image: '/images/stitch/avatars/ananya.jpg', moods: { default: '🧠', win: '🎯', streak: '⚡', oops: '🤨' } },
    { id: 'mateo', name: 'Mateo', role: 'Squad Leader', accent: '#FF786B', image: '/images/stitch/avatars/mateo.jpg', moods: { default: '🤝', win: '🙌', streak: '🔥', oops: '😖' } },
    { id: 'jules', name: 'Jules', role: 'Blitz Specialist', accent: '#8BA9D9', image: '/images/stitch/avatars/jules.jpg', moods: { default: '🌩️', win: '🥳', streak: '⚙️', oops: '🙃' } },
    { id: 'aurelius', name: 'Aurelius', role: 'Grand Champion', accent: '#F4B84A', image: '/images/stitch/avatars/aurelius.jpg', moods: { default: '👑', win: '🏛️', streak: '⚜️', oops: '😶' } },
  ];

  const FRAME_COLORS = [
    { id: 'lime', label: 'Electric Lime', ring: '#C7F36B', bg: 'rgba(199,243,107,0.14)' },
    { id: 'coral', label: 'Coral Pulse', ring: '#FF786B', bg: 'rgba(255,120,107,0.14)' },
    { id: 'amber', label: 'Solar Amber', ring: '#F4B84A', bg: 'rgba(244,184,74,0.14)' },
    { id: 'blue', label: 'Slate Blue', ring: '#8BA9D9', bg: 'rgba(139,169,217,0.14)' },
    { id: 'neutral', label: 'Stealth Graphite', ring: '#4D5667', bg: 'rgba(77,86,103,0.18)' },
  ];

  const MODE_META = {
    speed: { id: 'speed', name: 'Speed Rush', badge: 'Fastest Finger', color: '#C7F36B', icon: 'bolt', desc: 'Answer faster than everyone else to claim streak multipliers up to 2.5x.' },
    mystery: { id: 'mystery', name: 'Mystery Quest', badge: 'Clue Deduction', color: '#8BA9D9', icon: 'search_insights', desc: 'Inspect progressive server clues before locking your deduction (-35 pts per clue).' },
    survival: { id: 'survival', name: 'Survival Arena', badge: '3-Life Elimination', color: '#FF786B', icon: 'shield', desc: 'Begin with 3 lives and 100 HP. Wrong answers burn lives until last player standing.' },
    team: { id: 'team', name: 'Team Clash', badge: 'Red vs Blue', color: '#F4B84A', icon: 'groups', desc: 'Automatic Crimson vs Cobalt balancing with synchronized team combo points.' },
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/')) return raw;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw) && raw.length <= 750000) {
      return raw;
    }
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? raw : '';
    } catch {
      return '';
    }
  }

  function getAvatarById(id) {
    return STITCH_AVATARS.find((a) => a.id === id) || STITCH_AVATARS[0];
  }

  function renderAvatarHtml(id, opts = {}) {
    const size = opts.size || 40;
    const frameId = opts.frame || 'lime';
    const frame = FRAME_COLORS.find((f) => f.id === frameId) || FRAME_COLORS[0];
    const found = STITCH_AVATARS.find((a) => a.id === id);
    if (!found && id && !/^[a-z0-9-]+$/i.test(String(id))) {
      // Emoji fallback for bots
      return `<span class="inline-flex items-center justify-center rounded-full shrink-0 font-display font-bold select-none" style="width:${size}px;height:${size}px;border:2px solid ${frame.ring};background:${frame.bg};font-size:${Math.round(size * 0.52)}px">${esc(id)}</span>`;
    }
    const avatar = found || STITCH_AVATARS[0];
    return `<span class="inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 bg-dark-surface-container-highest" style="width:${size}px;height:${size}px;border:2px solid ${frame.ring};background:${frame.bg}"><img src="${esc(avatar.image)}" alt="${esc(avatar.name)}" class="w-full h-full object-cover" loading="lazy" /></span>`;
  }

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...opts, headers });
    let data = {};
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      data = await res.json().catch(() => ({}));
    } else {
      const text = await res.text().catch(() => '');
      data = { ok: res.ok, text };
    }
    if (!res.ok && !data.error) {
      data.error = `Request failed (${res.status})`;
    }
    return { status: res.status, ok: res.ok && data.ok !== false, ...data };
  }

  function toast(message, variant = 'info') {
    let stack = document.getElementById('qa-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'qa-toast-stack';
      stack.className = 'fixed bottom-20 md:bottom-5 right-4 z-[900] flex flex-col gap-2 max-w-sm pointer-events-none';
      document.body.appendChild(stack);
    }
    const colors = {
      success: 'border-electric-lime/50 bg-[#18220B] text-electric-lime',
      error: 'border-coral/50 bg-[#2A1415] text-[#FFDAD6]',
      warn: 'border-amber/50 bg-[#291F0C] text-amber',
      info: 'border-dark-outline-variant bg-dark-surface-container text-warm-white',
    };
    const el = document.createElement('div');
    el.role = variant === 'error' ? 'alert' : 'status';
    el.className = `pointer-events-auto rounded-lg border px-4 py-3 text-body-md font-medium shadow-lg backdrop-blur-md transition-all ${colors[variant] || colors.info}`;
    el.innerHTML = `<div class="flex items-center justify-between gap-3"><span>${esc(message)}</span><button type="button" aria-label="Dismiss notification" class="text-xs opacity-70 hover:opacity-100">✕</button></div>`;
    el.querySelector('button').onclick = () => el.remove();
    stack.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  const SOUND_STORAGE_ENABLED = 'qa_sound_enabled';
  const SOUND_STORAGE_VOLUME = 'qa_sound_volume';
  const MUSIC_STORAGE_ENABLED = 'qa_music_enabled';
  const MUSIC_STORAGE_VOLUME = 'qa_music_volume';
  const THEME_STORAGE_KEY = 'qa_theme';
  const REDUCED_MOTION_KEY = 'qa_reduced_motion';

  const THEMES = [
    { id: 'youthfest', name: 'Cyber Cyan', desc: 'Neon Cyan, Violet & Glass', bg: '#000000', accent: '#38BDF8', secondary: '#A78BFA' },
    { id: 'indigo', name: 'Midnight Indigo', desc: 'Electric Cyan & Navy', bg: '#090E1A', accent: '#22D3EE', secondary: '#A78BFA' },
    { id: 'violet', name: 'Obsidian Violet', desc: 'Cyber Violet & Rose', bg: '#0D0917', accent: '#C084FC', secondary: '#38BDF8' },
    { id: 'emerald', name: 'Slate Emerald', desc: 'Forest Slate & Mint', bg: '#081411', accent: '#34D399', secondary: '#60A5FA' },
    { id: 'sunset', name: 'Royal Sunset', desc: 'Cobalt & Coral Glow', bg: '#0B132B', accent: '#FF7A59', secondary: '#38BDF8' },
    { id: 'classic', name: 'Classic Lime', desc: 'Original Charcoal & Lime', bg: '#111318', accent: '#C7F36B', secondary: '#8BA9D9' },
    { id: 'crimson', name: 'Crimson Pulse', desc: 'Ruby Rose & Gold', bg: '#0F070A', accent: '#FB7185', secondary: '#FBBF24' },
    { id: 'amber', name: 'Solar Amber', desc: 'Warm Gold & Sky', bg: '#110C04', accent: '#F59E0B', secondary: '#38BDF8' },
    { id: 'arctic', name: 'Arctic Frost', desc: 'Glacier Ice & Mint', bg: '#061018', accent: '#7DD3FC', secondary: '#34D399' },
    { id: 'magenta', name: 'Neon Magenta', desc: 'Electric Pink & Indigo', bg: '#120614', accent: '#F472B6', secondary: '#818CF8' },
  ];

  function createThemeManager() {
    const themeListeners = new Set();
    let current = 'youthfest';
    let reducedMotion = false;
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved && THEMES.some((t) => t.id === saved)) current = saved;
      localStorage.removeItem('qa_appearance');
      reducedMotion = localStorage.getItem(REDUCED_MOTION_KEY) === 'true';
    } catch {}

    function apply(themeId, nextReduced = reducedMotion) {
      const found = THEMES.find((t) => t.id === themeId) || THEMES[0];
      current = found.id;
      reducedMotion = Boolean(nextReduced);
      try {
        document.documentElement?.setAttribute?.('data-theme', current);
        document.documentElement?.removeAttribute?.('data-appearance');
        document.documentElement?.setAttribute?.('data-reduced-motion', reducedMotion ? 'true' : 'false');
        const meta = document.querySelector?.('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', found.bg);
      } catch {}
      try {
        localStorage.setItem(THEME_STORAGE_KEY, current);
        localStorage.setItem(REDUCED_MOTION_KEY, reducedMotion ? 'true' : 'false');
      } catch {}
      themeListeners.forEach((fn) => { try { fn({ ...found, reducedMotion }); } catch {} });
      return found;
    }

    apply(current, reducedMotion);

    return {
      THEMES,
      getTheme: () => THEMES.find((t) => t.id === current) || THEMES[0],
      getReducedMotion: () => reducedMotion,
      setTheme: (id) => apply(id, reducedMotion),
      setReducedMotion: (flag) => apply(current, Boolean(flag)),
      subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        themeListeners.add(fn);
        return () => themeListeners.delete(fn);
      },
    };
  }

  const theme = createThemeManager();

  function createSoundManager() {
    let audioCtx = null;
    let unlocked = false;
    let unlockBound = false;
    let activeRoomCode = null;
    let roomClosed = false;
    const activeVoices = new Set();
    const tickVoices = new Set();
    const dedupeHistory = new Map();
    const listeners = new Set();
    const playedLog = [];
    const maxLogEntries = 80;

    function readEnabled() {
      try {
        const raw = localStorage.getItem(SOUND_STORAGE_ENABLED);
        if (raw === 'false' || raw === '0') return false;
        if (raw === 'true' || raw === '1') return true;
      } catch {}
      return window.QA_STATE?.user?.preferences?.soundPack !== 'muted';
    }

    function readVolume() {
      try {
        const raw = localStorage.getItem(SOUND_STORAGE_VOLUME);
        if (raw !== null) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) return Math.max(0, Math.min(1, parsed));
        }
      } catch {}
      return 0.65;
    }

    let enabled = readEnabled();
    let volume = readVolume();
    let musicEnabled = false;
    let musicVolume = 0.22;
    let musicTimer = null;
    try {
      musicEnabled = localStorage.getItem(MUSIC_STORAGE_ENABLED) === 'true';
      const mv = Number(localStorage.getItem(MUSIC_STORAGE_VOLUME));
      if (Number.isFinite(mv) && mv >= 0 && mv <= 1) musicVolume = mv;
    } catch {}

    function stopMusicLoop() {
      if (musicTimer) {
        clearInterval(musicTimer);
        musicTimer = null;
      }
    }

    function startMusicLoop() {
      stopMusicLoop();
      if (!enabled || !musicEnabled || musicVolume <= 0) return;
      const chords = [
        [261.63, 329.63, 392.0],
        [220.0, 261.63, 329.63],
        [174.61, 220.0, 261.63],
        [196.0, 246.94, 293.66],
      ];
      let step = 0;
      const pulseChord = () => {
        if (!enabled || !musicEnabled || musicVolume <= 0 || roomClosed) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const ctx = getAudioCtx(false);
        if (!ctx || ctx.state !== 'running') return;
        const notes = chords[step % chords.length];
        step += 1;
        notes.forEach((f, idx) => {
          try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const now = ctx.currentTime + idx * 0.04;
            osc.type = 'sine';
            osc.frequency.setValueAtTime(f, now);
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.linearRampToValueAtTime(Math.max(0.0002, 0.035 * musicVolume), now + 0.45);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 2.25);
          } catch {}
        });
      };
      musicTimer = setInterval(pulseChord, 2600);
      pulseChord();
    }

    function notifyChange() {
      const snap = getSettings();
      listeners.forEach((fn) => {
        try { fn(snap); } catch {}
      });
      try {
        window.dispatchEvent(new CustomEvent('qa:sound-change', { detail: snap }));
      } catch {}
    }

    function getSettings() {
      return {
        enabled,
        volume,
        musicEnabled,
        musicVolume,
        muted: !enabled || volume <= 0,
        unlocked,
        activeRoomCode,
        roomClosed,
      };
    }

    function getAudioCtx(createIfMissing = false) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx && createIfMissing) {
        audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === 'running') {
        unlocked = true;
      }
      return audioCtx;
    }

    function unlock() {
      try {
        const ctx = getAudioCtx(true);
        if (!ctx) return false;
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          const p = ctx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              unlocked = ctx.state === 'running';
            }).catch(() => {});
          }
        } else if (ctx.state === 'running') {
          unlocked = true;
        }
        return true;
      } catch {
        return false;
      }
    }

    function ensureGestureUnlockHook() {
      if (unlockBound || typeof document === 'undefined') return;
      unlockBound = true;
      const onFirstGesture = () => {
        unlock();
        if (unlocked) {
          ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
            document.removeEventListener(ev, onFirstGesture);
          });
        }
      };
      ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
        document.addEventListener(ev, onFirstGesture, { passive: true });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          stopVoices(tickVoices);
        }
      });
      window.addEventListener?.('pagehide', () => stopAllVoices());
    }

    function stopVoices(setRef) {
      for (const voice of [...setRef]) {
        try {
          if (voice.gain && audioCtx) {
            voice.gain.gain.cancelScheduledValues(audioCtx.currentTime);
            voice.gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
          }
          voice.osc?.stop();
        } catch {}
        setRef.delete(voice);
        activeVoices.delete(voice);
      }
    }

    function stopAllVoices() {
      stopVoices(tickVoices);
      stopVoices(activeVoices);
    }

    function setEnabled(next) {
      enabled = Boolean(next);
      try { localStorage.setItem(SOUND_STORAGE_ENABLED, enabled ? 'true' : 'false'); } catch {}
      if (!enabled) {
        stopAllVoices();
        stopMusicLoop();
      } else if (musicEnabled && musicVolume > 0) {
        unlock();
        startMusicLoop();
      }
      notifyChange();
      if (enabled && volume > 0) {
        unlock();
        play('ui_confirm', { dedupeKey: `enable:${Date.now()}`, cooldownMs: 0, forceRoomBypass: true });
      }
      return getSettings();
    }

    function setMusicEnabled(next) {
      musicEnabled = Boolean(next);
      try { localStorage.setItem(MUSIC_STORAGE_ENABLED, musicEnabled ? 'true' : 'false'); } catch {}
      if (musicEnabled && enabled && musicVolume > 0) {
        unlock();
        startMusicLoop();
      } else {
        stopMusicLoop();
      }
      notifyChange();
      return getSettings();
    }

    function setMusicVolume(nextVol) {
      const clamped = Math.max(0, Math.min(1, Number(nextVol)));
      if (!Number.isFinite(clamped)) return getSettings();
      musicVolume = Number(clamped.toFixed(2));
      try { localStorage.setItem(MUSIC_STORAGE_VOLUME, String(musicVolume)); } catch {}
      if (musicVolume <= 0) stopMusicLoop();
      else if (enabled && musicEnabled) startMusicLoop();
      notifyChange();
      return getSettings();
    }

    function setVolume(nextVol) {
      const clamped = Math.max(0, Math.min(1, Number(nextVol)));
      if (!Number.isFinite(clamped)) return getSettings();
      volume = Number(clamped.toFixed(2));
      try { localStorage.setItem(SOUND_STORAGE_VOLUME, String(volume)); } catch {}
      if (volume <= 0) {
        stopAllVoices();
      } else if (enabled) {
        unlock();
      }
      notifyChange();
      return getSettings();
    }

    function toggleMute() {
      return setEnabled(!enabled);
    }

    function setActiveRoom(code) {
      const normalized = code ? String(code).trim().toUpperCase() : null;
      if (activeRoomCode !== normalized) {
        stopAllVoices();
        dedupeHistory.clear();
      }
      activeRoomCode = normalized;
      roomClosed = false;
    }

    function cleanupRoomAudio(code = null) {
      if (code && activeRoomCode && String(code).trim().toUpperCase() !== activeRoomCode) return;
      roomClosed = true;
      stopAllVoices();
      stopMusicLoop();
      dedupeHistory.clear();
    }

    function pruneDedupe(now) {
      if (dedupeHistory.size <= 200) return;
      for (const [k, exp] of dedupeHistory.entries()) {
        if (exp <= now) dedupeHistory.delete(k);
      }
    }

    function playTone(ctx, freq, dur, type, baseGain, delay, isTick = false) {
      if (activeVoices.size >= 8) {
        const oldest = activeVoices.values().next().value;
        if (oldest) {
          try { oldest.osc?.stop(); } catch {}
          activeVoices.delete(oldest);
          tickVoices.delete(oldest);
        }
      }
      const now = ctx.currentTime;
      const startAt = now + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const scaledGain = Math.max(0.0002, Math.min(0.45, baseGain * volume));
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(scaledGain, startAt + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      const handle = { osc, gain };
      activeVoices.add(handle);
      if (isTick) tickVoices.add(handle);
      osc.onended = () => {
        activeVoices.delete(handle);
        tickVoices.delete(handle);
      };
      osc.start(startAt);
      osc.stop(startAt + dur + 0.02);
    }

    function synthesizePattern(ctx, kind) {
      switch (kind) {
        case 'player_join':
          playTone(ctx, 523.25, 0.09, 'triangle', 0.14, 0);
          playTone(ctx, 659.25, 0.13, 'triangle', 0.14, 0.06);
          return true;
        case 'player_leave':
          playTone(ctx, 392.0, 0.1, 'sine', 0.12, 0);
          playTone(ctx, 293.66, 0.15, 'sine', 0.11, 0.07);
          return true;
        case 'game_start':
        case 'start':
          stopVoices(tickVoices);
          playTone(ctx, 440, 0.1, 'triangle', 0.16, 0);
          playTone(ctx, 554.37, 0.1, 'triangle', 0.16, 0.08);
          playTone(ctx, 659.25, 0.12, 'triangle', 0.17, 0.16);
          playTone(ctx, 880, 0.22, 'triangle', 0.18, 0.24);
          return true;
        case 'go':
          stopVoices(tickVoices);
          playTone(ctx, 587.33, 0.08, 'sine', 0.15, 0);
          playTone(ctx, 880.0, 0.16, 'triangle', 0.17, 0.06);
          return true;
        case 'tick':
          playTone(ctx, 820, 0.05, 'sine', 0.08, 0, true);
          return true;
        case 'final_tick':
          playTone(ctx, 1046.5, 0.07, 'triangle', 0.12, 0, true);
          return true;
        case 'correct':
          stopVoices(tickVoices);
          playTone(ctx, 523.25, 0.11, 'triangle', 0.18, 0);
          playTone(ctx, 659.25, 0.12, 'triangle', 0.18, 0.07);
          playTone(ctx, 783.99, 0.14, 'triangle', 0.18, 0.14);
          playTone(ctx, 1046.5, 0.22, 'triangle', 0.18, 0.21);
          return true;
        case 'wrong':
          stopVoices(tickVoices);
          playTone(ctx, 220.0, 0.15, 'sawtooth', 0.11, 0);
          playTone(ctx, 174.61, 0.24, 'sawtooth', 0.1, 0.11);
          return true;
        case 'timer_end':
          stopVoices(tickVoices);
          playTone(ctx, 493.88, 0.1, 'square', 0.09, 0);
          playTone(ctx, 369.99, 0.2, 'square', 0.09, 0.09);
          return true;
        case 'eliminated':
          stopVoices(tickVoices);
          playTone(ctx, 392.0, 0.14, 'sawtooth', 0.12, 0);
          playTone(ctx, 311.13, 0.16, 'sawtooth', 0.12, 0.11);
          playTone(ctx, 246.94, 0.28, 'sawtooth', 0.12, 0.23);
          return true;
        case 'winner':
        case 'victory':
        case 'podium':
          stopVoices(tickVoices);
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
            playTone(ctx, f, 0.22, 'triangle', 0.17, idx * 0.08);
          });
          return true;
        case 'room_closed':
          stopVoices(tickVoices);
          playTone(ctx, 392.0, 0.1, 'sine', 0.13, 0);
          playTone(ctx, 329.63, 0.12, 'sine', 0.12, 0.08);
          playTone(ctx, 261.63, 0.2, 'sine', 0.11, 0.16);
          return true;
        case 'host_action':
        case 'ui_confirm':
          playTone(ctx, 698.46, 0.07, 'sine', 0.1, 0);
          return true;
        default:
          playTone(ctx, 640, 0.07, 'sine', 0.08, 0);
          return true;
      }
    }

    function playAssetUrl(assetUrl, fallbackKind) {
      try {
        if (!assetUrl || typeof fetch !== 'function') return synthesizePattern(getAudioCtx(true), fallbackKind);
        const ctx = getAudioCtx(true);
        if (!ctx) return false;
        fetch(assetUrl).then((res) => {
          if (!res.ok) throw new Error('missing_audio_asset');
          return res.arrayBuffer();
        }).then((buf) => ctx.decodeAudioData(buf)).then((decoded) => {
          if (!enabled || volume <= 0 || roomClosed) return;
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = decoded;
          gain.gain.setValueAtTime(Math.max(0.001, volume), ctx.currentTime);
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start();
        }).catch(() => {
          if (enabled && volume > 0 && !roomClosed) {
            try { synthesizePattern(ctx, fallbackKind); } catch {}
          }
        });
        return true;
      } catch {
        return false;
      }
    }

    function play(kind, opts = {}) {
      try {
        if (!enabled || volume <= 0) return false;
        if (roomClosed && !opts.forceRoomBypass) return false;
        if (opts.roomCode && activeRoomCode && String(opts.roomCode).trim().toUpperCase() !== activeRoomCode) {
          return false;
        }
        if (typeof document !== 'undefined' && document.hidden && (kind === 'tick' || kind === 'final_tick')) {
          return false;
        }

        const now = Date.now();
        pruneDedupe(now);
        const cooldownMs = typeof opts.cooldownMs === 'number' ? opts.cooldownMs : 350;
        const dedupeKey = opts.dedupeKey ? `${kind}:${opts.dedupeKey}` : null;
        if (dedupeKey) {
          const expiresAt = dedupeHistory.get(dedupeKey);
          if (expiresAt && expiresAt > now) return false;
          dedupeHistory.set(dedupeKey, now + cooldownMs);
        }

        const ctx = getAudioCtx(true);
        if (!ctx) return false;
        if (ctx.state === 'suspended') {
          try {
            const r = ctx.resume();
            if (r && typeof r.then === 'function') {
              r.then(() => { unlocked = ctx.state === 'running'; }).catch(() => {});
            }
          } catch {}
        }

        const ok = opts.assetUrl ? playAssetUrl(opts.assetUrl, kind) : synthesizePattern(ctx, kind);
        if (ok) {
          playedLog.push({ kind, dedupeKey: dedupeKey || null, at: now, volume, unlocked });
          if (playedLog.length > maxLogEntries) playedLog.shift();
        }
        return ok;
      } catch {
        return false;
      }
    }

    ensureGestureUnlockHook();

    return {
      play,
      unlock,
      setEnabled,
      setVolume,
      setMusicEnabled,
      setMusicVolume,
      isMusicEnabled: () => musicEnabled,
      getMusicVolume: () => musicVolume,
      toggleMute,
      getSettings,
      setActiveRoom,
      cleanupRoomAudio,
      stopAll: stopAllVoices,
      subscribe(fn) {
        if (typeof fn !== 'function') return () => {};
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      getPlayedLog: () => playedLog.slice(),
      clearPlayedLog: () => { playedLog.length = 0; },
    };
  }

  const sound = createSoundManager();
  function soundCue(kind, opts = {}) {
    return sound.play(kind, opts);
  }

  function trackEvent(event, mode = null) {
    try {
      if (navigator.doNotTrack === '1' || window.QA_STATE?.user?.analyticsOptOut) return;
      fetch('/api/analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, mode }),
        keepalive: true,
      }).catch(() => { });
    } catch { }
  }

  let errorCount = 0;
  function reportClientError(message, source = 'window_error') {
    if (errorCount >= 5) return;
    errorCount += 1;
    fetch('/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: String(message || 'Error').slice(0, 260), source, path: location.pathname }),
      keepalive: true,
    }).catch(() => { });
  }

  window.addEventListener('error', (e) => reportClientError(e.message, 'window_error'));
  window.addEventListener('unhandledrejection', (e) => reportClientError(e.reason?.message || String(e.reason), 'unhandled_rejection'));

  const STATE = {
    user: null,
    stats: null,
    loaded: false,
    listeners: [],
  };
  window.QA_STATE = STATE;

  async function ensureGuestSession(opts = {}) {
    await loadUser();
    if (STATE.user && !opts.forceNew) return STATE;
    const payload = {
      avatar: opts.avatar || localStorage.getItem('qa_avatar') || 'kaelen',
    };
    if (opts.nickname && opts.nickname.trim().length >= 2) {
      payload.nickname = opts.nickname.trim().slice(0, 30);
    }
    const res = await api('/api/auth/guest', { method: 'POST', body: JSON.stringify(payload) });
    if (res.ok && res.user) {
      STATE.user = res.user;
      STATE.stats = { profile: { xp: res.user.xp || 0, totalPoints: res.user.totalPoints || 0, level: res.user.level || 1, unlockedRewards: res.user.unlockedRewards || [], currentStreak: 0 }, achievements: res.user.achievements || [] };
      STATE.loaded = true;
      if (res.recoveryCode) {
        try { sessionStorage.setItem('qa_latest_recovery_code', res.recoveryCode); } catch { }
      }
      updateChromeUser();
      STATE.listeners.forEach((fn) => { try { fn(STATE); } catch { } });
    }
    return STATE;
  }

  async function loadUser(force = false) {
    if (!STATE.authState) STATE.authState = 'loading';
    if (STATE.loaded && STATE.authState !== 'error' && !force) return STATE;
    if (STATE.inFlightPromise && !force) return STATE.inFlightPromise;
    const gen = (STATE.authGen = (STATE.authGen || 0) + 1);
    STATE.authState = 'loading';
    const promise = (async () => {
      try {
        const res = await api('/api/auth/me?optional=1');
        if (gen !== STATE.authGen) return STATE;
        if (res && res.ok) {
          if (!res.user) {
            const guestRes = await api('/api/auth/guest', { method: 'POST', body: {} }).catch(() => null);
            if (gen !== STATE.authGen) return STATE;
            if (guestRes && guestRes.ok && guestRes.user) {
              STATE.user = guestRes.user;
              STATE.stats = guestRes.stats || null;
              STATE.authState = 'authenticated';
              STATE.loaded = true;
              updateChromeUser();
              return STATE;
            }
          }
          STATE.user = res.user || null;
          STATE.stats = res.stats || null;
          STATE.authState = STATE.user ? 'authenticated' : 'anonymous';
          STATE.loaded = true;
        } else {
          STATE.authState = 'error';
          STATE.loaded = false;
        }
      } catch {
        if (gen !== STATE.authGen) return STATE;
        STATE.authState = 'error';
        STATE.loaded = false;
      } finally {
        if (gen === STATE.authGen) STATE.inFlightPromise = null;
      }
      STATE.listeners.forEach((fn) => {
        try { fn(STATE); } catch { }
      });
      updateChromeUser();
      return STATE;
    })();
    STATE.inFlightPromise = promise;
    return promise;
  }

  function onAuthReady(fn) {
    STATE.listeners.push(fn);
    if (STATE.loaded || STATE.authState === 'error') fn(STATE);
    return () => {
      STATE.listeners = STATE.listeners.filter((l) => l !== fn);
    };
  }

  function openAvatarStudio(onPick) {
    let existing = document.getElementById('qa-avatar-modal');
    if (existing) existing.remove();
    const currentId = STATE.user?.avatar || localStorage.getItem('qa_avatar') || 'kaelen';
    let selectedId = currentId;
    let selectedMood = 'default';

    const modal = document.createElement('div');
    modal.id = 'qa-avatar-modal';
    modal.className = 'fixed inset-0 z-[850] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'qa-avatar-title');

    const renderBody = () => {
      const av = getAvatarById(selectedId);
      return `
        <div class="w-full max-w-2xl rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 text-warm-white shadow-2xl max-h-[90vh] overflow-y-auto">
          <div class="flex items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
            <div>
              <h2 id="qa-avatar-title" class="font-display text-title-lg font-bold text-warm-white">Arena Avatar Studio</h2>
              <p class="text-body-md text-dark-on-surface-variant">Choose your competitive identity and mood reaction badge.</p>
            </div>
            <button type="button" id="qa-av-close" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white" aria-label="Close modal">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div class="mt-5 flex flex-wrap items-center gap-4 rounded-lg border border-dark-outline-variant bg-dark-surface-container p-4">
            ${renderAvatarHtml(av.id, { size: 64, frame: 'lime' })}
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="font-display text-title-md font-bold">${esc(av.name)}</span>
                <span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 text-label-sm font-semibold text-electric-lime">${esc(av.role)}</span>
                <span class="text-xl" title="Selected mood">${esc(av.moods[selectedMood] || av.moods.default)}</span>
              </div>
              <div class="mt-2 flex flex-wrap gap-1.5">
                ${Object.entries(av.moods).map(([mKey, emoji]) => `
                  <button type="button" data-mood="${mKey}" class="rounded-md border px-2.5 py-1 text-label-sm transition-colors ${selectedMood === mKey ? 'border-electric-lime bg-electric-lime/15 text-electric-lime' : 'border-dark-outline-variant bg-dark-surface text-dark-on-surface-variant hover:text-warm-white'}">
                    ${esc(emoji)} ${esc(mKey)}
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="mt-4 grid grid-cols-3 sm:grid-cols-4 gap-2.5">
            ${STITCH_AVATARS.map((a) => `
              <button type="button" data-avatar-pick="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-lg border p-2.5 text-center transition-all ${selectedId === a.id ? 'border-electric-lime bg-electric-lime/10 ring-1 ring-electric-lime' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}">
                ${renderAvatarHtml(a.id, { size: 48, frame: selectedId === a.id ? 'lime' : 'neutral' })}
                <span class="text-label-md font-semibold text-warm-white truncate w-full">${esc(a.name)}</span>
                <span class="text-[11px] text-dark-on-surface-variant truncate w-full">${esc(a.role)}</span>
              </button>
            `).join('')}
          </div>

          <div class="mt-5 flex justify-end gap-3 border-t border-dark-outline-variant pt-4">
            <button type="button" id="qa-av-cancel" class="rounded-lg border border-dark-outline-variant px-4 py-2 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Cancel</button>
            <button type="button" id="qa-av-save" class="rounded-lg bg-electric-lime px-5 py-2 text-label-lg font-bold text-dark-on-primary hover:bg-dark-on-primary-container">Apply Identity</button>
          </div>
        </div>
      `;
    };

    const bind = () => {
      modal.innerHTML = renderBody();
      modal.querySelector('#qa-av-close').onclick = () => modal.remove();
      modal.querySelector('#qa-av-cancel').onclick = () => modal.remove();
      modal.querySelectorAll('[data-avatar-pick]').forEach((btn) => {
        btn.onclick = () => {
          selectedId = btn.getAttribute('data-avatar-pick');
          bind();
        };
      });
      modal.querySelectorAll('[data-mood]').forEach((btn) => {
        btn.onclick = () => {
          selectedMood = btn.getAttribute('data-mood');
          bind();
        };
      });
      modal.querySelector('#qa-av-save').onclick = async () => {
        localStorage.setItem('qa_avatar', selectedId);
        if (STATE.user) {
          const res = await api('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ avatar: selectedId }) });
          if (res.ok && res.user) {
            STATE.user.avatar = res.user.avatar;
            updateChromeUser();
            toast('Avatar updated on your account.', 'success');
          } else {
            toast(res.error || 'Could not update avatar.', 'error');
          }
        } else {
          toast('Avatar selected for this browser session.', 'success');
        }
        if (typeof onPick === 'function') onPick(selectedId);
        modal.remove();
      };
    };

    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    bind();
    document.body.appendChild(modal);
  }

  function openOnboardingModal() {
    if (document.getElementById('qa-onboarding-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'qa-onboarding-modal';
    modal.className = 'fixed inset-0 z-[850] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="w-full max-w-xl rounded-xl border border-electric-lime/40 bg-dark-surface-container-low p-6 text-warm-white shadow-2xl">
        <div class="flex items-start justify-between gap-3">
          <div>
            <span class="inline-flex items-center gap-1 rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">OPEN-SOURCE ARENA</span>
            <h2 class="mt-2 font-display text-headline-md font-bold">Welcome to Andzee</h2>
            <p class="mt-1 text-body-md text-dark-on-surface-variant">Create quizzes freely, launch real-time multiplayer rooms with a 6-character PIN, and compete across 4 modes.</p>
          </div>
          <button type="button" id="qa-ob-skip" class="rounded-lg p-1.5 text-dark-on-surface-variant hover:text-warm-white" aria-label="Skip welcome">✕</button>
        </div>
        <div class="mt-5 grid sm:grid-cols-2 gap-3">
          <a href="/create" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-4 hover:border-electric-lime transition-colors">
            <span class="material-symbols-outlined text-electric-lime">edit_note</span>
            <h3 class="mt-2 font-display text-title-md font-semibold">Build a Quiz</h3>
            <p class="mt-1 text-body-md text-dark-on-surface-variant">Write questions, import CSV, or draft with optional Gemini AI.</p>
          </a>
          <a href="/host" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-4 hover:border-electric-lime transition-colors">
            <span class="material-symbols-outlined text-amber">sensors</span>
            <h3 class="mt-2 font-display text-title-md font-semibold">Host Live Arena</h3>
            <p class="mt-1 text-body-md text-dark-on-surface-variant">Pick Speed Rush, Mystery Quest, Survival, or Team Clash.</p>
          </a>
        </div>
        <div class="mt-5 flex justify-end gap-3">
          <button type="button" id="qa-ob-done" class="rounded-lg bg-electric-lime px-5 py-2.5 text-label-lg font-bold text-dark-on-primary">Got it, enter arena</button>
        </div>
      </div>
    `;
    const finish = async () => {
      modal.remove();
      localStorage.setItem('qa_onboarding_seen', '1');
      if (STATE.user && !STATE.user.onboardingCompleted) {
        await api('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ onboardingCompleted: true }) });
        STATE.user.onboardingCompleted = true;
      }
    };
    modal.querySelector('#qa-ob-skip').onclick = finish;
    modal.querySelector('#qa-ob-done').onclick = finish;
    document.body.appendChild(modal);
  }

  let chromeOpts = { active: '', theme: 'dark' };

  function updateChromeUser() {
    const slot = document.getElementById('qa-nav-user-slot');
    const verifyBanner = document.getElementById('qa-verify-banner');
    if (verifyBanner) {
      if (STATE.user && STATE.user.accountLinked && !STATE.user.emailVerified) {
        verifyBanner.classList.remove('hidden');
      } else {
        verifyBanner.classList.add('hidden');
      }
    }
    if (!slot) return;
    if (STATE.user) {
      const avHtml = renderAvatarHtml(STATE.user.avatar, { size: 32, frame: 'lime' });
      const adminLink = STATE.user.role === 'admin' ? `<a href="/admin" class="rounded-md px-3 py-2 text-body-md font-medium text-electric-lime hover:bg-dark-surface-container-high">Admin Console</a>` : '';
      const modeBadge = STATE.user.accountLinked
        ? `<span class="hidden md:inline rounded-full bg-electric-lime/15 px-2 py-0.5 text-[11px] font-bold text-electric-lime">Lvl ${STATE.user.level || 1}</span>`
        : `<span class="hidden md:inline rounded-full border border-dark-outline-variant px-2 py-0.5 text-[11px] font-semibold text-amber">Guest · Lvl ${STATE.user.level || 1}</span>`;
      slot.innerHTML = `
        <button type="button" id="qa-nav-avatar-btn" class="yf-player-chip" title="Customize avatar">
          ${avHtml}
          <span class="hidden sm:inline text-label-md font-semibold max-w-[100px] truncate">${esc(STATE.user.nickname || STATE.user.name)}</span>
          ${modeBadge}
        </button>
        <details class="ds-dropdown yf-hdr-dropdown">
          <summary class="yf-hdr-menu-trigger" aria-label="Account menu">
            <span class="hidden sm:inline">Menu</span>
            <span class="material-symbols-outlined text-[18px]">expand_more</span>
          </summary>
          <div class="ds-dropdown-panel yf-menu-panel mt-2.5 text-warm-white">
            <div class="yf-menu-group-label">Account &amp; Progress</div>
            <a href="/profile" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-electric-lime">person</span><span>${STATE.user.accountLinked ? 'Profile &amp; XP' : 'Guest Profile &amp; Link'}</span></a>
            <a href="/collection" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-amber">auto_awesome</span><span>Collection &amp; Shop</span></a>
            <a href="/library" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-muted-blue">folder_special</span><span>My Games</span></a>
            <div class="yf-menu-divider"></div>
            <div class="yf-menu-group-label">Community &amp; Settings</div>
            <a href="/tournaments" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-amber">emoji_events</span><span>Tournaments</span></a>
            <a href="/friends" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-electric-lime">leaderboard</span><span>Friends &amp; Clans</span></a>
            <a href="/classrooms" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-muted-blue">school</span><span>Classrooms</span></a>
            <a href="/settings" class="yf-menu-item"><span class="material-symbols-outlined text-[17px] text-dark-on-surface-variant">settings</span><span>Settings</span></a>
            ${adminLink}
            <div class="yf-menu-divider"></div>
            <button type="button" id="qa-nav-logout" class="yf-menu-item yf-menu-danger w-full text-left"><span class="material-symbols-outlined text-[17px]">logout</span><span>${STATE.user.accountLinked ? 'Sign Out' : 'Switch / Reset Guest'}</span></button>
          </div>
        </details>
      `;
      slot.querySelector('#qa-nav-avatar-btn').onclick = () => openAvatarStudio();
      slot.querySelector('#qa-nav-logout').onclick = async () => {
        await api('/api/auth/logout', { method: 'POST' });
        location.href = '/';
      };
      if (!STATE.user.onboardingCompleted && !localStorage.getItem('qa_onboarding_seen') && location.pathname === '/') {
        openOnboardingModal();
      }
    } else {
      slot.innerHTML = `
        <a href="/profile" class="yf-hdr-ghost-btn">Profile</a>
        <a href="/join" class="yf-hdr-cta-btn">Play Now <span aria-hidden="true">→</span></a>
      `;
    }
  }

  function mountChrome(opts = {}) {
    chromeOpts = { active: opts.active || '', theme: opts.theme || 'dark' };
    const isStudio = chromeOpts.theme === 'studio';

    const skip = document.createElement('a');
    skip.href = '#main-content';
    skip.className = 'sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[1000] focus:rounded-lg focus:bg-electric-lime focus:px-4 focus:py-2 focus:font-bold focus:text-dark-on-primary';
    skip.textContent = 'Skip to main content';
    document.body.prepend(skip);

    const navLinks = [
      { id: 'join', href: '/join', label: 'Play', icon: 'sports_esports' },
      { id: 'host', href: '/host', label: 'Host', icon: 'sensors' },
      { id: 'discover', href: '/discover', label: 'Discover', icon: 'explore' },
      { id: 'modes', href: '/modes', label: 'Modes', icon: 'grid_view' },
      { id: 'create', href: '/create', label: 'Studio', icon: 'edit_square' },
    ];
    const explorePlay = [
      { id: 'practice', href: '/practice', label: 'Solo Practice', sub: 'Offline warm-up drills', icon: 'school' },
      { id: 'library', href: '/library', label: 'My Games', sub: 'Saved custom quizzes', icon: 'folder_special' },
      { id: 'collection', href: '/collection', label: 'Collection & Shop', sub: 'Avatars & cosmetics', icon: 'auto_awesome' },
    ];
    const exploreCommunity = [
      { id: 'tournaments', href: '/tournaments', label: 'Tournaments', sub: 'Brackets & leagues', icon: 'emoji_events' },
      { id: 'friends', href: '/friends', label: 'Friends & Clans', sub: 'Rankings & squads', icon: 'leaderboard' },
      { id: 'classrooms', href: '/classrooms', label: 'Classrooms', sub: 'Study groups & grades', icon: 'groups' },
    ];
    const allExplore = [...explorePlay, ...exploreCommunity];

    const headerTarget = document.getElementById('qa-header');
    if (headerTarget) {
      headerTarget.innerHTML = `
        <header id="yf-main-header" class="yf-topbar ${isStudio ? 'yf-studio-pill text-light-on-surface' : 'text-warm-white'}">
          <div class="yf-topbar-inner">
            <!-- Left: Brand Identity -->
            <a href="/" aria-label="Andzee Home" class="yf-brand-link group shrink-0">
              <span class="yf-brand-emblem">
                <img src="/images/stitch/andzee-header-logo.png?v=20261206g" alt="Andzee" style="width:100%;height:100%;object-fit:contain;" />
              </span>
            </a>

            <!-- Center: Clean Borderless Navigation -->
            <nav aria-label="Primary navigation" class="yf-clean-nav hidden lg:flex items-center">
              ${navLinks.map((l) => `
                <a href="${l.href}" class="yf-clean-link ${chromeOpts.active === l.id ? 'yf-clean-active' : ''}">
                  <span class="material-symbols-outlined yf-clean-nav-ico">${l.icon}</span>
                  <span>${l.label}</span>
                </a>
              `).join('')}
              <details id="qa-explore-details" class="ds-dropdown yf-hdr-dropdown">
                <summary class="yf-clean-link ${allExplore.some((m) => m.id === chromeOpts.active) ? 'yf-clean-active' : ''}">
                  <span class="material-symbols-outlined yf-clean-nav-ico">apps</span>
                  <span>Explore</span>
                  <span class="material-symbols-outlined text-[16px] opacity-70">expand_more</span>
                </summary>
                <div class="ds-dropdown-panel yf-mega-panel mt-3 text-warm-white" style="z-index: 95;">
                  <div class="yf-mega-cols">
                    <div>
                      <div class="yf-menu-group-label">Play &amp; Vault</div>
                      ${explorePlay.map((m) => `
                        <a href="${m.href}" class="yf-mega-item ${chromeOpts.active === m.id ? 'yf-mega-active' : ''}">
                          <span class="yf-mega-icon"><span class="material-symbols-outlined text-[18px]">${m.icon}</span></span>
                          <span class="min-w-0">
                            <span class="block text-label-lg font-semibold text-warm-white">${m.label}</span>
                            <span class="block text-[11px] text-dark-on-surface-variant">${m.sub}</span>
                          </span>
                        </a>
                      `).join('')}
                    </div>
                    <div>
                      <div class="yf-menu-group-label">Community</div>
                      ${exploreCommunity.map((m) => `
                        <a href="${m.href}" class="yf-mega-item ${chromeOpts.active === m.id ? 'yf-mega-active' : ''}">
                          <span class="yf-mega-icon"><span class="material-symbols-outlined text-[18px]">${m.icon}</span></span>
                          <span class="min-w-0">
                            <span class="block text-label-lg font-semibold text-warm-white">${m.label}</span>
                            <span class="block text-[11px] text-dark-on-surface-variant">${m.sub}</span>
                          </span>
                        </a>
                      `).join('')}
                    </div>
                  </div>
                  <div class="yf-mega-footer">
                    <a href="/settings" class="inline-flex items-center gap-1.5 text-label-sm font-semibold text-dark-on-surface-variant hover:text-electric-lime">
                      <span class="material-symbols-outlined text-[15px]">tune</span> Preferences &amp; Accessibility
                    </a>
                    <a href="/modes" class="text-label-sm font-semibold text-electric-lime hover:underline">All Modes →</a>
                  </div>
                </div>
              </details>
            </nav>

            <!-- Right: Clean Icon Actions & Primary CTA -->
            <div class="yf-right-actions">
              <div class="yf-icon-group">
                <details id="qa-theme-details" class="ds-dropdown yf-hdr-dropdown">
                  <summary id="qa-theme-btn" aria-label="Switch color theme" title="Appearance & Theme" class="yf-clean-icon-btn">
                    <span class="material-symbols-outlined text-[19px]">palette</span>
                    <span id="qa-theme-swatch" class="yf-corner-swatch" style="background:${theme.getTheme().accent}"></span>
                  </summary>
                  <div class="ds-dropdown-panel yf-theme-panel mt-3 text-warm-white" style="z-index: 95;">
                    <div class="flex items-center justify-between mb-2">
                      <span class="font-display text-label-lg font-bold">Color Palette</span>
                      <div class="flex items-center gap-2">
                        <span id="qa-theme-active-label" class="text-[11px] font-mono text-electric-lime">${esc(theme.getTheme().name)}</span>
                        <button type="button" class="yf-popover-close rounded-lg p-1 text-dark-on-surface-variant hover:text-warm-white" aria-label="Close Color Palette">✕</button>
                      </div>
                    </div>
                    <div class="yf-palette-grid">
                      ${THEMES.map((t) => `
                        <button type="button" data-pick-theme="${esc(t.id)}" class="yf-palette-card ${theme.getTheme().id === t.id ? 'yf-palette-active' : ''}">
                          <span class="flex items-center gap-1.5">
                            <span class="yf-swatch-dot" style="background:${t.bg}"></span>
                            <span class="yf-swatch-dot" style="background:${t.accent}"></span>
                          </span>
                          <span class="text-[12px] font-semibold text-warm-white truncate w-full text-left">${esc(t.name)}</span>
                        </button>
                      `).join('')}
                    </div>
                  </div>
                </details>

                <div id="qa-sound-controls" class="relative flex items-center gap-0.5">
                  <button type="button" id="qa-sound-toggle-btn" aria-label="Toggle sound effects" aria-pressed="true" class="yf-clean-icon-btn" title="Mute / Unmute Sound FX">
                    <span class="material-symbols-outlined text-[19px]">volume_up</span>
                  </button>
                  <details id="qa-sound-details" class="ds-dropdown yf-hdr-dropdown">
                    <summary id="qa-sound-settings-btn" aria-label="Sound settings" title="Audio Controls" class="yf-clean-icon-btn">
                      <span id="qa-sound-vol-badge">65%</span>
                      <span class="material-symbols-outlined text-[19px]">equalizer</span>
                    </summary>
                    <div class="ds-dropdown-panel yf-audio-panel mt-3 text-warm-white" style="z-index: 90;">
                      <div class="flex items-center justify-between gap-2 mb-3">
                        <div class="flex items-center gap-2">
                          <span class="material-symbols-outlined text-[18px] text-electric-lime">graphic_eq</span>
                          <span class="font-display text-label-lg font-bold">Audio Mixer</span>
                        </div>
                        <div class="flex items-center gap-2">
                          <button type="button" id="qa-sound-enabled-btn" class="rounded-full px-2.5 py-0.5 text-[11px] font-bold">ON</button>
                          <button type="button" class="yf-popover-close rounded-lg p-1 text-dark-on-surface-variant hover:text-warm-white" aria-label="Close Audio Mixer">✕</button>
                        </div>
                      </div>
                      <div class="space-y-3">
                        <div class="space-y-1.5">
                          <div class="flex items-center justify-between text-label-sm text-dark-on-surface-variant">
                            <label for="qa-sound-volume">FX Volume</label>
                            <span id="qa-sound-vol-label" class="font-mono font-bold text-electric-lime">65%</span>
                          </div>
                          <input id="qa-sound-volume" type="range" min="0" max="100" value="65" class="w-full cursor-pointer" />
                        </div>
                        <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface px-3 py-2">
                          <span class="text-label-sm font-semibold text-warm-white">Ambient Music</span>
                          <button type="button" id="qa-hdr-bgm-btn" class="rounded-full px-2.5 py-0.5 text-[10px] font-bold ${sound.isMusicEnabled() ? 'bg-electric-lime text-dark-on-primary' : 'border border-dark-outline-variant text-dark-on-surface-variant'}">${sound.isMusicEnabled() ? 'ON' : 'OFF'}</button>
                        </div>
                        <button type="button" id="qa-sound-test-btn" class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container py-2 text-label-sm font-semibold hover:border-electric-lime">
                          <span class="material-symbols-outlined text-[15px] text-electric-lime">play_arrow</span> Test Sound Cue
                        </button>
                      </div>
                    </div>
                  </details>
                </div>
              </div>
              <span class="yf-hdr-sep" aria-hidden="true"></span>
              <div id="qa-nav-user-slot" class="flex items-center gap-2"></div>
            </div>
          </div>
          <div id="qa-verify-banner" class="hidden border-t border-amber/30 bg-[#251E0D] px-4 py-2 text-center text-body-md text-amber">
            <span>Verify your email address to unlock full authoring &amp; recovery protection.</span>
            <button type="button" id="qa-resend-verify-btn" class="ml-3 underline font-semibold hover:text-warm-white">Resend verification email</button>
          </div>
        </header>
      `;
      const mainHdr = headerTarget.querySelector('#yf-main-header');
      if (mainHdr && !isStudio) {
        const onHdrScroll = () => mainHdr.classList.toggle('yf-scrolled', window.scrollY > 24);
        window.addEventListener?.('scroll', onHdrScroll, { passive: true });
        onHdrScroll();
      }
      // Single-open dropdown & click-outside / Escape auto-close for header menus
      const closeOtherDropdowns = (keepEl = null) => {
        headerTarget.querySelectorAll('details.ds-dropdown[open]').forEach((d) => {
          if (d !== keepEl) d.removeAttribute('open');
        });
      };
      headerTarget.addEventListener('toggle', (e) => {
        const det = e.target;
        if (det && det.tagName === 'DETAILS' && det.open) closeOtherDropdowns(det);
      }, true);
      document.addEventListener('click', (e) => {
        if (!headerTarget.contains(e.target)) closeOtherDropdowns(null);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeOtherDropdowns(null);
      });
      headerTarget.querySelectorAll('.yf-popover-close').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          btn.closest('details.ds-dropdown')?.removeAttribute('open');
        });
      });

      const resendBtn = headerTarget.querySelector('#qa-resend-verify-btn');
      if (resendBtn) {
        resendBtn.onclick = async () => {
          resendBtn.disabled = true;
          const r = await api('/api/auth/resend-verification', { method: 'POST' });
          toast(r.message || r.error || 'Done', r.ok ? 'success' : 'error');
          setTimeout(() => { resendBtn.disabled = false; }, 10_000);
        };
      }

      const syncThemeUi = (activeTheme) => {
        const t = activeTheme || theme.getTheme();
        const dot = headerTarget.querySelector('#qa-theme-swatch');
        const lbl = headerTarget.querySelector('#qa-theme-active-label');
        if (dot) dot.style.background = t.accent;
        if (lbl) lbl.textContent = t.name;
        headerTarget.querySelectorAll('[data-pick-theme]').forEach((btn) => {
          btn.classList.toggle('yf-palette-active', btn.getAttribute('data-pick-theme') === t.id);
        });
      };
      syncThemeUi(theme.getTheme());
      theme.subscribe(syncThemeUi);
      headerTarget.querySelectorAll('[data-pick-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = theme.setTheme(btn.getAttribute('data-pick-theme'));
          sound.play('ui_confirm', { dedupeKey: `theme:${picked.id}`, cooldownMs: 120, forceRoomBypass: true });
        });
      });

      const syncSoundUi = () => {
        const s = sound.getSettings();
        const toggleBtn = headerTarget.querySelector('#qa-sound-toggle-btn');
        const badge = headerTarget.querySelector('#qa-sound-vol-badge');
        const pill = headerTarget.querySelector('#qa-sound-enabled-btn');
        const bgmBtn = headerTarget.querySelector('#qa-hdr-bgm-btn');
        const volLabel = headerTarget.querySelector('#qa-sound-vol-label');
        const volInput = headerTarget.querySelector('#qa-sound-volume');
        const pct = Math.round(s.volume * 100);
        if (toggleBtn) {
          toggleBtn.setAttribute('aria-pressed', String(!s.muted));
          const icon = toggleBtn.querySelector('.material-symbols-outlined');
          if (icon) icon.textContent = s.muted ? 'volume_off' : s.volume < 0.4 ? 'volume_down' : 'volume_up';
        }
        if (badge) badge.textContent = s.muted ? 'OFF' : `${pct}%`;
        if (pill) {
          pill.textContent = s.enabled ? 'ON' : 'OFF';
          pill.className = `rounded-full px-2.5 py-0.5 text-[11px] font-bold ${s.enabled ? 'bg-electric-lime text-dark-on-primary' : 'border border-coral/50 bg-coral/15 text-coral'}`;
        }
        if (bgmBtn) {
          bgmBtn.textContent = s.musicEnabled ? 'ON' : 'OFF';
          bgmBtn.className = `rounded-full px-2.5 py-0.5 text-[10px] font-bold ${s.musicEnabled ? 'bg-electric-lime text-dark-on-primary' : 'border border-dark-outline-variant text-dark-on-surface-variant'}`;
        }
        if (volLabel) volLabel.textContent = `${pct}%`;
        if (volInput && Number(volInput.value) !== pct) volInput.value = String(pct);
      };
      syncSoundUi();
      sound.subscribe(syncSoundUi);
      headerTarget.querySelector('#qa-sound-toggle-btn')?.addEventListener('click', () => {
        sound.toggleMute();
      });
      headerTarget.querySelector('#qa-sound-enabled-btn')?.addEventListener('click', () => {
        sound.setEnabled(!sound.getSettings().enabled);
      });
      headerTarget.querySelector('#qa-hdr-bgm-btn')?.addEventListener('click', () => {
        sound.setMusicEnabled(!sound.isMusicEnabled());
      });
      headerTarget.querySelector('#qa-sound-volume')?.addEventListener('input', (e) => {
        const val = Number(e.target.value) / 100;
        sound.setVolume(val);
        if (val > 0 && !sound.getSettings().enabled) {
          sound.setEnabled(true);
        } else if (val > 0) {
          sound.play('ui_confirm', { dedupeKey: 'vol_preview', cooldownMs: 180, forceRoomBypass: true });
        }
      });
      headerTarget.querySelector('#qa-sound-test-btn')?.addEventListener('click', () => {
        sound.unlock();
        sound.play('correct', { dedupeKey: `test:${Date.now()}`, cooldownMs: 0, forceRoomBypass: true });
      });
    }

    const footerTarget = document.getElementById('qa-footer');
    if (footerTarget) {
      footerTarget.innerHTML = `
        <footer class="yf-footer-root ${isStudio ? 'yf-footer-studio border-t border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant' : 'yf-footer text-dark-on-surface-variant'}">
          ${isStudio ? '' : '<div class="yf-footer-glow-1" aria-hidden="true"></div><div class="yf-footer-glow-2" aria-hidden="true"></div>'}
          <div class="yf-footer-inner">
            <div class="yf-footer-cta-card">
              <div>
                <h2 class="font-display text-title-lg sm:text-headline-md font-bold ${isStudio ? 'text-light-on-surface' : 'yf-footer-gradient-title'}">Ready for the Live Arena?</h2>
                <p class="mt-1 text-body-md opacity-85">Launch a real-time room in seconds — no mandatory signup, 4 competitive modes.</p>
              </div>
              <div class="flex flex-wrap items-center gap-3 shrink-0">
                <a href="/join" class="rounded-xl border ${isStudio ? 'border-light-outline-variant bg-light-surface text-light-on-surface' : 'border-dark-outline-variant bg-dark-surface-container text-warm-white hover:border-electric-lime'} px-5 py-2.5 text-label-lg font-semibold transition-all">Join by PIN</a>
                <a href="/host" class="rounded-xl bg-electric-lime px-6 py-2.5 text-label-lg font-bold text-dark-on-primary transition-all">Host a Room →</a>
              </div>
            </div>

            <div class="yf-footer-4col">
              <div class="space-y-3">
                <a href="/" class="inline-flex items-center gap-2.5 font-display text-title-lg font-bold uppercase tracking-widest ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">
                  <span class="yf-brand-emblem" style="width:48px;height:44px;"><img src="/images/stitch/andzee-header-logo.png?v=20261206g" alt="Andzee" style="width:100%;height:100%;object-fit:contain;" /></span>
                  Andzee
                </a>
                <p class="text-body-md leading-relaxed opacity-85">Open-source real-time multiplayer quiz platform engineered for low-latency classrooms, clubs, and live arenas.</p>
              </div>

              <div class="space-y-2.5">
                <h3 class="font-display text-label-md font-bold uppercase tracking-wider ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">Play &amp; Studio</h3>
                <ul class="space-y-2 text-body-md">
                  <li><a href="/join" class="yf-footer-link hover:text-warm-white">Join Room</a></li>
                  <li><a href="/host" class="yf-footer-link hover:text-warm-white">Host Arena</a></li>
                  <li><a href="/modes" class="yf-footer-link hover:text-warm-white">Game Modes</a></li>
                  <li><a href="/create" class="yf-footer-link hover:text-warm-white">Quiz Studio</a></li>
                </ul>
              </div>

              <div class="space-y-2.5">
                <h3 class="font-display text-label-md font-bold uppercase tracking-wider ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">Community</h3>
                <ul class="space-y-2 text-body-md">
                  <li><a href="/tournaments" class="yf-footer-link hover:text-warm-white">Tournaments</a></li>
                  <li><a href="/classrooms" class="yf-footer-link hover:text-warm-white">Classrooms</a></li>
                  <li><a href="/friends" class="yf-footer-link hover:text-warm-white">Friends &amp; Clans</a></li>
                  <li><a href="/profile" class="yf-footer-link hover:text-warm-white">Player Profile</a></li>
                </ul>
              </div>

              <div class="space-y-2.5">
                <h3 class="font-display text-label-md font-bold uppercase tracking-wider ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">Platform</h3>
                <ul class="space-y-2 text-body-md">
                  <li><a href="/about" class="yf-footer-link hover:text-warm-white">About</a></li>
                  <li><a href="/faq" class="yf-footer-link hover:text-warm-white">FAQ</a></li>
                  <li><a href="/privacy" class="yf-footer-link hover:text-warm-white">Privacy</a></li>
                  <li><a href="/terms" class="yf-footer-link hover:text-warm-white">Terms</a></li>
                </ul>
              </div>
            </div>

            <div class="yf-footer-bottom text-label-sm">
              <span>© ${new Date().getFullYear()} Andzee · Open-Source Live Multiplayer Trivia</span>
              <span class="inline-flex items-center gap-2 font-mono text-[11px] text-electric-lime">
                <span class="yf-dot-pulse bg-electric-lime"></span>
                Authoritative Real-Time Engine
              </span>
            </div>
          </div>
        </footer>
        <nav aria-label="Mobile quick navigation" class="yf-mobile-dock flex lg:hidden items-center justify-around px-2 py-2">
          <a href="/" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'home' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">home</span>Home</a>
          <a href="/join" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'join' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">sports_esports</span>Play</a>
          <a href="/discover" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'discover' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">explore</span>Discover</a>
          <a href="/practice" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'practice' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">school</span>Practice</a>
          <button type="button" id="qa-mob-sound-btn" aria-label="Toggle sound" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] text-dark-on-surface-variant"><span class="material-symbols-outlined text-[20px]">${sound.getSettings().muted ? 'volume_off' : 'volume_up'}</span>Sound</button>
          <a href="/settings" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'settings' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">tune</span>Settings</a>
        </nav>
      `;
      footerTarget.querySelector('#qa-mob-sound-btn')?.addEventListener('click', () => {
        const next = sound.toggleMute();
        const ico = footerTarget.querySelector('#qa-mob-sound-btn .material-symbols-outlined');
        if (ico) ico.textContent = next.muted ? 'volume_off' : 'volume_up';
      });
    }

    // Mount Youthfest 2026 scroll progress bar, ambient neon backdrop & scroll-reveal observer
    if (!document.getElementById('yf-scroll-progress')) {
      const bar = document.createElement('div');
      bar.id = 'yf-scroll-progress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.prepend(bar);
      const updateBar = () => {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.max(0, Math.min(1, window.scrollY / max));
        bar.style.transform = `scaleX(${pct})`;
      };
      window.addEventListener?.('scroll', updateBar, { passive: true });
      updateBar();
    }

    if (!document.getElementById('yf-scroll-top-btn')) {
      const topBtn = document.createElement('button');
      topBtn.id = 'yf-scroll-top-btn';
      topBtn.type = 'button';
      topBtn.setAttribute('aria-label', 'Scroll to top');
      topBtn.title = 'Back to top';
      topBtn.innerHTML = '<span class="material-symbols-outlined text-[20px]">arrow_upward</span>';
      topBtn.onclick = () => window.scrollTo?.({ top: 0, behavior: 'smooth' });
      document.body.appendChild(topBtn);
      const toggleTop = () => topBtn.classList.toggle('yf-visible', (window.scrollY || 0) > 320);
      window.addEventListener?.('scroll', toggleTop, { passive: true });
      toggleTop();
    }
    if (!isStudio && !document.getElementById('yf-ambient-bg')) {
      const amb = document.createElement('div');
      amb.id = 'yf-ambient-bg';
      amb.setAttribute('aria-hidden', 'true');
      amb.innerHTML = '<div class="yf-orb-1"></div><div class="yf-orb-2"></div>';
      document.body.prepend(amb);
    }
    if (typeof IntersectionObserver === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const targets = document.querySelectorAll('#main-content > section, #main-content > div > section');
      if (targets.length > 1) {
        const ioObs = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('yf-in-view');
              ioObs.unobserve(entry.target);
            }
          });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
        targets.forEach((el, idx) => {
          if (idx === 0) return; // keep hero immediately visible
          el.classList.add('yf-reveal');
          ioObs.observe(el);
        });
      }
    }

    updateChromeUser();
    loadUser();
  }

  window.QA = {
    STITCH_AVATARS,
    FRAME_COLORS,
    MODE_META,
    esc,
    safeUrl,
    getAvatarById,
    renderAvatarHtml,
    api,
    toast,
    theme,
    sound,
    soundCue,
    trackEvent,
    loadUser,
    ensureGuestSession,
    onAuthReady,
    openAvatarStudio,
    openOnboardingModal,
    mountChrome,
    getState: () => STATE,
  };
})();
