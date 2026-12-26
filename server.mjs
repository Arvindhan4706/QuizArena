import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Server as SocketServer } from 'socket.io';
import { setupSocketEngine } from './server/engine.mjs';
import { handleApiRequest } from './server/api.mjs';
import { localStore } from './server/db.mjs';
import { closePostgresPool } from './server/postgres.mjs';
import { createDatabaseBackup } from './server/backups.mjs';
import { validateEnvironment } from './server/env.mjs';
import { registerRuntimeTelemetryRefs } from './server/telemetry.mjs';
import { logger } from './server/logger.mjs';

const port = parseInt(process.env.PORT || '3000', 10);
const FRONTEND_DIR = path.resolve(process.cwd(), 'frontend');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const CLEAN_HTML_ROUTES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/discover': 'index.html',
  '/modes': 'index.html',
  '/practice': 'index.html',
  '/join': 'index.html',
  '/challenge': 'index.html',
  '/host': 'index.html',
  '/library': 'index.html',
  '/create': 'index.html',
  '/profile': 'index.html',
  '/collection': 'index.html',
  '/settings': 'index.html',
  '/history': 'index.html',
  '/classrooms': 'index.html',
  '/tournaments': 'index.html',
  '/friends': 'index.html',
  '/admin': 'admin.html',
  '/about': 'index.html',
  '/faq': 'index.html',
  '/login': 'index.html',
  '/register': 'index.html',
  '/forgot-password': 'index.html',
  '/reset-password': 'index.html',
  '/verify-email': 'index.html',
  '/privacy': 'index.html',
  '/terms': 'index.html',
  '/forbidden': 'forbidden.html',
  '/maintenance': 'maintenance.html',
};

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; media-src 'self' data: https:; frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com; connect-src 'self' ws: wss:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
}

function serveFile(res, filePath, statusCode = 200, cacheControl = 'no-cache') {
  try {
    const data = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    applySecurityHeaders(res);
    res.writeHead(statusCode, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
      'Content-Length': data.length,
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const envCheck = validateEnvironment();
if (envCheck.warnings.length > 0) {
  logger.warn('startup_env_warnings', { warnings: envCheck.warnings });
}
if (!envCheck.valid && process.env.NODE_ENV === 'production') {
  logger.error('startup_env_invalid', { errors: envCheck.errors });
  process.exit(1);
}

const httpServer = createServer(async (req, res) => {
  try {
    const rawUrl = req.url || '/';
    const urlObj = new URL(rawUrl, `http://${req.headers.host || `127.0.0.1:${port}`}`);
    const pathname = decodeURIComponent(urlObj.pathname).replace(/\/+$/, '') || '/';

    if (pathname.startsWith('/socket.io')) return;

    applySecurityHeaders(res);

    if (
      process.env.MAINTENANCE_MODE === 'true' &&
      pathname !== '/api/health' &&
      pathname !== '/api/auth/me' &&
      pathname !== '/api/auth/login' &&
      pathname !== '/admin' &&
      !pathname.startsWith('/api/admin/') &&
      !pathname.startsWith('/css/') &&
      !pathname.startsWith('/js/') &&
      !pathname.startsWith('/images/')
    ) {
      if (pathname.startsWith('/api/')) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Andzee is temporarily undergoing maintenance.' }));
        return;
      }
      return serveFile(res, path.join(FRONTEND_DIR, 'maintenance.html'), 503);
    }

    if (pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, urlObj);
      return;
    }

    if (pathname === '/favicon.ico') {
      return serveFile(res, path.join(FRONTEND_DIR, 'favicon.svg'), 200, 'public, max-age=86400');
    }

    if (pathname === '/sitemap.xml') {
      const configuredBase = process.env.PUBLIC_URL || process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '';
      const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'https';
      const host = req.headers.host || `127.0.0.1:${port}`;
      const base = (configuredBase || `${proto}://${host}`).replace(/\/+$/, '');
      const routes = [
        ['/', '1.0'],
        ['/join', '0.9'],
        ['/host', '0.9'],
        ['/discover', '0.9'],
        ['/modes', '0.8'],
        ['/practice', '0.8'],
        ['/create', '0.8'],
        ['/library', '0.7'],
        ['/about', '0.5'],
        ['/faq', '0.5'],
        ['/privacy', '0.3'],
        ['/terms', '0.3'],
      ];
      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...routes.map(([loc, prio]) => `  <url><loc>${base}${loc}</loc><priority>${prio}</priority></url>`),
        '</urlset>',
        '',
      ].join('\n');
      res.writeHead(200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Content-Length': Buffer.byteLength(xml),
      });
      res.end(xml);
      return;
    }

    if (CLEAN_HTML_ROUTES[pathname]) {
      return serveFile(res, path.join(FRONTEND_DIR, CLEAN_HTML_ROUTES[pathname]), 200);
    }

    if (pathname.startsWith('/room/')) {
      return serveFile(res, path.join(FRONTEND_DIR, 'index.html'), 200);
    }

    if (pathname.startsWith('/challenge/')) {
      return serveFile(res, path.join(FRONTEND_DIR, 'index.html'), 200);
    }

    if (pathname.startsWith('/history/')) {
      return serveFile(res, path.join(FRONTEND_DIR, 'index.html'), 200);
    }

    // Serve static assets inside frontend/ safely
    const safeRel = pathname.replace(/^\/+/, '');
    if (safeRel) {
      const candidate = path.resolve(FRONTEND_DIR, safeRel);
      if (candidate.startsWith(FRONTEND_DIR + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const isStaticAsset = safeRel.startsWith('css/') || safeRel.startsWith('js/') || safeRel.startsWith('images/') || safeRel.startsWith('spa-assets/');
        const cacheHeader = isStaticAsset ? 'public, max-age=3600' : 'no-cache';
        return serveFile(res, candidate, 200, cacheHeader);
      }
      if (!safeRel.includes('.')) {
        const htmlCandidate = path.resolve(FRONTEND_DIR, `${safeRel}.html`);
        if (htmlCandidate.startsWith(FRONTEND_DIR + path.sep) && fs.existsSync(htmlCandidate)) {
          return serveFile(res, htmlCandidate, 200);
        }
      }
    }

    return serveFile(res, path.join(FRONTEND_DIR, '404.html'), 404);
  } catch (err) {
    logger.error('http_request_error', { url: req.url, error: err?.message || String(err) });
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal server error');
  }
});

