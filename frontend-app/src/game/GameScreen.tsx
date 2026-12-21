import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Copy,
  ExternalLink,
  Flag,
  Heart,
  Home,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  Shield,
  SkipForward,
  Skull,
  Trophy,
  Users,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, MediaView, Modal, Shape, ShapesBackground, toast } from "@/components/ui";
import { SoundToggle } from "@/components/Layout";
import type { GameState, ModeId, Player, QuestionType } from "@/lib/types";
import type { GameActions } from "@/lib/useGame";
import { answeredCount, canUsePowerUps, getClues, rankPlayers, teamScore } from "@/lib/engine";
import { fmt, MODE_META, ordinal, TEAM_META } from "@/lib/meta";
import { music, sfx } from "@/lib/sound";
import {
  AnswerTile,
  ClueList,
  FeedbackCard,
  Lives,
  ModeBadge,
  PhaseProgress,
  Podium,
  PowerUps,
  rankMessage,
  ResultsChart,
  ScoreboardList,
  TeamBar,
  TeamChip,
  TimerCircle,
  type TileState,
} from "./parts";

interface Props {
  state: GameState;
  actions: GameActions;
  role: "host" | "solo";
  localId?: string;
  onExit: () => void;
  onPlayAgain: () => void;
}

export function GameScreen({ state, actions, role, localId, onExit, onPlayAgain }: Props) {
  const me = localId ? state.players.find((p) => p.id === localId) : undefined;
  const [confirmExit, setConfirmExit] = useState(false);
  const { phase } = state;

  /* phase sounds */
  useEffect(() => {
    if (phase === "lobby") music.start();
    else music.stop();
    if (phase === "question") sfx.whoosh();
    if (phase === "answering") sfx.go();
    if (phase === "reveal") {
      if (me && !me.eliminated) me.lastCorrect ? sfx.correct() : sfx.wrong();
      else if (me?.eliminated && me.eliminatedAt === state.qIndex) sfx.wrong();
      else sfx.gong();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, state.qIndex]);
  useEffect(() => () => music.stop(), []);

  /* keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (phase === "answering" && localId && /^[1-4]$/.test(e.key)) actions.answer(localId, Number(e.key) - 1);
      if (e.key === "Enter" || e.key === " ") {
        if (phase === "reveal" || phase === "scoreboard") {
          e.preventDefault();
          actions.next();
        } else if (phase === "lobby" && state.players.length > 0) {
          e.preventDefault();
          actions.start();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, localId, actions, state.players.length]);

  const showNext = phase === "reveal" || phase === "scoreboard";

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-k-purple text-white">
      <ShapesBackground />

      {/* top bar */}
      <div className="relative z-20 flex h-14 shrink-0 items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-5">
        <Logo light className="text-2xl sm:text-3xl" />
        {phase !== "lobby" && phase !== "podium" && (
          <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold sm:text-sm">
            {state.qIndex + 1} of {state.questions.length}
          </span>
        )}
        <ModeBadge mode={state.mode} className="hidden sm:inline-flex" />
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {role === "host" && (phase === "intro" || phase === "question" || phase === "answering") && (
            <Button variant="glass" size="sm" onClick={actions.skip}>
              <SkipForward className="h-4 w-4" /> Skip
            </Button>
          )}
          {showNext && (
            <Button variant="white" size="sm" onClick={actions.next} className="sm:h-10 sm:px-5 sm:text-base">
              Next <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          <SoundToggle light />
          <button
            type="button"
            onClick={() => (phase === "podium" ? onExit() : setConfirmExit(true))}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            aria-label="Exit game"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {phase === "lobby" && <Lobby state={state} actions={actions} role={role} localId={localId} />}
        {phase === "intro" && <Intro state={state} me={me} />}
        {phase === "question" && <QuestionPreview state={state} />}
        {(phase === "answering" || phase === "reveal") && <LiveQuestion state={state} actions={actions} me={me} />}
        {phase === "scoreboard" && <ScoreboardView state={state} localId={localId} />}
        {phase === "podium" && <PodiumView state={state} me={me} onExit={onExit} onPlayAgain={onPlayAgain} />}
      </div>

      {me && phase !== "lobby" && phase !== "podium" && <SoloBar state={state} me={me} actions={actions} />}

      <Modal open={confirmExit} onClose={() => setConfirmExit(false)} className="max-w-sm">
        <div className="p-6 text-center">
          <h2 className="text-2xl font-black">{role === "host" ? "End this game?" : "Leave the game?"}</h2>
          <p className="mt-2 font-semibold text-k-ink/70">
            {role === "host" ? "The room will close and all players will be disconnected." : "Your progress in this game will be lost."}
          </p>
          <div className="mt-6 grid gap-2">
            {phase !== "lobby" && (
              <Button
                variant="purple"
                onClick={() => {
                  setConfirmExit(false);
                  actions.endGame();
                }}
              >
                <Flag className="h-4 w-4" /> Skip to podium
              </Button>
            )}
            <Button variant="red" onClick={onExit}>
              {role === "host" ? "End game" : "Leave game"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmExit(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- lobby ---------------- */

export function GameLobby({
  pin,
  joinUrl,
  displayUrl,
  quizTitle,
  subtitle,
  mode,
  questionCount,
  maxPlayers,
  lives,
  antiCheat,
  players,
  locked,
  role,
  localId,
  showJoinCard,
  showBotButton = true,
  showStartButton = true,
  onToggleLock,
  onAddBot,
  onStart,
  onKick,
  onOpenPlayerTab,
  tipText,
  statusStrip,
}: {
  pin: string;
  joinUrl: string;
  displayUrl: string;
  quizTitle: string;
  subtitle?: string;
  mode: ModeId;
  questionCount: number;
  maxPlayers: number;
  lives: number;
  antiCheat: string;
  players: Player[];
  locked: boolean;
  role: "host" | "solo";
  localId?: string;
  showJoinCard: boolean;
  showBotButton?: boolean;
  showStartButton?: boolean;
  onToggleLock?: () => void;
  onAddBot?: () => void;
  onStart?: () => void;
  onKick?: (id: string) => void;
  onOpenPlayerTab?: () => void;
  tipText?: string;
  statusStrip?: ReactNode;
}) {
  const m = MODE_META[mode];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      toast("Join link copied!", "success");
    } catch {
      toast(joinUrl);
    }
  };

  return (
    <div className="flex flex-1 flex-col px-3 pb-6 sm:px-6">
      {showJoinCard ? (
        <div className="mx-auto flex w-full max-w-4xl animate-slide-down flex-col overflow-hidden rounded-lg bg-white text-k-ink shadow-2xl sm:flex-row">
          <div className="flex-1 border-b border-black/10 p-4 sm:border-b-0 sm:border-r sm:p-5">
            <div className="text-sm font-bold text-k-ink/60">Join at</div>
            <div className="break-all text-lg font-black sm:text-2xl">{displayUrl}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="lilac" onClick={copy}>
                <Copy className="h-4 w-4" /> Copy link
              </Button>
              {onOpenPlayerTab && (
                <Button size="sm" variant="lilac" onClick={onOpenPlayerTab}>
                  <ExternalLink className="h-4 w-4" /> Open player tab
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-col justify-center p-4 text-center sm:min-w-[300px] sm:p-5 sm:text-left">
            <div className="text-sm font-bold text-k-ink/60">Game PIN:</div>
            <div className="font-black leading-none tracking-[0.06em] text-k-ink" style={{ fontSize: "clamp(2.8rem, 7vw, 4.75rem)" }}>
              {pin}
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-2xl animate-slide-down rounded-lg bg-white px-5 py-4 text-center text-k-ink shadow-2xl">
          <div className="text-sm font-bold text-k-ink/60">Solo practice arena</div>
          <div className="text-xl font-black sm:text-2xl">{quizTitle}</div>
        </div>
      )}

      <div className="mt-6 flex flex-col items-center text-center">
        {subtitle && (
          <div className="mb-1 rounded-full bg-white/15 px-3.5 py-0.5 text-xs font-extrabold uppercase tracking-widest text-white/90">
            {subtitle}
          </div>
        )}
        <Logo light className="text-5xl sm:text-7xl" />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <ModeBadge mode={mode} />
          <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold">{questionCount} questions</span>
          {mode === "survival" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold">
              <Heart className="h-3.5 w-3.5 fill-k-red text-k-red" /> {lives} lives
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold capitalize">
            <Shield className="h-3.5 w-3.5" /> {antiCheat}
          </span>
        </div>
        <p className="mt-2 max-w-lg text-sm font-semibold text-white/75">{m.desc}</p>
        {statusStrip && <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{statusStrip}</div>}
      </div>

      <div className="mx-auto mt-6 flex w-full max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-md bg-black/30 px-4 py-2 text-xl font-black sm:text-2xl">
          <Users className="h-6 w-6" /> {players.length}
        </div>
        <div className="flex items-center gap-2">
          {role === "host" && onToggleLock && (
            <button
              type="button"
              onClick={onToggleLock}
              className={cn(
                "inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors",
                locked ? "bg-white text-k-purple" : "bg-black/30 text-white hover:bg-black/40"
              )}
              title={locked ? "Unlock room" : "Lock room"}
              aria-label={locked ? "Unlock room" : "Lock room"}
            >
              {locked ? <Lock className="h-5 w-5" /> : <LockOpen className="h-5 w-5" />}
            </button>
          )}
          {showBotButton && onAddBot && (
            <Button variant="glass" onClick={onAddBot} disabled={players.length >= maxPlayers}>
              <Plus className="h-4 w-4" /> Bot
            </Button>
          )}
          {showStartButton && onStart && (
            <Button variant="white" size="lg" onClick={onStart} disabled={players.length === 0} className="px-8 text-k-ink">
              Start
            </Button>
          )}
        </div>
      </div>

      <div className="mx-auto mt-6 w-full max-w-5xl flex-1">
        {players.length === 0 ? (
          <div className="mx-auto mt-6 w-fit animate-bob rounded-md bg-black/30 px-6 py-4 text-lg font-extrabold sm:text-xl">
            Waiting for players…
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-2.5 sm:gap-3">
            {players.map((p) => {
              const mine = p.id === localId;
              const removable = !mine && Boolean(onKick);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => removable && onKick?.(p.id)}
                  disabled={!removable}
                  title={mine ? "That's you!" : removable ? "Click to remove" : p.name}
                  className={cn(
                    "inline-flex animate-pop-in items-center gap-2 rounded-md px-4 py-2 text-base font-extrabold text-white sm:text-lg",
                    mine ? "bg-white text-k-purple" : cn("bg-black/30", removable && "hover:line-through")
                  )}
                >
                  <span className="text-xl leading-none">{p.avatar}</span> {p.name}
                </button>
              );
            })}
          </div>
        )}
        {mode === "team" && players.length > 0 && (
          <p className="mt-5 text-center text-sm font-bold text-white/70">Crimson vs Cobalt squads are auto-balanced when the game starts.</p>
        )}
        {role === "host" && (
          <p className="mt-6 text-center text-xs font-semibold text-white/55">
            {tipText || "Tip: open the player tab (or share the link) to join from another browser tab. Click a name to remove it."}
          </p>
        )}
      </div>
    </div>
  );
}

function Lobby({ state, actions, role, localId }: { state: GameState; actions: GameActions; role: "host" | "solo"; localId?: string }) {
  const joinUrl = `${window.location.origin}${window.location.pathname}#/join?pin=${state.pin}`;
  const displayUrl = `${window.location.host || "andzee"}/#/join`;
  return (
    <GameLobby
      pin={state.pin}
      joinUrl={joinUrl}
      displayUrl={displayUrl}
      quizTitle={state.quizTitle}
      mode={state.mode}
      questionCount={state.questions.length}
      maxPlayers={state.settings.maxPlayers}
      lives={state.settings.lives}
      antiCheat={state.settings.antiCheat}
      players={state.players}
      locked={state.locked}
      role={role}
      localId={localId}
      showJoinCard={role === "host"}
      onToggleLock={actions.toggleLock}
      onAddBot={actions.addBot}
      onStart={actions.start}
      onKick={actions.kick}
      onOpenPlayerTab={() => window.open(joinUrl, "_blank")}
    />
  );
}

/* ---------------- intro & preview ---------------- */

export function GameIntro({
  quizTitle,
  mode,
  players,
  me,
  phaseStartedAt,
  phaseEndsAt,
}: {
  quizTitle: string;
  mode: ModeId;
  players: Player[];
  me?: Player;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
}) {
  const crimson = players.filter((p) => p.team === "crimson").length;
  const cobalt = players.filter((p) => p.team === "cobalt").length;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="flex gap-3">
        {(["triangle", "diamond", "circle", "square"] as const).map((s, i) => (
          <span
            key={s}
            className={cn("flex h-14 w-14 animate-bob items-center justify-center rounded-md shadow-lg sm:h-16 sm:w-16", ["bg-k-red", "bg-k-blue", "bg-k-yellow", "bg-k-green"][i])}
            style={{ animationDelay: `${i * 0.15}s` }}
          >
            <Shape shape={s} className="h-7 w-7 text-white" />
          </span>
        ))}
      </div>
      <h1 className="max-w-4xl animate-zoom-in text-3xl font-black sm:text-5xl">{quizTitle}</h1>
      <ModeBadge mode={mode} className="px-4 py-1.5 text-sm" />
      <ul className="max-w-xl space-y-1 text-sm font-semibold text-white/85 sm:text-base">
        {MODE_META[mode].rules.map((r) => (
          <li key={r}>• {r}</li>
        ))}
      </ul>
      {mode === "team" && (
        <div className="flex gap-3">
          <span className="rounded-md bg-k-red px-4 py-2 font-black">Crimson · {crimson}</span>
          <span className="rounded-md bg-k-blue px-4 py-2 font-black">Cobalt · {cobalt}</span>
        </div>
      )}
      {me?.team && <p className="text-xl font-black">You're on Team {TEAM_META[me.team].name}!</p>}
      <div className="w-64">
        <PhaseProgress start={phaseStartedAt} end={phaseEndsAt} />
      </div>
    </div>
  );
}

function Intro({ state, me }: { state: GameState; me?: Player }) {
  return (
    <GameIntro
      quizTitle={state.quizTitle}
      mode={state.mode}
      players={state.players}
      me={me}
      phaseStartedAt={state.phaseStartedAt}
      phaseEndsAt={state.phaseEndsAt}
    />
  );
}

export function GameQuestionPreview({
  qIndex,
  totalQuestions,
  qType,
  qText,
  points = "standard",
  phaseStartedAt,
  phaseEndsAt,
}: {
  qIndex: number;
  totalQuestions: number;
  qType: QuestionType;
  qText: string;
  points?: "standard" | "double" | "none";
  phaseStartedAt: number;
  phaseEndsAt: number | null;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 p-4 sm:p-8">
      <span className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-extrabold">
        Question {qIndex + 1} of {totalQuestions}
        {qType === "truefalse" ? " · True or false" : ""}
      </span>
      {points === "double" && (
        <span className="animate-wiggle rounded-md bg-k-gold px-5 py-2 text-xl font-black text-k-ink shadow-lg">2x Double points!</span>
      )}
      {points === "none" && <span className="rounded-md bg-black/30 px-4 py-1.5 font-extrabold">No points for this one</span>}
      <div className="w-full max-w-5xl animate-zoom-in rounded-lg bg-white px-5 py-8 text-center text-2xl font-black text-k-ink shadow-2xl sm:px-10 sm:py-12 sm:text-4xl">
        {qText}
      </div>
      <div className="w-full max-w-5xl">
        <PhaseProgress start={phaseStartedAt} end={phaseEndsAt} />
      </div>
    </div>
  );
}

function QuestionPreview({ state }: { state: GameState }) {
  const q = state.questions[state.qIndex];
  return (
    <GameQuestionPreview
      qIndex={state.qIndex}
      totalQuestions={state.questions.length}
      qType={q.type}
      qText={q.text}
      points={q.points}
      phaseStartedAt={state.phaseStartedAt}
      phaseEndsAt={state.phaseEndsAt}
    />
  );
}

/* ---------------- live question ---------------- */

export function GameLiveQuestion({
  qText,
  qType,
  options,
  correct,
  media,
  optionCounts,
  qIndex,
  totalQuestions,
  reveal,
  paused = false,
  phaseStartedAt,
  phaseEndsAt,
  timerStyle = "circle",
  hideWatermark = false,
  showTimesUpOverlay = false,
  players,
  mode,
  maxLives,
  teamStreak,
  fastestId,
  answered,
  me,
  onAnswer,
  autoBanner,
  customCenter,
  extraAboveTiles,
  showAnswerTiles = true,
}: {
  qText: string;
  qType: QuestionType;
  options: string[];
  correct: number[] | null;
  media?: string;
  optionCounts?: number[];
  qIndex: number;
  totalQuestions?: number;
  reveal: boolean;
  paused?: boolean;
  phaseStartedAt?: number;
  phaseEndsAt: number | null;
  timerStyle?: "circle" | "bar";
  hideWatermark?: boolean;
  showTimesUpOverlay?: boolean;
  players: Player[];
  mode: ModeId;
  maxLives: number;
  teamStreak: Record<"crimson" | "cobalt", number>;
  fastestId: string | null;
  answered: number;
  me?: Player;
  onAnswer?: (playerId: string, choice: number) => void;
  autoBanner?: ReactNode;
  customCenter?: ReactNode;
  extraAboveTiles?: ReactNode;
  showAnswerTiles?: boolean;
}) {
  const myAnswer = me?.answers[qIndex];
  const canAnswer = !!me && !!onAnswer && !reveal && !myAnswer && !me.eliminated;
  const [showFeedback, setShowFeedback] = useState(false);

  useEffect(() => {
    if (!reveal) {
      setShowFeedback(false);
      return;
    }
    if (!me && !showTimesUpOverlay) return;
    if (me && me.eliminated && me.eliminatedAt !== qIndex) return;
    setShowFeedback(true);
    const t = window.setTimeout(() => setShowFeedback(false), 2600);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, qIndex, showTimesUpOverlay]);

  const fastest = fastestId ? players.find((p) => p.id === fastestId) : undefined;
  const newlyOut = reveal ? players.filter((p) => p.eliminated && p.eliminatedAt === qIndex) : [];
  const aliveCount = players.filter((p) => !p.eliminated).length;
  const rankedPlayers = useMemo(() => rankPlayers(players, mode), [players, mode]);
  const leader = rankedPlayers[0];

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2 sm:gap-3 sm:px-5 sm:pb-4">
      {totalQuestions ? (
        <div className="flex items-center justify-center gap-2">
          <span className="rounded-full bg-white/15 px-4 py-1 text-xs font-extrabold sm:text-sm">
            Question {qIndex + 1} of {totalQuestions}
            {qType === "truefalse" ? " · True or false" : ""}
          </span>
          {!reveal && timerStyle === "bar" && (
            <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold sm:text-sm">
              {answered} {answered === 1 ? "Answer" : "Answers"}
            </span>
          )}
        </div>
      ) : null}

      <div className="rounded-md bg-white px-4 py-3 text-center text-lg font-black text-k-ink shadow-lg sm:py-5 sm:text-3xl">
        {paused && (
          <span className="mr-2 inline-block rounded-full bg-k-gold px-2.5 py-0.5 align-middle text-xs font-black text-k-ink">PAUSED</span>
        )}
        {qText}
      </div>

      {timerStyle === "bar" && !reveal && phaseEndsAt && (
        <div className="w-full px-1">
          <PhaseProgress start={phaseStartedAt ?? Date.now()} end={phaseEndsAt} className="h-3.5" />
        </div>
      )}

      <div className="relative flex min-h-[140px] flex-1 items-center gap-2 sm:min-h-[200px] sm:gap-4">
        {timerStyle === "circle" && (
          <div className="flex w-16 shrink-0 justify-center sm:w-28">{!reveal && phaseEndsAt && <TimerCircle endsAt={phaseEndsAt} sound />}</div>
        )}
        <div className="flex h-full min-h-[140px] flex-1 items-center justify-center py-2 sm:min-h-[200px]">
          {customCenter ? (
            customCenter
          ) : reveal && options.length > 0 && (qType === "quiz" || qType === "truefalse" || qType === "poll") ? (
            <div className={cn("w-full pt-8", timerStyle === "bar" ? "h-[220px] sm:h-[300px] lg:h-[340px]" : "h-[170px] sm:h-[250px] lg:h-[290px]")}>
              <ResultsChart
                type={qType === "truefalse" ? "truefalse" : "quiz"}
                options={options}
                correct={qType === "poll" ? null : correct}
                players={players}
                qIndex={qIndex}
                countsOverride={optionCounts}
              />
            </div>
          ) : media ? (
            <MediaView media={media} className="max-h-[260px]" />
          ) : !hideWatermark ? (
            <Logo light className="text-6xl opacity-30 sm:text-8xl" />
          ) : null}
        </div>
        {timerStyle === "circle" && (
          <div className="flex w-16 shrink-0 flex-col items-center sm:w-28">
            {!reveal && (
              <>
                <span className="text-3xl font-black sm:text-5xl">{answered}</span>
                <span className="text-xs font-extrabold sm:text-sm">Answers</span>
              </>
            )}
          </div>
        )}
      </div>

      {autoBanner}

      {/* mode strips */}
      {mode === "team" && <TeamBar players={players} streak={teamStreak} className="mx-auto max-w-3xl" />}
      {mode === "survival" && (
        <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-extrabold">
          <span className="rounded-full bg-black/30 px-3 py-1">
            {aliveCount} of {players.length} still standing
          </span>
          {newlyOut.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-k-wrong px-3 py-1">
              <Skull className="h-4 w-4" />
              {newlyOut
                .slice(0, 3)
                .map((p) => p.name)
                .join(", ")}
              {newlyOut.length > 3 ? ` +${newlyOut.length - 3}` : ""} eliminated
            </span>
          )}
        </div>
      )}
      {mode === "speed" && reveal && fastest && (
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-k-gold px-4 py-1 text-sm font-black text-k-ink">
            <Zap className="h-4 w-4" /> Fastest finger: {fastest.avatar} {fastest.name}
          </span>
        </div>
      )}
      {mode === "mystery" && me && <ClueList clues={me.revealedClues} className="mx-auto w-full max-w-3xl" />}
      {me?.eliminated && !reveal && (
        <div className="mx-auto rounded-md bg-black/40 px-4 py-2 text-sm font-extrabold">
          <Skull className="mr-1 inline h-4 w-4" /> You're out. Spectating the rest of the game…
        </div>
      )}
      {me && myAnswer && !reveal && (
        <div className="mx-auto animate-slide-down rounded-md bg-black/40 px-4 py-2 text-sm font-extrabold">Answer locked in! Waiting for others…</div>
      )}

      {extraAboveTiles}

      {showAnswerTiles && (
        <div className="grid grid-cols-2 gap-1.5 sm:gap-3">
          {options.map((opt, i) => {
            let st: TileState = "idle";
            if (reveal && qType !== "poll") st = (correct || []).includes(i) ? "correct" : "wrong";
            else if (me?.fiftyRemoved.includes(i)) st = "removed";
            else if (myAnswer) st = myAnswer.choice === i ? "selected" : "dimmed";
            else if (me?.eliminated) st = "dimmed";
            return (
              <AnswerTile
                key={i}
                index={i}
                type={qType === "truefalse" ? "truefalse" : "quiz"}
                text={opt}
                state={st}
                kbd={me ? i + 1 : undefined}
                onClick={canAnswer ? () => onAnswer!(me!.id, i) : undefined}
                className={cn("min-h-[64px] sm:min-h-[92px]", options.length <= 2 && "min-h-[96px] sm:min-h-[140px]")}
              />
            );
          })}
        </div>
      )}

      {showFeedback && (me || showTimesUpOverlay) && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-k-purple-deep/60 p-4 backdrop-blur-[2px]"
          onClick={() => setShowFeedback(false)}
        >
          {me ? (
            <FeedbackCard
              player={me}
              answered={!!myAnswer}
              mode={mode}
              maxLives={maxLives}
              message={rankMessage(players, mode, me.id)}
            />
          ) : (
            <div className="flex w-full max-w-md animate-zoom-in flex-col items-center gap-4 rounded-xl bg-k-wrong p-6 text-center text-white shadow-2xl sm:p-8">
              <h2 className="text-4xl font-black sm:text-5xl" style={{ textShadow: "0 2px 4px rgba(0,0,0,0.2)" }}>
                Time's up
              </h2>
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white">
                <X className="h-12 w-12 text-k-wrong" strokeWidth={4} />
              </span>
              <div className="text-lg font-extrabold">
                {answered} of {players.length} answered
              </div>
              {leader && (
                <p className="text-base font-bold text-white/95">
                  Leading: {leader.avatar} {leader.name} ({fmt(leader.score)} pts)
                </p>
              )}
              <span className="text-xs font-bold opacity-75">Tap anywhere to view results</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function LiveQuestion({ state, actions, me }: { state: GameState; actions: GameActions; me?: Player }) {
  const q = state.questions[state.qIndex];
  return (
    <GameLiveQuestion
      qText={q.text}
      qType={q.type}
      options={q.options}
      correct={q.correct}
      media={q.media}
      qIndex={state.qIndex}
      reveal={state.phase === "reveal"}
      phaseEndsAt={state.phaseEndsAt}
      players={state.players}
      mode={state.mode}
      maxLives={state.settings.lives}
      teamStreak={state.teamStreak}
      fastestId={state.fastestId}
      answered={answeredCount(state)}
      me={me}
      onAnswer={actions.answer}
    />
  );
}

/* ---------------- scoreboard ---------------- */

export function GameScoreboard({
  players,
  mode,
  maxLives,
  teamStreak,
  teamBonus,
  localId,
  highlightLeader = false,
  autoBanner,
  footer,
}: {
  players: Player[];
  mode: ModeId;
  maxLives: number;
  teamStreak: Record<"crimson" | "cobalt", number>;
  teamBonus: Record<"crimson" | "cobalt", number>;
  localId?: string;
  highlightLeader?: boolean;
  autoBanner?: ReactNode;
  footer?: ReactNode;
}) {
  const crimson = teamScore({ players }, "crimson");
  const cobalt = teamScore({ players }, "cobalt");
  const aliveCount = players.filter((p) => !p.eliminated).length;
  return (
    <div className="flex flex-1 flex-col items-center gap-5 px-3 py-4 sm:px-6 sm:py-6">
      <div className="animate-zoom-in rounded-md bg-white px-8 py-3 text-2xl font-black text-k-ink shadow-xl sm:text-4xl">Scoreboard</div>
      {autoBanner}
      {mode === "team" && (
        <div className="grid w-full max-w-3xl grid-cols-2 gap-3">
          {(["crimson", "cobalt"] as const).map((t) => {
            const score = t === "crimson" ? crimson : cobalt;
            const leading = score >= (t === "crimson" ? cobalt : crimson) && crimson !== cobalt;
            return (
              <div key={t} className={cn("rounded-md p-4 text-center shadow-lg", TEAM_META[t].bg, leading && "ring-4 ring-k-gold")}>
                <div className="text-sm font-extrabold uppercase tracking-wide opacity-90">
                  {TEAM_META[t].name} {leading && "· leading"}
                </div>
                <div className="text-3xl font-black tabular-nums sm:text-4xl">{fmt(score)}</div>
                <div className="text-xs font-bold opacity-80">Team streak {teamStreak[t]} · bonus +{teamBonus[t]}</div>
              </div>
            );
          })}
        </div>
      )}
      {mode === "survival" && (
        <div className="rounded-full bg-black/30 px-4 py-1.5 text-sm font-extrabold">
          {aliveCount} of {players.length} players still standing
        </div>
      )}
      <ScoreboardList players={players} mode={mode} maxLives={maxLives} highlightId={localId} highlightLeader={highlightLeader} />
      {footer}
    </div>
  );
}

function ScoreboardView({ state, localId }: { state: GameState; localId?: string }) {
  return (
    <GameScoreboard
      players={state.players}
      mode={state.mode}
      maxLives={state.settings.lives}
      teamStreak={state.teamStreak}
      teamBonus={state.teamBonus}
      localId={localId}
    />
  );
}

/* ---------------- podium ---------------- */

export function GamePodium({
  quizTitle,
  mode,
  players,
  played,
  endedEarly = false,
  maxLives,
  me,
  controlledStage,
  onExit,
  onPlayAgain,
  playAgainLabel = "Play again",
  extraActions,
}: {
  quizTitle: string;
  mode: ModeId;
  players: Player[];
  played: number;
  endedEarly?: boolean;
  maxLives: number;
  me?: Player;
  controlledStage?: number;
  onExit: () => void;
  onPlayAgain: () => void;
  playAgainLabel?: string;
  extraActions?: ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const ranked = useMemo(() => rankPlayers(players, mode), [players, mode]);
  const myRank = me ? ranked.findIndex((p) => p.id === me.id) + 1 : 0;
  const crimson = teamScore({ players }, "crimson");
  const cobalt = teamScore({ players }, "cobalt");
  const winner = crimson === cobalt ? null : crimson > cobalt ? "crimson" : "cobalt";

  return (
    <div className="flex flex-1 flex-col items-center px-3 pt-2 sm:px-6">
      <div className="text-center">
        <div className="text-sm font-extrabold uppercase tracking-widest text-white/60">Podium</div>
        <h2 className="text-2xl font-black sm:text-4xl">{quizTitle}</h2>
        {mode === "survival" && endedEarly && <p className="mt-1 font-bold text-white/80">Last player standing! The arena ended early.</p>}
      </div>
      {mode === "team" && (
        <div
          className={cn(
            "mt-3 animate-zoom-in rounded-md px-6 py-2 text-center text-xl font-black shadow-lg sm:text-2xl",
            winner ? TEAM_META[winner].bg : "bg-black/30"
          )}
          style={controlledStage === undefined ? { animationDelay: "3s" } : undefined}
        >
          {winner ? `Team ${TEAM_META[winner].name} wins!` : "It's a tie!"}{" "}
          <span className="text-base font-bold opacity-90">
            {fmt(crimson)} – {fmt(cobalt)}
          </span>
        </div>
      )}
      <div className="mt-4 h-[46vh] min-h-[300px] w-full max-w-3xl">
        <Podium players={players} mode={mode} highlightId={me?.id} controlledStage={controlledStage} />
      </div>
      {me ? (
        <div
          className="mt-4 w-full max-w-xl animate-fade-up rounded-md bg-white p-4 text-center text-k-ink shadow-xl"
          style={controlledStage === undefined ? { animationDelay: "3.2s" } : undefined}
        >
          <div className="text-lg font-black sm:text-xl">
            {myRank === 1 ? "🏆 You won!" : myRank <= 3 ? `🎉 You made the podium in ${ordinal(myRank)}!` : `You finished ${ordinal(myRank)} of ${ranked.length}`}
          </div>
          <div className="mt-1 text-sm font-bold text-k-ink/70">
            {fmt(me.score)} pts · {me.correctCount}/{played} correct · best streak {me.bestStreak}
          </div>
        </div>
      ) : ranked[0] ? (
        <div
          className="mt-4 w-full max-w-xl animate-fade-up rounded-md bg-white p-4 text-center text-k-ink shadow-xl"
          style={controlledStage === undefined ? { animationDelay: "0.4s" } : undefined}
        >
          <div className="text-lg font-black sm:text-xl">
            🏆 {ranked[0].avatar} {ranked[0].name} finished 1st of {ranked.length}
          </div>
          <div className="mt-1 text-sm font-bold text-k-ink/70">
            {fmt(ranked[0].score)} pts · {ranked[0].correctCount}/{played} correct · best streak {ranked[0].bestStreak}
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2 py-5 sm:gap-3">
        {extraActions}
        <Button variant="white" onClick={onPlayAgain} className="text-k-ink">
          <RotateCcw className="h-4 w-4" /> {playAgainLabel}
        </Button>
        <Button variant="glass" onClick={() => setShowAll(true)}>
          <Trophy className="h-4 w-4" /> Full results
        </Button>
        <Button variant="glass" onClick={onExit}>
          <Home className="h-4 w-4" /> Exit
        </Button>
      </div>

      <Modal open={showAll} onClose={() => setShowAll(false)} title="Final results" className="max-w-2xl">
        <div className="overflow-x-auto p-2 sm:p-4">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-k-ink/50">
                <th className="px-2 py-2">#</th>
                <th className="px-2 py-2">Player</th>
                <th className="px-2 py-2 text-right">Score</th>
                <th className="px-2 py-2 text-right">Correct</th>
                <th className="hidden px-2 py-2 text-right sm:table-cell">Best streak</th>
                {mode === "survival" && <th className="px-2 py-2 text-right">Lives</th>}
              </tr>
            </thead>
            <tbody>
              {ranked.map((p, i) => (
                <tr key={p.id} className={cn("border-t border-black/5 font-bold", p.id === me?.id && "bg-k-lilac")}>
                  <td className="px-2 py-2.5 font-black">{i + 1}</td>
                  <td className="px-2 py-2.5">
                    <span className="flex items-center gap-2">
                      <Avatar emoji={p.avatar} className="h-7 w-7 bg-k-gray text-base shadow-none" />
                      <span className="truncate">{p.name}</span>
                      {p.team && <TeamChip team={p.team} />}
                      {p.isBot && <span className="rounded bg-k-gray px-1.5 text-[10px] uppercase text-k-ink/50">bot</span>}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{fmt(p.score)}</td>
                  <td className="px-2 py-2.5 text-right">
                    {p.correctCount}/{played} <span className="text-k-ink/40">({Math.round((p.correctCount / Math.max(1, played)) * 100)}%)</span>
                  </td>
                  <td className="hidden px-2 py-2.5 text-right sm:table-cell">{p.bestStreak}</td>
                  {mode === "survival" && (
                    <td className="px-2 py-2.5 text-right">
                      <Lives lives={p.lives} max={maxLives} eliminated={p.eliminated} className="justify-end" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}

function PodiumView({ state, me, onExit, onPlayAgain }: { state: GameState; me?: Player; onExit: () => void; onPlayAgain: () => void }) {
  return (
    <GamePodium
      quizTitle={state.quizTitle}
      mode={state.mode}
      players={state.players}
      played={state.qIndex + 1}
      endedEarly={state.endedEarly}
      maxLives={state.settings.lives}
      me={me}
      onExit={onExit}
      onPlayAgain={onPlayAgain}
    />
  );
}

/* ---------------- solo player bar ---------------- */

function SoloBar({ state, me, actions }: { state: GameState; me: Player; actions: GameActions }) {
  const q = state.questions[state.qIndex];
  const usable = canUsePowerUps(state, me);
  const showPowerUps = state.phase === "question" || state.phase === "answering";
  return (
    <div className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-2 bg-white px-3 py-2 text-k-ink sm:min-h-16 sm:gap-3 sm:px-5">
      <Avatar emoji={me.avatar} className="h-9 w-9 bg-k-lilac text-xl shadow-none" />
      <span className="max-w-[120px] truncate font-extrabold sm:max-w-[200px]">{me.name}</span>
      {me.team && <TeamChip team={me.team} />}
      {state.mode === "survival" && <Lives lives={me.lives} max={state.settings.lives} eliminated={me.eliminated} className="text-k-ink" />}
      {showPowerUps && q && (
        <PowerUps
          player={me}
          mode={state.mode}
          canUse={usable}
          allowFifty={q.options.length > 2}
          clueCount={getClues(q).length}
          onFifty={() => actions.fifty(me.id)}
          onBoost={() => actions.boost(me.id)}
          onClue={() => actions.clue(me.id)}
          className="order-last w-full justify-center sm:order-none sm:mx-auto sm:w-auto"
        />
      )}
      <span className="ml-auto rounded bg-k-ink px-4 py-1.5 text-lg font-black tabular-nums text-white">{fmt(me.score)}</span>
    </div>
  );
}
