# Andzee — Automated Test Report

**Date:** 2026-12-06  
**Environment:** Node.js `v24.14.1` (Windows), `node_modules` installed  
**Verdict:** **READY WITH DOCUMENTED LIMITATIONS**

---

## 1. Executed Test Suites (20 / 20 Passed)

| Suite | Command | Result |
| :--- | :--- | :--- |
| Host-only quiz rules | `node tests/host-only-quiz-rules.mjs` | **PASS** (11/11) |
| Comprehensive platform audit | `node tests/comprehensive-audit-test.mjs` | **PASS** (14/14) |
| CSV parser | `node tests/csv-parser.mjs` | **PASS** |
| Static safety regressions | `node tests/static-safety-regressions.mjs` | **PASS** |
| Accessibility static checks | `node tests/accessibility-static.mjs` | **PASS** (13/13) |
| Streak UTC boundaries | `node tests/streak-boundaries.mjs` | **PASS** (5/5) |
| Realtime smoke | `node tests/realtime-smoke.mjs` | **PASS** |
| All 4 game modes & resilience | `node tests/modes-integration.mjs` | **PASS** |
| Full E2E lifecycle | `node tests/full-lifecycle.mjs` | **PASS** |
| Production readiness & security | `node tests/production-readiness.mjs` | **PASS** |
| Guest identity & account linking | `node tests/guest-identity-and-linking.mjs` | **PASS** (11/11) |
| Anti-cheat & host controls | `node tests/anti-cheat-and-controls.mjs` | **PASS** |
| Rate limiter & pagination | `node tests/rate-limiter-and-pagination.mjs` | **PASS** |
| Isolated backup & restore | `node tests/backup-restore-isolated.mjs` | **PASS** |
| Security hardening (P0/P1) | `node tests/security-hardening-p0-p1.mjs` | **PASS** |
| Sound effects & player roster | `node tests/sound-and-roster.mjs` | **PASS** |
| Frontend gaming pages | `node tests/frontend-gaming-pages.mjs` | **PASS** (14 routes) |
| Ecosystem & platform | `node tests/ecosystem-and-platform.mjs` | **PASS** |
| Community & lifecycle edge | `node tests/community-and-lifecycle-edge.mjs` | **PASS** |
| Deep lifecycle & adversarial | `node tests/deep-lifecycle-and-adversarial.mjs` | **PASS** |

---

## 2. Not Executed / Environment-Dependent

- `tests/supabase-rls-and-migration.mjs`: Requires a live PostgreSQL / Supabase instance (`DATABASE_URL`).
- `tests/load-scale.mjs` / `tests/multi-room-load.mjs`: 1,000-player distributed load benchmark should be run against the target production hardware.
