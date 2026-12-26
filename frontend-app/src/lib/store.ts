import { useSyncExternalStore } from "react";
import { SEED_QUIZZES } from "./seed";
import { apiFetch, setSessionBearer, type AuthUser } from "./api";
import type { Difficulty, HistoryEntry, Profile, Question, QuestionType, Quiz } from "./types";
import { AVATARS, isVideoUrl, normalizeAvatarEmoji, pick, uid } from "./meta";

let version = 0;
const listeners = new Set<() => void>();
function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

let currentUser: AuthUser | null = null;
let authLoaded = false;
let cloudQuizzes: Quiz[] = [];
let publicQuizzes: Quiz[] = [];
let historyCache: HistoryEntry[] = [];
let soundOn = true;
let draftQuiz: Quiz | null = null;

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeSession(key: string, val: unknown) {
  try {
    if (val === null || val === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* ignore */
  }
}

export function getDeviceId(): string {
  try {
    let id = sessionStorage.getItem("qa_device_id");
    if (!id) {
      id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : uid("dev_");
      sessionStorage.setItem("qa_device_id", id);
    }
    return id;
  } catch {
    return uid("dev_");
  }
}

function mapServerQuestion(q: Record<string, unknown>, idx: number): Question {
  const rawType = String(q.type || "mcq");
  let type: QuestionType = "quiz";
  if (rawType === "poll" || rawType === "type_answer" || rawType === "slider" || rawType === "ordering" || rawType === "word_cloud") {
    type = rawType;
  } else if (
    Array.isArray(q.options) &&
    q.options.length === 2 &&
    String(q.options[0]).toLowerCase() === "true" &&
    String(q.options[1]).toLowerCase() === "false"
  ) {
    type = "truefalse";
  }
  const opts = Array.isArray(q.options) ? q.options.map((o) => String(o ?? "")) : [];
  const ci = Array.isArray(q.correctIndices) && q.correctIndices.length > 0
    ? q.correctIndices.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 0)
    : [Number.isInteger(q.correctIndex) ? Number(q.correctIndex) : 0];
  const mediaUrl = typeof q.mediaUrl === "string" ? q.mediaUrl : "";
  return {
    id: String(q.id || `q_${idx + 1}`),
    type,
    text: String(q.prompt || q.text || ""),
    options: opts,
    correct: ci.length ? ci : [0],
    acceptedAnswers: Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers.map(String) : [],
    sliderMin: typeof q.sliderMin === "number" ? q.sliderMin : 0,
    sliderMax: typeof q.sliderMax === "number" ? q.sliderMax : 100,
    sliderCorrect: typeof q.sliderCorrect === "number" ? q.sliderCorrect : 50,
    sliderTolerance: typeof q.sliderTolerance === "number" ? q.sliderTolerance : 5,
    explanation: typeof q.explanation === "string" ? q.explanation : "",
    timeLimit: Number(q.timeLimit) || 20,
    points: "standard",
    clues: Array.isArray(q.hints) ? q.hints.map(String) : [],
    media: mediaUrl || undefined,
    mediaType: q.mediaType === "video" || isVideoUrl(mediaUrl) ? "video" : mediaUrl ? "image" : "none",
  };
}

function mapServerQuiz(raw: Record<string, unknown>, idx = 0): Quiz {
  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((q, i) => mapServerQuestion(q as Record<string, unknown>, i))
    : [];
  const emojis = ["🚀", "💻", "🏛️", "🎬", "🧪", "🌍", "⚡", "🎯"];
  const coverUrl = typeof raw.coverUrl === "string" ? raw.coverUrl : "";
  const createdAt = raw.createdAt ? new Date(String(raw.createdAt)).getTime() : Date.now();
  const updatedAt = raw.updatedAt ? new Date(String(raw.updatedAt)).getTime() : createdAt;
  return {
    id: String(raw.id),
    title: String(raw.title || "Untitled quiz"),
    description: String(raw.description || ""),
    subject: String(raw.subject || "General"),
    difficulty: (["Easy", "Medium", "Hard"].includes(String(raw.difficulty)) ? String(raw.difficulty) : "Medium") as Difficulty,
    cover: {
      emoji: emojis[idx % emojis.length],
      theme: idx % 8,
      ...(coverUrl ? { imageUrl: coverUrl } : {}),
    },
    coverUrl,
    questions,
    author: String(raw.creatorName || currentUser?.name || "You"),
    plays: Number(raw.plays || 0),
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    isSeed: false,
    isPublished: raw.isPublished !== false,
    creatorId: raw.creatorId ? String(raw.creatorId) : null,
  };
}

