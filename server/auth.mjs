import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

export const COOKIE_NAME = 'quizarena_session';
export const SESSION_DURATION_MS = 365 * 24 * 60 * 60 * 1000;

const buckets = new Map();
const loginFailures = new Map();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;
const LOGIN_LOCKOUT_MS = 15 * 60_000;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = await scryptAsync(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(password, combinedHash) {
  try {
    const [salt, key] = String(combinedHash || '').split(':');
    if (!salt || !key) return false;
    const keyBuffer = Buffer.from(key, 'hex');
    const derivedKey = await scryptAsync(password, salt, 64);
    return timingSafeEqual(keyBuffer, derivedKey);
  } catch {
    return false;
  }
}

export function generateToken() {
  return randomBytes(32).toString('hex');
}

export function generateGuestRecoveryCode() {
  const hex = randomBytes(8).toString('hex').toUpperCase();
  return `QA-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export function hashToken(rawToken) {
  return createHash('sha256').update(String(rawToken)).digest('hex');
}

export function parseCookieHeader(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function isTrustedProxy(remoteAddr) {
  const raw = process.env.TRUSTED_PROXIES?.trim();
  if (!raw || !remoteAddr) return false;
  const normalized = String(remoteAddr).replace(/^::ffff:/, '').trim();
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*')) return true;
  if (list.includes('loopback') && (normalized === '127.0.0.1' || normalized === '::1')) return true;
  return list.includes(normalized) || list.includes(remoteAddr);
}

export function getClientIp(req) {
  const remote = req.socket?.remoteAddress || 'unknown';
  if (isTrustedProxy(remote)) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim().slice(0, 64);
    }
  }
  return String(remote).replace(/^::ffff:/, '') || 'unknown';
}

export function checkRateLimit(key, limit, windowMs) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, limit, remaining: Math.max(0, limit - 1), resetAt, retryAfterSeconds: 0 };
  }
  if (current.count >= limit) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: current.resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return { allowed: true, limit, remaining: Math.max(0, limit - current.count), resetAt: current.resetAt, retryAfterSeconds: 0 };
}

export function checkLoginLockout(email) {
  const key = String(email || '').trim().toLowerCase();
  const entry = loginFailures.get(key);
  if (!entry) return { locked: false, retryAfterSeconds: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
  }
  if (now - entry.firstFailureAt > LOGIN_FAILURE_WINDOW_MS) {
    loginFailures.delete(key);
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordLoginFailure(email) {
  const key = String(email || '').trim().toLowerCase();
  const now = Date.now();
  const cur = loginFailures.get(key);
  if (!cur || now - cur.firstFailureAt > LOGIN_FAILURE_WINDOW_MS) {
    loginFailures.set(key, { count: 1, firstFailureAt: now, lockedUntil: 0 });
    return { locked: false, retryAfterSeconds: 0 };
  }
  cur.count += 1;
  if (cur.count >= MAX_LOGIN_FAILURES) {
    cur.lockedUntil = now + LOGIN_LOCKOUT_MS;
    return { locked: true, retryAfterSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000) };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function clearLoginFailures(email) {
  loginFailures.delete(String(email || '').trim().toLowerCase());
}
