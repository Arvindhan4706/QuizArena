(() => {
  'use strict';
  const { api, esc, safeUrl, renderAvatarHtml, MODE_META, toast, sound, soundCue, STITCH_AVATARS } = window.QA;

  function getRoomCodeFromUrl() {
    const parts = location.pathname.replace(/\/+$/, '').split('/');
    const fromPath = parts[1] === 'room' && parts[2] ? decodeURIComponent(parts[2]) : '';
    const fromQuery = new URLSearchParams(location.search).get('code') || '';
    return String(fromPath || fromQuery).trim().toUpperCase();
  }

  function spawnConfetti() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#C7F36B', '#FF786B', '#F4B84A', '#8BA9D9', '#F7F7F2'];
    for (let i = 0; i < 36; i++) {
      const el = document.createElement('div');
      el.className = 'confetti-piece';
      el.style.left = `${Math.random() * 100}vw`;
      el.style.background = colors[i % colors.length];
      el.style.animationDelay = `${Math.random() * 0.9}s`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 5000);
    }
  }

  function spawnFloatingEmote(emoji, sender) {
    const el = document.createElement('div');
    el.className = 'floating-emote flex items-center gap-1 rounded-full bg-dark-surface-container/90 px-3 py-1 text-base border border-dark-outline-variant shadow-lg';
    el.style.left = `${12 + Math.random() * 72}vw`;
    el.innerHTML = `<span>${esc(emoji)}</span><span class="text-xs font-semibold text-warm-white">${esc(sender)}</span>`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2300);
  }

  function initRoom() {
    const mount = document.getElementById('room-root');
    if (!mount) return;

    const code = getRoomCodeFromUrl();
    const spectateRequested = new URLSearchParams(location.search).get('spectate') === '1';

    if (!code || !/^[A-HJ-NP-Z2-9]{6}$/i.test(code)) {
      mount.innerHTML = `
        <div class="mx-auto max-w-lg rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-8 text-center">
          <span class="material-symbols-outlined text-4xl text-coral">error</span>
          <h1 class="mt-3 font-display text-headline-md font-bold text-warm-white">Invalid Room Code</h1>
          <p class="mt-2 text-body-md text-dark-on-surface-variant">Room codes are 6 characters (e.g., ABC234). Check the link and try again.</p>
          <a href="/join" class="mt-6 inline-block rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Enter a Room PIN</a>
        </div>
      `;
      return;
    }

    const hostToken = (() => { try { return sessionStorage.getItem(`qa_host_${code}`) || ''; } catch { return ''; } })();
    let playerCreds = null;
    try {
      const rawP = sessionStorage.getItem(`qa_player_${code}`);
      if (rawP) playerCreds = JSON.parse(rawP);
    } catch { }

    let role = spectateRequested ? 'spectator' : hostToken ? 'host' : playerCreds ? 'player' : 'unjoined';
    let roomState = null;
    let clockOffsetMs = 0;
    let selectedAnswerIdx = null;
    let lastQuestionId = null;
    let eliminatedOptions = new Set();
    let doubleActive = false;
    let powerupUsed = false;
    let revealedHints = [];
    let chatMessages = [];
    let lastStatus = '';
    let wasEliminated = false;
    let podiumCelebrated = false;
    let lastTickSec = null;
    let roomClosedState = false;
    let renameOpen = false;
    let timerInterval = null;
    let pingInterval = null;
    let connectionPingMs = null;
    const personalizedQuestions = {};

    sound?.setActiveRoom?.(code);

    if (typeof window.io !== 'function') {
      mount.innerHTML = `<div class="mx-auto max-w-lg rounded-xl border border-coral/40 bg-dark-surface-container-low p-8 text-center"><h1 class="font-display text-title-lg font-bold text-coral">Realtime Engine Unavailable</h1><p class="mt-2 text-body-md text-dark-on-surface-variant">Socket.IO client script failed to load. Refresh the page to retry.</p></div>`;
      return;
    }

    const socket = window.io({ transports: ['websocket', 'polling'], reconnectionAttempts: 12 });

    function updateCountdownDisplay() {
      const el = document.getElementById('qa-timer-val');
      const bar = document.getElementById('qa-timer-bar');
      if (!el || !roomState?.currentQuestion?.deadlineAt) return;
      if (roomState.status === 'paused') {
        el.textContent = 'PAUSED';
        return;
      }
      if (roomState.status !== 'active' || roomClosedState) return;
      const serverNowEst = Date.now() + clockOffsetMs;
      const remMs = Math.max(0, roomState.currentQuestion.deadlineAt - serverNowEst);
      const secs = Math.ceil(remMs / 1000);
      el.textContent = `${secs}s`;
      if (secs >= 1 && secs <= 5 && secs !== lastTickSec) {
        lastTickSec = secs;
        soundCue(secs <= 3 ? 'final_tick' : 'tick', {
          roomCode: code,
          dedupeKey: `tick:${code}:${lastQuestionId || roomState.questionIndex}:${secs}`,
          cooldownMs: 900,
        });
      }
      if (bar && roomState.currentQuestion.durationMs) {
        const pct = Math.max(0, Math.min(100, (remMs / roomState.currentQuestion.durationMs) * 100));
        bar.style.width = `${pct}%`;
      }
    }

    function connectToRoom() {
      if (role === 'host' && hostToken) {
        socket.emit('host:reconnect', { code, token: hostToken }, (ack) => {
          if (!ack?.ok) {
            // Host token expired or invalid — fallback to unjoined screen with message
            toast(ack?.error || 'Host session expired.', 'error');
            
            role = 'unjoined';
            renderPreJoin(ack?.error);
            return;
          }
          onStateUpdate(ack.state);
        });
      } else if (role === 'spectator') {
        socket.emit('room:spectate', { code }, (ack) => {
          if (!ack?.ok) return renderRoomError(ack?.error || 'Room not found.');
          onStateUpdate(ack.state);
        });
      } else if (role === 'player' && playerCreds) {
        socket.emit('player:join', {
          code,
          nickname: playerCreds.nickname,
          avatar: playerCreds.avatar || 'kaelen',
          token: playerCreds.token,
        }, (ack) => {
          if (!ack?.ok) {
            
            role = 'unjoined';
            renderPreJoin(ack?.error);
            return;
          }
          playerCreds = {
            ...playerCreds,
            token: ack.token || playerCreds.token,
            participantId: ack.participantId || playerCreds.participantId,
            nickname: ack.nickname || playerCreds.nickname,
          };
          /* room token localStorage disabled */
          if (ack.ownAnswer !== undefined && ack.ownAnswer !== null) {
            selectedAnswerIdx = ack.ownAnswer.answerIndex;
          }
          onStateUpdate(ack.state);
        });
      } else {
        renderPreJoin();
      }
    }

    function renderRoomError(msg) {
      mount.innerHTML = `
        <div class="mx-auto max-w-lg rounded-xl border border-coral/40 bg-dark-surface-container-low p-8 text-center">
          <span class="material-symbols-outlined text-4xl text-coral">wifi_off</span>
          <h1 class="mt-3 font-display text-headline-md font-bold text-warm-white">Could Not Enter Room ${esc(code)}</h1>
          <p class="mt-2 text-body-md text-dark-on-surface-variant">${esc(msg)}</p>
          <div class="mt-6 flex justify-center gap-3">
            <a href="/join" class="rounded-lg bg-electric-lime px-5 py-2.5 font-bold text-dark-on-primary">Try Another PIN</a>
            <a href="/host" class="rounded-lg border border-dark-outline-variant px-5 py-2.5 font-semibold text-warm-white">Host New Room</a>
          </div>
        </div>
      `;
    }

    function renderPreJoin(errMsg = '') {
      const stUser = window.QA?.getState?.().user;
      let chosenAvatar = stUser?.avatar || null || 'kaelen';
      const defaultNick = stUser?.nickname || stUser?.name || '';
      mount.innerHTML = `
        <div class="mx-auto max-w-xl rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6 sm:p-8 shadow-xl">
          <div class="flex items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
            <div>
              <span class="rounded-full bg-electric-lime/15 px-3 py-1 font-mono text-label-sm font-bold text-electric-lime">ROOM ${esc(code)}</span>
              <h1 class="mt-2 font-display text-headline-md font-bold text-warm-white">Enter Arena as Player</h1>
            </div>
            <a href="/room/${esc(code)}?spectate=1" class="rounded-lg border border-dark-outline-variant px-3 py-2 text-label-md font-semibold text-dark-on-surface-variant hover:text-warm-white">Watch Live</a>
          </div>
          ${errMsg ? `<div class="mt-4 rounded-lg border border-coral/40 bg-[#2A1415] px-4 py-3 text-body-md text-[#FFDAD6]">${esc(errMsg)}</div>` : ''}
          <form id="inline-join-form" class="mt-5 space-y-4">
            <div>
              <label for="ij-nick" class="block text-label-lg font-semibold text-warm-white">Your Nickname</label>
              <input id="ij-nick" name="nickname" required minlength="2" maxlength="20" value="${esc(defaultNick)}" placeholder="e.g., NovaStriker" class="mt-1.5 w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container px-4 py-3 text-body-lg text-warm-white focus:border-electric-lime" />
            </div>
            <div>
              <span class="block text-label-lg font-semibold text-warm-white mb-2">Pick Your Avatar</span>
              <div id="ij-av-grid" class="grid grid-cols-4 sm:grid-cols-6 gap-2">
                ${STITCH_AVATARS.map((a) => `
                  <button type="button" data-av="${esc(a.id)}" class="flex flex-col items-center gap-1 rounded-lg border p-2 transition-all ${chosenAvatar === a.id ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}">
                    ${renderAvatarHtml(a.id, { size: 36, frame: chosenAvatar === a.id ? 'lime' : 'neutral' })}
                    <span class="text-[11px] truncate w-full text-center text-warm-white">${esc(a.name)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
            <button type="submit" id="ij-btn" class="w-full rounded-lg bg-electric-lime py-3 font-display text-title-md font-bold text-dark-on-primary hover:bg-dark-on-primary-container">Join Room ${esc(code)}</button>
          </form>
        </div>
      `;
      mount.querySelectorAll('[data-av]').forEach((b) => {
        b.onclick = () => {
          chosenAvatar = b.getAttribute('data-av');
          
          mount.querySelectorAll('[data-av]').forEach((x) => {
            const active = x.getAttribute('data-av') === chosenAvatar;
            x.className = `flex flex-col items-center gap-1 rounded-lg border p-2 transition-all ${active ? 'border-electric-lime bg-electric-lime/15' : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline'}`;
          });
        };
      });
      mount.querySelector('#inline-join-form').onsubmit = async (e) => {
        e.preventDefault();
        const nick = e.target.nickname.value.trim();
        const btn = mount.querySelector('#ij-btn');
        btn.disabled = true;
        btn.textContent = 'Joining...';
        const hadUser = Boolean(window.QA?.getState?.().user);
        if (window.QA?.ensureGuestSession) {
          await window.QA.ensureGuestSession({ nickname: nick, avatar: chosenAvatar });
        }
        const emitJoin = () => {
          socket.emit('player:join', { code, nickname: nick, avatar: chosenAvatar }, (ack) => {
            if (!ack?.ok) {
              toast(ack?.error || 'Could not join room.', 'error');
              btn.disabled = false;
              btn.textContent = `Join Room ${code}`;
              return;
            }
            playerCreds = { token: ack.token, participantId: ack.participantId, nickname: ack.nickname || nick, avatar: chosenAvatar };
            /* room token localStorage disabled */
            role = 'player';
            onStateUpdate(ack.state);
          });
        };
        if (!hadUser && window.QA?.getState?.().user && socket.connected) {
          socket.disconnect();
          socket.once('connect', emitJoin);
          socket.connect();
        } else {
          emitJoin();
        }
      };
    }

    function onStateUpdate(state) {
      if (!state || roomClosedState) return;
      const prevStatus = lastStatus;
      const prevQId = lastQuestionId;
      roomState = state;
      if (state.serverNow) {
        clockOffsetMs = state.serverNow - Date.now();
      }
      const qId = state.currentQuestion?.id || null;
      const me = findMe();
      if (qId !== prevQId) {
        lastQuestionId = qId;
        lastTickSec = null;
        selectedAnswerIdx = null;
        eliminatedOptions = new Set();
        doubleActive = false;
        revealedHints = [];
        if (state.status === 'active') {
          if (prevStatus === 'lobby' && state.questionIndex === 0) {
            soundCue('game_start', { roomCode: code, dedupeKey: `start:${code}:${state.matchRound || 1}`, cooldownMs: 2500 });
          } else {
            soundCue('go', { roomCode: code, dedupeKey: `go:${code}:${qId}`, cooldownMs: 1200 });
          }
        }
      }
      if (role === 'player' && me?.eliminated && !wasEliminated) {
        wasEliminated = true;
        soundCue('eliminated', { roomCode: code, dedupeKey: `elim:${code}:${qId}`, cooldownMs: 4000 });
      }
      if (state.status === 'results' && prevStatus !== 'results') {
        if (role === 'player' && me && me.lastCorrect !== undefined && (selectedAnswerIdx !== null || me.answered)) {
          if (!me.eliminated) {
            soundCue(me.lastCorrect ? 'correct' : 'wrong', { roomCode: code, dedupeKey: `res:${code}:${qId}`, cooldownMs: 4000 });
          }
        } else {
          soundCue('timer_end', { roomCode: code, dedupeKey: `tend:${code}:${qId}`, cooldownMs: 4000 });
        }
      }
      if (state.status === 'completed' && !podiumCelebrated) {
        podiumCelebrated = true;
        const isFirstPlace = role === 'player' && state.players?.[0]?.id === playerCreds?.participantId;
        soundCue(isFirstPlace ? 'winner' : 'podium', { roomCode: code, dedupeKey: `podium:${code}:${state.matchRound || 1}`, cooldownMs: 5000 });
        spawnConfetti();
      }
      if (state.status === 'lobby') {
        podiumCelebrated = false;
        powerupUsed = false;
        wasEliminated = false;
        lastTickSec = null;
        for (const k of Object.keys(personalizedQuestions)) delete personalizedQuestions[k];
      }
      lastStatus = state.status;
      renderRoom();
    }

    function findMe() {
      if (!roomState || role !== 'player' || !playerCreds) return null;
      return roomState.players.find((p) => p.id === playerCreds.participantId || p.nickname === playerCreds.nickname) || null;
    }

    function renderChatAndReportShell(mainHtml) {
      const isHost = role === 'host';
      const hostInfo = roomState.host || {
        id: 'host',
        nickname: roomState.hostName || 'Host',
        avatar: 'dr-evelyn',
        connectionState: roomState.hostDisconnected ? 'reconnecting' : 'online',
      };
      const totalParticipants = roomState.participantCount ?? (1 + (roomState.playerCount || 0));
      const myName = role === 'host' ? hostInfo.nickname : (findMe()?.nickname || playerCreds?.nickname || '');
      const connPill = (stateStr, isBot = false) => {
        if (isBot) return '<span class="rounded bg-dark-surface px-1.5 py-0.5 text-[10px] font-mono text-muted-blue">BOT</span>';
        if (stateStr === 'reconnecting') return '<span class="rounded bg-amber/15 px-1.5 py-0.5 text-[10px] font-mono text-amber">Reconnecting</span>';
        return '<span class="rounded bg-electric-lime/15 px-1.5 py-0.5 text-[10px] font-mono text-electric-lime">Online</span>';
      };

      return `
        <div class="room-workspace grid lg:grid-cols-[1fr_340px] gap-6 items-start">
          <div class="space-y-5 min-w-0">${mainHtml}</div>
          <aside class="space-y-4">
            <div class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4">
              <div class="flex items-center justify-between border-b border-dark-outline-variant pb-3">
                <h2 class="font-display text-title-md font-semibold text-warm-white">Arena Emotes &amp; Chat</h2>
                <span class="font-mono text-label-sm text-electric-lime">${esc(roomState.code)}</span>
              </div>
              <div class="mt-3 flex flex-wrap gap-1.5">
                ${['🔥', '⚡', '👏', '🤯', '😂', '🎯', '🏆', '💀'].map((em) => `
                  <button type="button" data-send-emote="${em}" ${role === 'spectator' ? 'disabled' : ''} class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1.5 text-lg hover:border-electric-lime disabled:opacity-40">${em}</button>
                `).join('')}
              </div>
              <div id="qa-chat-feed" class="mt-3 h-44 overflow-y-auto space-y-2 rounded-lg border border-dark-outline-variant bg-dark-surface p-3 text-body-md">
                ${chatMessages.length === 0 ? '<p class="text-label-sm text-dark-on-surface-variant">No chat messages yet. Say hello!</p>' : chatMessages.map((m) => `
                  <div class="leading-snug">
                    <span class="font-semibold ${m.isHost ? 'text-electric-lime' : 'text-amber'}">${esc(m.senderName)}:</span>
                    <span class="text-warm-white">${esc(m.text)}</span>
                  </div>
                `).join('')}
              </div>
              ${role !== 'spectator' ? `
                <form id="qa-chat-form" class="mt-2.5 flex gap-2">
                  <input type="text" name="text" maxlength="140" placeholder="Quick message..." class="min-w-0 flex-1 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-body-md text-warm-white" />
                  <button type="submit" class="rounded-lg bg-electric-lime px-3 py-2 text-label-md font-bold text-dark-on-primary">Send</button>
                </form>
              ` : '<p class="mt-2 text-label-sm text-dark-on-surface-variant">Spectator mode (read-only).</p>'}
            </div>

            <div id="qa-roster-card" class="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div id="qa-roster-count" class="text-label-md font-bold text-warm-white">${roomState.playerCount} ${roomState.playerCount === 1 ? 'Player' : 'Players'} in Room <span class="font-mono text-dark-on-surface-variant text-[11px]">(${totalParticipants} total)</span></div>
                  <div class="text-[11px] text-dark-on-surface-variant">
                    Players (${roomState.playerCount}/${roomState.maxPlayers}) · ${roomState.spectatorCount || 0} watching
                  </div>
                </div>
                ${(role === 'player' || role === 'host') && !roomClosedState ? `<button type="button" id="qa-rename-toggle" class="shrink-0 rounded-md border border-dark-outline-variant px-2 py-1 text-[11px] font-semibold text-electric-lime hover:border-electric-lime">${renameOpen ? 'Cancel' : 'Edit Name'}</button>` : ''}
              </div>
              ${renameOpen && (role === 'player' || role === 'host') ? `
                <form id="qa-rename-form" class="mt-2.5 flex gap-1.5">
                  <input id="qa-rename-input" type="text" minlength="2" maxlength="20" required value="${esc(myName)}" placeholder="New display name" class="min-w-0 flex-1 rounded-lg border border-electric-lime/50 bg-dark-surface px-2.5 py-1.5 text-body-md text-warm-white" />
                  <button type="submit" id="qa-rename-save" class="rounded-lg bg-electric-lime px-3 py-1.5 text-label-sm font-bold text-dark-on-primary">Save</button>
                </form>
              ` : ''}
              ${role === 'spectator' ? `
                <div class="mt-2 rounded-lg border border-muted-blue/30 bg-muted-blue/10 px-3 py-1.5 text-[11px] font-semibold text-muted-blue flex items-center justify-between">
                  <span>Live Spectator</span>
                  <span class="rounded bg-muted-blue/25 px-1.5 py-0.5 text-[10px] font-bold">YOU · SPECTATOR</span>
                </div>
              ` : ''}
              <div id="qa-roster-list" class="mt-3 max-h-64 overflow-y-auto space-y-2">
                <div data-roster-id="host" data-roster-role="host" class="flex items-center justify-between gap-2 rounded-lg border border-electric-lime/40 bg-electric-lime/5 px-3 py-2">
                  <div class="flex items-center gap-2 min-w-0">
                    ${renderAvatarHtml(hostInfo.avatar || 'dr-evelyn', { size: 28, frame: 'lime' })}
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="truncate text-body-md font-semibold text-warm-white">${esc(hostInfo.nickname)}</span>
                        <span class="rounded bg-electric-lime/20 border border-electric-lime/40 px-1.5 py-0.5 text-[10px] font-bold text-electric-lime">HOST</span>
                        ${isHost ? '<span class="rounded bg-amber/20 border border-amber/40 px-1.5 py-0.5 text-[10px] font-bold text-amber">YOU</span>' : ''}
                      </div>
                      <div class="mt-0.5 flex items-center gap-1.5">${connPill(hostInfo.connectionState || (roomState.hostDisconnected ? 'reconnecting' : 'online'))}</div>
                    </div>
                  </div>
                </div>
                ${roomState.players.map((p, idx) => {
                  const isMe = role === 'player' && playerCreds?.participantId === p.id;
                  const connState = p.connectionState || (p.disconnected ? 'reconnecting' : 'online');
                  return `
                    <div data-roster-id="${esc(p.id)}" data-roster-role="player" class="flex items-center justify-between gap-2 rounded-lg border ${isMe ? 'border-amber/50 bg-amber/5' : 'border-dark-outline-variant bg-dark-surface-container'} px-3 py-2">
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="font-mono text-label-sm text-dark-on-surface-variant w-5">#${idx + 1}</span>
                        ${renderAvatarHtml(p.avatar, { size: 28, frame: p.teamId === 'crimson' || p.teamId === 'red' ? 'coral' : p.teamId === 'azure' || p.teamId === 'blue' ? 'blue' : isMe ? 'amber' : 'lime' })}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="truncate text-body-md font-semibold text-warm-white">${esc(p.nickname)}</span>
                            ${isMe ? '<span class="rounded bg-amber/20 border border-amber/40 px-1.5 py-0.5 text-[10px] font-bold text-amber">YOU</span>' : ''}
                            ${p.ready && roomState.status === 'lobby' ? '<span class="text-[11px] text-electric-lime font-bold">✓</span>' : ''}
                          </div>
                          <div class="mt-0.5 flex items-center gap-1.5 flex-wrap text-[11px] text-dark-on-surface-variant">
                            <span>${p.score} pts</span>
                            ${p.teamId ? `<span>· ${esc(p.teamId.toUpperCase())}</span>` : ''}
                            ${typeof p.lives === 'number' ? `<span>· ${'❤️'.repeat(Math.max(0, p.lives)) || '💀'}</span>` : ''}
                            ${p.streak > 1 ? `<span>· 🔥${p.streak}</span>` : ''}
                            ${connPill(connState, p.isBot)}
                          </div>
                        </div>
                      </div>
                      ${isHost ? `
                        <div class="flex items-center gap-1">
                          <button type="button" data-mute-p="${esc(p.id)}" title="Mute chat" class="rounded p-1 text-xs text-dark-on-surface-variant hover:text-amber">🔇</button>
                          <button type="button" data-kick-p="${esc(p.id)}" title="Kick player" class="rounded p-1 text-xs text-dark-on-surface-variant hover:text-coral">✕</button>
                        </div>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
              <button type="button" id="qa-report-room-btn" class="mt-3 w-full rounded-lg border border-dark-outline-variant py-1.5 text-label-sm text-dark-on-surface-variant hover:border-coral hover:text-coral">Report Room / Fair-Play Issue</button>
              ${roomState.playersTruncated ? `<button type="button" id="qa-view-all-players-btn" class="mt-2 w-full rounded-lg border border-electric-lime/40 py-1.5 text-label-sm font-semibold text-electric-lime hover:bg-electric-lime/10">Browse All ${roomState.playerCount} Players</button><div id="qa-players-page-box" class="hidden mt-2 space-y-1.5 text-label-sm"></div>` : ''}
            </div>
          </aside>
        </div>
      `;
    }

    function renderLobby() {
      const m = MODE_META[roomState.mode] || MODE_META.speed;
      const isHost = role === 'host';
      const me = findMe();
      const joinLink = `${location.origin}/join?code=${encodeURIComponent(roomState.code)}`;

      const ac = roomState.antiCheat || { mode: 'standard', settingsLocked: false, roomLocked: false };
      const connLabel = connectionPingMs === null ? 'Connected' : connectionPingMs < 80 ? `Good (${connectionPingMs}ms)` : connectionPingMs < 200 ? `Fair (${connectionPingMs}ms)` : `High Latency (${connectionPingMs}ms)`;
      const connColor = connectionPingMs === null || connectionPingMs < 80 ? 'text-electric-lime' : connectionPingMs < 200 ? 'text-amber' : 'text-coral';

      const main = `
        <div class="rounded-xl border border-electric-lime/40 bg-dark-surface-container-low p-6 sm:p-8 shadow-xl">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">${esc(m.name)}</span>
                <span class="rounded-full border border-dark-outline-variant px-3 py-1 text-label-sm text-dark-on-surface-variant">Host: ${esc(roomState.hostName)}</span>
                <span class="rounded-full border border-electric-lime/40 px-3 py-1 text-label-sm font-semibold text-electric-lime capitalize">Anti-Cheat: ${esc(ac.mode)}${ac.settingsLocked ? ' (Locked)' : ''}</span>
                <span id="qa-conn-badge" class="rounded-full border border-dark-outline-variant px-3 py-1 text-label-sm font-mono ${connColor}">${esc(connLabel)}</span>
                ${ac.roomLocked ? '<span class="rounded-full border border-amber/50 bg-amber/10 px-3 py-1 text-label-sm font-bold text-amber">Lobby Locked</span>' : ''}
              </div>
              <h1 class="mt-3 font-display text-display-lg-mobile sm:text-headline-lg font-bold text-warm-white">${esc(roomState.quizTitle)}</h1>
              <p class="mt-1 text-body-md text-dark-on-surface-variant">${roomState.totalQuestions} questions · Authoritative real-time arena${ac.randomizeOptions ? ' · Randomized answer order' : ''}</p>
            </div>
            <div class="rounded-xl border border-electric-lime/50 bg-dark-surface px-5 py-3 text-center">
              <div class="text-label-sm uppercase tracking-wider text-dark-on-surface-variant">Game PIN</div>
              <div class="font-mono text-mono-lg font-bold tracking-widest text-electric-lime">${esc(roomState.code)}</div>
              <div class="mt-1.5 flex items-center justify-center gap-3 text-label-sm">
                <button type="button" id="copy-code-btn" class="underline text-electric-lime hover:text-warm-white">Copy PIN</button>
                <span class="text-dark-outline">·</span>
                <button type="button" id="copy-pin-btn" class="underline text-dark-on-surface-variant hover:text-warm-white">Copy link</button>
              </div>
            </div>
          </div>

          <div class="mt-6 flex flex-wrap items-center gap-3">
            ${isHost ? `
              <button type="button" id="host-start-btn" class="rounded-lg bg-electric-lime px-6 py-3 font-display text-title-md font-bold text-dark-on-primary hover:bg-dark-on-primary-container" ${roomState.playerCount === 0 ? 'disabled title="Wait for at least one real-time player to join"' : ''}>
                Start Match (${roomState.playerCount} ready)
              </button>
              <button type="button" id="host-lock-btn" class="rounded-lg border px-4 py-3 text-label-lg font-semibold ${ac.roomLocked ? 'border-amber bg-amber/15 text-amber' : 'border-dark-outline-variant bg-dark-surface-container text-warm-white hover:border-amber'}">
                ${ac.roomLocked ? 'Unlock Lobby' : 'Lock Lobby'}
              </button>
              <button type="button" id="host-smartboard-btn" class="rounded-lg border px-4 py-3 text-label-lg font-semibold ${roomState.smartBoardMode ? 'border-electric-lime bg-electric-lime/15 text-electric-lime' : 'border-dark-outline-variant bg-dark-surface-container text-warm-white hover:border-electric-lime'}" title="Host displays question on classroom Smart Board; students only see A/B/C/D options">
                📺 Smart Board: ${roomState.smartBoardMode ? 'ON' : 'OFF'}
              </button>
              ${!ac.settingsLocked ? `
                <select id="lobby-ac-select" aria-label="Anti-cheat mode" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-3 text-label-lg font-semibold text-warm-white">
                  <option value="standard" ${ac.mode === 'standard' ? 'selected' : ''}>Anti-Cheat: Standard</option>
                  <option value="strict" ${ac.mode === 'strict' ? 'selected' : ''}>Anti-Cheat: Strict</option>
                  <option value="tournament" ${ac.mode === 'tournament' ? 'selected' : ''}>Anti-Cheat: Tournament (Locks)</option>
                </select>
              ` : ''}
              <button type="button" id="host-close-btn" class="rounded-lg border border-coral/50 px-4 py-3 text-label-lg font-semibold text-coral hover:bg-coral/10">Close Room</button>
            ` : role === 'player' ? `
              <button type="button" id="player-ready-btn" class="rounded-lg ${me?.ready ? 'border border-electric-lime bg-electric-lime/15 text-electric-lime' : 'bg-electric-lime text-dark-on-primary'} px-6 py-3 font-display text-title-md font-bold">
                ${me?.ready ? 'Ready for Launch ✓' : 'Mark Ready'}
              </button>
              <button type="button" id="player-leave-btn" class="rounded-lg border border-dark-outline-variant px-4 py-3 text-label-lg font-semibold text-dark-on-surface-variant hover:border-coral hover:text-coral">Leave Room</button>
              ${me?.teamId ? `<span class="rounded-lg border border-dark-outline-variant px-4 py-3 font-display font-bold uppercase ${me.teamId === 'crimson' || me.teamId === 'red' ? 'text-coral border-coral/40' : 'text-muted-blue border-muted-blue/40'}">Team ${esc(me.teamName || me.teamId)}</span>` : ''}
              <span class="text-body-md text-dark-on-surface-variant">Waiting for ${esc(roomState.hostName)} to start the match...</span>
            ` : `
              <span class="rounded-lg border border-muted-blue/40 bg-muted-blue/10 px-4 py-2 text-label-lg font-semibold text-muted-blue">Spectating Lobby</span>
            `}
            <div class="ml-auto flex items-center gap-2">
              <button type="button" id="qa-bgm-toggle-btn" class="inline-flex items-center gap-1 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-label-sm font-semibold text-dark-on-surface-variant hover:border-electric-lime hover:text-warm-white" title="Toggle lobby background music">
                <span class="material-symbols-outlined text-[16px]">${sound?.isMusicEnabled?.() ? 'music_note' : 'music_off'}</span>
                <span>${sound?.isMusicEnabled?.() ? 'Music On' : 'Music Off'}</span>
              </button>
              <button type="button" id="qa-fullscreen-btn" class="inline-flex items-center gap-1 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-label-sm font-semibold text-dark-on-surface-variant hover:border-electric-lime hover:text-warm-white" title="Toggle Fullscreen">
                <span class="material-symbols-outlined text-[16px]">${document.fullscreenElement ? 'fullscreen_exit' : 'fullscreen'}</span>
              </button>
            </div>
          </div>

          <div class="mt-6">
            <h2 class="text-label-lg font-semibold text-warm-white mb-3">Connected Participants (${roomState.participantCount ?? (1 + roomState.playerCount)} in Room)</h2>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              <div class="flex items-center gap-2.5 rounded-lg border border-electric-lime/40 bg-electric-lime/5 p-3">
                ${renderAvatarHtml(roomState.host?.avatar || 'dr-evelyn', { size: 36, frame: 'lime' })}
                <div class="min-w-0">
                  <div class="flex items-center gap-1 flex-wrap">
                    <span class="truncate font-semibold text-body-md text-warm-white">${esc(roomState.host?.nickname || roomState.hostName)}</span>
                    <span class="rounded bg-electric-lime/20 px-1 py-0.5 text-[10px] font-bold text-electric-lime">HOST</span>
                    ${isHost ? '<span class="rounded bg-amber/20 px-1 py-0.5 text-[10px] font-bold text-amber">YOU</span>' : ''}
                  </div>
                  <div class="text-[11px] ${roomState.hostDisconnected ? 'text-amber' : 'text-electric-lime'}">${roomState.hostDisconnected ? 'Reconnecting' : 'Online'}</div>
                </div>
              </div>
              ${roomState.players.map((p) => {
                const isMe = role === 'player' && playerCreds?.participantId === p.id;
                return `
                  <div class="flex items-center gap-2.5 rounded-lg border ${isMe ? 'border-amber/50 bg-amber/5' : 'border-dark-outline-variant bg-dark-surface-container'} p-3">
                    ${renderAvatarHtml(p.avatar, { size: 36, frame: p.teamId === 'crimson' || p.teamId === 'red' ? 'coral' : p.teamId === 'azure' || p.teamId === 'blue' ? 'blue' : isMe ? 'amber' : 'lime' })}
                    <div class="min-w-0">
                      <div class="flex items-center gap-1 flex-wrap">
                        <span class="truncate font-semibold text-body-md text-warm-white">${esc(p.nickname)}</span>
                        ${isMe ? '<span class="rounded bg-amber/20 px-1 py-0.5 text-[10px] font-bold text-amber">YOU</span>' : ''}
                      </div>
                      <div class="text-[11px] ${p.ready ? 'text-electric-lime' : p.disconnected ? 'text-amber' : 'text-dark-on-surface-variant'}">${p.ready ? 'Ready' : p.disconnected ? 'Reconnecting' : 'In lobby'}</div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
            ${roomState.playerCount === 0 ? `
              <div class="mt-3 rounded-lg border border-dashed border-dark-outline-variant p-6 text-center text-body-md text-dark-on-surface-variant">
                Waiting for real-time players. Share PIN <strong class="font-mono text-electric-lime">${esc(roomState.code)}</strong> to join!
              </div>
            ` : ''}
          </div>
        </div>
      `;

      mount.innerHTML = renderChatAndReportShell(main);
      const copyCodeBtn = mount.querySelector('#copy-code-btn');
      if (copyCodeBtn) {
        copyCodeBtn.onclick = async () => {
          await navigator.clipboard?.writeText(roomState.code).catch(() => { });
          toast(`Copied room PIN ${roomState.code}`, 'success');
        };
      }
      const copyBtn = mount.querySelector('#copy-pin-btn');
      if (copyBtn) {
        copyBtn.onclick = async () => {
          await navigator.clipboard?.writeText(joinLink).catch(() => { });
          toast(`Copied invite link for PIN ${roomState.code}`, 'success');
        };
      }
      const bgmBtn = mount.querySelector('#qa-bgm-toggle-btn');
      if (bgmBtn) {
        bgmBtn.onclick = () => {
          const next = !sound?.isMusicEnabled?.();
          sound?.setMusicEnabled?.(next);
          renderRoom();
        };
      }
      const fsBtn = mount.querySelector('#qa-fullscreen-btn');
      if (fsBtn) {
        fsBtn.onclick = () => {
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
          else document.documentElement.requestFullscreen?.().catch(() => {});
        };
      }
      const startBtn = mount.querySelector('#host-start-btn');
      if (startBtn) startBtn.onclick = () => socket.emit('game:start', { code }, (a) => !a?.ok && toast(a?.error, 'error'));
      const botBtn = mount.querySelector('#host-bot-btn');
      if (botBtn) botBtn.onclick = () => socket.emit('host:add_bot', { code }, (a) => !a?.ok ? toast(a?.error, 'error') : soundCue('host_action', { roomCode: code }));
      const lockBtn = mount.querySelector('#host-lock-btn');
      if (lockBtn) lockBtn.onclick = () => socket.emit('room:lock', { code, locked: !ac.roomLocked }, (a) => {
        if (!a?.ok) return toast(a?.error, 'error');
        soundCue('host_action', { roomCode: code });
        toast(a.locked ? 'Lobby locked' : 'Lobby unlocked', 'info');
      });
      const sbBtn = mount.querySelector('#host-smartboard-btn');
      if (sbBtn) sbBtn.onclick = () => socket.emit('room:settings', { code, smartBoardMode: !roomState.smartBoardMode }, (a) => {
        if (!a?.ok) return toast(a?.error, 'error');
        soundCue('host_action', { roomCode: code });
        toast(a.smartBoardMode ? 'Smart Board Mode ON: students only see options!' : 'Smart Board Mode OFF', 'info');
      });
      const acSel = mount.querySelector('#lobby-ac-select');
      if (acSel) acSel.onchange = () => socket.emit('room:settings', { code, antiCheatMode: acSel.value }, (a) => {
        if (!a?.ok) return toast(a?.error, 'error');
        soundCue('host_action', { roomCode: code });
        toast(`Anti-Cheat set to ${acSel.value}`, 'success');
      });
      const readyBtn = mount.querySelector('#player-ready-btn');
      if (readyBtn) readyBtn.onclick = () => socket.emit('player:ready', { code, ready: !me?.ready }, (a) => {
        if (!a?.ok) return toast(a?.error, 'error');
        soundCue('ui_confirm', { roomCode: code });
      });
      const leaveBtn = mount.querySelector('#player-leave-btn');
      if (leaveBtn) leaveBtn.onclick = () => {
        sound?.cleanupRoomAudio?.(code);
        socket.emit('player:leave', { code }, () => {
          
          location.href = '/join';
        });
      };
      const closeBtn = mount.querySelector('#host-close-btn');
      if (closeBtn) closeBtn.onclick = () => {
        soundCue('room_closed', { roomCode: code, dedupeKey: `closed:${code}`, cooldownMs: 5000 });
        roomClosedState = true;
        sound?.cleanupRoomAudio?.(code);
        socket.emit('room:close', { code }, (a) => {
          if (!a?.ok) {
            roomClosedState = false;
            return toast(a?.error || 'Could not close room.', 'error');
          }
          
          location.href = '/host';
        });
      };
    }

    function renderActiveOrResults() {
      const baseQ = roomState.currentQuestion;
      const pq = personalizedQuestions[roomState.questionIndex];
      const q = baseQ ? {
        ...baseQ,
        ...(pq?.options ? { options: pq.options } : {}),
        ...(typeof pq?.correctIndex === 'number' ? { correctIndex: pq.correctIndex } : {}),
        ...(pq?.explanation ? { explanation: pq.explanation } : {}),
      } : null;
      const ac = roomState.antiCheat || { mode: 'standard' };
      const connText = connectionPingMs === null ? 'Live' : `${connectionPingMs}ms`;
      const isHost = role === 'host';
      const isResults = roomState.status === 'results';
      const isPaused = roomState.status === 'paused';
      const me = findMe();
      const canAnswer = role === 'player' && roomState.status === 'active' && !me?.eliminated && selectedAnswerIdx === null;
      const mediaImg = q?.mediaUrl && q?.mediaType === 'image' ? safeUrl(q.mediaUrl) : '';

      const teamsList = Array.isArray(roomState.modeDetails?.teams)
        ? roomState.modeDetails.teams
        : roomState.teams
          ? Object.entries(roomState.teams).map(([id, info]) => ({ id, name: `Team ${id}`, score: info.score || 0 }))
          : null;
      const teamHud = teamsList ? `
        <div class="grid grid-cols-2 gap-3 rounded-lg border border-dark-outline-variant bg-dark-surface p-3">
          ${teamsList.map((t) => `
            <div class="flex items-center justify-between rounded-md px-3 py-2 ${t.id === 'crimson' || t.id === 'red' ? 'bg-coral/15 border border-coral/30' : 'bg-muted-blue/15 border border-muted-blue/30'}">
              <span class="font-display font-bold uppercase ${t.id === 'crimson' || t.id === 'red' ? 'text-coral' : 'text-muted-blue'}">${esc(t.icon ? `${t.icon} ${t.name}` : t.name)}</span>
              <span class="font-mono font-bold text-warm-white">${t.score || 0} pts</span>
            </div>
          `).join('')}
        </div>
      ` : '';

      const main = `
        <div class="yf-pop-in rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-7 shadow-xl space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <span class="rounded-md bg-dark-surface-container-highest px-3 py-1 font-mono text-label-md font-bold text-warm-white">Q ${roomState.questionIndex + 1} / ${roomState.totalQuestions}</span>
              <span class="rounded-full bg-electric-lime/15 px-3 py-1 text-label-sm font-bold text-electric-lime">${esc((MODE_META[roomState.mode] || MODE_META.speed).name)}</span>
              <span class="rounded-full border border-electric-lime/30 px-2.5 py-0.5 text-[11px] font-semibold text-electric-lime capitalize">${esc(ac.mode)} Shield</span>
              <span id="qa-conn-badge" class="rounded-full border border-dark-outline-variant px-2.5 py-0.5 font-mono text-[11px] text-dark-on-surface-variant">${esc(connText)}</span>
              ${me?.streak > 1 ? `<span class="rounded-full bg-amber/15 px-3 py-1 text-label-sm font-bold text-amber">🔥 ${me.streak} Streak</span>` : ''}
            </div>
            <div class="flex items-center gap-2">
              <span role="timer" aria-live="polite" class="font-mono text-title-lg font-bold ${isPaused ? 'text-amber' : 'text-electric-lime'}" id="qa-timer-val">${isResults ? 'LOCKED' : isPaused ? 'PAUSED' : '--'}</span>
              <button type="button" id="qa-fullscreen-btn" class="rounded-lg border border-dark-outline-variant bg-dark-surface-container p-1.5 text-dark-on-surface-variant hover:border-electric-lime hover:text-warm-white" aria-label="Toggle Fullscreen" title="Toggle Fullscreen">
                <span class="material-symbols-outlined text-[16px]">${document.fullscreenElement ? 'fullscreen_exit' : 'fullscreen'}</span>
              </button>
            </div>
          </div>

          <div class="h-2 w-full rounded-full bg-dark-surface overflow-hidden">
            <div id="qa-timer-bar" class="h-full bg-electric-lime transition-all duration-150" style="width:${isResults ? '0%' : '100%'}"></div>
          </div>

          ${teamHud}
          ${me?.eliminated ? `<div class="rounded-lg border border-coral/40 bg-[#2A1415] p-3 text-center text-body-md text-[#FFDAD6] font-semibold">You ran out of lives in Survival Arena — watching remaining contenders live!</div>` : ''}

          ${roomState.smartBoardMode && role === 'player' && roomState.status === 'active' ? `
            <div class="rounded-xl border border-electric-lime/35 bg-electric-lime/10 p-5 text-center space-y-1">
              <div class="font-display text-title-lg font-bold text-electric-lime">📺 Look at the Smart Board</div>
              <p class="text-body-md text-warm-white">Read the question on the classroom screen and tap your answer below!</p>
            </div>
          ` : `
            <h1 class="font-display text-headline-lg-mobile sm:text-headline-md font-bold text-warm-white leading-snug">${esc(q?.prompt || '')}</h1>
            ${mediaImg ? `<div class="rounded-lg overflow-hidden border border-dark-outline-variant bg-dark-surface flex justify-center p-2"><img src="${esc(mediaImg)}" alt="Question visual" class="max-h-60 object-contain rounded" /></div>` : ''}
          `}

          ${revealedHints.length > 0 ? `
            <div class="rounded-lg border border-muted-blue/40 bg-muted-blue/10 p-3 space-y-1">
              <div class="text-label-sm font-bold text-muted-blue uppercase">Clues Unlocked</div>
              ${revealedHints.map((h, i) => `<div class="text-body-md text-warm-white">${i + 1}. ${esc(h)}</div>`).join('')}
            </div>
          ` : ''}

          <div class="question-answer-grid grid grid-cols-2 gap-3.5">
            ${(q?.options || []).map((opt, idx) => {
        const isElim = eliminatedOptions.has(idx);
        const isChosen = selectedAnswerIdx === idx;
        const isCorrect = isResults && q.correctIndex === idx;
        const isWrongChosen = isResults && isChosen && q.correctIndex !== idx;
        let cls = 'border-dark-outline-variant bg-dark-surface-container text-warm-white hover:border-electric-lime';
        if (isCorrect) cls = 'border-electric-lime bg-electric-lime/20 text-electric-lime ring-2 ring-electric-lime';
        else if (isWrongChosen) cls = 'border-coral bg-coral/20 text-[#FFDAD6] ring-2 ring-coral';
        else if (isChosen) cls = 'border-electric-lime bg-electric-lime/15 text-electric-lime';
        if (isElim) cls += ' opacity-25 pointer-events-none line-through';

        const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
        const badgeCls = `qa-opt-badge-${idx % 4}`;
        return `
                <button type="button" data-answer-idx="${idx}" ${!canAnswer || isElim ? 'disabled' : ''} class="qa-opt-tile flex items-center gap-3 rounded-xl border p-4 text-left transition-all disabled:cursor-default ${cls}">
                  <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border font-mono font-bold text-label-lg ${badgeCls}">${labels[idx] || idx + 1}</span>
                  <span class="text-body-lg font-medium flex-1">${esc(opt.text)}</span>
                  ${isCorrect ? '<span class="material-symbols-outlined text-electric-lime">check_circle</span>' : ''}
                  ${isWrongChosen ? '<span class="material-symbols-outlined text-coral">cancel</span>' : ''}
                </button>
              `;
      }).join('')}
          </div>

          ${isResults && q?.explanation ? `
            <div class="rounded-lg border border-electric-lime/30 bg-electric-lime/10 p-4">
              <div class="text-label-md font-bold text-electric-lime">Explanation</div>
              <p class="mt-1 text-body-md text-warm-white">${esc(q.explanation)}</p>
            </div>
          ` : ''}

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-dark-outline-variant pt-4">
            ${role === 'player' && roomState.status === 'active' && !me?.eliminated && selectedAnswerIdx === null ? `
              <div class="flex flex-wrap gap-2">
                ${q?.hintsAvailable > 0 ? `<button type="button" id="use-hint-btn" class="rounded-lg border border-muted-blue/50 bg-muted-blue/10 px-3 py-2 text-label-md font-semibold text-muted-blue hover:bg-muted-blue/20">${roomState.mode === 'mystery' ? 'Reveal Clue (-35 pts)' : 'Use Hint (-25 pts)'}</button>` : ''}
                ${!powerupUsed && q?.options?.length >= 3 ? `<button type="button" id="use-5050-btn" class="rounded-lg border border-amber/50 bg-amber/10 px-3 py-2 text-label-md font-semibold text-amber hover:bg-amber/20">50/50 Elimination</button>` : ''}
                ${!powerupUsed ? `<button type="button" id="use-2x-btn" class="rounded-lg border border-electric-lime/50 bg-electric-lime/10 px-3 py-2 text-label-md font-semibold text-electric-lime hover:bg-electric-lime/20">2x Points Boost</button>` : ''}
              </div>
            ` : role === 'player' && selectedAnswerIdx !== null && roomState.status === 'active' ? `
              <span class="text-label-lg font-semibold text-electric-lime">Answer locked in${doubleActive ? ' (2x Boost Armed!)' : ''} — waiting for round end (${roomState.answeredCount}/${roomState.playerCount})</span>
            ` : '<span></span>'}

            ${isHost ? `
              <div class="flex flex-wrap gap-2">
                ${roomState.status === 'active' ? `<button type="button" id="host-pause-btn" class="rounded-lg border border-amber/50 px-4 py-2 text-label-lg font-semibold text-amber">Pause Round</button>` : ''}
                ${isPaused ? `<button type="button" id="host-resume-btn" class="rounded-lg bg-amber px-4 py-2 text-label-lg font-bold text-dark-on-amber">Resume Round</button>` : ''}
                ${!isResults ? `<button type="button" id="host-reveal-btn" class="rounded-lg bg-amber px-4 py-2.5 text-label-lg font-bold text-dark-on-primary">Reveal Answer</button>` : ''}
                ${isResults ? `<button type="button" id="host-next-btn" class="rounded-lg bg-electric-lime px-5 py-2.5 text-label-lg font-bold text-dark-on-primary">${roomState.questionIndex + 1 >= roomState.totalQuestions ? 'Reveal Final Podium' : 'Next Question'}</button>` : ''}
                <button type="button" id="host-end-btn" class="rounded-lg border border-coral/50 px-4 py-2.5 text-label-lg font-semibold text-coral hover:bg-coral/10">End Quiz</button>
              </div>
            ` : ''}
          </div>
        </div>
      `;

      mount.innerHTML = renderChatAndReportShell(main);
      mount.querySelectorAll('[data-answer-idx]').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.getAttribute('data-answer-idx'));
          socket.emit('game:answer', {
            code,
            answerIndex: idx,
            questionId: q?.id,
            submissionNonce: `${roomState.questionIndex}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          }, (ack) => {
            if (!ack?.ok) return toast(ack?.error || 'Could not submit answer.', 'error');
            selectedAnswerIdx = idx;
            if (ack.eliminated && !wasEliminated) {
              wasEliminated = true;
              soundCue('eliminated', { roomCode: code, dedupeKey: `elim:${code}:${q?.id || roomState.questionIndex}`, cooldownMs: 4000 });
            }
            renderRoom();
          });
        };
      });
      const hintBtn = mount.querySelector('#use-hint-btn');
      if (hintBtn) {
        hintBtn.onclick = () => socket.emit('hint:request', { code }, (ack) => {
          if (!ack?.ok) return toast(ack?.error || 'No hint left.', 'error');
          revealedHints.push(ack.hint);
          renderRoom();
        });
      }
      const b50 = mount.querySelector('#use-5050-btn');
      if (b50) {
        b50.onclick = () => socket.emit('powerup:use', { code, type: 'fifty_fifty' }, (ack) => {
          if (!ack?.ok) return toast(ack?.error, 'error');
          powerupUsed = true;
          (ack.eliminatedIndices || []).forEach((i) => eliminatedOptions.add(i));
          toast('Two wrong options eliminated!', 'success');
          renderRoom();
        });
      }
      const b2x = mount.querySelector('#use-2x-btn');
      if (b2x) {
        b2x.onclick = () => socket.emit('powerup:use', { code, type: 'double_points' }, (ack) => {
          if (!ack?.ok) return toast(ack?.error, 'error');
          powerupUsed = true;
          doubleActive = true;
          toast('2x Points activated for this question!', 'success');
          renderRoom();
        });
      }
      const pBtn = mount.querySelector('#host-pause-btn');
      if (pBtn) pBtn.onclick = () => socket.emit('game:pause', { code }, (a) => !a?.ok ? toast(a?.error, 'error') : soundCue('host_action', { roomCode: code }));
      const rBtn = mount.querySelector('#host-resume-btn');
      if (rBtn) rBtn.onclick = () => socket.emit('game:resume', { code }, (a) => !a?.ok ? toast(a?.error, 'error') : soundCue('host_action', { roomCode: code }));
      const revealBtn = mount.querySelector('#host-reveal-btn');
      if (revealBtn) revealBtn.onclick = () => socket.emit('host:reveal', { code, hostToken }, (a) => { if (!a?.ok) toast(a?.error || 'Could not reveal', 'error'); });

      const endQuizBtn = mount.querySelector('#host-end-btn');
      if (endQuizBtn) endQuizBtn.onclick = () => socket.emit('host:end', { code, hostToken }, (a) => { if (!a?.ok) toast(a?.error || 'Could not end quiz', 'error'); });

      const nBtn = mount.querySelector('#host-next-btn');
      if (nBtn) nBtn.onclick = () => socket.emit('game:next', { code }, (a) => !a?.ok && toast(a?.error, 'error'));
      const fsBtn = mount.querySelector('#qa-fullscreen-btn');
      if (fsBtn) {
        fsBtn.onclick = () => {
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
          else document.documentElement.requestFullscreen?.().catch(() => {});
        };
      }
    }

    function renderPodium() {
      const top3 = roomState.players.slice(0, 3);
      const isHost = role === 'host';
      const main = `
        <div class="rounded-xl border border-electric-lime/50 bg-dark-surface-container-low p-6 sm:p-8 text-center shadow-2xl">
          <img src="/images/stitch/xp-trophy.jpg" alt="Victory trophy" class="mx-auto h-28 w-28 rounded-full object-cover border-2 border-electric-lime shadow-lg" />
          <h1 class="mt-4 font-display text-display-lg-mobile sm:text-headline-lg font-bold text-warm-white">Match Complete — Final Podium</h1>
          <p class="mt-1 text-body-md text-dark-on-surface-variant">${esc(roomState.quizTitle)} · Server-verified standings${roomState.matchSeal ? ` · Seal <span class="font-mono text-electric-lime">${esc(String(roomState.matchSeal).slice(0, 12))}</span>` : ''}</p>

          <div class="mt-7 grid sm:grid-cols-3 gap-4 items-end">
            ${top3.map((p, idx) => `
              <div class="rounded-xl border ${idx === 0 ? 'border-electric-lime bg-electric-lime/10 sm:order-2 sm:-translate-y-3' : idx === 1 ? 'border-muted-blue/50 bg-dark-surface-container sm:order-1' : 'border-amber/50 bg-dark-surface-container sm:order-3'} p-5">
                <div class="font-mono text-label-lg font-bold ${idx === 0 ? 'text-electric-lime' : idx === 1 ? 'text-muted-blue' : 'text-amber'}">${idx === 0 ? '🥇 1ST PLACE' : idx === 1 ? '🥈 2ND' : '🥉 3RD'}</div>
                <div class="mt-3 flex justify-center">${renderAvatarHtml(p.avatar, { size: idx === 0 ? 64 : 48, frame: idx === 0 ? 'lime' : 'neutral' })}</div>
                <div class="mt-2 font-display text-title-md font-bold text-warm-white truncate">${esc(p.nickname)}</div>
                <div class="font-mono text-title-md font-bold text-electric-lime">${p.score} pts</div>
              </div>
            `).join('')}
          </div>

          <div class="mt-8 flex flex-wrap justify-center gap-3">
            ${isHost ? `<button type="button" id="host-rematch-btn" class="rounded-lg bg-electric-lime px-6 py-3 font-display font-bold text-dark-on-primary">Play Rematch (Same PIN)</button>` : ''}
            <a href="/profile" class="rounded-lg border border-dark-outline-variant px-5 py-3 font-semibold text-warm-white hover:border-electric-lime">View Profile Stats</a>
            <a href="/host" class="rounded-lg border border-dark-outline-variant px-5 py-3 font-semibold text-warm-white">New Room</a>
          </div>
        </div>
      `;
      mount.innerHTML = renderChatAndReportShell(main);
      const rem = mount.querySelector('#host-rematch-btn');
      if (rem) rem.onclick = () => socket.emit('game:rematch', { code }, (a) => !a?.ok ? toast(a?.error, 'error') : soundCue('host_action', { roomCode: code }));
    }

    function bindSideInteractions() {
      const renameToggle = mount.querySelector('#qa-rename-toggle');
      if (renameToggle) {
        renameToggle.onclick = () => {
          renameOpen = !renameOpen;
          renderRoom();
        };
      }
      const renameForm = mount.querySelector('#qa-rename-form');
      if (renameForm) {
        renameForm.onsubmit = (e) => {
          e.preventDefault();
          const nextName = mount.querySelector('#qa-rename-input')?.value?.trim() || '';
          if (nextName.length < 2) return toast('Name must be at least 2 characters.', 'error');
          socket.emit('player:rename', { code, nickname: nextName }, (ack) => {
            if (!ack?.ok) return toast(ack?.error || 'Could not update display name.', 'error');
            if (role === 'player' && playerCreds) {
              playerCreds.nickname = ack.nickname || nextName;
              /* room token localStorage disabled */
            }
            renameOpen = false;
            soundCue('ui_confirm', { roomCode: code });
            toast(`Display name updated to ${ack.nickname}`, 'success');
          });
        };
      }
      mount.querySelectorAll('[data-send-emote]').forEach((b) => {
        b.onclick = () => socket.emit('room:emote', { code, emoji: b.getAttribute('data-send-emote') });
      });
      const chatForm = mount.querySelector('#qa-chat-form');
      if (chatForm) {
        chatForm.onsubmit = (e) => {
          e.preventDefault();
          const inp = chatForm.text;
          const text = inp.value.trim();
          if (!text) return;
          socket.emit('room:chat', { code, text }, (ack) => {
            if (!ack?.ok) toast(ack?.error || 'Could not send message.', 'error');
            else inp.value = '';
          });
        };
      }
      mount.querySelectorAll('[data-kick-p]').forEach((b) => {
        b.onclick = () => socket.emit('player:kick', { code, participantId: b.getAttribute('data-kick-p') }, (a) => !a?.ok && toast(a?.error, 'error'));
      });
      mount.querySelectorAll('[data-mute-p]').forEach((b) => {
        b.onclick = () => socket.emit('player:mute', { code, participantId: b.getAttribute('data-mute-p') }, (a) => a?.ok ? toast('Player muted in chat.', 'info') : toast(a?.error, 'error'));
      });
      const rBtn = mount.querySelector('#qa-report-room-btn');
      if (rBtn) {
        rBtn.onclick = async () => {
          const reason = prompt('Describe the content or fair-play concern for moderator review:');
          if (!reason || reason.trim().length < 4) return;
          const res = await api('/api/reports', { method: 'POST', body: JSON.stringify({ targetType: 'anticheat', targetId: code, reason: reason.trim() }) });
          toast(res.ok ? 'Fair-play report submitted for moderator review.' : (res.error || 'Could not submit report.'), res.ok ? 'success' : 'error');
        };
      }
      const feed = mount.querySelector('#qa-chat-feed');
      if (feed) feed.scrollTop = feed.scrollHeight;
      const viewAllBtn = mount.querySelector('#qa-view-all-players-btn');
      const pageBox = mount.querySelector('#qa-players-page-box');
      if (viewAllBtn && pageBox) {
        let curPage = 1;
        const loadPage = (p) => {
          socket.emit('room:players_page', { code, page: p, pageSize: 30 }, (res) => {
            if (!res?.ok) return;
            curPage = res.page;
            pageBox.classList.remove('hidden');
            pageBox.innerHTML = `
              <div class="flex items-center justify-between text-dark-on-surface-variant pt-1">
                <span>Page ${res.page}/${res.totalPages} (${res.totalPlayers} total)</span>
                <div class="flex gap-1.5">
                  <button type="button" id="qa-pg-prev" ${res.page <= 1 ? 'disabled' : ''} class="rounded border border-dark-outline-variant px-2 py-0.5 disabled:opacity-40">Prev</button>
                  <button type="button" id="qa-pg-next" ${res.page >= res.totalPages ? 'disabled' : ''} class="rounded border border-dark-outline-variant px-2 py-0.5 disabled:opacity-40">Next</button>
                </div>
              </div>
              <div class="max-h-40 overflow-y-auto space-y-1">
                ${res.players.map((pl) => `<div class="flex justify-between rounded bg-dark-surface px-2 py-1"><span>#${pl.rank} ${esc(pl.nickname)}</span><span class="font-mono text-electric-lime">${pl.score}</span></div>`).join('')}
              </div>
            `;
            pageBox.querySelector('#qa-pg-prev')?.addEventListener('click', () => loadPage(curPage - 1));
            pageBox.querySelector('#qa-pg-next')?.addEventListener('click', () => loadPage(curPage + 1));
          });
        };
        viewAllBtn.onclick = () => loadPage(curPage);
      }
    }

    function renderRoom() {
      if (!roomState || roomClosedState) return;
      const activeRenameEl = document.activeElement?.id === 'qa-rename-input' ? document.activeElement.value : null;
      if (roomState.status === 'lobby') renderLobby();
      else if (roomState.status === 'completed') renderPodium();
      else renderActiveOrResults();
      bindSideInteractions();
      updateCountdownDisplay();
      if (activeRenameEl !== null) {
        const inp = document.getElementById('qa-rename-input');
        if (inp) {
          inp.value = activeRenameEl;
          inp.focus();
        }
      }
    }

    socket.on('connect', connectToRoom);
    socket.on('room:state', onStateUpdate);
    socket.on('room:roster_event', (evt) => {
      if (!evt || evt.code !== code || roomClosedState) return;
      if (evt.type === 'joined') {
        if (role === 'player' && playerCreds?.participantId && evt.participantId === playerCreds.participantId) return;
        soundCue('player_join', { roomCode: code, dedupeKey: evt.eventId || `${evt.participantId}`, cooldownMs: 10_000 });
      } else if (evt.type === 'left') {
        soundCue('player_leave', { roomCode: code, dedupeKey: evt.eventId || `${evt.participantId}`, cooldownMs: 10_000 });
      }
    });
    socket.on('player:question', (pq) => {
      if (!pq || pq.code !== code) return;
      personalizedQuestions[pq.questionIndex] = pq;
      if (pq.ownAnswer && selectedAnswerIdx === null) {
        selectedAnswerIdx = pq.ownAnswer.answerIndex;
      }
      renderRoom();
    });
    socket.on('room:emote', (payload) => spawnFloatingEmote(payload.emoji, payload.senderName));
    socket.on('room:chat', (msg) => {
      chatMessages.push(msg);
      if (chatMessages.length > 50) chatMessages.shift();
      const feed = document.getElementById('qa-chat-feed');
      if (feed) {
        if (chatMessages.length === 1) feed.innerHTML = '';
        const row = document.createElement('div');
        row.className = 'leading-snug';
        row.innerHTML = `<span class="font-semibold ${msg.isHost ? 'text-electric-lime' : 'text-amber'}">${esc(msg.senderName)}:</span> <span class="text-warm-white">${esc(msg.text)}</span>`;
        feed.appendChild(row);
        feed.scrollTop = feed.scrollHeight;
      }
    });
    socket.on('player:kicked', (p) => {
      roomClosedState = true;
      
      soundCue('player_leave', { roomCode: code, dedupeKey: `kicked:${code}`, cooldownMs: 5000 });
      sound?.cleanupRoomAudio?.(code);
      clearInterval(timerInterval);
      clearInterval(pingInterval);
      renderRoomError(p?.reason || 'You were removed from this room by the host.');
    });
    socket.on('room:closed', (p) => {
      if (roomClosedState) return;
      soundCue('room_closed', { roomCode: code, dedupeKey: `closed:${code}`, cooldownMs: 5000 });
      roomClosedState = true;
      sound?.cleanupRoomAudio?.(code);
      clearInterval(timerInterval);
      clearInterval(pingInterval);
      
      
      renderRoomError(p?.reason || 'This room has been closed by the host.');
    });
    socket.on('disconnect', () => {
      if (!roomClosedState) toast('Connection interrupted — reconnecting to room...', 'warn');
    });

    function probePing() {
      if (!socket.connected) return;
      const t0 = Date.now();
      socket.emit('ping:probe', t0, (ack) => {
        if (ack?.ok) {
          connectionPingMs = Date.now() - t0;
          const badge = document.getElementById('qa-conn-badge');
          if (badge) {
            badge.textContent = roomState?.status === 'lobby'
              ? (connectionPingMs < 80 ? `Good (${connectionPingMs}ms)` : connectionPingMs < 200 ? `Fair (${connectionPingMs}ms)` : `High Latency (${connectionPingMs}ms)`)
              : `${connectionPingMs}ms`;
          }
        }
      });
    }

    timerInterval = setInterval(updateCountdownDisplay, 250);
    pingInterval = setInterval(probePing, 12_000);
    setTimeout(probePing, 1200);
    window.addEventListener('beforeunload', () => {
      clearInterval(timerInterval);
      clearInterval(pingInterval);
      sound?.cleanupRoomAudio?.(code);
    });
  }

  document.addEventListener('DOMContentLoaded', initRoom);
})();
