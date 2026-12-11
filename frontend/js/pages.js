(() => {
  'use strict';
  const { api, esc, renderAvatarHtml, MODE_META, STITCH_AVATARS, FRAME_COLORS, toast, onAuthReady, ensureGuestSession, openAvatarStudio } = window.QA;

  /* ── 1. HOME / INDEX PAGE ── */
  function initHome() {
    const pinForm = document.getElementById('home-pin-form');
    if (!pinForm) return;
    pinForm.onsubmit = (e) => {
      e.preventDefault();
      const raw = pinForm.pin.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (raw.length !== 6) {
        toast('Enter a 6-character room PIN to join.', 'warn');
        return;
      }
      location.href = `/join?code=${encodeURIComponent(raw)}`;
    };

    const hudMount = document.getElementById('home-player-hud');
    if (hudMount) {
      onAuthReady(({ user }) => {
        if (!user) return;
        const xp = Number(user.xp || 0);
        const level = Number(user.level || Math.floor(xp / 250) + 1);
        const xpInLevel = xp % 250;
        const pct = Math.min(100, Math.round((xpInLevel / 250) * 100));
        const streak = Number(user.dailyStreak || 0);
        const wins = Number(user.gamesWon || 0);
        hudMount.classList.remove('hidden');
        hudMount.innerHTML = `
          <div class="rounded-xl border border-electric-lime/35 bg-dark-surface-container-low p-5 shadow-lg">
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="flex items-center gap-4 min-w-0">
                ${renderAvatarHtml(user.avatar, { size: 54, frame: 'lime' })}
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-display text-title-lg font-bold text-warm-white truncate">Welcome back, ${esc(user.name)}</span>
                    <span class="rounded-full bg-electric-lime/15 border border-electric-lime/35 px-2.5 py-0.5 font-mono text-[11px] font-bold text-electric-lime">LVL ${level}</span>
                    ${user.isGuest ? '<span class="rounded-full bg-amber/15 border border-amber/35 px-2 py-0.5 text-[10px] font-bold text-amber">GUEST</span>' : ''}
                  </div>
                  <div class="mt-2 flex flex-wrap items-center gap-3">
                    <div class="h-2 rounded-full bg-dark-surface overflow-hidden border border-dark-outline-variant" style="width:180px;max-width:100%;">
                      <div class="h-full bg-electric-lime transition-all" style="width:${pct}%"></div>
                    </div>
                    <span class="font-mono text-label-sm text-dark-on-surface-variant">${xpInLevel}/250 XP · ${wins} wins${streak > 0 ? ` · 🔥 ${streak}d` : ''}</span>
                  </div>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <a href="/collection" class="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">
                  <span class="material-symbols-outlined text-[16px] text-electric-lime">style</span> Collection
                </a>
                <a href="/practice" class="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">
                  <span class="material-symbols-outlined text-[16px] text-amber">school</span> Practice
                </a>
                <a href="/profile" class="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">
                  <span class="material-symbols-outlined text-[16px] text-muted-blue">military_tech</span> Profile
                </a>
                <a href="/settings" class="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-label-md font-semibold text-dark-on-surface-variant hover:border-electric-lime hover:text-warm-white" aria-label="Settings">
                  <span class="material-symbols-outlined text-[16px]">tune</span>
                </a>
              </div>
            </div>
          </div>
        `;
      });
    }

    const lbMount = document.getElementById('home-leaderboard');
    if (lbMount) {
      api('/api/leaderboard?limit=5&scope=weekly').then((res) => {
        if (!res.ok || !res.leaderboard?.length) {
          lbMount.innerHTML = `<div class="rounded-lg border border-dashed border-dark-outline-variant p-6 text-center text-body-md text-dark-on-surface-variant">No completed matches yet. <a href="/host" class="text-electric-lime underline">Host the first live arena</a> to claim Rank #1!</div>`;
          return;
        }
        lbMount.innerHTML = res.leaderboard.map((u, idx) => `
          <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-4 py-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="font-mono text-title-md font-bold ${idx === 0 ? 'text-electric-lime' : 'text-dark-on-surface-variant'}">#${idx + 1}</span>
              ${renderAvatarHtml(u.avatar, { size: 36, frame: idx === 0 ? 'lime' : 'neutral' })}
              <div class="min-w-0">
                <div class="truncate font-semibold text-warm-white">${esc(u.name)}</div>
                <div class="text-label-sm text-dark-on-surface-variant">Level ${u.level || 1} · ${u.gamesWon || 0} wins</div>
              </div>
            </div>
            <div class="font-mono text-title-md font-bold text-electric-lime">${u.xp || 0} XP</div>
          </div>
        `).join('');
      });
    }
  }

  /* ── 2. JOIN PAGE ── */
  function initJoin() {
    const form = document.getElementById('join-room-form');
    if (!form) return;

    const params = new URLSearchParams(location.search);
    const codeInput = form.code;
    const nickInput = form.nickname;
    const spectateBtn = document.getElementById('join-spectate-btn');
    const avGrid = document.getElementById('join-avatar-grid');
    const frameGrid = document.getElementById('join-frame-grid');
    const errBox = document.getElementById('join-error');

    if (params.get('code')) codeInput.value = params.get('code').toUpperCase();
    let selectedAvatar = localStorage.getItem('qa_avatar') || 'kaelen';
    let selectedFrame = localStorage.getItem('qa_frame') || 'lime';

    onAuthReady(({ user }) => {
      if (user) {
        if (!nickInput.value) nickInput.value = user.name.slice(0, 20);
        if (user.avatar) selectedAvatar = user.avatar;
        renderPickers();
      }
    });

    function renderPickers() {
      avGrid.innerHTML = STITCH_AVATARS.map((a) => `
        <button type="button" data-pick-av="${esc(a.id)}" class="flex flex-col items-center gap-1 rounded-lg border p-2 transition-all ${selectedAvatar === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}">
          ${renderAvatarHtml(a.id, { size: 42, frame: selectedAvatar === a.id ? selectedFrame : 'neutral' })}
          <span class="text-[11px] truncate w-full text-center text-warm-white">${esc(a.name)}</span>
        </button>
      `).join('');
      avGrid.querySelectorAll('[data-pick-av]').forEach((b) => {
        b.onclick = () => {
          selectedAvatar = b.getAttribute('data-pick-av');
          localStorage.setItem('qa_avatar', selectedAvatar);
          renderPickers();
        };
      });

      frameGrid.innerHTML = FRAME_COLORS.map((f) => `
        <button type="button" data-pick-frame="${esc(f.id)}" class="rounded-full border px-3 py-1 text-label-sm transition-all ${selectedFrame === f.id ? 'border-electric-lime text-warm-white font-bold' : 'border-dark-outline-variant text-dark-on-surface-variant'}" style="box-shadow:${selectedFrame === f.id ? `0 0 0 2px ${f.ring}` : 'none'}">
          ${esc(f.label)}
        </button>
      `).join('');
      frameGrid.querySelectorAll('[data-pick-frame]').forEach((b) => {
        b.onclick = () => {
          selectedFrame = b.getAttribute('data-pick-frame');
          localStorage.setItem('qa_frame', selectedFrame);
          renderPickers();
        };
      });
    }
    renderPickers();

    if (spectateBtn) {
      spectateBtn.onclick = () => {
        const c = codeInput.value.trim().toUpperCase();
        if (!/^[A-HJ-NP-Z2-9]{6}$/i.test(c)) {
          errBox.classList.remove('hidden');
          errBox.textContent = 'Enter a valid 6-character PIN to spectate.';
          return;
        }
        location.href = `/room/${encodeURIComponent(c)}?spectate=1`;
      };
    }

    form.onsubmit = async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const code = codeInput.value.trim().toUpperCase();
      const nickname = nickInput.value.trim();
      if (!/^[A-HJ-NP-Z2-9]{6}$/i.test(code)) {
        errBox.classList.remove('hidden');
        errBox.textContent = 'PIN must be 6 valid characters (A-Z, 2-9).';
        return;
      }
      if (nickname.length < 2 || nickname.length > 20) {
        errBox.classList.remove('hidden');
        errBox.textContent = 'Nickname must be between 2 and 20 characters.';
        return;
      }
      if (typeof window.io !== 'function') {
        errBox.classList.remove('hidden');
        errBox.textContent = 'Realtime client failed to load. Refresh the page.';
        return;
      }
      const btn = document.getElementById('join-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Connecting to Arena...';
      const socket = window.io({ transports: ['websocket', 'polling'] });
      socket.on('connect', () => {
        socket.emit('player:join', { code, nickname, avatar: selectedAvatar }, (ack) => {
          if (!ack?.ok) {
            errBox.classList.remove('hidden');
            errBox.textContent = ack?.error || 'Could not join room.';
            btn.disabled = false;
            btn.textContent = 'Enter Arena';
            socket.disconnect();
            return;
          }
          localStorage.setItem(`qa_player_${code}`, JSON.stringify({
            token: ack.token,
            participantId: ack.participantId,
            nickname,
            avatar: selectedAvatar,
          }));
          socket.disconnect();
          location.href = `/room/${encodeURIComponent(code)}`;
        });
      });
      socket.on('connect_error', () => {
        errBox.classList.remove('hidden');
        errBox.textContent = 'Unable to connect to live game server.';
        btn.disabled = false;
        btn.textContent = 'Enter Arena';
      });
    };
  }

  /* ── 3. HOST COMMAND CENTER ── */
  function initHost() {
    const mount = document.getElementById('host-root');
    if (!mount) return;
    const preselectedId = new URLSearchParams(location.search).get('quizId') || '';

    onAuthReady(async ({ user, authState }) => {
      if (authState === 'error') {
        mount.innerHTML = `
          <div class="mx-auto max-w-xl rounded-xl border border-coral/40 bg-dark-surface-container-low p-6 text-center space-y-4">
            <h2 class="font-display text-headline-sm font-bold text-warm-white">Could not verify your session</h2>
            <p class="text-body-md text-dark-on-surface-variant">A temporary network or server error occurred while checking your login state.</p>
            <button type="button" id="host-auth-retry-btn" class="rounded-xl bg-electric-lime px-5 py-2.5 font-display text-label-lg font-bold text-dark-on-primary">Retry</button>
          </div>
        `;
        const retryBtn = document.getElementById('host-auth-retry-btn');
        if (retryBtn) retryBtn.onclick = () => window.QA.loadUser(true);
        return;
      }
      if (!user) {
        let chosenAv = localStorage.getItem('qa_avatar') || 'kaelen';
        mount.innerHTML = `
          <div class="mx-auto max-w-2xl rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">CREATE YOUR IDENTITY</span>
                <h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Set Up Your Player Profile</h2>
                <p class="mt-1 text-body-md text-dark-on-surface-variant">Create your own custom profile with your chosen name and avatar, or sign in to an existing account so your XP, history, and rewards stay separate.</p>
              </div>
              <a href="/" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white hover:border-electric-lime" aria-label="Close profile setup" title="Back to Home">✕</a>
            </div>
            <form id="profile-create-form" class="space-y-4">
              <div>
                <label for="prof-nick-input" class="block text-label-lg font-semibold text-warm-white mb-1.5">Your Display Name *</label>
                <input id="prof-nick-input" name="nickname" type="text" required minlength="2" maxlength="20" placeholder="Enter your name..." class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
              </div>
              <div>
                <span class="block text-label-lg font-semibold text-warm-white mb-2">Choose Starter Avatar</span>
                <div class="grid grid-cols-4 gap-2.5">
                  ${STITCH_AVATARS.slice(0, 4).map((a) => `
                    <button type="button" data-prof-av="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${chosenAv === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}">
                      ${renderAvatarHtml(a.id, { size: 44, frame: chosenAv === a.id ? 'lime' : 'neutral' })}
                      <span class="text-label-sm font-semibold text-warm-white">${esc(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-2">
                <button type="submit" class="rounded-xl bg-electric-lime px-6 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create My Profile →</button>
                <a href="/register" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container px-5 py-3 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Register with Email</a>
                <a href="/login" class="rounded-xl border border-dark-outline-variant px-5 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
              </div>
            </form>
          </div>
        `;
        mount.querySelectorAll('[data-prof-av]').forEach((b) => {
          b.onclick = () => {
            chosenAv = b.getAttribute('data-prof-av');
            localStorage.setItem('qa_avatar', chosenAv);
            mount.querySelectorAll('[data-prof-av]').forEach((x) => {
              const active = x.getAttribute('data-prof-av') === chosenAv;
              x.className = `flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}`;
            });
          };
        });
        mount.querySelector('#profile-create-form').onsubmit = async (e) => {
          e.preventDefault();
          const nick = e.target.nickname.value.trim();
          if (nick.length < 2) return toast('Name must be at least 2 characters.', 'warn');
          await ensureGuestSession({ nickname: nick, avatar: chosenAv });
        };
        return;
      }

      const qRes = await api('/api/quizzes?limit=50');
      const quizzes = qRes.quizzes || [];
      if (quizzes.length === 0) {
        mount.innerHTML = `
          <div class="mx-auto max-w-xl rounded-xl border border-dashed border-dark-outline-variant bg-dark-surface-container-low p-8 text-center">
            <span class="material-symbols-outlined text-4xl text-amber">quiz</span>
            <h1 class="mt-3 font-display text-headline-md font-bold text-warm-white">Your Quiz Library Is Empty</h1>
            <p class="mt-2 text-body-md text-dark-on-surface-variant">Andzee never serves preloaded stock quizzes. Create your first quiz in Light Studio or import from CSV to host a live room.</p>
            <a href="/create" class="mt-6 inline-flex items-center gap-2 rounded-lg bg-electric-lime px-6 py-3 font-display font-bold text-dark-on-primary">
              <span class="material-symbols-outlined">add</span> Create First Quiz
            </a>
          </div>
        `;
        return;
      }

      let selectedQuizId = preselectedId && quizzes.some((q) => q.id === preselectedId) ? preselectedId : quizzes[0].id;
      let selectedMode = 'speed';
      let maxPlayers = 30;
      let initialLives = 3;
      let antiCheatMode = 'standard';
      let randomizeOptions = false;
      let randomizeQuestions = false;

      const render = () => {
        mount.innerHTML = `
          <div class="grid lg:grid-cols-[1.2fr_1fr] gap-6 items-start">
            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
              <div class="flex items-center justify-between">
                <h2 class="font-display text-title-lg font-bold text-warm-white">1. Select Your Quiz</h2>
                <a href="/create" class="text-label-md font-semibold text-electric-lime hover:underline">+ New Quiz</a>
              </div>
              <div class="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                ${quizzes.map((q) => `
                  <button type="button" data-pick-quiz="${esc(q.id)}" class="w-full text-left rounded-xl border p-4 transition-all ${selectedQuizId === q.id ? 'border-electric-lime bg-electric-lime/10' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}">
                    <div class="flex items-center justify-between gap-3">
                      <span class="font-display text-title-md font-semibold text-warm-white">${esc(q.title)}</span>
                      <span class="rounded-full bg-dark-surface-container-highest px-2.5 py-0.5 font-mono text-label-sm text-electric-lime">${q.questions.length} Qs</span>
                    </div>
                    <div class="mt-1 text-body-md text-dark-on-surface-variant">${esc(q.subject)} · ${esc(q.difficulty)} · Played ${q.plays || 0} times</div>
                  </button>
                `).join('')}
              </div>

              <div>
                <h2 class="font-display text-title-lg font-bold text-warm-white mb-3">2. Choose Game Mode</h2>
                <div class="grid sm:grid-cols-2 gap-3">
                  ${Object.values(MODE_META).map((m) => `
                    <button type="button" data-pick-mode="${esc(m.id)}" class="rounded-xl border p-4 text-left transition-all ${selectedMode === m.id ? 'border-electric-lime bg-electric-lime/10' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}">
                      <div class="flex items-center justify-between">
                        <span class="material-symbols-outlined" style="color:${m.color}">${esc(m.icon)}</span>
                        <span class="text-[11px] font-semibold uppercase" style="color:${m.color}">${esc(m.badge)}</span>
                      </div>
                      <div class="mt-2 font-display text-title-md font-bold text-warm-white">${esc(m.name)}</div>
                      <p class="mt-1 text-body-md text-dark-on-surface-variant">${esc(m.desc)}</p>
                    </button>
                  `).join('')}
                </div>
              </div>
            </section>

            <section class="rounded-xl border border-electric-lime/40 bg-dark-surface-container-low p-6 space-y-5 shadow-xl">
              <h2 class="font-display text-title-lg font-bold text-warm-white">3. Room &amp; Anti-Cheat Config</h2>
              <div>
                <label for="host-max-players" class="block text-label-lg font-semibold text-warm-white">Max Players (<span id="host-max-val">${maxPlayers}</span>)</label>
                <input id="host-max-players" type="range" min="2" max="500" value="${maxPlayers}" class="mt-2 w-full accent-[#C7F36B]" />
              </div>
              ${selectedMode === 'survival' ? `
                <div>
                  <label for="host-lives" class="block text-label-lg font-semibold text-warm-white">Survival Lives (<span id="host-lives-val">${initialLives}</span>)</label>
                  <input id="host-lives" type="range" min="1" max="5" value="${initialLives}" class="mt-2 w-full accent-[#FF786B]" />
                </div>
              ` : ''}
              <div class="space-y-2">
                <label for="host-anticheat-mode" class="block text-label-lg font-semibold text-warm-white">Anti-Cheat Protection Level</label>
                <select id="host-anticheat-mode" class="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white focus:border-electric-lime">
                  <option value="standard" ${antiCheatMode === 'standard' ? 'selected' : ''}>Standard — Server validation, deadlines &amp; spam limits</option>
                  <option value="strict" ${antiCheatMode === 'strict' ? 'selected' : ''}>Strict — Option shuffle, strict clock &amp; abuse cooldowns</option>
                  <option value="tournament" ${antiCheatMode === 'tournament' ? 'selected' : ''}>Tournament — Locked settings, full shuffle &amp; integrity seal</option>
                </select>
                <div class="flex flex-col gap-2 pt-1 text-label-md text-dark-on-surface-variant">
                  <label class="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" id="host-rand-opts" ${randomizeOptions ? 'checked' : ''} class="accent-[#C7F36B]" />
                    <span>Randomize answer option order per player</span>
                  </label>
                  <label class="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" id="host-rand-qs" ${randomizeQuestions ? 'checked' : ''} class="accent-[#C7F36B]" />
                    <span>Randomize question order for this match</span>
                  </label>
                </div>
              </div>
              <div id="host-launch-error" class="hidden rounded-lg border border-coral/40 bg-[#2A1415] p-3 text-body-md text-[#FFDAD6]"></div>
              <button type="button" id="launch-room-btn" class="w-full rounded-xl bg-electric-lime py-3.5 font-display text-title-md font-bold text-dark-on-primary hover:bg-dark-on-primary-container transition-colors">
                Launch Live Room PIN
              </button>
              <p class="text-label-sm text-dark-on-surface-variant">Server-authoritative scoring, reconnect tokens, optional AI bots in lobby, and spectator links included automatically.</p>
            </section>
          </div>
        `;

        mount.querySelectorAll('[data-pick-quiz]').forEach((b) => {
          b.onclick = () => { selectedQuizId = b.getAttribute('data-pick-quiz'); render(); };
        });
        mount.querySelectorAll('[data-pick-mode]').forEach((b) => {
          b.onclick = () => { selectedMode = b.getAttribute('data-pick-mode'); render(); };
        });
        mount.querySelector('#host-max-players').oninput = (e) => {
          maxPlayers = Number(e.target.value);
          const lbl = mount.querySelector('#host-max-val');
          if (lbl) lbl.textContent = maxPlayers;
        };
        const livesEl = mount.querySelector('#host-lives');
        if (livesEl) livesEl.oninput = (e) => {
          initialLives = Number(e.target.value);
          const lbl = mount.querySelector('#host-lives-val');
          if (lbl) lbl.textContent = initialLives;
        };
        mount.querySelector('#host-anticheat-mode').onchange = (e) => {
          antiCheatMode = e.target.value;
          if (antiCheatMode === 'strict') { randomizeOptions = true; }
          else if (antiCheatMode === 'tournament') { randomizeOptions = true; randomizeQuestions = true; }
          else { randomizeOptions = false; randomizeQuestions = false; }
          render();
        };
        mount.querySelector('#host-rand-opts').onchange = (e) => { randomizeOptions = e.target.checked; };
        mount.querySelector('#host-rand-qs').onchange = (e) => { randomizeQuestions = e.target.checked; };

        mount.querySelector('#launch-room-btn').onclick = () => {
          const btn = mount.querySelector('#launch-room-btn');
          const errEl = mount.querySelector('#host-launch-error');
          errEl.classList.add('hidden');
          btn.disabled = true;
          btn.textContent = 'Allocating Server Room...';
          const socket = window.io({ transports: ['websocket', 'polling'] });
          let settled = false;
          const launchTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            errEl.classList.remove('hidden');
            errEl.textContent = 'Room allocation timed out. Please try again.';
            btn.disabled = false;
            btn.textContent = 'Launch Live Room PIN';
            try { socket.disconnect(); } catch {}
          }, 22000);
          socket.on('connect', () => {
            socket.emit('room:create', {
              quizId: selectedQuizId,
              mode: selectedMode,
              maxPlayers,
              modeSettings: { initialLives },
              antiCheatMode,
              randomizeOptions,
              randomizeQuestions,
            }, (ack) => {
              if (settled) return;
              settled = true;
              clearTimeout(launchTimer);
              if (!ack?.ok) {
                errEl.classList.remove('hidden');
                errEl.textContent = ack?.error || 'Could not create room.';
                btn.disabled = false;
                btn.textContent = 'Launch Live Room PIN';
                socket.disconnect();
                return;
              }
              localStorage.setItem(`qa_host_${ack.code}`, ack.hostToken);
              socket.disconnect();
              location.href = `/room/${encodeURIComponent(ack.code)}`;
            });
          });
          socket.on('connect_error', () => {
            if (settled) return;
            settled = true;
            clearTimeout(launchTimer);
            errEl.classList.remove('hidden');
            errEl.textContent = 'Socket connection error. Refresh and retry.';
            btn.disabled = false;
            btn.textContent = 'Launch Live Room PIN';
          });
        };
      };

      render();
    });
  }

  /* ── 4. LIBRARY PAGE ── */
  function initLibrary() {
    const mount = document.getElementById('library-root');
    if (!mount) return;
    let search = '';
    let showArchived = false;

    async function loadAndRender(user) {
      if (!user) {
        let chosenAv = localStorage.getItem('qa_avatar') || 'kaelen';
        mount.innerHTML = `
          <div class="mx-auto max-w-2xl rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">CREATE YOUR IDENTITY</span>
                <h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Set Up Your Player Profile</h2>
                <p class="mt-1 text-body-md text-dark-on-surface-variant">Create your own custom profile with your chosen name and avatar, or sign in to an existing account so your XP, history, and rewards stay separate.</p>
              </div>
              <a href="/" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white hover:border-electric-lime" aria-label="Close profile setup" title="Back to Home">✕</a>
            </div>
            <form id="profile-create-form" class="space-y-4">
              <div>
                <label for="prof-nick-input" class="block text-label-lg font-semibold text-warm-white mb-1.5">Your Display Name *</label>
                <input id="prof-nick-input" name="nickname" type="text" required minlength="2" maxlength="20" placeholder="Enter your name..." class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
              </div>
              <div>
                <span class="block text-label-lg font-semibold text-warm-white mb-2">Choose Starter Avatar</span>
                <div class="grid grid-cols-4 gap-2.5">
                  ${STITCH_AVATARS.slice(0, 4).map((a) => `
                    <button type="button" data-prof-av="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${chosenAv === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}">
                      ${renderAvatarHtml(a.id, { size: 44, frame: chosenAv === a.id ? 'lime' : 'neutral' })}
                      <span class="text-label-sm font-semibold text-warm-white">${esc(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-2">
                <button type="submit" class="rounded-xl bg-electric-lime px-6 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create My Profile →</button>
                <a href="/register" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container px-5 py-3 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Register with Email</a>
                <a href="/login" class="rounded-xl border border-dark-outline-variant px-5 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
              </div>
            </form>
          </div>
        `;
        mount.querySelectorAll('[data-prof-av]').forEach((b) => {
          b.onclick = () => {
            chosenAv = b.getAttribute('data-prof-av');
            localStorage.setItem('qa_avatar', chosenAv);
            mount.querySelectorAll('[data-prof-av]').forEach((x) => {
              const active = x.getAttribute('data-prof-av') === chosenAv;
              x.className = `flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}`;
            });
          };
        });
        mount.querySelector('#profile-create-form').onsubmit = async (e) => {
          e.preventDefault();
          const nick = e.target.nickname.value.trim();
          if (nick.length < 2) return toast('Name must be at least 2 characters.', 'warn');
          await ensureGuestSession({ nickname: nick, avatar: chosenAv });
        };
        return;
      }
      const q = new URLSearchParams({ limit: '50', archived: showArchived ? '1' : '0' });
      if (search.trim()) q.set('search', search.trim());
      const res = await api(`/api/quizzes?${q.toString()}`);
      const quizzes = res.quizzes || [];

      mount.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex flex-1 min-w-[240px] max-w-md items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2">
            <span class="material-symbols-outlined text-dark-on-surface-variant">search</span>
            <input id="lib-search-inp" type="search" value="${esc(search)}" placeholder="Search your quizzes..." class="w-full bg-transparent text-body-md text-warm-white focus:outline-none" />
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="lib-toggle-arch" class="rounded-lg border px-3.5 py-2 text-label-md font-semibold ${showArchived ? 'border-amber text-amber' : 'border-dark-outline-variant text-dark-on-surface-variant'}">${showArchived ? 'Showing Archived' : 'Include Archived'}</button>
            <a href="/create" class="inline-flex items-center gap-1.5 rounded-lg bg-electric-lime px-4 py-2 text-label-lg font-bold text-dark-on-primary"><span class="material-symbols-outlined text-[18px]">add</span> Create Quiz</a>
          </div>
        </div>

        ${quizzes.length === 0 ? `
          <div class="mt-6 rounded-xl border border-dashed border-dark-outline-variant bg-dark-surface-container-low p-10 text-center">
            <span class="material-symbols-outlined text-4xl text-electric-lime">folder_open</span>
            <h2 class="mt-3 font-display text-title-lg font-bold text-warm-white">${search ? 'No matching quizzes found' : 'No quizzes created yet'}</h2>
            <p class="mt-1 text-body-md text-dark-on-surface-variant">Start from scratch, import a CSV bank, or draft ideas in Light Studio.</p>
            <a href="/create" class="mt-5 inline-block rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Open Light Studio</a>
          </div>
        ` : `
          <div class="mt-6 grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${quizzes.map((qz) => `
              <article class="flex flex-col justify-between rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 hover:border-electric-lime/60 transition-colors">
                <div>
                  <div class="flex items-start justify-between gap-2">
                    <span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 text-label-sm font-semibold text-electric-lime">${esc(qz.subject)}</span>
                    <span class="font-mono text-label-sm text-dark-on-surface-variant">${qz.questions.length} Qs</span>
                  </div>
                  <h2 class="mt-3 font-display text-title-md font-bold text-warm-white">${esc(qz.title)}</h2>
                  <p class="mt-1 text-body-md text-dark-on-surface-variant">${esc(qz.difficulty)} · ${qz.plays || 0} matches${qz.isArchived ? ' · Archived' : ''}</p>
                </div>
                <div class="mt-5 flex flex-wrap gap-2 border-t border-dark-outline-variant pt-4">
                  <a href="/host?quizId=${encodeURIComponent(qz.id)}" class="rounded-lg bg-electric-lime px-3 py-1.5 text-label-md font-bold text-dark-on-primary">Host</a>
                  <a href="/create?id=${encodeURIComponent(qz.id)}" class="rounded-lg border border-dark-outline-variant px-3 py-1.5 text-label-md font-semibold text-warm-white hover:border-electric-lime">Edit</a>
                  <a href="/api/quizzes/${encodeURIComponent(qz.id)}/export" class="rounded-lg border border-dark-outline-variant px-2.5 py-1.5 text-label-sm text-dark-on-surface-variant hover:text-electric-lime" title="Export CSV">CSV</a>
                  <button type="button" data-dup-q="${esc(qz.id)}" class="rounded-lg border border-dark-outline-variant px-2.5 py-1.5 text-label-sm text-dark-on-surface-variant hover:text-warm-white" title="Duplicate">Copy</button>
                  <button type="button" data-arch-q="${esc(qz.id)}" class="rounded-lg border border-dark-outline-variant px-2.5 py-1.5 text-label-sm text-dark-on-surface-variant hover:text-amber" title="Archive/Unarchive">${qz.isArchived ? 'Restore' : 'Archive'}</button>
                  <button type="button" data-del-q="${esc(qz.id)}" class="rounded-lg border border-dark-outline-variant px-2.5 py-1.5 text-label-sm text-dark-on-surface-variant hover:text-coral" title="Delete">Delete</button>
                </div>
              </article>
            `).join('')}
          </div>
        `}
      `;

      const sInp = mount.querySelector('#lib-search-inp');
      sInp.onkeydown = (e) => { if (e.key === 'Enter') { search = sInp.value; loadAndRender(user); } };
      mount.querySelector('#lib-toggle-arch').onclick = () => { showArchived = !showArchived; loadAndRender(user); };
      mount.querySelectorAll('[data-dup-q]').forEach((b) => {
        b.onclick = async () => {
          const r = await api(`/api/quizzes/${encodeURIComponent(b.getAttribute('data-dup-q'))}`, { method: 'POST' });
          toast(r.ok ? 'Quiz duplicated.' : r.error, r.ok ? 'success' : 'error');
          loadAndRender(user);
        };
      });
      mount.querySelectorAll('[data-arch-q]').forEach((b) => {
        b.onclick = async () => {
          const r = await api(`/api/quizzes/${encodeURIComponent(b.getAttribute('data-arch-q'))}`, { method: 'PATCH' });
          toast(r.ok ? 'Archive state updated.' : r.error, r.ok ? 'success' : 'error');
          loadAndRender(user);
        };
      });
      mount.querySelectorAll('[data-del-q]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Delete this quiz permanently?')) return;
          const r = await api(`/api/quizzes/${encodeURIComponent(b.getAttribute('data-del-q'))}`, { method: 'DELETE' });
          toast(r.ok ? 'Quiz deleted.' : r.error, r.ok ? 'success' : 'error');
          loadAndRender(user);
        };
      });
    }

    onAuthReady(({ user }) => loadAndRender(user));
  }

  /* ── 5. PROFILE PAGE ── */
  function initProfile() {
    const mount = document.getElementById('profile-root');
    if (!mount) return;
    onAuthReady(async ({ user, stats }) => {
      if (!user) {
        let chosenAv = localStorage.getItem('qa_avatar') || 'kaelen';
        mount.innerHTML = `
          <div class="mx-auto max-w-2xl rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">CREATE YOUR IDENTITY</span>
                <h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Set Up Your Player Profile</h2>
                <p class="mt-1 text-body-md text-dark-on-surface-variant">Create your own custom profile with your chosen name and avatar, or sign in to an existing account so your XP, history, and rewards stay separate.</p>
              </div>
              <a href="/" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white hover:border-electric-lime" aria-label="Close profile setup" title="Back to Home">✕</a>
            </div>
            <form id="profile-create-form" class="space-y-4">
              <div>
                <label for="prof-nick-input" class="block text-label-lg font-semibold text-warm-white mb-1.5">Your Display Name *</label>
                <input id="prof-nick-input" name="nickname" type="text" required minlength="2" maxlength="20" placeholder="Enter your name..." class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
              </div>
              <div>
                <span class="block text-label-lg font-semibold text-warm-white mb-2">Choose Starter Avatar</span>
                <div class="grid grid-cols-4 gap-2.5">
                  ${STITCH_AVATARS.slice(0, 4).map((a) => `
                    <button type="button" data-prof-av="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${chosenAv === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}">
                      ${renderAvatarHtml(a.id, { size: 44, frame: chosenAv === a.id ? 'lime' : 'neutral' })}
                      <span class="text-label-sm font-semibold text-warm-white">${esc(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-2">
                <button type="submit" class="rounded-xl bg-electric-lime px-6 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create My Profile →</button>
                <a href="/register" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container px-5 py-3 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Register with Email</a>
                <a href="/login" class="rounded-xl border border-dark-outline-variant px-5 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
              </div>
            </form>
          </div>
        `;
        mount.querySelectorAll('[data-prof-av]').forEach((b) => {
          b.onclick = () => {
            chosenAv = b.getAttribute('data-prof-av');
            localStorage.setItem('qa_avatar', chosenAv);
            mount.querySelectorAll('[data-prof-av]').forEach((x) => {
              const active = x.getAttribute('data-prof-av') === chosenAv;
              x.className = `flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}`;
            });
          };
        });
        mount.querySelector('#profile-create-form').onsubmit = async (e) => {
          e.preventDefault();
          const nick = e.target.nickname.value.trim();
          if (nick.length < 2) return toast('Name must be at least 2 characters.', 'warn');
          await ensureGuestSession({ nickname: nick, avatar: chosenAv });
        };
        return;
      }

      const [histRes, chalRes, sessRes] = await Promise.all([
        api('/api/history?limit=15'),
        api('/api/challenges'),
        api('/api/auth/sessions'),
      ]);
      const games = histRes.games || [];
      const challenges = chalRes.challenges || [];
      const sessions = sessRes.sessions || [];
      const profile = stats?.profile || { xp: user.xp || 0, totalPoints: user.totalPoints || 0, level: user.level || 1, unlockedRewards: user.unlockedRewards || [], currentStreak: 0, gamesPlayed: 0, gamesWon: 0 };
      const achievements = stats?.achievements || user.achievements || [];
      const rewards = profile.unlockedRewards || user.unlockedRewards || [];
      let cachedRecovery = '';
      try { cachedRecovery = sessionStorage.getItem('qa_latest_recovery_code') || ''; } catch { }

      mount.innerHTML = `
        <div class="grid lg:grid-cols-[1.2fr_1fr] gap-6">
          <div class="space-y-6">
            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 flex flex-wrap items-center justify-between gap-4">
              <div class="flex items-center gap-4">
                ${renderAvatarHtml(user.avatar, { size: 72, frame: 'lime' })}
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <h1 class="font-display text-headline-md font-bold text-warm-white">${esc(user.nickname || user.name)}</h1>
                    <span class="rounded-full px-2.5 py-0.5 text-label-sm font-bold ${user.accountLinked ? 'bg-electric-lime/15 text-electric-lime' : 'border border-amber/40 text-amber'}">${user.accountLinked ? 'Linked Account' : 'Guest Player'}</span>
                  </div>
                  <p class="text-body-md text-dark-on-surface-variant">${user.accountLinked ? `${esc(user.email)} · ${user.emailVerified ? '<span class="text-electric-lime">Verified</span>' : '<span class="text-amber">Optional verification pending</span>'}` : 'Playing without registration — progression saved via secure session.'}</p>
                  <div class="mt-2 flex flex-wrap gap-2 text-label-sm">
                    <span class="rounded-full bg-electric-lime/15 px-3 py-0.5 font-bold text-electric-lime">Level ${profile.level || 1}</span>
                    <span class="rounded-full border border-dark-outline-variant px-3 py-0.5 text-warm-white">${profile.xp || 0} XP</span>
                    <span class="rounded-full border border-muted-blue/40 px-3 py-0.5 text-muted-blue">${profile.totalPoints || 0} Total Pts</span>
                    <span class="rounded-full border border-amber/40 px-3 py-0.5 text-amber">🔥 ${profile.currentStreak || 0} day streak</span>
                    ${(() => {
          const ss = user.syncStatus || { state: 'local_only', label: 'Saved locally (Supabase optional)' };
          if (ss.state === 'synced') return '<span class="rounded-full border border-electric-lime/40 bg-electric-lime/10 px-3 py-0.5 text-electric-lime">Cloud Synced</span>';
          if (ss.state === 'pending_retry') return '<span class="rounded-full border border-amber/50 bg-amber/10 px-3 py-0.5 text-amber">Cloud Sync Pending (Kept Locally)</span><button type="button" id="qa-retry-sync-btn" class="rounded-full border border-amber px-2.5 py-0.5 text-amber hover:bg-amber/20">Retry Sync</button>';
          return '<span class="rounded-full border border-dark-outline-variant px-3 py-0.5 text-dark-on-surface-variant">Saved Locally (DB Optional)</span>';
        })()}
                  </div>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" id="prof-avatar-btn" class="rounded-lg border border-dark-outline-variant px-4 py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">Change Avatar</button>
                <button type="button" id="prof-switch-btn" class="rounded-lg border border-amber/40 px-4 py-2 text-label-md font-semibold text-amber hover:bg-amber/10">Switch / Create Profile</button>
              </div>
            </section>

            <!-- Guest Credential Safety & Recovery Card -->
            <section class="rounded-xl border border-amber/30 bg-dark-surface-container-low p-6 space-y-4">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h2 class="font-display text-title-lg font-bold text-warm-white">Guest Recovery &amp; Credential Protection</h2>
                  <p class="mt-1 text-body-md text-dark-on-surface-variant">
                    An unlinked guest profile stays tied to your browser cookie and recovery credential — it does not transfer automatically to another device unless you save a recovery code or link an optional email.
                  </p>
                </div>
              </div>
              ${cachedRecovery ? `
                <div class="rounded-lg border border-electric-lime/40 bg-electric-lime/10 p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div class="text-label-sm font-bold text-electric-lime">YOUR ONE-TIME RECOVERY CODE (SAVE SAFELY)</div>
                    <div id="qa-rec-code-val" class="font-mono text-title-md font-bold text-warm-white">${esc(cachedRecovery)}</div>
                  </div>
                  <button type="button" id="qa-copy-rec-btn" class="rounded-lg bg-electric-lime px-3 py-1.5 text-label-sm font-bold text-dark-on-primary">Copy Code</button>
                </div>
              ` : ''}
              <div class="flex flex-wrap gap-2">
                <button type="button" id="qa-rotate-guest-btn" class="rounded-lg border border-amber/50 bg-amber/10 px-4 py-2 text-label-md font-semibold text-amber hover:bg-amber/20">Revoke Old Sessions &amp; Issue Fresh Recovery Code</button>
              </div>
              <form id="qa-recover-guest-form" class="flex flex-wrap gap-2 pt-2 border-t border-dark-outline-variant">
                <input name="recoveryCode" required placeholder="Restore guest with QA-XXXX-XXXX-XXXX-XXXX" class="flex-1 min-w-[200px] uppercase font-mono rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg border border-electric-lime px-4 py-2 text-label-md font-bold text-electric-lime">Restore Profile</button>
              </form>
            </section>

            <!-- Optional Account Linking Card -->
            <section class="rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 space-y-4">
              <h2 class="font-display text-title-lg font-bold text-warm-white">${user.accountLinked ? 'Linked Account &amp; Cross-Device Sync' : 'Optional Account Linking (Keep All Progress)'}</h2>
              ${user.accountLinked ? `
                <p class="text-body-md text-dark-on-surface-variant">Linked to <strong class="text-warm-white">${esc(user.email)}</strong>${user.linkedAt ? ` since ${esc(new Date(user.linkedAt).toLocaleDateString())}` : ''}. Sign in with this email and password from any device to restore your progression.</p>
                <form id="prof-unlink-form" class="flex flex-wrap gap-2 pt-2 border-t border-dark-outline-variant">
                  <input type="password" name="password" required placeholder="Verify current password to unlink back to Guest" class="flex-1 min-w-[220px] rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <button type="submit" class="rounded-lg border border-coral/50 px-4 py-2 text-label-md font-semibold text-coral hover:bg-coral/10">Unlink Email</button>
                </form>
              ` : `
                <p class="text-body-md text-dark-on-surface-variant">Optionally connect an email and password so you can sign in on another device. Your existing XP, points, level, and achievements stay intact. Linking to an already-existing email will ask how to safely merge.</p>
                <form id="prof-link-form" class="grid sm:grid-cols-2 gap-2.5">
                  <input type="email" name="email" required placeholder="Email address" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <input type="password" name="password" required minlength="10" placeholder="Password (10+ chars, upper/lower/digit)" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <button type="submit" class="sm:col-span-2 rounded-lg bg-electric-lime py-2.5 font-display font-bold text-dark-on-primary">Link Email &amp; Preserve Guest Progress</button>
                </form>
                <div id="prof-link-collision" class="hidden rounded-xl border border-amber bg-[#261D0E] p-4 space-y-3"></div>
              `}
            </section>

            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Match History (Current Session)</h2>
              <div class="mt-4 space-y-2.5">
                ${games.length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">No matches in this server session yet. Join or host a live room!</p>' : games.map((g) => `
                  <a href="/history/${encodeURIComponent(g.id)}" class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-4 py-3 hover:border-electric-lime transition-colors">
                    <div>
                      <div class="font-semibold text-warm-white">${esc(g.quizTitle)}</div>
                      <div class="text-label-sm text-dark-on-surface-variant">${esc(g.mode)} · Room ${esc(g.roomCode || '')}</div>
                    </div>
                    <div class="text-right">
                      <div class="font-mono text-label-lg font-bold text-electric-lime">${g.winnerName ? `Winner: ${esc(g.winnerName)}` : 'Completed'}</div>
                      <div class="text-label-sm text-dark-on-surface-variant">View details →</div>
                    </div>
                  </a>
                `).join('')}
              </div>
            </section>
          </div>

          <div class="space-y-6">
            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Achievements (${achievements.length}) &amp; Rewards (${rewards.length})</h2>
              <div class="mt-3 flex flex-wrap gap-1.5">
                ${rewards.length === 0 ? '<span class="text-label-sm text-dark-on-surface-variant">Complete a match to unlock rewards.</span>' : rewards.map((rw) => `<span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 font-mono text-label-sm text-electric-lime">${esc(rw)}</span>`).join('')}
              </div>
              <div class="mt-4 grid grid-cols-2 gap-3">
                ${achievements.length === 0 ? '<p class="col-span-2 text-body-md text-dark-on-surface-variant">Complete matches to unlock badges.</p>' : achievements.map((a) => {
          const info = a.achievement || a;
          return `
                  <div class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3">
                    <div class="text-2xl">${esc(info.badgeIcon || '🏅')}</div>
                    <div class="mt-1 font-semibold text-warm-white">${esc(info.title || '')}</div>
                    <div class="text-label-sm text-dark-on-surface-variant">${esc(info.description || '')}</div>
                  </div>
                `;
        }).join('')}
              </div>
            </section>

            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Daily Challenges</h2>
              <div class="mt-4 space-y-3">
                ${challenges.length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">Play a match today to start daily quests.</p>' : challenges.map((c) => `
                  <div class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3.5">
                    <div class="flex items-center justify-between">
                      <span class="font-semibold text-warm-white">${esc(c.title)}</span>
                      <span class="font-mono text-label-sm ${c.completed ? 'text-electric-lime' : 'text-amber'}">${c.progress}/${c.target}</span>
                    </div>
                    <div class="mt-2 h-1.5 rounded-full bg-dark-surface overflow-hidden">
                      <div class="h-full bg-electric-lime" style="width:${Math.min(100, Math.round((c.progress / c.target) * 100))}%"></div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </section>

            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Profile Preferences</h2>
              <form id="prof-edit-form" class="mt-4 space-y-3">
                <div>
                  <label for="prof-name" class="block text-label-md font-semibold text-warm-white">Nickname / Display Name</label>
                  <input id="prof-name" name="name" value="${esc(user.nickname || user.name)}" required minlength="2" maxlength="60" class="mt-1 w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                </div>
                <label class="flex items-center gap-2 text-body-md text-dark-on-surface-variant">
                  <input type="checkbox" name="analyticsOptOut" ${user.analyticsOptOut ? 'checked' : ''} class="accent-[#C7F36B]" />
                  Opt out of anonymous usage analytics
                </label>
                <button type="submit" class="rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary">Save Preferences</button>
              </form>
              ${user.accountLinked ? `
                <hr class="my-5 border-dark-outline-variant" />
                <h3 class="font-display text-title-md font-bold text-warm-white">Change Password</h3>
                <form id="prof-pw-form" class="mt-3 space-y-2.5">
                  <input type="password" name="currentPassword" required placeholder="Current password" class="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <input type="password" name="newPassword" required minlength="10" placeholder="New password (min 10 chars, upper/lower/digit)" class="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <button type="submit" class="rounded-lg border border-electric-lime px-4 py-2 text-label-md font-bold text-electric-lime hover:bg-electric-lime/10">Update &amp; Rotate Session</button>
                </form>
              ` : ''}
            </section>

            <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
              <div class="flex items-center justify-between">
                <h2 class="font-display text-title-lg font-bold text-warm-white">Active Sessions (${sessions.length})</h2>
                <button type="button" id="revoke-all-sess" class="text-label-sm text-coral hover:underline">Revoke all sessions</button>
              </div>
              <div class="mt-3 space-y-2 text-label-sm text-dark-on-surface-variant">
                ${sessions.slice(0, 5).map((s) => `<div class="flex justify-between rounded border border-dark-outline-variant px-3 py-2"><span>Session ${esc(s.id.slice(0, 8))}</span><span>Expires ${esc(new Date(s.expiresAt).toLocaleDateString())}</span></div>`).join('')}
              </div>
            </section>

            <section class="rounded-xl border border-coral/40 bg-[#231416] p-6">
              <h2 class="font-display text-title-md font-bold text-coral">Delete Profile</h2>
              <p class="mt-1 text-body-md text-dark-on-surface-variant">Permanently erase your player profile, progression, and sessions.</p>
              <form id="del-acc-form" class="mt-3 space-y-2.5">
                ${user.accountLinked ? `<input type="password" name="password" required placeholder="Current password" class="w-full rounded-lg border border-coral/40 bg-dark-surface px-3 py-2 text-body-md text-warm-white" />` : ''}
                <input type="text" name="confirmation" required placeholder="Type DELETE to confirm" class="w-full rounded-lg border border-coral/40 bg-dark-surface px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg bg-coral px-4 py-2 text-label-md font-bold text-dark-on-secondary">Delete Forever</button>
              </form>
            </section>
          </div>
        </div>
      `;

      mount.querySelector('#prof-avatar-btn').onclick = () => openAvatarStudio(() => location.reload());
      mount.querySelector('#prof-switch-btn').onclick = async () => {
        await api('/api/auth/logout', { method: 'POST' });
        location.reload();
      };
      const retrySyncBtn = mount.querySelector('#qa-retry-sync-btn');
      if (retrySyncBtn) {
        retrySyncBtn.onclick = async () => {
          retrySyncBtn.disabled = true;
          retrySyncBtn.textContent = 'Syncing...';
          const sr = await api('/api/auth/sync', { method: 'POST' });
          toast(sr.ok ? 'Synced progression to cloud!' : (sr.error || 'Cloud database still unavailable — progress safe locally.'), sr.ok ? 'success' : 'error');
          if (sr.ok) location.reload();
          else { retrySyncBtn.disabled = false; retrySyncBtn.textContent = 'Retry Sync'; }
        };
      }
      const copyRec = mount.querySelector('#qa-copy-rec-btn');
      if (copyRec) copyRec.onclick = async () => { await navigator.clipboard?.writeText(cachedRecovery).catch(() => { }); toast('Recovery code copied!', 'success'); };
      mount.querySelector('#qa-rotate-guest-btn').onclick = async () => {
        const r = await api('/api/auth/guest/rotate', { method: 'POST' });
        if (!r.ok) return toast(r.error, 'error');
        try { sessionStorage.setItem('qa_latest_recovery_code', r.recoveryCode); } catch { }
        toast('New recovery code issued & old sessions revoked!', 'success');
        location.reload();
      };
      mount.querySelector('#qa-recover-guest-form').onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/auth/guest/recover', { method: 'POST', body: JSON.stringify({ recoveryCode: e.target.recoveryCode.value.trim().toUpperCase() }) });
        if (!r.ok) return toast(r.error, 'error');
        try { sessionStorage.setItem('qa_latest_recovery_code', r.recoveryCode); } catch { }
        toast(r.message || 'Guest profile restored!', 'success');
        location.reload();
      };

      const linkForm = mount.querySelector('#prof-link-form');
      if (linkForm) {
        linkForm.onsubmit = async (e) => {
          e.preventDefault();
          const email = linkForm.email.value.trim();
          const password = linkForm.password.value;
          const r = await api('/api/auth/link-account', { method: 'POST', body: JSON.stringify({ email, password }) });
          if (r.collision) {
            const box = mount.querySelector('#prof-link-collision');
            box.classList.remove('hidden');
            box.innerHTML = `
              <div class="font-display font-bold text-amber">Existing Account Found for ${esc(email)}</div>
              <div class="grid sm:grid-cols-2 gap-2 text-label-sm">
                <div class="rounded bg-dark-surface p-2.5"><strong>Current Guest:</strong> ${r.guestSummary.xp} XP · ${r.guestSummary.totalPoints} pts · Lvl ${r.guestSummary.level}</div>
                <div class="rounded bg-dark-surface p-2.5"><strong>Existing Account (${esc(r.targetSummary.name)}):</strong> ${r.targetSummary.xp} XP · ${r.targetSummary.totalPoints} pts · Lvl ${r.targetSummary.level}</div>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" data-merge="merge_keep_target" class="rounded bg-electric-lime px-3 py-1.5 text-label-sm font-bold text-dark-on-primary">Merge &amp; Sum Both</button>
                <button type="button" data-merge="keep_guest_progress" class="rounded border border-amber px-3 py-1.5 text-label-sm font-bold text-amber">Keep Only Guest Progress</button>
                <button type="button" data-merge="cancel" class="rounded border border-dark-outline-variant px-3 py-1.5 text-label-sm text-warm-white">Cancel</button>
              </div>
            `;
            box.querySelectorAll('[data-merge]').forEach((mb) => {
              mb.onclick = async () => {
                const mergeStrategy = mb.getAttribute('data-merge');
                const mr = await api('/api/auth/link-account', { method: 'POST', body: JSON.stringify({ email, password, mergeStrategy }) });
                toast(mr.message || mr.error, mr.ok ? 'success' : 'error');
                if (mr.ok && !mr.cancelled) location.reload();
                else if (mr.cancelled) box.classList.add('hidden');
              };
            });
            return;
          }
          toast(r.message || r.error, r.ok ? 'success' : 'error');
          if (r.ok) location.reload();
        };
      }

      const unlinkForm = mount.querySelector('#prof-unlink-form');
      if (unlinkForm) {
        unlinkForm.onsubmit = async (e) => {
          e.preventDefault();
          const r = await api('/api/auth/unlink-account', { method: 'POST', body: JSON.stringify({ password: unlinkForm.password.value }) });
          if (!r.ok) return toast(r.error, 'error');
          try { sessionStorage.setItem('qa_latest_recovery_code', r.recoveryCode); } catch { }
          toast(r.message, 'success');
          location.reload();
        };
      }

      mount.querySelector('#prof-edit-form').onsubmit = async (e) => {
        e.preventDefault();
        const nextName = e.target.name.value.trim();
        const r = await api('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ nickname: nextName, name: nextName, analyticsOptOut: e.target.analyticsOptOut.checked }),
        });
        toast(r.ok ? 'Preferences updated.' : r.error, r.ok ? 'success' : 'error');
      };
      const pwForm = mount.querySelector('#prof-pw-form');
      if (pwForm) {
        pwForm.onsubmit = async (e) => {
          e.preventDefault();
          const r = await api('/api/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({ currentPassword: e.target.currentPassword.value, newPassword: e.target.newPassword.value }),
          });
          toast(r.ok ? r.message : r.error, r.ok ? 'success' : 'error');
          if (r.ok) e.target.reset();
        };
      }
      mount.querySelector('#revoke-all-sess').onclick = async () => {
        await api('/api/auth/sessions?all=1', { method: 'DELETE' });
        location.href = '/';
      };
      mount.querySelector('#del-acc-form').onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/auth/delete', {
          method: 'POST',
          body: JSON.stringify({ password: e.target.password ? e.target.password.value : undefined, confirmation: e.target.confirmation.value.trim() }),
        });
        if (!r.ok) return toast(r.error, 'error');
        location.href = '/';
      };
    });
  }

  /* ── 6. MATCH HISTORY DETAILS ── */
  function initHistoryDetail() {
    const mount = document.getElementById('history-root');
    if (!mount) return;
    const id = decodeURIComponent(location.pathname.split('/').pop() || '');
    onAuthReady(async ({ user, authState }) => {
      if (authState === 'error') {
        mount.innerHTML = `
          <div class="mx-auto max-w-xl rounded-xl border border-coral/40 bg-dark-surface-container-low p-6 text-center space-y-4">
            <h2 class="font-display text-headline-sm font-bold text-warm-white">Could not verify your session</h2>
            <p class="text-body-md text-dark-on-surface-variant">A temporary network or server error occurred while checking your login state.</p>
            <button type="button" id="host-auth-retry-btn" class="rounded-xl bg-electric-lime px-5 py-2.5 font-display text-label-lg font-bold text-dark-on-primary">Retry</button>
          </div>
        `;
        const retryBtn = document.getElementById('host-auth-retry-btn');
        if (retryBtn) retryBtn.onclick = () => window.QA.loadUser(true);
        return;
      }
      if (!user) {
        let chosenAv = localStorage.getItem('qa_avatar') || 'kaelen';
        mount.innerHTML = `
          <div class="mx-auto max-w-2xl rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">CREATE YOUR IDENTITY</span>
                <h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Set Up Your Player Profile</h2>
                <p class="mt-1 text-body-md text-dark-on-surface-variant">Create your own custom profile with your chosen name and avatar, or sign in to an existing account so your XP, history, and rewards stay separate.</p>
              </div>
              <a href="/" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white hover:border-electric-lime" aria-label="Close profile setup" title="Back to Home">✕</a>
            </div>
            <form id="profile-create-form" class="space-y-4">
              <div>
                <label for="prof-nick-input" class="block text-label-lg font-semibold text-warm-white mb-1.5">Your Display Name *</label>
                <input id="prof-nick-input" name="nickname" type="text" required minlength="2" maxlength="20" placeholder="Enter your name..." class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
              </div>
              <div>
                <span class="block text-label-lg font-semibold text-warm-white mb-2">Choose Starter Avatar</span>
                <div class="grid grid-cols-4 gap-2.5">
                  ${STITCH_AVATARS.slice(0, 4).map((a) => `
                    <button type="button" data-prof-av="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${chosenAv === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}">
                      ${renderAvatarHtml(a.id, { size: 44, frame: chosenAv === a.id ? 'lime' : 'neutral' })}
                      <span class="text-label-sm font-semibold text-warm-white">${esc(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-2">
                <button type="submit" class="rounded-xl bg-electric-lime px-6 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create My Profile →</button>
                <a href="/register" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container px-5 py-3 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Register with Email</a>
                <a href="/login" class="rounded-xl border border-dark-outline-variant px-5 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
              </div>
            </form>
          </div>
        `;
        mount.querySelectorAll('[data-prof-av]').forEach((b) => {
          b.onclick = () => {
            chosenAv = b.getAttribute('data-prof-av');
            localStorage.setItem('qa_avatar', chosenAv);
            mount.querySelectorAll('[data-prof-av]').forEach((x) => {
              const active = x.getAttribute('data-prof-av') === chosenAv;
              x.className = `flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}`;
            });
          };
        });
        mount.querySelector('#profile-create-form').onsubmit = async (e) => {
          e.preventDefault();
          const nick = e.target.nickname.value.trim();
          if (nick.length < 2) return toast('Name must be at least 2 characters.', 'warn');
          await ensureGuestSession({ nickname: nick, avatar: chosenAv });
        };
        return;
      }
      const res = await api(`/api/history/${encodeURIComponent(id)}`);
      if (!res.ok) {
        mount.innerHTML = `<div class="rounded-xl border border-coral/40 bg-dark-surface-container-low p-8 text-center"><h1 class="font-display text-headline-md font-bold text-coral">${esc(res.error || 'Match not found')}</h1><a href="/profile" class="mt-4 inline-block rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Back to Profile</a></div>`;
        return;
      }
      const { session, participants } = res;
      mount.innerHTML = `
        <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
          <div class="flex flex-wrap items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
            <div>
              <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">${esc(session.mode)}</span>
              <h1 class="mt-2 font-display text-headline-md font-bold text-warm-white">${esc(session.quizTitle)}</h1>
              <p class="text-body-md text-dark-on-surface-variant">Room ${esc(session.roomCode)} · Completed ${esc(new Date(session.endedAt).toLocaleString())}</p>
            </div>
            <a href="/profile" class="rounded-lg border border-dark-outline-variant px-4 py-2 text-label-md font-semibold text-warm-white">Back to Profile</a>
          </div>
          <div class="space-y-2.5">
            ${participants.map((p) => `
              <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-4 py-3">
                <div class="flex items-center gap-3">
                  <span class="font-mono font-bold text-electric-lime">#${p.rank}</span>
                  ${renderAvatarHtml(p.avatar, { size: 36, frame: p.rank === 1 ? 'lime' : 'neutral' })}
                  <div>
                    <div class="font-semibold text-warm-white">${esc(p.nickname)}</div>
                    <div class="text-label-sm text-dark-on-surface-variant">${p.correctCount} correct · Best streak ${p.streakBest}</div>
                  </div>
                </div>
                <div class="font-mono text-title-md font-bold text-electric-lime">${p.score} pts</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    });
  }

  /* ── 7. CLASSROOMS PAGE ── */
  function initClassrooms() {
    const mount = document.getElementById('classrooms-root');
    if (!mount) return;
    let selectedAnalytics = null;

    async function load(user) {
      if (!user) {
        let chosenAv = localStorage.getItem('qa_avatar') || 'kaelen';
        mount.innerHTML = `
          <div class="mx-auto max-w-2xl rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">CREATE YOUR IDENTITY</span>
                <h2 class="mt-3 font-display text-headline-md font-bold text-warm-white">Set Up Your Player Profile</h2>
                <p class="mt-1 text-body-md text-dark-on-surface-variant">Create your own custom profile with your chosen name and avatar, or sign in to an existing account so your XP, history, and rewards stay separate.</p>
              </div>
              <a href="/" class="rounded-lg border border-dark-outline-variant p-2 text-dark-on-surface-variant hover:text-warm-white hover:border-electric-lime" aria-label="Close profile setup" title="Back to Home">✕</a>
            </div>
            <form id="profile-create-form" class="space-y-4">
              <div>
                <label for="prof-nick-input" class="block text-label-lg font-semibold text-warm-white mb-1.5">Your Display Name *</label>
                <input id="prof-nick-input" name="nickname" type="text" required minlength="2" maxlength="20" placeholder="Enter your name..." class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
              </div>
              <div>
                <span class="block text-label-lg font-semibold text-warm-white mb-2">Choose Starter Avatar</span>
                <div class="grid grid-cols-4 gap-2.5">
                  ${STITCH_AVATARS.slice(0, 4).map((a) => `
                    <button type="button" data-prof-av="${esc(a.id)}" class="flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${chosenAv === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}">
                      ${renderAvatarHtml(a.id, { size: 44, frame: chosenAv === a.id ? 'lime' : 'neutral' })}
                      <span class="text-label-sm font-semibold text-warm-white">${esc(a.name)}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-2">
                <button type="submit" class="rounded-xl bg-electric-lime px-6 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create My Profile →</button>
                <a href="/register" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container px-5 py-3 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Register with Email</a>
                <a href="/login" class="rounded-xl border border-dark-outline-variant px-5 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:text-warm-white">Sign In</a>
              </div>
            </form>
          </div>
        `;
        mount.querySelectorAll('[data-prof-av]').forEach((b) => {
          b.onclick = () => {
            chosenAv = b.getAttribute('data-prof-av');
            localStorage.setItem('qa_avatar', chosenAv);
            mount.querySelectorAll('[data-prof-av]').forEach((x) => {
              const active = x.getAttribute('data-prof-av') === chosenAv;
              x.className = `flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime'}`;
            });
          };
        });
        mount.querySelector('#profile-create-form').onsubmit = async (e) => {
          e.preventDefault();
          const nick = e.target.nickname.value.trim();
          if (nick.length < 2) return toast('Name must be at least 2 characters.', 'warn');
          await ensureGuestSession({ nickname: nick, avatar: chosenAv });
        };
        return;
      }
      const [clsRes, qRes] = await Promise.all([api('/api/classrooms'), api('/api/quizzes?limit=50')]);
      const owned = clsRes.classrooms || [];
      const joined = clsRes.joinedClassrooms || [];
      const quizzes = qRes.quizzes || [];

      mount.innerHTML = `
        <div class="grid lg:grid-cols-2 gap-6">
          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Create a Study Classroom</h2>
            <form id="cls-create-form" class="mt-4 flex flex-wrap gap-2.5">
              <input name="name" required placeholder="Classroom name (e.g., Physics Circle)" class="flex-1 min-w-[180px] rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
              <input name="subject" placeholder="Subject" value="General" class="w-32 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
              <button type="submit" class="rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary">Create</button>
            </form>
          </section>

          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Join by Invite Code</h2>
            <form id="cls-join-form" class="mt-4 flex gap-2.5">
              <input name="code" required maxlength="8" placeholder="Enter 6-char code" class="flex-1 uppercase font-mono rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
              <button type="submit" class="rounded-lg border border-electric-lime px-4 py-2 text-label-md font-bold text-electric-lime hover:bg-electric-lime/10">Join Group</button>
            </form>
          </section>
        </div>

        <section class="mt-6 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
          <h2 class="font-display text-title-lg font-bold text-warm-white">Classrooms You Manage (${owned.length})</h2>
          ${owned.length === 0 ? '<p class="mt-3 text-body-md text-dark-on-surface-variant">No classrooms created yet.</p>' : `
            <div class="mt-4 grid md:grid-cols-2 gap-4">
              ${owned.map((c) => `
                <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-3">
                  <div class="flex items-center justify-between">
                    <div>
                      <h3 class="font-display text-title-md font-bold text-warm-white">${esc(c.name)}</h3>
                      <p class="text-label-sm text-dark-on-surface-variant">${esc(c.subject)} · ${c.memberCount} members · ${c.assignments.length} assignments</p>
                    </div>
                    <span class="rounded-md bg-electric-lime/15 px-3 py-1 font-mono font-bold text-electric-lime">${esc(c.code)}</span>
                  </div>
                  ${quizzes.length > 0 ? `
                    <form data-assign-cls="${esc(c.id)}" class="flex gap-2">
                      <select name="quizId" class="flex-1 rounded-lg border border-dark-outline-variant bg-dark-surface px-2.5 py-1.5 text-label-md text-warm-white">
                        ${quizzes.map((qz) => `<option value="${esc(qz.id)}">${esc(qz.title)}</option>`).join('')}
                      </select>
                      <button type="submit" class="rounded-lg bg-electric-lime px-3 py-1.5 text-label-sm font-bold text-dark-on-primary">Assign</button>
                    </form>
                  ` : ''}
                  <div class="flex flex-wrap gap-2">
                    <button type="button" data-view-analytics="${esc(c.id)}" class="rounded-lg border border-dark-outline-variant px-3 py-1.5 text-label-sm font-semibold text-warm-white hover:border-electric-lime">View Analytics</button>
                    <a href="/api/classrooms/${encodeURIComponent(c.id)}/export" class="rounded-lg border border-dark-outline-variant px-3 py-1.5 text-label-sm text-dark-on-surface-variant hover:text-warm-white">Export CSV</a>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </section>

        ${joined.length > 0 ? `
          <section class="mt-6 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Joined Classrooms (${joined.length})</h2>
            <div class="mt-4 grid md:grid-cols-2 gap-4">
              ${joined.map((c) => `
                <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-3">
                  <div>
                    <div class="font-display text-title-md font-bold text-warm-white">${esc(c.name)}</div>
                    <div class="text-label-sm text-dark-on-surface-variant">${esc(c.subject)} · Code ${esc(c.code)} · ${c.assignments.length} assignments</div>
                  </div>
                  ${c.assignments.length > 0 ? `
                    <div class="space-y-2">
                      ${c.assignments.map((a) => `
                        <div class="flex items-center justify-between gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface px-3 py-2 text-label-md">
                          <span class="truncate text-warm-white">${esc(a.quizTitle)} ${a.status === 'closed' ? '(Closed)' : ''}</span>
                          ${a.status !== 'closed' ? `<button type="button" data-attempt-cls="${esc(c.id)}" data-attempt-aid="${esc(a.id)}" class="rounded bg-electric-lime px-2.5 py-1 text-label-sm font-bold text-dark-on-primary">Attempt</button>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  ` : '<p class="text-label-sm text-dark-on-surface-variant">No assignments yet.</p>'}
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}
        <div id="cls-attempt-modal" class="hidden fixed inset-0 z-[850] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true"></div>

        ${selectedAnalytics ? `
          <section class="mt-6 rounded-xl border border-electric-lime/40 bg-dark-surface-container-low p-6">
            <div class="flex items-center justify-between">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Analytics · ${esc(selectedAnalytics.classroom.name)}</h2>
              <button type="button" id="cls-close-analytics" class="text-label-sm underline">Close</button>
            </div>
            <p class="mt-1 text-body-md text-dark-on-surface-variant">Members: ${selectedAnalytics.totalMembers} · Assignments: ${selectedAnalytics.totalAssignments} · Completed Sessions: ${selectedAnalytics.totalSessions}</p>
            <div class="mt-4 space-y-2">
              ${(selectedAnalytics.memberMetrics || []).map((m) => `
                <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-4 py-2">
                  <span class="font-semibold text-warm-white">${esc(m.name)}</span>
                  <span class="font-mono text-label-md text-electric-lime">${m.gamesPlayed} games · Avg ${m.averageScore}</span>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}
      `;

      mount.querySelector('#cls-create-form').onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/classrooms', { method: 'POST', body: JSON.stringify({ name: e.target.name.value.trim(), subject: e.target.subject.value.trim() }) });
        toast(r.ok ? `Classroom ${r.classroom.code} created.` : r.error, r.ok ? 'success' : 'error');
        load(user);
      };
      mount.querySelector('#cls-join-form').onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/classrooms/join', { method: 'POST', body: JSON.stringify({ code: e.target.code.value.trim().toUpperCase() }) });
        toast(r.ok ? `Joined ${r.classroom.name}!` : r.error, r.ok ? 'success' : 'error');
        load(user);
      };
      mount.querySelectorAll('[data-assign-cls]').forEach((f) => {
        f.onsubmit = async (e) => {
          e.preventDefault();
          const cid = f.getAttribute('data-assign-cls');
          const r = await api(`/api/classrooms/${encodeURIComponent(cid)}/assignments`, { method: 'POST', body: JSON.stringify({ quizId: f.quizId.value }) });
          toast(r.ok ? 'Quiz assigned to classroom.' : r.error, r.ok ? 'success' : 'error');
          load(user);
        };
      });
      mount.querySelectorAll('[data-view-analytics]').forEach((b) => {
        b.onclick = async () => {
          const cid = b.getAttribute('data-view-analytics');
          const r = await api(`/api/classrooms/${encodeURIComponent(cid)}/analytics`);
          if (r.ok) { selectedAnalytics = r; load(user); }
          else toast(r.error, 'error');
        };
      });
      const ca = mount.querySelector('#cls-close-analytics');
      if (ca) ca.onclick = () => { selectedAnalytics = null; load(user); };
      mount.querySelectorAll('[data-attempt-aid]').forEach((b) => {
        b.onclick = async () => {
          const cid = b.getAttribute('data-attempt-cls');
          const aid = b.getAttribute('data-attempt-aid');
          const resA = await api(`/api/classrooms/${encodeURIComponent(cid)}/assignments`);
          const found = (resA.assignments || []).find((x) => x.id === aid);
          if (!found?.quiz?.questions?.length) return toast('Assigned quiz unavailable.', 'error');
          const modal = mount.querySelector('#cls-attempt-modal');
          const qs = found.quiz.questions;
          modal.innerHTML = `
            <div class="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 text-warm-white shadow-2xl space-y-4">
              <div class="flex items-center justify-between border-b border-dark-outline-variant pb-3">
                <h3 class="font-display text-title-lg font-bold">${esc(found.quizTitle)}</h3>
                <button type="button" id="cls-att-close" class="rounded p-1 hover:bg-dark-surface-container">✕</button>
              </div>
              <form id="cls-att-form" class="space-y-4">
                ${qs.map((q, qi) => `
                  <fieldset class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-4 space-y-2">
                    <legend class="font-semibold text-warm-white">${qi + 1}. ${esc(q.prompt)}</legend>
                    ${(q.options || []).map((opt, oi) => `
                      <label class="flex items-center gap-2 text-body-md text-dark-on-surface-variant cursor-pointer">
                        <input type="radio" name="q_${qi}" value="${oi}" required class="accent-[#C7F36B]" />
                        <span>${esc(opt)}</span>
                      </label>
                    `).join('')}
                  </fieldset>
                `).join('')}
                <button type="submit" class="w-full rounded-lg bg-electric-lime py-2.5 font-display font-bold text-dark-on-primary">Submit Practice Quiz</button>
              </form>
            </div>
          `;
          modal.classList.remove('hidden');
          modal.querySelector('#cls-att-close').onclick = () => modal.classList.add('hidden');
          modal.querySelector('#cls-att-form').onsubmit = async (e) => {
            e.preventDefault();
            const answers = qs.map((_, qi) => Number(e.target[`q_${qi}`].value));
            const sub = await api(`/api/classrooms/${encodeURIComponent(cid)}/assignments/${encodeURIComponent(aid)}/attempt`, {
              method: 'POST',
              body: JSON.stringify({ answers }),
            });
            if (!sub.ok) return toast(sub.error, 'error');
            toast(`Submitted! Score: ${sub.result.score}% (${sub.result.correctCount}/${sub.result.totalQuestions})`, 'success');
            modal.classList.add('hidden');
          };
        };
      });
    }

    onAuthReady(({ user }) => load(user));
  }

  /* ── 8. TOURNAMENTS PAGE ── */
  function initTournaments() {
    const mount = document.getElementById('tournaments-root');
    if (!mount) return;
    let activeUser = null;

    async function load() {
      const [res, qRes] = await Promise.all([api('/api/tournaments'), activeUser ? api('/api/quizzes?limit=50') : Promise.resolve({ quizzes: [] })]);
      const list = res.tournaments || [];
      const myQuizzes = qRes.quizzes || [];
      const nameFor = (t, uid) => (t.participants || []).find((p) => p.userId === uid)?.name || 'Bye';
      mount.innerHTML = `
        <div class="grid lg:grid-cols-[1fr_1.4fr] gap-6 items-start">
          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-4">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Organize Tournament</h2>
            ${!activeUser ? `<p class="text-body-md text-dark-on-surface-variant">Starting a free guest session...</p><button type="button" id="tour-guest-btn" class="rounded-lg bg-electric-lime px-4 py-2 font-bold text-dark-on-primary">Continue as Guest</button>` : myQuizzes.length === 0 ? `<p class="text-body-md text-dark-on-surface-variant">Create a quiz first in <a href="/create" class="text-electric-lime underline">Light Studio</a> to host a tournament bracket.</p>` : `
              <form id="tour-create-form" class="space-y-3">
                <input name="title" required placeholder="Championship Title" class="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <select name="quizId" required class="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white">
                  ${myQuizzes.map((qz) => `<option value="${esc(qz.id)}">${esc(qz.title)}</option>`).join('')}
                </select>
                <div class="grid grid-cols-2 gap-2">
                  <select name="format" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white">
                    <option value="knockout">Knockout Bracket</option>
                    <option value="league">League Standings</option>
                  </select>
                  <select name="mode" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white">
                    <option value="speed">Speed Rush</option>
                    <option value="mystery">Mystery Quest</option>
                    <option value="survival">Survival Arena</option>
                    <option value="team">Team Clash</option>
                  </select>
                </div>
                <button type="submit" class="w-full rounded-lg bg-electric-lime py-2.5 font-bold text-dark-on-primary">Create Open Bracket</button>
              </form>
              <hr class="border-dark-outline-variant" />
              <form id="tour-join-form" class="flex gap-2">
                <input name="code" required placeholder="Tournament code..." class="flex-1 uppercase font-mono rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg border border-electric-lime px-4 py-2 text-label-md font-bold text-electric-lime">Join</button>
              </form>
            `}
          </section>

          <section class="space-y-4">
            ${list.length === 0 ? `<div class="rounded-xl border border-dashed border-dark-outline-variant bg-dark-surface-container-low p-8 text-center text-body-md text-dark-on-surface-variant">No active tournaments yet. Create the first knockout bracket!</div>` : list.map((t) => `
              <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 text-label-sm font-bold text-electric-lime uppercase">${esc(t.format)} · ${esc(t.status)}</span>
                    <h3 class="mt-1 font-display text-title-md font-bold text-warm-white">${esc(t.title)}</h3>
                    <p class="text-label-sm text-dark-on-surface-variant">Code <span class="font-mono text-electric-lime">${esc(t.inviteCode)}</span> · ${t.participants.length} entrants · Quiz: ${esc(t.quizTitle || '')}</p>
                  </div>
                  ${activeUser ? `
                    <div class="flex gap-2">
                      ${t.status === 'registration' ? `<button type="button" data-join-tour="${esc(t.id)}" class="rounded-lg border border-electric-lime px-3 py-1.5 text-label-sm font-bold text-electric-lime">Enter</button>` : ''}
                      ${t.status === 'registration' && t.organizerId === activeUser.id ? `<button type="button" data-start-tour="${esc(t.id)}" class="rounded-lg bg-electric-lime px-3 py-1.5 text-label-sm font-bold text-dark-on-primary">Start Bracket</button>` : ''}
                      ${(t.status === 'registration' || t.status === 'active') && t.organizerId === activeUser.id ? `<button type="button" data-cancel-tour="${esc(t.id)}" class="rounded-lg border border-coral/50 px-3 py-1.5 text-label-sm font-semibold text-coral">Cancel</button>` : ''}
                    </div>
                  ` : ''}
                </div>
                ${t.winnerId ? `<div class="rounded-lg border border-electric-lime/40 bg-electric-lime/10 px-3 py-2 text-label-md font-bold text-electric-lime">Champion: ${esc(nameFor(t, t.winnerId))}</div>` : ''}
                ${(t.matches || []).length > 0 ? `
                  <div class="grid sm:grid-cols-2 gap-2 pt-2">
                    ${t.matches.map((m) => {
        const pA = nameFor(t, m.playerAId);
        const pB = m.playerBId ? nameFor(t, m.playerBId) : 'BYE';
        const canScore = activeUser && t.organizerId === activeUser.id && m.status === 'pending' && m.playerAId && m.playerBId;
        return `
                      <div class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3 text-body-md space-y-2">
                        <div class="text-[11px] font-mono text-dark-on-surface-variant">Round ${m.round} · ${esc(m.status)}</div>
                        <div class="flex items-center justify-between gap-2">
                          <span class="${m.winnerId === m.playerAId ? 'text-electric-lime font-bold' : 'text-warm-white'}">${esc(pA)}</span>
                          <span class="text-xs text-dark-on-surface-variant">vs</span>
                          <span class="${m.winnerId === m.playerBId ? 'text-electric-lime font-bold' : 'text-warm-white'}">${esc(pB)}</span>
                        </div>
                        ${canScore ? `
                          <div class="flex gap-1.5 pt-1">
                            <button type="button" data-win-t="${esc(t.id)}" data-win-m="${esc(m.id)}" data-win-p="${esc(m.playerAId)}" class="flex-1 rounded border border-electric-lime/40 py-1 text-xs font-semibold text-electric-lime hover:bg-electric-lime/10">Win: ${esc(pA)}</button>
                            <button type="button" data-win-t="${esc(t.id)}" data-win-m="${esc(m.id)}" data-win-p="${esc(m.playerBId)}" class="flex-1 rounded border border-electric-lime/40 py-1 text-xs font-semibold text-electric-lime hover:bg-electric-lime/10">Win: ${esc(pB)}</button>
                          </div>
                        ` : ''}
                      </div>
                    `;
      }).join('')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </section>
        </div>
      `;

      const cf = mount.querySelector('#tour-create-form');
      if (cf) {
        cf.onsubmit = async (e) => {
          e.preventDefault();
          const r = await api('/api/tournaments', { method: 'POST', body: JSON.stringify({ title: cf.title.value.trim(), quizId: cf.quizId.value, format: cf.format.value, mode: cf.mode.value }) });
          toast(r.ok ? 'Tournament created.' : r.error, r.ok ? 'success' : 'error');
          load();
        };
      }
      mount.querySelectorAll('[data-win-m]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/tournaments', {
            method: 'PATCH',
            body: JSON.stringify({ action: 'record_winner', tournamentId: b.getAttribute('data-win-t'), matchId: b.getAttribute('data-win-m'), winnerId: b.getAttribute('data-win-p') }),
          });
          toast(r.ok ? 'Match winner recorded.' : r.error, r.ok ? 'success' : 'error');
          load();
        };
      });
      const jf = mount.querySelector('#tour-join-form');
      if (jf) {
        jf.onsubmit = async (e) => {
          e.preventDefault();
          const r = await api('/api/tournaments', { method: 'PATCH', body: JSON.stringify({ action: 'join', tournamentIdOrCode: jf.code.value.trim().toUpperCase() }) });
          toast(r.ok ? 'Entered tournament!' : r.error, r.ok ? 'success' : 'error');
          load();
        };
      }
      mount.querySelectorAll('[data-join-tour]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/tournaments', { method: 'PATCH', body: JSON.stringify({ action: 'join', tournamentIdOrCode: b.getAttribute('data-join-tour') }) });
          toast(r.ok ? 'Joined tournament!' : r.error, r.ok ? 'success' : 'error');
          load();
        };
      });
      mount.querySelectorAll('[data-start-tour]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/tournaments', { method: 'PATCH', body: JSON.stringify({ action: 'start', tournamentId: b.getAttribute('data-start-tour') }) });
          toast(r.ok ? 'Tournament bracket started!' : r.error, r.ok ? 'success' : 'error');
          load();
        };
      });
      mount.querySelectorAll('[data-cancel-tour]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/tournaments', { method: 'PATCH', body: JSON.stringify({ action: 'cancel', tournamentId: b.getAttribute('data-cancel-tour') }) });
          toast(r.ok ? 'Tournament cancelled.' : r.error, r.ok ? 'info' : 'error');
          load();
        };
      });
      const tg = mount.querySelector('#tour-guest-btn');
      if (tg) {
        tg.onclick = async () => {
          tg.disabled = true;
          const u = await ensureGuestSession();
          if (u) { activeUser = u; load(); }
          else { tg.disabled = false; toast('Could not initialize guest identity.', 'error'); }
        };
      }
    }

    onAuthReady(async ({ user }) => {
      activeUser = user || await ensureGuestSession();
      load();
    });
  }

  /* ── 9. FRIENDS, CLANS & REGIONAL LEADERBOARD ── */
  function initFriends() {
    const mount = document.getElementById('friends-root');
    if (!mount) return;
    let scope = 'weekly';

    async function load(user) {
      const [lbRes, socialRes] = await Promise.all([
        api(`/api/leaderboard?limit=15&scope=${scope}`),
        user ? api('/api/social/friends') : Promise.resolve({ ok: false }),
      ]);
      const lb = lbRes.leaderboard || [];
      const graph = socialRes.friendships || [];
      const friends = graph.filter((f) => f.status === 'accepted').map((f) => ({ ...f.peer, friendshipId: f.id }));
      const pending = graph.filter((f) => f.status === 'pending' && f.direction === 'incoming').map((f) => ({ id: f.id, fromName: f.peer?.name || 'Player' }));
      const clans = socialRes.clans || [];

      mount.innerHTML = `
        <div class="grid lg:grid-cols-2 gap-6 items-start">
          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Friends &amp; Squad Clans</h2>
            ${!user ? `<p class="text-body-md text-dark-on-surface-variant">Connecting guest social identity...</p><button type="button" id="fr-guest-btn" class="rounded-lg bg-electric-lime px-4 py-2 font-bold text-dark-on-primary">Enter Social Hub</button>` : `
              <form id="fr-add-form" class="flex gap-2">
                <input name="target" required placeholder="Friend name or email..." class="flex-1 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary">Add Friend</button>
              </form>
              ${pending.length > 0 ? `
                <div class="space-y-2">
                  <div class="text-label-sm font-bold text-amber uppercase">Pending Requests</div>
                  ${pending.map((p) => `
                    <div class="flex items-center justify-between rounded-lg border border-amber/40 bg-dark-surface-container px-3 py-2">
                      <span class="font-semibold text-warm-white">${esc(p.fromName)}</span>
                      <div class="flex gap-2">
                        <button type="button" data-fr-act="accept" data-fr-id="${esc(p.id)}" class="text-label-sm font-bold text-electric-lime">Accept</button>
                        <button type="button" data-fr-act="decline" data-fr-id="${esc(p.id)}" class="text-label-sm text-coral">Decline</button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              <div class="space-y-2">
                <div class="text-label-sm font-semibold text-dark-on-surface-variant">Friends (${friends.length})</div>
                ${friends.length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">No friends added yet.</p>' : friends.map((f) => `
                  <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2">
                    <span class="font-semibold text-warm-white">${esc(f.name)}</span>
                    <div class="flex items-center gap-3">
                      <span class="font-mono text-label-sm text-electric-lime">Lvl ${f.level || 1} · ${f.xp || 0} XP</span>
                      <button type="button" data-fr-act="remove" data-fr-id="${esc(f.friendshipId)}" class="text-label-sm text-coral hover:underline">Remove</button>
                    </div>
                  </div>
                `).join('')}
              </div>
              <hr class="border-dark-outline-variant" />
              <form id="clan-create-form" class="grid grid-cols-[1fr_90px_auto] gap-2">
                <input name="name" required placeholder="New Clan Name" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <input name="tag" required maxlength="5" placeholder="TAG" class="uppercase font-mono rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary">Create Clan</button>
              </form>
              <form id="clan-join-form" class="flex gap-2">
                <input name="inviteCode" required placeholder="Join clan by invite code..." class="flex-1 uppercase font-mono rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                <button type="submit" class="rounded-lg border border-electric-lime px-4 py-2 text-label-md font-bold text-electric-lime">Join</button>
              </form>
              ${clans.map((c) => `
                <div class="rounded-lg border border-electric-lime/30 bg-electric-lime/5 p-3 flex items-center justify-between">
                  <div>
                    <div class="font-display font-bold text-warm-white">[${esc(c.tag)}] ${esc(c.name)}</div>
                    <div class="text-label-sm text-dark-on-surface-variant">${c.members?.length || 1} members · Code ${esc(c.inviteCode)}</div>
                  </div>
                  <div class="flex items-center gap-3">
                    <span class="font-mono font-bold text-electric-lime">${c.totalXp || 0} XP</span>
                    <button type="button" data-clan-leave="${esc(c.id)}" class="rounded border border-coral/50 px-2.5 py-1 text-label-sm text-coral hover:bg-coral/10">Leave</button>
                  </div>
                </div>
              `).join('')}
            `}
          </section>

          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Arena Rankings</h2>
              <div class="flex gap-1.5">
                ${['weekly', 'seasonal', 'all'].map((s) => `
                  <button type="button" data-lb-scope="${s}" class="rounded-lg border px-3 py-1 text-label-sm capitalize ${scope === s ? 'border-electric-lime bg-electric-lime/15 text-electric-lime font-bold' : 'border-dark-outline-variant text-dark-on-surface-variant'}">${s}</button>
                `).join('')}
              </div>
            </div>
            <div class="space-y-2">
              ${lb.length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">No ranked players yet.</p>' : lb.map((u, idx) => `
                <div class="flex items-center justify-between rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2.5">
                  <div class="flex items-center gap-3 min-w-0">
                    <span class="font-mono font-bold w-6 ${idx < 3 ? 'text-electric-lime' : 'text-dark-on-surface-variant'}">#${idx + 1}</span>
                    ${renderAvatarHtml(u.avatar, { size: 32, frame: idx === 0 ? 'lime' : 'neutral' })}
                    <span class="truncate font-semibold text-warm-white">${esc(u.name)}</span>
                  </div>
                  <span class="font-mono font-bold text-electric-lime">${u.xp || 0} XP</span>
                </div>
              `).join('')}
            </div>
          </section>
        </div>
      `;

      mount.querySelectorAll('[data-lb-scope]').forEach((b) => {
        b.onclick = () => { scope = b.getAttribute('data-lb-scope'); load(user); };
      });
      const fa = mount.querySelector('#fr-add-form');
      if (fa) fa.onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/social/friends', { method: 'POST', body: JSON.stringify({ target: fa.target.value.trim() }) });
        toast(r.ok ? 'Friend request sent.' : r.error, r.ok ? 'success' : 'error');
        load(user);
      };
      mount.querySelectorAll('[data-fr-act]').forEach((b) => {
        b.onclick = async () => {
          await api('/api/social/friends', { method: 'PATCH', body: JSON.stringify({ friendshipId: b.getAttribute('data-fr-id'), action: b.getAttribute('data-fr-act') }) });
          load(user);
        };
      });
      const cc = mount.querySelector('#clan-create-form');
      if (cc) cc.onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/social/clans', { method: 'POST', body: JSON.stringify({ name: cc.name.value.trim(), tag: cc.tag.value.trim().toUpperCase() }) });
        toast(r.ok ? 'Clan created!' : r.error, r.ok ? 'success' : 'error');
        load(user);
      };
      const cj = mount.querySelector('#clan-join-form');
      if (cj) cj.onsubmit = async (e) => {
        e.preventDefault();
        const r = await api('/api/social/clans', { method: 'POST', body: JSON.stringify({ action: 'join', inviteCode: cj.inviteCode.value.trim().toUpperCase() }) });
        toast(r.ok ? 'Joined clan!' : r.error, r.ok ? 'success' : 'error');
        load(user);
      };
      mount.querySelectorAll('[data-clan-leave]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/social/clans', { method: 'POST', body: JSON.stringify({ action: 'leave', clanId: b.getAttribute('data-clan-leave') }) });
          toast(r.ok ? 'Left clan.' : r.error, r.ok ? 'info' : 'error');
          load(user);
        };
      });
      const fg = mount.querySelector('#fr-guest-btn');
      if (fg) fg.onclick = async () => {
        fg.disabled = true;
        const u = await ensureGuestSession();
        if (u) load(u);
        else { fg.disabled = false; toast('Could not initialize guest identity.', 'error'); }
      };
    }

    onAuthReady(async ({ user }) => load(user || await ensureGuestSession()));
  }

  /* ── 10. ADMIN CONSOLE ── */
  function initAdmin() {
    const mount = document.getElementById('admin-root');
    if (!mount) return;
    onAuthReady(async ({ user }) => {
      if (!user || user.role !== 'admin') {
        mount.innerHTML = `
          <div class="mx-auto max-w-lg rounded-xl border border-coral/40 bg-dark-surface-container-low p-8 text-center space-y-4">
            <h1 class="font-display text-headline-md font-bold text-coral">Administrator Access Required</h1>
            <p class="text-body-md text-dark-on-surface-variant">You do not have permission to view this operations console. If no administrator has been provisioned yet, you can claim initial admin access below.</p>
            <div class="flex flex-wrap justify-center gap-3 pt-2">
              <button type="button" id="claim-admin-btn" class="rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Claim Initial Admin Access</button>
              <a href="/" class="rounded-lg border border-dark-outline-variant px-5 py-2.5 font-semibold text-warm-white hover:border-electric-lime">Return Home</a>
            </div>
          </div>`;
        mount.querySelector('#claim-admin-btn')?.addEventListener('click', async () => {
          if (!user) await ensureGuestSession({ nickname: 'Admin' });
          const res = await api('/api/admin/bootstrap', { method: 'POST', body: JSON.stringify({}) });
          if (!res.ok) return toast(res.error || 'Could not claim admin access.', 'error');
          toast('Initial admin provisioned! Loading console...', 'success');
          location.reload();
        });
        return;
      }

      const [uRes, rRes, aRes, bRes, dRes, oRes] = await Promise.all([
        api('/api/admin/users'),
        api('/api/reports'),
        api('/api/admin/audit-logs?limit=15'),
        api('/api/admin/backups'),
        api('/api/admin/diagnostics'),
        api('/api/admin/overview'),
      ]);
      const tel = dRes.telemetry || { engine: 'local_persistent_store', dbSizeMb: 0, dbLimitMb: 500, dbUsagePct: 0, storageAlertLevel: 'ok', poolConnections: {}, processMemoryMb: 0, queryErrorCount: 0 };
      const cap = dRes.capacity || { activeConnections: 0, activeRooms: 0, activePlayers: 0, cpuPercent: 0, eventLoopLagMs: { p50: 0, p95: 0, max: 0 }, memory: { rssMb: 0, heapUsedMb: 0 }, loadStatus: 'healthy' };
      const ac = dRes.antiCheat || { totalViolations: 0, lateAnswers: 0, duplicateSubmissions: 0, unauthorizedHostActions: 0, rateLimitViolations: 0, quarantinesTriggered: 0, recentEvents: [] };
      const barColor = tel.storageAlertLevel === 'critical' ? 'bg-coral' : tel.storageAlertLevel === 'warning' ? 'bg-amber' : 'bg-electric-lime';

      mount.innerHTML = `
        <section class="mb-6 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-full px-2.5 py-0.5 text-[11px] font-bold ${oRes.maintenanceMode ? 'bg-amber/15 text-amber' : 'bg-electric-lime/15 text-electric-lime'}">${oRes.maintenanceMode ? 'Maintenance Mode' : 'Online'}</span>
                <span class="text-label-sm text-dark-on-surface-variant">${esc(tel.engine)}</span>
              </div>
              <h2 class="font-display text-title-lg font-bold text-warm-white">Server Overview</h2>
              <p class="text-body-md text-dark-on-surface-variant">Memory: ${cap.memory?.rssMb || tel.processMemoryMb || 0} MB · CPU: ${cap.cpuPercent || 0}%</p>
            </div>
            <button type="button" id="adm-maint-btn" class="rounded-xl border px-4 py-2 text-label-md font-semibold transition-colors ${oRes.maintenanceMode ? 'border-amber bg-amber/15 text-amber' : 'border-dark-outline-variant bg-dark-surface-container text-warm-white hover:border-amber'}">
              ${oRes.maintenanceMode ? 'Turn Off Maintenance' : 'Maintenance Mode'}
            </button>
          </div>

          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-1">
              <div class="text-label-sm text-dark-on-surface-variant">Connections &amp; Rooms</div>
              <div class="font-mono text-title-lg font-bold text-electric-lime">${cap.activeConnections} · ${cap.activeRooms}</div>
            </div>
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-1">
              <div class="text-label-sm text-dark-on-surface-variant">Players Online</div>
              <div class="font-mono text-title-lg font-bold text-warm-white">${cap.activePlayers}</div>
            </div>
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-1">
              <div class="text-label-sm text-dark-on-surface-variant">Response Lag</div>
              <div class="font-mono text-title-lg font-bold text-warm-white">${cap.eventLoopLagMs?.p95 || 0} ms</div>
            </div>
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-4 space-y-1">
              <div class="text-label-sm text-dark-on-surface-variant">Flagged Events</div>
              <div class="font-mono text-title-lg font-bold ${ac.totalViolations > 0 ? 'text-amber' : 'text-electric-lime'}">${ac.totalViolations}</div>
            </div>
          </div>

          <div class="rounded-xl border border-dark-outline-variant bg-dark-surface p-4">
            <div class="flex justify-between text-label-sm mb-2">
              <span class="font-semibold text-warm-white">Storage Used (${tel.dbSizeMb} / ${tel.dbLimitMb} MB)</span>
              <span class="font-mono font-bold text-electric-lime">${tel.dbUsagePct}%</span>
            </div>
            <div class="h-2.5 w-full rounded-full bg-dark-surface-container overflow-hidden">
              <div class="h-full ${barColor} transition-all" style="width:${Math.min(100, Math.max(2, tel.dbUsagePct))}%"></div>
            </div>
          </div>
        </section>

        <div class="grid lg:grid-cols-2 gap-6">
          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-4">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Users (${uRes.users?.length || 0})</h2>
            <div class="max-h-72 overflow-y-auto space-y-2 pr-1">
              ${(uRes.users || []).map((u) => `
                <div class="flex items-center justify-between gap-2 rounded-xl border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2.5">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="truncate font-semibold text-warm-white">${esc(u.name)}</span>
                      <span class="rounded-full bg-electric-lime/15 px-2 py-0.5 text-[10px] font-bold uppercase text-electric-lime">${esc(u.role)}</span>
                    </div>
                    <div class="truncate text-label-sm text-dark-on-surface-variant">${esc(u.email || 'Guest')}</div>
                  </div>
                  <button type="button" data-susp-u="${esc(u.id)}" data-susp-next="${u.suspendedAt ? '0' : '1'}" class="shrink-0 rounded-lg border px-3 py-1 text-label-sm font-semibold ${u.suspendedAt ? 'border-electric-lime text-electric-lime' : 'border-coral/50 text-coral hover:bg-coral/10'}">
                    ${u.suspendedAt ? 'Reinstate' : 'Suspend'}
                  </button>
                </div>
              `).join('')}
            </div>
          </section>

          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-4">
            <div class="flex items-center justify-between">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Database Backups</h2>
              <button type="button" id="adm-backup-btn" class="rounded-xl bg-electric-lime px-3.5 py-1.5 text-label-sm font-bold text-dark-on-primary">+ Create Backup</button>
            </div>
            <div class="max-h-72 overflow-y-auto space-y-2 pr-1">
              ${(bRes.backups || []).length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">No backups created yet.</p>' : bRes.backups.map((b) => `
                <div class="flex items-center justify-between gap-2 rounded-xl border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2.5 text-body-md">
                  <span class="font-mono text-xs text-warm-white truncate">${esc(b.filename)}</span>
                  <div class="flex items-center gap-2 shrink-0">
                    <span class="text-label-sm text-dark-on-surface-variant">${Math.round((b.sizeBytes || 0) / 1024)} KB</span>
                    <button type="button" data-rest-b="${esc(b.filename)}" class="rounded-lg border border-amber/40 px-2.5 py-1 text-xs font-semibold text-amber hover:bg-amber/10">Restore</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </section>

          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-3">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Moderation Reports (${rRes.reports?.length || 0})</h2>
            <div class="max-h-60 overflow-y-auto space-y-2">
              ${(rRes.reports || []).length === 0 ? '<p class="text-body-md text-dark-on-surface-variant">No reports in queue.</p>' : rRes.reports.map((r) => `
                <div class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3 flex items-center justify-between gap-2">
                  <div>
                    <div class="text-label-sm font-bold text-amber">${esc(r.targetType)} · ${esc(r.status)}</div>
                    <div class="text-body-md text-warm-white">${esc(r.reason)}</div>
                  </div>
                  ${r.status === 'pending' ? `<button type="button" data-res-rep="${esc(r.id)}" class="rounded border border-electric-lime px-2.5 py-1 text-label-sm text-electric-lime">Resolve</button>` : ''}
                </div>
              `).join('')}
            </div>
          </section>

          <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-3">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Platform Entities &amp; Audit</h2>
            <div class="text-body-md text-dark-on-surface-variant">
              Env Valid: <strong class="text-electric-lime">${dRes.environment?.valid ? 'Healthy' : 'Check warnings'}</strong> · Quizzes: <strong>${oRes.quizzes?.length || 0}</strong> · Classrooms: <strong>${oRes.classrooms?.length || 0}</strong> · Tournaments: <strong>${oRes.tournaments?.length || 0}</strong>
            </div>
            <div class="max-h-48 overflow-y-auto space-y-1.5 text-label-sm font-mono text-dark-on-surface-variant">
              ${(aRes.logs || []).map((l) => `<div>${esc(l.action)} · ${esc(l.targetType)}</div>`).join('')}
            </div>
          </section>
        </div>
      `;

      mount.querySelector('#adm-maint-btn').onclick = async () => {
        const r = await api('/api/admin/maintenance', { method: 'POST', body: JSON.stringify({ enabled: !oRes.maintenanceMode }) });
        toast(r.ok ? `Maintenance mode ${r.maintenanceMode ? 'enabled' : 'disabled'}.` : r.error, r.ok ? 'success' : 'error');
        if (r.ok) location.reload();
      };
      mount.querySelectorAll('[data-rest-b]').forEach((b) => {
        b.onclick = async () => {
          const fname = b.getAttribute('data-rest-b');
          const conf = prompt(`Type RESTORE to restore snapshot ${fname}:`);
          if (conf !== 'RESTORE') return;
          const r = await api('/api/admin/backups/restore', { method: 'POST', body: JSON.stringify({ filename: fname, confirmation: 'RESTORE' }) });
          toast(r.ok ? 'Database restored.' : r.error, r.ok ? 'success' : 'error');
          if (r.ok) location.reload();
        };
      });

      mount.querySelector('#adm-backup-btn').onclick = async () => {
        const r = await api('/api/admin/backups', { method: 'POST' });
        toast(r.ok ? `Backup created: ${r.backup.filename}` : r.error, r.ok ? 'success' : 'error');
        if (r.ok) location.reload();
      };
      mount.querySelectorAll('[data-susp-u]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/admin/users', { method: 'PUT', body: JSON.stringify({ userId: b.getAttribute('data-susp-u'), suspended: b.getAttribute('data-susp-next') === '1' }) });
          toast(r.ok ? 'User updated.' : r.error, r.ok ? 'success' : 'error');
          if (r.ok) location.reload();
        };
      });
      mount.querySelectorAll('[data-res-rep]').forEach((b) => {
        b.onclick = async () => {
          const r = await api('/api/reports', { method: 'PUT', body: JSON.stringify({ reportId: b.getAttribute('data-res-rep'), status: 'resolved' }) });
          toast(r.ok ? 'Report resolved.' : r.error, r.ok ? 'success' : 'error');
          if (r.ok) location.reload();
        };
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initHome();
    initJoin();
    initHost();
    initLibrary();
    initProfile();
    initHistoryDetail();
    initClassrooms();
    initTournaments();
    initFriends();
    initAdmin();
  });
})();
