import { useEffect, useState } from "react";
import { CalendarClock, Copy, Download, MoreVertical, Pencil, Play, Plus, Radio, Share2, Trash2 } from "lucide-react";
import { Button, CoverArt, Modal, toast } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { DifficultyPill, QuizDetailsModal, compactNumber } from "@/components/QuizCard";
import { deleteQuiz, downloadFile, duplicateQuiz, getAuthUser, getUserQuizzes, quizToCsv, refreshQuizzes, useStoreVersion } from "@/lib/store";
import { apiFetch } from "@/lib/api";
import { navigate } from "@/lib/router";
import { timeAgo } from "@/lib/meta";
import type { Quiz } from "@/lib/types";

interface ChallengeSummary {
  id: string;
  code: string;
  title: string;
  deadlineAt: string | null;
  allowLate: boolean;
  questionCount: number;
  attemptCount: number;
}

export default function Library() {
  useStoreVersion();
  const user = getAuthUser();
  const quizzes = getUserQuizzes();
  const [selected, setSelected] = useState<Quiz | null>(null);
  const [toDelete, setToDelete] = useState<Quiz | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [assignQuiz, setAssignQuiz] = useState<Quiz | null>(null);
  const [deadline, setDeadline] = useState("");
  const [allowLate, setAllowLate] = useState(false);
  const [createdShare, setCreatedShare] = useState<string>("");
  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);

  const loadChallenges = async () => {
    if (!getAuthUser()) { setChallenges([]); return; }
    const res = await apiFetch<{ ok: boolean; challenges?: ChallengeSummary[] }>("/api/challenges");
    if (res.ok && Array.isArray(res.data.challenges)) setChallenges(res.data.challenges);
  };

  useEffect(() => {
    if (!user) { setChallenges([]); return; }
    refreshQuizzes().catch(() => {});
    loadChallenges().catch(() => {});
  }, [user?.id]);

  const createChallenge = async () => {
    if (!assignQuiz) return;
    const res = await apiFetch<{ ok: boolean; challenge?: { sharePath: string; code: string }; error?: string }>("/api/challenges", {
      method: "POST",
      body: JSON.stringify({
        quizId: assignQuiz.id,
        deadlineAt: deadline ? new Date(deadline).toISOString() : null,
        allowLate,
      }),
    });
    if (!res.ok || !res.data.challenge) {
      toast(res.data.error || "Could not create homework challenge.", "error");
      return;
    }
    const url = `${window.location.origin}${res.data.challenge.sharePath}`;
    setCreatedShare(url);
    toast("Homework challenge created!", "success");
    void loadChallenges();
  };

  return (
    <SiteLayout active="/library">
      <PageBanner eyebrow="My games" title="Your quiz library" subtitle="Cloud-saved to your account so your quizzes follow you from home to college.">
        <div className="mt-6 flex flex-wrap gap-2">
          <Button href="/create" variant="green" size="lg">
            <Plus className="h-5 w-5" /> Create quiz
          </Button>
          <Button href="/discover" variant="glass" size="lg">
            Browse starter quizzes
          </Button>
        </div>
      </PageBanner>

      <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        {!user ? (
          <div className="rounded-xl bg-white p-10 text-center card-shadow">
            <div className="text-6xl">🔐</div>
            <h2 className="mt-3 text-2xl font-black">Sign in to view your cloud library</h2>
            <p className="mx-auto mt-1 max-w-md font-semibold text-k-ink/60">
              Your quizzes are saved to your Andzee account so they appear on any laptop, phone, or classroom computer.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button href="/login?next=/library" variant="purple">Sign in</Button>
              <Button href="/register?next=/library" variant="green">Create account</Button>
            </div>
          </div>
        ) : quizzes.length === 0 ? (
          <div className="rounded-xl bg-white p-10 text-center card-shadow">
            <div className="text-6xl">🧩</div>
            <h2 className="mt-3 text-2xl font-black">No quizzes yet</h2>
            <p className="mx-auto mt-1 max-w-md font-semibold text-k-ink/60">
              Build your first quiz in the Studio, or duplicate a starter quiz from Discover and make it your own.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button href="/create" variant="purple"><Plus className="h-4 w-4" /> Open Quiz Studio</Button>
              <Button href="/discover" variant="lilac">Discover quizzes</Button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-3 text-sm font-extrabold text-k-ink/60">
              {quizzes.length} quiz{quizzes.length === 1 ? "" : "zes"}
            </div>
            <ul className="space-y-3">
              {quizzes.map((q) => (
                <li key={q.id} className="relative flex flex-col gap-3 rounded-lg bg-white p-3 card-shadow sm:flex-row sm:items-center">
                  <button type="button" onClick={() => setSelected(q)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <CoverArt cover={q.cover} className="h-20 w-32 shrink-0 rounded-md" emojiClass="text-4xl" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-k-ink/50">
                        {q.subject} <DifficultyPill d={q.difficulty} />
                      </span>
                      <span className="block truncate text-lg font-black">{q.title || "Untitled quiz"}</span>
                      <span className="block text-xs font-bold text-k-ink/55">
                        {q.questions.length} {q.questions.length === 1 ? "question" : "questions"} · {compactNumber(q.plays)} {q.plays === 1 ? "play" : "plays"} · edited {timeAgo(q.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button href={`/host?quiz=${q.id}`} variant="purple" size="sm">
                      <Radio className="h-4 w-4" /> Host
                    </Button>
                    <Button variant="yellow" size="sm" onClick={() => { setAssignQuiz(q); setCreatedShare(""); setDeadline(""); setAllowLate(false); }}>
                      <CalendarClock className="h-4 w-4" /> Assign
                    </Button>
                    <Button href={`/practice?quiz=${q.id}`} variant="green" size="sm">
                      <Play className="h-4 w-4" /> Play
                    </Button>
                    <Button href={`/create?id=${q.id}`} variant="lilac" size="sm">
                      <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Edit</span>
                    </Button>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setMenu(menu === q.id ? null : q.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-k-gray"
                        aria-label="More actions"
                      >
                        <MoreVertical className="h-5 w-5" />
                      </button>
                      {menu === q.id && (
                        <div className="absolute right-0 top-10 z-20 w-48 animate-slide-down rounded-md border border-black/5 bg-white p-1 shadow-xl" onMouseLeave={() => setMenu(null)}>
                          <MenuItem
                            icon={Share2}
                            label="Copy share link"
                            onClick={() => {
                              const url = `${window.location.origin}/host?quiz=${encodeURIComponent(q.id)}`;
                              navigator.clipboard?.writeText(url).catch(() => {});
                              toast("Share link copied!", "success");
                              setMenu(null);
                            }}
                          />
                          <MenuItem
                            icon={Copy}
                            label="Duplicate"
                            onClick={async () => {
                              const copy = await duplicateQuiz(q.id);
                              if (copy) toast("Quiz duplicated", "success");
                              else toast("Could not duplicate quiz", "error");
                              setMenu(null);
                            }}
                          />
                          <MenuItem
                            icon={Download}
                            label="Export CSV"
                            onClick={() => {
                              downloadFile(`${(q.title || "quiz").replace(/[^\w-]+/g, "_")}.csv`, quizToCsv(q), "text/csv");
                              setMenu(null);
                            }}
                          />
                          <MenuItem
                            icon={Download}
                            label="Export JSON"
                            onClick={() => {
                              downloadFile(`${(q.title || "quiz").replace(/[^\w-]+/g, "_")}.json`, JSON.stringify(q, null, 2), "application/json");
                              setMenu(null);
                            }}
                          />
                          <MenuItem
                            icon={Trash2}
                            label="Delete"
                            danger
                            onClick={() => {
                              setToDelete(q);
                              setMenu(null);
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {challenges.length > 0 && (
          <section className="space-y-3 border-t border-black/10 pt-6">
            <h2 className="text-xl font-black">Self-paced homework challenges</h2>
            <div className="space-y-2.5">
              {challenges.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 card-shadow">
                  <div className="min-w-0">
                    <div className="truncate font-black">
                      {c.title} <span className="text-xs font-extrabold text-k-purple">· Code {c.code}</span>
                    </div>
                    <div className="text-xs font-bold text-k-ink/55">
                      {c.attemptCount} {c.attemptCount === 1 ? "submission" : "submissions"} ·{" "}
                      {c.deadlineAt ? `Due ${new Date(c.deadlineAt).toLocaleString()}` : "No deadline"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="lilac" size="sm" onClick={() => navigate(`/challenge/${c.code}`)}>Open link</Button>
                    <Button variant="purple" size="sm" onClick={() => navigate(`/challenge/${c.code}?results=1`)}>Results &amp; CSV</Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <QuizDetailsModal quiz={selected} onClose={() => setSelected(null)} />

      <Modal open={!!assignQuiz} onClose={() => setAssignQuiz(null)} title="Assign Self-Paced Challenge" className="max-w-md">
        <div className="space-y-4 p-5">
          <div className="font-black text-k-purple">{assignQuiz?.title}</div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase text-k-ink/60" htmlFor="ch-dl">Deadline (optional)</label>
            <input id="ch-dl" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="h-11 w-full rounded-md border-2 border-black/15 px-3 font-bold" />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={allowLate} onChange={(e) => setAllowLate(e.target.checked)} className="h-4 w-4 accent-k-purple" />
            Allow late submissions
          </label>
          {createdShare && (
            <div className="space-y-2 rounded-lg bg-k-lilac p-3 text-center">
              <div className="text-xs font-black uppercase text-k-purple">Share link with students</div>
              <div className="break-all text-sm font-black">{createdShare}</div>
              <Button size="sm" variant="purple" onClick={() => { navigator.clipboard?.writeText(createdShare).catch(() => {}); toast("Challenge link copied!", "success"); }}>
                <Copy className="h-4 w-4" /> Copy link
              </Button>
            </div>
          )}
          <Button variant="green" className="w-full" onClick={createChallenge}>
            Create Challenge Link
          </Button>
        </div>
      </Modal>

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} className="max-w-sm">
        <div className="p-6 text-center">
          <h2 className="text-xl font-black">Delete “{toDelete?.title || "Untitled quiz"}”?</h2>
          <p className="mt-2 text-sm font-semibold text-k-ink/60">This can't be undone.</p>
          <div className="mt-5 grid gap-2">
            <Button
              variant="red"
              onClick={async () => {
                if (toDelete) await deleteQuiz(toDelete.id);
                toast("Quiz deleted");
                setToDelete(null);
              }}
            >
              Delete
            </Button>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </SiteLayout>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof Copy; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm font-bold hover:bg-k-gray ${danger ? "text-k-red" : ""}`}
    >
      <Icon className="h-4 w-4" /> {label}
    </button>
  );
}
