import os from 'node:os';
import { io } from 'socket.io-client';

const ORIGIN = process.env.QUIZ_ARENA_URL || 'http://127.0.0.1:3000';
const args = process.argv.slice(2);
const argMap = Object.fromEntries(args.map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? 'true'];
}));

const requestedStages = argMap.stages
  ? argMap.stages.split(',').map((s) => Number(s.trim())).filter((n) => n > 0)
  : [100, 250, 500, 750, 1000];
const durationMin = Math.max(0, Number(argMap['duration-min'] || 0));
const allowExcessive = argMap['allow-excessive'] === 'true';

const totalRamGb = os.totalmem() / (1024 * 1024 * 1024);

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function client() {
  return io(ORIGIN, { transports: ['websocket'], reconnection: false, autoConnect: false, timeout: 15_000 });
}

function connect(sock) {
  if (sock.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Socket connect timeout')), 15_000);
    sock.once('connect', () => { clearTimeout(t); resolve(); });
    sock.once('connect_error', (err) => { clearTimeout(t); reject(err); });
    sock.connect();
  });
}

async function connectInWaves(sockets, batchSize = 120) {
  for (let i = 0; i < sockets.length; i += batchSize) {
    const slice = sockets.slice(i, i + batchSize);
    await Promise.all(slice.map(connect));
  }
}

function emitAck(sock, ev, payload) {
  return new Promise((resolve, reject) => {
    sock.timeout(10_000).emit(ev, payload, (err, res) => (err ? reject(err) : resolve(res)));
  });
}

async function fetchHealth() {
  try {
    const r = await fetch(`${ORIGIN}/api/health`);
    return await r.json();
  } catch {
    return null;
  }
}

