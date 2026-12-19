import { useMemo, useState } from "react";
import type { GameSettings, ModeId, Quiz } from "@/lib/types";
import { generatePin, uid } from "@/lib/meta";
import { cleanQuestion, questionIssues } from "@/lib/store";
import { useGame } from "@/lib/useGame";
import { GameScreen } from "./GameScreen";

/** Only valid, cleaned questions make it into a live game. */
export function playableQuiz(quiz: Quiz): Quiz {
  return { ...quiz, questions: quiz.questions.filter((q) => questionIssues(q).length === 0).map(cleanQuestion) };
}

interface BaseProps {
  quiz: Quiz;
  mode: ModeId;
  settings: GameSettings;
  onExit: () => void;
}

export function HostGame(props: BaseProps) {
  const [round, setRound] = useState(0);
  const quiz = useMemo(() => playableQuiz(props.quiz), [props.quiz]);
  return <HostRound key={round} {...props} quiz={quiz} onPlayAgain={() => setRound((r) => r + 1)} />;
}

function HostRound({ quiz, mode, settings, onExit, onPlayAgain }: BaseProps & { onPlayAgain: () => void }) {
  const pin = useMemo(() => generatePin(), []);
  const { state, actions } = useGame({ quiz, mode, settings, pin, role: "host" });
  return <GameScreen state={state} actions={actions} role="host" onExit={onExit} onPlayAgain={onPlayAgain} />;
}

export function SoloGame(props: BaseProps & { name: string; avatar: string }) {
  const [round, setRound] = useState(0);
  const quiz = useMemo(() => playableQuiz(props.quiz), [props.quiz]);
  return <SoloRound key={round} {...props} quiz={quiz} onPlayAgain={() => setRound((r) => r + 1)} />;
}

function SoloRound({
  quiz,
  mode,
  settings,
  name,
  avatar,
  onExit,
  onPlayAgain,
}: BaseProps & { name: string; avatar: string; onPlayAgain: () => void }) {
  const localId = useMemo(() => uid("me_"), []);
  const pin = useMemo(() => generatePin(), []);
  const { state, actions } = useGame({ quiz, mode, settings, pin, role: "solo", local: { id: localId, name, avatar } });
  return <GameScreen state={state} actions={actions} role="solo" localId={localId} onExit={onExit} onPlayAgain={onPlayAgain} />;
}