function toServerPayload(quiz: Quiz) {
  return {
    ...(quiz.id && !quiz.id.startsWith("qz_") && !quiz.id.startsWith("seed-") ? { id: quiz.id } : {}),
    title: quiz.title.trim(),
    description: quiz.description || "",
    ...(quiz.coverUrl || quiz.cover?.imageUrl ? { coverUrl: quiz.coverUrl || quiz.cover?.imageUrl } : {}),
    subject: quiz.subject || "General",
    difficulty: quiz.difficulty || "Medium",
    isPublished: quiz.isPublished !== false,
    questions: quiz.questions.map((q, idx) => {
      const serverType = q.type === "quiz" || q.type === "truefalse" ? "mcq" : q.type;
      const cleanOpts = (q.type === "truefalse" ? ["True", "False"] : q.options)
        .map((o) => String(o || "").trim())
        .filter(Boolean);
      const safeOpts = serverType === "mcq" || serverType === "poll" || serverType === "ordering"
        ? cleanOpts.length >= 2 ? cleanOpts : ["True", "False"]
        : cleanOpts;
      const validCorrect = q.correct.filter((i) => i >= 0 && i < safeOpts.length);
      const cIndices = validCorrect.length ? validCorrect : [0];
      const mediaUrl = String(q.media || "").trim();
      const isValidUrl = /^(https?:\/\/|\/|data:image\/)/i.test(mediaUrl);
      return {
        id: q.id || `q-${idx + 1}`,
        type: serverType,
        prompt: String(q.text || "").trim() || `Question ${idx + 1}`,
        options: safeOpts,
        correctIndex: cIndices[0],
        correctIndices: cIndices,
        ...(serverType === "type_answer" ? { acceptedAnswers: (q.acceptedAnswers || []).filter(Boolean) } : {}),
        ...(serverType === "slider"
          ? {
              sliderMin: Number.isFinite(q.sliderMin) ? q.sliderMin : 0,
              sliderMax: Number.isFinite(q.sliderMax) ? q.sliderMax : 100,
              sliderCorrect: Number.isFinite(q.sliderCorrect) ? q.sliderCorrect : 50,
              sliderTolerance: Number.isFinite(q.sliderTolerance) ? q.sliderTolerance : 5,
            }
          : {}),
        explanation: q.explanation || "",
        hints: q.clues || [],
        timeLimit: Math.max(5, Math.min(120, Number(q.timeLimit) || 20)),
        mediaType: isValidUrl ? (q.mediaType === "video" || isVideoUrl(mediaUrl) ? "video" : "image") : "none",
        ...(isValidUrl ? { mediaUrl } : {}),
      };
    }),
  };
}

/* ---------------- sync auth & cloud quizzes ---------------- */

let initPromise: Promise<void> | null = null;
export function initStore(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const u = await refreshAuth();
    await Promise.all([
      u ? refreshQuizzes() : Promise.resolve([]),
      refreshPublicQuizzes(),
    ]);
  })();
  return initPromise;
}

export async function refreshAuth(): Promise<AuthUser | null> {
  try {
    const res = await apiFetch<{ ok: boolean; user?: AuthUser | null }>("/api/auth/me");
    currentUser = res.ok && res.data.user ? res.data.user : null;
  } catch {
    currentUser = null;
  }
  authLoaded = true;
  emit();
  return currentUser;
}

