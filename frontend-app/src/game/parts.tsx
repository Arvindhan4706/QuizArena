import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { ArrowDown, ArrowUp, Check, Crown, Flame, Heart, Lightbulb, Skull, X, Zap } from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Shape, useNow } from "@/components/ui";
import { answerStyle, clamp, fmt, MODE_META, ordinal, TEAM_META } from "@/lib/meta";
import { CLUE_PENALTY, rankPlayers, teamScore } from "@/lib/engine";
import type { ModeId, Player, QuestionType, TeamId } from "@/lib/types";
import { sfx } from "@/lib/sound";

/* ---------------- badges ---------------- */

export function ModeBadge({ mode, className }: { mode: ModeId; className?: string }) {
  const m = MODE_META[mode];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-white",
        m.bg,
        className
      )}
    >
      <Shape shape={m.shape} className="h-3 w-3" />
      {m.name}
    </span>
  );
}

export function TeamChip({ team, className }: { team: TeamId; className?: string }) {
  const t = TEAM_META[team];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold text-white", t.bg, className)}>
      {t.name}
    </span>
  );
}

export function Lives({ lives, max, eliminated, className }: { lives: number; max: number; eliminated?: boolean; className?: string }) {
  if (eliminated)
    return (
      <span className={cn("inline-flex items-center gap-1 text-sm font-extrabold", className)}>
        <Skull className="h-4 w-4" /> Out
      </span>
    );
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-label={`${lives} of ${max} lives`}>
      {Array.from({ length: max }).map((_, i) => (
        <Heart key={i} className={cn("h-4 w-4", i < lives ? "fill-k-red text-k-red" : "opacity-30")} />
      ))}
    </span>
  );
}

/* ---------------- answer tile ---------------- */

export type TileState = "idle" | "selected" | "dimmed" | "correct" | "wrong" | "removed";

export function AnswerTile({
  index,
  type,
  text,
  onClick,
  state = "idle",
  className,
  kbd,
  textClass,
}: {
  index: number;
  type: QuestionType;
  text?: string;
  onClick?: () => void;
  state?: TileState;
  className?: string;
  kbd?: number;
  textClass?: string;
}) {
  const st = answerStyle(index, type);
  const clickable = !!onClick && state === "idle";
  return (
    <button
      type="button"
      onClick={clickable ? onClick : undefined}
      disabled={!clickable}
      aria-label={`${st.name} ${st.shape}${text ? `: ${text}` : ""}`}
      className={cn(
        "tile-3d group relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-white sm:px-4",
        st.bg,
        clickable ? "cursor-pointer hover:brightness-110" : "cursor-default",
        (state === "dimmed" || state === "wrong") && "opacity-30",
        state === "removed" && "opacity-20 grayscale",
        state === "selected" && "z-10 scale-[1.015] ring-4 ring-white",
        className
      )}
    >
      <Shape shape={st.shape} className="h-7 w-7 shrink-0 drop-shadow sm:h-10 sm:w-10" />
      {text !== undefined && (
        <span
          className={cn("flex-1 break-words text-[15px] font-bold leading-tight sm:text-xl lg:text-2xl", textClass)}
          style={{ textShadow: "0 1px 2px rgba(0,0,0,0.25)" }}
        >
          {text}
        </span>
      )}
      {kbd && state === "idle" && clickable && (
        <span className="ml-auto hidden h-6 w-6 shrink-0 items-center justify-center rounded bg-black/20 text-xs font-black lg:flex">{kbd}</span>
      )}
      {state === "correct" && (
        <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white sm:h-10 sm:w-10">
          <Check className="h-5 w-5 text-k-correct sm:h-7 sm:w-7" strokeWidth={4} />
        </span>
      )}
      {state === "wrong" && <X className="ml-auto h-7 w-7 shrink-0" strokeWidth={4} />}
      {state === "removed" && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="h-1.5 w-4/5 -rotate-6 rounded bg-white/80" />
        </span>
      )}
    </button>
  );
}

/* ---------------- timers ---------------- */

export function TimerCircle({ endsAt, className, sound = false }: { endsAt: number | null; className?: string; sound?: boolean }) {
  const now = useNow(true, 200);
  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  const prev = useRef(left);
  useEffect(() => {
    if (sound && left !== prev.current && left > 0 && left <= 5) sfx.tick();
    prev.current = left;
  }, [left, sound]);
  return (
    <div
      className={cn(
        "flex h-16 w-16 items-center justify-center rounded-full bg-k-purple-light text-2xl font-black text-white shadow-lg sm:h-24 sm:w-24 sm:text-4xl",
        left <= 5 && left > 0 && "animate-tick",
        className
      )}
      role="timer"
      aria-live="off"
    >
      {left}
    </div>
  );
}

