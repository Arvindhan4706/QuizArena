import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Home, LogOut, Skull } from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, Shape, ShapesBackground, Spinner } from "@/components/ui";
import { SoundToggle } from "@/components/Layout";
import type { ClientMsg } from "@/lib/channel";
import type { Player, PublicGameState } from "@/lib/types";
import { answerStyle, fmt, MODE_META, ordinal, TEAM_META } from "@/lib/meta";
import { rankPlayers } from "@/lib/engine";
import { sfx } from "@/lib/sound";
import { AnswerTile, ClueList, FeedbackCard, Lives, ModeBadge, PhaseProgress, PowerUps, rankMessage, TeamChip, TimerCircle } from "./parts";

interface Props {
  pin: string;
  playerId: string;
  state: PublicGameState | null;
  closed: boolean;
  send: (m: ClientMsg) => void;
  onLeave: () => void;
}

export function PlayerController({ pin, playerId, state, closed, send, onLeave }: Props) {
  const me = state?.players.find((p) => p.id === playerId);
  const [picked, setPicked] = useState<{ q: number; choice: number } | null>(null);
  const phase = state?.phase;
  const qIndex = state?.qIndex ?? 0;

  useEffect(() => {
    if (!state || !me) return;
    if (phase === "reveal" && !(me.eliminated && me.eliminatedAt !== qIndex)) {
      me.lastCorrect ? sfx.correct() : sfx.wrong();
    }
    if (phase === "question") sfx.whoosh();
    if (phase === "podium") {
      const r = rankPlayers(state.players, state.mode).findIndex((p) => p.id === playerId) + 1;
      if (r > 0 && r <= 3) setTimeout(() => sfx.fanfare(), 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qIndex]);

  if (closed) {
    return (
      <Shell>
        <Centered>
          <h1 className="text-3xl font-black">The host ended the game</h1>
          <p className="font-semibold text-white/80">Thanks for playing! Join another room any time.</p>
          <Button variant="white" className="text-k-ink" onClick={onLeave}>
            <Home className="h-4 w-4" /> Back to Play
          </Button>
        </Centered>
      </Shell>
    );
  }

  if (!state) {
    return (
      <Shell>
        <Centered>
          <Spinner />
          <p className="text-lg font-extrabold">Connecting to room {pin}…</p>
        </Centered>
      </Shell>
    );
  }

  if (!me) {
    return (
      <Shell>
        <Centered>
          <h1 className="text-3xl font-black">You've been removed</h1>
          <p className="font-semibold text-white/80">The host removed you from this game.</p>
          <Button variant="white" className="text-k-ink" onClick={onLeave}>
            Join another game
          </Button>
        </Centered>
      </Shell>
    );
  }

  const q = state.question;
  const myAnswer = me.answers[qIndex];
  const lockedIn = !!myAnswer || picked?.q === qIndex;
  const lockedChoice = myAnswer?.choice ?? (picked?.q === qIndex ? picked.choice : -1);
  const reveal = phase === "reveal";
  const feedbackBg = reveal && !(me.eliminated && me.eliminatedAt !== qIndex);
  const usable = !me.eliminated && (phase === "question" || phase === "answering") && !lockedIn;

  const answer = (i: number) => {
    if (lockedIn) return;
    setPicked({ q: qIndex, choice: i });
    sfx.select();
    send({ kind: "answer", pin, playerId, qIndex, choice: i });
  };

  return (
    <Shell tone={feedbackBg ? (me.lastCorrect ? "correct" : "wrong") : "purple"}>
      {/* top bar */}
      <div className="relative z-20 flex h-12 shrink-0 items-center gap-2 bg-white px-3 text-sm font-extrabold text-k-ink">
        <span>PIN: {pin}</span>
        {phase !== "lobby" && phase !== "podium" && (
          <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-k-gray px-3 py-0.5">
            {qIndex + 1} of {state.totalQuestions}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {me.team && <TeamChip team={me.team} />}
          {state.mode === "survival" && <Lives lives={me.lives} max={state.settings.lives} eliminated={me.eliminated} />}
        </span>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {phase === "lobby" && (
          <Centered>
            <h1 className="text-4xl font-black sm:text-5xl">You're in!</h1>
            <p className="text-lg font-bold text-white/85">See your nickname on screen?</p>
            <div className="mt-2 flex animate-pop-in items-center gap-3 rounded-md bg-white px-6 py-3 text-k-ink shadow-xl">
              <span className="text-3xl">{me.avatar}</span>
              <span className="text-2xl font-black">{me.name}</span>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <ModeBadge mode={state.mode} />
              <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold">{state.quizTitle}</span>
            </div>
            <p className="max-w-sm text-sm font-semibold text-white/70">{MODE_META[state.mode].desc}</p>
          </Centered>
        )}

        {phase === "intro" && (
          <Centered>
            <h1 className="text-4xl font-black">Get ready!</h1>
            <p className="text-lg font-bold text-white/85">{state.quizTitle}</p>
            <div className="flex gap-2">
              {(["triangle", "diamond", "circle", "square"] as const).map((s, i) => (
                <span key={s} className="animate-bob" style={{ animationDelay: `${i * 0.15}s` }}>
                  <Shape shape={s} className="h-9 w-9 text-white" />
                </span>
              ))}
            </div>
            {me.team && <p className="text-2xl font-black">You're on Team {TEAM_META[me.team].name}!</p>}
          </Centered>
        )}

        {phase === "question" && q && (
          <Centered>
            <span className="rounded-full bg-white/15 px-4 py-1 text-sm font-extrabold">Question {qIndex + 1}</span>
            {q.points === "double" && <span className="animate-wiggle rounded bg-k-gold px-3 py-1 font-black text-k-ink">2x Double points!</span>}
            <h2 className="max-w-xl text-2xl font-black sm:text-3xl">{q.text}</h2>
            <div className="w-64">
              <PhaseProgress start={state.phaseStartedAt} end={state.phaseEndsAt} />
            </div>
            <p className="text-sm font-bold text-white/70">Use a power-up now or get ready to answer…</p>
          </Centered>
        )}

        {phase === "answering" && q && me.eliminated && (
          <Centered>
            <Skull className="h-14 w-14" />
            <h2 className="text-3xl font-black">You're out!</h2>
            <p className="font-semibold text-white/80">Spectating: {q.text}</p>
          </Centered>
        )}

        {phase === "answering" && q && !me.eliminated && lockedIn && (
          <Centered>
            {lockedChoice >= 0 && (
              <span className={cn("flex h-24 w-24 animate-pop-in items-center justify-center rounded-md shadow-xl", answerStyle(lockedChoice, q.type).bg)}>
                <Shape shape={answerStyle(lockedChoice, q.type).shape} className="h-12 w-12 text-white" />
              </span>
            )}
            <h2 className="text-3xl font-black">Answer locked in!</h2>
            <Spinner />
            <p className="font-bold text-white/80">Were you tooooo fast? Waiting for others…</p>
          </Centered>
        )}

        {phase === "answering" && q && !me.eliminated && !lockedIn && (
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3">
            <div className="flex items-center gap-3 rounded-md bg-white p-2.5 text-k-ink shadow">
              <TimerCircle endsAt={state.phaseEndsAt} className="h-12 w-12 text-xl sm:h-14 sm:w-14 sm:text-2xl" />
              <p className="flex-1 text-base font-black leading-snug sm:text-lg">{q.text}</p>
            </div>
            {state.mode === "mystery" && <ClueList clues={me.revealedClues} />}
            <div className={cn("grid min-h-0 flex-1 gap-2", q.options.length <= 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2")}>
              {q.options.map((opt, i) => (
                <AnswerTile
                  key={i}
                  index={i}
                  type={q.type}
                  text={opt}
                  state={me.fiftyRemoved.includes(i) ? "removed" : "idle"}
                  onClick={() => answer(i)}
                  className="h-full min-h-[90px] flex-col justify-center gap-2 text-center sm:flex-row sm:text-left"
                  textClass="text-base sm:text-xl flex-none sm:flex-1"
                />
              ))}
            </div>
          </div>
        )}

        {reveal && feedbackBg && (
          <Centered>
            <FeedbackCard
              player={me}
              answered={!!myAnswer}
              mode={state.mode}
              maxLives={state.settings.lives}
              message={rankMessage(state.players, state.mode, me.id)}
              className="bg-transparent shadow-none"
            />
          </Centered>
        )}
        {reveal && !feedbackBg && (
          <Centered>
            <Skull className="h-12 w-12" />
            <p className="text-xl font-black">Spectating…</p>
          </Centered>
        )}

        {phase === "scoreboard" && <PlacementCard state={state} me={me} />}
        {phase === "podium" && <FinalCard state={state} me={me} onLeave={onLeave} />}
      </div>

      {/* bottom bar */}
      <div className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-2 bg-white px-3 py-2 text-k-ink">
        <Avatar emoji={me.avatar} className="h-9 w-9 bg-k-lilac text-xl shadow-none" />
        <span className="max-w-[40%] truncate font-extrabold">{me.name}</span>
        {(phase === "question" || phase === "answering") && q && !me.eliminated && (
          <PowerUps
            player={me}
            mode={state.mode}
            canUse={usable}
            allowFifty={q.options.length > 2}
            clueCount={q.clueCount}
            onFifty={() => send({ kind: "fifty", pin, playerId })}
            onBoost={() => send({ kind: "boost", pin, playerId })}
            onClue={phase === "answering" ? () => send({ kind: "clue", pin, playerId }) : undefined}
            className="order-last w-full justify-center sm:order-none sm:mx-auto sm:w-auto"
          />
        )}
        <span className="ml-auto rounded bg-k-ink px-3 py-1 text-base font-black tabular-nums text-white">{fmt(me.score)}</span>
        <SoundToggle className="h-9 w-9" />
        <button
          type="button"
          onClick={() => {
            send({ kind: "leave", pin, playerId });
            onLeave();
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-k-ink/60 hover:bg-black/5 hover:text-k-red"
          aria-label="Leave game"
          title="Leave game"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </div>
    </Shell>
  );
}

function Shell({ children, tone = "purple" }: { children: ReactNode; tone?: "purple" | "correct" | "wrong" }) {
  return (
    <div
      className={cn(
        "relative flex min-h-[100dvh] flex-col overflow-hidden text-white transition-colors duration-300",
        tone === "purple" && "bg-k-purple",
        tone === "correct" && "bg-k-correct",
        tone === "wrong" && "bg-k-wrong"
      )}
    >
      {tone === "purple" && <ShapesBackground />}
      {children}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>;
}

function PlacementCard({ state, me }: { state: PublicGameState; me: Player }) {
  const ranked = useMemo(() => rankPlayers(state.players, state.mode), [state.players, state.mode]);
  const r = ranked.findIndex((p) => p.id === me.id) + 1;
  return (
    <Centered>
      <span className="text-sm font-extrabold uppercase tracking-widest text-white/70">Current placing</span>
      <h2 className="text-5xl font-black">{ordinal(r)}</h2>
      <p className="text-lg font-bold">{rankMessage(state.players, state.mode, me.id)}</p>
      <div className="rounded-md bg-black/25 px-5 py-2 text-2xl font-black tabular-nums">{fmt(me.score)} pts</div>
      {me.streak >= 2 && <p className="font-extrabold">🔥 {me.streak} answer streak!</p>}
    </Centered>
  );
}

function FinalCard({ state, me, onLeave }: { state: PublicGameState; me: Player; onLeave: () => void }) {
  const ranked = useMemo(() => rankPlayers(state.players, state.mode), [state.players, state.mode]);
  const r = ranked.findIndex((p) => p.id === me.id) + 1;
  const medal = r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : "🎉";
  return (
    <Centered>
      <span className="animate-pop-in text-7xl">{medal}</span>
      <h2 className="text-3xl font-black sm:text-4xl">
        {r <= 3 ? `You finished ${ordinal(r)}!` : `You finished ${ordinal(r)} of ${ranked.length}`}
      </h2>
      <div className="rounded-md bg-black/25 px-5 py-2 text-xl font-black tabular-nums">{fmt(me.score)} pts</div>
      <p className="font-bold text-white/85">
        {me.correctCount} correct · best streak {me.bestStreak}
      </p>
      <Logo light className="mt-2 text-3xl opacity-80" />
      <Button variant="white" className="text-k-ink" onClick={onLeave}>
        <Home className="h-4 w-4" /> Join another game
      </Button>
    </Centered>
  );
}
