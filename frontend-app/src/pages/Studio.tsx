import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ImagePlus,
  Plus,
  Play,
  Radio,
  Settings2,
  ToggleLeft,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { Button, CoverArt, Logo, MediaView, Modal, Shape, toast } from "@/components/ui";
import type { Difficulty, Question, QuestionType, Quiz } from "@/lib/types";
import { answerStyle, COVER_THEMES, isImageUrl, MEDIA_EMOJIS, SUBJECTS, TIME_LIMITS, uid } from "@/lib/meta";
import {
  cleanQuestion,
  downloadFile,
  fetchQuizById,
  getAuthUser,
  getDraft,
  getProfile,
  getQuiz,
  getUserQuizzes,
  initStore,
  newQuestion,
  newQuiz,
  questionIssues,
  questionsFromCsv,
  refreshQuizzes,
  saveQuiz,
  setDraft,
} from "@/lib/store";
import { getYoutubeEmbed, isVideoUrl } from "@/lib/meta";
import { navigate } from "@/lib/router";
import { sfx } from "@/lib/sound";

function padForEdit(q: Question): Question {
  if (q.type === "quiz" && q.options.length < 4) {
    return { ...q, options: [...q.options, ...Array(4 - q.options.length).fill("")] };
  }
  return { ...q, options: [...q.options], correct: [...q.correct], clues: [...q.clues] };
}

function loadInitial(editId: string | null): { quiz: Quiz; note?: string; isEdit: boolean } {
  if (editId) {
    const user = getAuthUser();
    const found = getQuiz(editId);
    if (found && !found.isSeed) {
      const isOwner = Boolean(!found.creatorId || (user && (found.creatorId === user.id || user.role === "admin")));
      if (isOwner) {
        return { quiz: { ...found, questions: found.questions.map(padForEdit) }, isEdit: true };
      }
      const now = Date.now();
      return {
        quiz: {
          ...structuredClone(found),
          id: uid("qz_"),
          isSeed: false,
          isPublished: true,
          author: getProfile().nickname,
          creatorId: user?.id || null,
          plays: 0,
          createdAt: now,
          updatedAt: now,
          questions: found.questions.map((q) => padForEdit({ ...q, id: uid("q_") })),
        },
        note: "Editing your own copy of a community quiz",
        isEdit: false,
      };
    }
    if (found?.isSeed) {
      const now = Date.now();
      return {
        quiz: {
          ...structuredClone(found),
          id: uid("qz_"),
          isSeed: false,
          isPublished: true,
          author: getProfile().nickname,
          plays: 0,
          createdAt: now,
          updatedAt: now,
          questions: found.questions.map((q) => padForEdit({ ...q, id: uid("q_") })),
        },
        note: "Editing your own copy of a starter quiz",
        isEdit: false,
      };
    }
    // Preserve server quiz ID while async fetch completes so edits never silently create a duplicate
    if (!editId.startsWith("seed-")) {
      const placeholder = newQuiz();
      return { quiz: { ...placeholder, id: editId }, isEdit: true };
    }
  }
  const draft = getDraft();
  if (draft && (draft.title || draft.questions.some((q) => q.text))) {
    return { quiz: { ...draft, questions: draft.questions.map(padForEdit) }, note: "Unsaved draft restored", isEdit: false };
  }
  return { quiz: newQuiz(), isEdit: false };
}