export function PhaseProgress({ start, end, className }: { start: number; end: number | null; className?: string }) {
  const now = useNow(true, 50);
  const pct = end && end > start ? clamp((end - now) / (end - start), 0, 1) * 100 : 0;
  return (
    <div className={cn("h-3 w-full overflow-hidden rounded-full bg-black/25", className)}>
      <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------------- reveal chart ---------------- */

export function ResultsChart({
  type,
  options,
  correct,
  players,
  qIndex,
  countsOverride,
  className,
}: {
  type: QuestionType;
  options: string[];
  correct: number[] | null;
  players: Player[];
  qIndex: number;
  countsOverride?: number[];
  className?: string;
}) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const counts = options.map((_, i) =>
    Array.isArray(countsOverride) && typeof countsOverride[i] === "number"
      ? countsOverride[i]
      : players.filter((p) => p.answers[qIndex]?.choice === i).length
  );
  const max = Math.max(1, ...counts);
  return (
    <div className={cn("flex h-full w-full items-stretch justify-center gap-2 sm:gap-5", className)}>
      {options.map((_, i) => {
        const st = answerStyle(i, type);
        const ok = !!correct?.includes(i);
        const pct = grown ? Math.max(8, (counts[i] / max) * 86) : 0;
        return (
          <div key={i} className={cn("flex w-16 flex-col sm:w-28 lg:w-32", correct && !ok && "opacity-40")}>
            <div className="relative flex flex-1 items-end">
              <div
                className={cn("relative w-full rounded-t-md transition-[height] duration-700 ease-out", st.bg)}
                style={{ height: `${pct}%` }}
              >
                <span className="absolute -top-8 left-0 right-0 text-center text-xl font-black text-white sm:-top-10 sm:text-3xl">
                  {counts[i]}
                </span>
              </div>
            </div>
            <div className={cn("flex items-center justify-center gap-1 rounded-b-md py-1.5", st.bg)} style={{ filter: "brightness(0.85)" }}>
              <Shape shape={st.shape} className="h-4 w-4 text-white sm:h-5 sm:w-5" />
              {ok && <Check className="h-4 w-4 text-white sm:h-5 sm:w-5" strokeWidth={4} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- team bar ---------------- */

export function TeamBar({ players, streak, className }: { players: Player[]; streak?: Record<TeamId, number>; className?: string }) {
  const c = teamScore({ players }, "crimson");
  const b = teamScore({ players }, "cobalt");
  const pct = c + b === 0 ? 50 : (c / (c + b)) * 100;
  return (
    <div className={cn("w-full", className)}>
      <div className="mb-1 flex items-center justify-between text-xs font-extrabold text-white sm:text-sm">
        <span className="flex items-center gap-1.5">
          Crimson · {fmt(c)}
          {streak && streak.crimson > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-black/25 px-2 py-0.5 text-[11px]">
              <Flame className="h-3 w-3" /> {streak.crimson}
            </span>
          )}
        </span>
        <span className="flex items-center gap-1.5">
          {streak && streak.cobalt > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-black/25 px-2 py-0.5 text-[11px]">
              <Flame className="h-3 w-3" /> {streak.cobalt}
            </span>
          )}
          {fmt(b)} · Cobalt
        </span>
      </div>
      <div className="flex h-4 overflow-hidden rounded-full bg-white/20 ring-2 ring-white/30">
        <div className="bg-k-red transition-[width] duration-700" style={{ width: `${pct}%` }} />
        <div className="flex-1 bg-k-blue" />
      </div>
    </div>
  );
}

/* ---------------- scoreboard ---------------- */

function ScoreRow({
  p,
  rank,
  mode,
  maxLives,
  me,
  highlighted = false,
  delay,
}: {
  p: Player;
  rank: number;
  mode: ModeId;
  maxLives: number;
  me: boolean;
  highlighted?: boolean;
  delay: number;
}) {
  const moved = p.prevRank && p.rank ? p.prevRank - p.rank : 0;
  return (
    <div
      className={cn(
        "flex animate-fade-up items-center gap-2 rounded-md bg-white px-3 py-2.5 text-k-ink shadow-lg sm:gap-3 sm:px-5 sm:py-3.5",
        me && "bg-k-purple-dark text-white ring-4 ring-k-gold",
        !me && highlighted && "ring-4 ring-k-gold",
        p.eliminated && "opacity-70"
      )}
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className="w-7 text-center text-lg font-black sm:text-xl">{rank}</span>
      <Avatar emoji={p.avatar} className="h-8 w-8 bg-k-lilac text-lg shadow-none sm:h-10 sm:w-10 sm:text-xl" />
      <span className="min-w-0 flex-1 truncate text-base font-extrabold sm:text-xl">
        {p.name}
        {me && <span className="ml-2 text-xs font-bold opacity-70">(you)</span>}
      </span>
      {mode === "team" && p.team && <TeamChip team={p.team} className="hidden sm:inline-flex" />}
      {mode === "survival" && <Lives lives={p.lives} max={maxLives} eliminated={p.eliminated} className="hidden sm:inline-flex" />}
      {p.streak >= 2 && (
        <span className="hidden items-center gap-0.5 rounded-full bg-k-orange px-2 py-0.5 text-xs font-black text-white sm:inline-flex">
          <Flame className="h-3 w-3" />
          {p.streak}
        </span>
      )}
      {moved > 0 && <ArrowUp className="h-5 w-5 text-k-correct" strokeWidth={3} />}
      {moved < 0 && <ArrowDown className="h-5 w-5 text-k-wrong" strokeWidth={3} />}
      <span className="min-w-[64px] text-right text-lg font-black tabular-nums sm:text-2xl">{fmt(p.score)}</span>
    </div>
  );
}

export function ScoreboardList({
  players,
  mode,
  maxLives,
  highlightId,
  highlightLeader = false,
  limit = 5,
}: {
  players: Player[];
  mode: ModeId;
  maxLives: number;
  highlightId?: string;
  highlightLeader?: boolean;
  limit?: number;
}) {
  const ranked = rankPlayers(players, mode);
  const meIdx = highlightId ? ranked.findIndex((p) => p.id === highlightId) : -1;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-2">
      {ranked.slice(0, limit).map((p, i) => (
        <ScoreRow
          key={p.id}
          p={p}
          rank={i + 1}
          mode={mode}
          maxLives={maxLives}
          me={p.id === highlightId}
          highlighted={highlightLeader && !highlightId && i === 0}
          delay={i * 90}
        />
      ))}
      {meIdx >= limit && (
        <>
          <div className="text-center text-lg font-black tracking-[0.4em] text-white/60">···</div>
          <ScoreRow p={ranked[meIdx]} rank={meIdx + 1} mode={mode} maxLives={maxLives} me delay={limit * 90} />
        </>
      )}
    </div>
  );
}

export function rankMessage(players: Player[], mode: ModeId, id: string): string {
  const ranked = rankPlayers(players, mode);
  const i = ranked.findIndex((p) => p.id === id);
  if (i < 0) return "";
  if (i === 0) return ranked.length > 1 ? "You're in 1st place!" : "Keep it up!";
  const gap = ranked[i - 1].score - ranked[i].score;
  const behind = gap > 0 ? `, ${fmt(gap)} pts behind ${ranked[i - 1].name}` : "";
  if (i < 3) return `You're on the podium${behind}`;
  return `You're in ${ordinal(i + 1)} place${behind}`;
}

/* ---------------- feedback ---------------- */

export function FeedbackCard({
  player,
  answered,
  mode,
  maxLives,
  message,
  className,
}: {
  player: Player;
  answered: boolean;
  mode: ModeId;
  maxLives: number;
  message: string;
  className?: string;
}) {
  const correct = !!player.lastCorrect;
  const title = correct ? "Correct" : answered ? "Incorrect" : "Time's up";
  return (
    <div
      className={cn(
        "flex w-full max-w-md animate-zoom-in flex-col items-center gap-4 rounded-xl p-6 text-center text-white shadow-2xl sm:p-8",
        correct ? "bg-k-correct" : "bg-k-wrong",
        className
      )}
    >
      <h2 className="text-4xl font-black sm:text-5xl" style={{ textShadow: "0 2px 4px rgba(0,0,0,0.2)" }}>
        {title}
      </h2>
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white">
        {correct ? (
          <Check className="h-12 w-12 text-k-correct" strokeWidth={4} />
        ) : (
          <X className="h-12 w-12 text-k-wrong" strokeWidth={4} />
        )}
      </span>
      <div className="flex items-center gap-2 text-lg font-extrabold">
        {correct ? (
          <>
            Answer streak <Flame className="h-5 w-5" /> {player.streak}
          </>
        ) : (
          "Answer streak lost"
        )}
      </div>
      {player.lastPoints !== 0 && (
        <div className="rounded-md bg-black/30 px-6 py-2 text-3xl font-black tabular-nums">
          {player.lastPoints > 0 ? "+ " : "− "}
          {fmt(Math.abs(player.lastPoints))}
        </div>
      )}
      {player.lastBonus.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {player.lastBonus.map((b) => (
            <span key={b} className="rounded-full bg-white/25 px-3 py-1 text-xs font-extrabold">
              {b}
            </span>
          ))}
        </div>
      )}
      {mode === "survival" && (
        <div className="rounded-md bg-black/20 px-4 py-2">
          {player.eliminated ? (
            <span className="flex items-center gap-2 text-lg font-black">
              <Skull className="h-5 w-5" /> You've been eliminated!
            </span>
          ) : (
            <Lives lives={player.lives} max={maxLives} className="[&_svg]:h-6 [&_svg]:w-6" />
          )}
        </div>
      )}
      {message && <p className="text-base font-bold text-white/95">{message}</p>}
    </div>
  );
}

/* ---------------- power-ups ---------------- */

export function PowerUps({
  player,
  mode,
  canUse,
  allowFifty,
  clueCount,
  onFifty,
  onBoost,
  onClue,
  className,
}: {
  player: Player;
  mode: ModeId;
  canUse: boolean;
  allowFifty: boolean;
  clueCount: number;
  onFifty: () => void;
  onBoost: () => void;
  onClue?: () => void;
  className?: string;
}) {
  const base =
    "btn-3d inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-35 sm:h-10 sm:px-3 sm:text-sm";
  const cluesLeft = clueCount - player.revealedClues.length;
  return (
    <div className={cn("flex items-center gap-1.5 sm:gap-2", className)}>
      <button
        type="button"
        className={cn(base, "bg-k-blue")}
        disabled={!canUse || !player.powerUps.fifty || !allowFifty}
        onClick={onFifty}
        title="50/50: remove two wrong answers (once per game)"
      >
        50/50
      </button>
      <button
        type="button"
        className={cn(base, player.boostActive ? "animate-wiggle bg-k-gold text-k-ink" : "bg-k-orange")}
        disabled={!player.boostActive && (!canUse || !player.powerUps.boost)}
        onClick={onBoost}
        title="2x Boost: double your points this question (once per game)"
      >
        <Zap className="h-4 w-4" /> {player.boostActive ? "2x ON" : "2x"}
      </button>
      {mode === "mystery" && onClue && (
        <button
          type="button"
          className={cn(base, "bg-k-purple-light")}
          disabled={!canUse || cluesLeft <= 0}
          onClick={onClue}
          title={`Reveal a clue (−${CLUE_PENALTY} pts)`}
        >
          <Lightbulb className="h-4 w-4" /> Clue <span className="opacity-80">−{CLUE_PENALTY}</span>
        </button>
      )}
    </div>
  );
}

export function ClueList({ clues, className }: { clues: string[]; className?: string }) {
  if (!clues.length) return null;
  return (
    <div className={cn("space-y-1.5", className)}>
      {clues.map((c, i) => (
        <div key={i} className="flex animate-slide-down items-start gap-2 rounded-md bg-white px-3 py-2 text-sm font-bold text-k-ink shadow">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-k-yellow" />
          <span>
            <span className="text-k-purple">Clue {i + 1}:</span> {c}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------------- podium ---------------- */

function fireConfetti() {
  const colors = ["#E21B3C", "#1368CE", "#D89E00", "#26890C", "#FFC00A", "#FFFFFF"];
  confetti({ particleCount: 140, spread: 110, origin: { y: 0.5 }, colors, disableForReducedMotion: true });
  const end = Date.now() + 1600;
  const frame = () => {
    confetti({ particleCount: 5, angle: 60, spread: 60, origin: { x: 0, y: 0.75 }, colors, disableForReducedMotion: true });
    confetti({ particleCount: 5, angle: 120, spread: 60, origin: { x: 1, y: 0.75 }, colors, disableForReducedMotion: true });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  frame();
}

export function Podium({
  players,
  mode,
  highlightId,
  controlledStage,
}: {
  players: Player[];
  mode: ModeId;
  highlightId?: string;
  controlledStage?: number;
}) {
  const ranked = rankPlayers(players, mode);
  const [autoStage, setAutoStage] = useState(0);
  const prevControlled = useRef<number>(-1);
  const isControlled = typeof controlledStage === "number";
  const stage = isControlled ? controlledStage : autoStage;

  useEffect(() => {
    if (isControlled) {
      if (controlledStage !== prevControlled.current) {
        const prev = prevControlled.current;
        prevControlled.current = controlledStage;
        if (controlledStage === 0 && prev < 0) sfx.drumroll();
        else if (controlledStage === 1 || controlledStage === 2) sfx.whoosh();
        else if (controlledStage >= 3) {
          sfx.fanfare();
          fireConfetti();
        }
      }
      return;
    }
    sfx.drumroll();
    const t1 = window.setTimeout(() => setAutoStage(1), 500);
    const t2 = window.setTimeout(() => setAutoStage(2), 1500);
    const t3 = window.setTimeout(() => {
      setAutoStage(3);
      sfx.fanfare();
      fireConfetti();
    }, 2800);
    return () => [t1, t2, t3].forEach((t) => window.clearTimeout(t));
  }, [isControlled, controlledStage]);

  const slots = [
    { p: ranked[1], place: 2, h: "h-[58%]", show: stage >= 2, medal: "bg-k-silver", label: "2nd" },
    { p: ranked[0], place: 1, h: "h-[78%]", show: stage >= 3, medal: "bg-k-gold", label: "1st" },
    { p: ranked[2], place: 3, h: "h-[42%]", show: stage >= 1, medal: "bg-k-bronze", label: "3rd" },
  ];

  return (
    <div className="flex h-full items-end justify-center gap-2 sm:gap-4">
      {slots.map((s) =>
        s.p ? (
          <div key={s.place} className="flex h-full w-[30%] max-w-[13rem] flex-col items-center justify-end overflow-hidden">
            <div className={cn("mb-2 w-full px-1", s.show ? "animate-pop-in" : "invisible")} style={{ animationDelay: "0.6s" }}>
              <div
                className={cn(
                  "mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-md bg-white px-2 py-1.5 text-k-ink shadow-lg sm:px-3",
                  s.p.id === highlightId && "ring-4 ring-k-gold"
                )}
              >
                {s.place === 1 && <Crown className="h-4 w-4 shrink-0 text-k-yellow sm:h-5 sm:w-5" />}
                <span className="text-lg leading-none sm:text-2xl">{s.p.avatar}</span>
                <span className="truncate text-sm font-black sm:text-lg">{s.p.name}</span>
              </div>
            </div>
            <div
              className={cn(
                "relative flex w-full flex-col items-center rounded-t-md bg-gradient-to-b from-k-purple-light to-k-purple-mid pt-4 shadow-2xl",
                s.h,
                s.show ? "animate-rise" : "invisible"
              )}
            >
              <span
                className={cn(
                  "flex h-12 w-12 items-center justify-center rounded-full text-xl font-black text-k-ink shadow-lg ring-4 ring-white/40 sm:h-16 sm:w-16 sm:text-2xl",
                  s.medal
                )}
              >
                {s.place}
              </span>
              <span className="mt-3 text-lg font-black tabular-nums text-white sm:text-2xl">{fmt(s.p.score)}</span>
              <span className="text-xs font-bold text-white/70">
                {s.p.correctCount} correct{mode === "survival" && !s.p.eliminated ? " · survived" : ""}
              </span>
            </div>
          </div>
        ) : (
          <div key={s.place} className="flex h-full w-[30%] max-w-[13rem] flex-col items-center justify-end overflow-hidden">
            <div
              className={cn(
                "relative flex w-full flex-col items-center rounded-t-md bg-gradient-to-b from-k-purple-light/55 to-k-purple-mid/55 pt-4 shadow-xl",
                s.h
              )}
            >
              <span
                className={cn(
                  "flex h-12 w-12 items-center justify-center rounded-full text-xl font-black text-k-ink/80 opacity-80 shadow-md ring-4 ring-white/25 sm:h-16 sm:w-16 sm:text-2xl",
                  s.medal
                )}
              >
                {s.place}
              </span>
              <span className="mt-3 text-lg font-black text-white/45 sm:text-2xl">—</span>
            </div>
          </div>
        )
      )}
    </div>
  );
}
