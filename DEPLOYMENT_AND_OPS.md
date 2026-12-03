# Andzee — Production, Supabase, Anti-Cheat & Scaling Guide

## 1. Architecture Summary
- **Frontend (`frontend/`)**: HTML5, compiled Stitch CSS ([frontend/css/stitch.css](file:///d:/Class%2012/quizarena/frontend/css/stitch.css)), modular Vanilla JavaScript (`app.js`, `auth.js`, `create.js`, `room.js`, `pages.js`), PWA `manifest.json`, SVG icons, and Open Graph metadata under the **Andzee** brand.
- **Backend ([server.mjs](file:///d:/Class%2012/quizarena/server.mjs), `server/`)**: Node.js ESM HTTP server + Socket.IO authoritative multiplayer engine (`speed`, `mystery`, `survival`, `team`), REST API ([server/api.mjs](file:///d:/Class%2012/quizarena/server/api.mjs)), scrypt auth ([server/auth.mjs](file:///d:/Class%2012/quizarena/server/auth.mjs)), Anti-Cheat engine ([server/antiCheat.mjs](file:///d:/Class%2012/quizarena/server/antiCheat.mjs)), runtime event-loop/CPU/memory telemetry ([server/telemetry.mjs](file:///d:/Class%2012/quizarena/server/telemetry.mjs)), atomic JSON persistence ([server/db.mjs](file:///d:/Class%2012/quizarena/server/db.mjs)), and optional Supabase PostgreSQL driver ([server/postgres.mjs](file:///d:/Class%2012/quizarena/server/postgres.mjs)).
- **Database (`supabase/migrations/`)**: Normalized PostgreSQL schema (`001_initial_schema.sql`) and least-privilege Row Level Security policies (`002_rls_policies.sql`) persisting strictly **player identities (`id`, guest/linked status, optional email), nicknames/display names, avatars, total XP, total points, current levels, streaks, unlocked rewards, achievement unlocks, recovery hashes, and timestamps** — keeping quizzes, room state, temporary session history, classrooms, tournaments, and logs ephemeral in server memory (`PERSISTED_KEYS` in [server/db.mjs](file:///d:/Class%2012/quizarena/server/db.mjs)).

## 1A. Guest-First, Database-Optional Identity & Sync Architecture
- **Zero-Barrier Guest Entry (`POST /api/auth/guest`) & Unified Auth**: Players enter immediately with a nickname and avatar. The backend mints a cryptographically random UUID (`user.id`), an `HttpOnly; SameSite=Lax` cookie (`quizarena_session` — adding `; Secure` in production or HTTPS/reverse-proxy TLS requests, hashed in storage), and a one-time `QA-XXXX-XXXX-XXXX-XXXX` recovery code (stored only as a SHA-256 hash). Authentication stays on a single unified server system (`server/auth.mjs` scrypt + optional PostgreSQL `profiles`/`user_xp` sync) with zero competing auth layers and zero database requirement to play.
- **In-Memory Multiplayer & Room Cleanup**: Active rooms, codes, questions, timers, submitted answers, temporary leaderboards, and team assignments live strictly in `RoomManager` memory (`server/rooms.mjs`, no disk writes per tick/answer/question). Duplicate nicknames on join auto-disambiguate cleanly (`Name #2`). Disconnected lobby players (>10m), empty rooms (>10m), completed rooms (>15m), and stale rooms (>60m) are pruned automatically.
- **Credential Rotation & Revocation (`POST /api/auth/guest/recover`, `POST /api/auth/guest/rotate`, `POST /api/auth/logout`)**: Restoring via recovery code or rotating credentials revokes all prior session cookies immediately and issues a fresh session + replacement recovery code.
  - *Known Limitation*: Because unlinked guests have no verified email, clearing browser cookies *without* saving the one-time recovery code cannot automatically recover the prior guest profile.
- **Optional Account Linking (`POST /api/auth/link-account`) & Collisions**:
  - Linking to an unused email upgrades the guest identity seamlessly while keeping all XP, total points, level, rewards, and achievements intact.
  - Linking to an existing registered email requires password proof (bruteforce-locked) and never silently overwrites progress: the server returns `409 Conflict` with explicit `guestSummary` vs `targetSummary` payloads and requires the player to pick `merge_keep_target` (sums XP/points & deduplicates achievements/rewards), `keep_guest_progress`, or `cancel`.
  - Linked accounts can also safely unlink (`POST /api/auth/unlink-account`, password-verified), downgrading back to guest mode with a fresh recovery code while keeping progression.
- **Honest Cloud Sync Status & Shared Leaderboard**: Both guests and linked players compete on the same leaderboard (`/api/leaderboard`) with identical scoring rules. Every profile carries an honest server-computed `syncStatus` (`local_only` | `synced` | `pending_retry`) surfaced in `/profile`; failed PostgreSQL writes queue into `pendingSyncUserIds` (`POST /api/auth/sync` + 60s background retry) rather than fabricating saved state.
- **Server-Side Progression & RLS**: Client `PATCH /api/auth/profile` strips `xp`, `totalPoints`, `level`, `achievements`, and `unlockedRewards`. Rewards (`persistCompletedGame` + `rewardLedger`) are awarded idempotently on the server during Socket.IO match completion. In PostgreSQL (`002_rls_policies.sql`), clients have `SELECT`-only access to `user_xp`, `user_streaks`, and `user_achievements` and cannot escalate `role`, `is_guest`, or `account_linked`.

## 2. Supabase Free PostgreSQL Setup & Data Migration
1. Create a free project in Supabase and copy your PostgreSQL connection string (`DATABASE_URL` or `SUPABASE_DB_URL`) into `.env` (use [.env.example](file:///d:/Class%2012/quizarena/.env.example) as template).
2. Run migrations and migrate any existing local JSON records cleanly:
   ```bash
   pnpm migrate:supabase
   ```
   This script automatically creates a verified pre-migration JSON backup, runs all SQL migrations inside transactions, migrates entities atomically, validates record counts, and retains `data/local-quiz-arena.json` until verified.
3. Free-tier resource telemetry tracks live database size against `DB_STORAGE_LIMIT_MB` (default `500` MB) with configurable internal warning (`70%`) and critical (`85%`) alerts visible in `/api/health`, `/api/admin/diagnostics`, and `/admin`. Note: Supabase Free tier enforces its own upstream project limits and may change policies at any time; graceful degradation keeps local operations safe if cloud storage/network errors occur.

## 3. Backups & Disaster Recovery
- **Local JSON Backups**: `pnpm backup` / `pnpm restore-db <filename>` (atomic writes + SHA-256 checksums + retention pruning).
- **Supabase PostgreSQL Backups + Encrypted Off-Device Copy**:
  ```bash
  pnpm backup:pg
  ```
  Requires `pg_dump` in PATH and `DATABASE_URL`. Set `BACKUP_ENCRYPTION_KEY` and `OFFSITE_BACKUP_DIR` (e.g., an external mounted USB/network share/OneDrive folder) to automatically write AES-256-GCM `.sql.enc` off-device backups without exposing database passwords in code.
  **Limitation**: Storing backups only inside `data/backups/` on the same disk does not protect against hardware/disk failure; always configure `OFFSITE_BACKUP_DIR` for production self-hosting.

## 4. Deployment Guides
### Windows (Node.js 22+)
```powershell
copy .env.example .env
# Edit .env (set APP_URL, DATABASE_URL, optional GEMINI_API_KEY / SMTP)
pnpm install
pnpm start
```
### Linux / VPS (systemd or Docker)
```bash
cp .env.example .env
pnpm install --prod
NODE_ENV=production node server.mjs
```
Or via [Dockerfile](file:///d:/Class%2012/quizarena/Dockerfile):
```bash
docker build -t quizarena .
docker run -d -p 3000:3000 --env-file .env -v $(pwd)/data:/app/data quizarena
```
### Optional Zero-Cost Public Access (Cloudflare Tunnel)
Run `cloudflared tunnel --url http://localhost:3000` to expose your local server securely over HTTPS with WebSocket support.

## 5. Horizontal Scaling Architecture (Multi-Instance 1,000+ & Beyond)
- **Single-Instance Operating Model**: On one Node.js process, `RoomManager` holds live rooms/timers in RAM with coalesced broadcasts (top-50 snapshot cap above 60 players per room, 25–45 ms batching) and zero DB writes per answer/tick. Run repeatable multi-stage load tests via:
  ```bash
  node tests/load-scale.mjs --stages=100,250,500,750,1000
  # Dedicated staging soak (15-minute sustained benchmark on external load generator):
  node tests/load-scale.mjs --stages=1000 --duration-min=15 --allow-excessive
  ```
- **Scaling Beyond One Node (Authoritative Room Ownership)**:
  1. **Redis Pub/Sub / Socket.IO Redis Adapter Alone Is Not Enough**: `@socket.io/redis-adapter` broadcasts packets across nodes, *not* live in-memory `RoomManager` state or timers.
  2. **Authoritative Instance Ownership**: Each created room code maps in shared Redis (`room:owner:{CODE} -> instanceId` with TTL) to the single Node instance holding its timers and authoritative state.
  3. **Edge Sticky Sessions + Room Routing**: Reverse proxy (NGINX / Caddy / Cloudflare) pins WebSocket connections by cookie/PIN routing (`X-Andzee-Room`), or proxy nodes forward `room:create` / `player:join` to the owning instance over internal gRPC/HTTP RPC.
  4. **Zero-Cost Single-Node Default**: Redis is documented strictly for multi-node horizontal scale and is *not* required for standard open-source self-hosting.
- **Database Mode**: When `DATABASE_URL` is unset, Andzee runs safely on `data/local-quiz-arena.json`; connecting live Supabase requires supplying `.env` credentials and running `pnpm migrate:supabase`.
