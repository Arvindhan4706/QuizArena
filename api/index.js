// Vercel Serverless Function entrypoint (CommonJS wrapper loading ESM backend)
let depsPromise = null;
function loadDeps() {
  if (!depsPromise) {
    depsPromise = Promise.all([
      import('../server/api.mjs'),
      import('../server/serverlessRealtime.mjs'),
      import('../server/vercelStore.mjs'),
      import('../server/logger.mjs'),
    ]).then(([apiMod, rtMod, storeMod, logMod]) => ({
      handleApiRequest: apiMod.handleApiRequest,
      getServerlessSocketClientScript: rtMod.getServerlessSocketClientScript,
      handleServerlessRealtimePoll: rtMod.handleServerlessRealtimePoll,
      handleServerlessRealtimeRpc: rtMod.handleServerlessRealtimeRpc,
      runWithCloudStore: storeMod.runWithCloudStore,
      logger: logMod.logger,
    }));
  }
  return depsPromise;
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self' https: ws: wss:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
}

function resolveRequestUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  const rawUrl = req.url || '/';
  const incoming = new URL(rawUrl, `${proto}://${host}`);
  const rewrittenRoute = incoming.searchParams.get('__route');

  if (rewrittenRoute) {
    const cleanParams = new URLSearchParams(incoming.searchParams);
    cleanParams.delete('__route');
    const qs = cleanParams.toString();
    const normalizedPath = rewrittenRoute.startsWith('/') ? rewrittenRoute : `/${rewrittenRoute}`;
    return new URL(`${normalizedPath}${qs ? `?${qs}` : ''}`, `${proto}://${host}`);
  }

  incoming.searchParams.delete('__route');
  return incoming;
}

function createDeferredResponse(realRes) {
  let statusCode = 200;
  let headHeaders = {};
  const extraHeaders = new Map();
  const bodyChunks = [];
  let ended = false;

  return {
    get headersSent() {
      return ended;
    },
    setHeader(name, value) {
      extraHeaders.set(name, value);
    },
    getHeader(name) {
      return extraHeaders.get(name);
    },
    writeHead(code, headers = {}) {
      statusCode = code;
      headHeaders = { ...headHeaders, ...headers };
      return this;
    },
    write(chunk) {
      if (chunk !== undefined && chunk !== null) {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return true;
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      ended = true;
    },
    commit() {
      for (const [k, v] of extraHeaders.entries()) {
        realRes.setHeader(k, v);
      }
      const payload = bodyChunks.length > 0 ? Buffer.concat(bodyChunks) : Buffer.alloc(0);
      realRes.writeHead(statusCode, headHeaders);
      realRes.end(payload);
    },
  };
}

module.exports = async function vercelHandler(req, res) {
  let loggerRef = console;
  try {
    const {
      handleApiRequest,
      getServerlessSocketClientScript,
      handleServerlessRealtimePoll,
      handleServerlessRealtimeRpc,
      runWithCloudStore,
      logger,
    } = await loadDeps();
    loggerRef = logger;

    applySecurityHeaders(res);
    const urlObj = resolveRequestUrl(req);
    const pathname = decodeURIComponent(urlObj.pathname).replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();

    if (pathname === '/socket.io/socket.io.js') {
      const script = getServerlessSocketClientScript();
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'Content-Length': Buffer.byteLength(script),
      });
      res.end(script);
      return;
    }

    if (
      process.env.MAINTENANCE_MODE === 'true' &&
      pathname !== '/api/health' &&
      pathname !== '/api/auth/me' &&
      pathname !== '/api/auth/login' &&
      !pathname.startsWith('/api/admin/')
    ) {
      const body = JSON.stringify({ ok: false, error: 'Andzee is temporarily undergoing maintenance.' });
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(body);
      return;
    }

    if (pathname === '/api/realtime/client.js' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(getServerlessSocketClientScript());
      return;
    }

    if (pathname === '/api/realtime/rpc' && method === 'POST') {
      const deferred = createDeferredResponse(res);
      await handleServerlessRealtimeRpc(req, deferred);
      deferred.commit();
      return;
    }

    if (pathname === '/api/realtime/poll' && method === 'GET') {
      const deferred = createDeferredResponse(res);
      await handleServerlessRealtimePoll(req, deferred, urlObj);
      deferred.commit();
      return;
    }

    if (pathname.startsWith('/api/')) {
      const deferred = createDeferredResponse(res);
      const isReadOnly = method === 'HEAD' || (method === 'GET' && pathname !== '/api/auth/google/callback');
      await runWithCloudStore(isReadOnly, async () => {
        await handleApiRequest(req, deferred, urlObj);
      });
      deferred.commit();
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Route not found.' }));
  } catch (err) {
    if (typeof loggerRef?.error === 'function') {
      loggerRef.error('vercel_handler_error', { url: req.url, error: err?.message || String(err) });
    } else {
      console.error('vercel_handler_error', err);
    }
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ ok: false, error: 'Internal server error' }));
  }
};

module.exports.config = {
  api: {
    bodyParser: false,
  },
};
