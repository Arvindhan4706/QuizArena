(() => {
  'use strict';
  const { api, esc, renderAvatarHtml, MODE_META, STITCH_AVATARS, toast, sound, theme, onAuthReady, ensureGuestSession } = window.QA;

  /* ── ORIGINAL ANDZEE CHARACTER CATALOG (Saved Stitch Avatars + Original SVG Concepts) ── */
  const ORIGINAL_CONCEPTS = [
    { id: 'c-fox', name: 'Volt Fox', category: 'Animals', rarity: 'Epic', color: '#38BDF8', glyph: 'M12 3l4 6-4 12-4-12 4-6z', desc: 'Agile neon sprint mascot for Speed Rush.' },
    { id: 'c-owl', name: 'Cipher Owl', category: 'Animals', rarity: 'Rare', color: '#A78BFA', glyph: 'M12 4a8 8 0 100 16 8 8 0 000-16zm-3 6a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3z', desc: 'Sharp-eyed riddle solver for Mystery Quest.' },
    { id: 'c-bot', name: 'Aegis Unit-7', category: 'Robots', rarity: 'Legendary', color: '#FBBF24', glyph: 'M6 7h12v10H6V7zm3 3h2v2H9v-2zm4 0h2v2h-2v-2z', desc: 'Armored trivia automaton built for Survival.' },
    { id: 'c-astro', name: 'Nova Drifter', category: 'Space', rarity: 'Epic', color: '#34D399', glyph: 'M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7l3-7z', desc: 'Zero-gravity quiz explorer.' },
    { id: 'c-dragon', name: 'Ember Drake', category: 'Fantasy', rarity: 'Legendary', color: '#FB7185', glyph: 'M4 17l6-12 4 6 6-4-4 10H4z', desc: 'Mythic squad captain for Team Clash.' },
    { id: 'c-ranger', name: 'Compass Kid', category: 'Adventure', rarity: 'Common', color: '#38BDF8', glyph: 'M12 2a10 10 0 100 20 10 10 0 000-20zm3 7l-2 6-6 2 2-6 6-2z', desc: 'Always first to join a fresh room PIN.' },
    { id: 'c-frost', name: 'Winter Spark', category: 'Seasonal', rarity: 'Rare', color: '#60A5FA', glyph: 'M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z', desc: 'Seasonal winter arena emblem.' },
    { id: 'c-jester', name: 'Glitch Sprite', category: 'Funny', rarity: 'Rare', color: '#F472B6', glyph: 'M4 12a8 8 0 1116 0c0 4-3 7-8 7s-8-3-8-7zm5-2h2v2H9v-2zm4 0h2v2h-2v-2z', desc: 'Playful wildcard challenger.' },
  ];

  const RARITY_BADGE = {
    Common: 'border-dark-outline-variant text-dark-on-surface-variant',
    Rare: 'border-electric-lime/40 bg-electric-lime/10 text-electric-lime',
    Epic: 'border-muted-blue/50 bg-muted-blue/15 text-muted-blue',
    Legendary: 'border-amber/50 bg-amber/15 text-amber',
  };

  /* ── 1. DISCOVER PAGE ── */
  function initDiscover() {
    const mount = document.getElementById('discover-root');
    if (!mount) return;
    let query = '';
    let category = 'All';
    let difficulty = 'All';
    let quizzes = [];
    let history = [];

    async function load(user) {
      const [qRes, hRes] = await Promise.all([
        api('/api/quizzes?limit=50'),
        user ? api('/api/history?limit=6') : Promise.resolve({ ok: false, history: [] }),
      ]);
      quizzes = qRes.ok ? (qRes.quizzes || []) : [];
      history = hRes.ok ? (hRes.history || []) : [];
      render();
    }

    function render() {
      const cats = ['All', ...new Set(quizzes.map((q) => q.subject || q.category || 'General'))];
      const filtered = quizzes.filter((q) => {
        const matchQ = !query || (q.title || '').toLowerCase().includes(query.toLowerCase()) || (q.subject || '').toLowerCase().includes(query.toLowerCase());
        const matchC = category === 'All' || (q.subject || q.category || 'General') === category;
        const matchD = difficulty === 'All' || (q.difficulty || 'Medium') === difficulty;
        return matchQ && matchC && matchD;
      });

      mount.innerHTML = `
        <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 space-y-4">
          <div class="qa-discover-toolbar">
            <input id="disc-search" type="search" value="${esc(query)}" placeholder="Search your quizzes by title or topic..." aria-label="Search quizzes" class="w-full rounded-xl border border-dark-outline-variant bg-dark-surface px-4 py-2.5 text-body-md text-warm-white focus:border-electric-lime" />
            <select id="disc-cat" aria-label="Filter by category" class="rounded-xl border border-dark-outline-variant bg-dark-surface px-3.5 py-2.5 text-body-md text-warm-white">
              ${cats.map((c) => `<option value="${esc(c)}" ${category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
            <select id="disc-diff" aria-label="Filter by difficulty" class="rounded-xl border border-dark-outline-variant bg-dark-surface px-3.5 py-2.5 text-body-md text-warm-white">
              ${['All', 'Easy', 'Medium', 'Hard'].map((d) => `<option value="${d}" ${difficulty === d ? 'selected' : ''}>${d} Difficulty</option>`).join('')}
            </select>
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Your Playable Question Sets (${filtered.length})</h2>
            <a href="/library" class="text-label-md font-semibold text-electric-lime hover:underline">Manage Library →</a>
          </div>
          ${filtered.length === 0 ? `
            <div class="rounded-xl border border-dashed border-dark-outline-variant bg-dark-surface-container-low p-10 text-center space-y-3">
              <span class="material-symbols-outlined text-4xl text-electric-lime">search_off</span>
              <h3 class="font-display text-title-md font-bold text-warm-white">${quizzes.length === 0 ? 'No custom quizzes created yet' : 'No quizzes match your filters'}</h3>
              <p class="mx-auto max-w-md text-body-md text-dark-on-surface-variant">Andzee uses host-authored sets instead of generic stock quizzes. Build your first set in Light Studio or try Solo Practice.</p>
              <div class="flex justify-center gap-3 pt-2">
                <a href="/create" class="rounded-xl bg-electric-lime px-5 py-2.5 text-label-lg font-bold text-dark-on-primary">Create Quiz</a>
                <a href="/practice" class="rounded-xl border border-dark-outline-variant px-5 py-2.5 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Solo Practice</a>
              </div>
            </div>
          ` : `
            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              ${filtered.map((q) => `
                <article class="yf-card-interactive rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div class="flex items-center justify-between gap-2 text-label-sm">
                      <span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 font-bold text-electric-lime">${esc(q.subject || 'General')}</span>
                      <span class="font-mono text-dark-on-surface-variant">${esc(q.difficulty || 'Medium')} · ${q.questions?.length || 0} Qs</span>
                    </div>
                    <h3 class="mt-3 font-display text-title-md font-bold text-warm-white">${esc(q.title)}</h3>
                    <p class="mt-1 text-body-md text-dark-on-surface-variant">Est. ${Math.max(1, Math.ceil((q.questions?.length || 1) * 0.5))} min · Supports up to 500 live players</p>
                  </div>
                  <div class="flex gap-2 pt-2 border-t border-dark-outline-variant">
                    <a href="/host?quizId=${encodeURIComponent(q.id)}" class="flex-1 text-center rounded-lg bg-electric-lime py-2 text-label-md font-bold text-dark-on-primary">Host Live</a>
                    <a href="/practice?quizId=${encodeURIComponent(q.id)}" class="flex-1 text-center rounded-lg border border-dark-outline-variant py-2 text-label-md font-semibold text-warm-white hover:border-electric-lime">Solo Practice</a>
                  </div>
                </article>
              `).join('')}
            </div>
          `}
        </section>

        <section class="space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Featured Live Arena Modes</h2>
            <a href="/modes" class="text-label-md font-semibold text-electric-lime hover:underline">All 12 Modes &amp; Roadmap →</a>
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${Object.values(MODE_META).map((m) => `
              <a href="/host?mode=${esc(m.id)}" class="yf-card-interactive rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 space-y-2">
                <span class="material-symbols-outlined text-3xl text-electric-lime">${esc(m.icon)}</span>
                <div class="font-display text-title-md font-bold text-warm-white">${esc(m.name)}</div>
                <div class="text-label-sm text-electric-lime font-semibold">${esc(m.badge)}</div>
                <p class="text-body-md text-dark-on-surface-variant">${esc(m.desc)}</p>
              </a>
            `).join('')}
          </div>
        </section>

        ${history.length > 0 ? `
          <section class="space-y-4">
            <h2 class="font-display text-title-lg font-bold text-warm-white">Recently Played Arenas</h2>
            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              ${history.map((g) => `
                <a href="/history/${encodeURIComponent(g.id)}" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4 hover:border-electric-lime transition-colors">
                  <div class="text-label-sm font-mono text-electric-lime uppercase">${esc(g.mode || 'speed')} · ${g.playerCount || 0} players</div>
                  <div class="mt-1 font-display font-bold text-warm-white truncate">${esc(g.quizTitle || 'Live Match')}</div>
                  <div class="mt-1 text-label-sm text-dark-on-surface-variant">${new Date(g.endedAt || g.startedAt).toLocaleDateString()}</div>
                </a>
              `).join('')}
            </div>
          </section>
        ` : ''}
      `;

      mount.querySelector('#disc-search')?.addEventListener('input', (e) => { query = e.target.value; render(); });
      mount.querySelector('#disc-cat')?.addEventListener('change', (e) => { category = e.target.value; render(); });
      mount.querySelector('#disc-diff')?.addEventListener('change', (e) => { difficulty = e.target.value; render(); });
    }

    onAuthReady(({ user }) => load(user));
  }

  /* ── 2. SOLO PRACTICE ARENA ── */
  const DEMO_PRACTICE_QUIZ = {
    id: 'local-demo-practice',
    title: 'Andzee Quick Warm-Up (Local Demo)',
    isLocalDemo: true,
    questions: [
      { prompt: 'Which protocol powers Andzee’s real-time synchronized quiz rooms?', options: ['Socket.IO WebSockets', 'FTP', 'SMTP', 'Telnet'], correctIndex: 0, explanation: 'Andzee uses Socket.IO for low-latency authoritative room state and scoring.' },
      { prompt: 'In Survival Arena, what happens when a player loses all lives?', options: ['They transition to live spectating', 'The entire room deletes', 'Their score doubles', 'The quiz restarts'], correctIndex: 0, explanation: 'Eliminated Survival contenders automatically transition to spectator view until the last player stands.' },
      { prompt: 'How many points does revealing a clue deduct in Mystery Quest?', options: ['35 pts', '500 pts', '0 pts', '200 pts'], correctIndex: 0, explanation: 'Each progressive clue revealed in Mystery Quest carries a 35-point deduction.' },
    ],
  };

  function initPractice() {
    const mount = document.getElementById('practice-root');
    if (!mount) return;
    const preQuizId = new URLSearchParams(location.search).get('quizId') || '';
    let quizzes = [];
    let session = null;

    async function load() {
      const res = await api('/api/quizzes?limit=50');
      quizzes = res.ok ? (res.quizzes || []) : [];
      if (preQuizId) {
        const found = quizzes.find((q) => q.id === preQuizId);
        if (found) startSession(found);
        else renderSetup();
      } else {
        renderSetup();
      }
    }

    function startSession(quiz) {
      const qs = (quiz.questions || []).map((q) => ({ ...q }));
      if (!qs.length) return toast('This quiz has no questions yet.', 'error');
      session = { quiz, questions: qs, idx: 0, picked: null, answers: [], startedAt: Date.now() };
      sound.play('game_start', { forceRoomBypass: true });
      renderPlaying();
    }

    function renderSetup() {
      mount.innerHTML = `
        <div class="grid md:grid-cols-2 gap-6">
          <section class="qa-practice-card rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
            <div class="space-y-3">
              <h2 class="font-display text-title-lg font-bold text-warm-white">Practice Your Own Quizzes</h2>
              ${quizzes.length === 0 ? `
                <p class="text-body-md text-dark-on-surface-variant">You haven’t created a quiz yet. Author one in Light Studio to practice it anytime.</p>
              ` : `
                <div class="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  ${quizzes.map((q) => `
                    <div class="flex items-center justify-between gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container p-3.5">
                      <div class="min-w-0">
                        <div class="font-semibold text-warm-white truncate">${esc(q.title)}</div>
                        <div class="text-label-sm text-dark-on-surface-variant">${q.questions?.length || 0} questions · ${esc(q.difficulty || 'Medium')}</div>
                      </div>
                      <button type="button" data-start-practice="${esc(q.id)}" class="shrink-0 rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary">Start</button>
                    </div>
                  `).join('')}
                </div>
              `}
            </div>
            ${quizzes.length === 0 ? `<div><a href="/create" class="inline-block rounded-xl bg-electric-lime px-5 py-3 font-display text-label-lg font-bold text-dark-on-primary">Create Your First Quiz</a></div>` : ''}
          </section>

          <section class="qa-practice-card rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6">
            <div class="space-y-3">
              <span class="inline-block rounded-full bg-amber/15 px-2.5 py-0.5 text-[11px] font-bold text-amber">LOCAL WARM-UP · NO SERVER XP</span>
              <h2 class="font-display text-title-lg font-bold text-warm-white">Quick Interactive Demo Round</h2>
              <p class="text-body-md text-dark-on-surface-variant">Test the Solo Practice interface immediately with 3 sample questions. Results stay local to your browser and never fabricate server XP or rankings.</p>
            </div>
            <div><button type="button" id="start-demo-practice" class="rounded-xl bg-electric-lime px-5 py-3 font-display text-label-lg font-bold text-dark-on-primary">Start 3-Question Warm-Up →</button></div>
          </section>
        </div>
      `;
      mount.querySelectorAll('[data-start-practice]').forEach((b) => {
        b.onclick = () => {
          const found = quizzes.find((q) => q.id === b.getAttribute('data-start-practice'));
          if (found) startSession(found);
        };
      });
      mount.querySelector('#start-demo-practice')?.addEventListener('click', () => startSession(DEMO_PRACTICE_QUIZ));
    }

    function renderPlaying() {
      const q = session.questions[session.idx];
      const pct = Math.round(((session.idx + (session.picked !== null ? 1 : 0)) / session.questions.length) * 100);
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      mount.innerHTML = `
        <div class="yf-pop-in rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 sm:p-8 space-y-6">
          <div class="flex items-center justify-between gap-3">
            <span class="font-mono text-label-md font-bold text-electric-lime">Question ${session.idx + 1} / ${session.questions.length}</span>
            <span class="text-label-sm text-dark-on-surface-variant">${esc(session.quiz.title)}</span>
          </div>
          <div class="h-2 w-full rounded-full bg-dark-surface overflow-hidden">
            <div class="h-full bg-electric-lime transition-all duration-300" style="width:${pct}%"></div>
          </div>
          <h2 class="font-display text-headline-md font-bold text-warm-white">${esc(q.prompt)}</h2>
          <div class="grid sm:grid-cols-2 gap-3.5">
            ${(q.options || []).map((opt, oi) => {
              const chosen = session.picked === oi;
              const isCorr = session.picked !== null && oi === q.correctIndex;
              const isWrong = session.picked !== null && chosen && oi !== q.correctIndex;
              const cls = isCorr ? 'border-electric-lime bg-electric-lime/20 ring-2 ring-electric-lime' : isWrong ? 'border-coral bg-coral/20 ring-2 ring-coral' : 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime';
              return `
                <button type="button" data-prac-opt="${oi}" ${session.picked !== null ? 'disabled' : ''} class="qa-opt-tile flex items-center gap-3 rounded-xl border p-4 text-left ${cls}">
                  <span class="qa-opt-badge-${oi % 4} flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono font-bold text-label-lg">${labels[oi] || oi + 1}</span>
                  <span class="text-body-lg font-medium text-warm-white flex-1">${esc(typeof opt === 'string' ? opt : opt.text)}</span>
                </button>
              `;
            }).join('')}
          </div>
          ${session.picked !== null ? `
            <div class="rounded-xl border ${session.picked === q.correctIndex ? 'border-electric-lime/40 bg-electric-lime/10' : 'border-coral/40 bg-coral/10'} p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div class="font-display font-bold ${session.picked === q.correctIndex ? 'text-electric-lime' : 'text-coral'}">${session.picked === q.correctIndex ? 'Correct!' : 'Not quite right'}</div>
                ${q.explanation ? `<p class="mt-1 text-body-md text-warm-white">${esc(q.explanation)}</p>` : ''}
              </div>
              <button type="button" id="prac-next-btn" class="rounded-xl bg-electric-lime px-5 py-2.5 font-display font-bold text-dark-on-primary">${session.idx + 1 >= session.questions.length ? 'View Summary' : 'Next Question →'}</button>
            </div>
          ` : ''}
        </div>
      `;
      mount.querySelectorAll('[data-prac-opt]').forEach((b) => {
        b.onclick = () => {
          const oi = Number(b.getAttribute('data-prac-opt'));
          session.picked = oi;
          const ok = oi === q.correctIndex;
          session.answers.push({ prompt: q.prompt, ok, picked: oi, correctIndex: q.correctIndex, options: q.options });
          sound.play(ok ? 'correct' : 'wrong', { forceRoomBypass: true });
          renderPlaying();
        };
      });
      mount.querySelector('#prac-next-btn')?.addEventListener('click', () => {
        if (session.idx + 1 >= session.questions.length) {
          sound.play('podium', { forceRoomBypass: true });
          renderSummary();
        } else {
          session.idx += 1;
          session.picked = null;
          renderPlaying();
        }
      });
    }

    function renderSummary() {
      const correct = session.answers.filter((a) => a.ok).length;
      const total = session.answers.length;
      const acc = total ? Math.round((correct / total) * 100) : 0;
      mount.innerHTML = `
        <div class="yf-pop-in rounded-xl border border-electric-lime/40 bg-dark-surface-container-low p-6 sm:p-8 space-y-6 text-center">
          <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">PRACTICE COMPLETE</span>
          <h2 class="font-display text-headline-lg font-bold text-warm-white">${correct} / ${total} Correct (${acc}%)</h2>
          <p class="text-body-md text-dark-on-surface-variant">Solo Practice is local training. Host a live multiplayer room to earn verified XP and leaderboard rankings.</p>
          <div class="text-left space-y-2.5 max-w-2xl mx-auto">
            ${session.answers.map((a, i) => `
              <div class="rounded-lg border ${a.ok ? 'border-electric-lime/30 bg-electric-lime/5' : 'border-coral/30 bg-coral/5'} p-3.5">
                <div class="font-semibold text-warm-white">Q${i + 1}. ${esc(a.prompt)}</div>
                <div class="mt-1 text-label-sm ${a.ok ? 'text-electric-lime' : 'text-coral'}">${a.ok ? '✓ Answered correctly' : `✕ Correct answer: ${esc(typeof a.options[a.correctIndex] === 'string' ? a.options[a.correctIndex] : a.options[a.correctIndex]?.text || '')}`}</div>
              </div>
            `).join('')}
          </div>
          <div class="flex flex-wrap justify-center gap-3 pt-2">
            <button type="button" id="prac-retry" class="rounded-xl bg-electric-lime px-6 py-2.5 font-display font-bold text-dark-on-primary">Practice Again</button>
            <button type="button" id="prac-pick" class="rounded-xl border border-dark-outline-variant px-5 py-2.5 font-semibold text-warm-white hover:border-electric-lime">Choose Another Quiz</button>
          </div>
        </div>
      `;
      mount.querySelector('#prac-retry').onclick = () => startSession(session.quiz);
      mount.querySelector('#prac-pick').onclick = () => renderSetup();
    }

    onAuthReady(({ user }) => load(user));
  }

  /* ── 3. COLLECTION & SHOP VAULT ── */
  const AVATAR_UNLOCK_RULES = {
    'dr-evelyn': { label: 'Level 2', check: (u) => (u?.level || 1) >= 2 },
    ren: { label: '1 Match Played', check: (u) => (u?.gamesPlayed || 0) >= 1 },
    freya: { label: '1 Match Won', check: (u) => (u?.gamesWon || 0) >= 1 },
    tariq: { label: 'Level 3', check: (u) => (u?.level || 1) >= 3 },
    ananya: { label: '3 Matches Played', check: (u) => (u?.gamesPlayed || 0) >= 3 },
    mateo: { label: 'Level 4', check: (u) => (u?.level || 1) >= 4 },
    jules: { label: '5 Matches Played', check: (u) => (u?.gamesPlayed || 0) >= 5 },
    aurelius: { label: '5 Matches Won', check: (u) => (u?.gamesWon || 0) >= 5 },
  };

  function isAvatarUnlocked(id, user) {
    const rule = AVATAR_UNLOCK_RULES[id];
    if (!rule) return true; // 4 starter avatars (kaelen, sora, dev, valeria)
    return rule.check(user);
  }

  function initCollection() {
    const mount = document.getElementById('collection-root');
    if (!mount) return;
    let cat = 'All';
    let user = null;

    function render() {
      const currentAvatar = user?.avatar || localStorage.getItem('qa_avatar') || 'kaelen';
      const unlockedCount = STITCH_AVATARS.filter((a) => isAvatarUnlocked(a.id, user)).length;
      const cats = ['All', 'Animals', 'Fantasy', 'Robots', 'Space', 'Adventure', 'Funny', 'Seasonal'];
      const filteredConcepts = ORIGINAL_CONCEPTS.filter((c) => cat === 'All' || c.category === cat);

      mount.innerHTML = `
        <section class="rounded-xl border border-electric-lime/30 bg-dark-surface-container-low p-6 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span class="rounded-full bg-electric-lime/15 px-2.5 py-0.5 text-[11px] font-bold text-electric-lime">PROGRESSION UNLOCKS · SAVED TO PROFILE</span>
              <h2 class="mt-2 font-display text-title-lg font-bold text-warm-white">Andzee Live Arena Avatars (${unlockedCount} / ${STITCH_AVATARS.length} Unlocked)</h2>
              <p class="text-label-sm text-dark-on-surface-variant">4 starter avatars are open immediately. Play live matches and level up to unlock the remaining 8.</p>
            </div>
            <div class="flex items-center gap-2 text-label-md text-dark-on-surface-variant">
              Equipped: <strong class="text-electric-lime">${esc(STITCH_AVATARS.find((a) => a.id === currentAvatar)?.name || currentAvatar)}</strong>
            </div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
            ${STITCH_AVATARS.map((a) => {
              const unlocked = isAvatarUnlocked(a.id, user);
              const eq = unlocked && a.id === currentAvatar;
              const rule = AVATAR_UNLOCK_RULES[a.id];
              return `
                <button type="button" ${unlocked ? `data-equip-av="${esc(a.id)}"` : 'disabled'} class="yf-card-interactive flex flex-col items-center gap-2 rounded-xl border p-4 text-center transition-all ${eq ? 'border-electric-lime bg-electric-lime/10 ring-1 ring-electric-lime' : unlocked ? 'border-dark-outline-variant bg-dark-surface-container hover:border-electric-lime' : 'border-dark-outline-variant/60 bg-dark-surface/60 opacity-60 cursor-not-allowed'}">
                  <div class="${unlocked ? '' : 'grayscale'}">${renderAvatarHtml(a.id, { size: 56, frame: eq ? 'lime' : 'neutral' })}</div>
                  <div class="font-display font-bold text-body-md text-warm-white">${esc(a.name)}</div>
                  <div class="text-[11px] text-dark-on-surface-variant">${esc(a.role)}</div>
                  ${unlocked
                    ? `<span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold ${eq ? 'bg-electric-lime text-dark-on-primary' : 'border border-dark-outline-variant text-dark-on-surface-variant'}">${eq ? 'EQUIPPED' : 'EQUIP'}</span>`
                    : `<span class="rounded-full border border-amber/35 bg-amber/10 px-2 py-0.5 text-[10px] font-semibold text-amber">🔒 ${esc(rule?.label || 'Locked')}</span>`
                  }
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span class="rounded-full border border-amber/40 bg-amber/10 px-2.5 py-0.5 text-[11px] font-bold text-amber">SHOP PREVIEW · COIN ECONOMY AWAITING BACKEND</span>
              <h2 class="mt-2 font-display text-title-lg font-bold text-warm-white">Original Character &amp; Cosmetic Roadmap</h2>
              <p class="text-body-md text-dark-on-surface-variant">Preview original Andzee characters by category. Purchasing and coin balances require backend economy support and are honestly locked from client manipulation.</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            ${cats.map((c) => `
              <button type="button" data-col-cat="${esc(c)}" class="rounded-full px-3.5 py-1.5 text-label-md font-semibold border transition-colors ${cat === c ? 'border-electric-lime bg-electric-lime/15 text-electric-lime' : 'border-dark-outline-variant bg-dark-surface text-dark-on-surface-variant hover:text-warm-white'}">${esc(c)}</button>
            `).join('')}
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${filteredConcepts.map((c) => `
              <article class="yf-card-interactive rounded-xl border border-dark-outline-variant bg-dark-surface-container p-5 space-y-3">
                <div class="flex items-center justify-between">
                  <span class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${RARITY_BADGE[c.rarity] || ''}">${esc(c.rarity)}</span>
                  <span class="text-[11px] text-dark-on-surface-variant">${esc(c.category)}</span>
                </div>
                <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10" style="background:${c.color}22;color:${c.color}">
                  <svg class="h-9 w-9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${c.glyph}" /></svg>
                </div>
                <div class="text-center">
                  <h3 class="font-display font-bold text-warm-white">${esc(c.name)}</h3>
                  <p class="mt-1 text-label-sm text-dark-on-surface-variant">${esc(c.desc)}</p>
                </div>
                <div class="pt-2 border-t border-dark-outline-variant text-center text-[11px] font-mono text-amber">Coming Soon · Backend Shop</div>
              </article>
            `).join('')}
          </div>
        </section>
      `;

      mount.querySelectorAll('[data-equip-av]').forEach((btn) => {
        btn.onclick = async () => {
          const avId = btn.getAttribute('data-equip-av');
          localStorage.setItem('qa_avatar', avId);
          if (!user) user = await ensureGuestSession({ avatar: avId });
          else await api('/api/auth/me', { method: 'PATCH', body: JSON.stringify({ avatar: avId }) });
          if (user) user.avatar = avId;
          sound.play('ui_confirm', { forceRoomBypass: true });
          toast('Avatar equipped and saved!', 'success');
          render();
        };
      });
      mount.querySelectorAll('[data-col-cat]').forEach((btn) => {
        btn.onclick = () => { cat = btn.getAttribute('data-col-cat'); render(); };
      });
    }

    onAuthReady(({ user: u }) => { user = u; render(); });
  }

  /* ── 4. SETTINGS PAGE ── */
  function initSettings() {
    const mount = document.getElementById('settings-root');
    if (!mount) return;
    let user = null;

    function render() {
      const s = sound.getSettings();
      const curTheme = theme.getTheme();
      const curApp = theme.getAppearance();
      const redMotion = theme.getReducedMotion();

      mount.innerHTML = `
        <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
          <h2 class="font-display text-title-lg font-bold text-warm-white">Appearance &amp; Theme</h2>
          <div class="space-y-2">
            <div class="text-label-md font-semibold text-dark-on-surface-variant">Display Mode</div>
            <div class="grid grid-cols-3 gap-2.5 max-w-md">
              ${['dark', 'light', 'system'].map((m) => `
                <button type="button" data-set-app="${m}" class="rounded-xl border py-2.5 text-label-lg font-bold capitalize transition-colors ${curApp === m ? 'border-electric-lime bg-electric-lime/15 text-electric-lime' : 'border-dark-outline-variant bg-dark-surface text-warm-white hover:border-electric-lime'}">${m}</button>
              `).join('')}
            </div>
          </div>
          <div class="space-y-2">
            <div class="text-label-md font-semibold text-dark-on-surface-variant">Color Palette</div>
            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              ${theme.THEMES.map((t) => `
                <button type="button" data-set-pal="${esc(t.id)}" class="flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${curTheme.id === t.id ? 'border-electric-lime bg-electric-lime/10' : 'border-dark-outline-variant bg-dark-surface hover:border-electric-lime'}">
                  <div>
                    <div class="font-semibold text-warm-white">${esc(t.name)}</div>
                    <div class="text-[11px] text-dark-on-surface-variant">${esc(t.desc)}</div>
                  </div>
                  <span class="flex gap-1 shrink-0">
                    <span class="h-4 w-4 rounded-full border border-white/25" style="background:${t.bg}"></span>
                    <span class="h-4 w-4 rounded-full border border-white/25" style="background:${t.accent}"></span>
                  </span>
                </button>
              `).join('')}
            </div>
          </div>
        </section>

        <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-5">
          <h2 class="font-display text-title-lg font-bold text-warm-white">Audio &amp; Accessibility</h2>
          <div class="grid sm:grid-cols-2 gap-5">
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface p-4 space-y-3">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-warm-white">Sound Effects (FX)</span>
                <button type="button" id="set-fx-toggle" class="rounded-full px-3 py-1 text-label-sm font-bold ${s.enabled ? 'bg-electric-lime text-dark-on-primary' : 'border border-coral/50 text-coral'}">${s.enabled ? 'ON' : 'OFF'}</button>
              </div>
              <input id="set-fx-vol" type="range" min="0" max="100" value="${Math.round(s.volume * 100)}" aria-label="Sound effects volume" class="w-full cursor-pointer" />
            </div>

            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface p-4 space-y-3">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-warm-white">Background Music (Ambient)</span>
                <button type="button" id="set-bgm-toggle" class="rounded-full px-3 py-1 text-label-sm font-bold ${s.musicEnabled ? 'bg-electric-lime text-dark-on-primary' : 'border border-dark-outline-variant text-dark-on-surface-variant'}">${s.musicEnabled ? 'ON' : 'OFF'}</button>
              </div>
              <input id="set-bgm-vol" type="range" min="0" max="100" value="${Math.round((s.musicVolume || 0.22) * 100)}" aria-label="Background music volume" class="w-full cursor-pointer" />
            </div>
          </div>

          <div class="flex items-center justify-between rounded-xl border border-dark-outline-variant bg-dark-surface p-4">
            <div>
              <div class="font-semibold text-warm-white">Reduced Motion</div>
              <div class="text-label-sm text-dark-on-surface-variant">Disable floating orbs, entrance slides, and hover elevation animations.</div>
            </div>
            <button type="button" id="set-motion-toggle" class="rounded-full px-3.5 py-1 text-label-sm font-bold ${redMotion ? 'bg-electric-lime text-dark-on-primary' : 'border border-dark-outline-variant text-dark-on-surface-variant'}">${redMotion ? 'REDUCED' : 'STANDARD'}</button>
          </div>
        </section>

        <section class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 space-y-4">
          <h2 class="font-display text-title-lg font-bold text-warm-white">Session &amp; Account</h2>
          <p class="text-body-md text-dark-on-surface-variant">${user ? `Signed in as <strong class="text-warm-white">${esc(user.nickname || user.name)}</strong> (${user.accountLinked ? 'Linked Account' : 'Guest Identity'}).` : 'No active session yet. Join any room or visit your Profile to create an instant guest identity.'}</p>
          <div class="flex flex-wrap gap-3">
            <a href="/profile" class="rounded-xl border border-dark-outline-variant px-4 py-2 text-label-lg font-semibold text-warm-white hover:border-electric-lime">Manage Profile &amp; Recovery</a>
            ${user ? `<button type="button" id="set-logout-btn" class="rounded-xl border border-coral/50 px-4 py-2 text-label-lg font-semibold text-coral hover:bg-coral/10">Sign Out</button>` : ''}
          </div>
        </section>
      `;

      mount.querySelectorAll('[data-set-app]').forEach((b) => {
        b.onclick = () => { theme.setAppearance(b.getAttribute('data-set-app')); render(); };
      });
      mount.querySelectorAll('[data-set-pal]').forEach((b) => {
        b.onclick = () => { theme.setTheme(b.getAttribute('data-set-pal')); render(); };
      });
      mount.querySelector('#set-fx-toggle').onclick = () => { sound.setEnabled(!sound.getSettings().enabled); render(); };
      mount.querySelector('#set-fx-vol').oninput = (e) => sound.setVolume(Number(e.target.value) / 100);
      mount.querySelector('#set-bgm-toggle').onclick = () => { sound.setMusicEnabled(!sound.getSettings().musicEnabled); render(); };
      mount.querySelector('#set-bgm-vol').oninput = (e) => sound.setMusicVolume(Number(e.target.value) / 100);
      mount.querySelector('#set-motion-toggle').onclick = () => { theme.setReducedMotion(!theme.getReducedMotion()); render(); };
      mount.querySelector('#set-logout-btn')?.addEventListener('click', async () => {
        await api('/api/auth/logout', { method: 'POST' });
        location.href = '/';
      });
    }

    onAuthReady(({ user: u }) => { user = u; render(); });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initDiscover();
    initPractice();
    initCollection();
    initSettings();
  });
})();
