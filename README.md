# Quiz Arena

A gaming-first educational quiz platform prototype built around the loop **create → invite → play → compete**.

## Run locally

```bash
pnpm install
pnpm dev
```

The custom Node process serves the Next.js app and the Socket.IO room engine on the same port. The app is configured for port `3000` in the managed Preview runtime.

## What’s in this prototype

- Discovery home with sample quizzes, category filters, search, and quick actions.
- Private quiz drafts with multiple-choice questions, one correct choice, explanations, hints, and per-question timers.
- Host flow with quiz selection, Speed Rush / Mystery Quest / Survival Arena / Team Clash modes, room code, and invitation link.
- Guest entry by code or invite link with nickname and avatar; no account needed for a basic game.
- Synchronized in-memory room with server-validated host actions, deadlines, answer scoring, hint penalties, feedback, and a final leaderboard.
- Responsive styling for phone and desktop.

## Prototype boundaries

This is a functional MVP prototype, not the production platform described in the architecture brief. Drafts are stored in the current browser’s local storage. Room state, guest tokens, timers, and scores live in one Node.js process and disappear if it restarts. There is no authentication, PostgreSQL/Neon persistence, durable result history, multi-instance coordination, moderation console, billing, institutional tooling, or production abuse controls. Do not use it with sensitive student data or present its scores as durable records.

Production hardening should add the requested durable database and migrations, Auth.js identity and authorization, a separate realtime deployment, durable event/session recovery, rate limiting, retention/deletion controls, moderation, and child-privacy/legal review before a public school rollout.

## Checks

```bash
pnpm typecheck
pnpm build
pnpm test:realtime
```
