import type { ModeId, GameSettings, QuestionType } from "./types";

export type ShapeName = "triangle" | "diamond" | "circle" | "square";

/** The four iconic answer tiles. */
export const ANSWER_STYLES: { bg: string; hex: string; shape: ShapeName; name: string }[] = [
  { bg: "bg-k-red", hex: "#E21B3C", shape: "triangle", name: "Red" },
  { bg: "bg-k-blue", hex: "#1368CE", shape: "diamond", name: "Blue" },
  { bg: "bg-k-yellow", hex: "#D89E00", shape: "circle", name: "Yellow" },
  { bg: "bg-k-green", hex: "#26890C", shape: "square", name: "Green" },
];

/** True/False uses blue diamond for True and red triangle for False. */
export function answerStyle(index: number, type: QuestionType) {
  if (type === "truefalse") return index === 0 ? ANSWER_STYLES[1] : ANSWER_STYLES[0];
  return ANSWER_STYLES[index % 4];
}

export interface ModeMeta {
  id: ModeId;
  name: string;
  badge: string;
  tagline: string;
  desc: string;
  hex: string;
  bg: string;
  shape: ShapeName;
  rules: string[];
}

export const MODE_META: Record<ModeId, ModeMeta> = {
  speed: {
    id: "speed",
    name: "Speed Rush",
    badge: "Streak multipliers",
    tagline: "Fastest finger wins",
    desc: "Fastest correct answers stack combo multipliers up to 2.5x points.",
    hex: "#E21B3C",
    bg: "bg-k-red",
    shape: "triangle",
    rules: [
      "Correct answers earn up to 1,000 pts. The faster you answer, the more you get.",
      "Each correct answer in a row adds +0.25x to your streak multiplier, up to 2.5x.",
      "The fastest correct answer each round gets a +100 Fastest Finger bonus.",
    ],
  },
  mystery: {
    id: "mystery",
    name: "Mystery Quest",
    badge: "Progressive clues",
    tagline: "Deduce, then lock it in",
    desc: "Reveal progressive clues mid-round (-35 pts each) before locking your guess.",
    hex: "#1368CE",
    bg: "bg-k-blue",
    shape: "diamond",
    rules: [
      "Unlock up to 3 progressive clues while the question is live.",
      "Every clue you reveal costs 35 pts, so only reveal what you need.",
      "Correct answers still get the normal speed-based points.",
    ],
  },
  survival: {
    id: "survival",
    name: "Survival Arena",
    badge: "Elimination battle",
    tagline: "Last player standing",
    desc: "Every player starts with 3 lives. Mistakes drain hearts until one player is left.",
    hex: "#D89E00",
    bg: "bg-k-yellow",
    shape: "circle",
    rules: [
      "Everyone starts with 3 lives. The host can set anywhere from 1 to 5.",
      "A wrong answer, or no answer, costs 1 life.",
      "Players who are out keep watching. The last survivor wins.",
    ],
  },
  team: {
    id: "team",
    name: "Team Clash",
    badge: "Squad combos",
    tagline: "Crimson vs Cobalt",
    desc: "Auto-balanced Crimson vs Cobalt squads compete with synchronized team streaks.",
    hex: "#26890C",
    bg: "bg-k-green",
    shape: "square",
    rules: [
      "Players are split evenly into Crimson and Cobalt squads.",
      "When at least half a squad answers correctly, that squad's streak grows.",
      "Each streak level gives every correct squad member +50 pts (max +250).",
    ],
  },
};

export const MODE_LIST: ModeId[] = ["speed", "mystery", "survival", "team"];

export const TEAM_META = {
  crimson: { name: "Crimson", hex: "#E21B3C", bg: "bg-k-red", light: "bg-red-50", text: "text-k-red" },
  cobalt: { name: "Cobalt", hex: "#1368CE", bg: "bg-k-blue", light: "bg-blue-50", text: "text-k-blue" },
} as const;

export const COVER_THEMES: string[] = [
  "linear-gradient(135deg, #46178F 0%, #864CBF 100%)",
  "linear-gradient(135deg, #E21B3C 0%, #FF6B8B 100%)",
  "linear-gradient(135deg, #1368CE 0%, #36B5FF 100%)",
  "linear-gradient(135deg, #D89E00 0%, #FFC94A 100%)",
  "linear-gradient(135deg, #26890C 0%, #7ED957 100%)",
  "linear-gradient(135deg, #0AA3A3 0%, #4FE0CF 100%)",
  "linear-gradient(135deg, #FF6A00 0%, #FFB347 100%)",
  "linear-gradient(135deg, #25076B 0%, #1368CE 100%)",
];

