# Andzee — Security Audit & Verification Report

**Date:** 2026-12-07  
**Classification:** **SECURE WITHIN TESTED SCOPE**

---

## 1. Verified Security Controls
- **Authentication & Sessions (`server/auth.mjs`, `server/api.mjs`)**:
  - Async `scrypt` password hashing with per-user random salt and `timingSafeEqual`.
  - `HttpOnly; SameSite=Lax` session cookies (`Secure` in production) with 64-char CSPRNG tokens and session rotation on password change/recovery.
  - Brute-force login lockout (`429 + Retry-After`), single-use password reset & email verification tokens, and Google OAuth `state` cookie verification.
- **API & Input Validation (`server/api.mjs`, `server/schemas.mjs`)**:
  - Strict Zod schema validation, 2 MB body-size limits, `Cache-Control: no-store` on `/api/*`, Origin CSRF checks, and owner-scoped quiz/classroom/profile authorization.
- **Multiplayer & Anti-Cheat (`server/engine.mjs`, `server/rooms.mjs`, `server/antiCheat.mjs`)**:
  - Server-authoritative timers, scoring, and answer-key withholding until `results`.
  - Host token & player token verification, cross-room event blocking, per-player option/question shuffling, nonce replay protection, temporary abuse cooldowns, and `HMAC-SHA256` match seals (`MATCH_SEAL_SECRET`).
- **Database & RLS (`supabase/migrations/001_initial_schema.sql`, `002_rls_policies.sql`, `003_vercel_serverless.sql`)**:
  - Row Level Security enabled on all user tables and serverless collections; service-role keys remain server-only.

## 2. Automated Security Test Results
- `node tests/static-safety-regressions.mjs` — **PASS**
- `node tests/security-hardening-p0-p1.mjs` — **PASS**
- `node tests/anti-cheat-and-controls.mjs` — **PASS**
- `node tests/production-readiness.mjs` — **PASS**
- `node tests/supabase-rls-and-migration.mjs` — **PASS** (including live Supabase PostgreSQL RLS isolation)
- `.github/workflows/ci.yml` — includes `pnpm audit --audit-level=high`

## 3. Remaining Limitations
- Single-instance in-memory rate limiting (`RateLimiter`) is not shared across multiple Vercel serverless instances.
- CSP currently allows `'unsafe-inline'` for inline page scripts.
