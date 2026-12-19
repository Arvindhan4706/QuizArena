import { useEffect, useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import { Button, MediaView, toast } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { apiFetch } from "@/lib/api";
import { navigate } from "@/lib/router";

interface ChQ {
  id: string;
  type: string;
  prompt: string;
  options: string[];
  mediaUrl?: string;
  sliderMin?: number;
  sliderMax?: number;
}
interface ChResult {
  studentName: string;
  score: number;
  correct: number;
  totalGraded: number;
  accuracyPct: number;
  details: Array<{ prompt: string; isCorrect: boolean; isSurvey: boolean; responseLabel: string; explanation?: string }>;
}

export default function Challenge({ code, showResults }: { code?: string; showResults?: boolean }) {
  const [inputCode, setInputCode] = useState(code || "");
  const [loading, setLoading] = useState(Boolean(code));
  const [err, setErr] = useState("");
  const [ch, setCh] = useState<{ code: string; title: string; creatorName: string; deadlineAt: string | null; expired?: boolean; allowLate?: boolean; questions: ChQ[] } | null>(null);
  const [resultsData, setResultsData] = useState<{ code: string; title: string; attempts: Array<{ studentName: string; score: number; correct: number; totalGraded: number; accuracyPct: number; late?: boolean; submittedAt: string }>; questions: Array<{ number: number; prompt: string; answered: number; correct: number; correctPct: number }> } | null>(null);
  const [studentName, setStudentName] = useState("");
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submitted, setSubmitted] = useState<ChResult | null>(null);

  useEffect(() => {
    if (!code) return;
    setLoading(true);
    setErr("");
    if (showResults) {
      apiFetch<{ ok: boolean; error?: string; challenge?: typeof resultsData }>(`/api/challenges/${encodeURIComponent(code)}/results`)
        .then((res) => {
          if (!res.ok || !res.data.challenge) setErr(res.data.error || "Sign in as the teacher to view results.");
          else setResultsData(res.data.challenge);
        })
        .finally(() => setLoading(false));
    } else {
      apiFetch<{ ok: boolean; error?: string; challenge?: typeof ch }>(`/api/challenges/${encodeURIComponent(code)}`)
        .then((res) => {
          if (!res.ok || !res.data.challenge) setErr(res.data.error || "Challenge not found.");
          else setCh(res.data.challenge);
        })
        .finally(() => setLoading(false));
    }
  }, [code, showResults]);

  const submitHomework = async (e: FormEvent) => {
    e.preventDefault();
    if (!ch) return;
    const payload = ch.questions.map((q) => {
      const val = answers[q.id];
      if (q.type === "type_answer" || q.type === "word_cloud") return { questionId: q.id, answerText: String(val ?? "") };
      if (q.type === "slider") return { questionId: q.id, answerNumber: Number(val ?? Math.round(((q.sliderMin ?? 0) + (q.sliderMax ?? 100)) / 2)) };
      return { questionId: q.id, answerIndex: typeof val === "number" ? val : -1 };
    });
    const res = await apiFetch<{ ok: boolean; error?: string; result?: ChResult }>(`/api/challenges/${encodeURIComponent(ch.code)}/submit`, {
      method: "POST",
      body: JSON.stringify({ studentName: studentName.trim(), answers: payload }),
    });
    if (!res.ok || !res.data.result) {
      toast(res.data.error || "Could not submit homework.", "error");
      return;
    }
    setSubmitted(res.data.result);
    toast("Homework submitted!", "success");
  };

  const downloadCsv = () => {
    if (!resultsData) return;
    const safe = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["STUDENT RESULTS"],
      ["Name", "Score", "Correct", "Total", "Accuracy %", "Late", "Submitted"],
      ...resultsData.attempts.map((a) => [a.studentName, a.score, a.correct, a.totalGraded, `${a.accuracyPct}%`, a.late ? "Yes" : "No", a.submittedAt]),
      [],
      ["QUESTION BREAKDOWN"],
      ["Q#", "Prompt", "Answered", "Correct", "% Correct"],
      ...resultsData.questions.map((q) => [q.number, q.prompt, q.answered, q.correct, `${q.correctPct}%`]),
    ];
    const blob = new Blob([rows.map((r) => r.map(safe).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `andzee-challenge-${resultsData.code}.csv`;
    a.click();
  };

  return (
    <SiteLayout active="/practice">
      <PageBanner eyebrow="Homework Challenge" title="Self-Paced Quiz" subtitle="Complete every question at your own pace before the deadline." />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="rounded-xl bg-white p-6 card-shadow">
          {!code ? (
            <form
              className="mx-auto flex max-w-xs flex-col gap-3 py-8 text-center"
              onSubmit={(e) => {
                e.preventDefault();
                const d = inputCode.replace(/\D/g, "").slice(0, 4);
                if (d.length === 4) navigate(`/challenge/${d}`);
              }}
            >
              <h2 className="text-xl font-black">Enter 4-digit Challenge Code</h2>
              <input value={inputCode} onChange={(e) => setInputCode(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="4821" className="h-12 rounded-md border-2 border-black/15 text-center text-xl font-black tracking-[0.2em]" />
              <Button type="submit" variant="purple">Open Challenge</Button>
            </form>
          ) : loading ? (
            <div className="py-10 text-center font-bold text-k-ink/60">Loading challenge…</div>
          ) : err ? (
            <div className="py-10 text-center font-bold text-k-red">{err}</div>
          ) : resultsData ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-2xl font-black">{resultsData.title}</h2>
                  <div className="text-xs font-bold text-k-ink/55">Code {resultsData.code} · {resultsData.attempts.length} {resultsData.attempts.length === 1 ? "submission" : "submissions"}</div>
                </div>
                <Button variant="green" size="sm" onClick={downloadCsv}><Download className="h-4 w-4" /> Download Report CSV</Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase text-k-ink/55">
                    <tr><th className="py-2">Student</th><th>Score</th><th>Accuracy</th><th>Submitted</th></tr>
                  </thead>
                  <tbody>
                    {resultsData.attempts.length === 0 ? (
                      <tr><td colSpan={4} className="py-6 text-center text-k-ink/50">No submissions yet.</td></tr>
                    ) : (
                      resultsData.attempts.map((a, i) => (
                        <tr key={i} className="border-b">
                          <td className="py-2 font-bold">{a.studentName}{a.late && <span className="ml-1 text-xs text-k-red">(Late)</span>}</td>
                          <td>{a.score}</td>
                          <td>{a.accuracyPct}% ({a.correct}/{a.totalGraded})</td>
                          <td className="text-xs text-k-ink/60">{new Date(a.submittedAt).toLocaleString()}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-black uppercase text-k-ink/60">Per-Question % Correct</h3>
                {resultsData.questions.map((q) => (
                  <div key={q.number} className="flex items-center justify-between gap-3 rounded-lg bg-k-gray p-3">
                    <span className="text-sm font-bold">Q{q.number}. {q.prompt}</span>
                    <span className="font-black text-k-purple">{q.correctPct}%</span>
                  </div>
                ))}
              </div>
            </div>
          ) : submitted ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-k-purple p-6 text-center text-white">
                <div className="text-xs font-extrabold uppercase tracking-wider text-k-gold">Homework Submitted!</div>
                <div className="mt-1 text-4xl font-black">{submitted.accuracyPct}%</div>
                <div className="text-sm font-bold text-white/85">{submitted.studentName} · {submitted.correct}/{submitted.totalGraded} correct · {submitted.score} pts</div>
              </div>
              <div className="space-y-3">
                {submitted.details.map((d, i) => (
                  <div key={i} className={`rounded-lg border-2 p-4 ${d.isSurvey ? "border-k-purple/20 bg-k-lilac/40" : d.isCorrect ? "border-k-green/40 bg-green-50" : "border-k-red/40 bg-red-50"}`}>
                    <div className="text-sm font-black">Q{i + 1}. {d.prompt}</div>
                    <div className="mt-1 text-xs font-bold">{d.isSurvey ? "Response recorded" : d.isCorrect ? "✓ Correct" : "✗ Incorrect"}{d.responseLabel ? ` · Your answer: ${d.responseLabel}` : ""}</div>
                    {d.explanation && <div className="mt-1.5 text-xs font-semibold text-k-ink/75">💡 {d.explanation}</div>}
                  </div>
                ))}
              </div>
            </div>
          ) : ch && ch.expired && !ch.allowLate ? (
            <div className="py-10 text-center">
              <h2 className="text-2xl font-black">{ch.title}</h2>
              <p className="mt-2 font-bold text-k-red">This homework challenge deadline has passed.</p>
            </div>
          ) : ch ? (
            <form onSubmit={(e) => void submitHomework(e)} className="space-y-6">
              <div className="border-b border-black/10 pb-4">
                <h2 className="text-2xl font-black">{ch.title}</h2>
                <p className="text-xs font-bold text-k-ink/55">
                  Assigned by {ch.creatorName} · {ch.questions.length} {ch.questions.length === 1 ? "question" : "questions"}
                  {ch.deadlineAt ? ` · Due ${new Date(ch.deadlineAt).toLocaleString()}` : ""}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-extrabold uppercase">Your Name / Roll No.</label>
                <input required maxLength={20} value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="Enter your full name or roll no." className="h-11 w-full rounded-md border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none" />
              </div>
              {ch.questions.map((q, idx) => (
                <div key={q.id} className="space-y-3 rounded-lg border-2 border-black/10 p-4">
                  <div className="text-xs font-black uppercase text-k-purple">Question {idx + 1}</div>
                  <div className="text-lg font-black">{q.prompt}</div>
                  {q.mediaUrl && <div className="flex justify-center"><MediaView media={q.mediaUrl} className="max-h-48" /></div>}
                  {q.type === "type_answer" || q.type === "word_cloud" ? (
                    <input value={String(answers[q.id] ?? "")} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} placeholder="Type your answer…" className="h-10 w-full rounded-md border-2 border-black/15 px-3 font-bold" />
                  ) : q.type === "slider" ? (
                    <div>
                      <input type="range" min={q.sliderMin ?? 0} max={q.sliderMax ?? 100} value={Number(answers[q.id] ?? Math.round(((q.sliderMin ?? 0) + (q.sliderMax ?? 100)) / 2))} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: Number(e.target.value) }))} className="w-full accent-k-purple" />
                      <div className="flex justify-between text-xs font-bold"><span>{q.sliderMin ?? 0}</span><span>{q.sliderMax ?? 100}</span></div>
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((o, oi) => (
                        <label key={oi} className="flex cursor-pointer items-center gap-2 rounded-md border-2 border-black/10 p-3 font-bold hover:border-k-purple">
                          <input type="radio" name={`ch-${q.id}`} checked={answers[q.id] === oi} onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))} className="accent-k-purple" />
                          <span>{o}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <Button type="submit" variant="green" className="h-12 w-full">Submit Homework</Button>
            </form>
          ) : null}
        </div>
      </div>
    </SiteLayout>
  );
}
