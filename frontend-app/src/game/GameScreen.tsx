import { useEffect, useMemo, useState } from "react";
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
import type { GameState, Player } from "@/lib/types";
import type { GameActions } from "@/lib/useGame";
import { activePlayers, answeredCount, canUsePowerUps, getClues, rankPlayers, teamScore } from "@/lib/engine";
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

function Lobby({ state, actions, role, localId }: { state: GameState; actions: GameActions; role: "host" | "solo"; localId?: string }) {
  const joinUrl = `${window.location.origin}${window.location.pathname}#/join?pin=${state.pin}`;
  const displayUrl = `${window.location.host || "andzee"}/#/join`;
  const m = MODE_META[state.mode];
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
      {role === "host" ? (
        <div className="mx-auto flex w-full max-w-4xl animate-slide-down flex-col overflow-hidden rounded-lg bg-white text-k-ink shadow-2xl sm:flex-row">
          <div className="flex-1 border-b border-black/10 p-4 sm:border-b-0 sm:border-r sm:p-5">
            <div className="text-sm font-bold text-k-ink/60">Join at</div>
            <div className="break-all text-lg font-black sm:text-2xl">{displayUrl}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="lilac" onClick={copy}>
                <Copy className="h-4 w-4" /> Copy link
              </Button>
              <Button size="sm" variant="lilac" onClick={() => window.open(joinUrl, "_blank")}>
                <ExternalLink className="h-4 w-4" /> Open player tab
              </Button>
            </div>
          </div>
          <div className="flex flex-col justify-center p-4 text-center sm:min-w-[300px] sm:p-5 sm:text-left">
            <div className="text-sm font-bold text-k-ink/60">Game PIN:</div>
            <div className="font-black leading-none tracking-[0.06em] text-k-ink" style={{ fontSize: "clamp(2.8rem, 7vw, 4.75rem)" }}>
              {state.pin}
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-2xl animate-slide-down rounded-lg bg-white px-5 py-4 text-center text-k-ink shadow-2xl">
          <div className="text-sm font-bold text-k-ink/60">Solo practice arena</div>
          <div className="text-xl font-black sm:text-2xl">{state.quizTitle}</div>
        </div>
      )}

      <div className="mt-6 flex flex-col items-center text-center">
        <Logo light className="text-5xl sm:text-7xl" />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <ModeBadge mode={state.mode} />
          <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold">{state.questions.length} questions</span>
          {state.mode === "survival" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold">
              <Heart className="h-3.5 w-3.5 fill-k-red text-k-red" /> {state.settings.lives} lives
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold capitalize">
            <Shield className="h-3.5 w-3.5" /> {state.settings.antiCheat}
          </span>
        </div>
        <p className="mt-2 max-w-lg text-sm font-semibold text-white/75">{m.desc}</p>
      </div>

      <div className="mx-auto mt-6 flex w-full max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-md bg-black/30 px-4 py-2 text-xl font-black sm:text-2xl">
          <Users className="h-6 w-6" /> {state.players.length}
        </div>
        <div className="flex items-center gap-2">
          {role === "host" && (
            <button
              type="button"
              onClick={actions.toggleLock}
              className={cn(
                "inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors",
                state.locked ? "bg-white text-k-purple" : "bg-black/30 text-white hover:bg-black/40"
              )}
              title={state.locked ? "Unlock room" : "Lock room"}
              aria-label={state.locked ? "Unlock room" : "Lock room"}
            >
              {state.locked ? <Lock className="h-5 w-5" /> : <LockOpen className="h-5 w-5" />}
            </button>
          )}
          <Button variant="glass" onClick={actions.addBot} disabled={state.players.length >= state.settings.maxPlayers}>
            <Plus className="h-4 w-4" /> Bot
          </Button>
          <Button variant="white" size="lg" onClick={actions.start} disabled={state.players.length === 0} className="px-8 text-k-ink">
            Start
          </Button>
        </div>
      </div>

      <div className="mx-auto mt-6 w-full max-w-5xl flex-1">
        {state.players.length === 0 ? (
          <div className="mx-auto mt-6 w-fit animate-bob rounded-md bg-black/30 px-6 py-4 text-lg font-extrabold sm:text-xl">
            Waiting for players…
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-2.5 sm:gap-3">
            {state.players.map((p) => {
              const mine = p.id === localId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => !mine && actions.kick(p.id)}
                  disabled={mine}
                  title={mine ? "That's you!" : "Click to remove"}
                  className={cn(
                    "inline-flex animate-pop-in items-center gap-2 rounded-md px-4 py-2 text-base font-extrabold text-white sm:text-lg",
                    mine ? "bg-white text-k-purple" : "bg-black/30 hover:line-through"
                  )}
                >
                  <span className="text-xl leading-none">{p.avatar}</span> {p.name}
                </button>
              );
            })}
          </div>
        )}
        {state.mode === "team" && state.players.length > 0 && (
          <p className="mt-5 text-center text-sm font-bold text-white/70">Crimson vs Cobalt squads are auto-balanced when the game starts.</p>
        )}
        {role === "host" && (
          <p className="mt-6 text-center text-xs font-semibold text-white/55">
            Tip: open the player tab (or share the link) to join from another browser tab. Click a name to remove it.
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------------- intro & preview ---------------- */

function Intro({ state, me }: { state: GameState; me?: Player }) {
  const crimson = state.players.filter((p) => p.team === "crimson").length;
  const cobalt = state.players.filter((p) => p.team === "cobalt").length;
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
      <h1 className="max-w-4xl animate-zoom-in text-3xl font-black sm:text-5xl">{state.quizTitle}</h1>
      <ModeBadge mode={state.mode} className="px-4 py-1.5 text-sm" />
      <ul className="max-w-xl space-y-1 text-sm font-semibold text-white/85 sm:text-base">
        {MODE_META[state.mode].rules.map((r) => (
          <li key={r}>• {r}</li>
        ))}
      </ul>
      {state.mode === "team" && (
        <div className="flex gap-3">
          <span className="rounded-md bg-k-red px-4 py-2 font-black">Crimson · {crimson}</span>
          <span className="rounded-md bg-k-blue px-4 py-2 font-black">Cobalt · {cobalt}</span>
        </div>
      )}
      {me?.team && <p className="text-xl font-black">You're on Team {TEAM_META[me.team].name}!</p>}
      <div className="w-64">
        <PhaseProgress start={state.phaseStartedAt} end={state.phaseEndsAt} />
      </div>
    </div>
  );
}

function QuestionPreview({ state }: { state: GameState }) {
  const q = state.questions[state.qIndex];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 p-4 sm:p-8">
      <span className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-extrabold">
        Question {state.qIndex + 1} of {state.questions.length}
        {q.type === "truefalse" ? " · True or false" : ""}
      </span>
      {q.points === "double" && (
        <span className="animate-wiggle rounded-md bg-k-gold px-5 py-2 text-xl font-black text-k-ink shadow-lg">2x Double points!</span>
      )}
      {q.points === "none" && <span className="rounded-md bg-black/30 px-4 py-1.5 font-extrabold">No points for this one</span>}
      <div className="w-full max-w-5xl animate-zoom-in rounded-lg bg-white px-5 py-8 text-center text-2xl font-black text-k-ink shadow-2xl sm:px-10 sm:py-12 sm:text-4xl">
        {q.text}
      </div>
      <div className="w-full max-w-5xl">
        <PhaseProgress start={state.phaseStartedAt} end={state.phaseEndsAt} />
      </div>
    </div>
  );
}

/* ---------------- live question ---------------- */

function LiveQuestion({ state, actions, me }: { state: GameState; actions: GameActions; me?: Player }) {
  const q = state.questions[state.qIndex];
  const reveal = state.phase === "reveal";
  const myAnswer = me?.answers[state.qIndex];
  const canAnswer = !!me && !reveal && !myAnswer && !me.eliminated;
  const count = answeredCount(state);
  const [showFeedback, setShowFeedback] = useState(false);

  useEffect(() => {
    if (!reveal || !me) return;
    if (me.eliminated && me.eliminatedAt !== state.qIndex) return;
    setShowFeedback(true);
    const t = window.setTimeout(() => setShowFeedback(false), 2600);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, state.qIndex]);

  const fastest = state.fastestId ? state.players.find((p) => p.id === state.fastestId) : undefined;
  const newlyOut = reveal ? state.players.filter((p) => p.eliminated && p.eliminatedAt === state.qIndex) : [];

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2 sm:gap-3 sm:px-5 sm:pb-4">
      <div className="rounded-md bg-white px-4 py-3 text-center text-lg font-black text-k-ink shadow-lg sm:py-5 sm:text-3xl">{q.text}</div>

      <div className="relative flex min-h-[140px] flex-1 items-center gap-2 sm:min-h-[200px] sm:gap-4">
        <div className="flex w-16 shrink-0 justify-center sm:w-28">{!reveal && <TimerCircle endsAt={state.phaseEndsAt} sound />}</div>
        <div className="flex h-full min-h-[140px] flex-1 items-center justify-center py-2 sm:min-h-[200px]">
          {reveal ? (
            <div className="h-[170px] w-full pt-8 sm:h-[250px] lg:h-[290px]">
              <ResultsChart type={q.type} options={q.options} correct={q.correct} players={state.players} qIndex={state.qIndex} />
            </div>
          ) : q.media ? (
            <MediaView media={q.media} className="max-h-[260px]" />
          ) : (
            <Logo light className="text-6xl opacity-30 sm:text-8xl" />
          )}
        </div>
        <div className="flex w-16 shrink-0 flex-col items-center sm:w-28">
          {!reveal && (
            <>
              <span className="text-3xl font-black sm:text-5xl">{count}</span>
              <span className="text-xs font-extrabold sm:text-sm">Answers</span>
            </>
          )}
        </div>
      </div>

      {/* mode strips */}
      {state.mode === "team" && <TeamBar players={state.players} streak={state.teamStreak} className="mx-auto max-w-3xl" />}
      {state.mode === "survival" && (
        <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-extrabold">
          <span className="rounded-full bg-black/30 px-3 py-1">
            {activePlayers(state).length} of {state.players.length} still standing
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
      {state.mode === "speed" && reveal && fastest && (
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-k-gold px-4 py-1 text-sm font-black text-k-ink">
            <Zap className="h-4 w-4" /> Fastest finger: {fastest.avatar} {fastest.name}
          </span>
        </div>
      )}
      {state.mode === "mystery" && me && <ClueList clues={me.revealedClues} className="mx-auto w-full max-w-3xl" />}
      {me?.eliminated && !reveal && (
        <div className="mx-auto rounded-md bg-black/40 px-4 py-2 text-sm font-extrabold">
          <Skull className="mr-1 inline h-4 w-4" /> You're out. Spectating the rest of the game…
        </div>
      )}
      {me && myAnswer && !reveal && (
        <div className="mx-auto animate-slide-down rounded-md bg-black/40 px-4 py-2 text-sm font-extrabold">Answer locked in! Waiting for others…</div>
      )}

      <div className="grid grid-cols-2 gap-1.5 sm:gap-3">
        {q.options.map((opt, i) => {
          let st: TileState = "idle";
          if (reveal) st = q.correct.includes(i) ? "correct" : "wrong";
          else if (me?.fiftyRemoved.includes(i)) st = "removed";
          else if (myAnswer) st = myAnswer.choice === i ? "selected" : "dimmed";
          else if (me?.eliminated) st = "dimmed";
          return (
            <AnswerTile
              key={i}
              index={i}
              type={q.type}
              text={opt}
              state={st}
              kbd={me ? i + 1 : undefined}
              onClick={canAnswer ? () => actions.answer(me!.id, i) : undefined}
              className={cn("min-h-[64px] sm:min-h-[92px]", q.options.length <= 2 && "min-h-[96px] sm:min-h-[140px]")}
            />
          );
        })}
      </div>

      {showFeedback && me && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-k-purple-deep/60 p-4 backdrop-blur-[2px]"
          onClick={() => setShowFeedback(false)}
        >
          <FeedbackCard
            player={me}
            answered={!!myAnswer}
            mode={state.mode}
            maxLives={state.settings.lives}
            message={rankMessage(state.players, state.mode, me.id)}
          />
        </div>
      )}
    </div>
  );
}

/* ---------------- scoreboard ---------------- */

function ScoreboardView({ state, localId }: { state: GameState; localId?: string }) {
  const crimson = teamScore(state, "crimson");
  const cobalt = teamScore(state, "cobalt");
  return (
    <div className="flex flex-1 flex-col items-center gap-5 px-3 py-4 sm:px-6 sm:py-6">
      <div className="animate-zoom-in rounded-md bg-white px-8 py-3 text-2xl font-black text-k-ink shadow-xl sm:text-4xl">Scoreboard</div>
      {state.mode === "team" && (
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
                <div className="text-xs font-bold opacity-80">Team streak {state.teamStreak[t]} · bonus +{state.teamBonus[t]}</div>
              </div>
            );
          })}
        </div>
      )}
      {state.mode === "survival" && (
        <div className="rounded-full bg-black/30 px-4 py-1.5 text-sm font-extrabold">
          {activePlayers(state).length} of {state.players.length} players still standing
        </div>
      )}
      <ScoreboardList players={state.players} mode={state.mode} maxLives={state.settings.lives} highlightId={localId} />
    </div>
  );
}