export async function refreshQuizzes(): Promise<Quiz[]> {
  try {
    const res = await apiFetch<{ ok: boolean; quizzes?: Record<string, unknown>[] }>("/api/quizzes?limit=50");
    if (res.ok && Array.isArray(res.data.quizzes)) {
      cloudQuizzes = res.data.quizzes.map((r, i) => mapServerQuiz(r, i));
    } else if (!currentUser) {
      cloudQuizzes = [];
    }
  } catch {
    /* keep existing */
  }
  emit();
  return cloudQuizzes;
}

export async function refreshPublicQuizzes(): Promise<Quiz[]> {
  try {
    const res = await apiFetch<{ ok: boolean; quizzes?: Record<string, unknown>[] }>("/api/quizzes/public?limit=50");
    if (res.ok && Array.isArray(res.data.quizzes)) {
      publicQuizzes = res.data.quizzes.map((r, i) => mapServerQuiz(r, i));
    }
  } catch {
    /* keep existing */
  }
  emit();
  return publicQuizzes;
}

export function getAuthUser(): AuthUser | null {
  return currentUser;
}
export function isAuthLoaded(): boolean {
  return authLoaded;
}
export function setAuthUser(u: AuthUser | null, token?: string) {
  currentUser = u;
  authLoaded = true;
  if (token !== undefined) setSessionBearer(token);
  emit();
}
export async function signOut(): Promise<void> {
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  currentUser = null;
  cloudQuizzes = [];
  setSessionBearer("");
  emit();
}

export function useStoreVersion() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version
  );
}

/* ---------------- quizzes ---------------- */

