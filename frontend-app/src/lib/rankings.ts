import { apiFetch } from "./api";
import { normalizeAvatarEmoji } from "./meta";
import { getHistory, getProfile } from "./store";

export interface RankRow {
  name: string;
  avatar: string;
  points: number;
  games: number;
  me: boolean;
}

let cachedRows: RankRow[] = [];
const listeners = new Set<() => void>();
let fetching = false;

export async function refreshRankings(): Promise<RankRow[]> {
  if (fetching) return cachedRows;
  fetching = true;
  try {
    const res = await apiFetch<{
      ok: boolean;
      leaderboard?: Array<{
        name?: string;
        nickname?: string;
        avatar?: string;
        totalPoints?: number;
        totalScore?: number;
        points?: number;
        xp?: number;
        gamesPlayed?: number;
        games?: number;
        gamesWon?: number;
        isMe?: boolean;
      }>;
    }>("/api/leaderboard");
    if (res.ok && Array.isArray(res.data.leaderboard)) {
      cachedRows = res.data.leaderboard
        .map((r) => ({
          name: String(r.name || r.nickname || "Player"),
          avatar: normalizeAvatarEmoji(r.avatar),
          points: Number(r.totalPoints ?? r.xp ?? r.totalScore ?? r.points ?? 0),
          games: Number(r.gamesPlayed ?? r.games ?? r.gamesWon ?? 0),
          me: Boolean(r.isMe),
        }))
        .filter((r) => r.points > 0 || r.games > 0);
      listeners.forEach((cb) => cb());
    }
  } catch {
    /* keep honest empty state */
  } finally {
    fetching = false;
  }
  return cachedRows;
}

export function weeklyRankings(): RankRow[] {
  if (cachedRows.length > 0) return cachedRows;
  const weekAgo = Date.now() - 7 * 86_400_000;
  const mine = getHistory().filter((h) => h.role === "player" && h.playedAt >= weekAgo);
  if (mine.length === 0) return [];
  const profile = getProfile();
  return [
    {
      name: profile.nickname,
      avatar: profile.avatar,
      points: mine.reduce((s, h) => s + h.score, 0),
      games: mine.length,
      me: true,
    },
  ];
}
