(function () {
  if (typeof window === 'undefined') return;
  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'cid-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function loadStoredAuth(code) {
    if (!code) return null;
    var upper = String(code).trim().toUpperCase();
    try {
      var hTok = localStorage.getItem('qa_host_' + upper);
      if (hTok) return { roomCode: upper, role: 'host', hostToken: hTok };
      var rawP = localStorage.getItem('qa_player_' + upper);
      if (rawP) {
        var parsed = JSON.parse(rawP);
        if (parsed && parsed.participantId && parsed.token) {
          return {
            roomCode: upper,
            role: 'player',
            participantId: parsed.participantId,
            playerToken: parsed.token
          };
        }
      }
    } catch (e) {}
    return { roomCode: upper };
  }

  function ServerlessSocket() {
    this.id = randomId();
    this.connected = false;
    this._listeners = {};
    this._auth = {};
    this._latestSeq = 0;
    this._pollTimer = null;
    this._deadlineTimer = null;
    this._pollingInFlight = false;
    this._disposed = false;
    this._lastStateJson = '';
    this._lastPqJson = '';

    var self = this;
    setTimeout(function () {
      if (self._disposed) return;
      self.connected = true;
      self._fire('connect');
    }, 0);
  }

  ServerlessSocket.prototype.on = function (ev, fn) {
    if (!this._listeners[ev]) this._listeners[ev] = [];
    this._listeners[ev].push(fn);
    return this;
  };

  ServerlessSocket.prototype.once = function (ev, fn) {
    var self = this;
    function wrapper() {
      self.off(ev, wrapper);
      fn.apply(self, arguments);
    }
    return this.on(ev, wrapper);
  };

  ServerlessSocket.prototype.off = function (ev, fn) {
    var arr = this._listeners[ev];
    if (!arr) return this;
    if (!fn) {
      delete this._listeners[ev];
      return this;
    }
    this._listeners[ev] = arr.filter(function (item) { return item !== fn; });
    return this;
  };

  ServerlessSocket.prototype._fire = function (ev, data) {
    var arr = this._listeners[ev];
    if (!arr || !arr.length) return;
    var copy = arr.slice();
    for (var i = 0; i < copy.length; i++) {
      try { copy[i](data); } catch (err) { console.error('[Andzee Realtime]', err); }
    }
  };

  ServerlessSocket.prototype._applyServerBundle = function (data) {
    if (!data) return;
    if (typeof data.latestSeq === 'number' && data.latestSeq > this._latestSeq) {
      this._latestSeq = data.latestSeq;
    }
    if (data.auth && data.auth.roomCode) {
      this._auth = Object.assign({}, this._auth, data.auth);
    }
    if (Array.isArray(data.events)) {
      for (var i = 0; i < data.events.length; i++) {
        var ev = data.events[i];
        if (ev && ev.event) {
          this._fire(ev.event, ev.payload);
          if (ev.event === 'room:closed' || ev.event === 'player:kicked') {
            this._stopPolling();
            return;
          }
        }
      }
    }
    if (data.closed) {
      this._fire('room:closed', { code: this._auth.roomCode, reason: 'This room has been closed by the host.' });
      this._stopPolling();
      return;
    }
    if (data.playerQuestion) {
      var pqJson = JSON.stringify(data.playerQuestion);
      if (pqJson !== this._lastPqJson) {
        this._lastPqJson = pqJson;
        this._fire('player:question', data.playerQuestion);
      }
    }
    if (data.state) {
      var stJson = JSON.stringify(Object.assign({}, data.state, { serverNow: 0, lastActivityAt: 0 }));
      if (stJson !== this._lastStateJson) {
        this._lastStateJson = stJson;
        this._fire('room:state', data.state);
      }
      this._scheduleDeadlineWakeup(data.state);
    }
  };

  ServerlessSocket.prototype._scheduleDeadlineWakeup = function (state) {
    if (this._deadlineTimer) {
      clearTimeout(this._deadlineTimer);
      this._deadlineTimer = null;
    }
    if (!state || state.status !== 'active' || !state.currentQuestion || !state.currentQuestion.deadlineAt) return;
    var offset = state.serverNow ? (state.serverNow - Date.now()) : 0;
    var msLeft = state.currentQuestion.deadlineAt - (Date.now() + offset);
    var self = this;
    var delay = Math.max(60, msLeft + 80);
    if (delay < 60000) {
      this._deadlineTimer = setTimeout(function () {
        self._pollOnce();
      }, delay);
    }
  };

  ServerlessSocket.prototype._ensurePolling = function () {
    if (this._disposed || !this._auth.roomCode || this._pollTimer) return;
    var self = this;
    function tick() {
      if (self._disposed || !self._auth.roomCode) return;
      self._pollOnce().finally(function () {
        if (self._disposed || !self._auth.roomCode) return;
        var interval = (typeof document !== 'undefined' && document.hidden) ? 2400 : 800;
        self._pollTimer = setTimeout(tick, interval);
      });
    }
    this._pollTimer = setTimeout(tick, 800);
  };

  ServerlessSocket.prototype._stopPolling = function () {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._deadlineTimer) {
      clearTimeout(this._deadlineTimer);
      this._deadlineTimer = null;
    }
  };

  ServerlessSocket.prototype._pollOnce = function () {
    if (this._disposed || !this._auth.roomCode || this._pollingInFlight) {
      return Promise.resolve();
    }
    this._pollingInFlight = true;
    var self = this;
    var qs = new URLSearchParams({
      code: this._auth.roomCode,
      sinceSeq: String(this._latestSeq || 0),
      clientId: this.id,
      role: this._auth.role || ''
    });
    if (this._auth.participantId) qs.set('participantId', this._auth.participantId);
    var headers = {};
    if (this._auth.playerToken) headers['X-Player-Token'] = this._auth.playerToken;

    return fetch('/api/realtime/poll?' + qs.toString(), {
      method: 'GET',
      credentials: 'same-origin',
      headers: headers
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data && data.ok) self._applyServerBundle(data);
      })
      .catch(function () {})
      .finally(function () {
        self._pollingInFlight = false;
      });
  };

  ServerlessSocket.prototype.emit = function (event, payload, ack) {
    if (typeof payload === 'function') {
      ack = payload;
      payload = {};
    }
    if (this._disposed) return this;

    var codeCandidate = payload && payload.code ? String(payload.code).trim().toUpperCase() : this._auth.roomCode;
    if (codeCandidate && !this._auth.roomCode) {
      var stored = loadStoredAuth(codeCandidate);
      if (stored) this._auth = Object.assign({}, stored, this._auth);
    }
    if (event === 'host:reconnect' && payload && payload.token) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'host';
      this._auth.hostToken = payload.token;
    } else if (event === 'player:join' && payload && payload.token) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'player';
      this._auth.playerToken = payload.token;
    } else if (event === 'room:spectate' && codeCandidate) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'spectator';
    }

    var self = this;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var ackCalled = false;
    function callAckOnce(res) {
      if (ackCalled) return;
      ackCalled = true;
      if (typeof ack === 'function') ack(res);
    }
    var rpcTimer = setTimeout(function () {
      if (controller) controller.abort();
      callAckOnce({ ok: false, error: 'Room allocation timed out. Please try again.' });
    }, 20000);

    fetch('/api/realtime/rpc', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({
        clientId: this.id,
        event: event,
        payload: payload || {},
        auth: this._auth
      })
    })
      .then(function (r) {
        if (!r.ok) {
          return r.json().catch(function () {
            return { ok: false, ack: { ok: false, error: 'Server error (' + r.status + ') during room allocation.' } };
          });
        }
        return r.json();
      })
      .then(function (data) {
        clearTimeout(rpcTimer);
        if (self._disposed) return;
        if (data && data.auth && data.auth.roomCode) {
          self._auth = Object.assign({}, self._auth, data.auth);
        }
        callAckOnce(data && data.ack ? data.ack : { ok: false, error: (data && data.error) || 'Invalid response from server.' });
        if (data && data.ok) {
          self._applyServerBundle(data);
          if (self._auth.roomCode && event !== 'room:close' && event !== 'player:leave') {
            self._ensurePolling();
          }
        }
      })
      .catch(function (err) {
        clearTimeout(rpcTimer);
        var msg = err && err.name === 'AbortError'
          ? 'Room allocation timed out. Please try again.'
          : 'Network error communicating with game server.';
        if (typeof ack === 'function') {
          callAckOnce({ ok: false, error: msg });
        } else {
          self._fire('connect_error', new Error('Realtime RPC failed'));
        }
      });

    return this;
  };

  ServerlessSocket.prototype.disconnect = function () {
    this._disposed = true;
    this.connected = false;
    this._stopPolling();
  };

  window.io = function () {
    return new ServerlessSocket();
  };
})();