export function getUserQuizzes(): Quiz[] {
  return [...cloudQuizzes].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getAllQuizzes(): Quiz[] {
  const seen = new Set<string>();
  const out: Quiz[] = [];
  for (const q of [...getUserQuizzes(), ...publicQuizzes, ...SEED_QUIZZES]) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

export function getQuiz(id: string | null | undefined): Quiz | undefined {
  if (!id) return undefined;
  return getAllQuizzes().find((q) => q.id === id);
}

export async function fetchQuizById(id: string): Promise<Quiz | undefined> {
  const local = getQuiz(id);
  if (local) return local;
  const res = await apiFetch<{ ok: boolean; quiz?: Record<string, unknown> }>(`/api/quizzes/${encodeURIComponent(id)}`);
  if (res.ok && res.data.quiz) {
    const mapped = mapServerQuiz(res.data.quiz);
    cloudQuizzes = [mapped, ...cloudQuizzes.filter((q) => q.id !== mapped.id)];
    emit();
    return mapped;
  }
  return undefined;
}

export async function saveQuiz(quiz: Quiz): Promise<{ ok: boolean; quiz?: Quiz; error?: string }> {
  if (!currentUser) {
    return { ok: false, error: "Please sign in to save your quiz to the cloud." };
  }
  const payload = toServerPayload(quiz);
  const isExistingServerQuiz = Boolean(quiz.id && !quiz.id.startsWith("qz_") && !quiz.id.startsWith("seed-"));
  const res = await apiFetch<{ ok: boolean; quiz?: Record<string, unknown>; error?: string }>(
    isExistingServerQuiz ? `/api/quizzes/${encodeURIComponent(quiz.id)}` : "/api/quizzes",
    {
      method: isExistingServerQuiz ? "PUT" : "POST",
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok || !res.data.quiz) {
    return { ok: false, error: res.data.error || "Could not save quiz." };
  }
  const saved = mapServerQuiz(res.data.quiz);
  cloudQuizzes = [saved, ...cloudQuizzes.filter((q) => q.id !== saved.id)];
  if (saved.isPublished !== false) {
    publicQuizzes = [saved, ...publicQuizzes.filter((q) => q.id !== saved.id)];
  } else {
    publicQuizzes = publicQuizzes.filter((q) => q.id !== saved.id);
  }
  setDraft(null);
  if (!currentUser.onboardingCompleted) {
    currentUser = { ...currentUser, onboardingCompleted: true };
    apiFetch("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ onboardingCompleted: true }),
    }).catch(() => {});
  }
  emit();
  return { ok: true, quiz: saved };
}

export async function deleteQuiz(id: string): Promise<boolean> {
  const res = await apiFetch(`/api/quizzes/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (res.ok) {
    cloudQuizzes = cloudQuizzes.filter((q) => q.id !== id);
    publicQuizzes = publicQuizzes.filter((q) => q.id !== id);
    emit();
    return true;
  }
  return false;
}

export async function duplicateQuiz(id: string): Promise<Quiz | undefined> {
  const src = await fetchQuizById(id);
  if (!src) return undefined;
  const copy: Quiz = {
    ...structuredClone(src),
    id: uid("qz_"),
    title: src.isSeed ? src.title : `${src.title} (copy)`,
    author: getProfile().nickname,
    plays: 0,
    isSeed: false,
    isPublished: true,
    questions: src.questions.map((q) => ({ ...structuredClone(q), id: uid("q_") })),
  };
  const saved = await saveQuiz(copy);
  return saved.ok ? saved.quiz : undefined;
}

export function incrementPlays(_id: string) {
  // Play counts are updated authoritatively by the server.
}

export function newQuestion(type: QuestionType = "quiz"): Question {
  return {
    id: uid("q_"),
    type,
    text: "",
    options: type === "truefalse" ? ["True", "False"] : type === "type_answer" || type === "slider" || type === "word_cloud" ? [] : ["", "", "", ""],
    correct: type === "quiz" || type === "truefalse" ? [] : [0],
    acceptedAnswers: [],
    sliderMin: 0,
    sliderMax: 100,
    sliderCorrect: 50,
    sliderTolerance: 5,
    explanation: "",
    timeLimit: 20,
    points: "standard",
    clues: [],
    media: "",
    mediaType: "none",
  };
}

export function newQuiz(): Quiz {
  const now = Date.now();
  return {
    id: uid("qz_"),
    title: "",
    description: "",
    subject: "General",
    difficulty: "Medium",
    cover: { emoji: pick(["🎯", "🚀", "🧠", "⚡", "🌍", "💡", "🎮", "🏆"]), theme: Math.floor(Math.random() * 8) },
    questions: [newQuestion("quiz")],
    author: getProfile().nickname,
    plays: 0,
    createdAt: now,
    updatedAt: now,
    isSeed: false,
    isPublished: true,
  };
}

export function cleanQuestion(q: Question): Question {
  if (q.type === "truefalse") {
    return { ...q, options: ["True", "False"], correct: q.correct.filter((i) => i === 0 || i === 1) };
  }
  if (q.type === "type_answer" || q.type === "slider" || q.type === "word_cloud") {
    return { ...q, options: [] };
  }
  const kept: string[] = [];
  const remap: Record<number, number> = {};
  q.options.forEach((o, i) => {
    const t = o.trim();
    if (t) {
      remap[i] = kept.length;
      kept.push(t);
    }
  });
  const correct = q.type === "quiz" ? q.correct.map((i) => remap[i]).filter((v) => v !== undefined) : [0];
  return { ...q, options: kept, correct, clues: q.clues.map((c) => c.trim()).filter(Boolean) };
}

export function questionIssues(q: Question): string[] {
  const issues: string[] = [];
  if (!q.text.trim()) issues.push("Question text is empty");
  if (q.type === "quiz" || q.type === "truefalse") {
    const c = cleanQuestion(q);
    if (c.options.length < 2) issues.push("Add at least 2 answer options");
    if (c.correct.length === 0) issues.push("Mark at least 1 correct answer");
  } else if (q.type === "poll" || q.type === "ordering") {
    const c = cleanQuestion(q);
    if (c.options.length < 2) issues.push("Add at least 2 options");
  } else if (q.type === "type_answer") {
    if (!q.acceptedAnswers || q.acceptedAnswers.filter((a) => a.trim()).length === 0) {
      issues.push("Add at least 1 accepted answer");
    }
  } else if (q.type === "slider") {
    if ((q.sliderMax ?? 100) <= (q.sliderMin ?? 0)) {
      issues.push("Slider max must be greater than min");
    }
  }
  return issues;
}

/* ---------------- profile / history / sound / draft ---------------- */

export function getProfile(): Profile {
  if (currentUser) {
    return {
      nickname: currentUser.name || currentUser.nickname || "Player",
      avatar: normalizeAvatarEmoji(currentUser.avatar),
    };
  }
  return readSession<Profile>("andzee:guest_profile", { nickname: "Student", avatar: AVATARS[0] });
}

export function saveProfile(p: Partial<Profile>) {
  const next = { ...getProfile(), ...p };
  writeSession("andzee:guest_profile", next);
  if (currentUser) {
    const patchBody: Record<string, unknown> = { name: next.nickname, nickname: next.nickname, avatar: next.avatar };
    if (!currentUser.onboardingCompleted) {
      patchBody.onboardingCompleted = true;
    }
    currentUser = { ...currentUser, name: next.nickname, avatar: next.avatar, onboardingCompleted: true };
    apiFetch("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(patchBody),
    }).catch(() => {});
  }
  emit();
}

export function getHistory(): HistoryEntry[] {
  return historyCache;
}
export function addHistory(entry: HistoryEntry) {
  historyCache = [entry, ...historyCache].slice(0, 50);
  emit();
}

export function getSoundOn(): boolean {
  return soundOn;
}
export function setSoundOn(on: boolean) {
  soundOn = on;
  emit();
}

export function getDraft(): Quiz | null {
  if (draftQuiz) return draftQuiz;
  return readSession<Quiz | null>("andzee:draft", null);
}
export function setDraft(q: Quiz | null) {
  draftQuiz = q;
  writeSession("andzee:draft", q);
}

/* ---------------- CSV & JSON ---------------- */

export function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function quizToCsv(quiz: Quiz): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["prompt", "option1", "option2", "option3", "option4", "correctIndex", "correctIndices", "mediaUrl", "explanation", "hints", "timeLimit"],
    ...quiz.questions.map((q) => [
      q.text,
      q.options[0] || "",
      q.options[1] || "",
      q.options[2] || "",
      q.options[3] || "",
      q.correct[0] ?? 0,
      q.correct.join(";"),
      q.media || "",
      q.explanation || "",
      q.clues.join("|"),
      q.timeLimit,
    ]),
  ];
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function questionsFromCsv(text: string): Question[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = (k: string) => header.indexOf(k);
  const out: Question[] = [];
  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line).map((c) => c.trim());
    const prompt = cells[idx("prompt")] || cells[idx("question")] || cells[0] || "";
    const options = [1, 2, 3, 4].map((n) => cells[idx(`option${n}`) >= 0 ? idx(`option${n}`) : n] || "").filter(Boolean);
    if (!prompt || options.length < 2) continue;
    const rawMulti = idx("correctindices") >= 0 ? cells[idx("correctindices")] : "";
    const parsedMulti = rawMulti
      ? rawMulti.split(/[;|,\s]+/).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < options.length)
      : [];
    const rawSingle = idx("correctindex") >= 0 ? Number(cells[idx("correctindex")]) : 0;
    const correct = parsedMulti.length ? [...new Set(parsedMulti)] : [Number.isInteger(rawSingle) && rawSingle >= 0 && rawSingle < options.length ? rawSingle : 0];
    const media = (idx("mediaurl") >= 0 ? cells[idx("mediaurl")] : idx("image") >= 0 ? cells[idx("image")] : "") || "";
    const explanation = idx("explanation") >= 0 ? cells[idx("explanation")] || "" : "";
    const hintsRaw = idx("hints") >= 0 ? cells[idx("hints")] || "" : "";
    const tl = idx("timelimit") >= 0 ? Number(cells[idx("timelimit")]) : 20;
    out.push({
      id: uid("q_"),
      type: options.length === 2 && options[0].toLowerCase() === "true" ? "truefalse" : "quiz",
      text: prompt,
      options,
      correct,
      explanation,
      clues: hintsRaw ? hintsRaw.split(/[|;]/).map((s) => s.trim()).filter(Boolean) : [],
      media: media || undefined,
      mediaType: isVideoUrl(media) ? "video" : media ? "image" : "none",
      timeLimit: Number.isFinite(tl) ? Math.max(5, Math.min(120, Math.round(tl))) : 20,
      points: "standard",
    });
  }
  return out;
}