/* ---------------- podium ---------------- */

function PodiumView({ state, me, onExit, onPlayAgain }: { state: GameState; me?: Player; onExit: () => void; onPlayAgain: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const ranked = useMemo(() => rankPlayers(state.players, state.mode), [state.players, state.mode]);
  const myRank = me ? ranked.findIndex((p) => p.id === me.id) + 1 : 0;
  const crimson = teamScore(state, "crimson");
  const cobalt = teamScore(state, "cobalt");
  const winner = crimson === cobalt ? null : crimson > cobalt ? "crimson" : "cobalt";
  const played = state.qIndex + 1;

  return (
    <div className="flex flex-1 flex-col items-center px-3 pt-2 sm:px-6">
      <div className="text-center">
        <div className="text-sm font-extrabold uppercase tracking-widest text-white/60">Podium</div>
        <h2 className="text-2xl font-black sm:text-4xl">{state.quizTitle}</h2>
        {state.mode === "survival" && state.endedEarly && <p className="mt-1 font-bold text-white/80">Last player standing! The arena ended early.</p>}
      </div>
      {state.mode === "team" && (
        <div
          className={cn(
            "mt-3 animate-zoom-in rounded-md px-6 py-2 text-center text-xl font-black shadow-lg sm:text-2xl",
            winner ? TEAM_META[winner].bg : "bg-black/30"
          )}
          style={{ animationDelay: "3s" }}
        >
          {winner ? `Team ${TEAM_META[winner].name} wins!` : "It's a tie!"}{" "}
          <span className="text-base font-bold opacity-90">
            {fmt(crimson)} – {fmt(cobalt)}
          </span>
        </div>
      )}
      <div className="mt-4 h-[46vh] min-h-[300px] w-full max-w-3xl">
        <Podium players={state.players} mode={state.mode} highlightId={me?.id} />
      </div>
      {me && (
        <div className="mt-4 w-full max-w-xl animate-fade-up rounded-md bg-white p-4 text-center text-k-ink shadow-xl" style={{ animationDelay: "3.2s" }}>
          <div className="text-lg font-black sm:text-xl">
            {myRank === 1 ? "🏆 You won!" : myRank <= 3 ? `🎉 You made the podium in ${ordinal(myRank)}!` : `You finished ${ordinal(myRank)} of ${ranked.length}`}
          </div>
          <div className="mt-1 text-sm font-bold text-k-ink/70">
            {fmt(me.score)} pts · {me.correctCount}/{played} correct · best streak {me.bestStreak}
          </div>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2 py-5 sm:gap-3">
        <Button variant="white" onClick={onPlayAgain} className="text-k-ink">
          <RotateCcw className="h-4 w-4" /> Play again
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
                {state.mode === "survival" && <th className="px-2 py-2 text-right">Lives</th>}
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
                  {state.mode === "survival" && (
                    <td className="px-2 py-2.5 text-right">
                      <Lives lives={p.lives} max={state.settings.lives} eliminated={p.eliminated} className="justify-end" />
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
