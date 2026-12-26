import { useState } from "react";
import { Check, Copy, Download, Pencil, Play, Radio, X } from "lucide-react";
import { cn } from "@/utils/cn";
import { Button, CoverArt, Modal, Shape, toast } from "./ui";
import type { Quiz } from "@/lib/types";
import { answerStyle, isImageUrl } from "@/lib/meta";
import { downloadFile, duplicateQuiz, getAuthUser, quizToCsv } from "@/lib/store";
import { navigate } from "@/lib/router";

export function compactNumber(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
}

export function DifficultyPill({ d }: { d: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
        d === "Easy" && "bg-green-100 text-k-green",
        d === "Medium" && "bg-amber-100 text-amber-700",
        d === "Hard" && "bg-red-100 text-k-red"
      )}
    >
      {d}
    </span>
  );
}

export function QuizCard({ quiz, onClick, className }: { quiz: Quiz; onClick: () => void; className?: string }) {
  const user = getAuthUser();
  const isOwner = Boolean(!quiz.isSeed && user && (quiz.creatorId === user.id || user.role === "admin"));
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex flex-col overflow-hidden rounded-lg bg-white text-left card-shadow transition duration-200 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-4 focus-visible:outline-k-purple",
        className
      )}
    >
      <div className="relative">
        <CoverArt cover={quiz.cover} className="aspect-[16/9] w-full" emojiClass="text-6xl transition-transform duration-300 group-hover:scale-110" />
        <span className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 text-xs font-bold text-white">{quiz.questions.length} Qs</span>
        {isOwner && (
          <span className="absolute left-2 top-2 rounded bg-white px-2 py-0.5 text-[11px] font-extrabold text-k-purple shadow">Yours</span>
        )}
        {!quiz.isSeed && !isOwner && (
          <span className="absolute left-2 top-2 rounded bg-k-blue px-2 py-0.5 text-[11px] font-extrabold text-white shadow">Community</span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        <div className="mb-1 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
          {quiz.subject} <DifficultyPill d={quiz.difficulty} />
        </div>
        <h3 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-k-ink">{quiz.title || "Untitled quiz"}</h3>
        <div className="mt-auto flex items-center justify-between pt-3 text-xs font-bold text-k-ink/60">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-k-purple text-[10px] font-black text-white">
              {(quiz.author || "A").charAt(0).toUpperCase()}
            </span>
            <span className="truncate">{quiz.author}</span>
          </span>
          <span className="shrink-0">{quiz.isSeed ? "Example" : `${compactNumber(quiz.plays)} ${quiz.plays === 1 ? "play" : "plays"}`}</span>
        </div>
      </div>
    </button>
  );
}

