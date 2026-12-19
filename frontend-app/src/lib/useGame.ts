import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameSettings, GameState, ModeId, Quiz } from "./types";
import {
  addPlayer,
  allAnswered,
  applyBoost,
  applyFifty,
  beginAnswering,
  beginQuestion,
  botChoice,
  createGame,
  finalizeQuestion,
  isGameOver,
  makeBot,
  makePlayer,
  planBot,
  rankPlayers,
  removePlayer,
  revealClue,
  startGame,
  submitAnswer,
  toPodium,
  toPublic,
  toScoreboard,
} from "./engine";
import { openChannel, type ClientMsg, type HostMsg } from "./channel";
import { addHistory, incrementPlays } from "./store";
import { sfx } from "./sound";

export interface UseGameOptions {
  quiz: Quiz;
  mode: ModeId;
  settings: GameSettings;
  pin: string;
  role: "host" | "solo";
  local?: { id: string; name: string; avatar: string };
}

export type GameActions = ReturnType<typeof useGame>["actions"];

export function useGame(opts: UseGameOptions) {
  const optsRef = useRef(opts);
  const [state, setState] = useState<GameState>(() => {
    let s = createGame(opts.quiz, opts.mode, opts.settings, opts.pin);
    if (opts.local) {
      s = addPlayer(s, makePlayer(opts.local.name, opts.local.avatar, false, opts.settings, { id: opts.local.id })).state;
    }
    return s;
  });
  const ref = useRef(state);
  const chRef = useRef<BroadcastChannel | null>(null);
  const botsAdded = useRef(0);

  const commit = useCallback((next: GameState) => {
    ref.current = next;
    setState(next);
    chRef.current?.postMessage({ kind: "state", pin: next.pin, state: toPublic(next) } satisfies HostMsg);
  }, []);

  const finish = useCallback(() => {
    if (ref.current.phase !== "answering") return;
    commit(finalizeQuestion(ref.current));
  }, [commit]);

  const scheduleFinishIfDone = useCallback(
    (s: GameState) => {
      if (s.phase === "answering" && allAnswered(s)) {
        const qi = s.qIndex;
        window.setTimeout(() => {
          if (ref.current.phase === "answering" && ref.current.qIndex === qi) finish();
        }, 700);
      }
    },
    [finish]
  );

  const answer = useCallback(
    (playerId: string, choice: number) => {
      const next = submitAnswer(ref.current, playerId, choice);
      if (!next) return false;
      commit(next);
      scheduleFinishIfDone(next);
      return true;
    },
    [commit, scheduleFinishIfDone]
  );

  const fifty = useCallback((pid: string) => {
    const n = applyFifty(ref.current, pid);
    if (n) commit(n);
  }, [commit]);

  const boost = useCallback((pid: string) => {
    const n = applyBoost(ref.current, pid);
    if (n) commit(n);
  }, [commit]);

  const clue = useCallback((pid: string) => {
    const n = revealClue(ref.current, pid);
    if (n) commit(n);
  }, [commit]);

  const addBot = useCallback(() => {
    const s = ref.current;
    if (s.phase !== "lobby" || s.players.length >= s.settings.maxPlayers) return;
    const res = addPlayer(s, makeBot(s));
    if (!res.error) {
      commit(res.state);
      sfx.join();
    }
  }, [commit]);

  const kick = useCallback(
    (id: string) => {
      const next = removePlayer(ref.current, id);
      commit(next);
      scheduleFinishIfDone(next);
    },
    [commit, scheduleFinishIfDone]
  );

  const toggleLock = useCallback(() => commit({ ...ref.current, locked: !ref.current.locked }), [commit]);

  const start = useCallback(() => {
    const s = ref.current;
    if (s.phase !== "lobby" || s.players.length === 0) return;
    incrementPlays(s.quizId);
    commit(startGame(s));
  }, [commit]);

  const next = useCallback(() => {
    const s = ref.current;
    if (s.phase === "reveal") commit(isGameOver(s) ? toPodium(s) : toScoreboard(s));
    else if (s.phase === "scoreboard") commit(beginQuestion(s, s.qIndex + 1));
  }, [commit]);

  const skip = useCallback(() => {
    const s = ref.current;
    if (s.phase === "intro") commit(beginQuestion(s, 0));
    else if (s.phase === "question") commit(beginAnswering(s));
    else if (s.phase === "answering") finish();
  }, [commit, finish]);

  const endGame = useCallback(() => {
    const s = ref.current;
    if (s.phase === "lobby" || s.phase === "podium") return;
    commit(toPodium(s.phase === "answering" ? finalizeQuestion(s) : s));
  }, [commit]);

  /* Lobby: bots trickle in like real players */
  useEffect(() => {
    if (state.phase !== "lobby") return;
    if (botsAdded.current >= optsRef.current.settings.bots) return;
    const solo = optsRef.current.role === "solo";
    const id = window.setTimeout(() => {
      botsAdded.current += 1;
      addBot();
    }, solo ? 220 + Math.random() * 420 : 700 + Math.random() * 1500);
    return () => window.clearTimeout(id);
  }, [state.phase, state.players.length, addBot]);

  /* Phase timers + bot behaviour */
  useEffect(() => {
    const s = ref.current;
    const ids: number[] = [];
    const at = (ms: number, fn: () => void) => ids.push(window.setTimeout(fn, Math.max(0, ms)));

    if (s.phase === "intro" && s.phaseEndsAt) {
      at(s.phaseEndsAt - Date.now(), () => {
        if (ref.current.phase === "intro") commit(beginQuestion(ref.current, 0));
      });
    }
    if (s.phase === "question" && s.phaseEndsAt) {
      at(s.phaseEndsAt - Date.now(), () => {
        if (ref.current.phase === "question") commit(beginAnswering(ref.current));
      });
    }
    if (s.phase === "answering" && s.phaseEndsAt) {
      const qi = s.qIndex;
      s.players
        .filter((p) => p.isBot && !p.eliminated)
        .forEach((bot) => {
          const plan = planBot(s, bot, optsRef.current.quiz.difficulty);
          if (plan.useFifty) at(plan.delay * 0.4, () => fifty(bot.id));
          if (plan.useBoost) at(plan.delay * 0.5, () => boost(bot.id));
          for (let c = 0; c < plan.clues; c++) at(plan.delay * (0.25 + c * 0.2), () => clue(bot.id));
          if (plan.willAnswer) {
            at(plan.delay, () => {
              const cur = ref.current;
              const me = cur.players.find((p) => p.id === bot.id);
              if (!me || cur.phase !== "answering" || cur.qIndex !== qi) return;
              answer(bot.id, botChoice(cur, me, plan.correct));
            });
          }
        });
      at(s.phaseEndsAt - Date.now() + 120, () => {
        if (ref.current.qIndex === qi) finish();
      });
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [state.phase, state.qIndex, commit, answer, fifty, boost, clue, finish]);

  /* Host: open the room on the local broadcast channel */
  useEffect(() => {
    if (optsRef.current.role !== "host") return;
    const ch = openChannel();
    if (!ch) return;
    chRef.current = ch;
    ch.onmessage = (e) => {
      const m = e.data as ClientMsg;
      const s = ref.current;
      const info = { pin: s.pin, title: s.quizTitle, mode: s.mode, phase: s.phase, players: s.players.length, locked: s.locked };
      if (m.kind === "discover") {
        ch.postMessage({ kind: "room", reqId: m.reqId, ...info } satisfies HostMsg);
        return;
      }
      if (m.pin !== s.pin) return;
      switch (m.kind) {
        case "probe":
          ch.postMessage({ kind: "probe-ack", reqId: m.reqId, ...info } satisfies HostMsg);
          break;
        case "join": {
          const res = addPlayer(s, makePlayer(m.name, m.avatar, false, s.settings));
          if (res.error) {
            ch.postMessage({ kind: "join-ack", pin: s.pin, reqId: m.reqId, ok: false, error: res.error } satisfies HostMsg);
            break;
          }
          const pid = res.state.players[res.state.players.length - 1].id;
          ch.postMessage({ kind: "join-ack", pin: s.pin, reqId: m.reqId, ok: true, playerId: pid } satisfies HostMsg);
          commit(res.state);
          sfx.join();
          break;
        }
        case "answer":
          if (m.qIndex === s.qIndex) answer(m.playerId, m.choice);
          break;
        case "fifty":
          fifty(m.playerId);
          break;
        case "boost":
          boost(m.playerId);
          break;
        case "clue":
          clue(m.playerId);
          break;
        case "leave":
          kick(m.playerId);
          break;
        case "sync":
          ch.postMessage({ kind: "state", pin: s.pin, state: toPublic(s) } satisfies HostMsg);
          break;
      }
    };
    const bye = () => ch.postMessage({ kind: "closed", pin: ref.current.pin } satisfies HostMsg);
    window.addEventListener("beforeunload", bye);
    return () => {
      window.removeEventListener("beforeunload", bye);
      bye();
      ch.close();
      chRef.current = null;
    };
  }, [commit, answer, fifty, boost, clue, kick]);

  /* Record results when the podium is reached */
  useEffect(() => {
    if (state.phase !== "podium") return;
    const s = ref.current;
    const o = optsRef.current;
    const ranked = rankPlayers(s.players, s.mode);
    const base = {
      id: `${s.pin}-${s.createdAt}`,
      quizTitle: s.quizTitle,
      mode: s.mode,
      players: s.players.length,
      total: s.qIndex + 1,
      playedAt: Date.now(),
    };
    if (o.local) {
      const me = s.players.find((p) => p.id === o.local!.id);
      if (me) {
        addHistory({
          ...base,
          rank: ranked.findIndex((p) => p.id === me.id) + 1,
          score: me.score,
          correct: me.correctCount,
          bestStreak: me.bestStreak,
          role: "player",
        });
      }
    } else if (o.role === "host") {
      addHistory({ ...base, rank: 0, score: 0, correct: 0, bestStreak: 0, role: "host" });
    }
  }, [state.phase]);

  const actions = useMemo(
    () => ({ start, next, skip, addBot, kick, toggleLock, answer, fifty, boost, clue, endGame }),
    [start, next, skip, addBot, kick, toggleLock, answer, fifty, boost, clue, endGame]
  );

  return { state, actions };
}