const io = new SocketServer(httpServer, {
  cors: { origin: false },
  maxHttpBufferSize: 64 * 1024,
  connectTimeout: 20000,
  pingTimeout: 25000,
  pingInterval: 15000,
  perMessageDeflate: false,
  httpCompression: false,
});

httpServer.keepAliveTimeout = 65_000;
httpServer.headersTimeout = 66_000;

const roomManager = setupSocketEngine(io);
registerRuntimeTelemetryRefs({ io, roomManager });

httpServer.on('error', (err) => {
  logger.error('http_server_error', { error: err?.message || String(err) });
  process.exit(1);
});

localStore.hydrateFromPostgres().catch((err) => {
  logger.warn('postgres_startup_hydrate_failed', { error: err?.message });
}).finally(() => {
httpServer.listen(port, '0.0.0.0', 2048, () => {
  logger.info('quizarena_server_ready', { port, mode: 'open-source-html-js', dataEngine: 'postgres_plus_local' });
  const backupIntervalMinutes = Math.max(5, Number(process.env.BACKUP_INTERVAL_MINUTES || 360));
  const backupTimer = setInterval(() => {
    createDatabaseBackup(localStore, 'scheduled').catch((err) => {
      logger.error('scheduled_backup_failed', { error: err?.message || String(err) });
    });
  }, backupIntervalMinutes * 60 * 1000);
  if (typeof backupTimer.unref === 'function') backupTimer.unref();

  let shuttingDown = false;
  const gracefulShutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown_initiated', { signal });
    clearInterval(backupTimer);
    if (roomManager && typeof roomManager.shutdown === 'function') {
      roomManager.shutdown();
    }
    try {
      await localStore.flush();
      await closePostgresPool();
    } catch {}
    io.close(() => {
      httpServer.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('uncaughtException', (err) => {
    logger.error('uncaught_exception_guarded', { error: err?.message || String(err) });
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled_rejection_guarded', { error: reason?.message || String(reason) });
  });
});
});