export default function Studio({ params }: { params: URLSearchParams }) {
  const [init] = useState(() => loadInitial(params.get("id")));
  const [quiz, setQuiz] = useState<Quiz>(init.quiz);
  const [isEdit, setIsEdit] = useState(init.isEdit);
  const [active, setActive] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(!init.quiz.title && !init.note);
  const [csvOpen, setCsvOpen] = useState(false);
  const [qbankOpen, setQbankOpen] = useState(false);
  const [qbankSearch, setQbankSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [saved, setSaved] = useState<Quiz | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const editParam = params.get("id");
  useEffect(() => {
    let alive = true;
    (async () => {
      await initStore();
      if (!alive || !getAuthUser()) return;
      await refreshQuizzes().catch(() => {});
      if (alive && editParam) {
        const currentUser = getAuthUser();
        const found = await fetchQuizById(editParam).catch(() => undefined);
        if (alive && found && !found.isSeed) {
          const isOwner = Boolean(!found.creatorId || (currentUser && (found.creatorId === currentUser.id || currentUser.role === "admin")));
          if (isOwner) {
            setQuiz({ ...found, questions: found.questions.map(padForEdit) });
            setActive(0);
            setIsEdit(true);
            setSettingsOpen(false);
          } else {
            const now = Date.now();
            setQuiz({
              ...structuredClone(found),
              id: uid("qz_"),
              isSeed: false,
              isPublished: true,
              author: getProfile().nickname,
              creatorId: currentUser?.id || null,
              plays: 0,
              createdAt: now,
              updatedAt: now,
              questions: found.questions.map((q) => padForEdit({ ...q, id: uid("q_") })),
            });
            setActive(0);
            setIsEdit(false);
            setSettingsOpen(false);
            toast("Editing your own copy of a community quiz");
          }
        }
      }
    })();
    return () => { alive = false; };
  }, [editParam]);

  const q = quiz.questions[Math.min(active, quiz.questions.length - 1)];
  const activeIdx = Math.min(active, quiz.questions.length - 1);

  useEffect(() => {
    if (init.note) toast(init.note);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* autosave drafts for brand-new quizzes */
  useEffect(() => {
    if (!isEdit && dirty) setDraft(quiz);
  }, [quiz, isEdit, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<Quiz>) => {
    setQuiz((z) => ({ ...z, ...patch }));
    setDirty(true);
  };
  const updateQ = (idx: number, patch: Partial<Question>) => {
    setQuiz((z) => ({ ...z, questions: z.questions.map((x, i) => (i === idx ? { ...x, ...patch } : x)) }));
    setDirty(true);
  };
  const addQuestion = (type: QuestionType) => {
    setQuiz((z) => ({ ...z, questions: [...z.questions, newQuestion(type)] }));
    setActive(quiz.questions.length);
    setDirty(true);
  };
  const duplicateQ = (idx: number) => {
    setQuiz((z) => {
      const copy = { ...structuredClone(z.questions[idx]), id: uid("q_") };
      const list = [...z.questions];
      list.splice(idx + 1, 0, copy);
      return { ...z, questions: list };
    });
    setActive(idx + 1);
    setDirty(true);
  };
  const deleteQ = (idx: number) => {
    setQuiz((z) => {
      if (z.questions.length === 1) return { ...z, questions: [newQuestion()] };
      return { ...z, questions: z.questions.filter((_, i) => i !== idx) };
    });
    setActive((a) => Math.max(0, a > idx ? a - 1 : Math.min(a, quiz.questions.length - 2)));
    setDirty(true);
  };
  const moveQ = (from: number, to: number) => {
    if (from === to) return;
    setQuiz((z) => {
      const list = [...z.questions];
      const [item] = list.splice(from, 1);
      list.splice(to, 0, item);
      return { ...z, questions: list };
    });
    setActive(to);
    setDirty(true);
  };

  const changeType = (type: QuestionType) => {
    if (type === q.type) return;
    if (type === "truefalse") updateQ(activeIdx, { type, options: ["True", "False"], correct: [0], timeLimit: q.timeLimit });
    else if (type === "type_answer") updateQ(activeIdx, { type, options: [], acceptedAnswers: q.acceptedAnswers || [], correct: [0] });
    else if (type === "slider") updateQ(activeIdx, { type, options: [], sliderMin: 0, sliderMax: 100, sliderCorrect: 50, sliderTolerance: 5, correct: [0] });
    else if (type === "word_cloud") updateQ(activeIdx, { type, options: [], correct: [0] });
    else if (type === "poll" || type === "ordering") updateQ(activeIdx, { type, options: q.options.length >= 2 ? q.options : ["", "", "", ""], correct: [0] });
    else updateQ(activeIdx, { type, options: q.options.length >= 2 ? q.options : ["", "", "", ""], correct: [] });
  };

  const toggleCorrect = (i: number) => {
    if (q.type === "truefalse") updateQ(activeIdx, { correct: [i] });
    else updateQ(activeIdx, { correct: q.correct.includes(i) ? q.correct.filter((c) => c !== i) : [...q.correct, i].sort() });
  };

  const problems = quiz.questions.map((x, i) => ({ i, issues: questionIssues(x) })).filter((x) => x.issues.length);

  const save = async () => {
    if (!getAuthUser()) {
      setDraft(quiz);
      toast("Sign in to save your quiz to the cloud.", "error");
      navigate("/login?next=/create");
      return;
    }
    if (quiz.title.trim().length < 2) {
      setSettingsOpen(true);
      toast("Please enter a quiz title (at least 2 characters).", "error");
      return;
    }
    if (problems.length) {
      setIssuesOpen(true);
      sfx.wrong();
      return;
    }
    setSaving(true);
    const res = await saveQuiz({ ...quiz, title: quiz.title.trim(), questions: quiz.questions.map(cleanQuestion) });
    setSaving(false);
    if (!res.ok || !res.quiz) {
      toast(res.error || "Could not save quiz.", "error");
      sfx.wrong();
      return;
    }
    setDraft(null);
    setDirty(false);
    setIsEdit(true);
    setQuiz({ ...res.quiz, questions: res.quiz.questions.map(padForEdit) });
    setSaved(res.quiz);
    sfx.correct();
    toast("Quiz saved!", "success");
    setTimeout(() => navigate("/library"), 700);
  };

  const exit = () => (dirty ? setExitOpen(true) : navigate("/library"));

  return (
    <div className="flex h-[100dvh] flex-col bg-k-gray text-k-ink">
      {/* top bar */}
      <header className="z-20 flex h-14 shrink-0 items-center gap-2 border-b border-black/10 bg-white px-2 shadow-sm sm:gap-3 sm:px-4">
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }} aria-label="Home" className="shrink-0">
          <Logo className="text-2xl" />
        </a>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex h-10 min-w-0 max-w-md flex-1 items-center gap-2 rounded-md border-2 border-black/10 px-3 text-left font-bold hover:border-k-purple/40"
        >
          <span className={cn("truncate", !quiz.title && "text-k-ink/40")}>{quiz.title || "Enter quiz title…"}</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded bg-k-gray px-2 py-0.5 text-xs font-extrabold">
            <Settings2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Settings</span>
          </span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button variant="lilac" size="sm" onClick={() => setQbankOpen(true)} title="Reuse saved questions">
            <span className="hidden md:inline">Bank</span>
            <span className="md:hidden">Q+</span>
          </Button>
          <Button variant="lilac" size="sm" onClick={() => setCsvOpen(true)} title="Import questions from CSV">
            <Upload className="h-4 w-4" /> <span className="hidden md:inline">Import</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={exit}>
            Exit
          </Button>
          <Button variant="green" size="sm" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* slides */}
        <aside className="hidden w-56 shrink-0 flex-col border-r border-black/10 bg-white md:flex">
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {quiz.questions.map((x, i) => (
              <SlideThumb
                key={x.id}
                q={x}
                index={i}
                active={i === activeIdx}
                onSelect={() => setActive(i)}
                onDuplicate={() => duplicateQ(i)}
                onDelete={() => deleteQ(i)}
                onDragStart={() => setDragIdx(i)}
                onDrop={() => {
                  if (dragIdx !== null) moveQ(dragIdx, i);
                  setDragIdx(null);
                }}
              />
            ))}
          </div>
          <div className="space-y-2 border-t border-black/10 p-3">
            <Button variant="blue" className="w-full" onClick={() => addQuestion("quiz")}>
              <Plus className="h-4 w-4" /> Add question
            </Button>
            <Button variant="lilac" size="sm" className="w-full" onClick={() => addQuestion("truefalse")}>
              <ToggleLeft className="h-4 w-4" /> Add true / false
            </Button>
          </div>
        </aside>

        {/* canvas */}
        <main className="studio-canvas min-w-0 flex-1 overflow-y-auto">
          {/* mobile slides strip */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-black/10 bg-white p-2 md:hidden">
            {quiz.questions.map((x, i) => (
              <button
                key={x.id}
                type="button"
                onClick={() => setActive(i)}
                className={cn(
                  "relative flex h-12 min-w-12 shrink-0 items-center justify-center rounded-md border-2 px-3 text-sm font-black",
                  i === activeIdx ? "border-k-blue bg-blue-50 text-k-blue" : "border-black/10 bg-k-gray"
                )}
              >
                {i + 1}
                {questionIssues(x).length > 0 && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-k-red" />}
              </button>
            ))}
            <button
              type="button"
              onClick={() => addQuestion("quiz")}
              className="flex h-12 shrink-0 items-center gap-1 rounded-md bg-k-blue px-3 text-sm font-black text-white"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>

          <div className="mx-auto max-w-4xl space-y-4 p-3 sm:p-6">
            <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-k-ink/50">
              <span>
                Question {activeIdx + 1} of {quiz.questions.length} · {q.type === "truefalse" ? "True or false" : "Quiz"}
              </span>
              <span>{q.text.length}/160</span>
            </div>
            <textarea
              value={q.text}
              onChange={(e) => updateQ(activeIdx, { text: e.target.value.slice(0, 160) })}
              placeholder="Start typing your question"
              rows={2}
              aria-label="Question text"
              className="block w-full resize-none rounded-md bg-white px-4 py-5 text-center text-xl font-extrabold card-shadow placeholder:text-k-ink/35 focus:outline-none focus:ring-4 focus:ring-k-purple/20 sm:text-2xl"
            />

            <div className="relative mx-auto flex h-48 max-w-md items-center justify-center overflow-hidden rounded-md border-2 border-dashed border-black/15 bg-white/70 sm:h-56">
              {q.media ? (
                <>
                  <MediaView media={q.media} className="max-h-full" emojiClass="text-8xl" />
                  <div className="absolute right-2 top-2 flex gap-1">
                    <button
                      type="button"
                      onClick={() => setMediaOpen(true)}
                      className="rounded bg-white px-2 py-1 text-xs font-extrabold shadow hover:bg-k-gray"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => updateQ(activeIdx, { media: "" })}
                      className="rounded bg-white p-1 shadow hover:bg-k-gray"
                      aria-label="Remove media"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </>
              ) : (
                <button type="button" onClick={() => setMediaOpen(true)} className="flex flex-col items-center gap-2 text-k-ink/60 hover:text-k-purple">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white shadow">
                    <ImagePlus className="h-7 w-7" />
                  </span>
                  <span className="text-sm font-extrabold">Add media</span>
                  <span className="text-xs font-semibold">Emoji or image URL</span>
                </button>
              )}
            </div>

            {(q.type === "quiz" || q.type === "truefalse" || q.type === "poll" || q.type === "ordering") && (
              <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
                {q.options.map((opt, i) => {
                  const st = answerStyle(i, q.type);
                  const filled = !!opt.trim();
                  const isCorrect = q.correct.includes(i);
                  return (
                    <div
                      key={i}
                      className={cn("flex min-h-[72px] items-center gap-2 rounded-md p-2 card-shadow transition-colors", filled ? `${st.bg} text-white` : "bg-white")}
                    >
                      <span className={cn("flex h-full min-h-[56px] w-11 shrink-0 items-center justify-center rounded", st.bg)}>
                        <Shape shape={st.shape} className="h-6 w-6 text-white" />
                      </span>
                      <input
                        value={opt}
                        readOnly={q.type === "truefalse"}
                        onChange={(e) => {
                          const options = [...q.options];
                          options[i] = e.target.value.slice(0, 75);
                          updateQ(activeIdx, { options });
                        }}
                        placeholder={q.type === "ordering" ? `Step ${i + 1} (in correct order)` : `Add answer ${i + 1}${i >= 2 ? " (optional)" : ""}`}
                        aria-label={`Answer ${i + 1}`}
                        className={cn(
                          "min-w-0 flex-1 bg-transparent text-base font-bold focus:outline-none sm:text-lg",
                          filled ? "placeholder:text-white/60" : "placeholder:text-k-ink/35"
                        )}
                      />
                      {(q.type === "quiz" || q.type === "truefalse") && (
                        <button
                          type="button"
                          onClick={() => toggleCorrect(i)}
                          disabled={!filled}
                          aria-label={isCorrect ? "Unmark correct answer" : "Mark as correct answer"}
                          aria-pressed={isCorrect}
                          title={filled ? "Mark as correct" : "Type an answer first"}
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-4 transition disabled:opacity-30",
                            isCorrect ? "border-white bg-k-correct text-white" : filled ? "border-white/90 text-transparent hover:text-white/70" : "border-black/15 text-transparent"
                          )}
                        >
                          <Check className="h-5 w-5" strokeWidth={4} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {q.type === "type_answer" && (
              <div className="space-y-2 rounded-lg bg-white p-5 card-shadow">
                <label className="block text-sm font-black">Accepted Answers (comma-separated)</label>
                <input
                  value={(q.acceptedAnswers || []).join(", ")}
                  onChange={(e) => updateQ(activeIdx, { acceptedAnswers: e.target.value.split(",").map((s) => s.trim()) })}
                  placeholder="e.g. Newton, N, newton"
                  className="h-11 w-full rounded-md border-2 border-black/10 px-3 font-bold focus:border-k-purple focus:outline-none"
                />
                <p className="text-xs font-semibold text-k-ink/55">Matching is case-insensitive and ignores extra spaces.</p>
              </div>
            )}
            {q.type === "slider" && (
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-white p-5 card-shadow sm:grid-cols-4">
                <div><label className="text-xs font-extrabold">Min</label><input type="number" value={q.sliderMin ?? 0} onChange={(e) => updateQ(activeIdx, { sliderMin: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border-2 border-black/10 px-2 font-bold" /></div>
                <div><label className="text-xs font-extrabold">Max</label><input type="number" value={q.sliderMax ?? 100} onChange={(e) => updateQ(activeIdx, { sliderMax: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border-2 border-black/10 px-2 font-bold" /></div>
                <div><label className="text-xs font-extrabold">Target</label><input type="number" value={q.sliderCorrect ?? 50} onChange={(e) => updateQ(activeIdx, { sliderCorrect: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-md border-2 border-black/10 px-2 font-bold" /></div>
                <div><label className="text-xs font-extrabold">Tolerance (±)</label><input type="number" min={0} value={q.sliderTolerance ?? 5} onChange={(e) => updateQ(activeIdx, { sliderTolerance: Math.max(0, Number(e.target.value)) })} className="mt-1 h-10 w-full rounded-md border-2 border-black/10 px-2 font-bold" /></div>
              </div>
            )}
            {q.type === "word_cloud" && (
              <div className="rounded-lg bg-k-lilac/60 p-5 text-center text-sm font-bold text-k-purple">
                Word Cloud — students type a short word or phrase. Responses appear grouped on reveal (no wrong answers).
              </div>
            )}
            {q.type === "quiz" && <p className="text-center text-xs font-semibold text-k-ink/50">Tip: you can mark more than one answer as correct.</p>}
            {q.type === "ordering" && <p className="text-center text-xs font-semibold text-k-ink/50">Enter items in the CORRECT order from 1st to last.</p>}

            {questionIssues(q).length > 0 && (q.text || q.options.some((o) => o.trim())) && (
              <div className="flex items-start gap-2 rounded-md bg-amber-50 p-3 text-sm font-bold text-amber-800 ring-1 ring-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {questionIssues(q).join(" · ")}
              </div>
            )}

            <div className="rounded-lg bg-white p-4 card-shadow lg:hidden">
              <QuestionProps q={q} onType={changeType} onPatch={(p) => updateQ(activeIdx, p)} onDuplicate={() => duplicateQ(activeIdx)} onDelete={() => deleteQ(activeIdx)} />
            </div>
          </div>
        </main>

        {/* properties */}
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-black/10 bg-white p-4 lg:block">
          <QuestionProps q={q} onType={changeType} onPatch={(p) => updateQ(activeIdx, p)} onDuplicate={() => duplicateQ(activeIdx)} onDelete={() => deleteQ(activeIdx)} />
        </aside>
      </div>

      {/* ------- modals ------- */}
      <SettingsModal open={settingsOpen} quiz={quiz} onClose={() => setSettingsOpen(false)} onChange={update} />

      <Modal open={mediaOpen} onClose={() => setMediaOpen(false)} title="Add media">
        <MediaPicker
          current={q.media}
          onPick={(m) => {
            updateQ(activeIdx, { media: m });
            setMediaOpen(false);
          }}
        />
      </Modal>

      <CsvModal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImport={(qs) => {
          setQuiz((z) => {
            const blankOnly = z.questions.length === 1 && !z.questions[0].text && !z.questions[0].options.some((o) => o.trim() && o !== "True" && o !== "False");
            return { ...z, questions: [...(blankOnly ? [] : z.questions), ...qs.map(padForEdit)] };
          });
          setDirty(true);
          toast(`Imported ${qs.length} question${qs.length === 1 ? "" : "s"}`, "success");
        }}
      />

      <Modal open={issuesOpen} onClose={() => setIssuesOpen(false)} title="Some questions need attention">
        <div className="space-y-2 p-5">
          {problems.map((p) => (
            <div key={p.i} className="flex items-center gap-3 rounded-md bg-k-gray p-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-k-red" />
              <div className="min-w-0 flex-1">
                <div className="font-extrabold">Question {p.i + 1}</div>
                <div className="text-sm font-semibold text-k-ink/60">{p.issues.join(" · ")}</div>
              </div>
              <Button
                size="sm"
                variant="blue"
                onClick={() => {
                  setActive(p.i);
                  setIssuesOpen(false);
                }}
              >
                Fix
              </Button>
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={!!saved} onClose={() => setSaved(null)} className="max-w-md">
        {saved && (
          <div className="text-center">
            <CoverArt cover={saved.cover} className="h-40 w-full" emojiClass="text-7xl" />
            <div className="p-6">
              <h2 className="text-2xl font-black">Your quiz is ready! 🎉</h2>
              <p className="mt-1 font-semibold text-k-ink/60">
                “{saved.title}” · {saved.questions.length} question{saved.questions.length === 1 ? "" : "s"}
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button variant="purple" href={`/host?quiz=${saved.id}`}>
                  <Radio className="h-4 w-4" /> Host live
                </Button>
                <Button variant="green" href={`/practice?quiz=${saved.id}`}>
                  <Play className="h-4 w-4" /> Practice
                </Button>
                <Button variant="lilac" href="/library">
                  My games
                </Button>
                <Button variant="ghost" onClick={() => setSaved(null)}>
                  Keep editing
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={qbankOpen} onClose={() => setQbankOpen(false)} title="Question Bank — Reuse Saved Questions" className="max-w-2xl">
        <div className="space-y-3 p-5">
          <input
            value={qbankSearch}
            onChange={(e) => setQbankSearch(e.target.value)}
            placeholder="Search saved questions…"
            className="h-10 w-full rounded-md border-2 border-black/10 px-3 text-sm font-bold focus:border-k-purple focus:outline-none"
          />
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {getUserQuizzes().flatMap((qz) => qz.questions.map((qq) => ({ quizTitle: qz.title, q: qq })))
              .filter((it) => !qbankSearch.trim() || `${it.quizTitle} ${it.q.text}`.toLowerCase().includes(qbankSearch.toLowerCase()))
              .slice(0, 50)
              .map((it, i) => (
                <div key={`${it.q.id}-${i}`} className="flex items-center justify-between gap-3 rounded-md bg-k-gray p-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-black uppercase text-k-purple">{it.quizTitle} · {it.q.type}</div>
                    <div className="truncate font-bold">{it.q.text}</div>
                  </div>
                  <Button size="sm" variant="green" onClick={() => {
                    setQuiz((z) => ({ ...z, questions: [...z.questions, padForEdit({ ...structuredClone(it.q), id: uid("q_") })] }));
                    setActive(quiz.questions.length);
                    setDirty(true);
                    setQbankOpen(false);
                    toast("Question added!", "success");
                  }}>+ Add</Button>
                </div>
              ))}
            {getUserQuizzes().length === 0 && (
              <p className="py-8 text-center text-sm font-bold text-k-ink/55">Save a quiz first to reuse its questions here.</p>
            )}
          </div>
        </div>
      </Modal>

      <Modal open={exitOpen} onClose={() => setExitOpen(false)} className="max-w-sm">
        <div className="p-6 text-center">
          <h2 className="text-xl font-black">Leave without saving?</h2>
          <p className="mt-2 text-sm font-semibold text-k-ink/60">
            {isEdit ? "Your recent changes will be lost." : "Your draft stays on this device so you can come back to it later."}
          </p>
          <div className="mt-5 grid gap-2">
            <Button
              variant="green"
              onClick={() => {
                setExitOpen(false);
                save();
              }}
            >
              Save
            </Button>
            <Button
              variant="red"
              onClick={() => {
                setDirty(false);
                navigate("/library");
              }}
            >
              Leave
            </Button>
            <Button variant="ghost" onClick={() => setExitOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- pieces ---------------- */

function SlideThumb({
  q,
  index,
  active,
  onSelect,
  onDuplicate,
  onDelete,
  onDragStart,
  onDrop,
}: {
  q: Question;
  index: number;
  active: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDrop: () => void;
}) {
  const issues = questionIssues(q);
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      className="group relative"
    >
      <div className="mb-1 flex items-center justify-between text-xs font-extrabold text-k-ink/60">
        <span>
          {index + 1} {q.type === "truefalse" ? "True/False" : "Quiz"}
        </span>
        <span className="hidden gap-0.5 group-hover:flex">
          <button type="button" onClick={onDuplicate} className="rounded p-0.5 hover:bg-k-gray" aria-label="Duplicate question" title="Duplicate">
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onDelete} className="rounded p-0.5 hover:bg-red-50 hover:text-k-red" aria-label="Delete question" title="Delete">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "relative w-full cursor-grab rounded-md border-2 p-2 active:cursor-grabbing",
          active ? "border-k-blue bg-blue-50" : "border-transparent bg-k-gray hover:border-black/10"
        )}
      >
        <div className="truncate text-center text-[11px] font-bold">{q.text || "Question"}</div>
        <div className="mx-auto my-1.5 flex h-8 w-12 items-center justify-center overflow-hidden rounded bg-white text-lg">
          {q.media ? isImageUrl(q.media) ? <img src={q.media} alt="" className="h-full w-full object-cover" /> : q.media : <ImagePlus className="h-4 w-4 text-k-ink/25" />}
        </div>
        <div className="grid grid-cols-2 gap-0.5">
          {q.options.map((o, i) => (
            <span
              key={i}
              className={cn("flex h-2.5 items-center justify-end rounded-sm pr-0.5", o.trim() ? answerStyle(i, q.type).bg : "bg-black/10")}
            >
              {q.correct.includes(i) && o.trim() && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
          ))}
        </div>
        {issues.length > 0 && (q.text || q.options.some((o) => o.trim() && o !== "True" && o !== "False")) && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-k-red text-white" title={issues.join(", ")}>
            <AlertTriangle className="h-3 w-3" />
          </span>
        )}
      </button>
    </div>
  );
}

function QuestionProps({
  q,
  onType,
  onPatch,
  onDuplicate,
  onDelete,
}: {
  q: Question;
  onType: (t: QuestionType) => void;
  onPatch: (p: Partial<Question>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const field = "mt-1.5 h-11 w-full rounded-md border-2 border-black/10 bg-white px-3 text-sm font-bold focus:border-k-purple focus:outline-none";
  return (
    <div className="space-y-5">
      <div>
        <label className="text-sm font-extrabold">Question type</label>
        <select value={q.type} onChange={(e) => onType(e.target.value as QuestionType)} className={field}>
          <option value="quiz">Quiz (2–4 answers)</option>
          <option value="truefalse">True or false</option>
          <option value="poll">Poll (survey)</option>
          <option value="type_answer">Type the answer</option>
          <option value="slider">Slider (number guess)</option>
          <option value="ordering">Ordering / Puzzle</option>
          <option value="word_cloud">Word Cloud</option>
        </select>
      </div>
      <div>
        <label className="text-sm font-extrabold">Answer explanation</label>
        <p className="text-xs font-semibold text-k-ink/50">Shown to students after the answer is revealed.</p>
        <textarea
          value={q.explanation || ""}
          onChange={(e) => onPatch({ explanation: e.target.value.slice(0, 1000) })}
          rows={2}
          placeholder="Explain why this answer is correct…"
          className="mt-1.5 w-full rounded-md border-2 border-black/10 p-2.5 text-sm font-semibold focus:border-k-purple focus:outline-none"
        />
      </div>
      <div>
        <label className="text-sm font-extrabold">Time limit</label>
        <select value={q.timeLimit} onChange={(e) => onPatch({ timeLimit: Number(e.target.value) })} className={field}>
          {TIME_LIMITS.map((t) => (
            <option key={t} value={t}>
              {t} seconds
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="text-sm font-extrabold">Points</label>
        <select value={q.points} onChange={(e) => onPatch({ points: e.target.value as Question["points"] })} className={field}>
          <option value="standard">Standard</option>
          <option value="double">Double points</option>
          <option value="none">No points</option>
        </select>
      </div>
      <div>
        <label className="text-sm font-extrabold">Mystery Quest clues</label>
        <p className="text-xs font-semibold text-k-ink/50">Revealed one at a time in Mystery Quest (−35 pts each). Leave blank to auto-generate.</p>
        <div className="mt-2 space-y-1.5">
          {[0, 1, 2].map((i) => (
            <input
              key={i}
              value={q.clues[i] || ""}
              onChange={(e) => {
                const clues = [...q.clues];
                while (clues.length < i) clues.push("");
                clues[i] = e.target.value.slice(0, 120);
                onPatch({ clues });
              }}
              placeholder={`Clue ${i + 1} (optional)`}
              className="h-10 w-full rounded-md border-2 border-black/10 px-3 text-sm font-semibold focus:border-k-purple focus:outline-none"
            />
          ))}
        </div>
      </div>
      <div className="flex gap-2 border-t border-black/10 pt-4">
        <Button variant="lilac" size="sm" className="flex-1" onClick={onDuplicate}>
          <Copy className="h-4 w-4" /> Duplicate
        </Button>
        <Button variant="lilac" size="sm" className="flex-1 !text-k-red" onClick={onDelete}>
          <Trash2 className="h-4 w-4" /> Delete
        </Button>
      </div>
    </div>
  );
}

function SettingsModal({ open, quiz, onClose, onChange }: { open: boolean; quiz: Quiz; onClose: () => void; onChange: (p: Partial<Quiz>) => void }) {
  const field = "mt-1.5 w-full rounded-md border-2 border-black/10 px-3 font-bold focus:border-k-purple focus:outline-none";
  return (
    <Modal open={open} onClose={onClose} title="Quiz settings" className="max-w-2xl">
      <div className="grid gap-5 p-5 sm:grid-cols-[1fr_220px]">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-extrabold">
              Title <span className="text-k-red">*</span>
            </label>
            <input
              value={quiz.title}
              onChange={(e) => onChange({ title: e.target.value.slice(0, 80) })}
              placeholder="e.g. Friday Night Trivia"
              autoFocus
              className={cn(field, "h-11")}
            />
          </div>
          <div>
            <label className="text-sm font-extrabold">Description</label>
            <textarea
              value={quiz.description}
              onChange={(e) => onChange({ description: e.target.value.slice(0, 240) })}
              rows={3}
              placeholder="What's this quiz about?"
              className={cn(field, "resize-none py-2")}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-extrabold">Subject</label>
              <select value={quiz.subject} onChange={(e) => onChange({ subject: e.target.value })} className={cn(field, "h-11 bg-white")}>
                {SUBJECTS.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-sm font-extrabold">Difficulty</label>
              <select value={quiz.difficulty} onChange={(e) => onChange({ difficulty: e.target.value as Difficulty })} className={cn(field, "h-11 bg-white")}>
                {(["Easy", "Medium", "Hard"] as Difficulty[]).map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-md border-2 border-black/10 bg-k-gray/60 px-3 py-2.5">
            <span>
              <span className="block text-sm font-extrabold">Public on Discover</span>
              <span className="block text-xs font-semibold text-k-ink/60">
                {quiz.isPublished !== false ? "Anyone can browse, preview, and practice this quiz." : "Private — only you can view and edit this quiz."}
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={quiz.isPublished !== false}
              onClick={() => onChange({ isPublished: quiz.isPublished === false })}
              className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", quiz.isPublished !== false ? "bg-k-green" : "bg-black/20")}
            >
              <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", quiz.isPublished !== false ? "left-[22px]" : "left-0.5")} />
            </button>
          </label>
        </div>
        <div>
          <label className="text-sm font-extrabold">Cover</label>
          <CoverArt cover={quiz.cover} className="mt-1.5 aspect-[16/10] w-full rounded-md" emojiClass="text-6xl" />
          <div className="mt-2 grid grid-cols-8 gap-1">
            {COVER_THEMES.map((bg, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onChange({ cover: { ...quiz.cover, theme: i } })}
                className={cn("aspect-square rounded-full", quiz.cover.theme === i && "ring-2 ring-k-ink ring-offset-2")}
                style={{ background: bg }}
                aria-label={`Cover color ${i + 1}`}
              />
            ))}
          </div>
          <div className="mt-2 grid max-h-28 grid-cols-8 gap-0.5 overflow-y-auto rounded-md bg-k-gray p-1">
            {MEDIA_EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => onChange({ cover: { ...quiz.cover, emoji: e, imageUrl: undefined }, coverUrl: "" })}
                className={cn("rounded text-lg hover:bg-white", quiz.cover.emoji === e && !quiz.cover.imageUrl && "bg-white ring-2 ring-k-purple")}
              >
                {e}
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-1.5">
            <label className="block text-xs font-extrabold uppercase text-k-ink/60">Cover image (optional)</label>
            <input
              value={quiz.coverUrl || quiz.cover.imageUrl || ""}
              onChange={(e) => onChange({ coverUrl: e.target.value, cover: { ...quiz.cover, imageUrl: e.target.value || undefined } })}
              placeholder="https://…/cover.jpg"
              className="h-9 w-full rounded-md border-2 border-black/10 px-2.5 text-xs font-semibold focus:border-k-purple focus:outline-none"
            />
            <label className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-black/15 bg-k-gray text-xs font-bold hover:bg-k-lilac">
              <Upload className="h-3.5 w-3.5" /> Upload Cover Image
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    const dataUrl = String(reader.result || "");
                    onChange({ coverUrl: dataUrl, cover: { ...quiz.cover, imageUrl: dataUrl } });
                    toast("Cover image attached!", "success");
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
        </div>
      </div>
      <div className="flex justify-end border-t border-black/10 p-4">
        <Button
          variant="green"
          onClick={() => {
            if (!quiz.title.trim()) {
              toast("Please enter a quiz title first.", "error");
              return;
            }
            onClose();
          }}
        >
          Done
        </Button>
      </div>
    </Modal>
  );
}

function MediaPicker({ current, onPick }: { current?: string; onPick: (m: string) => void }) {
  const [url, setUrl] = useState(current && (isImageUrl(current) || isVideoUrl(current)) ? current : "");
  const [imgErr, setImgErr] = useState(false);
  const validUrl = isImageUrl(url) || isVideoUrl(url);
  return (
    <div className="space-y-4 p-5">
      <div>
        <div className="text-sm font-extrabold">Upload an image file</div>
        <label className="mt-2 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-k-purple/40 bg-k-lilac/40 text-sm font-bold text-k-purple hover:bg-k-lilac">
          <Upload className="h-4 w-4" /> Choose image from device
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 1_000_000) {
                toast("Please pick an image under 1 MB.", "error");
                return;
              }
              const reader = new FileReader();
              reader.onload = () => onPick(String(reader.result || ""));
              reader.readAsDataURL(file);
            }}
          />
        </label>
      </div>
      <div>
        <div className="text-sm font-extrabold">…or paste an image or video URL (YouTube / MP4)</div>
        <div className="mt-2 flex gap-2">
          <input
            value={url}
            onChange={(e) => { setUrl(e.target.value); setImgErr(false); }}
            placeholder="https://…/image.jpg or YouTube link"
            className="h-11 min-w-0 flex-1 rounded-md border-2 border-black/10 px-3 text-sm font-semibold focus:border-k-purple focus:outline-none"
          />
          <Button variant="blue" onClick={() => validUrl && onPick(url.trim())} disabled={!validUrl || (!isVideoUrl(url) && imgErr)}>
            Use
          </Button>
        </div>
        {url.trim() && isImageUrl(url) && (
          <div className="mt-2 text-center">
            {!imgErr ? (
              <img src={url.trim()} alt="Preview" onError={() => setImgErr(true)} onLoad={() => setImgErr(false)} className="mx-auto max-h-36 rounded-md object-contain shadow" />
            ) : (
              <div id="media-error" role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-bold text-k-red">
                Could not load this image URL — check the link or upload an image file.
              </div>
            )}
          </div>
        )}
        {url.trim() && isVideoUrl(url) && (
          <div className="mt-2">
            {getYoutubeEmbed(url) ? (
              <iframe src={getYoutubeEmbed(url)!} title="Video preview" className="mx-auto aspect-video w-full max-w-sm rounded-md border-0" />
            ) : (
              <video src={url.trim()} controls className="mx-auto max-h-36 rounded-md bg-black" />
            )}
          </div>
        )}
      </div>
      <div>
        <div className="text-sm font-extrabold">…or pick an emoji</div>
        <div className="mt-2 grid grid-cols-8 gap-1 sm:grid-cols-12">
          {MEDIA_EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => onPick(e)}
              className={cn("aspect-square rounded-md text-2xl hover:bg-k-lilac", current === e && "bg-k-lilac ring-2 ring-k-purple")}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const CSV_SAMPLE = `prompt,option1,option2,option3,option4,correctIndex,correctIndices,mediaUrl,explanation,hints,timeLimit
"Which two planets have rings?","Mars","Saturn","Uranus","Venus",1,"1;2","","Saturn and Uranus both have planetary ring systems.","Look past Mars",20
"The Earth orbits the Sun.","True","False","","",0,"0","","Earth orbits the Sun once every 365.25 days.","",10`;

function CsvModal({ open, onClose, onImport }: { open: boolean; onClose: () => void; onImport: (qs: Question[]) => void }) {
  const [text, setText] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Import questions from CSV" className="max-w-2xl">
      <div className="space-y-3 p-5">
        <p className="text-sm font-semibold text-k-ink/70">
          Upload a CSV file or paste rows with <code className="rounded bg-k-gray px-1 text-xs">prompt, option1..4, correctIndex, correctIndices, mediaUrl, explanation, hints, timeLimit</code>
        </p>
        <div className="flex flex-wrap gap-2">
          <label className="btn-3d inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-k-purple px-3 text-xs font-bold text-white">
            <Upload className="h-4 w-4" /> Upload CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setText(await file.text());
              }}
            />
          </label>
          <Button variant="lilac" size="sm" onClick={() => downloadFile("andzee-template.csv", CSV_SAMPLE, "text/csv;charset=utf-8")}>
            Download template CSV
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setText(CSV_SAMPLE)}>
            Load example
          </Button>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          placeholder={CSV_SAMPLE}
          className="w-full rounded-md border-2 border-black/10 p-3 font-mono text-xs focus:border-k-purple focus:outline-none"
        />
        <div className="flex justify-end">
          <Button
            variant="green"
            onClick={() => {
              const qs = questionsFromCsv(text);
              if (qs.length) {
                onImport(qs);
                setText("");
                onClose();
              } else {
                toast("No valid questions found in CSV.", "error");
              }
            }}
            disabled={!text.trim()}
          >
            <Upload className="h-4 w-4" /> Import
          </Button>
        </div>
      </div>
    </Modal>
  );
}
