import { useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import {
  ArrowRight,
  Download,
  Flag,
  Home,
  Lock,
  LockOpen,
  Maximize2,
  Monitor,
  MonitorOff,
  Pause,
  Play,
  ShieldAlert,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  X,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, MediaView, Modal, ShapesBackground, Spinner, toast, useNow } from "@/components/ui";
import { SoundToggle } from "@/components/Layout";
import {
  downloadTeacherReportCsv,
  emitAck,
  getLiveSocket,
  loadHostCreds,
  loadPlayerCreds,
  mapServerSnapshot,
  onCheatAlert,
} from "@/lib/liveRoom";
import { getDeviceId, getProfile } from "@/lib/store";
import { navigate } from "@/lib/router";
import { music, sfx } from "@/lib/sound";
import { fmt, ordinal } from "@/lib/meta";
import type { CheatAlert, DisplayMode, PublicGameState } from "@/lib/types";
import { GameIntro, GameLiveQuestion, GameLobby, GamePodium, GameQuestionPreview, GameScoreboard } from "@/game/GameScreen";
import { AnswerTile, FeedbackCard, ModeBadge, PhaseProgress, Podium, rankMessage, TeamChip } from "@/game/parts";
import { Flame } from "lucide-react";

interface Props {
  code: string;
  roleParam?: string | null;
}

const DISPLAY_LABEL: Record<DisplayMode, string> = {
  smartboard_only: "Smartboard Q",
  player_and_smartboard: "Player + Board",
  smartboard_question_private_options: "Private Opts",
};

export default function LiveRoom({ code, roleParam }: Props) {
  const hostCreds = useMemo(() => loadHostCreds(code), [code]);
  const playerCreds = useMemo(() => loadPlayerCreds(code), [code]);
  const isHost = roleParam === "host" || (!!hostCreds && roleParam !== "player" && roleParam !== "smartboard");
  const isSmartboard = roleParam === "smartboard";

  const [state, setState] = useState<PublicGameState | null>(null);
  const [rawSnap, setRawSnap] = useState<Record<string, unknown> | null>(null);
  const [personalQ, setPersonalQ] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [alerts, setAlerts] = useState<CheatAlert[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [bigFont, setBigFont] = useState(false);
  const [picked, setPicked] = useState<{ q: number; choice: number; submitted: boolean } | null>(null);
  const [textAns, setTextAns] = useState("");
  const [sliderVal, setSliderVal] = useState(50);
  const [orderList, setOrderList] = useState<number[]>([]);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showPlayerFeedback, setShowPlayerFeedback] = useState(false);
  const lastRevealKey = useRef("");
  const lastQKey = useRef("");
  const lastPodiumStage = useRef(-1);

  const isLastQuestion = (state?.qIndex ?? 0) + 1 >= (state?.totalQuestions ?? 1);
  const autoTick = useNow(
    state?.phase === "reveal" && state?.progressionMode === "auto" && Boolean(state?.resultsStageEndsAt),
    250
  );
  const autoStageSeconds = state?.resultsStageEndsAt ? Math.max(0, Math.ceil((state.resultsStageEndsAt - autoTick) / 1000)) : 0;

  const setResultsStage = (stage: "graph" | "scoreboard") => {
    setShowScoreboard(stage === "scoreboard");
    if (isHost) {
      void emitAck("host:results_stage", { code, stage });
    }
  };

  const myPlayerId = playerCreds?.participantId || "";
  const me = !isHost && !isSmartboard ? state?.players.find((p) => p.id === myPlayerId) : undefined;

  useEffect(() => {
    const socket = getLiveSocket();

    const applySnap = (snap: Record<string, unknown>, pq?: Record<string, unknown> | null) => {
      setRawSnap(snap);
      const mapped = mapServerSnapshot(snap, pq !== undefined ? pq : personalQ);
      setState(mapped);
    };

    const onState = (snap: Record<string, unknown>) => {
      if (snap?.code && String(snap.code) !== code) return;
      setRawSnap(snap);
      setState((prev) => {
        const next = mapServerSnapshot(snap, null);
        if (prev && prev.qIndex === next.qIndex && next.question && next.question.options.length === 0 && prev.question?.options.length) {
          next.question.options = prev.question.options;
        }
        return next;
      });
    };

    const onPersonalQ = (pq: Record<string, unknown>) => {
      if (pq?.code && String(pq.code) !== code) return;
      setPersonalQ(pq);
      setRawSnap((snap) => {
        if (snap) setState(mapServerSnapshot(snap, pq));
        return snap;
      });
    };

    const onKicked = () => {
      toast("You were removed from this room by the host.", "error");
      try { sessionStorage.removeItem(`qa_player_${code}`); } catch { /* ignore */ }
      navigate("/join");
    };

    const onWarning = (p: { message?: string }) => {
      toast(p?.message || "Host warning: stay on the quiz tab.", "error");
    };

    const onClosed = () => {
      toast("The host ended this match.");
      navigate("/");
    };

    const onCheatHist = (payload: { alerts?: CheatAlert[] }) => {
      if (Array.isArray(payload?.alerts)) setAlerts(payload.alerts);
    };

    socket.on("room:state", onState);
    socket.on("player:question", onPersonalQ);
    socket.on("player:kicked", onKicked);
    socket.on("player:warning", onWarning);
    socket.on("room:closed", onClosed);
    socket.on("host:cheat_history", onCheatHist);

    const offAlert = isHost
      ? onCheatAlert((a) => {
          setAlerts((prev) => [a, ...prev.filter((x) => x.id !== a.id)].slice(0, 100));
          toast(`Alert: ${a.playerName} — ${a.activityLabel}`, "error");
          sfx.wrong();
        })
      : () => {};

    (async () => {
      if (isHost) {
        if (!hostCreds) {
          setError("Host credentials missing. Launch this room from Host page.");
          return;
        }
        socket.emit("host:reconnect", { code, token: hostCreds.hostToken }, (res: { ok?: boolean; error?: string; state?: Record<string, unknown> }) => {
          if (!res?.ok) setError(res?.error || "Could not reconnect as host.");
          else if (res.state) applySnap(res.state, null);
        });
      } else if (isSmartboard) {
        socket.emit("room:spectate", { code }, (res: { ok?: boolean; error?: string; state?: Record<string, unknown> }) => {
          if (!res?.ok) setError(res?.error || "Could not connect smartboard.");
          else if (res.state) applySnap(res.state, null);
        });
      } else {
        const nick = playerCreds?.nickname || getProfile().nickname || "Student";
        const avatar = playerCreds?.avatar || getProfile().avatar || "🦊";
        const res = await emitAck<{ ok?: boolean; error?: string; state?: Record<string, unknown> }>("player:join", {
          code,
          nickname: nick,
          avatar,
          token: playerCreds?.token,
          deviceId: getDeviceId(),
        });
        if (!res?.ok) setError(res?.error || "Could not join room.");
        else if (res.state) applySnap(res.state, null);
      }
    })();

    return () => {
      socket.off("room:state", onState);
      socket.off("player:question", onPersonalQ);
      socket.off("player:kicked", onKicked);
      socket.off("player:warning", onWarning);
      socket.off("room:closed", onClosed);
      socket.off("host:cheat_history", onCheatHist);
      offAlert();
      music.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, isHost, isSmartboard]);

  // Reset per-question inputs, sync server resultsStage & trigger sounds
  useEffect(() => {
    if (!state) return;
    if (state.phase === "lobby") music.start();
    else music.stop();

    const qKey = `${state.phase}:${state.qIndex}`;
    if (state.phase !== "reveal") {
      setShowScoreboard(false);
    } else if (state.resultsStage === "graph" || state.resultsStage === "scoreboard") {
      setShowScoreboard(state.resultsStage === "scoreboard");
    }
    if (state.phase === "question" && lastQKey.current !== qKey) {
      lastQKey.current = qKey;
      sfx.whoosh();
    }
    if (state.phase === "answering" && lastQKey.current !== qKey) {
      lastQKey.current = qKey;
      setShowScoreboard(false);
      setShowPlayerFeedback(false);
      setPicked(null);
      setTextAns("");
      const mn = state.question?.sliderMin ?? 0;
      const mx = state.question?.sliderMax ?? 100;
      setSliderVal(Math.round((mn + mx) / 2));
      setOrderList((state.question?.options || []).map((_, i) => i));
      sfx.go();
    }
    if (state.phase === "reveal" && lastRevealKey.current !== qKey) {
      lastRevealKey.current = qKey;
      if (me) {
        setShowPlayerFeedback(true);
        if (me.lastCorrect) {
          sfx.correct();
          confetti({ particleCount: 55, spread: 70, origin: { y: 0.65 } });
        } else {
          sfx.wrong();
        }
      } else {
        sfx.gong();
      }
    }
    if (state.phase === "podium" && (state.podiumStage ?? 0) > lastPodiumStage.current) {
      lastPodiumStage.current = state.podiumStage ?? 0;
    }
  }, [state, me]);

  // Auto-dismiss student feedback card after 2.6s without cancelling on unrelated state ticks
  useEffect(() => {
    if (!showPlayerFeedback) return;
    const t = window.setTimeout(() => setShowPlayerFeedback(false), 2600);
    return () => window.clearTimeout(t);
  }, [showPlayerFeedback]);

  // Keep raw personal question options in sync
  useEffect(() => {
    if (personalQ && rawSnap) {
      setState(mapServerSnapshot(rawSnap, personalQ));
    }
  }, [personalQ, rawSnap]);

  // Keyboard shortcuts matching Solo Practice
  useEffect(() => {
    if (!isHost || !state) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (e.key === "Enter" || e.key === " ") {
        if (state.phase === "lobby" && state.players.length > 0) {
          e.preventDefault();
          void emitAck("game:start", { code, withIntro: true });
        } else if (state.phase === "reveal") {
          e.preventDefault();
          if (!showScoreboard) setResultsStage("scoreboard");
          else {
            setShowScoreboard(false);
            void emitAck("game:next", { code });
          }
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, state?.phase, state?.players.length, showScoreboard, code]);

  // Anti-cheat browser tab / fullscreen monitoring for students
  useEffect(() => {
    if (isHost || isSmartboard || !state || state.phase !== "answering") return;
    const report = (activityType: "tab_switch" | "background" | "window_blur" | "fullscreen_exit") => {
      try { getLiveSocket().emit("player:activity", { code, activityType, timestamp: Date.now() }); } catch { /* ignore */ }
      try {
        navigator.sendBeacon?.(
          "/api/anticheat/activity",
          new Blob(
            [JSON.stringify({ code, playerToken: playerCreds?.token || "", participantId: myPlayerId, activityType })],
            { type: "application/json" }
          )
        );
      } catch { /* ignore */ }
    };
    const onVis = () => { if (document.hidden) report("tab_switch"); };
    const onBlur = () => report("window_blur");
    const onFs = () => { if (!document.fullscreenElement) report("fullscreen_exit"); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [isHost, isSmartboard, state?.phase, code, playerCreds?.token, myPlayerId]);

  const speakQuestion = () => {
    if (!state?.question || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(state.question.text);
    window.speechSynthesis.speak(u);
  };

  const toggleFs = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };

  const submitAnswer = async (payload: Record<string, unknown>, choice = 0) => {
    if (!state?.question) return;
    setPicked({ q: state.qIndex, choice, submitted: true });
    sfx.select();
    const res = await emitAck<{ ok?: boolean; error?: string }>("game:answer", {
      code,
      questionId: state.question.id,
      ...payload,
    });
    if (!res?.ok) toast(res?.error || "Could not submit answer.", "error");
  };

  if (error) {
    return (
      <div className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-k-purple p-6 text-center text-white">
        <ShapesBackground />
        <div className="relative z-10 max-w-md space-y-4">
          <Logo light className="text-5xl" />
          <h1 className="text-2xl font-black">{error}</h1>
          <Button variant="white" className="text-k-ink" onClick={() => navigate(isHost ? "/host" : "/join")}>
            <Home className="h-4 w-4" /> Go back
          </Button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-k-purple text-white">
        <ShapesBackground />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <Spinner />
          <p className="text-lg font-extrabold">Connecting to room {code}…</p>
        </div>
      </div>
    );
  }

  const q = state.question;
  const activeAlerts = alerts.filter((a) => !a.dismissed);
  const joinUrl = `${window.location.origin}/join?pin=${state.pin}`;
  const displayUrl = `${window.location.host}/join`;
  const sbOff = isSmartboard && state.smartBoardMode === false;

  if (sbOff) {
    return (
      <div className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-k-purple p-6 text-center text-white">
        <ShapesBackground />
        <div className="relative z-10 space-y-3">
          <Logo light className="text-6xl" />
          <div className="text-2xl font-black">Smartboard on Standby</div>
          <p className="font-semibold text-white/80">Game PIN: {state.pin} · Follow the quiz on your own device.</p>
        </div>
      </div>
    );
  }

  const hideQuestionOnPlayer = !isHost && !isSmartboard && state.displayMode === "smartboard_only" && state.smartBoardMode !== false;
  const hideOptionsOnPlayer = !isHost && !isSmartboard && state.displayMode === "smartboard_question_private_options" && state.smartBoardMode !== false;
  const feedbackBg = !isHost && !isSmartboard && state.phase === "reveal";
  const lockedIn = picked?.q === state.qIndex || Boolean(me?.answers?.[state.qIndex]);
  const rootBg = feedbackBg ? (me?.lastCorrect ? "bg-k-correct" : "bg-k-wrong") : "bg-k-purple";

  const autoCountdownText =
    state.phase === "reveal" && state.progressionMode === "auto" && state.resultsStageEndsAt
      ? state.resultsStage === "scoreboard"
        ? isLastQuestion
          ? `Final podium in ${autoStageSeconds}s…`
          : `Next question in ${autoStageSeconds}s…`
        : `Top 5 scoreboard in ${autoStageSeconds}s…`
      : null;

  const autoBanner = autoCountdownText ? (
    <div className="mx-auto inline-flex items-center gap-2 rounded-full bg-black/30 px-4 py-1 text-xs font-extrabold text-white sm:text-sm">
      <span className="h-2 w-2 animate-pulse rounded-full bg-k-gold" />
      {autoCountdownText}
    </div>
  ) : null;

  const leader = useMemo(() => {
    if (!state?.players?.length) return undefined;
    return [...state.players].sort((a, b) => b.score - a.score || (a.rank || 999) - (b.rank || 999))[0];
  }, [state?.players]);

  const handleNext = () => {
    if (!showScoreboard) {
      setResultsStage("scoreboard");
    } else {
      setShowScoreboard(false);
      void emitAck("game:next", { code });
    }
  };

  return (
    <div className={cn("relative flex min-h-[100dvh] flex-col overflow-hidden text-white transition-colors", rootBg)}>
      <ShapesBackground />

      {/* TOP BAR — matches Solo Practice GameScreen */}
      <div className="relative z-20 flex h-14 shrink-0 items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-5">
        <Logo light className="text-2xl sm:text-3xl" />
        {state.phase !== "lobby" && state.phase !== "intro" && state.phase !== "podium" && (
          <span className="rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold sm:text-sm">
            {state.qIndex + 1} of {state.totalQuestions}
          </span>
        )}
        <ModeBadge mode={state.mode} className="hidden sm:inline-flex" />
        {(state.phase !== "lobby" || !isHost) && (
          <span className="hidden rounded-full bg-black/25 px-3 py-1 text-xs font-extrabold tracking-wider md:inline-flex">
            PIN {state.pin}
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {isHost && (state.phase === "intro" || state.phase === "question" || state.phase === "answering") && (
            <>
              {state.phase === "answering" && (
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => emitAck(state.paused ? "game:resume" : "game:pause", { code })}
                  title={state.paused ? "Resume timer" : "Pause timer"}
                >
                  {state.paused ? <><Play className="h-4 w-4" /> <span className="hidden sm:inline">Resume</span></> : <><Pause className="h-4 w-4" /> <span className="hidden sm:inline">Pause</span></>}
                </Button>
              )}
              <Button variant="glass" size="sm" onClick={() => emitAck("host:reveal", { code })}>
                <SkipForward className="h-4 w-4" /> Skip
              </Button>
            </>
          )}
          {isHost && state.phase === "reveal" && (
            <Button variant="white" size="sm" onClick={handleNext} className="text-k-ink sm:h-10 sm:px-5 sm:text-base">
              {showScoreboard && isLastQuestion ? "Podium" : "Next"} <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          {isHost && (
            <>
              <button
                type="button"
                onClick={() => setAlertsOpen(true)}
                className={cn(
                  "inline-flex h-10 items-center gap-1 rounded-full px-3 text-xs font-extrabold",
                  activeAlerts.length > 0 ? "animate-pulse bg-k-red text-white" : "bg-white/15 hover:bg-white/25"
                )}
                title="Anti-cheat alerts"
                aria-label="Anti-cheat alerts"
              >
                <ShieldAlert className="h-4 w-4" />
                {activeAlerts.length > 0 && <span>{activeAlerts.length}</span>}
              </button>
              {state.phase !== "podium" && (
                <button
                  type="button"
                  onClick={() => setControlsOpen((v) => !v)}
                  aria-expanded={controlsOpen}
                  title="Host controls"
                  aria-label="Host controls"
                  className={cn(
                    "inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors",
                    controlsOpen ? "bg-white text-k-purple" : "bg-white/15 hover:bg-white/25"
                  )}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              )}
            </>
          )}
          {!isHost && (
            <>
              <button type="button" onClick={speakQuestion} title="Read aloud" aria-label="Read aloud" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25">
                <Volume2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setBigFont((v) => !v)}
                title="Bigger font"
                aria-pressed={bigFont}
                className={cn("inline-flex h-10 items-center justify-center rounded-full px-2.5 text-xs font-black", bigFont ? "bg-white text-k-purple" : "bg-white/15 hover:bg-white/25")}
              >
                A+
              </button>
            </>
          )}
          <button type="button" onClick={toggleFs} title="Fullscreen" aria-label="Fullscreen" className="hidden h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 sm:inline-flex">
            <Maximize2 className="h-4 w-4" />
          </button>
          <SoundToggle light />
          <button
            type="button"
            onClick={() => (isHost && state.phase !== "podium" ? setConfirmEnd(true) : navigate("/"))}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            aria-label="Exit game"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* COMPACT COLLAPSIBLE HOST CONTROLS DRAWER */}
      {isHost && controlsOpen && state.phase !== "podium" && (
        <div className="relative z-20 mx-auto mb-2 flex w-[calc(100%-1.5rem)] max-w-4xl animate-slide-down flex-wrap items-center justify-center gap-2 rounded-xl bg-k-purple-deep/90 p-3 shadow-2xl backdrop-blur">
          <Button
            variant={state.locked ? "red" : "glass"}
            size="sm"
            onClick={() => emitAck("room:lock", { code, locked: !state.locked })}
          >
            {state.locked ? <><Lock className="h-4 w-4" /> Room Locked</> : <><LockOpen className="h-4 w-4" /> Room Unlocked</>}
          </Button>
          <Button
            variant="glass"
            size="sm"
            onClick={() => emitAck("host:smartboard", { code, smartBoardMode: !state.smartBoardMode })}
          >
            {state.smartBoardMode !== false ? <><Monitor className="h-4 w-4" /> Board ON</> : <><MonitorOff className="h-4 w-4" /> Board OFF</>}
          </Button>
          <select
            aria-label="Display mode"
            value={state.displayMode || "smartboard_only"}
            onChange={(e) => emitAck("host:smartboard", { code, displayMode: e.target.value as DisplayMode })}
            className="h-9 rounded-md bg-white/15 px-2.5 text-xs font-extrabold text-white focus:outline-none"
          >
            <option className="text-k-ink" value="smartboard_only">Smartboard Q</option>
            <option className="text-k-ink" value="player_and_smartboard">Player + Board</option>
            <option className="text-k-ink" value="smartboard_question_private_options">Private Opts</option>
          </select>
          <Button
            variant="glass"
            size="sm"
            onClick={() => emitAck("host:progression", { code, progressionMode: state.progressionMode === "auto" ? "manual" : "auto" })}
          >
            Flow: {state.progressionMode === "auto" ? "Auto" : "Manual"}
          </Button>
          {state.phase === "reveal" && showScoreboard && (
            <Button variant="glass" size="sm" onClick={() => setResultsStage("graph")}>
              Back to Graph
            </Button>
          )}
          {state.phase !== "lobby" && (
            <Button variant="red" size="sm" onClick={() => { setControlsOpen(false); setConfirmEnd(true); }}>
              <Flag className="h-4 w-4" /> End Quiz
            </Button>
          )}
        </div>
      )}

      {/* MAIN STAGE */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {/* LOBBY */}
        {state.phase === "lobby" &&
          (isHost || isSmartboard ? (
            <GameLobby
              pin={state.pin}
              joinUrl={joinUrl}
              displayUrl={displayUrl}
              quizTitle={state.quizTitle}
              subtitle="Live Arena"
              mode={state.mode}
              questionCount={state.totalQuestions}
              maxPlayers={state.settings.maxPlayers}
              lives={state.settings.lives}
              antiCheat={state.settings.antiCheat}
              players={state.players}
              locked={state.locked}
              role={isHost ? "host" : "solo"}
              showJoinCard
              showBotButton={false}
              showStartButton={isHost}
              onToggleLock={isHost ? () => void emitAck("room:lock", { code, locked: !state.locked }) : undefined}
              onStart={isHost ? () => void emitAck("game:start", { code, withIntro: true }) : undefined}
              onKick={isHost ? (id) => void emitAck("player:kick", { code, participantId: id }) : undefined}
              onOpenPlayerTab={isHost ? () => window.open(joinUrl, "_blank") : undefined}
              tipText="Share the link or 4-digit PIN so students can join from any phone or computer. Click a name to remove it."
              statusStrip={
                isHost ? (
                  <>
                    <button
                      type="button"
                      onClick={() => emitAck("host:progression", { code, progressionMode: state.progressionMode === "auto" ? "manual" : "auto" })}
                      className="rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold hover:bg-white/25"
                    >
                      Flow: {state.progressionMode === "auto" ? "Auto" : "Manual"}
                    </button>
                    <button
                      type="button"
                      onClick={() => emitAck("host:smartboard", { code, smartBoardMode: !state.smartBoardMode })}
                      className="rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold hover:bg-white/25"
                    >
                      Board: {state.smartBoardMode !== false ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setControlsOpen(true)}
                      className="rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold hover:bg-white/25"
                    >
                      {DISPLAY_LABEL[state.displayMode || "smartboard_only"]}
                    </button>
                  </>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
              <Logo light className="text-5xl sm:text-6xl" />
              <h1 className="text-4xl font-black sm:text-5xl">You're in!</h1>
              <p className="text-lg font-bold text-white/85">See your name on the screen?</p>
              <div className="mt-2 flex animate-pop-in items-center gap-3 rounded-md bg-white px-6 py-3 text-k-ink shadow-xl">
                <span className="text-3xl">{me?.avatar || playerCreds?.avatar || "🦊"}</span>
                <span className="text-2xl font-black">{me?.name || playerCreds?.nickname || "Player"}</span>
              </div>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <ModeBadge mode={state.mode} />
                {me?.team && <TeamChip team={me.team} />}
              </div>
            </div>
          ))}

        {/* GAME INTRO / RULES — EXACT SOLO GameIntro */}
        {state.phase === "intro" && (
          <GameIntro
            quizTitle={state.quizTitle}
            mode={state.mode}
            players={state.players}
            me={me}
            phaseStartedAt={state.phaseStartedAt}
            phaseEndsAt={state.phaseEndsAt}
          />
        )}

        {/* QUESTION PREVIEW — EXACT SOLO GameQuestionPreview */}
        {state.phase === "question" && q && (
          <GameQuestionPreview
            qIndex={state.qIndex}
            totalQuestions={state.totalQuestions}
            qType={q.type}
            qText={hideQuestionOnPlayer ? `Get ready for Question ${state.qIndex + 1}!` : q.text}
            points={q.points}
            phaseStartedAt={state.phaseStartedAt}
            phaseEndsAt={state.phaseEndsAt}
          />
        )}

        {/* HOST / SMARTBOARD SCOREBOARD — EXACT SOLO GameScoreboard */}
        {state.phase === "reveal" && (isHost || isSmartboard) && showScoreboard && (
          <GameScoreboard
            players={state.players}
            mode={state.mode}
            maxLives={state.settings.lives}
            teamStreak={state.teamStreak}
            teamBonus={state.teamBonus}
            highlightLeader
            autoBanner={autoBanner}
            footer={
              isHost ? (
                <button
                  type="button"
                  onClick={() => setResultsStage("graph")}
                  className="text-xs font-extrabold text-white/70 underline-offset-2 hover:text-white hover:underline"
                >
                  Back to answer graph
                </button>
              ) : undefined
            }
          />
        )}

        {/* HOST / SMARTBOARD QUESTION & GRAPH — EXACT SOLO GameLiveQuestion */}
        {(state.phase === "answering" || state.phase === "reveal") &&
          q &&
          (isHost || isSmartboard) &&
          !(state.phase === "reveal" && showScoreboard) && (
            <GameLiveQuestion
              qText={q.text}
              qType={q.type}
              options={q.options}
              correct={q.correct}
              media={q.media}
              optionCounts={q.optionCounts}
              qIndex={state.qIndex}
              totalQuestions={state.totalQuestions}
              reveal={state.phase === "reveal"}
              paused={Boolean(state.paused)}
              phaseStartedAt={state.phaseStartedAt}
              phaseEndsAt={state.phaseEndsAt}
              timerStyle="bar"
              hideWatermark
              showTimesUpOverlay={state.phase === "reveal" && state.resultsStage !== "scoreboard" && (state.answered ?? 0) === 0}
              players={state.players}
              mode={state.mode}
              maxLives={state.settings.lives}
              teamStreak={state.teamStreak}
              fastestId={state.fastestId}
              answered={state.answered ?? 0}
              autoBanner={autoBanner}
              showAnswerTiles={q.type === "quiz" || q.type === "truefalse" || q.type === "poll"}
              customCenter={
                state.phase === "reveal" && q.type === "word_cloud" && q.responseBreakdown?.length ? (
                  <div className="flex flex-wrap justify-center gap-2.5 rounded-xl bg-white/95 p-5 shadow-xl">
                    {q.responseBreakdown.map((r) => (
                      <span
                        key={r.label}
                        className="rounded-full bg-k-lilac px-4 py-1.5 font-black text-k-purple shadow-sm"
                        style={{ fontSize: Math.min(34, 15 + r.count * 4) }}
                      >
                        {r.label} <span className="text-xs opacity-60">×{r.count}</span>
                      </span>
                    ))}
                  </div>
                ) : undefined
              }
              extraAboveTiles={
                <>
                  {state.phase === "reveal" && q.explanation && (
                    <div className="mx-auto w-full max-w-4xl rounded-md bg-black/25 px-4 py-2 text-center text-sm font-bold text-white">
                      💡 {q.explanation}
                    </div>
                  )}
                  {q.type === "type_answer" && state.phase === "reveal" && q.acceptedAnswers && (
                    <div className="mx-auto rounded-xl bg-white px-6 py-3 text-center text-k-ink shadow-xl">
                      <span className="text-xs font-black uppercase text-k-green">Accepted: </span>
                      <span className="text-lg font-black">{q.acceptedAnswers.join(" · ")}</span>
                    </div>
                  )}
                  {q.type === "slider" && state.phase === "reveal" && q.sliderCorrect !== undefined && (
                    <div className="mx-auto rounded-xl bg-white px-6 py-3 text-center text-k-ink shadow-xl">
                      <span className="text-xs font-black uppercase text-k-purple">Target: </span>
                      <span className="text-2xl font-black">{q.sliderCorrect}</span>
                    </div>
                  )}
                  {q.type === "ordering" && state.phase === "reveal" && q.correctOrder && (
                    <div className="mx-auto grid w-full max-w-3xl gap-1.5 sm:grid-cols-2">
                      {q.correctOrder.map((t, i) => (
                        <div key={i} className="rounded-md bg-white px-4 py-2 text-sm font-black text-k-ink shadow">
                          {i + 1}. {t}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              }
            />
          )}

        {/* STUDENT / PLAYER PHONE VIEW */}
        {(state.phase === "answering" || state.phase === "reveal") && q && !isHost && !isSmartboard && (
          <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2 sm:gap-3 sm:px-5 sm:pb-4">
            <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-2 sm:gap-4">
              <div className="flex items-center justify-center">
                <span className="rounded-full bg-white/15 px-4 py-1 text-xs font-extrabold sm:text-sm">
                  Question {state.qIndex + 1} of {state.totalQuestions}
                  {q.type === "truefalse" ? " · True or false" : ""}
                </span>
              </div>
              <div className={cn("rounded-lg p-3 shadow-lg sm:p-5", feedbackBg ? "bg-transparent text-center text-white shadow-none" : "bg-white text-k-ink")}>
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1 text-center">
                    {state.paused && (
                      <div className="mb-1 inline-block rounded-full bg-k-gold px-3 py-0.5 text-xs font-black text-k-ink">PAUSED BY HOST</div>
                    )}
                    <h1 className={cn("font-black leading-snug", bigFont ? "text-xl sm:text-4xl" : "text-base sm:text-3xl")}>
                      {feedbackBg
                        ? me?.lastCorrect ? "Correct! 🎉" : "Not quite!"
                        : hideQuestionOnPlayer
                          ? "Look at the Smartboard & tap your answer!"
                          : q.text}
                    </h1>
                    {feedbackBg && (
                      <div className="mt-1 text-sm font-extrabold opacity-90">
                        Total score: {fmt(me?.score || 0)} pts {me?.rank ? `· Rank ${ordinal(me.rank)}` : ""}
                      </div>
                    )}
                  </div>
                  {!feedbackBg && (
                    <div className="shrink-0 text-center">
                      <div className="text-lg font-black sm:text-2xl">{state.answered}</div>
                      <div className="text-[10px] font-extrabold uppercase opacity-60">of {state.players.length}</div>
                    </div>
                  )}
                </div>

                {!hideQuestionOnPlayer && !feedbackBg && q.media && (
                  <div className="mt-2 flex justify-center sm:mt-3">
                    <MediaView media={q.media} className="max-h-28 sm:max-h-56" />
                  </div>
                )}

                {autoCountdownText && (
                  <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-black/25 px-3.5 py-1 text-xs font-extrabold text-white">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-k-gold" />
                    {autoCountdownText}
                  </div>
                )}

                {state.phase === "reveal" && q.explanation && (
                  <div className={cn("mt-3 rounded-lg p-3 text-left", feedbackBg ? "bg-black/25 text-white" : "bg-k-lilac text-k-ink")}>
                    <div className="text-[11px] font-black uppercase tracking-wider opacity-75">Explanation</div>
                    <p className="text-sm font-bold">{q.explanation}</p>
                  </div>
                )}
              </div>

              {state.phase === "answering" && state.phaseEndsAt && (
                <PhaseProgress start={state.phaseStartedAt} end={state.phaseEndsAt} className="h-3 shrink-0" />
              )}

              {showPlayerFeedback && me && (
                <div
                  className="fixed inset-0 z-30 flex items-center justify-center bg-k-purple-deep/60 p-4 backdrop-blur-[2px]"
                  onClick={() => setShowPlayerFeedback(false)}
                >
                  <FeedbackCard
                    player={me}
                    answered={Boolean(me.answers?.[state.qIndex])}
                    mode={state.mode}
                    maxLives={state.settings.lives}
                    message={rankMessage(state.players, state.mode, me.id)}
                  />
                </div>
              )}

              {q.type === "type_answer" || q.type === "word_cloud" ? (
                state.phase === "reveal" && q.type === "type_answer" && q.acceptedAnswers ? (
                  <div className="rounded-xl bg-white p-5 text-center text-k-ink shadow-xl">
                    <div className="text-xs font-black uppercase text-k-green">Accepted Answers</div>
                    <div className="mt-1 text-2xl font-black">{q.acceptedAnswers.join(" · ")}</div>
                  </div>
                ) : (
                  <form
                    className="mx-auto flex w-full max-w-xl flex-col gap-2 rounded-xl bg-white p-4 text-k-ink shadow-xl sm:flex-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!textAns.trim()) return;
                      void submitAnswer({ answerText: textAns.trim() });
                    }}
                  >
                    <input
                      value={textAns}
                      onChange={(e) => setTextAns(e.target.value)}
                      disabled={lockedIn || state.phase !== "answering"}
                      placeholder={q.type === "word_cloud" ? "Type a word or short phrase…" : "Type your answer…"}
                      className="h-12 flex-1 rounded-md border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none"
                    />
                    <Button type="submit" variant="purple" disabled={lockedIn || state.phase !== "answering"}>
                      {lockedIn ? "Submitted ✓" : "Submit"}
                    </Button>
                  </form>
                )
              ) : q.type === "slider" ? (
                <div className="mx-auto w-full max-w-xl space-y-3 rounded-xl bg-white p-5 text-center text-k-ink shadow-xl">
                  <div className="text-4xl font-black text-k-purple">
                    {state.phase === "reveal" && q.sliderCorrect !== undefined ? `Target: ${q.sliderCorrect}` : sliderVal}
                  </div>
                  <input
                    type="range"
                    min={q.sliderMin ?? 0}
                    max={q.sliderMax ?? 100}
                    value={sliderVal}
                    onChange={(e) => setSliderVal(Number(e.target.value))}
                    disabled={lockedIn || state.phase !== "answering"}
                    className="w-full accent-k-purple"
                  />
                  <div className="flex justify-between text-xs font-bold opacity-60">
                    <span>{q.sliderMin ?? 0}</span><span>{q.sliderMax ?? 100}</span>
                  </div>
                  {state.phase === "answering" && (
                    <Button variant="purple" disabled={lockedIn} onClick={() => void submitAnswer({ answerNumber: sliderVal })}>
                      {lockedIn ? "Locked in ✓" : "Lock in guess"}
                    </Button>
                  )}
                </div>
              ) : q.type === "ordering" ? (
                <div className="mx-auto w-full max-w-xl space-y-2 rounded-xl bg-white p-4 text-k-ink shadow-xl">
                  {state.phase === "reveal" && q.correctOrder ? (
                    <>
                      <div className="text-xs font-black uppercase text-k-green">Correct Order</div>
                      {q.correctOrder.map((t, i) => <div key={i} className="rounded-md bg-k-gray px-3 py-2 font-bold">{i + 1}. {t}</div>)}
                    </>
                  ) : (
                    <>
                      {orderList.map((orig, pos) => (
                        <div key={`${orig}-${pos}`} className="flex items-center justify-between gap-2 rounded-md bg-k-gray p-3 font-bold">
                          <span>{pos + 1}. {q.options[orig] || `Item ${orig + 1}`}</span>
                          {!lockedIn && (
                            <div className="flex gap-1">
                              <button type="button" disabled={pos === 0} onClick={() => setOrderList((l) => { const c = [...l]; [c[pos - 1], c[pos]] = [c[pos], c[pos - 1]]; return c; })} className="h-8 w-8 rounded border bg-white font-black">↑</button>
                              <button type="button" disabled={pos === orderList.length - 1} onClick={() => setOrderList((l) => { const c = [...l]; [c[pos + 1], c[pos]] = [c[pos], c[pos + 1]]; return c; })} className="h-8 w-8 rounded border bg-white font-black">↓</button>
                            </div>
                          )}
                        </div>
                      ))}
                      {state.phase === "answering" && (
                        <Button variant="purple" className="w-full" disabled={lockedIn} onClick={() => void submitAnswer({ answerOrder: orderList })}>
                          {lockedIn ? "Submitted ✓" : "Submit Order"}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="grid min-h-[150px] flex-1 grid-cols-2 gap-2 sm:gap-3">
                  {q.options.map((opt, idx) => {
                    const isCorrect = state.phase === "reveal" && q.type !== "poll" && (q.correct || []).includes(idx);
                    const isWrong = state.phase === "reveal" && q.type !== "poll" && !(q.correct || []).includes(idx);
                    const tState = isCorrect ? "correct" : isWrong ? "dimmed" : picked?.q === state.qIndex && picked.choice === idx ? "selected" : "idle";
                    const label = hideOptionsOnPlayer ? `Option ${["A", "B", "C", "D"][idx] || idx + 1}` : opt;
                    return (
                      <AnswerTile
                        key={idx}
                        index={idx}
                        type={q.type === "truefalse" ? "truefalse" : "quiz"}
                        text={label}
                        state={tState}
                        kbd={idx + 1}
                        textClass={bigFont ? "text-lg sm:text-3xl" : undefined}
                        onClick={state.phase === "answering" && !lockedIn ? () => void submitAnswer({ answerIndex: idx }, idx) : undefined}
                        className="h-full min-h-[72px] sm:min-h-[96px]"
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* FINAL PODIUM — EXACT SOLO GamePodium & Podium */}
        {state.phase === "podium" &&
          (isHost || isSmartboard ? (
            <GamePodium
              quizTitle={state.quizTitle}
              mode={state.mode}
              players={state.players}
              played={state.totalQuestions}
              maxLives={state.settings.lives}
              controlledStage={state.podiumStage ?? 0}
              playAgainLabel="Host another"
              onPlayAgain={() => navigate("/host")}
              onExit={() => navigate("/")}
              extraActions={
                isHost ? (
                  <>
                    {(state.podiumStage ?? 0) < 3 && (
                      <Button variant="green" onClick={() => emitAck("host:podium_next", { code })}>
                        Reveal {(state.podiumStage ?? 0) === 0 ? "3rd" : (state.podiumStage ?? 0) === 1 ? "2nd" : "Champion"}
                      </Button>
                    )}
                    <Button variant="glass" onClick={() => emitAck("host:podium_auto", { code, auto: !state.podiumAuto })}>
                      Auto reveal: {state.podiumAuto ? "ON" : "OFF"}
                    </Button>
                    <Button
                      id="download-report-btn"
                      variant="glass"
                      onClick={() => {
                        downloadTeacherReportCsv(code, state.teacherReport, state.players);
                        toast("Teacher report CSV downloaded!", "success");
                      }}
                    >
                      <Download className="h-4 w-4" /> CSV Report
                    </Button>
                  </>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-1 flex-col items-center px-3 pt-2 sm:px-6">
              <div className="text-center">
                <div className="text-sm font-extrabold uppercase tracking-widest text-white/60">Podium</div>
                <h2 className="text-2xl font-black sm:text-4xl">{state.quizTitle}</h2>
              </div>
              <div className="mt-4 h-[46vh] min-h-[300px] w-full max-w-3xl">
                <Podium players={state.players} mode={state.mode} highlightId={me?.id} controlledStage={state.podiumStage ?? 0} />
              </div>
              {me && (
                <div className="mt-4 w-full max-w-xl animate-fade-up rounded-md bg-white p-4 text-center text-k-ink shadow-xl">
                  <div className="text-lg font-black sm:text-xl">
                    {me.rank === 1 ? "🏆 You won!" : me.rank <= 3 ? `🎉 You made the podium in ${ordinal(me.rank)}!` : `You finished ${ordinal(me.rank)} of ${state.players.length}`}
                  </div>
                  <div className="mt-1 text-sm font-bold text-k-ink/70">
                    {fmt(me.score)} pts · {me.correctCount}/{state.totalQuestions} correct
                  </div>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-2 py-5">
                <Button variant="white" className="text-k-ink" onClick={() => navigate("/")}>
                  <Home className="h-4 w-4" /> Home
                </Button>
              </div>
            </div>
          ))}
      </div>

      {/* BOTTOM INFO BAR — matches Solo Practice SoloBar */}
      {state.phase !== "lobby" && state.phase !== "podium" && (
        <div className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-2 bg-white px-3 py-2 text-k-ink sm:min-h-16 sm:gap-3 sm:px-5">
          {me ? (
            <>
              <Avatar emoji={me.avatar} className="h-9 w-9 bg-k-lilac text-xl shadow-none" />
              <span className="max-w-[140px] truncate font-extrabold sm:max-w-[220px]">{me.name}</span>
              {me.team && <TeamChip team={me.team} />}
              {me.streak >= 2 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-k-orange px-2.5 py-0.5 text-xs font-black text-white">
                  <Flame className="h-3.5 w-3.5" /> {me.streak}x
                </span>
              )}
              <span className="ml-auto rounded bg-k-ink px-4 py-1.5 text-lg font-black tabular-nums text-white">{fmt(me.score)}</span>
            </>
          ) : leader ? (
            <>
              <Avatar emoji={leader.avatar} className="h-9 w-9 bg-k-lilac text-xl shadow-none" />
              <span className="max-w-[180px] truncate font-extrabold sm:max-w-[260px]">
                {leader.name} <span className="text-xs font-bold text-k-ink/50">· leading</span>
              </span>
              {leader.streak >= 2 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-k-orange px-2.5 py-0.5 text-xs font-black text-white">
                  <Flame className="h-3.5 w-3.5" /> {leader.streak}x
                </span>
              )}
              <span className="ml-auto rounded bg-k-ink px-4 py-1.5 text-lg font-black tabular-nums text-white">{fmt(leader.score)}</span>
            </>
          ) : (
            <>
              <span className="font-extrabold">{state.quizTitle}</span>
              <span className="ml-auto rounded bg-k-ink px-4 py-1.5 text-sm font-black text-white">PIN {state.pin}</span>
            </>
          )}
        </div>
      )}

      {/* ANTI-CHEAT ALERTS MODAL */}
      <Modal open={alertsOpen} onClose={() => setAlertsOpen(false)} title={`Anti-Cheat Alerts (${activeAlerts.length})`}>
        <div className="max-h-96 space-y-2.5 overflow-y-auto p-5">
          <p className="text-xs font-semibold text-k-ink/60">
            Browser monitoring reports tab switches, window focus changes, and fullscreen exits. It cannot inspect other apps or private device activity.
          </p>
          {alerts.length === 0 ? (
            <div className="py-8 text-center text-sm font-bold text-k-ink/50">No suspicious browser events recorded yet.</div>
          ) : (
            alerts.map((a) => (
              <div key={a.id} className={cn("rounded-lg border p-3 text-sm", a.dismissed ? "opacity-50 bg-k-gray" : "border-k-red/30 bg-red-50")}>
                <div className="flex items-center justify-between font-black">
                  <span>{a.playerName} · Q{a.questionNumber}</span>
                  <span className="text-xs text-k-red">{a.totalViolations}×</span>
                </div>
                <div className="text-xs font-bold text-k-ink/75">{a.activityLabel}</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button size="sm" variant="lilac" onClick={() => { emitAck("host:cheat_action", { code, alertId: a.id, playerId: a.playerId, action: "dismiss" }); setAlerts((prev) => prev.map((x) => (x.id === a.id ? { ...x, dismissed: true } : x))); }}>Dismiss</Button>
                  <Button size="sm" variant="yellow" onClick={() => emitAck("host:cheat_action", { code, alertId: a.id, playerId: a.playerId, action: "warn" })}>Warn</Button>
                  <Button size="sm" variant="red" onClick={() => emitAck("host:cheat_action", { code, alertId: a.id, playerId: a.playerId, action: "kick" })}>Kick</Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* CONFIRM END MODAL */}
      <Modal open={confirmEnd} onClose={() => setConfirmEnd(false)} className="max-w-sm">
        <div className="p-6 text-center">
          <h2 className="text-2xl font-black">End this live match?</h2>
          <p className="mt-2 text-sm font-semibold text-k-ink/60">Everyone will jump to the final podium and you can download the CSV report.</p>
          <div className="mt-5 grid gap-2">
            <Button variant="purple" onClick={() => { setConfirmEnd(false); emitAck("host:end", { code }); }}>
              <Flag className="h-4 w-4" /> End &amp; show podium
            </Button>
            <Button variant="ghost" onClick={() => setConfirmEnd(false)}>Cancel</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
