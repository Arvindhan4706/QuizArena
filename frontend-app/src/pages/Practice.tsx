import { useState } from "react";
import { Dices, Play } from "lucide-react";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { ModePicker, QuizPicker, SettingsPanel, SetupCard } from "@/components/GameSetup";
import { SoloGame, playableQuiz } from "@/game/Runners";
import { getAllQuizzes, getProfile, saveProfile, useStoreVersion } from "@/lib/store";
import { AVATARS, DEFAULT_SETTINGS, MODE_META, randomNickname } from "@/lib/meta";
import { sfx } from "@/lib/sound";
import type { GameSettings, ModeId, Quiz } from "@/lib/types";
import { parseMode } from "./Host";

export default function Practice({ params }: { params: URLSearchParams }) {
  useStoreVersion();
  const quizzes = getAllQuizzes();
  const profile = getProfile();
  const [quizId, setQuizId] = useState<string | undefined>(() => {
    const p = params.get("quiz");
    return p && quizzes.some((q) => q.id === p) ? p : quizzes[0]?.id;
  });
  const [mode, setMode] = useState<ModeId>(() => parseMode(params.get("mode")) || "speed");
  const [settings, setSettings] = useState<GameSettings>({ ...DEFAULT_SETTINGS, bots: 0 });
  const [name, setName] = useState(profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [live, setLive] = useState<{ quiz: Quiz; mode: ModeId; settings: GameSettings; name: string; avatar: string } | null>(null);

  const quiz = quizzes.find((q) => q.id === quizId);
  const playable = quiz ? playableQuiz(quiz).questions.length : 0;

  if (live) {
    return <SoloGame {...live} onExit={() => setLive(null)} />;
  }

  const start = () => {
    if (!quiz || playable === 0) return;
    const nick = name.trim() || randomNickname();
    saveProfile({ nickname: nick, avatar });
    sfx.go();
    setLive({ quiz, mode, settings, name: nick, avatar });
  };

  return (
    <SiteLayout active="/practice">
      <PageBanner
        eyebrow="Solo practice"
        title="Practice at your own pace"
        subtitle="Play any quiz in any mode with timers and colored tiles. Bot rivals are off by default so you see only your real score."
      />
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <SetupCard step={1} title="Pick a quiz">
            <QuizPicker quizzes={quizzes} value={quizId} onChange={setQuizId} />
          </SetupCard>
          <SetupCard step={2} title="Choose a mode">
            <ModePicker value={mode} onChange={setMode} />
          </SetupCard>
        </div>
        <div className="h-fit space-y-4 lg:sticky lg:top-20">
          <SetupCard step={3} title="You & your rivals">
            <label className="text-sm font-extrabold" htmlFor="nick">
              Nickname
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="nick"
                value={name}
                maxLength={16}
                onChange={(e) => setName(e.target.value)}
                className="h-11 min-w-0 flex-1 rounded-md border-2 border-black/10 px-3 font-extrabold focus:border-k-purple focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setName(randomNickname())}
                className="flex h-11 w-11 items-center justify-center rounded-md border-2 border-black/10 text-k-purple hover:bg-k-lilac"
                aria-label="Random nickname"
              >
                <Dices className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-6 gap-1.5 pb-1">
              {AVATARS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAvatar(a)}
                  aria-pressed={avatar === a}
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg",
                    avatar === a ? "bg-k-purple ring-4 ring-k-purple/20" : "bg-k-gray hover:bg-k-lilac"
                  )}
                >
                  {a}
                </button>
              ))}
            </div>
            <div className="mt-5">
              <SettingsPanel settings={settings} onChange={setSettings} mode={mode} variant="practice" />
            </div>
          </SetupCard>
          <Button variant="green" size="lg" className="w-full" onClick={start} disabled={!quiz || playable === 0}>
            <Play className="h-5 w-5" /> Start {MODE_META[mode].name}
          </Button>
        </div>
      </div>
    </SiteLayout>
  );
}
