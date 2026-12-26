import { useEffect, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { QuizCard, QuizDetailsModal } from "@/components/QuizCard";
import { getAllQuizzes, getAuthUser, refreshPublicQuizzes, refreshQuizzes, useStoreVersion } from "@/lib/store";
import type { Quiz } from "@/lib/types";

type Sort = "popular" | "newest" | "az" | "short";

export default function Discover({ params }: { params: URLSearchParams }) {
  useStoreVersion();
  const user = getAuthUser();
  useEffect(() => {
    refreshPublicQuizzes().catch(() => {});
    if (user) refreshQuizzes().catch(() => {});
  }, [user?.id]);
  const all = getAllQuizzes();
  const [term, setTerm] = useState(params.get("q") || "");
  const [subject, setSubject] = useState("All");
  const [sort, setSort] = useState<Sort>("popular");
  const [selected, setSelected] = useState<Quiz | null>(null);

  const subjects = useMemo(() => ["All", ...Array.from(new Set(all.map((q) => q.subject))).sort()], [all]);

  const results = useMemo(() => {
    const t = term.trim().toLowerCase();
    const list = all.filter(
      (q) =>
        (subject === "All" || q.subject === subject) &&
        (!t || `${q.title} ${q.description} ${q.subject} ${q.author} ${q.questions.map((x) => x.text).join(" ")}`.toLowerCase().includes(t))
    );
    return list.sort((a, b) => {
      if (sort === "popular") return b.plays - a.plays;
      if (sort === "newest") return b.updatedAt - a.updatedAt;
      if (sort === "short") return a.questions.length - b.questions.length;
      return a.title.localeCompare(b.title);
    });
  }, [all, term, subject, sort]);

  const mine = all.filter((q) => !q.isSeed && user && (q.creatorId === user.id || (!q.creatorId && user.role === "admin")));
  const mineIds = new Set(mine.slice(0, 4).map((q) => q.id));
  const filtering = !!term.trim() || subject !== "All";
  const allList = filtering ? results : results.filter((q) => !mineIds.has(q.id));

  return (
    <SiteLayout active="/discover">
      <PageBanner eyebrow="Discover" title="Find your next game" subtitle="Browse ready-made quizzes, preview the questions, then host them live or practice solo.">
        <div className="relative mt-6 max-w-2xl">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-k-ink/40" />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search topics, questions or creators…"
            aria-label="Search quizzes"
            className="h-14 w-full rounded-lg bg-white pl-12 pr-4 text-lg font-bold text-k-ink shadow-2xl placeholder:text-k-ink/40 focus:outline-none focus:ring-4 focus:ring-white/40"
          />
        </div>
      </PageBanner>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar -mx-1 flex max-w-full gap-2 overflow-x-auto px-1 py-1">
            {subjects.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSubject(s)}
                className={cn(
                  "shrink-0 rounded-full px-4 py-2 text-sm font-extrabold transition",
                  subject === s ? "bg-k-purple text-white shadow" : "bg-white text-k-ink/70 card-shadow hover:text-k-purple"
                )}
              >
                {s}
              </button>
            ))}
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Sort quizzes"
            className="h-10 rounded-md border-2 border-black/10 bg-white px-3 text-sm font-bold focus:border-k-purple focus:outline-none"
          >
            <option value="popular">Most played</option>
            <option value="newest">Newest</option>
            <option value="az">A–Z</option>
            <option value="short">Shortest</option>
          </select>
        </div>

        {!filtering && mine.length > 0 && (
          <section className="mt-8">
            <h2 className="text-2xl font-black">Created by you</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {mine.slice(0, 4).map((q) => (
                <QuizCard key={q.id} quiz={q} onClick={() => setSelected(q)} />
              ))}
            </div>
          </section>
        )}

        <section className="mt-8">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-2xl font-black">{filtering ? `${results.length} result${results.length === 1 ? "" : "s"}` : mine.length > 0 ? "Starter & community quizzes" : "All quizzes"}</h2>
            <Button href="/create" variant="green" size="sm">
              <Plus className="h-4 w-4" /> Create your own
            </Button>
          </div>
          {allList.length ? (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {allList.map((q) => (
                <QuizCard key={q.id} quiz={q} onClick={() => setSelected(q)} />
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-lg bg-white p-10 text-center card-shadow">
              <div className="text-5xl">🔍</div>
              <h3 className="mt-3 text-xl font-black">No quizzes found</h3>
              <p className="mt-1 font-semibold text-k-ink/60">Try another search, or build exactly the quiz you want.</p>
              <Button href="/create" variant="purple" className="mt-5">
                Open Quiz Studio
              </Button>
            </div>
          )}
        </section>
      </div>
      <QuizDetailsModal quiz={selected} onClose={() => setSelected(null)} />
    </SiteLayout>
  );
}
