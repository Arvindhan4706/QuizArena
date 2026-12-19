/**
 * Andzee Stitch Kahoot-Style Frontend Wiring
 * Connects Stitch-designed HTML screens to live Andzee APIs and Socket.IO.
 * Zero localStorage usage: auth uses HttpOnly session cookies, active match tokens use sessionStorage.
 */
(function () {
  'use strict';

  const AVATAR_GALLERY = [
    { id: 'kaelen', label: 'Kaelen', src: '/images/stitch/avatars/kaelen.jpg' },
    { id: 'ananya', label: 'Ananya', src: '/images/stitch/avatars/ananya.jpg' },
    { id: 'dev', label: 'Dev', src: '/images/stitch/avatars/dev.jpg' },
    { id: 'freya', label: 'Freya', src: '/images/stitch/avatars/freya.jpg' },
    { id: 'mateo', label: 'Mateo', src: '/images/stitch/avatars/mateo.jpg' },
    { id: 'sora', label: 'Sora', src: '/images/stitch/avatars/sora.jpg' },
    { id: 'jules', label: 'Jules', src: '/images/stitch/avatars/jules.jpg' },
    { id: 'ren', label: 'Ren', src: '/images/stitch/avatars/ren.jpg' },
    { id: 'valeria', label: 'Valeria', src: '/images/stitch/avatars/valeria.jpg' },
    { id: 'aurelius', label: 'Aurelius', src: '/images/stitch/avatars/aurelius.jpg' },
    { id: 'dr-evelyn', label: 'Dr. Evelyn', src: '/images/stitch/avatars/dr-evelyn.jpg' },
    { id: 'tariq', label: 'Tariq', src: '/images/stitch/avatars/tariq.svg' },
  ];

  const AVATAR_FILE_MAP = {
    kaelen: '/images/stitch/avatars/kaelen.jpg',
    ananya: '/images/stitch/avatars/ananya.jpg',
    dev: '/images/stitch/avatars/dev.jpg',
    freya: '/images/stitch/avatars/freya.jpg',
    mateo: '/images/stitch/avatars/mateo.jpg',
    sora: '/images/stitch/avatars/sora.jpg',
    jules: '/images/stitch/avatars/jules.jpg',
    ren: '/images/stitch/avatars/ren.jpg',
    valeria: '/images/stitch/avatars/valeria.jpg',
    aurelius: '/images/stitch/avatars/aurelius.jpg',
    'dr-evelyn': '/images/stitch/avatars/dr-evelyn.jpg',
    tariq: '/images/stitch/avatars/tariq.svg',
    fox: '/images/stitch/avatars/kaelen.jpg',
    panda: '/images/stitch/avatars/ananya.jpg',
    frog: '/images/stitch/avatars/dev.jpg',
    lion: '/images/stitch/avatars/aurelius.jpg',
    tiger: '/images/stitch/avatars/mateo.jpg',
    octo: '/images/stitch/avatars/sora.jpg',
    uni: '/images/stitch/avatars/freya.jpg',
    peng: '/images/stitch/avatars/jules.jpg',
    astro: '/images/stitch/avatars/ren.jpg',
    robot: '/images/stitch/avatars/valeria.jpg',
    cat: '/images/stitch/avatars/sora.jpg',
    dino: '/images/stitch/avatars/dev.jpg',
    crown: '/images/stitch/avatars/aurelius.jpg',
  };

  const MODE_META = {
    speed: { label: 'Speed Rush', subtitle: 'Fast-Paced', badgeClass: 'mode-red', icon: 'change_history' },
    mystery: { label: 'Mystery Quest', subtitle: 'Adventure', badgeClass: 'mode-blue', icon: 'diamond' },
    survival: { label: 'Survival Arena', subtitle: 'Elimination', badgeClass: 'mode-yellow', icon: 'circle' },
    team: { label: 'Team Clash', subtitle: 'Squads', badgeClass: 'mode-green', icon: 'square' },
  };

  function qs(sel, root = document) {
    return root.querySelector(sel);
  }
  function qsa(sel, root = document) {
    return Array.from(root.querySelectorAll(sel));
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getAvatarUrl(key) {
    if (!key) return '/images/stitch/avatars/kaelen.jpg';
    const clean = String(key).trim();
    if (/^(\/|https?:\/\/|data:image\/)/i.test(clean)) return clean;
    if (AVATAR_FILE_MAP[clean]) return AVATAR_FILE_MAP[clean];
    const hash = Array.from(clean).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return AVATAR_GALLERY[hash % AVATAR_GALLERY.length].src;
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.headers || {}),
      },
      ...opts,
    });
    const data = await res.json().catch(() => ({ ok: false, error: `Request failed (${res.status})` }));
    if (!res.ok && data.ok === undefined) data.ok = false;
    return { status: res.status, data };
  }

  let cachedMe = null;
  async function getMe(force = false) {
    if (cachedMe && !force) return cachedMe;
    const { data } = await apiJson('/api/auth/me?optional=1', { method: 'GET' });
    cachedMe = data && data.user ? data : { ok: true, user: null, stats: null };
    return cachedMe;
  }

  async function ensureGuestOrUser(nickname, avatar) {
    const me = await getMe(true);
    if (me?.user) return me.user;
    const { data } = await apiJson('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ nickname: nickname || 'Player', avatar: avatar || 'fox' }),
    });
    if (data?.ok && data.user) {
      cachedMe = { ok: true, user: data.user, stats: null };
      return data.user;
    }
    throw new Error(data?.error || 'Could not initialize guest session.');
  }

  function showToast(msg, isError = false) {
    const existingToast = qs('#toast');
    const existingMsg = qs('#toast-message');
    if (existingToast && existingMsg) {
      existingMsg.textContent = msg;
      existingToast.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
      if (isError) {
        existingToast.classList.add('bg-error', 'text-on-error');
      } else {
        existingToast.classList.remove('bg-error', 'text-on-error');
      }
      clearTimeout(existingToast._hideTimer);
      existingToast._hideTimer = setTimeout(() => {
        existingToast.classList.add('hidden');
      }, 3600);
      return;
    }
    let bar = qs('#stitch-global-toast');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'stitch-global-toast';
      bar.setAttribute('role', 'status');
      bar.className =
        'fixed bottom-5 right-5 z-50 px-5 py-3 rounded-xl shadow-xl font-label-md text-sm transition-all flex items-center gap-2 max-w-sm';
      document.body.appendChild(bar);
    }
    bar.style.backgroundColor = isError ? '#ba1a1a' : '#2e006a';
    bar.style.color = '#ffffff';
    bar.textContent = msg;
    bar.style.display = 'flex';
    clearTimeout(bar._timer);
    bar._timer = setTimeout(() => {
      bar.style.display = 'none';
    }, 3800);
  }

  function waitForSocketIo(timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (typeof window.io === 'function') return resolve(window.io);
      if (!document.querySelector('script[src*="/socket.io/socket.io.js"]')) {
        const s = document.createElement('script');
        s.src = '/socket.io/socket.io.js';
        s.async = true;
        document.head.appendChild(s);
      }
      const start = Date.now();
      const iv = setInterval(() => {
        if (typeof window.io === 'function') {
          clearInterval(iv);
          resolve(window.io);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(iv);
          reject(new Error('Realtime connection failed to load. Please refresh and try again.'));
        }
      }, 50);
    });
  }

  async function connectSocket() {
    const ioFn = await waitForSocketIo();
    if (window.__andzeeSocket?.connected) {
      return window.__andzeeSocket;
    }
    try { window.__andzeeSocket?.disconnect?.(); } catch {}
    const socket = ioFn({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
    window.__andzeeSocket = socket;
    return await new Promise((resolve, reject) => {
      if (socket.connected) return resolve(socket);
      const timer = setTimeout(() => {
        try { socket.disconnect(); } catch {}
        reject(new Error('Timed out connecting to game server.'));
      }, 8000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
        try { socket.disconnect(); } catch {}
        reject(new Error(err?.message || 'Could not connect to game server.'));
      });
    });
  }

  function emitAck(socket, event, payload) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server took too long to respond.')), 10000);
      socket.emit(event, payload, (res) => {
        clearTimeout(timer);
        resolve(res || { ok: false, error: 'Empty response from server.' });
      });
    });
  }

  function getPathPage() {
    const p = window.location.pathname.replace(/\/+$/, '') || '/';
    if (p.startsWith('/room/') || p === '/room' || p === '/room.html') return 'room';
    if (p.startsWith('/challenge/') || p === '/challenge' || p === '/challenge.html') return 'challenge';
    if (p.startsWith('/history/') || p === '/history' || p === '/history.html') return 'profile';
    const clean = p.replace(/^\//, '').replace(/\.html$/, '');
    return clean || 'index';
  }

  function applySavedSettings() {
    try {
      const raw = sessionStorage.getItem('andzee_settings');
      if (!raw) return;
      const s = JSON.parse(raw);
      document.documentElement.classList.toggle('high-contrast', Boolean(s.highContrast));
      document.documentElement.classList.toggle('reduced-motion', Boolean(s.reducedMotion));
    } catch {
      // Ignore malformed settings
    }
  }

  function animateBackdropShapes() {
    const floatClasses = ['kahoot-float-a', 'kahoot-float-b', 'kahoot-float-c'];
    let idx = 0;
    qsa('[aria-hidden="true"] > div, [aria-hidden="true"] > svg').forEach((el) => {
      el.classList.add(floatClasses[idx % floatClasses.length]);
      el.style.animationDelay = `${(idx % 5) * -1.4}s`;
      idx++;
    });
  }

  function animateEntrance(selector, staggerMs = 55) {
    qsa(selector).forEach((el, i) => {
      el.classList.add('kahoot-pop-in');
      el.style.animationDelay = `${Math.min(i, 10) * staggerMs}ms`;
    });
  }

  function shakeEl(el) {
    if (!el) return;
    el.classList.remove('kahoot-shake');
    void el.offsetWidth;
    el.classList.add('kahoot-shake');
  }

  function launchConfetti(count = 50) {
    if (document.documentElement.classList.contains('reduced-motion')) return;
    const layer = document.createElement('div');
    layer.className = 'kahoot-confetti-layer';
    const colors = ['#FF3355', '#1368CE', '#FFA602', '#26890C', '#6f30dc', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'kahoot-confetti-piece';
      p.style.left = `${Math.random() * 100}%`;
      p.style.backgroundColor = colors[i % colors.length];
      p.style.setProperty('--cx', `${(Math.random() - 0.5) * 180}px`);
      p.style.setProperty('--dur', `${1.9 + Math.random() * 1.4}s`);
      p.style.setProperty('--delay', `${Math.random() * 0.45}s`);
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3800);
  }

  let audioCtx = null;
  let masterGain = null;
  let lobbyTimer = null;
  let lobbyStep = 0;
  let questionTimer = null;
  let questionStep = 0;

  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.ratio.value = 3;
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 1.55;
      masterGain.connect(comp);
      comp.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function getAudioPrefs() {
    try {
      const raw = sessionStorage.getItem('andzee_settings');
      const parsed = raw ? JSON.parse(raw) : {};
      return { sfx: parsed.sfx ?? 100, music: parsed.music ?? 100 };
    } catch {
      return { sfx: 100, music: 100 };
    }
  }

  function toneAt(freq, start, dur, type = 'triangle', vol = 0.24, glideTo = null) {
    const ctx = ensureAudio();
    if (!ctx || !masterGain || !freq) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  function playTone(kind) {
    try {
      const prefs = getAudioPrefs();
      if (prefs.sfx === 0) return;
      const ctx = ensureAudio();
      if (!ctx) return;
      const mult = Math.max(0.3, (prefs.sfx ?? 100) / 100);
      const seq = {
        pop: [[540, 0.07, 0.4, 'triangle']],
        join: [[523.25, 0.08, 0.46, 'triangle'], [783.99, 0.09, 0.48, 'triangle'], [1046.5, 0.14, 0.46, 'triangle']],
        leave: [[587.33, 0.08, 0.4, 'triangle'], [440, 0.09, 0.4, 'triangle'], [329.63, 0.16, 0.38, 'triangle']],
        next: [[523.25, 0.08, 0.42, 'square'], [659.25, 0.08, 0.42, 'square'], [783.99, 0.14, 0.46, 'triangle']],
        tick: [[1050, 0.04, 0.28, 'square']],
        urgentTick: [[1320, 0.045, 0.4, 'square'], [980, 0.045, 0.35, 'square']],
        lock: [[440, 0.07, 0.42, 'triangle'], [659.25, 0.1, 0.48, 'triangle']],
        correct: [[523.25, 0.08, 0.48, 'triangle'], [659.25, 0.09, 0.48, 'triangle'], [783.99, 0.1, 0.5, 'triangle'], [1046.5, 0.22, 0.54, 'triangle']],
        wrong: [[340, 0.14, 0.42, 'sawtooth'], [220, 0.26, 0.46, 'sawtooth']],
        podium: [[392, 0.1, 0.46, 'triangle'], [523.25, 0.1, 0.48, 'triangle'], [659.25, 0.12, 0.5, 'triangle'], [783.99, 0.14, 0.52, 'triangle'], [1046.5, 0.32, 0.56, 'triangle']],
      }[kind] || [[480, 0.07, 0.38, 'triangle']];
      let t = ctx.currentTime + 0.01;
      seq.forEach(([freq, dur, v, wave]) => {
        toneAt(freq, t, dur, wave || 'triangle', v * mult);
        t += dur * 0.85;
      });
    } catch {
      // Audio is optional
    }
  }

  const NOTES = {
    C3: 130.81, F3: 174.61, G3: 196.0, A3: 220.0,
    C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.0, A4: 440.0,
    C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0,
  };
  const LOBBY_MELODY = [
    'E5', null, 'G5', 'E5', 'D5', null, 'C5', null, 'D5', 'E5', null, 'G4', 'A4', null, 'C5', null,
    'E5', null, 'G5', 'A5', 'G5', null, 'E5', null, 'D5', 'C5', null, 'D5', 'E5', null, null, null,
  ];
  const LOBBY_BASS = ['C3', 'C3', 'A3', 'A3', 'F3', 'F3', 'G3', 'G3'];
  const Q_GROOVE = ['C4', 'G4', 'A4', 'G4', 'C4', 'E4', 'G4', 'E4'];

  const lobbyMusic = {
    isPlaying() { return lobbyTimer !== null; },
    start() {
      const prefs = getAudioPrefs();
      if (lobbyTimer !== null || prefs.sfx === 0 || prefs.music === 0) return;
      const ctx = ensureAudio();
      if (!ctx) return;
      const gainScale = Math.max(0.35, (prefs.music ?? 85) / 100);
      lobbyStep = 0;
      const stepDur = 0.16;
      let nextTime = ctx.currentTime + 0.04;
      lobbyTimer = window.setInterval(() => {
        const p = getAudioPrefs();
        if (p.sfx === 0 || p.music === 0) { lobbyMusic.stop(); return; }
        const c = ensureAudio();
        if (!c || c.state !== 'running') return;
        while (nextTime < c.currentTime + 0.28) {
          const m = LOBBY_MELODY[lobbyStep % LOBBY_MELODY.length];
          if (m) toneAt(NOTES[m], nextTime, 0.14, 'triangle', 0.34 * gainScale);
          if (lobbyStep % 4 === 0) {
            const b = LOBBY_BASS[Math.floor(lobbyStep / 4) % LOBBY_BASS.length];
            toneAt(NOTES[b], nextTime, 0.26, 'sine', 0.42 * gainScale);
          }
          lobbyStep += 1;
          nextTime += stepDur;
        }
      }, 90);
    },
    stop() {
      if (lobbyTimer !== null) {
        window.clearInterval(lobbyTimer);
        lobbyTimer = null;
      }
    },
  };

  const questionMusic = {
    isPlaying() { return questionTimer !== null; },
    start() {
      const prefs = getAudioPrefs();
      if (questionTimer !== null || prefs.sfx === 0 || prefs.music === 0) return;
      const ctx = ensureAudio();
      if (!ctx) return;
      const gainScale = Math.max(0.35, (prefs.music ?? 85) / 100);
      questionStep = 0;
      const stepDur = 0.34;
      let nextTime = ctx.currentTime + 0.04;
      questionTimer = window.setInterval(() => {
        const p = getAudioPrefs();
        if (p.sfx === 0 || p.music === 0) { questionMusic.stop(); return; }
        const c = ensureAudio();
        if (!c || c.state !== 'running') return;
        while (nextTime < c.currentTime + 0.4) {
          const n = Q_GROOVE[questionStep % Q_GROOVE.length];
          if (n) toneAt(NOTES[n], nextTime, 0.22, 'triangle', 0.28 * gainScale);
          if (questionStep % 2 === 0) toneAt(NOTES.C3, nextTime, 0.24, 'sine', 0.34 * gainScale);
          questionStep += 1;
          nextTime += stepDur;
        }
      }, 120);
    },
    stop() {
      if (questionTimer !== null) {
        window.clearInterval(questionTimer);
        questionTimer = null;
      }
    },
  };

  // Unlock browser AudioContext smoothly on first tap/click
  document.addEventListener('pointerdown', () => { ensureAudio(); }, { passive: true });

  async function hydrateTopbar() {
    const mobileBtn = qs('#mobile-nav-btn');
    const mobileDrawer = qs('#mobile-drawer');
    if (mobileBtn && mobileDrawer && !mobileBtn.dataset.qaBound) {
      mobileBtn.dataset.qaBound = '1';
      mobileBtn.addEventListener('click', () => {
        const open = !mobileDrawer.classList.contains('hidden');
        mobileDrawer.classList.toggle('hidden', open);
        mobileBtn.setAttribute('aria-expanded', String(!open));
      });
    }

    const exploreBtn = qs('#explore-menu-btn');
    const exploreMenu = qs('#explore-menu');
    if (exploreBtn && exploreMenu && !exploreBtn.dataset.qaBound) {
      exploreBtn.dataset.qaBound = '1';
      exploreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !exploreMenu.classList.contains('hidden');
        exploreMenu.classList.toggle('hidden', open);
        exploreBtn.setAttribute('aria-expanded', String(!open));
      });
      document.addEventListener('click', () => {
        exploreMenu.classList.add('hidden');
        exploreBtn.setAttribute('aria-expanded', 'false');
      });
    }

    const me = await getMe(false).catch(() => ({ user: null }));
    const user = me?.user;

    const navAuth = qs('#nav-auth-slot');
    const mobAuth = qs('#mobile-auth-link');
    if (navAuth) {
      if (user) {
        navAuth.href = '/profile';
        navAuth.innerHTML = `<img src="${escHtml(getAvatarUrl(user.avatar))}" alt="" class="h-7 w-7 rounded-full object-cover ring-2 ring-k-purple/30 shrink-0"/><span class="max-w-[110px] truncate">${escHtml(user.name || user.nickname || 'Player')}</span>`;
      } else {
        navAuth.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        navAuth.innerHTML = '<span class="text-k-purple font-extrabold">Sign in</span>';
      }
    }
    if (mobAuth) {
      if (user) {
        mobAuth.href = '/profile';
        mobAuth.textContent = `${user.name || 'Player'} (Profile)`;
      } else {
        mobAuth.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        mobAuth.textContent = 'Sign in / Register';
      }
    }

    const soundBtn = qs('#audio-toggle-btn') || qs('#sound-toggle-btn');
    if (soundBtn) {
      const getMuted = () => getAudioPrefs().sfx === 0;
      const syncSoundUi = (muted) => {
        soundBtn.setAttribute('aria-pressed', String(muted));
        soundBtn.style.opacity = muted ? '0.45' : '1';
        soundBtn.title = muted ? 'Unmute audio' : 'Mute audio';
      };
      syncSoundUi(getMuted());
      if (!soundBtn.dataset.qaBound) {
        soundBtn.dataset.qaBound = '1';
        soundBtn.addEventListener('click', () => {
          const s = getAudioPrefs();
          const nextMuted = s.sfx !== 0;
          s.sfx = nextMuted ? 0 : 100;
          sessionStorage.setItem('andzee_settings', JSON.stringify(s));
          syncSoundUi(nextMuted);
          if (nextMuted) lobbyMusic.stop();
          else playTone('pop');
        });
      }
    }
  }

  /* ==================== PAGE: INDEX ==================== */
  function initIndex() {
    const form = qs('#pin-form');
    const input = qs('#game-pin');
    const feedback = qs('#pin-feedback');

      if (form && input) {
      input.addEventListener('input', () => {
        input.value = input.value.replace(/\D/g, '').slice(0, 4);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = input.value.trim().replace(/\D/g, '');
        if (!/^\d{4}$/.test(code)) {
          if (feedback) {
            feedback.textContent = 'Enter a valid 4-digit Game PIN (e.g., 4821).';
            feedback.classList.remove('hidden');
            feedback.style.color = '#e21b3c';
          }
          shakeEl(form);
          playTone('wrong');
          input.focus();
          return;
        }
        playTone('pop');
        window.location.href = `/join?code=${encodeURIComponent(code)}`;
      });
    }

    qsa('button').forEach((btn) => {
      const txt = btn.textContent.trim();
      if (txt.includes('Host a Live Quiz')) {
        btn.addEventListener('click', () => {
          window.location.href = '/host';
        });
      } else if (txt.includes('Speed Rush')) {
        btn.addEventListener('click', () => { window.location.href = '/host?mode=speed'; });
      } else if (txt.includes('Mystery Quest')) {
        btn.addEventListener('click', () => { window.location.href = '/host?mode=mystery'; });
      } else if (txt.includes('Survival Arena')) {
        btn.addEventListener('click', () => { window.location.href = '/host?mode=survival'; });
      } else if (txt.includes('Team Clash')) {
        btn.addEventListener('click', () => { window.location.href = '/host?mode=team'; });
      }
    });

    const heroTimer = qs('#preview-hero-timer');
    if (heroTimer) {
      let sec = 12;
      setInterval(() => {
        sec = sec <= 1 ? 12 : sec - 1;
        heroTimer.textContent = String(sec);
      }, 1000);
    }

    const rankingsEl = qs('#weekly-rankings-list');
    if (rankingsEl) {
      apiJson('/api/leaderboard?limit=5', { method: 'GET' })
        .then(({ data }) => {
          const rows = Array.isArray(data?.leaderboard) ? data.leaderboard : Array.isArray(data?.players) ? data.players : [];
          if (rows.length === 0) return;
          const badges = ['bg-k-gold text-k-ink', 'bg-k-silver text-k-ink', 'bg-k-bronze text-white'];
          rankingsEl.innerHTML = rows.slice(0, 5).map((r, i) => `
            <li class="flex items-center gap-3 rounded-md bg-k-gray px-3 py-2.5 kahoot-pop-in" style="animation-delay:${i * 55}ms">
              <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${badges[i] || 'bg-white text-k-ink'} text-sm font-black">${i + 1}</span>
              <img src="${escHtml(getAvatarUrl(r.avatar))}" alt="" class="h-8 w-8 rounded-full object-cover shadow-sm shrink-0"/>
              <span class="flex-1 truncate font-extrabold">${escHtml(r.name || r.nickname || 'Player')}</span>
              <span class="font-black tabular-nums">${Number(r.totalPoints || r.xp || r.score || 0).toLocaleString()}</span>
            </li>`).join('');
        })
        .catch(() => {});
    }
  }

  function getDeviceId() {
    try {
      let id = sessionStorage.getItem('qa_device_id');
      if (!id) {
        id = (window.crypto?.randomUUID ? window.crypto.randomUUID() : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
        sessionStorage.setItem('qa_device_id', id);
      }
      return id;
    } catch {
      return `dev-${Date.now()}`;
    }
  }

  function getYoutubeEmbed(url) {
    const s = String(url || '').trim();
    const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
  }

  function renderMediaHtml(url, mediaType, imgCls = 'max-h-28 sm:max-h-60 rounded-lg object-contain card-shadow') {
    const clean = String(url || '').trim();
    if (!clean) return '';
    const yt = getYoutubeEmbed(clean);
    if (mediaType === 'video' || yt || /\.(mp4|webm|ogg)(\?|$)/i.test(clean)) {
      if (yt) {
        return `<iframe src="${escHtml(yt)}" title="Question video" allowfullscreen class="w-full max-w-md aspect-video rounded-lg shadow border-0"></iframe>`;
      }
      return `<video src="${escHtml(clean)}" controls class="w-full max-w-md max-h-56 rounded-lg shadow bg-black" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');"></video><span class="hidden rounded bg-k-gray px-3 py-1.5 text-xs font-bold text-k-ink/60">Video unavailable</span>`;
    }
    return `<img src="${escHtml(clean)}" alt="Question visual" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden');" class="${imgCls}"/><span class="hidden rounded bg-k-gray px-3 py-1.5 text-xs font-bold text-k-ink/60">Image unavailable</span>`;
  }

  const SAFE_ADJ = ['Bright', 'Calm', 'Clever', 'Swift', 'Bold', 'Sunny', 'Noble', 'Keen', 'Brave', 'Happy'];
  const SAFE_NOUN = ['Falcon', 'Lotus', 'Tiger', 'Spark', 'Comet', 'Panda', 'Robin', 'Cedar', 'Coral', 'Quill'];
  function generateSafeName() {
    const a = SAFE_ADJ[Math.floor(Math.random() * SAFE_ADJ.length)];
    const n = SAFE_NOUN[Math.floor(Math.random() * SAFE_NOUN.length)];
    const num = Math.floor(10 + Math.random() * 89);
    return `${a}${n}${num}`;
  }

  /* ==================== PAGE: JOIN ==================== */
  async function initJoin() {
    const form = qs('#join-form');
    const codeInput = qs('#join-code') || qs('#game-pin');
    const nickInput = qs('#join-nick') || qs('#nickname');
    qs('#join-random-name')?.addEventListener('click', () => {
      if (nickInput) {
        nickInput.value = generateSafeName();
        playTone('pop');
      }
    });
    const statusEl = qs('#join-error') || qs('#status-msg');
    const enterBtn = qs('#join-submit-btn') || qs('#enter-btn');
    const avatarsWrap = qs('#join-avatars');
    if (avatarsWrap && avatarsWrap.children.length === 0) {
      avatarsWrap.innerHTML = AVATAR_GALLERY.map((av, i) => `
        <button type="button" data-avatar="${av.id}" aria-pressed="${i === 0 ? 'true' : 'false'}" title="${escHtml(av.label)}"
          class="avatar-pill relative h-11 w-11 shrink-0 rounded-full overflow-hidden border-2 cursor-pointer transition ${i === 0 ? 'border-k-purple ring-4 ring-k-purple/30 scale-105' : 'border-black/15 hover:border-k-purple'}">
          <img src="${escHtml(av.src)}" alt="${escHtml(av.label)}" class="h-full w-full object-cover"/>
        </button>`).join('');
    }
    const avatarBtns = qsa('.avatar-pill', avatarsWrap || document);
    const params = new URLSearchParams(window.location.search);

    let selectedAvatar = 'kaelen';
    const markAvatar = (btn) => {
      if (!btn) return;
      avatarBtns.forEach((b) => {
        b.classList.remove('ring-4', 'ring-k-purple/30', 'border-k-purple', 'scale-105');
        b.classList.add('border-black/15');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.remove('border-black/15');
      btn.classList.add('ring-4', 'ring-k-purple/30', 'border-k-purple', 'scale-105');
      btn.setAttribute('aria-pressed', 'true');
      selectedAvatar = (btn.dataset.avatar || 'kaelen').slice(0, 20);
    };
    if (avatarBtns.length > 0) {
      markAvatar(avatarBtns[0]);
      avatarBtns.forEach((btn) => btn.addEventListener('click', () => { playTone('pop'); markAvatar(btn); }));
    }

    if (codeInput) {
      codeInput.addEventListener('input', () => {
        codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 4);
      });
      if (params.get('code')) {
        codeInput.value = params.get('code').replace(/\D/g, '').slice(0, 4);
      }
    }

    const me = await getMe(false).catch(() => ({ user: null }));
    if (me?.user) {
      if (nickInput && !nickInput.value) nickInput.value = (me.user.name || me.user.nickname || '').slice(0, 20);
      if (me.user.avatar) {
        const matchBtn = avatarBtns.find((b) => b.dataset.avatar === me.user.avatar);
        if (matchBtn) markAvatar(matchBtn);
      }
    }

    const setStatus = (msg, isError = false) => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.classList.remove('hidden');
      statusEl.style.color = isError ? '#e21b3c' : '#46178f';
    };

    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = (codeInput?.value || '').trim().replace(/\D/g, '');
      const nickname = (nickInput?.value || '').trim();

      if (!/^\d{4}$/.test(code)) {
        setStatus('Please enter a valid 4-digit Game PIN (0–9).', true);
        shakeEl(form);
        codeInput?.focus();
        return;
      }
      if (nickname.length < 2 || nickname.length > 20) {
        setStatus('Name must be 2 to 20 characters.', true);
        nickInput?.focus();
        return;
      }

      const prevHtml = enterBtn ? enterBtn.innerHTML : '';
      if (enterBtn) {
        enterBtn.disabled = true;
        enterBtn.textContent = 'Joining Arena...';
      }

      try {
        const activeUser = await ensureGuestOrUser(nickname, selectedAvatar);
        if (activeUser && activeUser.avatar !== selectedAvatar) {
          apiJson('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ name: nickname, nickname, avatar: selectedAvatar }) }).catch(() => {});
        }
        const socket = await connectSocket();
        const res = await emitAck(socket, 'player:join', {
          code,
          nickname,
          avatar: selectedAvatar,
          deviceId: getDeviceId(),
        });
        if (!res?.ok) {
          throw new Error(res?.error || 'Could not join room.');
        }
          sessionStorage.setItem(
            `qa_player_${code}`,
            JSON.stringify({
              code,
              playerId: res.playerId || res.participantId,
              token: res.token || res.playerToken,
              nickname: res.nickname || nickname,
              avatar: selectedAvatar,
            })
          );
          playTone('join');
          setStatus('Joined! Entering live arena...');
          window.location.href = `/room/${code}?role=player`;
      } catch (err) {
        setStatus(err.message || 'Could not join room.', true);
        if (enterBtn) {
          enterBtn.disabled = false;
          enterBtn.innerHTML = prevHtml;
        }
      }
    });
  }

  /* ==================== PAGE: HOST ==================== */
  async function initHost() {
    const params = new URLSearchParams(window.location.search);
    const quizListEl = qs('#quiz-list');
    const searchInput = qs('#quiz-search');
    const modeCards = qsa('#mode-grid [data-mode], #mode-grid [data-mode-card]');
    const maxPlayerBtns = qsa('#max-players-group button');
    const launchBtn = qs('#launch-room-btn') || qsa('button').find((b) => /launch live room/i.test(b.textContent));

    let quizzes = [];
    let selectedQuizId = params.get('quiz') || params.get('quizId') || null;
    const modeMap = ['speed', 'mystery', 'survival', 'team'];
    let selectedMode = modeMap.includes(params.get('mode')) ? params.get('mode') : 'speed';
    let selectedMaxPlayers = 50;
    let selectedDisplayMode = 'smartboard_only';
    let selectedProgMode = 'manual';
    let selectedSmartBoard = true;

    const DISPLAY_LABELS = {
      smartboard_only: 'Smartboard Question Mode',
      player_and_smartboard: 'Player Question Mode',
      smartboard_question_private_options: 'Smartboard Q + Private Options',
    };

    function syncHostReview() {
      const revDisp = qs('#review-display') || qs('[data-rev-display]');
      const revProg = qs('#review-progression') || qs('[data-rev-prog]');
      const revSb = qs('#review-smartboard') || qs('[data-rev-sb]');
      const revQuiz = qs('#launch-quiz-title');
      if (revDisp) revDisp.textContent = DISPLAY_LABELS[selectedDisplayMode] || selectedDisplayMode;
      if (revProg) revProg.textContent = selectedProgMode === 'auto' ? 'Auto Next (5s)' : 'Manual Next';
      if (revSb) {
        revSb.textContent = selectedSmartBoard ? 'ON' : 'OFF';
        revSb.style.color = selectedSmartBoard ? '#66bf39' : '#e21b3c';
      }
      if (revQuiz && selectedQuizId) {
        const found = quizzes.find((q) => q.id === selectedQuizId);
        if (found) revQuiz.textContent = found.title;
      }
    }

    const displayBtns = qsa('[data-display-mode]');
    displayBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDisplayMode = btn.dataset.displayMode || 'smartboard_only';
        displayBtns.forEach((b) => {
          const on = b === btn;
          b.setAttribute('aria-pressed', String(on));
          b.classList.toggle('border-k-purple', on);
          b.classList.toggle('bg-k-lilac/60', on);
          b.classList.toggle('border-black/10', !on);
          b.classList.toggle('bg-white', !on);
        });
        playTone('pop');
        syncHostReview();
      });
    });

    const progBtns = qsa('[data-progression], #progression-mode-group [data-prog]');
    progBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedProgMode = (btn.dataset.progression || btn.dataset.prog) === 'auto' ? 'auto' : 'manual';
        progBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle('bg-k-purple', on);
          b.classList.toggle('text-white', on);
          b.classList.toggle('text-k-ink/60', !on);
        });
        playTone('pop');
        syncHostReview();
      });
    });

    const sbChk = qs('#host-smartboard-chk');
    if (sbChk) {
      selectedSmartBoard = Boolean(sbChk.checked);
      sbChk.addEventListener('change', () => {
        selectedSmartBoard = Boolean(sbChk.checked);
        playTone('pop');
        syncHostReview();
      });
    }
    const sbToggleBtn = qs('#host-smartboard-toggle');
    if (sbToggleBtn) {
      sbToggleBtn.addEventListener('click', () => {
        selectedSmartBoard = !selectedSmartBoard;
        sbToggleBtn.setAttribute('aria-pressed', String(selectedSmartBoard));
        sbToggleBtn.textContent = `Smartboard: ${selectedSmartBoard ? 'ON' : 'OFF'}`;
        playTone('pop');
        syncHostReview();
      });
    }
    syncHostReview();

    function highlightMode(mode) {
      selectedMode = mode;
      modeCards.forEach((card, idx) => {
        const cardMode = card.dataset.mode || modeMap[idx] || 'speed';
        const active = cardMode === mode;
        card.setAttribute('aria-pressed', String(active));
        card.classList.toggle('ring-4', active);
        card.classList.toggle('ring-k-purple', active);
        card.classList.toggle('ring-offset-2', active);
        card.classList.toggle('opacity-80', !active);
      });
    }
    highlightMode(selectedMode);
    modeCards.forEach((card, idx) => {
      card.addEventListener('click', () => {
        playTone('pop');
        highlightMode(card.dataset.mode || modeMap[idx] || 'speed');
      });
    });

    if (maxPlayerBtns.length > 0) {
      const parseCap = (txt) => (txt.toLowerCase().includes('unlimited') ? 500 : parseInt(txt, 10) || 50);
      const selectCapBtn = (btn) => {
        maxPlayerBtns.forEach((b) => {
          b.classList.remove('bg-[#46178F]', 'text-white');
          b.classList.add('bg-[#F8F8FB]');
        });
        btn.classList.add('bg-[#46178F]', 'text-white');
        btn.classList.remove('bg-[#F8F8FB]');
        selectedMaxPlayers = parseCap(btn.textContent.trim());
      };
      const defaultBtn = maxPlayerBtns[1] || maxPlayerBtns[0];
      if (defaultBtn) selectCapBtn(defaultBtn);
      maxPlayerBtns.forEach((b) => b.addEventListener('click', () => selectCapBtn(b)));
    }

    function renderQuizzes(filter = '') {
      if (!quizListEl) return;
      const term = filter.trim().toLowerCase();
      const filtered = quizzes.filter((q) =>
        !term || q.title.toLowerCase().includes(term) || (q.subject || '').toLowerCase().includes(term)
      );
      if (quizzes.length === 0) {
        quizListEl.innerHTML = `
          <div class="col-span-full p-6 rounded-xl bg-k-gray border border-black/10 text-center space-y-3">
            <p class="text-lg font-black text-k-ink">No quizzes in your library yet</p>
            <p class="text-sm font-semibold text-k-ink/65">Sign in and create a quiz in Quiz Studio to host a live game room.</p>
            <div class="flex flex-wrap justify-center gap-3 pt-1">
              <a href="/create" class="btn-3d btn-3d-green h-10 px-4 rounded-md text-sm font-extrabold inline-flex items-center">Create a Quiz</a>
              <a href="/login?next=/host" class="btn-3d btn-3d-purple h-10 px-4 rounded-md text-sm font-extrabold inline-flex items-center">Sign In</a>
            </div>
          </div>`;
        return;
      }
      if (!selectedQuizId && filtered[0]) selectedQuizId = filtered[0].id;
      if (filtered.length === 0) {
        quizListEl.innerHTML = '<p class="p-4 text-on-surface-variant font-body-md">No matching quizzes found.</p>';
        return;
      }
      quizListEl.innerHTML = filtered
        .map((q) => {
          const active = q.id === selectedQuizId;
          const qCount = Array.isArray(q.questions) ? q.questions.length : q.questionCount || 0;
          return `
            <button type="button" data-quiz-id="${escHtml(q.id)}"
              class="w-full text-left p-3 rounded-md border-2 transition-all flex items-center justify-between gap-3 cursor-pointer ${
                active ? 'border-k-purple bg-k-lilac/50 ring-2 ring-k-purple/20' : 'border-black/10 bg-white hover:border-k-purple/40'
              }">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-10 h-10 rounded bg-k-purple text-white flex items-center justify-center shrink-0 font-black text-sm">
                  Q${qCount}
                </div>
                <div class="min-w-0">
                  <div class="font-extrabold text-sm text-k-ink truncate">${escHtml(q.title)}</div>
                  <div class="text-xs font-bold text-k-ink/55">${qCount} Qs • ${escHtml(q.subject || 'General')} • ${escHtml(q.difficulty || 'Medium')}</div>
                </div>
              </div>
              <span class="w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                active ? 'bg-k-purple text-white' : 'border-2 border-black/15'
              }">${active ? '✓' : ''}</span>
            </button>`;
        })
        .join('');

      qsa('[data-quiz-id]', quizListEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedQuizId = btn.dataset.quizId;
          renderQuizzes(searchInput?.value || '');
          syncHostReview();
        });
      });
      syncHostReview();
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => renderQuizzes(searchInput.value));
    }

    const me = await getMe(true).catch(() => ({ user: null }));
    if (me?.user) {
      const { data } = await apiJson('/api/quizzes?limit=50', { method: 'GET' });
      quizzes = Array.isArray(data?.quizzes) ? data.quizzes : [];
    }
    renderQuizzes('');

    if (launchBtn) {
      launchBtn.addEventListener('click', async () => {
        const freshMe = await getMe(true);
        if (!freshMe?.user) {
          showToast('Please sign in first to host a live game room.', true);
          window.location.href = '/login?next=/host';
          return;
        }
        if (!selectedQuizId) {
          showToast('Select or create a quiz first.', true);
          return;
        }
        const prevHtml = launchBtn.innerHTML;
        launchBtn.disabled = true;
        launchBtn.textContent = 'Allocating Live Room...';
        try {
          const socket = await connectSocket();
          const res = await emitAck(socket, 'room:create', {
            quizId: selectedQuizId,
            mode: selectedMode,
            maxPlayers: selectedMaxPlayers,
            displayMode: selectedDisplayMode,
            progressionMode: selectedProgMode,
            smartBoardMode: selectedSmartBoard,
            antiCheatMode: qs('#anti-cheat-mode')?.value || 'standard',
            randomizeOptions: Boolean(qs('#opt-rand-options')?.checked),
            randomizeQuestions: Boolean(qs('#opt-rand-questions')?.checked),
          });
          if (!res?.ok) {
            throw new Error(res?.error || 'Failed to launch game room.');
          }
          sessionStorage.setItem(
            `qa_host_${res.code}`,
            JSON.stringify({
              code: res.code,
              hostToken: res.hostToken,
              quizTitle: res.quizTitle,
              mode: res.mode,
            })
          );
          window.location.href = `/room/${res.code}?role=host`;
        } catch (err) {
          showToast(err.message || 'Could not launch room.', true);
          launchBtn.disabled = false;
          launchBtn.innerHTML = prevHtml;
        }
      });
    }
  }

  /* ==================== PAGE: CREATE STUDIO ==================== */
  async function initCreate() {
    const params = new URLSearchParams(window.location.search);
    const titleInput = qs('#quiz-title') || qs('input[aria-label="Quiz title"], input[aria-label="Quiz Title"]');
    const subjectSel = qs('#quiz-subject');
    const difficultySel = qs('#quiz-difficulty');
    const promptInput = qs('#question-prompt');
    const qListEl = qs('#question-list');
    const qCounterEl = qs('#studio-q-counter');
    const addBtn = qs('#add-question-btn');
    const addTfBtn = qs('#add-tf-btn');
    const dupBtn = qs('#dup-question-btn');
    const delBtn = qs('#del-question-btn');
    const timeLimitSel = qs('#question-time-limit');
    const hintInput = qs('#question-hint');
    const explInput = qs('#question-explanation');
    const mediaEmptyEl = qs('#media-empty-state');
    const mediaPreviewWrap = qs('#media-preview-wrap');
    const mediaPreviewImg = qs('#media-preview-img');
    const mediaClearBtn = qs('#media-clear-btn');
    const imageFileInput = qs('#question-image-file');
    const mediaUrlInput = qs('#question-media-url');
    const correctBtns = qsa('[data-correct-btn], .correct-toggle');
    const answerInputs = [0, 1, 2, 3].map((i) => qs(`#opt-${i}`)).filter(Boolean);
    const answerCards = [0, 1, 2, 3].map((i) => qs(`[data-opt-card="${i}"]`));
    const importBtn = qs('#import-csv-btn') || qsa('main button').find((b) => b.textContent.includes('Import CSV'));
    const dlTplBtn = qs('#download-csv-tpl-btn');
    const saveBtn = qs('#save-quiz-btn') || qsa('main button').find((b) => b.textContent.trim() === 'Save Quiz');
    const hostBtn = qs('#save-host-btn') || qsa('main button').find((b) => b.textContent.includes('Save & Host Live'));
    const statusEl = qs('#create-status');

    let isDirty = false;
    window.addEventListener('beforeunload', (e) => {
      if (isDirty) e.preventDefault();
    });

    const normalizeIndices = (q) => {
      const opts = Array.isArray(q.options) ? q.options : ['', '', '', ''];
      const raw = Array.isArray(q.correctIndices) && q.correctIndices.length > 0
        ? q.correctIndices
        : [Number.isInteger(q.correctIndex) ? q.correctIndex : 0];
      const valid = [...new Set(raw.filter((i) => Number.isInteger(i) && i >= 0 && i < Math.max(2, opts.length)))].sort((a, b) => a - b);
      return valid.length > 0 ? valid : [0];
    };

    const state = {
      id: params.get('id') || undefined,
      title: (titleInput?.value || '').trim() || 'Untitled Andzee Quiz',
      subject: subjectSel?.value || 'General',
      difficulty: difficultySel?.value || 'Medium',
      questions: [
        {
          id: 'q-1',
          prompt: 'Which planet is known as the Red Planet?',
          options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
          correctIndex: 1,
          correctIndices: [1],
          timeLimit: 20,
          mediaType: 'none',
          mediaUrl: '',
          explanation: '',
          hints: [],
        },
      ],
      activeIdx: 0,
    };

    function setStatus(msg, isError = false) {
      if (statusEl) {
        statusEl.textContent = msg;
        statusEl.classList.remove('hidden');
        statusEl.style.color = isError ? '#e21b3c' : '#26890c';
      }
      showToast(msg, isError);
    }

    if (state.id) {
      const { data } = await apiJson(`/api/quizzes/${encodeURIComponent(state.id)}`, { method: 'GET' });
      if (data?.ok && data.quiz) {
        state.title = data.quiz.title;
        state.subject = data.quiz.subject || 'General';
        state.difficulty = data.quiz.difficulty || 'Medium';
        if (Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
          state.questions = data.quiz.questions.map((q, idx) => {
            const cIndices = normalizeIndices(q);
            return {
              id: q.id || `q-${idx + 1}`,
              prompt: q.prompt || '',
              options: Array.isArray(q.options) ? [...q.options, '', '', '', ''].slice(0, 4) : ['', '', '', ''],
              correctIndex: cIndices[0],
              correctIndices: cIndices,
              timeLimit: Number(q.timeLimit) || 20,
              mediaType: q.mediaUrl ? 'image' : (q.mediaType || 'none'),
              mediaUrl: q.mediaUrl || '',
              explanation: q.explanation || '',
              hints: Array.isArray(q.hints) ? q.hints : [],
            };
          });
        }
        state.coverUrl = data.quiz.coverUrl || '';
        if (titleInput) titleInput.value = state.title;
        if (subjectSel) subjectSel.value = state.subject;
        if (difficultySel) difficultySel.value = state.difficulty;
      }
    }

    const mediaErrEl = qs('#media-error');
    const mediaTypeSel = qs('#question-media-type');
    const mediaPreviewVideo = qs('#media-preview-video');
    const qTypeSel = qs('#question-type');
    const mcqWrap = qs('#mcq-options-wrap');
    const typeAnsPanel = qs('#type-answer-panel');
    const typeAnsInput = qs('#accepted-answers-input');
    const sliderPanel = qs('#slider-panel');
    const sliderMinInp = qs('#slider-min');
    const sliderMaxInp = qs('#slider-max');
    const sliderCorrectInp = qs('#slider-correct');
    const sliderTolInp = qs('#slider-tolerance');
    const wcPanel = qs('#word-cloud-panel');
    const typeHintEl = qs('#studio-type-hint');
    const coverUrlInp = qs('#quiz-cover-url');
    const coverFileInp = qs('#quiz-cover-file');
    const coverPreviewImg = qs('#cover-preview-img');
    const coverErrEl = qs('#cover-error');
    if (coverPreviewImg) {
      coverPreviewImg.addEventListener('error', () => {
        if (coverPreviewImg.getAttribute('src')) {
          coverErrEl?.classList.remove('hidden');
          coverPreviewImg.classList.add('hidden');
        }
      });
      coverPreviewImg.addEventListener('load', () => {
        coverErrEl?.classList.add('hidden');
        coverPreviewImg.classList.remove('hidden');
      });
    }
    function syncCoverPreview() {
      const url = String(state.coverUrl || '').trim();
      if (coverUrlInp && coverUrlInp.value !== url) coverUrlInp.value = url;
      if (coverPreviewImg) {
        coverErrEl?.classList.add('hidden');
        if (url) {
          coverPreviewImg.src = url;
          coverPreviewImg.classList.remove('hidden');
        } else {
          coverPreviewImg.removeAttribute('src');
          coverPreviewImg.classList.add('hidden');
        }
      }
    }
    coverUrlInp?.addEventListener('input', () => {
      state.coverUrl = coverUrlInp.value.trim();
      isDirty = true;
      syncCoverPreview();
    });
    coverFileInp?.addEventListener('change', () => {
      const file = coverFileInp.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.coverUrl = String(reader.result || '');
        isDirty = true;
        syncCoverPreview();
        showToast('Cover image attached!');
      };
      reader.readAsDataURL(file);
    });

    if (mediaPreviewImg) {
      mediaPreviewImg.addEventListener('error', () => {
        if (mediaPreviewImg.getAttribute('src')) {
          mediaErrEl?.classList.remove('hidden');
          mediaPreviewImg.classList.add('hidden');
        }
      });
      mediaPreviewImg.addEventListener('load', () => {
        mediaErrEl?.classList.add('hidden');
        mediaPreviewImg.classList.remove('hidden');
      });
    }

    function syncMediaPreview(q) {
      const url = String(q.mediaUrl || '').trim();
      const hasMedia = Boolean(url);
      const isVid = q.mediaType === 'video' || Boolean(getYoutubeEmbed(url)) || /\.(mp4|webm|ogg)(\?|$)/i.test(url);
      if (mediaTypeSel) mediaTypeSel.value = isVid ? 'video' : 'image';
      if (mediaUrlInput && mediaUrlInput.value !== (q.mediaUrl || '')) {
        mediaUrlInput.value = q.mediaUrl || '';
      }
      if (mediaEmptyEl) mediaEmptyEl.classList.toggle('hidden', hasMedia);
      if (mediaPreviewWrap) {
        mediaPreviewWrap.classList.toggle('hidden', !hasMedia);
        mediaErrEl?.classList.add('hidden');
        if (mediaPreviewImg) {
          if (hasMedia && !isVid) {
            mediaPreviewImg.src = url;
            mediaPreviewImg.classList.remove('hidden');
          } else {
            mediaPreviewImg.removeAttribute('src');
            mediaPreviewImg.classList.add('hidden');
          }
        }
        if (mediaPreviewVideo) {
          if (hasMedia && isVid) {
            mediaPreviewVideo.innerHTML = renderMediaHtml(url, 'video');
            mediaPreviewVideo.classList.remove('hidden');
          } else {
            mediaPreviewVideo.innerHTML = '';
            mediaPreviewVideo.classList.add('hidden');
          }
        }
      }
    }

    mediaTypeSel?.addEventListener('change', () => {
      const q = state.questions[state.activeIdx];
      if (!q) return;
      q.mediaType = mediaTypeSel.value;
      isDirty = true;
      syncMediaPreview(q);
    });

    function syncTypePanels(q) {
      const t = q.type || 'mcq';
      if (qTypeSel) qTypeSel.value = t;
      mcqWrap?.classList.toggle('hidden', !(t === 'mcq' || t === 'poll' || t === 'ordering'));
      typeAnsPanel?.classList.toggle('hidden', t !== 'type_answer');
      sliderPanel?.classList.toggle('hidden', t !== 'slider');
      wcPanel?.classList.toggle('hidden', t !== 'word_cloud');
      const hints = {
        mcq: 'Multiple correct answers supported',
        poll: 'Survey — no right or wrong answer',
        ordering: 'Enter items in the CORRECT order (1st to last)',
        type_answer: 'Students type a short answer',
        slider: 'Students guess a number on a slider',
        word_cloud: 'Students submit words for a live cloud',
      };
      if (typeHintEl) typeHintEl.textContent = hints[t] || hints.mcq;
      if (typeAnsInput) typeAnsInput.value = (q.acceptedAnswers || []).join(', ');
      if (sliderMinInp) sliderMinInp.value = String(q.sliderMin ?? 0);
      if (sliderMaxInp) sliderMaxInp.value = String(q.sliderMax ?? 100);
      if (sliderCorrectInp) sliderCorrectInp.value = String(q.sliderCorrect ?? 50);
      if (sliderTolInp) sliderTolInp.value = String(q.sliderTolerance ?? 5);
    }

    qTypeSel?.addEventListener('change', () => {
      const q = state.questions[state.activeIdx];
      if (!q) return;
      q.type = qTypeSel.value;
      isDirty = true;
      syncTypePanels(q);
      renderQuestionList();
    });
    typeAnsInput?.addEventListener('input', () => {
      const q = state.questions[state.activeIdx];
      if (!q) return;
      q.acceptedAnswers = typeAnsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
      isDirty = true;
    });
    [sliderMinInp, sliderMaxInp, sliderCorrectInp, sliderTolInp].forEach((inp) => {
      inp?.addEventListener('input', () => {
        const q = state.questions[state.activeIdx];
        if (!q) return;
        q.sliderMin = Number(sliderMinInp?.value ?? 0);
        q.sliderMax = Number(sliderMaxInp?.value ?? 100);
        q.sliderCorrect = Number(sliderCorrectInp?.value ?? 50);
        q.sliderTolerance = Math.max(0, Number(sliderTolInp?.value ?? 5));
        isDirty = true;
      });
    });

    // Question Bank Modal
    const qbankBtn = qs('#open-qbank-btn');
    const qbankModal = qs('#qbank-modal');
    const qbankClose = qs('#close-qbank-btn');
    const qbankSearch = qs('#qbank-search');
    const qbankList = qs('#qbank-list');
    let qbankItems = [];
    function renderQBank(filter = '') {
      if (!qbankList) return;
      const needle = filter.trim().toLowerCase();
      const rows = needle
        ? qbankItems.filter((it) => it.q.prompt.toLowerCase().includes(needle) || it.quizTitle.toLowerCase().includes(needle))
        : qbankItems;
      if (!rows.length) {
        qbankList.innerHTML = '<div class="py-8 text-center text-xs font-bold text-k-ink/50">No saved questions match your search.</div>';
        return;
      }
      qbankList.innerHTML = rows.slice(0, 60).map((it, i) => `
        <div class="flex items-center justify-between gap-3 rounded-lg border border-black/10 bg-k-gray/60 p-3">
          <div class="min-w-0">
            <div class="text-[11px] font-black uppercase text-k-purple">${escHtml(it.quizTitle)} · ${escHtml(it.q.type || 'mcq')}</div>
            <div class="font-bold text-k-ink truncate">${escHtml(it.q.prompt)}</div>
          </div>
          <button type="button" data-qbank-add="${i}" class="btn-3d btn-3d-green h-8 px-3 rounded-md text-xs font-bold shrink-0 cursor-pointer">+ Add</button>
        </div>
      `).join('');
      qsa('[data-qbank-add]', qbankList).forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = rows[Number(btn.dataset.qbankAdd)]?.q;
          if (!picked) return;
          state.questions.push({
            id: `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            type: picked.type || 'mcq',
            prompt: picked.prompt,
            options: [...(picked.options || ['', '', '', ''])],
            correctIndex: picked.correctIndex ?? 0,
            correctIndices: Array.isArray(picked.correctIndices) ? [...picked.correctIndices] : [picked.correctIndex ?? 0],
            acceptedAnswers: [...(picked.acceptedAnswers || [])],
            sliderMin: picked.sliderMin,
            sliderMax: picked.sliderMax,
            sliderCorrect: picked.sliderCorrect,
            sliderTolerance: picked.sliderTolerance,
            timeLimit: picked.timeLimit || 20,
            mediaType: picked.mediaType || 'none',
            mediaUrl: picked.mediaUrl || '',
            explanation: picked.explanation || '',
            hints: [...(picked.hints || [])],
          });
          state.activeIdx = state.questions.length - 1;
          isDirty = true;
          syncInputsFromQuestion();
          qbankModal?.classList.add('hidden');
          showToast('Question added from Question Bank!');
        });
      });
    }
    qbankBtn?.addEventListener('click', async () => {
      qbankModal?.classList.remove('hidden');
      if (qbankList) qbankList.innerHTML = '<div class="py-8 text-center text-xs font-bold text-k-ink/50">Loading saved questions…</div>';
      const { data } = await apiJson('/api/quizzes');
      const all = Array.isArray(data?.quizzes) ? data.quizzes : [];
      qbankItems = [];
      for (const qz of all) {
        for (const q of (qz.questions || [])) {
          qbankItems.push({ quizTitle: qz.title || 'Quiz', q });
        }
      }
      renderQBank(qbankSearch?.value || '');
    });
    qbankClose?.addEventListener('click', () => qbankModal?.classList.add('hidden'));
    qbankSearch?.addEventListener('input', () => renderQBank(qbankSearch.value));

    function syncInputsFromQuestion() {
      const q = state.questions[state.activeIdx];
      if (!q) return;
      q.correctIndices = normalizeIndices(q);
      q.correctIndex = q.correctIndices[0];
      if (qCounterEl) qCounterEl.textContent = `Question ${state.activeIdx + 1} of ${state.questions.length} (${q.correctIndices.length} correct marked)`;
      if (promptInput) promptInput.value = q.prompt || '';
      if (timeLimitSel) timeLimitSel.value = String(q.timeLimit || 20);
      if (hintInput) hintInput.value = (q.hints && q.hints[0]) || '';
      if (explInput) explInput.value = q.explanation || '';

      answerInputs.forEach((inp, i) => {
        inp.value = q.options[i] || '';
      });
      const tileBg = ['bg-k-red', 'bg-k-blue', 'bg-k-yellow', 'bg-k-green'];
      correctBtns.forEach((btn, i) => {
        const isCorrect = q.correctIndices.includes(i);
        btn.setAttribute('aria-pressed', String(isCorrect));
        btn.classList.toggle('bg-k-correct', isCorrect);
        btn.classList.toggle('border-k-correct', isCorrect);
        btn.classList.toggle('text-white', isCorrect);
        btn.classList.toggle('border-black/15', !isCorrect);
        btn.classList.toggle('text-k-ink/25', !isCorrect);
        const card = answerCards[i];
        if (card) {
          card.classList.toggle('ring-2', isCorrect);
          card.classList.toggle('ring-[#66bf39]', isCorrect);
          card.dataset.tileActive = tileBg[i];
        }
      });
      syncMediaPreview(q);
      syncTypePanels(q);
      syncCoverPreview();
      renderQuestionList();
    }

    function renderQuestionList() {
      if (!qListEl) return;
      qListEl.innerHTML = state.questions
        .map((q, idx) => {
          const active = idx === state.activeIdx;
          const hasImg = Boolean(q.mediaUrl);
          const corrCount = normalizeIndices(q).length;
          return `
            <button type="button" data-q-idx="${idx}"
              class="shrink-0 w-44 md:w-full text-left p-2.5 rounded-md border-2 transition cursor-pointer ${
                active ? 'border-k-purple bg-k-lilac/60 shadow-sm' : 'border-black/10 bg-k-gray hover:border-k-purple/40'
              }">
              <div class="flex items-center justify-between gap-2 text-[11px] font-black mb-1">
                <span class="text-k-purple">Q${idx + 1} • ${corrCount}✓</span>
                <span class="text-k-ink/55">${q.timeLimit}s</span>
              </div>
              <div class="flex items-center gap-2">
                <div class="w-9 h-7 rounded bg-white border border-black/15 flex items-center justify-center shrink-0 overflow-hidden" title="Images Column">
                  ${hasImg
                    ? `<img src="${escHtml(q.mediaUrl)}" alt="" class="w-full h-full object-cover"/>`
                    : '<svg width="18" height="18" viewBox="0 0 24 24" class="w-4 h-4 text-k-purple" fill="none" stroke="#46178f" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>'}
                </div>
                <p class="text-xs text-k-ink truncate font-bold flex-1">${escHtml(q.prompt || 'Untitled question')}</p>
              </div>
            </button>`;
        })
        .join('');
      qsa('[data-q-idx]', qListEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          state.activeIdx = Number(btn.dataset.qIdx) || 0;
          syncInputsFromQuestion();
        });
      });
    }

    titleInput?.addEventListener('input', () => { state.title = titleInput.value; isDirty = true; });
    subjectSel?.addEventListener('change', () => { state.subject = subjectSel.value; isDirty = true; });
    difficultySel?.addEventListener('change', () => { state.difficulty = difficultySel.value; isDirty = true; });
    promptInput?.addEventListener('input', () => {
      state.questions[state.activeIdx].prompt = promptInput.value;
      isDirty = true;
      renderQuestionList();
    });
    timeLimitSel?.addEventListener('change', () => {
      state.questions[state.activeIdx].timeLimit = Number(timeLimitSel.value) || 20;
      isDirty = true;
      renderQuestionList();
    });
    hintInput?.addEventListener('input', () => {
      const val = hintInput.value.trim();
      state.questions[state.activeIdx].hints = val ? [val] : [];
      isDirty = true;
    });
    explInput?.addEventListener('input', () => {
      state.questions[state.activeIdx].explanation = explInput.value;
      isDirty = true;
    });

    answerInputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        const q = state.questions[state.activeIdx];
        while (q.options.length <= i) q.options.push('');
        q.options[i] = inp.value;
        isDirty = true;
      });
    });

    // Multi-correct toggle: allows choosing 2 or more correct options while editing!
    correctBtns.forEach((btn, i) => {
      btn.addEventListener('click', () => {
        const q = state.questions[state.activeIdx];
        const curr = normalizeIndices(q);
        let next;
        if (curr.includes(i)) {
          next = curr.length > 1 ? curr.filter((x) => x !== i) : curr;
          if (curr.length === 1) setStatus('At least one correct answer must remain selected (click another option to add or switch).', false);
        } else {
          next = [...curr, i].sort((a, b) => a - b);
        }
        q.correctIndices = next;
        q.correctIndex = next[0];
        isDirty = true;
        playTone('pop');
        syncInputsFromQuestion();
      });
    });

    mediaUrlInput?.addEventListener('input', () => {
      const q = state.questions[state.activeIdx];
      q.mediaUrl = mediaUrlInput.value.trim();
      q.mediaType = q.mediaUrl ? 'image' : 'none';
      isDirty = true;
      syncMediaPreview(q);
      syncTypePanels(q);
      syncCoverPreview();
      renderQuestionList();
    });
    mediaClearBtn?.addEventListener('click', () => {
      const q = state.questions[state.activeIdx];
      q.mediaUrl = '';
      q.mediaType = 'none';
      isDirty = true;
      syncMediaPreview(q);
      syncTypePanels(q);
      syncCoverPreview();
      renderQuestionList();
    });
    imageFileInput?.addEventListener('change', async () => {
      const file = imageFileInput.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Could not read image'));
          reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Invalid image file'));
            img.onload = () => {
              const maxSide = 800;
              const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
              const w = Math.max(1, Math.round(img.width * scale));
              const h = Math.max(1, Math.round(img.height * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const c2d = canvas.getContext('2d');
              c2d.drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            img.src = String(reader.result);
          };
          reader.readAsDataURL(file);
        });
        const q = state.questions[state.activeIdx];
        q.mediaType = 'image';
        q.mediaUrl = dataUrl;
        isDirty = true;
        syncMediaPreview(q);
        renderQuestionList();
        playTone('pop');
        setStatus('Image attached to question.');
      } catch (err) {
        setStatus(err.message || 'Image upload failed.', true);
      } finally {
        imageFileInput.value = '';
      }
    });

    addBtn?.addEventListener('click', () => {
      state.questions.push({
        id: `q-${state.questions.length + 1}-${Date.now().toString(36)}`,
        prompt: `Question ${state.questions.length + 1}`,
        options: ['Option A', 'Option B', 'Option C', 'Option D'],
        correctIndex: 0,
        correctIndices: [0],
        timeLimit: 20,
        mediaType: 'none',
        mediaUrl: '',
        explanation: '',
        hints: [],
      });
      state.activeIdx = state.questions.length - 1;
      isDirty = true;
      playTone('pop');
      syncInputsFromQuestion();
    });

    addTfBtn?.addEventListener('click', () => {
      state.questions.push({
        id: `q-${state.questions.length + 1}-${Date.now().toString(36)}`,
        prompt: `True or False: Statement ${state.questions.length + 1}`,
        options: ['True', 'False', '', ''],
        correctIndex: 0,
        correctIndices: [0],
        timeLimit: 20,
        mediaType: 'none',
        mediaUrl: '',
        explanation: '',
        hints: [],
      });
      state.activeIdx = state.questions.length - 1;
      isDirty = true;
      playTone('pop');
      syncInputsFromQuestion();
    });

    dupBtn?.addEventListener('click', () => {
      const curr = state.questions[state.activeIdx];
      if (!curr) return;
      state.questions.splice(state.activeIdx + 1, 0, {
        ...curr,
        id: `q-${state.questions.length + 1}-${Date.now().toString(36)}`,
        options: [...curr.options],
        correctIndices: [...normalizeIndices(curr)],
        hints: [...(curr.hints || [])],
      });
      state.activeIdx += 1;
      isDirty = true;
      syncInputsFromQuestion();
    });

    delBtn?.addEventListener('click', () => {
      if (state.questions.length <= 1) {
        setStatus('Keep at least one question in your quiz.', true);
        return;
      }
      state.questions.splice(state.activeIdx, 1);
      state.activeIdx = Math.max(0, state.activeIdx - 1);
      isDirty = true;
      syncInputsFromQuestion();
    });

    dlTplBtn?.addEventListener('click', () => {
      const csv = [
        'prompt,option1,option2,option3,option4,correctIndex,correctIndices,mediaUrl,explanation,timeLimit',
        '"Which two planets have rings?","Mars","Saturn","Uranus","Venus",1,"1;2","","Saturn and Uranus both have planetary ring systems.",20',
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'andzee-quiz-template-with-images.csv';
      a.click();
      playTone('pop');
    });

    if (importBtn) {
      const fileInp = document.createElement('input');
      fileInp.type = 'file';
      fileInp.accept = '.csv,text/csv';
      fileInp.className = 'hidden';
      document.body.appendChild(fileInp);
      importBtn.addEventListener('click', () => fileInp.click());
      fileInp.addEventListener('change', async () => {
        const file = fileInp.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const importTitle = (titleInput?.value || state.title || file.name.replace(/\.csv$/i, '') || 'Imported Quiz').trim();
          const { status, data } = await apiJson('/api/quizzes/import', {
            method: 'POST',
            body: JSON.stringify({
              title: importTitle.length >= 2 ? importTitle : 'Imported Quiz',
              subject: state.subject || 'General',
              difficulty: state.difficulty || 'Medium',
              csvText: text,
            }),
          });
          if (status === 401) {
            setStatus('Sign in first to import & save CSV quizzes.', true);
            return;
          }
          const importedQuestions = Array.isArray(data?.questions) ? data.questions : data?.quiz?.questions;
          if (data?.ok && Array.isArray(importedQuestions) && importedQuestions.length > 0) {
            state.questions = importedQuestions.map((iq, idx) => {
              const cIndices = normalizeIndices(iq);
              return {
                id: iq.id || `q-${idx + 1}`,
                prompt: iq.prompt || '',
                options: [...(iq.options || []), '', '', '', ''].slice(0, 4),
                correctIndex: cIndices[0],
                correctIndices: cIndices,
                timeLimit: Number(iq.timeLimit) || 20,
                mediaType: iq.mediaUrl ? 'image' : 'none',
                mediaUrl: iq.mediaUrl || '',
                explanation: iq.explanation || '',
                hints: Array.isArray(iq.hints) ? iq.hints : [],
              };
            });
            if (data?.quiz?.id) state.id = data.quiz.id;
            state.activeIdx = 0;
            isDirty = false;
            syncInputsFromQuestion();
            setStatus(`Imported ${importedQuestions.length} questions (with images & multi-correct columns).`);
          } else {
            setStatus(data?.error || 'Could not parse CSV file.', true);
          }
        } finally {
          fileInp.value = '';
        }
      });
    }

    async function saveCurrentQuiz() {
      const me = await getMe(true);
      if (!me?.user) {
        setStatus('Sign in to save your quiz.', true);
        window.location.href = '/login?next=/create';
        return null;
      }
      const cleanedQuestions = state.questions.map((q, idx) => {
        const qType = q.type || 'mcq';
        const opts = (q.options || []).map((o) => String(o || '').trim()).filter(Boolean);
        const safeOpts = (qType === 'mcq' || qType === 'poll' || qType === 'ordering')
          ? (opts.length >= 2 ? opts : ['True', 'False'])
          : opts;
        const cIndices = (qType === 'mcq') ? normalizeIndices({ ...q, options: safeOpts }) : [0];
        const mUrl = String(q.mediaUrl || '').trim();
        const isVid = q.mediaType === 'video' || Boolean(getYoutubeEmbed(mUrl)) || /\.(mp4|webm|ogg)(\?|$)/i.test(mUrl);
        return {
          id: q.id || `q-${idx + 1}`,
          type: qType,
          prompt: String(q.prompt || '').trim() || `Question ${idx + 1}`,
          options: safeOpts,
          correctIndex: cIndices[0],
          correctIndices: cIndices,
          ...(qType === 'type_answer' ? { acceptedAnswers: (q.acceptedAnswers || []).filter(Boolean) } : {}),
          ...(qType === 'slider' ? {
            sliderMin: Number.isFinite(q.sliderMin) ? q.sliderMin : 0,
            sliderMax: Number.isFinite(q.sliderMax) ? q.sliderMax : 100,
            sliderCorrect: Number.isFinite(q.sliderCorrect) ? q.sliderCorrect : 50,
            sliderTolerance: Number.isFinite(q.sliderTolerance) ? q.sliderTolerance : 5,
          } : {}),
          timeLimit: Math.max(5, Math.min(120, Number(q.timeLimit) || 20)),
          mediaType: mUrl ? (isVid ? 'video' : 'image') : 'none',
          ...(mUrl ? { mediaUrl: mUrl } : {}),
          ...(q.explanation ? { explanation: q.explanation } : {}),
          ...(Array.isArray(q.hints) && q.hints.length ? { hints: q.hints } : {}),
        };
      });
      const rawTitle = (titleInput?.value || '').trim();
      if (rawTitle.length < 2) {
        setStatus('Please enter a quiz title (at least 2 characters) before saving.', true);
        titleInput?.focus();
        return null;
      }
      const payload = {
        ...(state.id ? { id: state.id } : {}),
        title: rawTitle,
        ...(state.coverUrl ? { coverUrl: state.coverUrl } : {}),
        subject: state.subject,
        difficulty: state.difficulty,
        questions: cleanedQuestions,
        isPublished: true,
      };
      const { data } = await apiJson('/api/quizzes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data?.ok) {
        throw new Error(data?.error || 'Could not save quiz.');
      }
      state.id = data.quiz?.id || state.id;
      isDirty = false;
      playTone('correct');
      setStatus('Quiz saved!');
      return data.quiz;
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        try {
          const saved = await saveCurrentQuiz();
          if (saved) {
            setTimeout(() => { window.location.href = '/library'; }, 600);
          }
        } catch (err) {
          setStatus(err.message || 'Save failed.', true);
          saveBtn.disabled = false;
        }
      });
    }

    if (hostBtn) {
      hostBtn.addEventListener('click', async () => {
        const prevTxt = hostBtn.textContent;
        hostBtn.disabled = true;
        hostBtn.textContent = 'Hosting...';
        try {
          const saved = await saveCurrentQuiz();
          if (!saved?.id) {
            hostBtn.disabled = false;
            hostBtn.textContent = prevTxt;
            return;
          }
          const socket = await connectSocket();
          const res = await emitAck(socket, 'room:create', {
            quizId: saved.id,
            mode: 'speed',
            maxPlayers: 50,
          });
          if (!res?.ok) throw new Error(res?.error || 'Could not start live room.');
          sessionStorage.setItem(
            `qa_host_${res.code}`,
            JSON.stringify({ code: res.code, hostToken: res.hostToken, quizTitle: res.quizTitle, mode: res.mode })
          );
          window.location.href = `/room/${res.code}?role=host`;
        } catch (err) {
          setStatus(err.message || 'Could not host quiz.', true);
          hostBtn.disabled = false;
          hostBtn.textContent = prevTxt;
        }
      });
    }

    syncInputsFromQuestion();
  }

  /* ==================== PAGE: LIBRARY ==================== */
  async function initLibrary() {
    const grid = qs('#quiz-grid');
    const searchInput = qs('#quiz-search');

    let quizzes = [];
    async function loadQuizzes() {
      const me = await getMe(true).catch(() => ({ user: null }));
      if (!me?.user) {
        quizzes = [];
        renderGrid('');
        return;
      }
      const { data } = await apiJson('/api/quizzes?limit=50', { method: 'GET' });
      quizzes = Array.isArray(data?.quizzes) ? data.quizzes : [];
      renderGrid(searchInput?.value || '');
    }

    function renderGrid(filter = '') {
      if (!grid) return;
      const term = filter.trim().toLowerCase();
      const visible = quizzes.filter((q) => !term || q.title.toLowerCase().includes(term));

      if (visible.length === 0) {
        grid.innerHTML = `
          <div class="rounded-xl bg-white p-10 text-center card-shadow space-y-3">
            <div class="text-5xl">🧩</div>
            <h2 class="text-2xl font-black text-k-ink">No quizzes yet</h2>
            <p class="text-sm font-semibold text-k-ink/60">Create a quiz in Quiz Studio and it will appear right here.</p>
            <a href="/create" class="btn-3d btn-3d-purple inline-flex h-11 px-5 rounded-md font-extrabold items-center">Open Quiz Studio</a>
          </div>`;
        return;
      }

      const COVER_THEMES = [
        'linear-gradient(135deg, #46178F 0%, #864CBF 100%)',
        'linear-gradient(135deg, #E21B3C 0%, #FF6B8B 100%)',
        'linear-gradient(135deg, #1368CE 0%, #36B5FF 100%)',
        'linear-gradient(135deg, #D89E00 0%, #FFC94A 100%)',
        'linear-gradient(135deg, #26890C 0%, #7ED957 100%)',
        'linear-gradient(135deg, #0AA3A3 0%, #4FE0CF 100%)',
        'linear-gradient(135deg, #FF6A00 0%, #FFB347 100%)',
        'linear-gradient(135deg, #25076B 0%, #1368CE 100%)',
      ];
      const EMOJIS = ['🚀', '💻', '🏛️', '🎬', '🧪', '🌍', '⚡', '🎯'];
      const diffCls = (d) => d === 'Easy' ? 'bg-green-100 text-k-green' : d === 'Hard' ? 'bg-red-100 text-k-red' : 'bg-amber-100 text-amber-700';

      grid.innerHTML = visible
        .map((q, idx) => {
          const qCount = Array.isArray(q.questions) ? q.questions.length : q.questionCount || 0;
          const imgCount = Array.isArray(q.questions) ? q.questions.filter((x) => x.mediaUrl).length : 0;
          const grad = COVER_THEMES[idx % COVER_THEMES.length];
          const emo = EMOJIS[idx % EMOJIS.length];
          return `
            <article class="relative flex flex-col gap-3 rounded-lg bg-white p-3 card-shadow sm:flex-row sm:items-center">
              <div class="flex min-w-0 flex-1 items-center gap-3 text-left">
                <div class="relative flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md" style="background:${grad}">
                  ${q.coverUrl ? `<img src="${escHtml(q.coverUrl)}" alt="${escHtml(q.title)}" onerror="this.remove()" class="h-full w-full object-cover"/>` : `
                  <svg viewBox="0 0 32 32" class="absolute -right-4 -top-4 h-14 w-14 text-white/10" fill="currentColor" aria-hidden="true"><circle cx="16" cy="16" r="13.5"/></svg>
                  <svg viewBox="0 0 32 32" class="absolute -bottom-3 -left-3 h-12 w-12 text-black/10" fill="currentColor" aria-hidden="true"><path d="M16 3.5 29.5 27.5H2.5Z"/></svg>
                  <span class="relative text-4xl drop-shadow-[0_6px_10px_rgba(0,0,0,0.25)]">${emo}</span>`}
                </div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
                    ${escHtml(q.subject || 'General')}
                    <span class="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold normal-case ${diffCls(q.difficulty)}">${escHtml(q.difficulty || 'Medium')}</span>
                    ${imgCount ? `<span>· 🖼 ${imgCount} img</span>` : ''}
                  </div>
                  <h2 class="truncate text-lg font-black text-k-ink">${escHtml(q.title)}</h2>
                  <div class="text-xs font-bold text-k-ink/55">${qCount} ${qCount === 1 ? 'question' : 'questions'}</div>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <button type="button" data-action="host" data-id="${escHtml(q.id)}" class="btn-3d btn-3d-purple h-9 px-3.5 rounded-md text-xs font-bold cursor-pointer">Host</button>
                <button type="button" data-action="assign" data-id="${escHtml(q.id)}" data-title="${escHtml(q.title)}" class="btn-3d btn-3d-gold h-9 px-3 rounded-md text-xs font-bold cursor-pointer">Assign</button>
                <button type="button" data-action="edit" data-id="${escHtml(q.id)}" class="btn-3d btn-3d-lilac h-9 px-3.5 rounded-md text-xs font-bold cursor-pointer">Edit</button>
                <button type="button" data-action="duplicate" data-id="${escHtml(q.id)}" class="h-9 px-3 rounded-md border border-black/15 text-xs font-bold inline-flex items-center hover:bg-k-gray cursor-pointer">Duplicate</button>
                <button type="button" data-action="share" data-id="${escHtml(q.id)}" class="h-9 px-3 rounded-md border border-black/15 text-xs font-bold inline-flex items-center hover:bg-k-gray cursor-pointer">Share Link</button>
                <a href="/api/quizzes/${encodeURIComponent(q.id)}/export" class="h-9 px-3 rounded-md border border-black/15 text-xs font-bold inline-flex items-center hover:bg-k-gray">Export CSV</a>
                <button type="button" data-action="delete" data-id="${escHtml(q.id)}" class="h-9 px-3 rounded-md bg-k-red/10 text-k-red text-xs font-bold hover:bg-k-red/20 cursor-pointer">Delete</button>
              </div>
            </article>`;
        })
        .join('');

      qsa('[data-action]', grid).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const act = btn.dataset.action;
          if (act === 'host') window.location.href = `/host?quiz=${encodeURIComponent(id)}`;
          else if (act === 'assign') {
            activeAssignQuizId = id;
            const modal = qs('#challenge-modal');
            const ttl = qs('#challenge-quiz-title');
            const box = qs('#challenge-link-box');
            if (ttl) ttl.textContent = btn.dataset.title || 'Quiz';
            box?.classList.add('hidden');
            modal?.classList.remove('hidden');
          }
          else if (act === 'edit') window.location.href = `/create?id=${encodeURIComponent(id)}`;
          else if (act === 'share') {
            const url = `${window.location.origin}/host?quiz=${encodeURIComponent(id)}`;
            navigator.clipboard?.writeText(url).catch(() => {});
            showToast('Shareable quiz link copied!');
          } else if (act === 'duplicate') {
            const { data: src } = await apiJson(`/api/quizzes/${encodeURIComponent(id)}`, { method: 'GET' });
            if (!src?.quiz) return showToast('Could not load quiz to duplicate.', true);
            const copy = {
              title: `${src.quiz.title} (Copy)`.slice(0, 180),
              subject: src.quiz.subject || 'General',
              difficulty: src.quiz.difficulty || 'Medium',
              isPublished: true,
              questions: (src.quiz.questions || []).map(({ id: _qid, quizId: _qz, ...rest }) => rest),
            };
            const { data: saved } = await apiJson('/api/quizzes', { method: 'POST', body: JSON.stringify(copy) });
            if (saved?.ok) {
              showToast('Quiz duplicated!');
              await loadQuizzes();
            } else {
              showToast(saved?.error || 'Could not duplicate quiz.', true);
            }
          } else if (act === 'delete') {
            const { data } = await apiJson(`/api/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (data?.ok) {
              showToast('Quiz deleted.');
              await loadQuizzes();
            } else {
              showToast(data?.error || 'Could not delete quiz.', true);
            }
          }
        });
      });
    }

    let activeAssignQuizId = null;
    qs('#close-challenge-modal')?.addEventListener('click', () => qs('#challenge-modal')?.classList.add('hidden'));
    qs('#copy-challenge-link')?.addEventListener('click', () => {
      const txt = qs('#challenge-share-url')?.textContent || '';
      if (txt) navigator.clipboard?.writeText(txt).catch(() => {});
      showToast('Homework challenge link copied!');
    });
    qs('#create-challenge-btn')?.addEventListener('click', async () => {
      if (!activeAssignQuizId) return;
      const dl = qs('#challenge-deadline')?.value || '';
      const allowLate = Boolean(qs('#challenge-allow-late')?.checked);
      const { data } = await apiJson('/api/challenges', {
        method: 'POST',
        body: JSON.stringify({ quizId: activeAssignQuizId, deadlineAt: dl ? new Date(dl).toISOString() : null, allowLate }),
      });
      if (!data?.ok) return showToast(data?.error || 'Could not create challenge.', true);
      const shareUrl = `${window.location.origin}${data.challenge.sharePath}`;
      const el = qs('#challenge-share-url');
      if (el) el.textContent = shareUrl;
      qs('#challenge-link-box')?.classList.remove('hidden');
      showToast('Self-paced challenge created!');
      loadChallenges();
    });

    async function loadChallenges() {
      const sec = qs('#my-challenges-section');
      const list = qs('#my-challenges-list');
      if (!sec || !list) return;
      const { data } = await apiJson('/api/challenges');
      const items = Array.isArray(data?.challenges) ? data.challenges : [];
      if (!items.length) { sec.classList.add('hidden'); return; }
      sec.classList.remove('hidden');
      list.innerHTML = items.map((c) => `
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 card-shadow">
          <div class="min-w-0">
            <div class="font-black text-k-ink truncate">${escHtml(c.title)} <span class="text-xs font-extrabold text-k-purple">· Code ${escHtml(c.code)}</span></div>
            <div class="text-xs font-bold text-k-ink/55">${c.attemptCount} ${c.attemptCount === 1 ? 'submission' : 'submissions'} · ${c.deadlineAt ? `Due ${new Date(c.deadlineAt).toLocaleString()}` : 'No deadline'}</div>
          </div>
          <div class="flex items-center gap-2">
            <a href="/challenge/${encodeURIComponent(c.code)}" class="h-9 px-3 rounded-md border border-black/15 text-xs font-bold inline-flex items-center hover:bg-k-gray">Open Link</a>
            <a href="/challenge/${encodeURIComponent(c.code)}?results=1" class="btn-3d btn-3d-purple h-9 px-3 rounded-md text-xs font-bold inline-flex items-center">Results &amp; CSV</a>
          </div>
        </div>
      `).join('');
    }

    if (searchInput) searchInput.addEventListener('input', () => renderGrid(searchInput.value));
    await loadQuizzes();
    await loadChallenges();
  }

  /* ==================== PAGE: LIVE ROOM (HOST, PLAYER & SMARTBOARD) ==================== */
  async function initRoom() {
    const params = new URLSearchParams(window.location.search);
    const segs = window.location.pathname.split('/').filter(Boolean);
    const code = (params.get('code') || (segs[0] === 'room' ? segs[1] : '') || '').replace(/\D/g, '').slice(0, 4);

    const hostSessionRaw = code ? sessionStorage.getItem(`qa_host_${code}`) : null;
    const playerSessionRaw = code ? sessionStorage.getItem(`qa_player_${code}`) : null;
    const hostSession = hostSessionRaw ? JSON.parse(hostSessionRaw) : null;
    const playerSession = playerSessionRaw ? JSON.parse(playerSessionRaw) : null;
    const roleParam = params.get('role');
    const isSmartboard = roleParam === 'smartboard';
    const isHost = !isSmartboard && (roleParam === 'host' || (Boolean(hostSession) && roleParam !== 'player'));

    const headerPinEl = qs('#hdr-pin') || qsa('header span').find((el) => el.textContent.includes('PIN:'));
    const headerQEl = qs('#hdr-question') || qsa('header span').find((el) => el.textContent.includes('Lobby') || el.textContent.includes('Question'));
    const dispBadgeEl = qs('#badge-display-mode') || qs('#room-display-badge');
    const progBadgeEl = qs('#badge-progression') || qs('#room-prog-badge');
    const sbBadgeEl = qs('#badge-smartboard') || qs('#room-sb-badge');
    const openSbLink = qs('#open-smartboard-link');
    const timerValEl = qs('#timer-text') || qs('#timer-value');
    const timerRingEl = qs('#timer-ring');
    const warningBannerWrap = qs('#player-warning-banner');
    const warningBanner = (warningBannerWrap && qs('div', warningBannerWrap)) || warningBannerWrap;
    const stageCol = qs('#room-stage-col') || qs('main section');
    const questionCard = qs('#room-question-card') || qs('main section > div:first-child');
    const answerGrid = qs('#room-answer-grid') || qs('#answer-grid');
    const sidebarEl = qs('#room-sidebar');
    const asideWrap = qs('#standings-panel') || null;
    const asideCountEl = qs('#players-count-pill') || qsa('aside span').find((el) => el.textContent.includes('Players'));
    const asideListEl = qs('#standings-list');
    const cheatCenter = qs('#cheat-alert-center');
    const cheatCountEl = qs('#cheat-count-badge') || qs('#cheat-alert-count');
    const cheatListEl = qs('#cheat-alert-list');
    const lockBtn = qs('#host-lock-btn');
    const ttsBtn = qs('#room-tts-btn');
    const fontBtn = qs('#room-font-btn');
    const fsBtn = qs('#room-fullscreen-btn');
    const sbToggleBtn = qs('#sb-toggle-btn');
    const progToggleBtn = qs('#prog-toggle-btn');
    const pauseBtn = qs('#host-pause-btn') || qs('#pause-btn');
    const revealBtn = qs('#host-reveal-btn') || qs('#reveal-btn');
    const nextBtn = qs('#host-next-btn') || qs('#next-btn');
    const endBtn = qs('#host-end-btn') || qs('#end-quiz-btn');
    const controlsBar = qs('#host-controls-bar');
    const musicBtn = qs('#room-music-btn');
    let bigFont = false;

    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
        else document.exitFullscreen?.().catch(() => {});
      });
    }
    if (fontBtn) {
      fontBtn.addEventListener('click', () => {
        bigFont = !bigFont;
        fontBtn.setAttribute('aria-pressed', String(bigFont));
        fontBtn.classList.toggle('bg-white', bigFont);
        fontBtn.classList.toggle('text-k-purple', bigFont);
        if (currentState) renderState(currentState);
      });
    }
    if (ttsBtn) {
      ttsBtn.addEventListener('click', () => {
        if (!('speechSynthesis' in window)) return showToast('Read-aloud is not supported in this browser.', true);
        window.speechSynthesis.cancel();
        const q = personalizedQuestion || currentState?.currentQuestion;
        if (!q?.prompt) return;
        const utter = new SpeechSynthesisUtterance(q.prompt);
        window.speechSynthesis.speak(utter);
      });
    }

    if (headerPinEl && code) headerPinEl.textContent = headerPinEl.id === 'hdr-pin' ? code : `PIN: ${code}`;
    if (controlsBar) controlsBar.classList.toggle('hidden', !isHost);
    if (isHost && openSbLink && code) {
      openSbLink.href = `/room/${code}?role=smartboard`;
      openSbLink.classList.remove('hidden');
    }
    if (isHost && cheatCenter) cheatCenter.classList.remove('hidden');
    if (isSmartboard) {
      if (sidebarEl) sidebarEl.classList.add('hidden');
      if (asideWrap) asideWrap.classList.add('hidden');
      if (stageCol) stageCol.className = 'lg:col-span-12 space-y-4';
    }

    if (musicBtn) {
      musicBtn.addEventListener('click', () => {
        if (lobbyMusic.isPlaying() || questionMusic.isPlaying()) {
          lobbyMusic.stop();
          questionMusic.stop();
          musicBtn.textContent = '🔇 Music Off';
        } else {
          ensureAudio();
          if (currentState?.status === 'active') questionMusic.start();
          else lobbyMusic.start();
          musicBtn.textContent = '🔊 Music On';
        }
      });
    }

    if (!code || !/^\d{4}$/.test(code)) {
      if (questionCard) {
        questionCard.innerHTML = '<h1 class="font-display font-black text-2xl text-center py-8">Invalid 4-digit Room PIN. <a href="/join" class="text-[#46178F] underline">Join a Room</a></h1>';
      }
      return;
    }

    let currentState = null;
    let personalizedQuestion = null;
    let selectedAnswer = null;
    let timerHandle = null;
    let autoHandle = null;
    let lastLobbyCount = -1;
    let lastStageKey = '';
    let lastResultSfxKey = '';
    let lastPodiumStage = -1;
    let cheatAlerts = [];

    const DISPLAY_SHORT = {
      smartboard_only: 'Smartboard Q',
      player_and_smartboard: 'Player + Board',
      smartboard_question_private_options: 'Private Opts',
    };

    function renderCheatAlerts() {
      if (!isHost || !cheatListEl) return;
      const activeCount = cheatAlerts.filter((a) => !a.dismissed).length;
      if (cheatCountEl) cheatCountEl.textContent = String(activeCount);
      if (cheatAlerts.length === 0) {
        cheatListEl.innerHTML = '<p class="text-xs font-semibold text-[#777785]">No browser focus/tab alerts detected.</p>';
        return;
      }
      cheatListEl.innerHTML = cheatAlerts.slice(0, 20).map((a) => `
        <div class="rounded-2xl p-3 border-2 ${a.dismissed ? 'bg-[#F8F8FB] border-[#E4E4EA] opacity-60' : 'bg-[#FFF1F2] border-[#E21B3C]/40 kahoot-pop-in'} text-xs space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-display font-black text-[#E21B3C] uppercase tracking-wider text-[10px]">STUDENT ALERT</span>
            <span class="font-bold text-[#666678]">${a.timestamp ? new Date(a.timestamp).toLocaleTimeString() : ''}</span>
          </div>
          <div class="flex items-center gap-2">
            <img src="${escHtml(getAvatarUrl(a.avatar))}" alt="" class="w-7 h-7 rounded-full object-cover"/>
            <div class="min-w-0">
              <div class="font-display font-black text-[#1A1A2E] truncate">${escHtml(a.playerName)} <span class="text-[#E21B3C]">(Violations: ${a.totalViolations || 1})</span></div>
              <div class="text-[#555566] font-semibold">Q${String(a.questionNumber || 1).padStart(2, '0')} • ${escHtml(a.activityLabel || a.activityType)}</div>
            </div>
          </div>
          <div class="text-[11px] font-bold text-[#666678]">Room ${escHtml(a.roomCode || code)} • ${escHtml(a.status || 'Suspicious activity detected')}</div>
          ${!a.dismissed ? `
            <div class="flex items-center gap-1.5 pt-1">
              <button type="button" data-cheat-act="dismiss" data-aid="${escHtml(a.id)}" data-pid="${escHtml(a.playerId)}" class="px-2.5 py-1 rounded-lg bg-white border border-[#DCDCE4] font-bold cursor-pointer">Dismiss</button>
              <button type="button" data-cheat-act="warn" data-aid="${escHtml(a.id)}" data-pid="${escHtml(a.playerId)}" class="px-2.5 py-1 rounded-lg bg-[#D89E00] text-white font-bold cursor-pointer">Warn</button>
              <button type="button" data-cheat-act="kick" data-aid="${escHtml(a.id)}" data-pid="${escHtml(a.playerId)}" class="px-2.5 py-1 rounded-lg bg-[#E21B3C] text-white font-bold cursor-pointer">Remove</button>
            </div>` : '<div class="text-[10px] font-bold text-[#777785]">Dismissed</div>'}
        </div>`).join('');

      qsa('[data-cheat-act]', cheatListEl).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const action = btn.dataset.cheatAct;
          const alertId = btn.dataset.aid;
          const playerId = btn.dataset.pid;
          if (action === 'kick' && !window.confirm('Remove this player from the live room?')) return;
          const res = await emitAck(window.__andzeeSocket, 'host:cheat_action', { code, alertId, playerId, action });
          if (res?.ok) {
            if (action === 'dismiss') cheatAlerts.forEach((x) => { if (x.id === alertId) x.dismissed = true; });
            if (action === 'warn') {
              cheatAlerts.forEach((x) => { if (x.id === alertId) { x.warned = true; x.dismissed = true; } });
              showToast('Warning sent to player.');
            }
            if (action === 'kick') {
              cheatAlerts.forEach((x) => { if (x.playerId === playerId) x.dismissed = true; });
              showToast('Player removed from room.');
            }
            renderCheatAlerts();
          }
        });
      });
    }

    let lastTickSec = -1;
    function updateCountdown(endsAt, totalSec, paused = false) {
      clearInterval(timerHandle);
      if (paused) {
        if (timerValEl) timerValEl.textContent = '⏸';
        return;
      }
      if (!endsAt) {
        lastTickSec = -1;
        if (timerValEl) {
          timerValEl.textContent = '--';
          timerValEl.classList.remove('animate-pulse-urgent');
        }
        if (timerRingEl) timerRingEl.setAttribute('stroke', '#46178F');
        return;
      }
      const tick = () => {
        const rem = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
        if (rem > 0 && rem <= 5 && rem !== lastTickSec) {
          lastTickSec = rem;
          playTone('urgentTick');
        }
        if (timerValEl) {
          timerValEl.textContent = String(rem);
          timerValEl.classList.toggle('animate-pulse-urgent', rem > 0 && rem <= 5);
        }
        if (timerRingEl && totalSec > 0) {
          const offset = 125.6 * (1 - rem / totalSec);
          timerRingEl.setAttribute('stroke-dashoffset', String(Math.max(0, Math.min(125.6, offset))));
          timerRingEl.setAttribute('stroke', rem <= 5 ? '#E21B3C' : rem <= 10 ? '#D89E00' : '#46178F');
        }
        if (rem <= 0) clearInterval(timerHandle);
      };
      tick();
      timerHandle = setInterval(tick, 200);
    }

    function renderStandings(state) {
      const players = Array.isArray(state?.players) ? state.players : [];
      const totalPlayers = state?.playerCount ?? players.length;
      if (asideCountEl) asideCountEl.textContent = `${totalPlayers} ${totalPlayers === 1 ? 'Player' : 'Players'}`;
      if (!asideListEl) return;
      if (players.length === 0) {
        asideListEl.innerHTML = '<p class="text-sm text-[#777785] py-4 text-center font-semibold">Waiting for players to join...</p>';
        return;
      }
      asideListEl.innerHTML = players.slice(0, 15).map((p, idx) => {
        const rankBadge = idx === 0 ? 'bg-[#FFC00A] text-[#222222]' : idx === 1 ? 'bg-[#C9CED6] text-[#222222]' : idx === 2 ? 'bg-[#D6833A] text-white' : 'bg-[#E4E4EA] text-[#44444F]';
        const flagBadge = isHost && p.violationCount > 0 ? `<span class="px-1.5 py-0.5 rounded bg-[#FFF1F2] text-[#E21B3C] font-black text-[10px]">⚠ ${p.violationCount}</span>` : '';
        return `
          <div class="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F8F8FB] border border-[#E4E4EA]">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-7 h-7 rounded-full ${rankBadge} flex items-center justify-center font-display font-black text-xs shrink-0">${idx + 1}</span>
              <img src="${escHtml(getAvatarUrl(p.avatar))}" alt="" class="w-8 h-8 rounded-full object-cover shrink-0"/>
              <div class="min-w-0">
                <p class="font-display font-bold text-sm text-[#1A1A2E] truncate flex items-center gap-1">${escHtml(p.nickname)} ${flagBadge}</p>
                <p class="text-xs font-semibold text-[#666678]">${p.answered ? 'Answered' : p.connectionState === 'reconnecting' ? 'Reconnecting' : 'Ready'}</p>
              </div>
            </div>
            <span class="font-display font-black text-base text-[#46178F] shrink-0">${Number(p.score || 0).toLocaleString()}</span>
          </div>`;
      }).join('');
    }

    function syncControlBadges(state) {
      const dm = state.displayMode || 'smartboard_only';
      const pm = state.progressionMode || 'manual';
      const sb = state.smartBoardMode !== false;
      if (dispBadgeEl) dispBadgeEl.textContent = DISPLAY_SHORT[dm] || dm;
      if (progBadgeEl) {
        progBadgeEl.textContent = pm === 'auto' ? 'AUTO' : 'MANUAL';
        progBadgeEl.className = `hidden md:inline-flex px-2.5 py-1 rounded-full font-display font-extrabold text-[11px] ${pm === 'auto' ? 'bg-[#DCFCE7] text-[#26890C]' : 'bg-[#EFF6FF] text-[#1368CE]'}`;
      }
      if (sbBadgeEl) {
        sbBadgeEl.textContent = sb ? 'SB ON' : 'SB OFF';
        sbBadgeEl.className = `hidden md:inline-flex px-2.5 py-1 rounded-full font-display font-extrabold text-[11px] ${sb ? 'bg-[#DCFCE7] text-[#26890C]' : 'bg-[#FFF1F2] text-[#E21B3C]'}`;
      }
      if (sbToggleBtn) {
        sbToggleBtn.textContent = `📺 Smartboard: ${sb ? 'ON' : 'OFF'}`;
        sbToggleBtn.className = `cursor-pointer px-3 py-2 rounded-xl font-display font-extrabold text-xs ${sb ? 'bg-[#DCFCE7] text-[#26890C]' : 'bg-[#FFF1F2] text-[#E21B3C]'}`;
      }
      if (progToggleBtn) {
        progToggleBtn.textContent = `Progression: ${pm.toUpperCase()}`;
        progToggleBtn.className = `cursor-pointer px-3 py-2 rounded-xl font-display font-extrabold text-xs ${pm === 'auto' ? 'bg-[#DCFCE7] text-[#26890C]' : 'bg-[#EFF6FF] text-[#1368CE]'}`;
      }
      if (pauseBtn) {
        pauseBtn.textContent = state.status === 'paused' ? 'Resume' : 'Pause';
        pauseBtn.disabled = state.status !== 'active' && state.status !== 'paused';
      }
      if (revealBtn) {
        revealBtn.disabled = state.status !== 'active';
      }
    }

    function renderIntermediateLeaderboard(state) {
      const topPlayers = (state.players || []).slice(0, 6);
      if (topPlayers.length === 0) return '';
      return `
        <div class="mt-6 pt-6 border-t-2 border-[#E4E4EA] space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="font-display font-black text-2xl sm:text-3xl text-[#1A1A2E]">🏆 Leaderboard</h2>
            <span id="auto-advance-pill" class="px-3.5 py-1.5 rounded-full bg-[#F4F0FA] text-[#46178F] font-display font-black text-xs">${
              state.progressionMode === 'auto' && state.autoAdvanceAt ? 'Next question shortly...' : 'Waiting for Host'
            }</span>
          </div>
          <div class="space-y-3">
            ${topPlayers.map((p, idx) => {
              const medallion = idx === 0 ? 'bg-[#FFC00A] text-[#222222]' : idx === 1 ? 'bg-[#C9CED6] text-[#222222]' : idx === 2 ? 'bg-[#D6833A] text-white' : 'bg-[#E4E4EA] text-[#44444F]';
              const delta = p.rankDelta > 0
                ? `<span class="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#26890C] font-black text-xs">▲ +${p.rankDelta}</span>`
                : p.rankDelta < 0
                  ? `<span class="px-2 py-0.5 rounded-full bg-[#FFF1F2] text-[#E21B3C] font-black text-xs">▼ ${Math.abs(p.rankDelta)}</span>`
                  : '<span class="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#777785] font-bold text-xs">—</span>';
              return `
                <div class="kahoot-row-slide rounded-2xl p-4 sm:p-5 bg-[#F8F8FB] border-2 ${idx === 0 ? 'border-[#FFC00A] bg-[#FFFDF2]' : 'border-[#E4E4EA]'} flex items-center justify-between gap-4" style="animation-delay:${idx * 75}ms">
                  <div class="flex items-center gap-4 min-w-0">
                    <span class="w-11 h-11 rounded-2xl ${medallion} font-display font-black text-xl flex items-center justify-center shrink-0">${idx + 1}</span>
                    <img src="${escHtml(getAvatarUrl(p.avatar))}" alt="" class="w-12 h-12 rounded-full object-cover ring-2 ring-white shadow shrink-0"/>
                    <div class="min-w-0">
                      <div class="font-display font-black text-xl sm:text-2xl text-[#1A1A2E] truncate max-w-[180px] sm:max-w-[340px]">${escHtml(p.nickname)}</div>
                      <div class="flex items-center gap-2 mt-0.5">${delta} <span class="text-xs font-bold text-[#666678]">${p.lastCorrect ? '✓ Correct' : ''}</span></div>
                    </div>
                  </div>
                  <div class="font-display font-black text-2xl sm:text-3xl text-[#46178F] tabular-nums shrink-0">${Number(p.score || 0).toLocaleString()}</div>
                </div>`;
            }).join('')}
          </div>
        </div>`;
    }

    function renderState(state) {
      currentState = state;
      if (!state) return;
      clearInterval(autoHandle);
      syncControlBadges(state);
      renderStandings(state);

      if (state.status === 'lobby') {
        questionMusic.stop();
        lobbyMusic.start();
        const cnt = Number(state.playerCount || 0);
        if (lastLobbyCount >= 0 && cnt > lastLobbyCount) playTone('join');
        else if (lastLobbyCount >= 0 && cnt < lastLobbyCount) playTone('leave');
        if (musicBtn) musicBtn.textContent = lobbyMusic.isPlaying() ? '🔊 Music On' : '🔇 Music';
      } else if (state.status === 'active') {
        lobbyMusic.stop();
        questionMusic.start();
        const activeKey = `${state.status}:${state.questionIndex}`;
        if (activeKey !== lastStageKey) playTone('next');
        if (musicBtn) musicBtn.textContent = questionMusic.isPlaying() ? '🔊 Music On' : '🔇 Music';
      } else {
        lobbyMusic.stop();
        questionMusic.stop();
        if (musicBtn) musicBtn.textContent = '🔇 Music';
      }

      if (headerPinEl) headerPinEl.textContent = headerPinEl.id === 'hdr-pin' ? state.code : `PIN: ${state.code}`;
      if (headerQEl) {
        headerQEl.textContent = state.status === 'lobby'
          ? 'Lobby'
          : state.status === 'completed'
            ? 'Final Podium'
            : `Question ${(state.questionIndex || 0) + 1} of ${state.totalQuestions || 1}`;
      }

      // Smartboard OFF Standby Mode (Presentation-only; gameplay continues!)
      if (isSmartboard && state.smartBoardMode === false) {
        updateCountdown(null, 0);
        if (questionCard) {
          questionCard.innerHTML = `
            <div class="bg-kahoot-lobby text-white rounded-3xl p-12 text-center space-y-4 kahoot-pop-in">
              <div class="text-5xl">📺</div>
              <span class="inline-block px-4 py-1.5 rounded-full bg-white/15 font-display font-black text-xs uppercase tracking-widest">Smartboard Standby</span>
              <h1 class="font-display font-black text-3xl sm:text-5xl">Display Paused by Host</h1>
              <p class="text-lg font-semibold text-white/85 max-w-xl mx-auto">The quiz is still live! Keep submitting answers on your devices — presentation will resume immediately when toggled ON.</p>
            </div>`;
        }
        if (answerGrid) answerGrid.innerHTML = '';
        return;
      }

      // 1. LOBBY
      if (state.status === 'lobby') {
        updateCountdown(null, 0);
        const players = Array.isArray(state.players) ? state.players : [];
        if (questionCard && lastStageKey !== 'lobby') {
          lastStageKey = 'lobby';
          questionCard.innerHTML = `
            <div class="bg-kahoot-lobby text-white rounded-3xl p-8 text-center space-y-5 kahoot-pop-in">
              <span class="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/15 font-display font-black text-xs uppercase tracking-wider">
                LIVE LOBBY • ${(MODE_META[state.mode]?.label || state.mode).toUpperCase()}
              </span>
              <h1 class="font-display font-black text-3xl sm:text-4xl">${escHtml(state.quizTitle || 'Live Quiz')}</h1>
              <div class="inline-flex flex-wrap items-center justify-center gap-4 px-7 py-4 rounded-2xl bg-white text-[#1A1A2E] shadow-2xl">
                <span class="font-display font-black text-xs uppercase tracking-widest text-[#666678]">4-DIGIT PIN</span>
                <span class="font-display font-black text-4xl sm:text-5xl tracking-[0.25em] text-[#46178F]">${escHtml(state.code)}</span>
                <button type="button" id="copy-pin-btn" class="px-3.5 py-2 rounded-xl btn-3d btn-3d-purple font-display font-extrabold text-xs cursor-pointer">Copy PIN</button>
              </div>
              ${isHost ? `
                <div class="pt-2">
                  <button type="button" id="lobby-start-btn" class="btn-3d btn-3d-green px-8 h-14 rounded-xl font-black text-lg cursor-pointer shadow-xl">Start Quiz ▶</button>
                </div>` : ''}
              <p class="font-semibold text-white/85 text-sm">${isHost ? 'Share this 4-digit PIN (or open Smartboard link above) and press Start Quiz.' : 'You are in! Waiting for the host to launch Question 1.'}</p>
            </div>`;
          qs('#lobby-start-btn', questionCard)?.addEventListener('click', async () => {
            const btn = qs('#lobby-start-btn', questionCard);
            if (btn) btn.disabled = true;
            const res = await emitAck(window.__andzeeSocket, 'game:start', { code });
            if (!res?.ok) {
              showToast(res?.error || 'Could not start quiz yet.', true);
              if (btn) btn.disabled = false;
            }
          });
          const copyBtn = qs('#copy-pin-btn', questionCard);
          if (copyBtn) {
            copyBtn.addEventListener('click', () => {
              navigator.clipboard?.writeText(state.code).catch(() => {});
              copyBtn.textContent = 'Copied!';
              playTone('pop');
              setTimeout(() => { copyBtn.textContent = 'Copy PIN'; }, 1500);
            });
          }
        }
        if (answerGrid && lastLobbyCount !== players.length) {
          lastLobbyCount = players.length;
          answerGrid.innerHTML = players.length === 0
            ? '<div class="col-span-full card-raised rounded-2xl text-center py-8 text-[#666678] font-display font-bold kahoot-pop-in">Waiting for players to enter the arena...</div>'
            : players.map((p, idx) => `
                <div class="kahoot-player-chip card-raised rounded-2xl p-4 border border-[#E4E4EA] flex items-center gap-3" style="animation-delay:${Math.min(idx, 12) * 45}ms">
                  <img src="${escHtml(getAvatarUrl(p.avatar))}" alt="" class="w-11 h-11 rounded-full object-cover ring-2 ring-[#46178F]/30"/>
                  <div class="min-w-0">
                    <div class="font-display font-black text-base text-[#1A1A2E] truncate">${escHtml(p.nickname)}</div>
                    <div class="text-xs font-bold text-[#26890C]">Joined</div>
                  </div>
                </div>`).join('');
        }
        if (isHost && nextBtn) nextBtn.textContent = 'Start Quiz ▶';
        return;
      }

      // 2. COMPLETED — SEQUENTIAL TOP-3 WINNER REVEAL (3rd -> 2nd -> 1st)
      if (state.status === 'finished' || state.status === 'completed') {
        lastLobbyCount = -1;
        updateCountdown(null, 0);
        const stage = Number(state.podiumStage || 0);
        const revealed = Array.isArray(state.revealedPodium) ? state.revealedPodium : [];
        const p3 = revealed.find((w) => w.rank === 3) || null;
        const p2 = revealed.find((w) => w.rank === 2) || null;
        const p1 = revealed.find((w) => w.rank === 1) || null;

        if (stage !== lastPodiumStage) {
          if (stage >= 1 && stage <= 2) playTone('lock');
          if (stage === 3) {
            playTone('podium');
            launchConfetti(70);
          }
          lastPodiumStage = stage;
        }

        if (questionCard) {
          questionCard.innerHTML = `
            <div class="bg-kahoot-stage text-white rounded-3xl p-6 sm:p-10 text-center space-y-6 kahoot-pop-in">
              <span class="inline-block px-4 py-1.5 rounded-full bg-white/15 font-display font-black text-xs uppercase tracking-widest">
                ${stage === 0 ? 'AND THE WINNERS ARE...' : stage === 1 ? '3RD PLACE REVEALED!' : stage === 2 ? '2ND PLACE REVEALED!' : 'CHAMPION CROWNED!'}
              </span>
              <h1 class="font-display font-black text-3xl sm:text-5xl">Sequential Final Podium</h1>

              ${stage === 0 ? `
                <div class="py-10 space-y-3">
                  <div class="text-6xl kahoot-crown-bob">🏆</div>
                  <p class="text-lg font-bold text-white/85">${isHost ? 'Click Reveal Next Winner below to announce 3rd, 2nd, then Champion!' : 'Host is about to unveil the Top 3 Champions...'}</p>
                </div>` : `
                <div class="grid grid-cols-3 gap-4 items-end max-w-2xl mx-auto pt-4">
                  <div class="flex flex-col items-center min-h-[170px] justify-end">
                    ${p2 ? `
                      <div class="kahoot-podium-2 w-full flex flex-col items-center">
                        <img src="${escHtml(getAvatarUrl(p2.avatar))}" alt="" class="w-12 h-12 rounded-full object-cover ring-4 ring-[#C9CED6] mb-2"/>
                        <div class="font-display font-black text-base sm:text-lg mb-2 truncate max-w-full">${escHtml(p2.nickname)}</div>
                        <div class="w-full h-32 rounded-t-2xl bg-[#C9CED6] text-[#222222] flex flex-col items-center justify-center p-3 shadow-xl">
                          <span class="text-2xl font-black">#2</span>
                          <span class="font-display font-extrabold text-xs mt-1">${Number(p2.score || 0).toLocaleString()} pts</span>
                        </div>
                      </div>` : '<div class="text-xs font-bold text-white/40 pb-6">#2 Locked</div>'}
                  </div>

                  <div class="flex flex-col items-center min-h-[230px] justify-end">
                    ${p1 ? `
                      <div class="kahoot-podium-1 w-full flex flex-col items-center">
                        <div class="text-4xl kahoot-crown-bob mb-1">👑</div>
                        <img src="${escHtml(getAvatarUrl(p1.avatar))}" alt="" class="w-16 h-16 rounded-full object-cover ring-4 ring-[#FFD12D] mb-2 shadow-xl"/>
                        <div class="font-display font-black text-xl sm:text-2xl text-[#FFD12D] mb-2 truncate max-w-full">${escHtml(p1.nickname)}</div>
                        <div class="w-full h-44 rounded-t-2xl bg-[#FFC00A] text-[#222222] flex flex-col items-center justify-center p-3 shadow-2xl">
                          <span class="text-3xl sm:text-4xl font-black">#1</span>
                          <span class="font-display font-black text-sm mt-1">${Number(p1.score || 0).toLocaleString()} pts</span>
                        </div>
                      </div>` : '<div class="text-xs font-bold text-white/40 pb-6">#1 Champion Locked</div>'}
                  </div>

                  <div class="flex flex-col items-center min-h-[140px] justify-end">
                    ${p3 ? `
                      <div class="kahoot-podium-3 w-full flex flex-col items-center">
                        <img src="${escHtml(getAvatarUrl(p3.avatar))}" alt="" class="w-11 h-11 rounded-full object-cover ring-4 ring-[#D6833A] mb-2"/>
                        <div class="font-display font-black text-sm sm:text-base mb-2 truncate max-w-full">${escHtml(p3.nickname)}</div>
                        <div class="w-full h-24 rounded-t-2xl bg-[#D6833A] text-white flex flex-col items-center justify-center p-3 shadow-lg">
                          <span class="text-xl font-black">#3</span>
                          <span class="font-display font-extrabold text-xs mt-1">${Number(p3.score || 0).toLocaleString()} pts</span>
                        </div>
                      </div>` : '<div class="text-xs font-bold text-white/40 pb-6">#3 Locked</div>'}
                  </div>
                </div>`}

              ${isHost ? `
                <div class="flex flex-wrap items-center justify-center gap-3 pt-4">
                  ${stage < 3 ? `<button id="podium-next-btn" type="button" class="cursor-pointer px-6 py-3 rounded-xl btn-3d btn-3d-gold font-display font-black text-sm">Reveal ${stage === 0 ? '3rd Place' : stage === 1 ? '2nd Place' : 'Champion (#1)'} ▶</button>` : ''}
                  ${stage < 3 ? `<button id="podium-auto-btn" type="button" class="cursor-pointer px-5 py-3 rounded-xl btn-3d btn-3d-white font-display font-extrabold text-sm">${state.podiumAuto ? 'Pause Auto Reveal' : 'Auto Reveal Sequence'}</button>` : ''}
                  <button id="download-report-btn" type="button" class="cursor-pointer px-5 py-3 rounded-xl btn-3d btn-3d-blue font-display font-extrabold text-sm">Download Report (CSV)</button>
                  <a href="/host" class="px-5 py-3 rounded-xl btn-3d btn-3d-green font-display font-extrabold text-sm">Host Another Match</a>
                </div>` : '<div class="pt-3"><a href="/join" class="inline-flex px-5 py-2.5 rounded-xl bg-white/15 font-display font-bold text-sm">Back to Join</a></div>'}
            </div>`;

          qs('#podium-next-btn', questionCard)?.addEventListener('click', () => {
            emitAck(window.__andzeeSocket, 'host:podium_next', { code });
          });
          qs('#podium-auto-btn', questionCard)?.addEventListener('click', () => {
            emitAck(window.__andzeeSocket, 'host:podium_auto', { code, auto: !state.podiumAuto });
          });
          qs('#download-report-btn', questionCard)?.addEventListener('click', () => {
            const safe = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
            const rep = state.teacherReport;
            const rows = [];
            rows.push(['STUDENT SUMMARY']);
            rows.push(['Rank', 'Name', 'Score', 'Correct', 'Total Graded', 'Accuracy %', 'Violations', 'Status']);
            const students = rep?.students?.length
              ? rep.students
              : (state.players || []).map((p, idx) => ({
                  rank: p.rank || idx + 1,
                  nickname: p.nickname,
                  score: p.score || 0,
                  correct: '',
                  totalGraded: '',
                  accuracyPct: '',
                  violations: p.violationCount || 0,
                  status: p.disconnected ? 'Disconnected' : 'Online',
                }));
            for (const s of students) {
              rows.push([s.rank, s.nickname, s.score, s.correct, s.totalGraded, s.accuracyPct !== '' ? `${s.accuracyPct}%` : '', s.violations, s.status]);
            }
            if (rep?.questions?.length) {
              rows.push([]);
              rows.push(['QUESTION BREAKDOWN']);
              rows.push(['Q#', 'Type', 'Prompt', 'Answered', 'Correct', '% Correct', 'Top Response']);
              for (const qq of rep.questions) {
                rows.push([qq.number, qq.type, qq.prompt, qq.answered, qq.correct, `${qq.correctPct}%`, qq.topResponse || '']);
              }
            }
            const csv = rows.map((r) => r.map(safe).join(',')).join('\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `andzee-report-${state.code || code}.csv`;
            a.click();
            showToast('Teacher report CSV downloaded!');
          });
        }
        if (answerGrid) answerGrid.innerHTML = '';
        return;
      }

      // 3. ACTIVE / PAUSED / RESULTS
      lastLobbyCount = -1;
      const q = personalizedQuestion
        ? { ...(state.currentQuestion || {}), ...personalizedQuestion }
        : state.currentQuestion;
      if (!q) return;

      const stageKey = `${state.status}:${state.questionIndex}`;
      const isNewStage = stageKey !== lastStageKey;
      lastStageKey = stageKey;

      const totalSecs = Math.round((q.durationMs || 20000) / 1000);
      updateCountdown(q.deadlineAt || q.endsAt, totalSecs, state.status === 'paused');

      const dm = state.displayMode || 'smartboard_only';
      const smartboardActive = state.smartBoardMode !== false;
      const hideQuestionOnPlayer = !isHost && !isSmartboard && smartboardActive && (dm === 'smartboard_only' || dm === 'smartboard_question_private_options');
      const hideOptionTextOnPlayer = !isHost && !isSmartboard && smartboardActive && dm === 'smartboard_only';

      if (sidebarEl && !isHost && !isSmartboard) {
        sidebarEl.classList.toggle('hidden', state.status === 'active');
        sidebarEl.classList.toggle('lg:block', state.status === 'active');
      }
      if (lockBtn) {
        const locked = Boolean(state.antiCheat?.roomLocked);
        lockBtn.textContent = locked ? '🔒 Locked' : '🔓 Unlocked';
        lockBtn.className = `cursor-pointer h-9 sm:h-10 px-3 rounded-md font-display font-extrabold text-xs ${locked ? 'bg-k-red text-white' : 'btn-3d btn-3d-lilac'}`;
      }
      if (questionCard) {
        const showExpl = state.status === 'results' && !hideQuestionOnPlayer && q.explanation;
        questionCard.innerHTML = `
          <div class="${isNewStage ? 'kahoot-pop-in' : ''}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:py-1 rounded-full bg-[#F4F0FA] text-[#46178F] font-display font-black text-[11px] sm:text-xs">${escHtml(state.quizTitle || 'Quiz Arena')}</span>
              <span class="px-2.5 py-0.5 sm:py-1 rounded-full bg-[#F2F2F7] text-[#555566] font-display font-extrabold text-[11px] sm:text-xs">${state.answeredCount || 0}/${state.playerCount || 0} answered</span>
            </div>
            ${state.status === 'paused' ? '<div class="mt-2 px-4 py-1.5 rounded-xl bg-[#FFF7ED] text-[#D89E00] text-center font-display font-black text-xs sm:text-sm">⏸ MATCH PAUSED BY HOST</div>' : ''}
            ${!hideQuestionOnPlayer && q.mediaUrl ? `<div class="mt-2 flex justify-center">${renderMediaHtml(q.mediaUrl, q.mediaType)}</div>` : ''}
            <h1 class="font-display font-black ${bigFont ? 'text-xl sm:text-5xl' : 'text-lg sm:text-4xl'} text-[#1A1A2E] text-center py-2.5 sm:py-5 leading-snug">${
              hideQuestionOnPlayer
                ? 'Look at the Smartboard &amp; tap your answer!'
                : escHtml(q.prompt || personalizedQuestion?.prompt || 'Question')
            }</h1>
            ${showExpl ? `<div class="mb-3 rounded-xl bg-[#F4F0FA] border-2 border-[#46178F]/20 px-4 py-3 text-left"><div class="text-[11px] font-black uppercase tracking-wider text-[#46178F] mb-0.5">Explanation</div><p class="text-sm font-bold text-[#1A1A2E]">${escHtml(q.explanation)}</p></div>` : ''}
            ${state.status === 'results' && Array.isArray(q.responseBreakdown) && q.responseBreakdown.length && (q.type === 'poll' || q.type === 'word_cloud') ? `
              <div class="mb-3 rounded-xl bg-k-gray p-4 text-left space-y-2">
                <div class="text-[11px] font-black uppercase tracking-wider text-[#46178F]">${q.type === 'word_cloud' ? 'Class Word Cloud' : 'Poll Results'}</div>
                ${q.type === 'word_cloud'
                  ? `<div class="flex flex-wrap gap-2">${q.responseBreakdown.map((r) => `<span class="rounded-full bg-white px-3 py-1 font-black text-k-purple shadow-sm" style="font-size:${Math.min(28, 13 + r.count * 3)}px">${escHtml(r.label)} <span class="text-xs opacity-60">×${r.count}</span></span>`).join('')}</div>`
                  : (() => {
                      const maxC = Math.max(1, ...q.responseBreakdown.map((r) => r.count));
                      return q.responseBreakdown.map((r) => `<div><div class="flex justify-between text-xs font-bold mb-0.5"><span>${escHtml(r.label)}</span><span>${r.count}</span></div><div class="h-3 rounded-full bg-white overflow-hidden"><div class="h-full bg-k-purple rounded-full" style="width:${Math.round((r.count / maxC) * 100)}%"></div></div></div>`).join('');
                    })()}
              </div>` : ''}
            ${state.status === 'results' ? renderIntermediateLeaderboard(state) : ''}
          </div>`;

        if (state.status === 'results' && state.progressionMode === 'auto' && state.autoAdvanceAt) {
          const pill = qs('#auto-advance-pill', questionCard);
          const updateAutoPill = () => {
            const rem = Math.max(0, Math.ceil((state.autoAdvanceAt - Date.now()) / 1000));
            if (pill) pill.textContent = `Next question in ${rem}s...`;
          };
          updateAutoPill();
          autoHandle = setInterval(updateAutoPill, 300);
        }
      }

      const tileClasses = ['btn-3d-red', 'btn-3d-blue', 'btn-3d-gold', 'btn-3d-green'];
      const shapes = ['▲', '◆', '●', '■'];
      const options = Array.isArray(q.options) && q.options.length > 0
        ? q.options
        : Array.from({ length: q.optionCount || 4 }, (_, i) => `Option ${i + 1}`);
      const allowedCorrect = Array.isArray(q.correctIndices) && q.correctIndices.length > 0
        ? q.correctIndices
        : (Number.isInteger(q.correctIndex) ? [q.correctIndex] : []);
      const effectivePicked = selectedAnswer ?? q.ownAnswer?.answerIndex ?? null;

      if (answerGrid) {
        const qType = q.type || 'mcq';
        if (qType === 'type_answer' || qType === 'word_cloud') {
          answerGrid.className = 'block';
          const lockedOut = isHost || isSmartboard || selectedAnswer !== null || state.status !== 'active';
          answerGrid.innerHTML = state.status === 'results' && qType === 'type_answer' && Array.isArray(q.acceptedAnswers)
            ? `<div class="rounded-xl bg-k-green/10 border-2 border-k-green p-4 text-center"><div class="text-xs font-black uppercase text-k-green">Accepted Answers</div><div class="mt-1 text-lg font-black text-k-ink">${q.acceptedAnswers.map((a) => escHtml(a)).join(' · ')}</div></div>`
            : `<form id="room-text-form" class="rounded-xl bg-white p-4 card-shadow flex flex-col sm:flex-row gap-2">
                <input id="room-text-input" type="text" maxlength="${qType === 'word_cloud' ? 50 : 120}" ${lockedOut ? 'disabled' : ''} placeholder="${qType === 'word_cloud' ? 'Type a word or short phrase…' : 'Type your answer…'}"
                  class="h-12 flex-1 rounded-md border-2 border-black/15 px-3 font-bold text-k-ink focus:border-k-purple focus:outline-none"/>
                <button type="submit" ${lockedOut ? 'disabled' : ''} class="btn-3d btn-3d-purple h-12 px-6 rounded-md font-bold cursor-pointer">${selectedAnswer !== null ? 'Submitted ✓' : 'Submit'}</button>
              </form>`;
          qs('#room-text-form', answerGrid)?.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const val = (qs('#room-text-input', answerGrid)?.value || '').trim();
            if (!val) return showToast('Enter an answer first.', true);
            selectedAnswer = 0;
            playTone('lock');
            renderState(currentState);
            const res = await emitAck(window.__andzeeSocket, 'game:answer', { code, answerText: val, questionId: q.id || q.questionId });
            if (!res?.ok) showToast(res?.error || 'Could not submit answer.', true);
          });
        } else if (qType === 'slider') {
          answerGrid.className = 'block';
          const sMin = Number.isFinite(q.sliderMin) ? q.sliderMin : 0;
          const sMax = Number.isFinite(q.sliderMax) ? q.sliderMax : 100;
          const mid = Math.round((sMin + sMax) / 2);
          const lockedOut = isHost || isSmartboard || selectedAnswer !== null || state.status !== 'active';
          answerGrid.innerHTML = `<div class="rounded-xl bg-white p-5 card-shadow space-y-3 text-center">
            <div id="room-slider-val" class="text-4xl font-black text-k-purple">${state.status === 'results' && Number.isFinite(q.sliderCorrect) ? `Target: ${q.sliderCorrect}` : mid}</div>
            <input id="room-slider-inp" type="range" min="${sMin}" max="${sMax}" value="${mid}" ${lockedOut ? 'disabled' : ''} class="w-full accent-k-purple"/>
            <div class="flex justify-between text-xs font-bold text-k-ink/50"><span>${sMin}</span><span>${sMax}</span></div>
            <button id="room-slider-submit" type="button" ${lockedOut ? 'disabled' : ''} class="btn-3d btn-3d-purple h-11 px-8 rounded-md font-bold cursor-pointer">${selectedAnswer !== null ? 'Submitted ✓' : 'Lock In Guess'}</button>
          </div>`;
          const sInp = qs('#room-slider-inp', answerGrid);
          sInp?.addEventListener('input', () => {
            const vEl = qs('#room-slider-val', answerGrid);
            if (vEl) vEl.textContent = sInp.value;
          });
          qs('#room-slider-submit', answerGrid)?.addEventListener('click', async () => {
            const num = Number(sInp?.value ?? mid);
            selectedAnswer = 0;
            playTone('lock');
            renderState(currentState);
            const res = await emitAck(window.__andzeeSocket, 'game:answer', { code, answerNumber: num, questionId: q.id || q.questionId });
            if (!res?.ok) showToast(res?.error || 'Could not submit guess.', true);
          });
        } else if (qType === 'ordering') {
          answerGrid.className = 'block';
          const items = options.map((opt, idx) => ({ idx, text: typeof opt === 'string' ? opt : opt?.text ?? `Item ${idx + 1}` }));
          let curOrder = items.map((_, i) => i);
          const lockedOut = isHost || isSmartboard || selectedAnswer !== null || state.status !== 'active';
          const paintOrder = () => {
            if (state.status === 'results' && Array.isArray(q.correctOrder)) {
              answerGrid.innerHTML = `<div class="rounded-xl bg-k-green/10 border-2 border-k-green p-4 space-y-2"><div class="text-xs font-black uppercase text-k-green">Correct Order</div>${q.correctOrder.map((t, i) => `<div class="rounded-lg bg-white px-3 py-2 font-bold">${i + 1}. ${escHtml(t)}</div>`).join('')}</div>`;
              return;
            }
            answerGrid.innerHTML = `<div class="rounded-xl bg-white p-4 card-shadow space-y-2">
              <div class="text-xs font-black uppercase text-k-ink/55">Arrange in the correct order</div>
              ${curOrder.map((origIdx, pos) => `
                <div class="flex items-center justify-between gap-2 rounded-lg bg-k-gray p-3 font-bold">
                  <span>${pos + 1}. ${escHtml(items[origIdx].text)}</span>
                  <div class="flex gap-1">
                    <button type="button" data-ord-up="${pos}" ${lockedOut || pos === 0 ? 'disabled' : ''} class="h-8 w-8 rounded bg-white border font-black cursor-pointer">↑</button>
                    <button type="button" data-ord-dn="${pos}" ${lockedOut || pos === curOrder.length - 1 ? 'disabled' : ''} class="h-8 w-8 rounded bg-white border font-black cursor-pointer">↓</button>
                  </div>
                </div>`).join('')}
              <button id="room-order-submit" type="button" ${lockedOut ? 'disabled' : ''} class="btn-3d btn-3d-purple w-full h-11 rounded-md font-bold cursor-pointer">${selectedAnswer !== null ? 'Submitted ✓' : 'Submit Order'}</button>
            </div>`;
            qsa('[data-ord-up]', answerGrid).forEach((b) => b.addEventListener('click', () => {
              const p = Number(b.dataset.ordUp);
              if (p > 0) { [curOrder[p - 1], curOrder[p]] = [curOrder[p], curOrder[p - 1]]; paintOrder(); }
            }));
            qsa('[data-ord-dn]', answerGrid).forEach((b) => b.addEventListener('click', () => {
              const p = Number(b.dataset.ordDn);
              if (p < curOrder.length - 1) { [curOrder[p + 1], curOrder[p]] = [curOrder[p], curOrder[p + 1]]; paintOrder(); }
            }));
            qs('#room-order-submit', answerGrid)?.addEventListener('click', async () => {
              selectedAnswer = 0;
              playTone('lock');
              const res = await emitAck(window.__andzeeSocket, 'game:answer', { code, answerOrder: curOrder, questionId: q.id || q.questionId });
              if (!res?.ok) showToast(res?.error || 'Could not submit order.', true);
              renderState(currentState);
            });
          };
          paintOrder();
        } else {
          answerGrid.className = 'grid grid-cols-2 gap-2 sm:gap-4';
          const canPlayResultSfx = state.status === 'results' && lastResultSfxKey !== `res:${state.questionIndex}` && allowedCorrect.length > 0 && qType === 'mcq';
          if (canPlayResultSfx) {
            lastResultSfxKey = `res:${state.questionIndex}`;
            const didWin = typeof q.ownAnswer?.isCorrect === 'boolean'
              ? q.ownAnswer.isCorrect
              : (effectivePicked !== null && allowedCorrect.includes(effectivePicked));
            if (effectivePicked !== null || typeof q.ownAnswer?.isCorrect === 'boolean') {
              if (didWin) {
                playTone('correct');
                launchConfetti(26);
              } else {
                playTone('wrong');
              }
            }
          }
          answerGrid.innerHTML = options.map((opt, idx) => {
            const optText = hideOptionTextOnPlayer
              ? `Choice ${['A', 'B', 'C', 'D', 'E', 'F'][idx] || idx + 1}`
              : (typeof opt === 'string' ? opt : opt?.text ?? `Option ${idx + 1}`);
            const isPicked = effectivePicked === idx;
            const isCorrect = state.status === 'results' && qType === 'mcq' && allowedCorrect.includes(idx);
            const dimWrong = state.status === 'results' && qType === 'mcq' && !allowedCorrect.includes(idx);
            const slamClass = isNewStage && state.status !== 'results' ? 'kahoot-tile-slam' : '';
            const slamDelay = isNewStage && state.status !== 'results' ? `style="animation-delay:${idx * 50}ms"` : '';
            return `
              <button type="button" data-ans-idx="${idx}" ${isHost || isSmartboard || effectivePicked !== null || state.status !== 'active' ? 'disabled' : ''} ${slamDelay}
                class="btn-3d cursor-pointer ${slamClass} ${tileClasses[idx % 4]} rounded-xl sm:rounded-2xl p-3 sm:p-6 min-h-[68px] sm:min-h-[84px] text-left flex items-center justify-between gap-2 sm:gap-4 text-white transition-all ${
                  isPicked ? 'ring-4 ring-white' : ''
                } ${isCorrect ? 'kahoot-correct-pop ring-4 ring-[#66bf39]' : ''} ${dimWrong ? 'opacity-40 scale-95' : ''}">
                <div class="flex items-center gap-2 sm:gap-3.5 min-w-0">
                  <span class="w-8 h-8 sm:w-11 sm:h-11 rounded-lg sm:rounded-xl bg-black/20 flex items-center justify-center shrink-0 font-black text-sm sm:text-xl">${shapes[idx % 4]}</span>
                  <span class="font-display font-black ${bigFont ? 'text-base sm:text-2xl' : 'text-sm sm:text-xl'} leading-tight line-clamp-2">${escHtml(optText)}</span>
                </div>
                ${isCorrect ? '<svg viewBox="0 0 24 24" class="w-5 h-5 sm:w-6 sm:h-6 shrink-0" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
              </button>`;
          }).join('');

          if (!isHost && !isSmartboard && state.status === 'active') {
            qsa('[data-ans-idx]', answerGrid).forEach((btn) => {
              btn.addEventListener('click', async () => {
                const idx = Number(btn.dataset.ansIdx);
                selectedAnswer = idx;
                playTone('lock');
                renderState(currentState);
                const res = await emitAck(window.__andzeeSocket, 'game:answer', {
                  code,
                  answerIndex: idx,
                  questionId: q.id || q.questionId,
                });
                if (!res?.ok) showToast(res?.error || 'Could not submit answer.', true);
              });
            });
          }
        }
      }

      if (isHost && nextBtn) nextBtn.textContent = 'Next Question →';
    }

    // Player Browser Tab / Focus Anti-Cheat Monitoring (instant on laptop & mobile via Socket.IO + HTTP Beacon)
    if (!isHost && !isSmartboard) {
      const lastByType = {};
      const reportActivity = (activityType) => {
        if (!currentState || currentState.status !== 'active') return;
        const now = Date.now();
        if (now - (lastByType[activityType] || 0) < 600) return;
        lastByType[activityType] = now;
        try {
          window.__andzeeSocket?.emit('player:activity', { code, activityType, timestamp: now });
        } catch {}
        try {
          const payload = JSON.stringify({
            code,
            playerToken: playerSession?.token || '',
            participantId: playerSession?.playerId || '',
            activityType,
          });
          if (typeof navigator.sendBeacon === 'function') {
            navigator.sendBeacon('/api/realtime/activity', new Blob([payload], { type: 'application/json' }));
          } else {
            fetch('/api/realtime/activity', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: payload,
              keepalive: true,
            }).catch(() => {});
          }
        } catch {}
      };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) reportActivity('tab_switch');
      });
      window.addEventListener('pagehide', () => reportActivity('background'));
      window.addEventListener('blur', () => reportActivity('window_blur'));
      document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement) reportActivity('fullscreen_exit');
      });
    }

    try {
      const socket = await connectSocket();
      socket.on('room:state', (st) => {
        if (currentState && currentState.questionIndex !== st.questionIndex) {
          selectedAnswer = null;
          personalizedQuestion = null;
        }
        renderState(st);
      });
      socket.on('player:question', (pq) => {
        personalizedQuestion = pq;
        if (currentState) renderState(currentState);
      });
      socket.on('host:cheat_alert', (alert) => {
        if (!isHost || !alert) return;
        if (!cheatAlerts.some((a) => a.id === alert.id)) {
          cheatAlerts.unshift(alert);
          renderCheatAlerts();
          playTone('wrong');
          showToast(`ALERT: ${alert.playerName} — ${alert.activityLabel}`, true);
        }
      });
      socket.on('host:cheat_history', (payload) => {
        if (!isHost || !Array.isArray(payload?.alerts)) return;
        cheatAlerts = payload.alerts;
        renderCheatAlerts();
      });
      socket.on('player:warning', (payload) => {
        if (warningBannerWrap && warningBanner) {
          warningBanner.textContent = payload?.message || 'Host warning: stay focused on the quiz tab.';
          warningBannerWrap.classList.remove('hidden');
          shakeEl(warningBannerWrap);
          setTimeout(() => warningBannerWrap.classList.add('hidden'), 6000);
        }
        playTone('wrong');
      });
      socket.on('player:kicked', (payload) => {
        showToast(payload?.reason || 'Removed by host.', true);
        setTimeout(() => { window.location.href = '/join'; }, 1200);
      });
      socket.on('room:closed', (msg) => {
        showToast(msg?.reason || 'Room closed.', true);
        setTimeout(() => { window.location.href = isHost ? '/host' : '/join'; }, 1200);
      });

        if (isHost) {
          const res = await emitAck(socket, 'host:reconnect', { code, token: hostSession?.hostToken || '' });
          if (res?.ok && res.state) {
            if (Array.isArray(res.cheatAlerts)) { cheatAlerts = res.cheatAlerts; renderCheatAlerts(); }
            renderState(res.state);
          } else {
            showToast(res?.error || 'Could not reconnect as host.', true);
          }
        } else if (isSmartboard) {
        const res = await emitAck(socket, 'room:spectate', { code });
        if (res?.ok && res.state) renderState(res.state);
        else showToast(res?.error || 'Could not connect Smartboard view.', true);
      } else if (playerSession?.token) {
        const res = await emitAck(socket, 'player:join', {
          code,
          nickname: playerSession.nickname,
          deviceId: getDeviceId(),
          avatar: playerSession.avatar || 'kaelen',
          token: playerSession.token,
        });
        if (res?.ok && res.state) renderState(res.state);
      } else {
        await emitAck(socket, 'room:request_state', { code }).then((r) => r?.state && renderState(r.state));
      }

      if (isHost) {
        lockBtn?.addEventListener('click', async () => {
          const nextLocked = !Boolean(currentState?.antiCheat?.roomLocked);
          const res = await emitAck(socket, 'room:lock', { code, locked: nextLocked });
          if (!res?.ok) showToast(res?.error || 'Could not update room lock.', true);
          else showToast(nextLocked ? 'Room locked — late joiners blocked.' : 'Room unlocked.');
        });
        sbToggleBtn?.addEventListener('click', async () => {
          const nextSb = !(currentState?.smartBoardMode !== false);
          const res = await emitAck(socket, 'host:smartboard', { code, smartBoardMode: nextSb });
          if (!res?.ok) showToast(res?.error || 'Could not toggle smartboard.', true);
        });
        progToggleBtn?.addEventListener('click', async () => {
          const nextProg = currentState?.progressionMode === 'auto' ? 'manual' : 'auto';
          const res = await emitAck(socket, 'host:progression', { code, progressionMode: nextProg });
          if (!res?.ok) showToast(res?.error || 'Could not toggle progression mode.', true);
        });
        pauseBtn?.addEventListener('click', async () => {
          const ev = currentState?.status === 'paused' ? 'game:resume' : 'game:pause';
          const res = await emitAck(socket, ev, { code });
          if (!res?.ok) showToast(res?.error || 'Action failed.', true);
        });
        revealBtn?.addEventListener('click', async () => {
          const res = await emitAck(socket, 'host:reveal', { code });
          if (!res?.ok) showToast(res?.error || 'Could not reveal answer.', true);
        });
        nextBtn?.addEventListener('click', async () => {
          const ev = currentState?.status === 'lobby' ? 'game:start' : 'game:next';
          const res = await emitAck(socket, ev, { code });
          if (!res?.ok) showToast(res?.error || 'Action not ready yet.', true);
        });
        endBtn?.addEventListener('click', async () => {
          if (!window.confirm('End this live quiz session now?')) return;
          const ev = currentState?.status === 'lobby' ? 'room:close' : 'host:end';
          const res = await emitAck(socket, ev, { code });
          if (!res?.ok) showToast(res?.error || 'Could not end quiz.', true);
          else if (ev === 'room:close') window.location.href = '/host';
        });
      }
    } catch (err) {
      showToast(err.message || 'Realtime connection failed.', true);
    }
  }

  /* ==================== PAGE: DISCOVER & MODES ==================== */
  async function initDiscover() {
    const searchInput = qs('#quiz-search');
    const sortSel = qs('#quiz-sort');
    const headingEl = qs('#discover-heading');
    const filterWrap = qs('#category-filters');
    const grid = qs('#quizzes-grid');
    if (!grid) return;

    const COVER_THEMES = [
      'linear-gradient(135deg, #46178F 0%, #864CBF 100%)',
      'linear-gradient(135deg, #E21B3C 0%, #FF6B8B 100%)',
      'linear-gradient(135deg, #1368CE 0%, #36B5FF 100%)',
      'linear-gradient(135deg, #D89E00 0%, #FFC94A 100%)',
      'linear-gradient(135deg, #26890C 0%, #7ED957 100%)',
      'linear-gradient(135deg, #0AA3A3 0%, #4FE0CF 100%)',
      'linear-gradient(135deg, #FF6A00 0%, #FFB347 100%)',
      'linear-gradient(135deg, #25076B 0%, #1368CE 100%)',
    ];
    const STARTERS = [
      { id: 'starter-science', title: 'Cosmic Rocket Rush', subject: 'Science', difficulty: 'Easy', questions: [{}, {}, {}, {}, {}], plays: 0, theme: 2, emoji: '🚀', author: 'Andzee Example', isStarter: true, desc: 'Example science template covering planets, rockets, and space physics.' },
      { id: 'starter-code', title: 'Web Dev Arena', subject: 'Coding', difficulty: 'Medium', questions: [{}, {}, {}, {}], plays: 0, theme: 0, emoji: '💻', author: 'Andzee Example', isStarter: true, desc: 'Example coding deck covering HTML, CSS, JavaScript, and web concepts.' },
      { id: 'starter-history', title: 'World Landmarks & Eras', subject: 'History', difficulty: 'Medium', questions: [{}, {}, {}, {}], plays: 0, theme: 4, emoji: '🏛️', author: 'Andzee Example', isStarter: true, desc: 'Example history deck featuring iconic monuments and civilizations.' },
      { id: 'starter-cinema', title: 'Cinema & Pop Trivia', subject: 'Cinema', difficulty: 'Easy', questions: [{}, {}, {}, {}], plays: 0, theme: 1, emoji: '🎬', author: 'Andzee Example', isStarter: true, desc: 'Example trivia deck with movies, soundtracks, and pop culture.' },
    ];
    const SUBJ_EMOJI = { Science: '🧪', Coding: '💻', History: '🏛️', Cinema: '🎬', Math: '🧮', Music: '🎵', Geography: '🌍', General: '🎯' };
    const compactNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(n || 0);
    const diffPill = (d) => `<span class="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold normal-case ${d === 'Easy' ? 'bg-green-100 text-k-green' : d === 'Hard' ? 'bg-red-100 text-k-red' : 'bg-amber-100 text-amber-700'}">${escHtml(d || 'Medium')}</span>`;

    function openQuizModal(item, grad, emo) {
      let existing = qs('#qa-quiz-modal');
      if (existing) existing.remove();
      const qCount = Array.isArray(item.questions) ? item.questions.length : item.questionCount || 4;
      const modal = document.createElement('div');
      modal.id = 'qa-quiz-modal';
      modal.className = 'fixed inset-0 z-[150] flex items-end justify-center bg-black/60 sm:items-center sm:p-4';
      modal.innerHTML = `
        <div class="relative max-h-[92vh] w-full max-w-2xl animate-zoom-in overflow-y-auto rounded-t-2xl bg-white text-k-ink shadow-2xl sm:rounded-xl" role="dialog" aria-modal="true" aria-label="${escHtml(item.title)}">
          <button type="button" data-close-modal class="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-1.5 text-k-ink shadow hover:bg-white cursor-pointer" aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <div class="grid sm:grid-cols-[240px_1fr]">
            <div class="relative flex h-44 sm:h-full sm:min-h-[240px] items-center justify-center overflow-hidden" style="background:${grad}">
              <svg viewBox="0 0 32 32" class="absolute -right-6 -top-6 h-24 w-24 text-white/10" fill="currentColor"><circle cx="16" cy="16" r="13.5"/></svg>
              <svg viewBox="0 0 32 32" class="absolute -bottom-5 -left-4 h-20 w-20 text-black/10" fill="currentColor"><path d="M16 3.5 29.5 27.5H2.5Z"/></svg>
              <span class="relative text-7xl drop-shadow-[0_6px_10px_rgba(0,0,0,0.25)]">${emo}</span>
            </div>
            <div class="p-5 sm:p-6">
              <div class="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
                ${escHtml(item.subject || 'General')} ${diffPill(item.difficulty)}
              </div>
              <h2 class="mt-1.5 pr-8 text-2xl font-black leading-tight">${escHtml(item.title)}</h2>
              <p class="mt-2 text-sm font-semibold text-k-ink/70">${escHtml(item.desc || item.description || 'Launch a live room or warm up solo against bots.')}</p>
              <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold text-k-ink/60">
                <span>${qCount} ${qCount === 1 ? 'question' : 'questions'}</span>
                <span>${item.isStarter ? 'Example deck' : `${compactNum(item.plays || 0)} ${(item.plays || 0) === 1 ? 'play' : 'plays'}`}</span>
                <span>by ${escHtml(item.author || item.creatorName || 'Andzee')}</span>
              </div>
              <div class="mt-5 grid grid-cols-2 gap-2">
                <a href="/host?quiz=${encodeURIComponent(item.id)}" class="btn-3d btn-3d-purple h-11 rounded-md text-sm font-bold inline-flex items-center justify-center">Host live</a>
                <a href="/practice?quiz=${encodeURIComponent(item.id)}" class="btn-3d btn-3d-green h-11 rounded-md text-sm font-bold inline-flex items-center justify-center">Solo practice</a>
                <button type="button" data-share-modal class="btn-3d btn-3d-lilac h-10 rounded-md text-sm font-bold inline-flex items-center justify-center cursor-pointer">Copy share link</button>
                ${!item.isStarter ? `<a href="/create?id=${encodeURIComponent(item.id)}" class="btn-3d btn-3d-dark h-10 rounded-md text-sm font-bold inline-flex items-center justify-center">Edit in Studio</a>` : `<a href="/create" class="btn-3d btn-3d-dark h-10 rounded-md text-sm font-bold inline-flex items-center justify-center">Build your own</a>`}
              </div>
            </div>
          </div>
        </div>`;
      const close = () => modal.remove();
      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-close-modal]')) close();
        else if (e.target.closest('[data-share-modal]')) {
          const shareUrl = `${window.location.origin}/host?quiz=${encodeURIComponent(item.id)}`;
          navigator.clipboard?.writeText(shareUrl).catch(() => {});
          showToast('Quiz link copied to clipboard!');
        }
      });
      document.body.appendChild(modal);
    }

    let quizzes = [];
    const me = await getMe(false).catch(() => ({ user: null }));
    if (me?.user) {
      const { data } = await apiJson('/api/quizzes?limit=40', { method: 'GET' });
      if (Array.isArray(data?.quizzes)) quizzes = data.quizzes;
    }
    const dedupMap = new Map();
    for (const item of [...quizzes, ...STARTERS]) {
      if (item?.id && !dedupMap.has(item.id)) dedupMap.set(item.id, item);
    }
    const allCards = [...dedupMap.values()];
    let selectedCat = 'All';
    let sortMode = 'popular';

    if (filterWrap && filterWrap.children.length === 0) {
      const cats = ['All', ...new Set(allCards.map((q) => q.subject || 'General'))];
      filterWrap.innerHTML = cats.map((c, idx) => `
        <button type="button" data-cat="${escHtml(c)}" class="shrink-0 rounded-full px-4 py-2 text-sm font-extrabold transition cursor-pointer ${
          idx === 0 ? 'bg-k-purple text-white shadow' : 'bg-white text-k-ink/70 card-shadow hover:text-k-purple'
        }">${escHtml(c)}</button>`).join('');
    }

    function renderGrid() {
      const q = (searchInput?.value || '').trim().toLowerCase();
      const filtered = allCards.filter((item) => {
        const catOk = selectedCat === 'All' || (item.subject || 'General').toLowerCase() === selectedCat.toLowerCase();
        const qOk = !q || `${item.title} ${item.subject} ${item.difficulty} ${item.creatorName || item.author || ''}`.toLowerCase().includes(q);
        return catOk && qOk;
      }).sort((a, b) => {
        if (sortMode === 'az') return String(a.title).localeCompare(String(b.title));
        if (sortMode === 'short') return (a.questions?.length || 4) - (b.questions?.length || 4);
        if (sortMode === 'newest') return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
        return (b.plays || 0) - (a.plays || 0);
      });
      if (headingEl) {
        headingEl.textContent = (q || selectedCat !== 'All') ? `${filtered.length} result${filtered.length === 1 ? '' : 's'}` : 'All quizzes';
      }
      if (filtered.length === 0) {
        grid.innerHTML = `
          <div class="col-span-full rounded-lg bg-white p-10 text-center card-shadow">
            <div class="text-5xl">🔍</div>
            <h3 class="mt-3 text-xl font-black">No quizzes found</h3>
            <p class="mt-1 font-semibold text-k-ink/60">Try another search, or build exactly the quiz you want.</p>
            <a href="/create" class="btn-3d btn-3d-purple mt-5 inline-flex h-11 px-5 rounded-md font-bold items-center">Open Quiz Studio</a>
          </div>`;
        return;
      }
      grid.innerHTML = filtered.map((item, i) => {
        const qCount = Array.isArray(item.questions) ? item.questions.length : item.questionCount || 4;
        const grad = COVER_THEMES[(typeof item.theme === 'number' ? item.theme : i) % COVER_THEMES.length];
        const emo = item.emoji || SUBJ_EMOJI[item.subject] || '🎯';
        const author = item.author || item.creatorName || 'Andzee';
        return `
          <button type="button" data-card-idx="${i}"
            class="group flex flex-col overflow-hidden rounded-lg bg-white text-left card-shadow transition duration-200 hover:-translate-y-1 hover:shadow-xl cursor-pointer">
            <div class="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden" style="background:${grad}">
              <svg viewBox="0 0 32 32" class="absolute -right-6 -top-6 h-24 w-24 text-white/10" fill="currentColor" aria-hidden="true"><circle cx="16" cy="16" r="13.5"/></svg>
              <svg viewBox="0 0 32 32" class="absolute -bottom-5 -left-4 h-20 w-20 text-black/10" fill="currentColor" aria-hidden="true"><path d="M16 3.5 29.5 27.5H2.5Z"/></svg>
              <span class="relative text-6xl drop-shadow-[0_6px_10px_rgba(0,0,0,0.25)] transition-transform duration-300 group-hover:scale-110">${emo}</span>
              <span class="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 text-xs font-bold text-white">${qCount} Qs</span>
              ${!item.isStarter ? '<span class="absolute left-2 top-2 rounded bg-white px-2 py-0.5 text-[11px] font-extrabold text-k-purple shadow">Yours</span>' : ''}
            </div>
            <div class="flex flex-1 flex-col p-3.5 w-full">
              <div class="mb-1 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
                ${escHtml(item.subject || 'General')} ${diffPill(item.difficulty)}
              </div>
              <h3 class="line-clamp-2 text-[15px] font-extrabold leading-snug text-k-ink">${escHtml(item.title)}</h3>
              <div class="mt-auto flex items-center justify-between pt-3 text-xs font-bold text-k-ink/60">
                <span class="flex min-w-0 items-center gap-1.5">
                  <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-k-purple text-[10px] font-black text-white">${escHtml(author.charAt(0).toUpperCase())}</span>
                  <span class="truncate">${escHtml(author)}</span>
                </span>
                <span class="shrink-0">${item.isStarter ? 'Example' : `${compactNum(item.plays || 0)} ${(item.plays || 0) === 1 ? 'play' : 'plays'}`}</span>
              </div>
            </div>
          </button>`;
      }).join('');

      qsa('[data-card-idx]', grid).forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.cardIdx);
          const item = filtered[idx];
          if (!item) return;
          const grad = COVER_THEMES[(typeof item.theme === 'number' ? item.theme : idx) % COVER_THEMES.length];
          const emo = item.emoji || SUBJ_EMOJI[item.subject] || '🎯';
          openQuizModal(item, grad, emo);
        });
      });
    }

    qsa('button', filterWrap || document.createElement('div')).forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCat = btn.dataset.cat || btn.textContent.trim();
        qsa('button', filterWrap).forEach((b) => {
          const on = b === btn;
          b.classList.toggle('bg-k-purple', on);
          b.classList.toggle('text-white', on);
          b.classList.toggle('shadow', on);
          b.classList.toggle('bg-white', !on);
          b.classList.toggle('text-k-ink/70', !on);
        });
        renderGrid();
      });
    });
    sortSel?.addEventListener('change', () => { sortMode = sortSel.value; renderGrid(); });
    searchInput?.addEventListener('input', renderGrid);
    renderGrid();
  }

  /* ==================== PAGE: PROFILE ==================== */
  async function initProfile() {
    const tabAvatars = qs('#tab-avatars');
    const tabFrames = qs('#tab-frames');
    const joinBtn = qsa('button').find((b) => b.textContent.includes('Join Game'));
    if (joinBtn) joinBtn.addEventListener('click', () => { window.location.href = '/join'; });

    if (tabAvatars && tabFrames) {
      const setTab = (which) => {
        tabAvatars.classList.toggle('bg-primary-container', which === 'avatars');
        tabAvatars.classList.toggle('text-on-primary', which === 'avatars');
        tabFrames.classList.toggle('bg-primary-container', which === 'frames');
        tabFrames.classList.toggle('text-on-primary', which === 'frames');
      };
      tabAvatars.addEventListener('click', () => setTab('avatars'));
      tabFrames.addEventListener('click', () => setTab('frames'));
    }

    const summaryEl = qs('#profile-summary');
    const cosmeticsEl = qs('#cosmetics-grid');
    const historyListEl = qs('#history-list');
    const rankingsListEl = qs('#profile-rankings-list');

    if (rankingsListEl) {
      apiJson('/api/leaderboard?limit=10', { method: 'GET' })
        .then(({ data }) => {
          const rows = Array.isArray(data?.leaderboard) ? data.leaderboard : Array.isArray(data?.players) ? data.players : [];
          if (rows.length === 0) {
            rankingsListEl.innerHTML = '<li class="rounded-md bg-k-gray p-4 text-center text-sm font-semibold text-k-ink/60">Play a live match to appear on the leaderboard!</li>';
            return;
          }
          const badges = ['bg-k-gold text-k-ink', 'bg-k-silver text-k-ink', 'bg-k-bronze text-white'];
          rankingsListEl.innerHTML = rows.slice(0, 10).map((r, i) => `
            <li class="flex items-center gap-3 rounded-md px-3 py-2.5 ${i % 2 ? 'bg-white' : 'bg-k-gray'}">
              <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${badges[i] || 'bg-black/5 text-k-ink'} text-sm font-black">${i + 1}</span>
              <img src="${escHtml(getAvatarUrl(r.avatar))}" alt="" class="h-8 w-8 rounded-full object-cover shadow-sm shrink-0"/>
              <span class="min-w-0 flex-1 truncate font-extrabold">${escHtml(r.name || r.nickname || 'Player')}</span>
              <span class="w-20 text-right font-black tabular-nums">${Number(r.totalPoints || r.xp || r.score || 0).toLocaleString()}</span>
            </li>`).join('');
        })
        .catch(() => {});
    }

    const me = await getMe(true).catch(() => ({ user: null }));
    if (me?.user) {
      const setStat = (k, val) => { const el = qs(`[data-stat="${k}"]`); if (el) el.textContent = String(val); };
      setStat('games', me.user.gamesPlayed || 0);
      setStat('wins', me.user.gamesWon || 0);
      setStat('level', me.user.level || 1);
      setStat('points', Number(me.user.totalPoints || 0).toLocaleString());
      setStat('streak', me.user.highestStreak || me.user.streak || 0);
      setStat('xp', Number(me.user.xp || 0).toLocaleString());
    }
    let chosenAvatar = me?.user?.avatar || 'kaelen';
    if (summaryEl) {
      if (me?.user) {
        summaryEl.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-4">
              <img id="profile-avatar-img" src="${escHtml(getAvatarUrl(chosenAvatar))}" alt="Your avatar" class="h-16 w-16 rounded-full object-cover ring-4 ring-k-purple/25 shrink-0"/>
              <div class="space-y-1">
                <h2 class="text-2xl font-black text-k-ink">${escHtml(me.user.name || me.user.nickname || 'Player')}</h2>
                <p class="text-sm font-bold text-k-ink/60">${Number(me.user.totalPoints || me.user.xp || 0).toLocaleString()} Total Points</p>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input id="profile-name-input" type="text" maxlength="30" value="${escHtml(me.user.name || me.user.nickname || '')}" aria-label="Name" placeholder="Your Name"
                class="h-10 rounded-md border-2 border-black/15 px-3 text-sm font-bold text-k-ink focus:border-k-purple focus:outline-none"/>
              <button id="save-profile-btn" type="button" class="btn-3d btn-3d-green h-10 px-4 rounded-md text-xs font-extrabold cursor-pointer">Save Profile</button>
              <a href="/library" class="btn-3d btn-3d-purple h-10 px-4 rounded-md text-xs font-extrabold inline-flex items-center">My Library</a>
              <button id="stitch-logout-btn" type="button" class="h-10 px-4 rounded-md border border-black/15 text-xs font-extrabold hover:bg-k-gray cursor-pointer">Sign Out</button>
            </div>
          </div>`;
        qs('#save-profile-btn')?.addEventListener('click', async () => {
          const newName = (qs('#profile-name-input')?.value || '').trim();
          if (newName.length < 2) return showToast('Name must be at least 2 characters.', true);
          const { data } = await apiJson('/api/auth/profile', {
            method: 'PATCH',
            body: JSON.stringify({ name: newName, nickname: newName, avatar: chosenAvatar }),
          });
          if (data?.ok) {
            playTone('correct');
            showToast('Profile updated!');
            qs('h2', summaryEl).textContent = newName;
            hydrateTopbar();
          } else {
            showToast(data?.error || 'Could not update profile.', true);
          }
        });
        qs('#stitch-logout-btn')?.addEventListener('click', async () => {
          await apiJson('/api/auth/logout', { method: 'POST', body: '{}' });
          window.location.href = '/';
        });
      } else {
        summaryEl.innerHTML = `<div class="text-center space-y-3"><p class="font-bold text-k-ink/70">Sign in to sync your profile, avatar, and rankings across devices.</p><a href="/login?next=/profile" class="btn-3d btn-3d-purple inline-flex h-10 px-5 rounded-md text-sm font-extrabold items-center">Sign In</a></div>`;
      }
    }
    if (cosmeticsEl) {
      cosmeticsEl.innerHTML = AVATAR_GALLERY.map((av) => `
        <button type="button" data-pick-avatar="${av.id}"
          class="rounded-xl p-3 text-center border-2 transition cursor-pointer ${
            chosenAvatar === av.id ? 'border-k-purple bg-k-lilac/60 ring-2 ring-k-purple/25' : 'border-black/10 bg-k-gray hover:border-k-purple/40'
          }">
          <img src="${escHtml(av.src)}" alt="${escHtml(av.label)}" class="mx-auto h-16 w-16 rounded-full object-cover shadow"/>
          <div class="mt-2 text-xs font-extrabold text-k-ink">${escHtml(av.label)}</div>
        </button>`).join('');
      qsa('[data-pick-avatar]', cosmeticsEl).forEach((btn) => {
        btn.addEventListener('click', async () => {
          chosenAvatar = btn.dataset.pickAvatar || 'kaelen';
          playTone('pop');
          const img = qs('#profile-avatar-img');
          if (img) img.src = getAvatarUrl(chosenAvatar);
          qsa('[data-pick-avatar]', cosmeticsEl).forEach((b) => {
            const on = b === btn;
            b.classList.toggle('border-k-purple', on);
            b.classList.toggle('bg-k-lilac/60', on);
            b.classList.toggle('ring-2', on);
            b.classList.toggle('ring-k-purple/25', on);
            b.classList.toggle('border-black/10', !on);
            b.classList.toggle('bg-k-gray', !on);
          });
          if (me?.user) {
            const { data } = await apiJson('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ avatar: chosenAvatar }) });
            if (data?.ok) { showToast('Avatar updated!'); hydrateTopbar(); }
          }
        });
      });
    }
    if (me?.user) {
      const { data: hist } = await apiJson('/api/history?limit=15', { method: 'GET' });
      const rows = Array.isArray(hist?.history) ? hist.history : [];
      if (historyListEl) {
        historyListEl.innerHTML = rows.length === 0
          ? '<p class="text-sm font-semibold text-k-ink/55">No recent matches yet. Play or host a live arena!</p>'
          : rows.map((m) => `
              <div class="flex items-center justify-between rounded-lg bg-k-gray px-4 py-3 text-sm">
                <div><div class="font-extrabold text-k-ink">${escHtml(m.quizTitle || 'Live Match')}</div><div class="text-xs font-bold text-k-ink/55">${escHtml(m.mode || 'speed')} · Rank #${m.placement || 1}</div></div>
                <div class="font-black text-k-purple">${Number(m.score || 0).toLocaleString()} pts</div>
              </div>`).join('');
      }
    }
  }

  /* ==================== PAGE: PRACTICE ==================== */
  function initPractice() {
    const setupEl = qs('#practice-setup');
    const stageEl = qs('#practice-stage');
    const catGrid = qs('#category-grid');
    const diffBtns = qsa('#difficulty-toggle button');
    const startBtn = qs('#start-drill-btn');

    const bank = [
      { category: 'Science', difficulty: 'Easy', prompt: 'Which planet in our solar system has the most moons?', options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'], correctIndex: 1 },
      { category: 'Geography', difficulty: 'Medium', prompt: 'Which mountain range separates Europe from Asia?', options: ['Alps', 'Ural Mountains', 'Andes', 'Caucasus'], correctIndex: 1 },
      { category: 'Coding', difficulty: 'Medium', prompt: 'Which HTTP status code indicates a resource was created?', options: ['200 OK', '201 Created', '204 No Content', '301 Moved'], correctIndex: 1 },
      { category: 'History', difficulty: 'Hard', prompt: 'In which year was the World Wide Web proposal written by Tim Berners-Lee?', options: ['1985', '1989', '1993', '1996'], correctIndex: 1 },
    ];

    let selectedCat = 'All';
    let selectedDiff = 'All';
    let idx = 0;

    if (catGrid && catGrid.children.length === 0) {
      catGrid.innerHTML = ['All', 'Science', 'Geography', 'Coding', 'History'].map((c, i) => `
        <button type="button" data-pcat="${c}" class="h-11 rounded-md border-2 font-extrabold text-sm cursor-pointer transition ${
          i === 0 ? 'border-k-purple bg-k-lilac text-k-purple' : 'border-black/10 bg-white text-k-ink hover:border-k-purple/40'
        }">${c}</button>`).join('');
    }
    qsa('[data-pcat]', catGrid || document).forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCat = btn.dataset.pcat || 'All';
        qsa('[data-pcat]', catGrid).forEach((b) => {
          const on = b === btn;
          b.classList.toggle('border-k-purple', on);
          b.classList.toggle('bg-k-lilac', on);
          b.classList.toggle('text-k-purple', on);
          b.classList.toggle('border-black/10', !on);
          b.classList.toggle('bg-white', !on);
        });
        playTone('pop');
      });
    });

    diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDiff = btn.dataset.diff || btn.textContent.trim();
        diffBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle('bg-k-purple', on);
          b.classList.toggle('text-white', on);
          b.classList.toggle('bg-k-gray', !on);
        });
        playTone('pop');
      });
    });

    function renderPracticeQ() {
      if (!stageEl) return;
      const pool = bank.filter((q) => (selectedCat === 'All' || q.category === selectedCat) && (selectedDiff === 'All' || q.difficulty === selectedDiff));
      const list = pool.length ? pool : bank;
      const q = list[idx % list.length];
      const colors = ['btn-3d-red', 'btn-3d-blue', 'btn-3d-gold', 'btn-3d-green'];
      const shapes = ['▲', '◆', '●', '■'];
      stageEl.classList.remove('hidden');
      setupEl?.classList.add('hidden');
      stageEl.innerHTML = `
        <div class="flex items-center justify-between text-xs font-extrabold uppercase text-k-ink/60">
          <span>${escHtml(q.category)} · ${escHtml(q.difficulty)}</span>
          <button id="practice-back-btn" type="button" class="text-k-purple hover:underline cursor-pointer">← Setup</button>
        </div>
        <h2 class="text-2xl sm:text-3xl font-black text-center text-k-ink py-3">${escHtml(q.prompt)}</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          ${q.options.map((opt, i) => `
            <button id="ans-${i}" data-p-opt="${i}" type="button" class="btn-3d ${colors[i % 4]} rounded-xl p-5 text-left flex items-center gap-3 text-white font-black text-lg cursor-pointer">
              <span class="w-10 h-10 rounded-lg bg-black/20 flex items-center justify-center shrink-0">${shapes[i % 4]}</span>
              <span>${escHtml(opt)}</span>
            </button>`).join('')}
        </div>
        <div id="practice-feedback" class="hidden rounded-lg p-4 text-center font-extrabold text-sm"></div>`;

      qs('#practice-back-btn', stageEl)?.addEventListener('click', () => {
        stageEl.classList.add('hidden');
        setupEl?.classList.remove('hidden');
      });
      qsa('[data-p-opt]', stageEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = Number(btn.dataset.pOpt);
          const ok = picked === q.correctIndex;
          qsa('[data-p-opt]', stageEl).forEach((b, j) => {
            b.disabled = true;
            if (j === q.correctIndex) b.classList.add('ring-4', 'ring-[#66bf39]');
            else b.classList.add('opacity-45');
          });
          if (ok) { playTone('correct'); launchConfetti(22); } else { playTone('wrong'); shakeEl(btn); }
          const fb = qs('#practice-feedback', stageEl);
          if (fb) {
            fb.classList.remove('hidden');
            fb.className = `rounded-lg p-4 text-center font-extrabold text-sm ${ok ? 'bg-[#DCFCE7] text-[#26890C]' : 'bg-[#FFF1F2] text-[#E21B3C]'}`;
            fb.innerHTML = `${ok ? 'Correct! Great speed!' : `Good try! Correct answer: ${escHtml(q.options[q.correctIndex])}`} <button id="practice-next-btn" type="button" class="ml-3 underline cursor-pointer">Next Question →</button>`;
            qs('#practice-next-btn', fb)?.addEventListener('click', () => { idx += 1; renderPracticeQ(); });
          }
        });
      });
      playTone('pop');
    }

    startBtn?.addEventListener('click', renderPracticeQ);
  }

  /* ==================== PAGE: AUTH (LOGIN / REGISTER) ==================== */
  function initAuth(isRegister) {
    const form = qs('#auth-form') || qs('main form');
    const nameInput = qs('#auth-name') || qs('#register-name');
    const emailInput = qs('#auth-email') || qs('#email');
    const passInput = qs('#auth-password') || qs('#password');
    const toggleBtn = qs('#togglePassword');
    const toggleIcon = qs('#toggleIcon');
    const googleBtn = qsa('button').find((b) => b.textContent.includes('Continue with Google'));

    if (toggleBtn && passInput) {
      toggleBtn.addEventListener('click', () => {
        const hidden = passInput.type === 'password';
        passInput.type = hidden ? 'text' : 'password';
        if (toggleIcon) toggleIcon.textContent = hidden ? 'visibility_off' : 'visibility';
      });
    }

    if (googleBtn) {
      googleBtn.addEventListener('click', () => {
        window.location.href = '/api/auth/google';
      });
    }

    if (!form) return;
    let errBox = qs('#auth-error-msg', form);
    if (!errBox) {
      errBox = document.createElement('p');
      errBox.id = 'auth-error-msg';
      errBox.role = 'alert';
      errBox.className = 'hidden text-sm font-semibold text-error bg-error-container/60 px-3.5 py-2.5 rounded-lg mb-4';
      form.prepend(errBox);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const submitBtn = qs('button[type="submit"]', form);
      const prevText = submitBtn ? submitBtn.textContent : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = isRegister ? 'Creating Account...' : 'Signing In...';
      }

      try {
        const payload = isRegister
          ? {
              name: (nameInput?.value || '').trim() || 'Player',
              email: (emailInput?.value || '').trim(),
              password: passInput?.value || '',
            }
          : {
              email: (emailInput?.value || '').trim(),
              password: passInput?.value || '',
            };
        const { data } = await apiJson(isRegister ? '/api/auth/register' : '/api/auth/login', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (!data?.ok) {
          throw new Error(data?.error || 'Authentication failed.');
        }
        const next = new URLSearchParams(window.location.search).get('next');
        window.location.href = next && next.startsWith('/') ? next : '/host';
      } catch (err) {
        errBox.textContent = err.message || 'Authentication failed.';
        errBox.classList.remove('hidden');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = prevText;
        }
      }
    });
  }

  /* ==================== PAGE: FAQ & SETTINGS ==================== */
  function initFaq() {
    const acc = qs('#faq-accordion');
    if (!acc) return;
    qsa('button', acc).forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = btn.nextElementSibling;
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        if (panel) panel.classList.toggle('hidden', expanded);
        const icon = qs('.material-symbols-outlined', btn);
        if (icon) icon.style.transform = expanded ? '' : 'rotate(180deg)';
      });
    });
  }

  function initSettings() {
    const swatchesWrap = qs('#theme-swatches');
    const sfxSlider = qs('#sfx-slider');
    const sfxVal = qs('#sfx-val') || qs('#sfx-value');
    const bgmChk = qs('#bgm-toggle');
    const motionChk = qs('#reduced-motion-toggle');
    const saveBtn = qs('#save-btn');

    let prefs = { theme: 'Classic Purple', sfx: 100, music: 85, reducedMotion: false };
    try {
      const saved = sessionStorage.getItem('andzee_settings');
      if (saved) prefs = { ...prefs, ...JSON.parse(saved) };
    } catch {}

    if (swatchesWrap && swatchesWrap.children.length === 0) {
      swatchesWrap.innerHTML = ['Classic Purple', 'Crimson Arena', 'Electric Blue', 'Emerald Quiz'].map((t) => `
        <button type="button" data-theme="${t}" class="px-3.5 py-2 rounded-md border-2 text-xs font-extrabold cursor-pointer ${
          prefs.theme === t ? 'border-k-purple bg-k-lilac text-k-purple' : 'border-black/10 bg-white'
        }">${t}</button>`).join('');
      qsa('[data-theme]', swatchesWrap).forEach((btn) => {
        btn.addEventListener('click', () => {
          prefs.theme = btn.dataset.theme;
          qsa('[data-theme]', swatchesWrap).forEach((b) => {
            const on = b === btn;
            b.classList.toggle('border-k-purple', on);
            b.classList.toggle('bg-k-lilac', on);
            b.classList.toggle('text-k-purple', on);
          });
        });
      });
    }

    if (sfxSlider) {
      sfxSlider.value = prefs.sfx;
      if (sfxVal) sfxVal.textContent = `${prefs.sfx}%`;
      sfxSlider.addEventListener('input', () => {
        prefs.sfx = Number(sfxSlider.value);
        prefs.music = Number(sfxSlider.value);
        if (sfxVal) sfxVal.textContent = `${prefs.sfx}%`;
      });
    }
    if (bgmChk) {
      bgmChk.checked = (prefs.music ?? 85) > 0;
      bgmChk.addEventListener('change', () => {
        prefs.music = bgmChk.checked ? Math.max(50, prefs.sfx || 85) : 0;
      });
    }
    if (motionChk) {
      motionChk.checked = Boolean(prefs.reducedMotion);
      motionChk.addEventListener('change', () => {
        prefs.reducedMotion = Boolean(motionChk.checked);
        document.documentElement.classList.toggle('reduced-motion', prefs.reducedMotion);
      });
    }
    saveBtn?.addEventListener('click', () => {
      sessionStorage.setItem('andzee_settings', JSON.stringify(prefs));
      applySavedSettings();
      playTone('pop');
      showToast('Preferences saved!');
    });
  }

  function initScrollReveal(page) {
    if (page === 'room') return;
    if (typeof window.IntersectionObserver !== 'function') return;
    if (window.innerWidth < 768) return; // Keep mobile scrolling instant with zero observer overhead
    const reduce = document.documentElement.classList.contains('reduced-motion')
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;

    const targets = qsa('main section:not(:first-child), main .card-raised, main article');
    if (targets.length === 0) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -36px 0px' });

    const vh = window.innerHeight || 800;
    targets.forEach((el, idx) => {
      if (el.classList.contains('scroll-reveal')) return;
      el.classList.add('scroll-reveal');
      const stagger = idx % 4;
      if (stagger > 0) el.classList.add(`scroll-reveal-delay-${stagger}`);
      const rect = el.getBoundingClientRect();
      if (rect.top < vh * 0.94) {
        el.classList.add('is-visible');
      } else {
        observer.observe(el);
      }
    });
  }

  /* ==================== PAGE: SELF-PACED CHALLENGE ==================== */
  async function initChallenge() {
    const root = qs('#challenge-root');
    if (!root) return;
    const m = window.location.pathname.match(/\/challenge\/(\d{4})/);
    const params = new URLSearchParams(window.location.search);
    const code = m?.[1] || params.get('code') || '';
    const showResults = params.get('results') === '1';
    if (!code) {
      root.innerHTML = '<div class="py-10 text-center space-y-3"><div class="text-xl font-black">Enter a 4-digit Challenge Code</div><form id="ch-code-form" class="flex max-w-xs mx-auto gap-2"><input id="ch-code-inp" maxlength="4" inputmode="numeric" placeholder="4821" class="h-11 flex-1 rounded-md border-2 border-black/15 px-3 text-center font-black"/><button class="btn-3d btn-3d-purple px-5 rounded-md font-bold cursor-pointer">Open</button></form></div>';
      qs('#ch-code-form', root)?.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = (qs('#ch-code-inp', root)?.value || '').replace(/\D/g, '').slice(0, 4);
        if (v.length === 4) window.location.href = `/challenge/${v}`;
      });
      return;
    }

    if (showResults) {
      const { data } = await apiJson(`/api/challenges/${encodeURIComponent(code)}/results`);
      if (!data?.ok) {
        root.innerHTML = `<div class="py-10 text-center text-sm font-bold text-k-red">${escHtml(data?.error || 'Sign in as the teacher to view results.')}</div>`;
        return;
      }
      const ch = data.challenge;
      root.innerHTML = `<div class="space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div><h2 class="text-2xl font-black">${escHtml(ch.title)}</h2><div class="text-xs font-bold text-k-ink/55">Code ${escHtml(ch.code)} · ${ch.attempts.length} ${ch.attempts.length === 1 ? 'submission' : 'submissions'}</div></div>
          <button id="ch-export-csv" type="button" class="btn-3d btn-3d-green h-10 px-4 rounded-md text-xs font-bold cursor-pointer">Download Report CSV</button>
        </div>
        <div class="overflow-x-auto"><table class="w-full text-sm"><thead class="text-left text-xs uppercase text-k-ink/55 border-b"><tr><th class="py-2">Student</th><th>Score</th><th>Accuracy</th><th>Submitted</th></tr></thead><tbody>${ch.attempts.map((a) => `<tr class="border-b"><td class="py-2 font-bold">${escHtml(a.studentName)}${a.late ? ' <span class="text-xs text-k-red">(Late)</span>' : ''}</td><td>${a.score}</td><td>${a.accuracyPct}% (${a.correct}/${a.totalGraded})</td><td class="text-xs text-k-ink/60">${new Date(a.submittedAt).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="4" class="py-6 text-center text-k-ink/50">No submissions yet.</td></tr>'}</tbody></table></div>
        <div class="space-y-2"><h3 class="text-sm font-black uppercase text-k-ink/60">Per-Question % Correct</h3>${ch.questions.map((q) => `<div class="rounded-lg bg-k-gray p-3 flex items-center justify-between gap-3"><span class="font-bold text-sm">Q${q.number}. ${escHtml(q.prompt)}</span><span class="font-black text-k-purple">${q.correctPct}%</span></div>`).join('')}</div>
      </div>`;
      qs('#ch-export-csv', root)?.addEventListener('click', () => {
        const safe = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = [
          ['STUDENT RESULTS'],
          ['Name', 'Score', 'Correct', 'Total', 'Accuracy %', 'Late', 'Submitted'],
          ...ch.attempts.map((a) => [a.studentName, a.score, a.correct, a.totalGraded, `${a.accuracyPct}%`, a.late ? 'Yes' : 'No', a.submittedAt]),
          [],
          ['QUESTION BREAKDOWN'],
          ['Q#', 'Prompt', 'Answered', 'Correct', '% Correct'],
          ...ch.questions.map((q) => [q.number, q.prompt, q.answered, q.correct, `${q.correctPct}%`]),
        ];
        const blob = new Blob([rows.map((r) => r.map(safe).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `andzee-challenge-${ch.code}.csv`;
        a.click();
      });
      return;
    }

    const { data } = await apiJson(`/api/challenges/${encodeURIComponent(code)}`);
    if (!data?.ok) {
      root.innerHTML = `<div class="py-10 text-center text-sm font-bold text-k-red">${escHtml(data?.error || 'Challenge not found.')}</div>`;
      return;
    }
    const ch = data.challenge;
    if (ch.expired && !ch.allowLate) {
      root.innerHTML = `<div class="py-10 text-center space-y-2"><h2 class="text-2xl font-black">${escHtml(ch.title)}</h2><p class="text-sm font-bold text-k-red">This homework challenge deadline has passed.</p></div>`;
      return;
    }
    root.innerHTML = `<form id="ch-form" class="space-y-6">
      <div class="border-b border-black/10 pb-4 flex flex-wrap items-center justify-between gap-2">
        <div><h2 class="text-2xl font-black">${escHtml(ch.title)}</h2><p class="text-xs font-bold text-k-ink/55">Assigned by ${escHtml(ch.creatorName)} · ${ch.questionCount} ${ch.questionCount === 1 ? 'question' : 'questions'}${ch.deadlineAt ? ` · Due ${new Date(ch.deadlineAt).toLocaleString()}` : ''}</p></div>
      </div>
      <div><label class="block text-xs font-extrabold uppercase mb-1">Your Name / Roll No.</label><input id="ch-student-name" required maxlength="20" placeholder="Enter your full name or roll no." class="h-11 w-full rounded-md border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none"/></div>
      ${ch.questions.map((q, idx) => `
        <div class="rounded-lg border-2 border-black/10 p-4 space-y-3" data-ch-q="${escHtml(q.id)}">
          <div class="text-xs font-black uppercase text-k-purple">Question ${idx + 1}</div>
          <div class="text-lg font-black">${escHtml(q.prompt)}</div>
          ${q.mediaUrl ? `<div class="flex justify-center">${renderMediaHtml(q.mediaUrl, q.mediaType)}</div>` : ''}
          ${q.type === 'type_answer' || q.type === 'word_cloud'
            ? `<input data-ch-text="${escHtml(q.id)}" type="text" placeholder="Type your answer…" class="h-10 w-full rounded-md border-2 border-black/15 px-3 font-bold"/>`
            : q.type === 'slider'
              ? `<div><input data-ch-num="${escHtml(q.id)}" type="range" min="${q.sliderMin ?? 0}" max="${q.sliderMax ?? 100}" value="${Math.round(((q.sliderMin ?? 0) + (q.sliderMax ?? 100)) / 2)}" class="w-full accent-k-purple"/><div class="flex justify-between text-xs font-bold"><span>${q.sliderMin ?? 0}</span><span>${q.sliderMax ?? 100}</span></div></div>`
              : `<div class="grid sm:grid-cols-2 gap-2">${(q.options || []).map((o, oi) => `<label class="flex items-center gap-2 rounded-md border-2 border-black/10 p-3 font-bold cursor-pointer hover:border-k-purple"><input type="radio" name="ch-${escHtml(q.id)}" value="${oi}" class="accent-k-purple"/><span>${escHtml(o)}</span></label>`).join('')}</div>`}
        </div>`).join('')}
      <button type="submit" class="btn-3d btn-3d-green w-full h-12 rounded-md font-bold text-base cursor-pointer">Submit Homework</button>
    </form>`;

    qs('#ch-form', root)?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const studentName = (qs('#ch-student-name', root)?.value || '').trim();
      const payloadAnswers = ch.questions.map((q) => {
        if (q.type === 'type_answer' || q.type === 'word_cloud') {
          return { questionId: q.id, answerText: qs(`[data-ch-text="${q.id}"]`, root)?.value || '' };
        }
        if (q.type === 'slider') {
          return { questionId: q.id, answerNumber: Number(qs(`[data-ch-num="${q.id}"]`, root)?.value || 0) };
        }
        const checked = qs(`input[name="ch-${q.id}"]:checked`, root);
        return { questionId: q.id, answerIndex: checked ? Number(checked.value) : -1 };
      });
      const { data: res } = await apiJson(`/api/challenges/${encodeURIComponent(code)}/submit`, {
        method: 'POST',
        body: JSON.stringify({ studentName, answers: payloadAnswers }),
      });
      if (!res?.ok) return showToast(res?.error || 'Could not submit challenge.', true);
      const r = res.result;
      root.innerHTML = `<div class="space-y-5">
        <div class="rounded-xl bg-k-purple text-white p-6 text-center">
          <div class="text-xs font-extrabold uppercase tracking-wider text-k-gold">Homework Submitted!</div>
          <div class="mt-1 text-4xl font-black">${r.accuracyPct}%</div>
          <div class="text-sm font-bold text-white/85">${escHtml(r.studentName)} · ${r.correct}/${r.totalGraded} correct · ${r.score} pts</div>
        </div>
        <div class="space-y-3">${(r.details || []).map((d, i) => `
          <div class="rounded-lg border-2 ${d.isSurvey ? 'border-k-purple/20 bg-k-lilac/40' : d.isCorrect ? 'border-k-green/40 bg-k-green/5' : 'border-k-red/40 bg-k-red/5'} p-4">
            <div class="font-black text-sm">Q${i + 1}. ${escHtml(d.prompt)}</div>
            <div class="text-xs font-bold mt-1">${d.isSurvey ? 'Response recorded' : d.isCorrect ? '✓ Correct' : '✗ Incorrect'} ${d.responseLabel ? `· Your answer: ${escHtml(d.responseLabel)}` : ''}</div>
            ${d.explanation ? `<div class="text-xs font-semibold text-k-ink/75 mt-1.5">💡 ${escHtml(d.explanation)}</div>` : ''}
          </div>`).join('')}</div>
      </div>`;
      playTone('correct');
    });
  }

  /* ==================== BOOT ==================== */
  document.addEventListener('DOMContentLoaded', async () => {
    applySavedSettings();
    animateBackdropShapes();
    hydrateTopbar();

    const page = getPathPage();
    if (page === 'index') {
      initIndex();
      await initDiscover();
      const dlBtn = qs('#download-grades-btn');
      if (dlBtn) {
        dlBtn.addEventListener('click', () => {
          const csv = 'Student,Quiz,Accuracy,Score\nMaya Lin,Cosmic Rocket Rush,96%,4820\nLeo Patel,Web Dev Arena,88%,4310\nSofia Cruz,Pop Science Mystery,92%,4590\n';
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'andzee-sample-grades.csv';
          a.click();
          playTone('pop');
          showToast('Downloaded sample gradebook CSV!');
        });
      }
      const emoteStage = qs('#emote-stage');
      qsa('#demo-emote-bar button').forEach((b) => {
        b.addEventListener('click', () => {
          playTone('pop');
          if (!emoteStage) return;
          const span = document.createElement('span');
          span.textContent = b.textContent.trim();
          span.className = 'kahoot-emote-float pointer-events-none absolute bottom-10 text-3xl';
          span.style.left = `${20 + Math.random() * 60}%`;
          emoteStage.appendChild(span);
          setTimeout(() => span.remove(), 1350);
        });
      });
    }
    else if (page === 'join') { await initJoin(); animateEntrance('main', 0); }
    else if (page === 'host') { await initHost(); animateEntrance('.mode-card, main section', 55); }
    else if (page === 'create') { await initCreate(); animateEntrance('main section', 50); }
    else if (page === 'library') { await initLibrary(); animateEntrance('.quiz-card', 45); }
    else if (page === 'challenge') { await initChallenge(); animateEntrance('main', 0); }
    else if (page === 'room') await initRoom();
    else if (page === 'discover' || page === 'modes') { await initDiscover(); animateEntrance('article, .quiz-card', 50); }
    else if (page === 'profile' || page === 'collection') { await initProfile(); animateEntrance('main section', 60); }
    else if (page === 'practice') { initPractice(); animateEntrance('main section, #ans-0, #ans-1, #ans-2, #ans-3', 55); }
    else if (page === 'login') { initAuth(false); animateEntrance('main', 0); }
    else if (page === 'register') { initAuth(true); animateEntrance('main', 0); }
    else if (page === 'faq' || page === 'about') { initFaq(); animateEntrance('main section', 50); }
    else if (page === 'settings') { initSettings(); animateEntrance('main section', 50); }
    initScrollReveal(page);
  });
})();
