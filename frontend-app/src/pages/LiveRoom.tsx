import { useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import {
  ArrowRight,
  Copy,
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
  Users,
  Volume2,
  X,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, MediaView, Modal, ShapesBackground, Spinner, toast } from "@/components/ui";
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
import { AnswerTile, ModeBadge, ResultsChart, ScoreboardList, TeamBar, TeamChip, TimerCircle } from "@/game/parts";
import { TEAM_META } from "@/lib/meta";

interface Props {
  code: string;
  roleParam?: string | null;
}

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
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [bigFont, setBigFont] = useState(false);
  const [picked, setPicked] = useState<{ q: number; choice: number; submitted: boolean } | null>(null);
  const [textAns, setTextAns] = useState("");
  const [sliderVal, setSliderVal] = useState(50);
  const [orderList, setOrderList] = useState<number[]>([]);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const lastRevealKey = useRef("");
  const lastQKey = useRef("");
  const lastPodiumStage = useRef(-1);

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
        // keep personal question options if same question index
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

    // Authenticate into room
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

  // Reset per-question inputs & trigger sounds
  useEffect(() => {
    if (!state) return;
    if (state.phase === "lobby") music.start();
    else music.stop();

    const qKey = `${state.phase}:${state.qIndex}`;
    if (state.phase !== "reveal") {
      setShowScoreboard(false);
    }
    if (state.phase === "answering" && lastQKey.current !== qKey) {
      lastQKey.current = qKey;
      setShowScoreboard(false);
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
      if ((state.podiumStage ?? 0) >= 3) {
        sfx.fanfare();
        confetti({ particleCount: 120, spread: 90, origin: { y: 0.5 } });
      }
    }
  }, [state, me]);

  // Keep raw personal question options in sync
  useEffect(() => {
    if (personalQ && rawSnap) {
      setState(mapServerSnapshot(rawSnap, personalQ));
    }
  }, [personalQ, rawSnap]);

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

  return (
    <div className={cn("relative flex min-h-[100dvh] flex-col overflow-hidden text-white transition-colors", rootBg)}>
      <ShapesBackground />

      {/* TOP BAR */}
      <div className="relative z-20 flex h-13 shrink-0 items-center gap-1.5 px-3 sm:h-16 sm:gap-2.5 sm:px-5">
        <Logo light className="text-xl sm:text-3xl" />
        <span className="shrink-0 whitespace-nowrap rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-extrabold sm:text-sm">
          {state.pin}
        </span>
        {state.phase !== "lobby" && state.phase !== "podium" && (
          <span className="rounded-full bg-black/25 px-2.5 py-0.5 text-xs font-extrabold sm:text-sm">
            {state.qIndex + 1}/{state.totalQuestions}
          </span>
        )}
        <ModeBadge mode={state.mode} className="hidden md:inline-flex" />

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {isHost && (
            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className={cn(
                "inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold",
                activeAlerts.length > 0 ? "animate-pulse bg-k-red text-white" : "bg-white/15 hover:bg-white/25"
              )}
              title="Anti-cheat alerts"
            >
              <ShieldAlert className="h-4 w-4" />
              <span>{activeAlerts.length}</span>
            </button>
          )}
          {!isHost && (
            <>
              <button type="button" onClick={speakQuestion} title="Read aloud" aria-label="Read aloud" className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 hover:bg-white/25">
                <Volume2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setBigFont((v) => !v)}
                title="Bigger font"
                aria-pressed={bigFont}
                className={cn("inline-flex h-9 items-center justify-center rounded-full px-2.5 text-xs font-black", bigFont ? "bg-white text-k-purple" : "bg-white/15 hover:bg-white/25")}
              >
                A+
              </button>
            </>
          )}
          <button type="button" onClick={toggleFs} title="Fullscreen" aria-label="Fullscreen" className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 sm:inline-flex">
            <Maximize2 className="h-4 w-4" />
          </button>
          <SoundToggle light className="h-9 w-9" />
          <button
            type="button"
            onClick={() => (isHost && state.phase !== "podium" ? setConfirmEnd(true) : navigate("/"))}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            aria-label="Exit"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* HOST CONTROL STRIP */}
      {isHost && state.phase !== "podium" && (
        <div className="relative z-20 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-2 px-3 pb-2">
          {state.phase === "lobby" ? (
            <Button variant="green" size="sm" onClick={() => emitAck("game:start", { code })} disabled={state.players.length < 1}>
              <Play className="h-4 w-4" /> Start game ({state.players.length})
            </Button>
          ) : (
            <>
              {state.phase === "answering" && (
                <>
                  <Button variant="blue" size="sm" onClick={() => emitAck("host:reveal", { code })}>
                    Reveal Answer
                  </Button>
                  <Button
                    variant="yellow"
                    size="sm"
                    onClick={() => emitAck(state.paused ? "game:resume" : "game:pause", { code })}
                  >
                    {state.paused ? <><Play className="h-4 w-4" /> Resume</> : <><Pause className="h-4 w-4" /> Pause</>}
                  </Button>
                </>
              )}
              {state.phase === "reveal" && !showScoreboard && (
                <Button variant="white" size="sm" className="text-k-ink" onClick={() => setShowScoreboard(true)}>
                  Scoreboard <ArrowRight className="h-4 w-4" />
                </Button>
              )}
              {state.phase === "reveal" && showScoreboard && (
                <Button variant="white" size="sm" className="text-k-ink" onClick={() => { setShowScoreboard(false); void emitAck("game:next", { code }); }}>
                  {state.qIndex + 1 >= state.totalQuestions ? "Show Podium" : "Next Question"} <ArrowRight className="h-4 w-4" />
                </Button>
              )}
              <Button variant="glass" size="sm" onClick={() => emitAck("host:end", { code })}>
                <SkipForward className="h-4 w-4" /> End Quiz
              </Button>
            </>
          )}
          <Button
            variant={state.locked ? "red" : "glass"}
            size="sm"
            onClick={() => emitAck("room:lock", { code, locked: !state.locked })}
          >
            {state.locked ? <><Lock className="h-4 w-4" /> Locked</> : <><LockOpen className="h-4 w-4" /> Unlocked</>}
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
        </div>
      )}

      {/* MAIN STAGE */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {/* LOBBY */}
        {state.phase === "lobby" && (
          <div className="flex flex-1 flex-col px-3 pb-6 sm:px-6">
            {isHost || isSmartboard ? (
              <>
                <div className="mx-auto flex w-full max-w-4xl animate-slide-down flex-col overflow-hidden rounded-lg bg-white text-k-ink shadow-2xl sm:flex-row">
                  <div className="flex-1 border-b border-black/10 p-4 sm:border-b-0 sm:border-r sm:p-5">
                    <div className="text-sm font-bold text-k-ink/60">Join from any phone or computer at</div>
                    <div className="break-all text-lg font-black sm:text-2xl">{window.location.host}/join</div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="lilac" onClick={() => { navigator.clipboard?.writeText(joinUrl).catch(() => {}); toast("Join link copied!", "success"); }}>
                        <Copy className="h-4 w-4" /> Copy link
                      </Button>
                      <span className="inline-flex items-center gap-1 rounded-full bg-k-gray px-3 py-1 text-xs font-extrabold">
                        <Users className="h-3.5 w-3.5" /> {state.players.length} joined
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col justify-center p-4 text-center sm:min-w-[260px] sm:p-5">
                    <div className="text-sm font-bold text-k-ink/60">Game PIN:</div>
                    <div className="font-black leading-none tracking-[0.12em] text-k-ink" style={{ fontSize: "clamp(3rem, 7vw, 4.75rem)" }}>
                      {state.pin}
                    </div>
                  </div>
                </div>

                <div className="mx-auto mt-8 flex w-full max-w-5xl flex-wrap justify-center gap-3">
                  {state.players.length === 0 ? (
                    <div className="rounded-xl bg-black/20 px-6 py-4 text-lg font-extrabold">Waiting for players to join with PIN {state.pin}…</div>
                  ) : (
                    state.players.map((p) => (
                      <div key={p.id} className="group flex animate-pop-in items-center gap-2 rounded-md bg-white px-4 py-2.5 text-k-ink shadow-lg">
                        <Avatar emoji={p.avatar} className="h-7 w-7 text-lg" />
                        <span className="font-black">{p.name}</span>
                        {isHost && (
                          <button
                            type="button"
                            onClick={() => emitAck("player:kick", { code, participantId: p.id })}
                            className="ml-1 rounded p-0.5 text-k-ink/40 hover:bg-red-50 hover:text-k-red"
                            title={`Remove ${p.name}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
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
            )}
          </div>
        )}

        {/* SEPARATE FULL-SCREEN TOP 5 SCOREBOARD (matches Bot mode ScoreboardView) */}
        {state.phase === "reveal" && (isHost || isSmartboard) && showScoreboard && (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 px-3 py-4 sm:px-6 sm:py-6">
            <div className="animate-zoom-in rounded-md bg-white px-8 py-3 text-2xl font-black text-k-ink shadow-xl sm:text-4xl">
              Scoreboard
            </div>
            {state.mode === "team" && (
              <div className="grid w-full max-w-3xl grid-cols-2 gap-3">
                {(["crimson", "cobalt"] as const).map((t) => {
                  const sc = state.teamBonus[t] || 0;
                  const other = state.teamBonus[t === "crimson" ? "cobalt" : "crimson"] || 0;
                  const leading = sc > other;
                  return (
                    <div key={t} className={cn("rounded-md p-4 text-center shadow-lg", TEAM_META[t].bg, leading && "ring-4 ring-k-gold")}>
                      <div className="text-sm font-extrabold uppercase tracking-wide opacity-90">
                        {TEAM_META[t].name} {leading && "· leading"}
                      </div>
                      <div className="text-3xl font-black tabular-nums sm:text-4xl">{fmt(sc)}</div>
                      <div className="text-xs font-bold opacity-80">Team streak {state.teamStreak[t] || 0}</div>
                    </div>
                  );
                })}
              </div>
            )}
            <ScoreboardList players={state.players} mode={state.mode} maxLives={state.settings.lives} limit={5} />
            {isHost && (
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <Button variant="glass" size="sm" onClick={() => setShowScoreboard(false)}>
                  Back to Graph
                </Button>
                <Button variant="green" size="md" onClick={() => { setShowScoreboard(false); void emitAck("game:next", { code }); }}>
                  {state.qIndex + 1 >= state.totalQuestions ? "Show Final Podium" : "Next Question"} <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ACTIVE / PAUSED / REVEAL (matches Bot mode LiveQuestion with Answer Distribution Bar Graph) */}
        {(state.phase === "answering" || state.phase === "reveal") && q && !(state.phase === "reveal" && (isHost || isSmartboard) && showScoreboard) && (
          <div className="relative flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2 sm:gap-3 sm:px-5 sm:pb-4">
            {/* HOST / SMARTBOARD STAGE — matches GameScreen.tsx exactly */}
            {isHost || isSmartboard ? (
              <>
                <div className="rounded-md bg-white px-4 py-2.5 text-center text-lg font-black text-k-ink shadow-lg sm:py-3.5 sm:text-2xl lg:text-3xl">
                  {state.paused && (
                    <span className="mr-2 inline-block rounded-full bg-k-gold px-2.5 py-0.5 align-middle text-xs font-black text-k-ink">PAUSED</span>
                  )}
                  {q.text}
                </div>

                <div className="relative flex min-h-[140px] flex-1 items-center gap-2 sm:min-h-[180px] sm:gap-4">
                  <div className="flex w-16 shrink-0 justify-center sm:w-28">
                    {state.phase === "answering" && state.phaseEndsAt && <TimerCircle endsAt={state.phaseEndsAt} sound />}
                  </div>

                  <div className="flex h-full min-h-[140px] flex-1 flex-col items-center justify-center py-1 sm:min-h-[180px]">
                    {state.phase === "reveal" && (q.type === "quiz" || q.type === "truefalse" || q.type === "poll") && q.options.length > 0 ? (
                      <div className="h-[170px] w-full pt-7 sm:h-[210px] lg:h-[235px]">
                        <ResultsChart
                          type={q.type === "truefalse" ? "truefalse" : "quiz"}
                          options={q.options}
                          correct={q.type === "poll" ? null : q.correct}
                          players={state.players}
                          qIndex={state.qIndex}
                          countsOverride={q.optionCounts}
                        />
                      </div>
                    ) : state.phase === "reveal" && q.type === "word_cloud" && q.responseBreakdown?.length ? (
                      <div className="flex flex-wrap justify-center gap-2.5 rounded-xl bg-white/95 p-5 shadow-xl">
                        {q.responseBreakdown.map((r) => (
                          <span key={r.label} className="rounded-full bg-k-lilac px-4 py-1.5 font-black text-k-purple shadow-sm" style={{ fontSize: Math.min(34, 15 + r.count * 4) }}>
                            {r.label} <span className="text-xs opacity-60">×{r.count}</span>
                          </span>
                        ))}
                      </div>
                    ) : q.media ? (
                      <MediaView media={q.media} className="max-h-[260px]" />
                    ) : (
                      <Logo light className="text-6xl opacity-30 sm:text-8xl" />
                    )}
                  </div>

                  <div className="flex w-16 shrink-0 flex-col items-center sm:w-28">
                    {state.phase === "answering" && (
                      <>
                        <span className="text-3xl font-black sm:text-5xl">{state.answered}</span>
                        <span className="text-xs font-extrabold sm:text-sm">Answers</span>
                      </>
                    )}
                  </div>
                </div>

                {state.mode === "team" && <TeamBar players={state.players} streak={state.teamStreak} className="mx-auto max-w-3xl" />}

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

                {(q.type === "quiz" || q.type === "truefalse" || q.type === "poll") && (
                  <div className="grid grid-cols-2 gap-1.5 sm:gap-3">
                    {q.options.map((opt, idx) => {
                      const isCorrect = state.phase === "reveal" && q.type !== "poll" && (q.correct || []).includes(idx);
                      const isWrong = state.phase === "reveal" && q.type !== "poll" && !(q.correct || []).includes(idx);
                      return (
                        <AnswerTile
                          key={idx}
                          index={idx}
                          type={q.type === "truefalse" ? "truefalse" : "quiz"}
                          text={opt}
                          state={isCorrect ? "correct" : isWrong ? "wrong" : "idle"}
                          className={cn("min-h-[60px] sm:min-h-[76px]", q.options.length <= 2 && "min-h-[88px] sm:min-h-[120px]")}
                        />
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              /* STUDENT / PLAYER PHONE VIEW */
              <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-2 sm:gap-4">
                <div className={cn("rounded-lg p-3 shadow-lg sm:p-5", feedbackBg ? "bg-transparent text-center text-white shadow-none" : "bg-white text-k-ink")}>
                  <div className="flex items-center gap-3">
                    {state.phase === "answering" && state.phaseEndsAt && (
                      <TimerCircle endsAt={state.phaseEndsAt} className="h-12 w-12 shrink-0 text-xl sm:h-16 sm:w-16 sm:text-2xl" />
                    )}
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

                  {state.phase === "reveal" && q.explanation && (
                    <div className={cn("mt-3 rounded-lg p-3 text-left", feedbackBg ? "bg-black/25 text-white" : "bg-k-lilac text-k-ink")}>
                      <div className="text-[11px] font-black uppercase tracking-wider opacity-75">Explanation</div>
                      <p className="text-sm font-bold">{q.explanation}</p>
                    </div>
                  )}
                </div>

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
            )}
          </div>
        )}

        {/* FINAL SEQUENTIAL PODIUM */}
        {state.phase === "podium" && (
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 pb-8 text-center">
            <Logo light className="text-4xl sm:text-5xl" />
            <h1 className="mt-2 text-3xl font-black sm:text-4xl">Final Podium</h1>

            <div className="mt-8 grid w-full max-w-xl grid-cols-3 items-end gap-3">
              {[
                { p: state.players[1], place: 2, h: "h-36", bg: "bg-k-silver text-k-ink", show: (state.podiumStage ?? 0) >= 2 },
                { p: state.players[0], place: 1, h: "h-48", bg: "bg-k-gold text-k-ink", show: (state.podiumStage ?? 0) >= 3 },
                { p: state.players[2], place: 3, h: "h-28", bg: "bg-k-bronze text-white", show: (state.podiumStage ?? 0) >= 1 },
              ].map(({ p, place, h, bg, show }) => (
                <div key={place} className="flex flex-col items-center">
                  {p && show ? (
                    <div className="mb-2 animate-pop-in">
                      <Avatar emoji={p.avatar} className="mx-auto h-14 w-14 text-3xl" />
                      <div className="mt-1 max-w-[120px] truncate text-sm font-black sm:text-base">{p.name}</div>
                      <div className="text-xs font-extrabold opacity-85">{fmt(p.score)} pts</div>
                    </div>
                  ) : (
                    <div className="mb-2 h-20 text-3xl opacity-30">?</div>
                  )}
                  <div className={cn("flex w-full items-center justify-center rounded-t-xl text-3xl font-black shadow-2xl", h, bg)}>
                    {place}
                  </div>
                </div>
              ))}
            </div>

            {isHost && (
              <div className="mt-8 flex flex-wrap justify-center gap-2">
                {(state.podiumStage ?? 0) < 3 && (
                  <Button variant="white" className="text-k-ink" onClick={() => emitAck("host:podium_next", { code })}>
                    Reveal Next ({(state.podiumStage ?? 0) === 0 ? "3rd" : (state.podiumStage ?? 0) === 1 ? "2nd" : "Champion"})
                  </Button>
                )}
                <Button variant="glass" onClick={() => emitAck("host:podium_auto", { code, auto: !state.podiumAuto })}>
                  Auto reveal: {state.podiumAuto ? "ON" : "OFF"}
                </Button>
                <Button
                  id="download-report-btn"
                  variant="green"
                  onClick={() => {
                    downloadTeacherReportCsv(code, state.teacherReport, state.players);
                    toast("Teacher report CSV downloaded!", "success");
                  }}
                >
                  <Download className="h-4 w-4" /> Download Report CSV
                </Button>
                <Button variant="glass" onClick={() => navigate("/host")}>
                  Host another
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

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