export const SUBJECTS = [
  "General",
  "Geography",
  "Science",
  "Technology",
  "History",
  "Math",
  "Animals",
  "Entertainment",
  "Food",
  "Sports",
  "Language",
  "Art",
];

export const TIME_LIMITS = [5, 10, 20, 30, 45, 60, 90, 120];

export const AVATARS = [
  "🦊", "🐼", "🐸", "🦁", "🐯", "🐨", "🐵", "🐙", "🦄", "🐲", "🐧", "🦉",
  "🐝", "🐳", "🦖", "🐱", "🐶", "🐰", "🤖", "👾", "👻", "🦩", "🐢", "🦔",
];

const LEGACY_AVATAR_MAP: Record<string, string> = {
  kaelen: "🦊",
  ananya: "🐼",
  dev: "🦁",
  freya: "🦉",
  mateo: "🐯",
  sora: "🐧",
  jules: "🐙",
  ren: "🐸",
  valeria: "🤖",
  aurelius: "🐲",
  "dr-evelyn": "🦄",
  tariq: "🐨",
};

export function normalizeAvatarEmoji(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return AVATARS[0];
  const mapped = LEGACY_AVATAR_MAP[s.toLowerCase()];
  if (mapped) return mapped;
  if (s.length <= 4 && !/^[a-z0-9_-]+$/i.test(s)) return s;
  return AVATARS[0];
}

export const MEDIA_EMOJIS = [
  "🌍", "🗺️", "🏛️", "🚀", "🪐", "🔭", "🧪", "🧬", "💻", "🤖", "📱", "🧮",
  "📐", "➗", "🦁", "🐘", "🐋", "🦜", "🎬", "🎵", "🎮", "🏆", "⚽", "🏀",
  "🍕", "🍣", "🌮", "🍎", "📚", "✏️", "🎨", "🗽", "🏰", "⚡", "🔥", "💡",
  "❓", "🧠", "🌋", "🌊", "❄️", "☀️", "🌈", "💎", "🎉", "🕹️", "🧩", "🎯",
];

export const BOT_NAMES = [
  "QuizWhiz", "BrainyBee", "PixelPanda", "NovaNerd", "TriviaTitan", "SnackAttack",
  "CaptainClue", "LunaLogic", "MightyMango", "ZapZebra", "FactFox", "TurboTaco",
  "GeniusGecko", "RocketRaven", "ByteBuddy", "Kwizzard", "DoodleDuck", "PuzzlePup",
  "SirSmarts", "MaxMind", "CosmoKid", "JellyBean", "NachoNinja", "WaffleWiz",
  "ProfPickle", "SushiSam", "AceAvocado", "BlitzBunny", "MochiMuse", "DinoDash",
];

const NICK_ADJ = ["Sunny", "Brave", "Witty", "Jolly", "Speedy", "Lucky", "Clever", "Mighty", "Cosmic", "Fuzzy", "Zesty", "Snappy", "Bouncy", "Turbo"];
const NICK_NOUN = ["Otter", "Panda", "Falcon", "Koala", "Tiger", "Llama", "Narwhal", "Phoenix", "Badger", "Comet", "Dolphin", "Yeti", "Gecko", "Pretzel"];

export const DEFAULT_SETTINGS: GameSettings = {
  maxPlayers: 60,
  lives: 3,
  antiCheat: "standard",
  shuffleOptions: false,
  shuffleQuestions: false,
  bots: 0,
  botSkill: "normal",
  displayMode: "smartboard_only",
  progressionMode: "manual",
  smartBoardMode: true,
};

/* ---------- helpers ---------- */

export function uid(prefix = ""): string {
  return prefix + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function generatePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function randomNickname(): string {
  return pick(NICK_ADJ) + pick(NICK_NOUN) + Math.floor(Math.random() * 90 + 10);
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function getYoutubeEmbed(url?: string): string | null {
  const s = String(url || "").trim();
  const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export function isVideoUrl(media?: string): boolean {
  if (!media) return false;
  const s = media.trim();
  return Boolean(getYoutubeEmbed(s)) || /\.(mp4|webm|ogg)(\?|$)/i.test(s);
}

export function isImageUrl(media?: string): boolean {
  if (!media) return false;
  const s = media.trim();
  if (isVideoUrl(s)) return false;
  return /^(https?:|data:image|\/)/i.test(s);
}
