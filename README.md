# Andzee

An open-source, guest-first real-time multiplayer quiz platform where anyone can create custom quizzes, host live rooms with a 6-character PIN, and compete across four game modes without paywalls or institutional barriers.

## Architecture

- **Frontend (`frontend/`)**: Clean static HTML5, CSS (`frontend/css/stitch.css`), and modular vanilla JavaScript (`frontend/js/`).
  - **Dark Arena Theme** (`#111318`, `#191D24`, `#C7F36B`) for Home, Join, Host, Library, Classrooms, Tournaments, Friends/Clans, Live Match Room, and Profile.
  - **Light Authoring Studio** (`#F7F7F2`, `#FFFFFF`, `#4B6700`) for Quiz Creation, CSV Import, Quality Checks, Preview, and optional Gemini AI drafts (`create.html`).
- **Backend (`server.mjs`, `server/`)**: Zero-build Node.js HTTP REST API + Socket.IO authoritative multiplayer engine (`Speed Rush`, `Mystery Quest`, `Survival Arena`, `Team Clash`) + atomic JSON persistence (`data/local-quiz-arena.json`) + SHA-256 verified backups.

## Quick Start

```bash
pnpm start
```

Open `http://localhost:3000`.

## Running Tests

With the server running (`node server.mjs`):

```bash
pnpm test
```
