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
    mystery: { id: 'mystery', name: 'Mystery Quest', badge: 'Clue Deduction', color: '#8BA9D9', icon: 'search_insights', desc: 'Inspect progressive server clues before locking your deduction (-10% per clue).' },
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
    const res = await fetch(url, { credentials: 'same-origin', ...opts, headers });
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

  let audioCtx = null;
  function soundCue(kind) {
    try {
      const state = window.QA_STATE;
      if (state?.user?.preferences?.soundPack === 'muted') return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;
      const playTone = (freq, dur, type = 'triangle', gainVal = 0.06, delay = 0) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        gain.gain.setValueAtTime(gainVal, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur);
      };
      if (kind === 'correct') {
        playTone(523.25, 0.14, 'triangle', 0.08, 0);
        playTone(659.25, 0.16, 'triangle', 0.08, 0.07);
        playTone(783.99, 0.24, 'triangle', 0.08, 0.14);
      } else if (kind === 'wrong') {
        playTone(220, 0.16, 'sawtooth', 0.05, 0);
        playTone(174.61, 0.24, 'sawtooth', 0.05, 0.12);
      } else if (kind === 'start') {
        playTone(440, 0.1, 'sine', 0.07, 0);
        playTone(660, 0.16, 'sine', 0.08, 0.1);
      } else if (kind === 'podium') {
        [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.22, 'triangle', 0.07, i * 0.09));
      } else {
        playTone(640, 0.07, 'sine', 0.03, 0);
      }
    } catch {
      // Ignore audio blocks
    }
  }

  function trackEvent(event, mode = null) {
    try {
      if (navigator.doNotTrack === '1' || window.QA_STATE?.user?.analyticsOptOut) return;
      fetch('/api/analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, mode }),
        keepalive: true,
      }).catch(() => {});
    } catch {}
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
    }).catch(() => {});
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
        try { sessionStorage.setItem('qa_latest_recovery_code', res.recoveryCode); } catch {}
      }
      updateChromeUser();
      STATE.listeners.forEach((fn) => { try { fn(STATE); } catch {} });
    }
    return STATE;
  }

  async function loadUser(force = false) {
    if (STATE.loaded && !force) return STATE;
    const res = await api('/api/auth/me?optional=1');
    STATE.user = res.user || null;
    STATE.stats = res.stats || null;
    STATE.loaded = true;
    STATE.listeners.forEach((fn) => {
      try { fn(STATE); } catch {}
    });
    updateChromeUser();
    return STATE;
  }

  function onAuthReady(fn) {
    STATE.listeners.push(fn);
    if (STATE.loaded) fn(STATE);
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
        <button type="button" id="qa-nav-avatar-btn" class="inline-flex items-center gap-2 rounded-full border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1 hover:border-electric-lime transition-colors" title="Customize avatar">
          ${avHtml}
          <span class="hidden sm:inline text-label-md font-semibold text-warm-white max-w-[110px] truncate">${esc(STATE.user.nickname || STATE.user.name)}</span>
          ${modeBadge}
          <span class="material-symbols-outlined text-[16px] text-dark-on-surface-variant">palette</span>
        </button>
        <details class="ds-dropdown">
          <summary class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 text-label-md font-semibold text-warm-white hover:border-electric-lime">
            Menu <span class="material-symbols-outlined text-[16px] ml-1">expand_more</span>
          </summary>
          <div class="ds-dropdown-panel mt-1.5 text-warm-white">
            <a href="/profile" class="rounded-md px-3 py-2 text-body-md hover:bg-dark-surface-container-high">${STATE.user.accountLinked ? 'Profile &amp; XP' : 'Guest Profile &amp; Link'}</a>
            <a href="/library" class="rounded-md px-3 py-2 text-body-md hover:bg-dark-surface-container-high">My Library</a>
            <a href="/classrooms" class="rounded-md px-3 py-2 text-body-md hover:bg-dark-surface-container-high">Classrooms</a>
            <a href="/tournaments" class="rounded-md px-3 py-2 text-body-md hover:bg-dark-surface-container-high">Tournaments</a>
            <a href="/friends" class="rounded-md px-3 py-2 text-body-md hover:bg-dark-surface-container-high">Friends &amp; Clans</a>
            ${adminLink}
            <hr class="border-dark-outline-variant my-1" />
            <button type="button" id="qa-nav-logout" class="w-full text-left rounded-md px-3 py-2 text-body-md text-coral hover:bg-dark-surface-container-high">${STATE.user.accountLinked ? 'Sign Out' : 'Switch / Reset Guest'}</button>
          </div>
        </details>
      `;
      slot.querySelector('#qa-nav-avatar-btn').onclick = () => openAvatarStudio();
      slot.querySelector('#qa-nav-logout').onclick = async () => {
        await api('/api/auth/logout', { method: 'POST' });
        location.href = '/';
      };
      if (!STATE.user.onboardingCompleted && !localStorage.getItem('qa_onboarding_seen') && !['/login', '/register', '/room'].some((p) => location.pathname.startsWith(p))) {
        openOnboardingModal();
      }
    } else {
      slot.innerHTML = `
        <a href="/join" class="rounded-lg bg-electric-lime px-3.5 py-2 text-label-md font-bold text-dark-on-primary hover:bg-dark-on-primary-container transition-colors">Play as Guest</a>
        <a href="/profile" class="rounded-lg border border-dark-outline-variant px-3 py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">Profile</a>
        <a href="/login" class="hidden sm:inline-block rounded-lg border border-dark-outline-variant px-3 py-2 text-label-md font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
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
      { id: 'join', href: '/join', label: 'Join' },
      { id: 'host', href: '/host', label: 'Host' },
      { id: 'library', href: '/library', label: 'Library' },
      { id: 'create', href: '/create', label: 'Studio' },
      { id: 'modes', href: '/modes', label: 'Modes' },
      { id: 'tournaments', href: '/tournaments', label: 'Tournaments' },
      { id: 'classrooms', href: '/classrooms', label: 'Classrooms' },
      { id: 'friends', href: '/friends', label: 'Social' },
    ];

    const headerTarget = document.getElementById('qa-header');
    if (headerTarget) {
      headerTarget.innerHTML = `
        <header class="sticky top-0 z-50 border-b ${isStudio ? 'border-light-outline-variant bg-light-surface/95 text-light-on-surface' : 'border-dark-outline-variant bg-deep-charcoal/95 text-warm-white'} backdrop-blur-md">
          <div class="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
            <div class="flex items-center gap-6">
              <a href="/" class="flex items-center gap-2.5 group">
                <span class="flex h-9 w-9 items-center justify-center rounded-lg bg-electric-lime text-dark-on-primary font-display font-bold text-lg shadow-sm group-hover:scale-105 transition-transform">A</span>
                <span class="font-display text-title-md font-bold tracking-tight ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">Andzee</span>
              </a>
              <nav aria-label="Primary navigation" class="hidden lg:flex items-center gap-1">
                ${navLinks.map((l) => `
                  <a href="${l.href}" class="rounded-lg px-3 py-2 text-label-lg transition-colors ${chromeOpts.active === l.id
                    ? (isStudio ? 'bg-light-primary text-light-on-primary font-bold' : 'bg-electric-lime/15 text-electric-lime font-bold')
                    : (isStudio ? 'text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface' : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-warm-white')}">
                    ${l.label}
                  </a>
                `).join('')}
              </nav>
            </div>
            <div id="qa-nav-user-slot" class="flex items-center gap-2"></div>
          </div>
          <div id="qa-verify-banner" class="hidden border-t border-amber/30 bg-[#251E0D] px-4 py-2 text-center text-body-md text-amber">
            <span>Verify your email address to unlock full authoring &amp; recovery protection.</span>
            <button type="button" id="qa-resend-verify-btn" class="ml-3 underline font-semibold hover:text-warm-white">Resend verification email</button>
          </div>
        </header>
      `;
      const resendBtn = headerTarget.querySelector('#qa-resend-verify-btn');
      if (resendBtn) {
        resendBtn.onclick = async () => {
          resendBtn.disabled = true;
          const r = await api('/api/auth/resend-verification', { method: 'POST' });
          toast(r.message || r.error || 'Done', r.ok ? 'success' : 'error');
          setTimeout(() => { resendBtn.disabled = false; }, 10_000);
        };
      }
    }

    const footerTarget = document.getElementById('qa-footer');
    if (footerTarget) {
      footerTarget.innerHTML = `
        <footer class="border-t ${isStudio ? 'border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant' : 'border-dark-outline-variant bg-dark-surface-container-lowest text-dark-on-surface-variant'} pb-24 md:pb-10 pt-10">
          <div class="mx-auto max-w-7xl px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <div class="flex items-center gap-2 font-display font-bold ${isStudio ? 'text-light-on-surface' : 'text-warm-white'}">
                <span class="inline-flex h-6 w-6 items-center justify-center rounded bg-electric-lime text-dark-on-primary text-xs">A</span>
                Andzee · Open Source Live Trivia
              </div>
              <p class="mt-1 text-body-md">Free, community-built multiplayer quiz rooms with 4 real-time modes.</p>
            </div>
            <div class="flex flex-wrap gap-x-5 gap-y-2 text-body-md font-medium">
              <a href="/modes" class="hover:underline">Game Modes</a>
              <a href="/about" class="hover:underline">About</a>
              <a href="/faq" class="hover:underline">FAQ</a>
              <a href="/privacy" class="hover:underline">Privacy</a>
              <a href="/terms" class="hover:underline">Terms</a>
            </div>
          </div>
        </footer>
        <nav aria-label="Mobile quick navigation" class="fixed bottom-0 inset-x-0 z-40 flex lg:hidden items-center justify-around border-t border-dark-outline-variant bg-deep-charcoal/95 px-2 py-2 backdrop-blur-md">
          <a href="/" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'home' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">home</span>Home</a>
          <a href="/join" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'join' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">pin</span>Join</a>
          <a href="/host" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'host' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">sensors</span>Host</a>
          <a href="/create" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'create' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">edit_note</span>Create</a>
          <a href="/profile" class="flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] ${chromeOpts.active === 'profile' ? 'text-electric-lime font-bold' : 'text-dark-on-surface-variant'}"><span class="material-symbols-outlined text-[20px]">person</span>Profile</a>
        </nav>
      `;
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
