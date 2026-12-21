import { io, type Socket } from "socket.io-client";
import { getSessionBearer } from "./api";
import { normalizeAvatarEmoji } from "./meta";
import type { CheatAlert, DisplayMode, ModeId, Phase, Player, ProgressionMode, PublicGameState, PublicQuestion, QuestionType, TeacherReport, TeamId } from "./types";

let socketRef: Socket | null = null;

export function getLiveSocket(): Socket {
  if (socketRef && socketRef.connected) return socketRef;
  if (!socketRef) {
    socketRef = io({
      transports: ["polling", "websocket"],
      withCredentials: true,
      auth: (cb) => {
        const tok = getSessionBearer();
        cb(tok ? { sessionToken: tok } : {});
      },
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 600,
    });
  } else if (!socketRef.connected) {
    socketRef.connect();
  }
  return socketRef;
}

export function emitAck<T = Record<string, unknown>>(event: string, payload: Record<string, unknown>, timeoutMs = 12000): Promise<T> {
  return new Promise((resolve) => {
    const sock = getLiveSocket();
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve({ ok: false, error: "Connection timed out. Please try again." } as T);
      }
    }, timeoutMs);
    sock.emit(event, payload, (res: T) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(res);
      }
    });
  });
}

function mapQuestionType(raw?: string): QuestionType {
  if (raw === "poll" || raw === "type_answer" || raw === "slider" || raw === "ordering" || raw === "word_cloud") return raw;
  return "quiz";
}

