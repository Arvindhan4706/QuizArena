/**
 * Andzee Stitch Kahoot-Style Frontend Wiring
 * Connects Stitch-designed HTML screens to live Andzee APIs and Socket.IO.
 * Zero localStorage usage: auth uses HttpOnly session cookies, active match tokens use sessionStorage.
 */
(function () {
  'use strict';

  const AVATAR_FILE_MAP = {
    kaelen: '/images/stitch/avatars/kaelen.jpg',
    fox: '/images/stitch/avatars/fox.jpg',
    astro: '/images/stitch/avatars/astro.jpg',
    robot: '/images/stitch/avatars/robot.jpg',
    cat: '/images/stitch/avatars/cat.jpg',
    dino: '/images/stitch/avatars/panda.jpg',
    crown: '/images/stitch/avatars/owl.jpg',
    'dr-evelyn': '/images/stitch/avatars/dr-evelyn.jpg',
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
    return AVATAR_FILE_MAP[key] || '/images/stitch/avatars/kaelen.jpg';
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

  function waitForSocketIo(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      if (typeof window.io === 'function') return resolve(window.io);
      const start = Date.now();
      const iv = setInterval(() => {
        if (typeof window.io === 'function') {
          clearInterval(iv);
          resolve(window.io);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(iv);
          reject(new Error('Realtime connection client failed to load.'));
        }
      }, 60);
    });
  }

  async function connectSocket() {
    const ioFn = await waitForSocketIo();
    if (window.__andzeeSocket && window.__andzeeSocket.connected) {
      return window.__andzeeSocket;
    }
    const socket = ioFn({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
    window.__andzeeSocket = socket;
    return await new Promise((resolve, reject) => {
      if (socket.connected) return resolve(socket);
      const timer = setTimeout(() => reject(new Error('Timed out connecting to game server.')), 8000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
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
  function playTone(kind) {
    try {
      const raw = sessionStorage.getItem('andzee_settings');
      const prefs = raw ? JSON.parse(raw) : { sfx: 80 };
      if (prefs.sfx === 0) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const vol = Math.min(0.14, ((prefs.sfx ?? 80) / 100) * 0.12);
      const seq = {
        pop: [[520, 0.06]],
        lock: [[440, 0.06], [660, 0.08]],
        correct: [[523, 0.07], [659, 0.08], [784, 0.14]],
        wrong: [[300, 0.09], [220, 0.16]],
        podium: [[523, 0.08], [659, 0.08], [784, 0.09], [1046, 0.22]],
      }[kind] || [[480, 0.06]];
      let t = audioCtx.currentTime;
      seq.forEach(([freq, dur]) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + dur);
        t += dur * 0.85;
      });
    } catch {
      // Audio is optional
    }
  }

  async function hydrateTopbar() {
    const profileBtn = qs('header button[aria-label="User profile"], header button:has(img[alt*="User profile"])');
    const me = await getMe(false).catch(() => ({ user: null }));
    const user = me?.user;

    if (profileBtn) {
      const nameEl = qs('[data-user-name]', profileBtn) || qs('span', profileBtn);
      const xpEl = qs('[data-user-xp]', profileBtn);
      const img = qs('img', profileBtn);
      if (user) {
        if (nameEl) nameEl.textContent = user.name || user.nickname || 'Player';
        if (xpEl) xpEl.textContent = `${Number(user.totalPoints || user.xp || 0).toLocaleString()} XP`;
        if (img && user.avatar) img.src = getAvatarUrl(user.avatar);
        profileBtn.title = `Signed in as ${user.name || 'Player'}`;
        profileBtn.addEventListener('click', () => {
          window.location.href = '/profile';
        });
      } else {
        if (nameEl) nameEl.textContent = 'Sign In';
        if (xpEl) xpEl.textContent = '0 XP';
        profileBtn.title = 'Sign in to Andzee';
        profileBtn.addEventListener('click', () => {
          window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        });
      }
    }

    // Upgrade any leftover "#" anchor or quick button links in nav/footer
    const routeByText = {
      play: '/join',
      host: '/host',
      discover: '/discover',
      modes: '/modes',
      studio: '/create',
      library: '/library',
      practice: '/practice',
      settings: '/settings',
      profile: '/profile',
      about: '/about',
      faq: '/faq',
      privacy: '/privacy',
      terms: '/terms',
      'explore quizzes': '/discover',
      'play as guest': '/join',
      'sign up': '/register',
      'sign in': '/login',
    };
    qsa('a[href="#"]').forEach((a) => {
      const t = a.textContent.trim().toLowerCase();
      if (routeByText[t]) a.href = routeByText[t];
    });

    const exploreBtn = qs('#explore-menu-btn');
    const exploreMenu = qs('#explore-menu');
    if (exploreBtn && exploreMenu) {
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

    const soundBtn = qs('#sound-toggle-btn');
    if (soundBtn) {
      const getMuted = () => {
        try {
          const s = JSON.parse(sessionStorage.getItem('andzee_settings') || '{}');
          return s.sfx === 0;
        } catch {
          return false;
        }
      };
      const syncSoundUi = (muted) => {
        soundBtn.setAttribute('aria-pressed', String(muted));
        const ic = qs('.material-symbols-outlined', soundBtn);
        if (ic) ic.textContent = muted ? 'volume_off' : 'volume_up';
      };
      syncSoundUi(getMuted());
      soundBtn.addEventListener('click', () => {
        let s = {};
        try { s = JSON.parse(sessionStorage.getItem('andzee_settings') || '{}'); } catch {}
        const nextMuted = s.sfx !== 0;
        s.sfx = nextMuted ? 0 : 80;
        sessionStorage.setItem('andzee_settings', JSON.stringify(s));
        syncSoundUi(nextMuted);
        if (!nextMuted) playTone('pop');
      });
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
          const badges = ['bg-[#ffc00a] text-[#333333]', 'bg-[#c9ced6] text-[#333333]', 'bg-[#d6833a] text-white'];
          rankingsEl.innerHTML = rows.slice(0, 5).map((r, i) => `
            <li class="flex items-center justify-between p-3 rounded-xl bg-[#f2f2f2] kahoot-pop-in" style="animation-delay:${i * 55}ms">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full ${badges[i] || 'bg-white text-[#333333]'} font-black text-xs flex items-center justify-center">${i + 1}</span>
                <span class="font-bold">${escHtml(r.name || r.nickname || 'Player')}</span>
              </div>
              <span class="font-black text-[#46178f]">${Number(r.totalPoints || r.xp || r.score || 0).toLocaleString()}</span>
            </li>`).join('');
        })
        .catch(() => {});
    }
  }

  /* ==================== PAGE: JOIN ==================== */
  async function initJoin() {
    const form = qs('#join-form');
    const codeInput = qs('#join-code') || qs('#game-pin');
    const nickInput = qs('#join-nick') || qs('#nickname');
    const statusEl = qs('#status-msg');
    const enterBtn = qs('#enter-btn');
    const avatarBtns = qsa('#avatar-selector .avatar-pill');
    const params = new URLSearchParams(window.location.search);

    let selectedAvatar = 'fox';
    if (avatarBtns.length > 0) {
      const markAvatar = (btn) => {
        avatarBtns.forEach((b) => {
          b.classList.remove('ring-4', 'ring-secondary', 'bg-secondary-fixed', 'scale-105');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('ring-4', 'ring-secondary', 'bg-secondary-fixed', 'scale-105');
        btn.setAttribute('aria-pressed', 'true');
        selectedAvatar = (btn.dataset.avatar || 'fox').slice(0, 12);
      };
      markAvatar(avatarBtns[0]);
      avatarBtns.forEach((btn) => btn.addEventListener('click', () => markAvatar(btn)));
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
    if (nickInput && !nickInput.value && me?.user) {
      nickInput.value = (me.user.name || me.user.nickname || '').slice(0, 20);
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
        setStatus('Nickname must be 2 to 20 characters.', true);
        nickInput?.focus();
        return;
      }

      const prevHtml = enterBtn ? enterBtn.innerHTML : '';
      if (enterBtn) {
        enterBtn.disabled = true;
        enterBtn.textContent = 'Joining Arena...';
      }

      try {
        await ensureGuestOrUser(nickname, selectedAvatar);
        const socket = await connectSocket();
        const res = await emitAck(socket, 'player:join', {
          code,
          nickname,
          avatar: selectedAvatar,
        });
        if (!res?.ok) {
          throw new Error(res?.error || 'Could not join room.');
        }
        sessionStorage.setItem(
          `qa_player_${code}`,
          JSON.stringify({
            code,
            playerId: res.playerId,
            token: res.token || res.playerToken,
            nickname: res.nickname || nickname,
            avatar: selectedAvatar,
          })
        );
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
    const modeCards = qsa('#mode-grid [data-mode-card]');
    const maxPlayerBtns = qsa('#max-players-group button');
    const launchBtn = qsa('button').find((b) => b.textContent.includes('Launch Live Room PIN'));

    let quizzes = [];
    let selectedQuizId = params.get('quizId') || null;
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
      const revDisp = qs('[data-rev-display]');
      const revProg = qs('[data-rev-prog]');
      const revSb = qs('[data-rev-sb]');
      if (revDisp) revDisp.textContent = DISPLAY_LABELS[selectedDisplayMode] || selectedDisplayMode;
      if (revProg) revProg.textContent = selectedProgMode === 'auto' ? 'Auto Next (5s)' : 'Manual Next';
      if (revSb) {
        revSb.textContent = selectedSmartBoard ? 'ON' : 'OFF';
        revSb.style.color = selectedSmartBoard ? '#26890C' : '#E21B3C';
      }
    }

    const displayBtns = qsa('#display-mode-group [data-display-mode]');
    displayBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDisplayMode = btn.dataset.displayMode || 'smartboard_only';
        displayBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle('border-[#46178F]', on);
          b.classList.toggle('bg-[#F4F0FA]', on);
          b.classList.toggle('border-[#E4E4EA]', !on);
          b.classList.toggle('bg-white', !on);
        });
        playTone('pop');
        syncHostReview();
      });
    });

    const progBtns = qsa('#progression-mode-group [data-prog]');
    progBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedProgMode = btn.dataset.prog === 'auto' ? 'auto' : 'manual';
        progBtns.forEach((b) => {
          const on = b === btn;
          b.classList.toggle('bg-[#46178F]', on);
          b.classList.toggle('text-white', on);
          b.classList.toggle('text-[#555566]', !on);
        });
        playTone('pop');
        syncHostReview();
      });
    });

    const sbToggleBtn = qs('#host-smartboard-toggle');
    if (sbToggleBtn) {
      sbToggleBtn.addEventListener('click', () => {
        selectedSmartBoard = !selectedSmartBoard;
        sbToggleBtn.setAttribute('aria-pressed', String(selectedSmartBoard));
        sbToggleBtn.textContent = `Smartboard: ${selectedSmartBoard ? 'ON' : 'OFF'}`;
        sbToggleBtn.className = `cursor-pointer px-3.5 py-2 rounded-xl font-display font-black text-xs border ${
          selectedSmartBoard ? 'bg-[#DCFCE7] text-[#26890C] border-[#26890C]/30' : 'bg-[#FFF1F2] text-[#E21B3C] border-[#E21B3C]/30'
        }`;
        playTone('pop');
        syncHostReview();
      });
    }
    syncHostReview();

    function highlightMode(mode) {
      selectedMode = mode;
      modeCards.forEach((card, idx) => {
        const cardMode = modeMap[idx] || 'speed';
        const active = cardMode === mode;
        const badge = qs('.mode-badge', card);
        card.classList.toggle('ring-4', active);
        card.classList.toggle('ring-[#46178F]', active);
        card.classList.toggle('opacity-95', !active);
        if (badge) badge.classList.toggle('hidden', !active);
      });
    }
    highlightMode(selectedMode);
    modeCards.forEach((card, idx) => {
      card.addEventListener('click', () => highlightMode(modeMap[idx] || 'speed'));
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
          <div class="p-6 rounded-xl bg-surface-container-low border border-outline-variant/50 text-center space-y-3">
            <p class="font-title-lg text-title-lg text-on-surface">No quizzes in your library yet</p>
            <p class="font-body-sm text-body-sm text-on-surface-variant">Sign in and create a quiz in Quiz Studio to host a live game room.</p>
            <div class="flex flex-wrap justify-center gap-3 pt-1">
              <a href="/create" class="px-4 py-2 rounded-lg bg-secondary text-on-secondary font-label-md">Create a Quiz</a>
              <a href="/login?next=/host" class="px-4 py-2 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface font-label-md">Sign In</a>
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
              class="w-full text-left p-4 rounded-xl border-2 transition-all flex items-center justify-between gap-4 ${
                active
                  ? 'border-secondary bg-primary-fixed/40 shadow-sm'
                  : 'border-outline-variant/40 bg-surface-container-lowest hover:border-secondary/60'
              }">
              <div class="flex items-center gap-3.5 min-w-0">
                <div class="w-11 h-11 rounded-lg bg-primary-container text-on-primary flex items-center justify-center shrink-0">
                  <span class="material-symbols-outlined">quiz</span>
                </div>
                <div class="min-w-0">
                  <div class="font-title-lg text-title-lg text-on-surface truncate">${escHtml(q.title)}</div>
                  <div class="font-body-sm text-body-sm text-on-surface-variant">${qCount} Questions • ${escHtml(q.subject || 'General')} • ${escHtml(q.difficulty || 'Medium')}</div>
                </div>
              </div>
              <span class="w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                active ? 'bg-secondary text-on-secondary' : 'border-2 border-outline-variant'
              }">
                ${active ? '<span class="material-symbols-outlined text-[16px]">check</span>' : ''}
              </span>
            </button>`;
        })
        .join('');

      qsa('[data-quiz-id]', quizListEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedQuizId = btn.dataset.quizId;
          renderQuizzes(searchInput?.value || '');
        });
      });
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
    const titleInput = qs('input[aria-label="Quiz Title"]');
    const promptInput = qs('#question-prompt');
    const qListEl = qs('#question-list');
    const addBtn = qs('#add-question-btn');
    const timerBtns = qsa('#timer-group button');
    const correctToggles = qsa('.correct-toggle');
    const answerInputs = qsa('main input[placeholder^="Add answer"]');
    const importBtn = qsa('main button').find((b) => b.textContent.includes('Import CSV'));
    const saveBtn = qsa('main button').find((b) => b.textContent.trim() === 'Save Quiz');
    const hostBtn = qsa('main button').find((b) => b.textContent.includes('Save & Host Live'));
    const statusEl = qs('#create-status');

    const state = {
      id: params.get('id') || undefined,
      title: titleInput?.value || 'Untitled Andzee Quiz',
      subject: 'General Knowledge',
      difficulty: 'Medium',
      questions: [
        {
          id: 'q-1',
          prompt: promptInput?.value || 'Which planet is known as the Red Planet?',
          options: ['Venus', 'Mars', 'Jupiter', 'Saturn'],
          correctIndex: 1,
          timeLimit: 20,
        },
      ],
      activeIdx: 0,
    };

    function setStatus(msg, isError = false) {
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, isError);
    }

    if (state.id) {
      const { data } = await apiJson(`/api/quizzes/${encodeURIComponent(state.id)}`, { method: 'GET' });
      if (data?.ok && data.quiz) {
        state.title = data.quiz.title;
        state.subject = data.quiz.subject || 'General Knowledge';
        state.difficulty = data.quiz.difficulty || 'Medium';
        if (Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
          state.questions = data.quiz.questions.map((q, idx) => ({
            id: q.id || `q-${idx + 1}`,
            prompt: q.prompt || '',
            options: Array.isArray(q.options) ? [...q.options] : ['', '', '', ''],
            correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : 0,
            timeLimit: Number(q.timeLimit) || 20,
          }));
        }
        if (titleInput) titleInput.value = state.title;
      }
    }

    function syncInputsFromQuestion() {
      const q = state.questions[state.activeIdx];
      if (!q) return;
      if (promptInput) promptInput.value = q.prompt || '';
      answerInputs.forEach((inp, i) => {
        inp.value = q.options[i] || '';
      });
      timerBtns.forEach((btn) => {
        const secs = parseInt(btn.textContent, 10);
        const active = secs === q.timeLimit;
        btn.classList.toggle('bg-[#46178F]', active);
        btn.classList.toggle('text-white', active);
        btn.classList.toggle('bg-[#F8F8FB]', !active);
      });
      correctToggles.forEach((btn, i) => {
        const isCorrect = i === q.correctIndex;
        btn.classList.toggle('bg-white', isCorrect);
        btn.classList.toggle('text-[#222222]', isCorrect);
        btn.setAttribute('aria-pressed', String(isCorrect));
      });
      renderQuestionList();
    }

    function renderQuestionList() {
      if (!qListEl) return;
      qListEl.innerHTML = state.questions
        .map((q, idx) => {
          const active = idx === state.activeIdx;
          return `
            <button type="button" data-q-idx="${idx}"
              class="w-full text-left p-3 rounded-lg border-2 transition-all ${
                active
                  ? 'border-secondary bg-primary-fixed/50 shadow-sm'
                  : 'border-outline-variant/40 bg-surface-container-lowest hover:border-secondary/50'
              }">
              <div class="flex items-center justify-between text-xs font-bold mb-1">
                <span class="text-primary">Q${idx + 1}</span>
                <span class="text-on-surface-variant">${q.timeLimit}s</span>
              </div>
              <p class="text-sm text-on-surface truncate font-medium">${escHtml(q.prompt || 'Untitled question')}</p>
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

    if (titleInput) {
      titleInput.addEventListener('input', () => {
        state.title = titleInput.value;
      });
    }
    if (promptInput) {
      promptInput.addEventListener('input', () => {
        state.questions[state.activeIdx].prompt = promptInput.value;
        renderQuestionList();
      });
    }
    answerInputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        const q = state.questions[state.activeIdx];
        while (q.options.length <= i) q.options.push('');
        q.options[i] = inp.value;
      });
    });
    timerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.questions[state.activeIdx].timeLimit = parseInt(btn.textContent, 10) || 20;
        syncInputsFromQuestion();
      });
    });
    correctToggles.forEach((btn, i) => {
      btn.addEventListener('click', () => {
        state.questions[state.activeIdx].correctIndex = i;
        syncInputsFromQuestion();
      });
    });
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        state.questions.push({
          id: `q-${state.questions.length + 1}-${Date.now().toString(36)}`,
          prompt: `Question ${state.questions.length + 1}`,
          options: ['Option A', 'Option B', 'Option C', 'Option D'],
          correctIndex: 0,
          timeLimit: 20,
        });
        state.activeIdx = state.questions.length - 1;
        syncInputsFromQuestion();
      });
    }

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
        const text = await file.text();
        const importTitle = (titleInput?.value || state.title || file.name.replace(/\.csv$/i, '') || 'Imported Quiz').trim();
        const { data } = await apiJson('/api/quizzes/import', {
          method: 'POST',
          body: JSON.stringify({
            title: importTitle.length >= 2 ? importTitle : 'Imported Quiz',
            subject: state.subject || 'General Knowledge',
            difficulty: state.difficulty || 'Medium',
            csvText: text,
          }),
        });
        const importedQuestions = Array.isArray(data?.questions) ? data.questions : data?.quiz?.questions;
        if (data?.ok && Array.isArray(importedQuestions) && importedQuestions.length > 0) {
          state.questions = importedQuestions;
          if (data?.quiz?.id) state.id = data.quiz.id;
          state.activeIdx = 0;
          syncInputsFromQuestion();
          setStatus(`Imported ${importedQuestions.length} questions from CSV.`);
        } else {
          setStatus(data?.error || 'Could not parse CSV file.', true);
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
        const opts = q.options.map((o) => String(o || '').trim()).filter(Boolean);
        return {
          id: q.id || `q-${idx + 1}`,
          prompt: String(q.prompt || '').trim(),
          options: opts.length >= 2 ? opts : ['True', 'False'],
          correctIndex: Math.min(q.correctIndex || 0, Math.max(0, opts.length - 1)),
          timeLimit: Math.max(5, Math.min(120, Number(q.timeLimit) || 20)),
        };
      });
      const payload = {
        ...(state.id ? { id: state.id } : {}),
        title: (state.title || '').trim() || 'Untitled Quiz',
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
      setStatus('Quiz saved to your library.');
      return data.quiz;
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        try {
          await saveCurrentQuiz();
        } catch (err) {
          setStatus(err.message || 'Save failed.', true);
        }
      });
    }

    if (hostBtn) {
      hostBtn.addEventListener('click', async () => {
        try {
          const saved = await saveCurrentQuiz();
          if (!saved?.id) return;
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
        }
      });
    }

    syncInputsFromQuestion();
  }

  /* ==================== PAGE: LIBRARY ==================== */
  async function initLibrary() {
    const grid = qs('#quiz-grid');
    const emptyState = qs('#empty-state');
    const searchInput = qs('#quiz-search');
    const createBtn = qsa('button').find((b) => b.textContent.includes('Create Quiz'));

    if (createBtn) {
      createBtn.addEventListener('click', () => { window.location.href = '/create'; });
    }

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
        grid.innerHTML = '';
        if (emptyState) {
          emptyState.classList.remove('hidden');
          const createAnchor = qs('a, button', emptyState);
          if (createAnchor && createAnchor.tagName === 'A') createAnchor.href = '/create';
        }
        return;
      }
      if (emptyState) emptyState.classList.add('hidden');

      grid.innerHTML = visible
        .map((q) => {
          const qCount = Array.isArray(q.questions) ? q.questions.length : q.questionCount || 0;
          return `
            <article class="quiz-card bg-surface-container-lowest rounded-xl shadow-md hover:shadow-lg transition-shadow overflow-hidden flex flex-col border border-outline-variant/30">
              <div class="h-28 bg-primary-container text-on-primary px-5 py-4 flex flex-col justify-between relative overflow-hidden">
                <div class="flex items-center justify-between">
                  <span class="px-2.5 py-1 rounded-full bg-on-primary/20 font-label-sm text-label-sm">${escHtml(q.subject || 'Quiz')}</span>
                  <span class="material-symbols-outlined">quiz</span>
                </div>
                <span class="font-label-sm text-label-sm text-on-primary/90">Live Ready</span>
              </div>
              <div class="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <h2 class="font-title-lg text-title-lg text-on-surface mb-3">${escHtml(q.title)}</h2>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="px-3 py-1 rounded-full bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm">${qCount} Questions</span>
                    <span class="px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm">${escHtml(q.difficulty || 'Medium')}</span>
                  </div>
                </div>
                <div class="pt-4 mt-5 border-t border-outline-variant/40 flex items-center justify-between gap-2">
                  <button type="button" data-action="host" data-id="${escHtml(q.id)}" class="px-3.5 py-2 rounded-lg bg-secondary text-on-secondary font-label-md text-label-md">Host Live</button>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-action="edit" data-id="${escHtml(q.id)}" class="px-3 py-2 rounded-lg bg-surface-container-low text-on-surface font-label-sm">Edit</button>
                    <button type="button" data-action="delete" data-id="${escHtml(q.id)}" class="p-2 rounded-lg text-error hover:bg-error-container/40" aria-label="Delete quiz">
                      <span class="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              </div>
            </article>`;
        })
        .join('');

      qsa('[data-action]', grid).forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const act = btn.dataset.action;
          if (act === 'host') window.location.href = `/host?quizId=${encodeURIComponent(id)}`;
          else if (act === 'edit') window.location.href = `/create?id=${encodeURIComponent(id)}`;
          else if (act === 'delete') {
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

    if (searchInput) searchInput.addEventListener('input', () => renderGrid(searchInput.value));
    await loadQuizzes();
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

    const headerPinEl = qsa('header span').find((el) => el.textContent.includes('PIN:'));
    const headerQEl = qsa('header span').find((el) => el.textContent.includes('Lobby') || el.textContent.includes('Question'));
    const dispBadgeEl = qs('#room-display-badge');
    const progBadgeEl = qs('#room-prog-badge');
    const sbBadgeEl = qs('#room-sb-badge');
    const openSbLink = qs('#open-smartboard-link');
    const timerValEl = qs('#timer-value');
    const timerRingEl = qs('#timer-ring');
    const warningBanner = qs('#player-warning-banner');
    const mainSection = qs('main section');
    const questionCard = qs('main section > div:first-child');
    const answerGrid = qs('#answer-grid');
    const asideWrap = qs('main aside');
    const asideCountEl = qsa('aside span').find((el) => el.textContent.includes('Players'));
    const asideListEl = qs('#standings-list');
    const cheatCenter = qs('#cheat-alert-center');
    const cheatCountEl = qs('#cheat-alert-count');
    const cheatListEl = qs('#cheat-alert-list');
    const sbToggleBtn = qs('#sb-toggle-btn');
    const progToggleBtn = qs('#prog-toggle-btn');
    const pauseBtn = qs('#pause-btn');
    const revealBtn = qs('#reveal-btn');
    const nextBtn = qs('#next-btn');
    const endBtn = qs('#end-quiz-btn');
    const controlsBar = qs('#host-controls-bar');

    if (headerPinEl && code) headerPinEl.textContent = `PIN: ${code}`;
    if (!isHost && controlsBar) controlsBar.classList.add('hidden');
    if (isHost && openSbLink && code) {
      openSbLink.href = `/room/${code}?role=smartboard`;
      openSbLink.classList.remove('hidden');
    }
    if (isHost && cheatCenter) cheatCenter.classList.remove('hidden');
    if (isSmartboard) {
      if (asideWrap) asideWrap.classList.add('hidden');
      if (mainSection) mainSection.className = 'lg:col-span-12 flex flex-col gap-6';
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

    function updateCountdown(endsAt, totalSec, paused = false) {
      clearInterval(timerHandle);
      if (paused) {
        if (timerValEl) timerValEl.textContent = '⏸';
        return;
      }
      if (!endsAt) {
        if (timerValEl) {
          timerValEl.textContent = '--';
          timerValEl.classList.remove('animate-pulse-urgent');
        }
        if (timerRingEl) timerRingEl.setAttribute('stroke', '#46178F');
        return;
      }
      const tick = () => {
        const rem = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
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
      if (asideCountEl) asideCountEl.textContent = `${state?.playerCount ?? players.length} Players`;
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

      if (headerPinEl) headerPinEl.textContent = `PIN: ${state.code}`;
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
              <p class="font-semibold text-white/85 text-sm">${isHost ? 'Share this 4-digit PIN (or open Smartboard link above) and press Start Quiz.' : 'You are in! Waiting for the host to launch Question 1.'}</p>
            </div>`;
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
                  <a href="/host" class="px-5 py-3 rounded-xl btn-3d btn-3d-green font-display font-extrabold text-sm">Host Another Match</a>
                </div>` : '<div class="pt-3"><a href="/join" class="inline-flex px-5 py-2.5 rounded-xl bg-white/15 font-display font-bold text-sm">Back to Join</a></div>'}
            </div>`;

          qs('#podium-next-btn', questionCard)?.addEventListener('click', () => {
            emitAck(window.__andzeeSocket, 'host:podium_next', { code });
          });
          qs('#podium-auto-btn', questionCard)?.addEventListener('click', () => {
            emitAck(window.__andzeeSocket, 'host:podium_auto', { code, auto: !state.podiumAuto });
          });
        }
        if (answerGrid) answerGrid.innerHTML = '';
        return;
      }

      // 3. ACTIVE / PAUSED / RESULTS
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

      if (questionCard) {
        questionCard.innerHTML = `
          <div class="${isNewStage ? 'kahoot-pop-in' : ''}">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4F0FA] text-[#46178F] font-display font-black text-xs">${escHtml(state.quizTitle || 'Quiz Arena')}</span>
              <span class="px-3 py-1 rounded-full bg-[#F2F2F7] text-[#555566] font-display font-extrabold text-xs">${state.answeredCount || 0}/${state.playerCount || 0} answered</span>
            </div>
            ${state.status === 'paused' ? '<div class="mt-3 px-4 py-2 rounded-xl bg-[#FFF7ED] text-[#D89E00] text-center font-display font-black text-sm">⏸ MATCH PAUSED BY HOST</div>' : ''}
            <h1 class="font-display font-black text-2xl sm:text-4xl text-[#1A1A2E] text-center py-5">${
              hideQuestionOnPlayer
                ? 'Look at the Smartboard &amp; tap your answer!'
                : escHtml(q.prompt || personalizedQuestion?.prompt || 'Question')
            }</h1>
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

      if (answerGrid) {
        if (isNewStage && state.status === 'results' && selectedAnswer !== null && q.correctIndex === selectedAnswer) {
          playTone('correct');
          launchConfetti(26);
        } else if (isNewStage && state.status === 'results' && selectedAnswer !== null && q.correctIndex !== selectedAnswer) {
          playTone('wrong');
        }
        answerGrid.innerHTML = options.map((opt, idx) => {
          const optText = hideOptionTextOnPlayer
            ? `Choice ${['A', 'B', 'C', 'D', 'E', 'F'][idx] || idx + 1}`
            : (typeof opt === 'string' ? opt : opt?.text ?? `Option ${idx + 1}`);
          const isPicked = selectedAnswer === idx;
          const isCorrect = state.status === 'results' && q.correctIndex === idx;
          const dimWrong = state.status === 'results' && q.correctIndex !== idx;
          const slamClass = isNewStage && state.status !== 'results' ? 'kahoot-tile-slam' : '';
          const slamDelay = isNewStage && state.status !== 'results' ? `style="animation-delay:${idx * 65}ms"` : '';
          return `
            <button type="button" data-ans-idx="${idx}" ${isHost || isSmartboard || selectedAnswer !== null || state.status !== 'active' ? 'disabled' : ''} ${slamDelay}
              class="btn-3d cursor-pointer ${slamClass} ${tileClasses[idx % 4]} rounded-2xl p-6 text-left flex items-center justify-between gap-4 text-white transition-all ${
                isPicked ? 'ring-4 ring-white' : ''
              } ${isCorrect ? 'kahoot-correct-pop ring-4 ring-[#FFD12D]' : ''} ${dimWrong ? 'opacity-40 scale-95' : ''}">
              <div class="flex items-center gap-3.5 min-w-0">
                <span class="w-11 h-11 rounded-xl bg-black/20 flex items-center justify-center shrink-0 font-black text-xl">${shapes[idx % 4]}</span>
                <span class="font-display font-black text-lg sm:text-xl truncate">${escHtml(optText)}</span>
              </div>
              ${isCorrect ? '<span class="material-symbols-outlined">check_circle</span>' : ''}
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

      if (isHost && nextBtn) nextBtn.textContent = 'Next Question →';
    }

    // Player Browser Tab / Focus Anti-Cheat Monitoring (only reports active-round browser focus events)
    if (!isHost && !isSmartboard) {
      let lastActAt = 0;
      const reportActivity = (activityType) => {
        if (!currentState || currentState.status !== 'active') return;
        const now = Date.now();
        if (now - lastActAt < 1600) return;
        lastActAt = now;
        window.__andzeeSocket?.emit('player:activity', { code, activityType, timestamp: now });
      };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) reportActivity('tab_switch');
      });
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
        if (warningBanner) {
          warningBanner.textContent = payload?.message || 'Host warning: stay focused on the quiz tab.';
          warningBanner.classList.remove('hidden');
          shakeEl(warningBanner);
          setTimeout(() => warningBanner.classList.add('hidden'), 6000);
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

      if (isHost && hostSession?.hostToken) {
        const res = await emitAck(socket, 'host:reconnect', { code, token: hostSession.hostToken });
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
          avatar: playerSession.avatar || 'fox',
          token: playerSession.token,
        });
        if (res?.ok && res.state) renderState(res.state);
      } else {
        await emitAck(socket, 'room:request_state', { code }).then((r) => r?.state && renderState(r.state));
      }

      if (isHost) {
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
    const filterBtns = qsa('#category-filters button');
    const grid = qs('#quizzes-grid');
    const countLabel = qs('#quiz-count-label');

    // Wire mode Play/Host buttons inside Stitch's modes/discover cards cleanly
    qsa('a[href="#"]').forEach((a) => {
      if (a.textContent.includes('Host')) a.href = '/host';
      else if (a.textContent.includes('Play')) a.href = '/practice';
    });
    qsa('button').forEach((btn) => {
      const txt = btn.textContent.trim();
      if (txt === 'Host Live') btn.addEventListener('click', () => { window.location.href = '/host'; });
      else if (txt === 'Play Solo') btn.addEventListener('click', () => { window.location.href = '/practice'; });
    });

    if (!grid) return;
    let selectedCat = 'All';
    const me = await getMe(false).catch(() => ({ user: null }));
    let userQuizzes = [];
    if (me?.user) {
      const { data } = await apiJson('/api/quizzes?limit=50', { method: 'GET' });
      userQuizzes = Array.isArray(data?.quizzes) ? data.quizzes : [];
    }

    function applyFilter() {
      const cards = qsa('article, .quiz-card', grid);
      const q = (searchInput?.value || '').trim().toLowerCase();
      let shown = 0;
      cards.forEach((card) => {
        const text = card.textContent.toLowerCase();
        const catMatch = selectedCat === 'All' || text.includes(selectedCat.toLowerCase());
        const qMatch = !q || text.includes(q);
        const vis = catMatch && qMatch;
        card.classList.toggle('hidden', !vis);
        if (vis) shown++;
      });
      if (countLabel) countLabel.textContent = `${shown + userQuizzes.length} Quizzes Available`;
    }

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCat = btn.textContent.trim();
        filterBtns.forEach((b) => {
          b.classList.remove('bg-[#46178F]', 'text-white', 'shadow-[0_4px_0_#260A54]', 'bg-primary-container', 'text-on-primary');
          b.classList.add('bg-white', 'text-[#44444F]', 'border-2', 'border-[#E4E4EA]');
        });
        btn.classList.remove('bg-white', 'text-[#44444F]', 'border-2', 'border-[#E4E4EA]');
        btn.classList.add('bg-[#46178F]', 'text-white', 'shadow-[0_4px_0_#260A54]');
        applyFilter();
      });
    });
    if (searchInput) searchInput.addEventListener('input', applyFilter);
    applyFilter();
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

    const me = await getMe(true).catch(() => ({ user: null }));
    if (me?.user) {
      const heroName = qs('main h1');
      const heroAvatar = qs('main img');
      if (heroName) heroName.textContent = me.user.name || me.user.nickname || 'Player';
      if (heroAvatar && me.user.avatar) heroAvatar.src = getAvatarUrl(me.user.avatar);

      // Add crisp Logout button right beside Join Game
      if (joinBtn && joinBtn.parentElement && !qs('#stitch-logout-btn')) {
        const outBtn = document.createElement('button');
        outBtn.id = 'stitch-logout-btn';
        outBtn.type = 'button';
        outBtn.className = 'px-4 py-2.5 rounded-lg bg-surface-container-lowest/20 text-on-primary font-label-md hover:bg-surface-container-lowest/30';
        outBtn.textContent = 'Sign Out';
        outBtn.addEventListener('click', async () => {
          await apiJson('/api/auth/logout', { method: 'POST', body: '{}' });
          window.location.href = '/';
        });
        joinBtn.parentElement.appendChild(outBtn);
      }

      const { data: hist } = await apiJson('/api/history?limit=15', { method: 'GET' });
      const tbody = qs('table tbody');
      if (tbody && Array.isArray(hist?.history) && hist.history.length > 0) {
        tbody.innerHTML = hist.history
          .map((m) => `
            <tr class="border-b border-outline-variant/40">
              <td class="py-4 px-6 font-label-md text-on-surface">${escHtml(m.quizTitle || 'Live Match')}</td>
              <td class="py-4 px-6 text-on-surface-variant">${escHtml(m.mode || 'speed')}</td>
              <td class="py-4 px-6 font-bold text-primary">#${m.placement || 1}</td>
              <td class="py-4 px-6 text-right font-bold text-secondary">${Number(m.score || 0).toLocaleString()}</td>
              <td class="py-4 px-6 text-right text-on-surface-variant">${m.playedAt ? new Date(m.playedAt).toLocaleDateString() : 'Recent'}</td>
            </tr>`)
          .join('');
      }
    }
  }

  /* ==================== PAGE: PRACTICE ==================== */
  function initPractice() {
    const startBtn = qs('#start-drill-btn');
    const diffBtns = qsa('#difficulty-toggle button');
    const catBtns = qsa('#category-grid button');
    const badge = qs('#preview-category-badge');
    const qText = qs('#preview-question');
    const timerEl = qs('#preview-timer');
    const feedback = qs('#preview-feedback');
    const feedbackText = qs('#feedback-text');
    const ansBtns = [0, 1, 2, 3].map((i) => qs(`#ans-${i}`)).filter(Boolean);

    const bank = [
      { category: 'Science & Space', difficulty: 'Easy', prompt: 'Which planet in our solar system has the most moons?', options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'], correctIndex: 1 },
      { category: 'World Geography', difficulty: 'Medium', prompt: 'Which mountain range separates Europe from Asia?', options: ['Alps', 'Ural Mountains', 'Andes', 'Caucasus'], correctIndex: 1 },
      { category: 'Tech & Coding', difficulty: 'Medium', prompt: 'Which HTTP status code indicates a resource was created?', options: ['200 OK', '201 Created', '204 No Content', '301 Moved'], correctIndex: 1 },
      { category: 'History', difficulty: 'Hard', prompt: 'In which year was the World Wide Web proposal written by Tim Berners-Lee?', options: ['1985', '1989', '1993', '1996'], correctIndex: 1 },
    ];

    let idx = 0;
    let selectedDiff = 'Medium';

    catBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        catBtns.forEach((b) => b.classList.remove('ring-4', 'ring-secondary'));
        btn.classList.add('ring-4', 'ring-secondary');
        if (badge) badge.textContent = btn.textContent.trim();
      });
    });

    diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDiff = btn.textContent.trim();
        diffBtns.forEach((b) => b.classList.remove('bg-primary-container', 'text-on-primary'));
        btn.classList.add('bg-primary-container', 'text-on-primary');
      });
    });

    function loadDrillQuestion() {
      const q = bank[idx % bank.length];
      if (qText) {
        qText.textContent = q.prompt;
        qText.classList.remove('kahoot-pop-in');
        void qText.offsetWidth;
        qText.classList.add('kahoot-pop-in');
      }
      if (badge) badge.textContent = `${q.category} • ${selectedDiff}`;
      if (timerEl) timerEl.textContent = '20s';
      if (feedback) feedback.classList.add('hidden');
      ansBtns.forEach((b, i) => {
        b.disabled = false;
        b.classList.remove('opacity-50', 'ring-4', 'ring-white', 'kahoot-correct-pop', 'kahoot-shake', 'kahoot-tile-slam');
        void b.offsetWidth;
        b.classList.add('kahoot-tile-slam');
        b.style.animationDelay = `${i * 65}ms`;
        const span = qs('span:last-child', b) || b;
        span.textContent = q.options[i] || '';
      });
      playTone('pop');
    }

    ansBtns.forEach((b, i) => {
      b.addEventListener('click', () => {
        const q = bank[idx % bank.length];
        const ok = i === q.correctIndex;
        ansBtns.forEach((btn, j) => {
          btn.disabled = true;
          if (j !== q.correctIndex) btn.classList.add('opacity-50');
          else btn.classList.add('ring-4', 'ring-white', 'kahoot-correct-pop');
        });
        if (ok) {
          playTone('correct');
          launchConfetti(22);
        } else {
          playTone('wrong');
          shakeEl(b);
        }
        if (feedback && feedbackText) {
          feedback.classList.remove('hidden');
          feedback.classList.add('kahoot-pop-in');
          feedbackText.textContent = ok ? 'Correct! Great speed.' : `Good try! Correct answer: ${q.options[q.correctIndex]}.`;
        }
        idx++;
      });
    });

    if (startBtn) startBtn.addEventListener('click', loadDrillQuestion);
  }

  /* ==================== PAGE: AUTH (LOGIN / REGISTER) ==================== */
  function initAuth(isRegister) {
    const form = qs('main form');
    const nameInput = qs('#register-name');
    const emailInput = qs('#email');
    const passInput = qs('#password');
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
    const swatches = qsa('#theme-swatches button');
    const activeThemeLabel = qs('#active-theme-label');
    const sfxSlider = qs('#sfx-slider');
    const sfxVal = qs('#sfx-value');
    const musicSlider = qs('#music-slider');
    const musicVal = qs('#music-value');
    const toggleMotion = qs('#toggle-motion');
    const toggleContrast = qs('#toggle-contrast');
    const saveStatus = qs('#save-status');
    const resetBtn = qs('#reset-btn');
    const saveBtn = qs('#save-btn');

    let prefs = { theme: 'Classic Purple', sfx: 80, music: 55, reducedMotion: false, highContrast: false };
    try {
      const saved = sessionStorage.getItem('andzee_settings');
      if (saved) prefs = { ...prefs, ...JSON.parse(saved) };
    } catch {
      // Ignore
    }

    if (sfxSlider) {
      sfxSlider.value = prefs.sfx;
      if (sfxVal) sfxVal.textContent = `${prefs.sfx}%`;
      sfxSlider.addEventListener('input', () => {
        prefs.sfx = Number(sfxSlider.value);
        if (sfxVal) sfxVal.textContent = `${prefs.sfx}%`;
      });
    }
    if (musicSlider) {
      musicSlider.value = prefs.music;
      if (musicVal) musicVal.textContent = `${prefs.music}%`;
      musicSlider.addEventListener('input', () => {
        prefs.music = Number(musicSlider.value);
        if (musicVal) musicVal.textContent = `${prefs.music}%`;
      });
    }
    swatches.forEach((btn) => {
      btn.addEventListener('click', () => {
        const label = btn.textContent.trim().split('\n')[0].trim();
        prefs.theme = label;
        if (activeThemeLabel) activeThemeLabel.textContent = label;
      });
    });
    if (toggleMotion) {
      toggleMotion.addEventListener('click', () => {
        prefs.reducedMotion = !prefs.reducedMotion;
        toggleMotion.setAttribute('aria-checked', String(prefs.reducedMotion));
        document.documentElement.classList.toggle('reduced-motion', prefs.reducedMotion);
      });
    }
    if (toggleContrast) {
      toggleContrast.addEventListener('click', () => {
        prefs.highContrast = !prefs.highContrast;
        toggleContrast.setAttribute('aria-checked', String(prefs.highContrast));
      });
    }
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        sessionStorage.setItem('andzee_settings', JSON.stringify(prefs));
        applySavedSettings();
        if (saveStatus) saveStatus.textContent = 'Preferences saved.';
        showToast('Preferences saved.');
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        sessionStorage.removeItem('andzee_settings');
        showToast('Preferences reset to defaults.');
      });
    }
  }

  function initScrollReveal(page) {
    if (page === 'room') return;
    if (typeof window.IntersectionObserver !== 'function') return;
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
