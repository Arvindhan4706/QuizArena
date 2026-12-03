import os from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const loopHistogram = monitorEventLoopDelay({ resolution: 20 });
loopHistogram.enable();

let prevCpu = process.cpuUsage();
let prevWall = process.hrtime.bigint();
let cachedCpuPercent = 0;
let runtimeRefs = { io: null, roomManager: null };

export function registerRuntimeTelemetryRefs({ io = null, roomManager = null } = {}) {
  runtimeRefs = { io, roomManager };
}

const cpuSampler = setInterval(() => {
  const nowWall = process.hrtime.bigint();
  const deltaWallUs = Number(nowWall - prevWall) / 1000;
  const deltaCpu = process.cpuUsage(prevCpu);
  prevCpu = process.cpuUsage();
  prevWall = nowWall;
  if (deltaWallUs > 0) {
    const cores = Math.max(1, os.cpus().length);
    const totalCpuUs = deltaCpu.user + deltaCpu.system;
    cachedCpuPercent = Number(Math.min(100, (totalCpuUs / (deltaWallUs * cores)) * 100).toFixed(1));
  }
}, 2000);
if (typeof cpuSampler.unref === 'function') cpuSampler.unref();

export function getServerCapacityTelemetry({ io = runtimeRefs.io, roomManager = runtimeRefs.roomManager, antiCheat = null } = {}) {
  const mem = process.memoryUsage();
  const rssMb = Math.round(mem.rss / (1024 * 1024));
  const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
  const heapTotalMb = Math.round(mem.heapTotal / (1024 * 1024));

  const nsToMs = (v) => Number((Number(v || 0) / 1e6).toFixed(2));
  const p50 = nsToMs(loopHistogram.percentile(50));
  const p95 = nsToMs(loopHistogram.percentile(95));
  const max = nsToMs(loopHistogram.max);

  let activePlayers = 0;
  let activeSpectators = 0;
  const activeRooms = roomManager?.rooms?.size || 0;
  if (roomManager?.rooms) {
    for (const rm of roomManager.rooms.values()) {
      activePlayers += rm.players?.size || 0;
      activeSpectators += rm.spectators?.size || 0;
    }
  }

  const activeConnections = io?.engine?.clientsCount ?? activePlayers + activeSpectators + activeRooms;
  const sysTotalMb = Math.round(os.totalmem() / (1024 * 1024));
  const sysFreeMb = Math.round(os.freemem() / (1024 * 1024));

  let loadStatus = 'healthy';
  if (p95 > 120 || sysFreeMb < 128) loadStatus = 'elevated';
  if (p95 > 350 || rssMb > 2048) loadStatus = 'overloaded';

  return {
    uptimeSeconds: Math.round(process.uptime()),
    activeConnections,
    activeRooms,
    activePlayers,
    activeSpectators,
    cpuPercent: cachedCpuPercent,
    logicalCores: os.cpus().length,
    memory: { rssMb, heapUsedMb, heapTotalMb, sysTotalMb, sysFreeMb },
    eventLoopLagMs: { p50, p95, max },
    loadStatus,
    ...(antiCheat ? { antiCheat } : {}),
  };
}