export function QuizDetailsModal({ quiz, onClose }: { quiz: Quiz | null; onClose: () => void }) {
  const [showAnswers, setShowAnswers] = useState(false);
  if (!quiz) return null;
  const user = getAuthUser();
  const isOwner = Boolean(!quiz.isSeed && user && (quiz.creatorId === user.id || user.role === "admin"));
  const canHostDirectly = Boolean(quiz.isSeed || isOwner);

  const duplicate = async (goHost = false) => {
    const copy = await duplicateQuiz(quiz.id);
    if (copy) {
      toast(goHost ? "Copied to My Games — ready to host!" : "Copied to My Games, opening the Studio…", "success");
      onClose();
      navigate(goHost ? `/host?quiz=${copy.id}` : `/create?id=${copy.id}`);
    } else {
      toast("Sign in first to duplicate quizzes to your library.", "error");
      onClose();
      navigate("/login?next=/discover");
    }
  };

  return (
    <Modal open={!!quiz} onClose={onClose} className="max-w-3xl" title={undefined}>
      <button
        onClick={onClose}
        className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-1.5 text-k-ink shadow hover:bg-white"
        aria-label="Close"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="grid sm:grid-cols-[260px_1fr]">
        <CoverArt cover={quiz.cover} className="h-44 sm:h-full sm:min-h-[260px]" emojiClass="text-8xl" />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
            {quiz.subject} <DifficultyPill d={quiz.difficulty} />
          </div>
          <h2 className="mt-1 pr-8 text-2xl font-black leading-tight">{quiz.title || "Untitled quiz"}</h2>
          {quiz.description && <p className="mt-2 text-sm font-semibold text-k-ink/70">{quiz.description}</p>}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold text-k-ink/60">
            <span>{quiz.questions.length} {quiz.questions.length === 1 ? "question" : "questions"}</span>
            <span>{quiz.isSeed ? "Example deck" : `${compactNumber(quiz.plays)} ${quiz.plays === 1 ? "play" : "plays"}`}</span>
            <span>by {quiz.author}</span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            {canHostDirectly ? (
              <Button variant="purple" href={`/host?quiz=${quiz.id}`}>
                <Radio className="h-4 w-4" /> Host live
              </Button>
            ) : (
              <Button variant="purple" onClick={() => void duplicate(true)}>
                <Radio className="h-4 w-4" /> Host copy
              </Button>
            )}
            <Button variant="green" href={`/practice?quiz=${quiz.id}`}>
              <Play className="h-4 w-4" /> Solo practice
            </Button>
            {isOwner ? (
              <Button variant="lilac" href={`/create?id=${quiz.id}`}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            ) : (
              <Button variant="lilac" onClick={() => void duplicate(false)}>
                <Copy className="h-4 w-4" /> Duplicate
              </Button>
            )}
            <Button
              variant="lilac"
              onClick={() => downloadFile(`${(quiz.title || "quiz").replace(/[^\w-]+/g, "_")}.csv`, quizToCsv(quiz), "text/csv")}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Button
              variant="ghost"
              className="col-span-2 border border-black/10"
              onClick={() => {
                const url = `${window.location.origin}/host?quiz=${encodeURIComponent(quiz.id)}`;
                navigator.clipboard?.writeText(url).catch(() => {});
                toast("Shareable quiz link copied!", "success");
              }}
            >
              <Copy className="h-4 w-4" /> Copy share link
            </Button>
          </div>
        </div>
      </div>
      <div className="border-t border-black/10 p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black">Questions ({quiz.questions.length})</h3>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-k-ink/70">
            Show answers
            <button
              type="button"
              role="switch"
              aria-checked={showAnswers}
              onClick={() => setShowAnswers((v) => !v)}
              className={cn("relative h-6 w-11 rounded-full transition-colors", showAnswers ? "bg-k-green" : "bg-black/20")}
            >
              <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", showAnswers ? "left-[22px]" : "left-0.5")} />
            </button>
          </label>
        </div>
        <ol className="mt-3 space-y-2">
          {quiz.questions.map((q, i) => (
            <li key={q.id} className="overflow-hidden rounded-md border border-black/10">
              <div className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-k-ink/45">
                    {i + 1} · {q.type === "truefalse" ? "True or false" : "Quiz"}
                    {q.points === "double" && " · 2x points"}
                  </div>
                  <div className="font-bold">{q.text}</div>
                </div>
                {q.media && !isImageUrl(q.media) && <span className="text-3xl">{q.media}</span>}
                {q.media && isImageUrl(q.media) && <img src={q.media} alt="" className="h-12 w-16 rounded object-cover" />}
                <span className="shrink-0 rounded bg-k-gray px-2 py-1 text-xs font-extrabold">{q.timeLimit}s</span>
              </div>
              {showAnswers && (
                <div className="grid grid-cols-1 gap-1.5 px-3 pb-3 sm:grid-cols-2">
                  {q.options.map((o, oi) => {
                    const st = answerStyle(oi, q.type);
                    const ok = q.correct.includes(oi);
                    return (
                      <div key={oi} className={cn("flex items-center gap-2 rounded px-2.5 py-1.5 text-sm font-bold text-white", st.bg, !ok && "opacity-60")}>
                        <Shape shape={st.shape} className="h-4 w-4 shrink-0" />
                        <span className="flex-1">{o}</span>
                        {ok && <Check className="h-4 w-4" strokeWidth={4} />}
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}