export function mapServerSnapshot(snap: Record<string, unknown>, personal?: Record<string, unknown> | null): PublicGameState {
  const status = String(snap.status || "lobby");
  let phase: Phase = "lobby";
  if (status === "lobby") phase = "lobby";
  else if (status === "intro") phase = "intro";
  else if (status === "question") phase = "question";
  else if (status === "active" || status === "paused") phase = "answering";
  else if (status === "results") phase = "reveal";
  else if (status === "completed") phase = "podium";

  const cq = (snap.currentQuestion || null) as Record<string, unknown> | null;
  const pq = personal && personal.questionIndex === snap.questionIndex ? personal : null;
  const rawOpts = Array.isArray(pq?.options) && (pq.options as unknown[]).length > 0
    ? (pq.options as unknown[])
    : Array.isArray(cq?.options) ? (cq.options as unknown[]) : [];
  const options = rawOpts.map((o) => (typeof o === "string" ? o : String((o as Record<string, unknown>)?.text ?? "")));
  const correctArr = Array.isArray(pq?.correctIndices)
    ? (pq.correctIndices as number[])
    : Array.isArray(cq?.correctIndices)
      ? (cq.correctIndices as number[])
      : Number.isInteger(pq?.correctIndex)
        ? [pq!.correctIndex as number]
        : Number.isInteger(cq?.correctIndex)
          ? [cq!.correctIndex as number]
          : null;

  const qType = mapQuestionType(String(cq?.type || "mcq"));
  const question: PublicQuestion | null = cq
    ? {
        id: String(cq.id || ""),
        type: qType === "quiz" && options.length === 2 && options[0]?.toLowerCase() === "true" ? "truefalse" : qType,
        text: String(cq.prompt || ""),
        options,
        correct: status === "results" ? correctArr : null,
        acceptedAnswers: Array.isArray(cq.acceptedAnswers) ? (cq.acceptedAnswers as string[]) : undefined,
        sliderMin: typeof cq.sliderMin === "number" ? cq.sliderMin : undefined,
        sliderMax: typeof cq.sliderMax === "number" ? cq.sliderMax : undefined,
        sliderCorrect: typeof cq.sliderCorrect === "number" ? cq.sliderCorrect : undefined,
        sliderTolerance: typeof cq.sliderTolerance === "number" ? cq.sliderTolerance : undefined,
        correctOrder: Array.isArray(cq.correctOrder) ? (cq.correctOrder as string[]) : undefined,
        optionCounts: Array.isArray(cq.optionCounts) ? (cq.optionCounts as number[]) : undefined,
        responseBreakdown: Array.isArray(cq.responseBreakdown) ? (cq.responseBreakdown as { label: string; count: number }[]) : null,
        explanation: typeof cq.explanation === "string" ? cq.explanation : undefined,
        timeLimit: Math.max(5, Math.round(Number(cq.durationMs || 20000) / 1000)),
        points: "standard",
        clueCount: Number(cq.hintsAvailable || 0),
        media: typeof cq.mediaUrl === "string" ? cq.mediaUrl : undefined,
        mediaType: cq.mediaType === "video" ? "video" : cq.mediaUrl ? "image" : "none",
      }
    : null;

  const report = snap.teacherReport as TeacherReport | undefined;
  const reportByName = new Map((report?.students || []).map((s) => [s.nickname.toLowerCase(), s]));
  const rawPlayers = Array.isArray(snap.players) ? (snap.players as Record<string, unknown>[]) : [];
  const players: Player[] = rawPlayers.map((p, idx) => {
    const rank = Number(p.rank || idx + 1);
    const delta = Number(p.rankDelta || 0);
    const name = String(p.nickname || p.name || "Player");
    const rStud = reportByName.get(name.toLowerCase());
    return {
      id: String(p.id),
      name,
      avatar: normalizeAvatarEmoji(String(p.avatar || "")),
      isBot: Boolean(p.isBot),
      team: p.teamId === "crimson" || p.teamId === "cobalt" ? (p.teamId as TeamId) : undefined,
      score: Number(p.score || 0),
      streak: Number(p.streak || 0),
      bestStreak: Number(p.bestStreak || 0),
      correctCount: Number(p.correctCount ?? rStud?.correct ?? 0),
      lives: Number(p.lives ?? 3),
      eliminated: Boolean(p.eliminated),
      answers: p.answered ? { [Number(snap.questionIndex || 0)]: { choice: 0, timeMs: 0, correct: Boolean(p.lastCorrect) } } : {},
      lastPoints: Number(p.lastPoints || 0),
      lastCorrect: typeof p.lastCorrect === "boolean" ? p.lastCorrect : null,
      lastBonus: [],
      powerUps: { fifty: Boolean(p.fiftyAvailable ?? true), boost: Boolean(p.doubleAvailable ?? true) },
      boostActive: Boolean(p.doubleActive),
      fiftyRemoved: [],
      revealedClues: Array.isArray(p.revealedHints) ? (p.revealedHints as string[]) : [],
      rank,
      prevRank: rank + delta,
      joinedAt: Number(p.joinedAt || Date.now()),
      disconnected: Boolean(p.disconnected),
      violationCount: Number(p.violationCount || 0),
      warned: Boolean(p.warned),
    };
  });

  const ac = (snap.antiCheat || {}) as Record<string, unknown>;
  const deadline = typeof cq?.deadlineAt === "number" ? cq.deadlineAt : null;
  const teams = (snap.teams || {}) as Record<string, Record<string, unknown>>;
  const phaseStartedAt =
    phase === "intro" && typeof snap.introStartedAt === "number"
      ? snap.introStartedAt
      : phase === "question" && typeof snap.previewStartedAt === "number"
        ? snap.previewStartedAt
        : typeof snap.currentQuestionStartedAt === "number"
          ? snap.currentQuestionStartedAt
          : deadline
            ? deadline - Number(cq?.durationMs || 20000)
            : Date.now();
  const phaseEndsAt =
    phase === "intro" && typeof snap.introEndsAt === "number"
      ? snap.introEndsAt
      : phase === "question" && typeof snap.previewEndsAt === "number"
        ? snap.previewEndsAt
        : deadline;

  return {
    pin: String(snap.code || ""),
    quizTitle: String(snap.quizTitle || "Quiz Arena"),
    mode: (["speed", "mystery", "survival", "team"].includes(String(snap.mode)) ? String(snap.mode) : "speed") as ModeId,
    phase,
    qIndex: Number(snap.questionIndex || 0),
    totalQuestions: Number(snap.totalQuestions || 1),
    phaseStartedAt,
    phaseEndsAt,
    question,
    players,
    settings: {
      maxPlayers: Number(snap.maxPlayers || 60),
      lives: 3,
      antiCheat: (ac.mode === "strict" || ac.mode === "tournament" ? ac.mode : "standard") as "standard" | "strict" | "tournament",
      shuffleOptions: Boolean(ac.randomizeOptions),
      shuffleQuestions: Boolean(ac.randomizeQuestions),
      bots: 0,
      botSkill: "normal",
      displayMode: (snap.displayMode || "smartboard_only") as DisplayMode,
      progressionMode: (snap.progressionMode === "auto" ? "auto" : "manual") as ProgressionMode,
      smartBoardMode: snap.smartBoardMode !== false,
    },
    locked: Boolean(ac.roomLocked),
    teamStreak: { crimson: Number(teams.crimson?.streak || 0), cobalt: Number(teams.cobalt?.streak || 0) },
    teamBonus: { crimson: Number(teams.crimson?.score || 0), cobalt: Number(teams.cobalt?.score || 0) },
    fastestId: typeof snap.fastestId === "string" ? snap.fastestId : null,
    answered: Number(snap.answeredCount || 0),
    smartBoardMode: snap.smartBoardMode !== false,
    displayMode: (snap.displayMode || "smartboard_only") as DisplayMode,
    progressionMode: (snap.progressionMode === "auto" ? "auto" : "manual") as ProgressionMode,
    autoAdvanceDelayMs: Number(snap.autoAdvanceDelayMs || 10000),
    autoAdvanceAt: typeof snap.autoAdvanceAt === "number" ? snap.autoAdvanceAt : null,
    resultsStage: snap.resultsStage === "scoreboard" ? "scoreboard" : snap.resultsStage === "graph" ? "graph" : null,
    resultsStageEndsAt: typeof snap.resultsStageEndsAt === "number" ? snap.resultsStageEndsAt : null,
    podiumStage: Number(snap.podiumStage || 0),
    podiumAuto: Boolean(snap.podiumAuto),
    paused: status === "paused",
    teacherReport: snap.teacherReport as TeacherReport | undefined,
  };
}