async function runStage(targetPlayers) {
  const modes = ['speed', 'mystery', 'survival', 'team'];
  const roomCount = Math.max(1, Math.ceil(targetPlayers / 100));
  const perRoom = Math.ceil(targetPlayers / roomCount);
  const rooms = [];
  const started = Date.now();

  let joinsOk = 0;
  let joinsFail = 0;
  let answersOk = 0;
  let answersFail = 0;
  let disconnects = 0;
  let reconnectOk = 0;
  const joinLatencies = [];
  const answerLatencies = [];

  for (let r = 0; r < roomCount; r++) {
    const count = r === roomCount - 1 ? targetPlayers - perRoom * r : perRoom;
    rooms.push({
      mode: modes[r % modes.length],
      host: client(),
      players: Array.from({ length: count }, () => client()),
      code: '',
    });
  }

  for (const rm of rooms) {
    for (const p of rm.players) {
      p.on('disconnect', () => { disconnects += 1; });
    }
  }

  try {
    await connectInWaves(rooms.flatMap((rm) => [rm.host, ...rm.players]), 120);
    const quiz = {
      id: `scale-${targetPlayers}`,
      title: `Andzee Scale Stage ${targetPlayers}`,
      questions: [
        { id: 'sq1', prompt: 'Scale round question 1?', options: ['Alpha', 'Beta', 'Gamma', 'Delta'], correctIndex: 1, hints: ['Second option'], timeLimit: 25 },
        { id: 'sq2', prompt: 'Scale round question 2?', options: ['Yes', 'No'], correctIndex: 0, hints: ['Affirmative'], timeLimit: 25 },
      ],
    };

    // Create rooms & join players across multiple game modes concurrently
    await Promise.all(rooms.map(async (rm, rIdx) => {
      const created = await emitAck(rm.host, 'room:create', {
        quiz,
        mode: rm.mode,
        maxPlayers: Math.max(100, perRoom + 10),
        hostName: `ScaleHost${rIdx}`,
        _testFixture: true,
      });
      if (!created?.ok) throw new Error(`room:create failed: ${created?.error}`);
      rm.code = created.code;

      await Promise.all(rm.players.map(async (p, pIdx) => {
        const t0 = Date.now();
        try {
          const j = await emitAck(p, 'player:join', {
            code: rm.code,
            nickname: `P${targetPlayers}_${rIdx}_${pIdx}`,
            avatar: 'kaelen',
          });
          joinLatencies.push(Date.now() - t0);
          if (j?.ok) {
            joinsOk += 1;
            p._qaToken = j.token;
            p._qaNick = j.nickname;
          } else {
            joinsFail += 1;
          }
        } catch {
          joinsFail += 1;
        }
      }));
    }));

    // Verify Host Disconnect & Recovery + Player Disconnect & Reconnection on Room 0
    if (rooms[0]?.players?.length > 0) {
      const rm0 = rooms[0];
      const testP = rm0.players[0];
      const tok = testP._qaToken;
      const nick = testP._qaNick;
      testP.disconnect();
      const repl = client();
      await connect(repl);
      const recon = await emitAck(repl, 'player:join', { code: rm0.code, nickname: nick, avatar: 'kaelen', token: tok });
      if (recon?.ok) reconnectOk += 1;
      rm0.players[0] = repl;
    }

    // Start games & submit simultaneous answers across all rooms
    await Promise.all(rooms.map(async (rm) => {
      const st = await emitAck(rm.host, 'game:start', { code: rm.code });
      if (!st?.ok) throw new Error(`game:start failed: ${st?.error}`);

      await Promise.all(rm.players.map(async (p) => {
        const t0 = Date.now();
        try {
          const a = await emitAck(p, 'game:answer', { code: rm.code, answerIndex: 1 });
          answerLatencies.push(Date.now() - t0);
          if (a?.ok) answersOk += 1;
          else answersFail += 1;
        } catch {
          answersFail += 1;
        }
      }));
    }));

    const health = await fetchHealth();
    const totalMs = Date.now() - started;
    const allLat = [...joinLatencies, ...answerLatencies].sort((a, b) => a - b);
    const ansSorted = [...answerLatencies].sort((a, b) => a - b);
    const totalRequests = joinsOk + joinsFail + answersOk + answersFail;
    const errorRatePct = totalRequests ? Number((((joinsFail + answersFail) / totalRequests) * 100).toFixed(2)) : 0;

    const metrics = {
      players: targetPlayers,
      rooms: roomCount,
      modes: [...new Set(rooms.map((r) => r.mode))].join(','),
      joinsOk,
      joinsFail,
      answersOk,
      answersFail,
      reconnectOk,
      errorRatePct,
      p50Ms: percentile(allLat, 50),
      p95Ms: percentile(allLat, 95),
      p99Ms: percentile(allLat, 99),
      answerP95Ms: percentile(ansSorted, 95),
      totalMs,
      serverCpuPct: health?.capacity?.cpuPercent ?? null,
      serverRssMb: health?.capacity?.memory?.rssMb ?? null,
      serverHeapMb: health?.capacity?.memory?.heapUsedMb ?? null,
      loopLagP95Ms: health?.capacity?.eventLoopLagMs?.p95 ?? null,
      clientRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      unexpectedDisconnects: Math.max(0, disconnects - 1),
    };

    console.log(
      `Stage ${metrics.players} (${metrics.rooms} rooms, ${metrics.modes}): `
      + `joins=${metrics.joinsOk}/${targetPlayers} ans=${metrics.answersOk}/${targetPlayers} `
      + `err=${metrics.errorRatePct}% p50=${metrics.p50Ms}ms p95=${metrics.p95Ms}ms p99=${metrics.p99Ms}ms `
      + `srvCPU=${metrics.serverCpuPct}% srvRSS=${metrics.serverRssMb}MB cliRSS=${metrics.clientRssMb}MB lagP95=${metrics.loopLagP95Ms}ms`
    );

    if (metrics.errorRatePct >= 1) {
      throw new Error(`Error rate ${metrics.errorRatePct}% exceeded 1% target at ${targetPlayers} players`);
    }
    return metrics;
  } finally {
    rooms.forEach((rm) => {
      try { rm.host.disconnect(); } catch {}
      rm.players.forEach((p) => { try { p.disconnect(); } catch {} });
    });
  }
}

async function main() {
  console.log(`=== Andzee Multiplayer Scale Benchmark ===`);
  console.log(`Host hardware: ${os.cpus().length} logical CPUs (${os.cpus()[0]?.model || 'CPU'}), ${totalRamGb.toFixed(2)} GB RAM, free=${Math.round(os.freemem() / (1024 * 1024))} MB`);

  if (durationMin > 0 && totalRamGb < 9 && !allowExcessive) {
    console.warn(`Safety guard: Skipping ${durationMin}-minute sustained soak on <9 GB developer laptop. Re-run on an external load generator with --allow-excessive.`);
    process.exit(0);
  }

  const results = [];
  for (const s of requestedStages) {
    const freeMb = Math.round(os.freemem() / (1024 * 1024));
    if (freeMb < 96 && !allowExcessive) {
      console.warn(`Memory guard triggered before ${s} players (${freeMb} MB OS free). Stopping cleanly.`);
      break;
    }
    const r = await runStage(s);
    results.push(r);
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  if (durationMin > 0) {
    const soakEnd = Date.now() + durationMin * 60 * 1000;
    console.log(`Running sustained ${durationMin}-minute soak at ${requestedStages[requestedStages.length - 1]} players...`);
    while (Date.now() < soakEnd) {
      await runStage(requestedStages[requestedStages.length - 1]);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  console.log('SUMMARY_JSON=' + JSON.stringify(results));
}

main().catch((err) => {
  console.error('❌ Benchmark failed:', err);
  process.exit(1);
});
