# Andzee — Client Handover Guide

## 1. Overview
Andzee is an open-source, guest-first real-time multiplayer quiz platform built with vanilla HTML/CSS/JS on the frontend and native Node.js `node:http` + Socket.IO on the backend (plus a Vercel serverless adapter in `api/index.js`), with local JSON persistence (`data/local-quiz-arena.json`) and PostgreSQL/Supabase support.

## 2. Key Fixes Completed Before Handover
- **Durable Local Persistence (`server/db.mjs`)**: Expanded `PERSISTED_KEYS` to persist `categories`, `quizzes`, `questions`, `quizVersions`, `gameSessions`, `gameParticipants`, `classrooms`, `classroomMembers`, `classroomAssignments`, `classroomAssignmentProgress`, `tournaments`, `friendships`, `clans`, `rewardLedger`, `contentReports`, and `auditLogs`.
- **Docker Migration Packaging (`Dockerfile`)**: Added `COPY --chown=quizarena:nodejs supabase ./supabase` to the production runner stage.
- **Security Hardening (`server/antiCheat.mjs`, `server/auth.mjs`, `server/api.mjs`)**:
  - Upgraded `computeMatchSeal` from unkeyed SHA-256 to `HMAC-SHA256` (`MATCH_SEAL_SECRET`).
  - Converted `hashPassword` and `verifyPassword` to non-blocking async `scrypt`.
- **SEO & PWA (`frontend/robots.txt`, `frontend/sitemap.xml`, `frontend/manifest.json`)**: Added `robots.txt` and `sitemap.xml`, and aligned `manifest.json` theme/background colors (`#111318` / `#c7f36b`) and icons.

## 3. Startup Instructions
```bash
# 1. Install dependencies
pnpm install

# 2. Start the server (defaults to PORT=3000)
node server.mjs
```

## 4. Known Limitations
- **Horizontal Scaling**: Live room state is in-memory on a single Node.js instance; multi-instance scaling requires a shared Socket.IO adapter (e.g., Redis).
- **Load Benchmarking**: 1,000-player capacity has not yet been benchmarked on target production hardware.
- **PostgreSQL/Supabase**: Optional; requires setting `DATABASE_URL` and running `node scripts/migrate-to-supabase.mjs`.