export type HostCreds = { code: string; hostToken: string; quizTitle?: string };
export type PlayerCreds = { code: string; participantId: string; token: string; nickname: string; avatar: string };

export function saveHostCreds(c: HostCreds) {
  try { sessionStorage.setItem(`qa_host_${c.code}`, JSON.stringify(c)); } catch { /* ignore */ }
}
export function loadHostCreds(code: string): HostCreds | null {
  try {
    const raw = sessionStorage.getItem(`qa_host_${code}`);
    return raw ? (JSON.parse(raw) as HostCreds) : null;
  } catch {
    return null;
  }
}
export function savePlayerCreds(c: PlayerCreds) {
  try { sessionStorage.setItem(`qa_player_${c.code}`, JSON.stringify(c)); } catch { /* ignore */ }
}
export function loadPlayerCreds(code: string): PlayerCreds | null {
  try {
    const raw = sessionStorage.getItem(`qa_player_${code}`);
    return raw ? (JSON.parse(raw) as PlayerCreds) : null;
  } catch {
    return null;
  }
}

export type CheatAlertListener = (a: CheatAlert) => void;
export function onCheatAlert(cb: CheatAlertListener) {
  const s = getLiveSocket();
  s.on("host:cheat_alert", cb);
  return () => { s.off("host:cheat_alert", cb); };
}

export function downloadTeacherReportCsv(code: string, report?: TeacherReport, players: Player[] = []) {
  const safe = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows: unknown[][] = [
    ["STUDENT SUMMARY"],
    ["Rank", "Name", "Score", "Correct", "Total Graded", "Accuracy %", "Violations", "Status"],
  ];
  const studs = report?.students?.length
    ? report.students
    : players.map((p, idx) => ({
        rank: p.rank || idx + 1,
        nickname: p.name,
        score: p.score || 0,
        correct: p.correctCount || "",
        totalGraded: "",
        accuracyPct: "",
        violations: p.violationCount || 0,
        status: p.disconnected ? "Disconnected" : "Online",
      }));
  for (const s of studs) {
    rows.push([s.rank, s.nickname, s.score, s.correct, s.totalGraded, s.accuracyPct !== "" ? `${s.accuracyPct}%` : "", s.violations, s.status]);
  }
  if (report?.questions?.length) {
    rows.push([]);
    rows.push(["QUESTION BREAKDOWN"]);
    rows.push(["Q#", "Type", "Prompt", "Answered", "Correct", "% Correct", "Top Response"]);
    for (const q of report.questions) {
      rows.push([q.number, q.type, q.prompt, q.answered, q.correct, `${q.correctPct}%`, q.topResponse || ""]);
    }
  }
  const blob = new Blob([rows.map((r) => r.map(safe).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `andzee-report-${code}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
