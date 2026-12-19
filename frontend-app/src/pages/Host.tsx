import { useEffect, useState } from "react";
import { Radio, Rocket, Shield, Users } from "lucide-react";
import { Button, toast } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { ModePicker, QuizPicker, SettingsPanel, SetupCard } from "@/components/GameSetup";
import { getSessionBearer } from "@/lib/api";
import { emitAck, getLiveSocket, saveHostCreds } from "@/lib/liveRoom";
import { getAllQuizzes, getAuthUser, refreshQuizzes, useStoreVersion } from "@/lib/store";
import { DEFAULT_SETTINGS, MODE_LIST, MODE_META } from "@/lib/meta";
import { navigate } from "@/lib/router";
import { sfx } from "@/lib/sound";
import type { GameSettings, ModeId } from "@/lib/types";

export function parseMode(v: string | null): ModeId | null {
  return v && (MODE_LIST as string[]).includes(v) ? (v as ModeId) : null;
}

export default function Host({ params }: { params: URLSearchParams }) {
  useStoreVersion();
  const user = getAuthUser();
  const quizzes = getAllQuizzes();
  const [quizId, setQuizId] = useState<string | undefined>(() => {
    const p = params.get("quiz") || params.get("quizId");
    return p && quizzes.some((q) => q.id === p) ? p : quizzes[0]?.id;
  });
  const [mode, setMode] = useState<ModeId>(() => parseMode(params.get("mode")) || "speed");
  const [settings, setSettings] = useState<GameSettings>({ ...DEFAULT_SETTINGS });
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    getLiveSocket();
    if (!user) return;
    refreshQuizzes().then((list) => {
      const p = params.get("quiz") || params.get("quizId");
      if (p && list.some((q) => q.id === p)) setQuizId(p);
      else if (!quizId && list[0]) setQuizId(list[0].id);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const quiz = quizzes.find((q) => q.id === quizId);
  const playable = quiz ? quiz.questions.length : 0;

  const launch = async () => {
    if (!quiz || playable === 0) return;
    if (!getAuthUser()) {
      toast("Sign in first to host a live multiplayer room.", "error");
      navigate(`/login?next=${encodeURIComponent(`/host?quiz=${quiz.id}`)}`);
      return;
    }
    setLaunching(true);
    try {
      const res = await emitAck<{ ok?: boolean; error?: string; code?: string; hostToken?: string; quizTitle?: string }>("room:create", {
        quizId: quiz.isSeed ? undefined : quiz.id,
        quiz: quiz.isSeed
          ? {
              id: quiz.id,
              title: quiz.title,
              questions: quiz.questions.map((qq, idx) => ({
                id: qq.id || `q-${idx + 1}`,
                type: qq.type === "quiz" || qq.type === "truefalse" ? "mcq" : qq.type,
                prompt: qq.text,
                options: qq.options,
                correctIndex: qq.correct[0] ?? 0,
                correctIndices: qq.correct.length ? qq.correct : [0],
                explanation: qq.explanation || "",
                hints: qq.clues || [],
                timeLimit: qq.timeLimit || 20,
              })),
            }
          : undefined,
        mode,
        maxPlayers: Math.max(2, settings.maxPlayers),
        sessionToken: getSessionBearer() || undefined,
        displayMode: settings.displayMode || "smartboard_only",
        progressionMode: settings.progressionMode || "manual",
        smartBoardMode: true,
        antiCheatMode: settings.antiCheat,
        randomizeOptions: settings.shuffleOptions,
        randomizeQuestions: settings.shuffleQuestions,
      });
      if (!res?.ok || !res.code || !res.hostToken) {
        toast(res?.error || "Could not create live room.", "error");
        setLaunching(false);
        return;
      }
      saveHostCreds({ code: res.code, hostToken: res.hostToken, quizTitle: res.quizTitle || quiz.title });
      sfx.go();
      navigate(`/room/${res.code}?role=host`);
    } catch {
      toast("Could not connect to live server.", "error");
      setLaunching(false);
    }
  };

  return (
    <SiteLayout active="/host">
      <PageBanner
        eyebrow="Host command center"
        title="Launch a live room"
        subtitle="Pick a quiz and a mode, tweak classroom settings, then share your 4-digit PIN. Students join from any phone or computer."
      />
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <SetupCard
            step={1}
            title="Select your quiz"
            action={
              <a href="/create" onClick={(e) => { e.preventDefault(); navigate("/create"); }} className="text-sm font-extrabold text-k-purple hover:underline">
                + New quiz
              </a>
            }
          >
            <QuizPicker quizzes={quizzes} value={quizId} onChange={setQuizId} />
          </SetupCard>
          <SetupCard step={2} title="Choose game mode">
            <ModePicker value={mode} onChange={setMode} />
          </SetupCard>
        </div>

        <div className="h-fit space-y-4 lg:sticky lg:top-20">
          <SetupCard step={3} title="Room config">
            <SettingsPanel settings={settings} onChange={setSettings} mode={mode} variant="host" />
          </SetupCard>
          <div className="rounded-lg bg-k-purple-dark p-5 text-white shadow-xl">
            <div className="text-xs font-extrabold uppercase tracking-wider text-white/60">Ready to launch</div>
            <div className="mt-1 truncate text-xl font-black">{quiz?.title || "Choose a quiz"}</div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-extrabold">
              <span className="rounded-full px-2.5 py-1" style={{ background: MODE_META[mode].hex }}>
                {MODE_META[mode].name}
              </span>
              <span className="rounded-full bg-white/15 px-2.5 py-1">{playable} Qs</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1">
                <Users className="h-3.5 w-3.5" /> up to {settings.maxPlayers}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 capitalize">
                <Shield className="h-3.5 w-3.5" /> {settings.antiCheat}
              </span>
            </div>
            <Button id="launch-room-btn" variant="green" size="lg" className="mt-4 w-full" onClick={() => void launch()} disabled={!quiz || playable === 0 || launching}>
              <Rocket className="h-5 w-5" /> {launching ? "Allocating Live Room…" : "Launch live room PIN"}
            </Button>
            <p className="mt-3 flex items-start gap-2 text-xs font-semibold text-white/65">
              <Radio className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Real-time server room — students join from any phone, tablet, or laptop with the 4-digit PIN.
            </p>
          </div>
        </div>
      </div>
    </SiteLayout>
  );
}
