# Andzee — 1,000-Player Load & Scalability Verdict

**Date:** 2026-12-07  
**Git Commit:** `d0eaf1d`  
**Host Hardware:** 12 logical CPUs (12th Gen Intel Core i5-1235U), 7.69 GB RAM  
**Target Tested:** Single-instance `node server.mjs` (`http://127.0.0.1:3000`) via `node tests/load-scale.mjs --stages=100,250,500,750,1000`

---

## Verdict: **SINGLE-INSTANCE PASS ONLY**

Andzee's single-instance Socket.IO engine (`node server.mjs`) handled **1,000 concurrent players across 10 rooms** (all 4 game modes) with **0% error rate**, **1,000/1,000 joins**, **1,000/1,000 answers**, **0 unexpected disconnects**, and **240 MB server RSS**.

However, **distributed multi-instance scaling** (and **1,000-player load on Vercel serverless**) is **NOT TESTED** and is constrained by:
- Single-instance `server.mjs` stores live room state in process RAM (no Redis adapter / shared room state).
- Vercel serverless (`api/index.js`) uses HTTP polling (`/api/realtime/poll`) + PostgreSQL row locks, which is suited for normal rooms rather than 1,000-player WebSocket bursts.

---

## Measured Stage Results

| Players | Rooms | Modes | Joins OK | Answers OK | Error Rate | P50 (ms) | P95 (ms) | P99 (ms) | Answer P95 (ms) | Server RSS | Loop Lag P95 | Unexpected Disconnects |
| ---: | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 1 | `speed` | 100/100 | 100/100 | 0% | 52 | 465 | 553 | 54 | 78 MB | 44.27 ms | 0 |
| 250 | 3 | `speed,mystery,survival` | 250/250 | 250/250 | 0% | 120 | 941 | 1036 | 128 | 101 MB | 77.99 ms | 0 |
| 500 | 5 | `speed,mystery,survival,team` | 500/500 | 500/500 | 0% | 876 | 5478 | 5711 | 823 | 81 MB | 136.84 ms | 0 |
| 750 | 8 | `speed,mystery,survival,team` | 750/750 | 750/750 | 0% | 291 | 4346 | 4564 | 294 | 200 MB | 147.98 ms | 0 |
| 1,000 | 10 | `speed,mystery,survival,team` | 1000/1000 | 1000/1000 | 0% | 292 | 2404 | 2560 | 295 | 240 MB | 152.31 ms | 0 |
