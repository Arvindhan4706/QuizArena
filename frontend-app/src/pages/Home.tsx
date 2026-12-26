import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, Compass, GraduationCap, PenSquare, Radio, Smartphone, Sparkles, Trophy } from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, Shape, ShapesBackground } from "@/components/ui";
import { QuizCard, QuizDetailsModal } from "@/components/QuizCard";
import { getAllQuizzes, refreshPublicQuizzes, useStoreVersion } from "@/lib/store";
import { MODE_LIST, MODE_META, fmt } from "@/lib/meta";
import { refreshRankings, weeklyRankings } from "@/lib/rankings";
import { navigate } from "@/lib/router";
import type { Quiz } from "@/lib/types";

export default function Home() {
  useStoreVersion();
  const [pin, setPin] = useState("");
  const [selected, setSelected] = useState<Quiz | null>(null);
  const [, setRankTick] = useState(0);
  useEffect(() => {
    refreshRankings().then(() => setRankTick((v) => v + 1)).catch(() => {});
    refreshPublicQuizzes().catch(() => {});
  }, []);
  const quizzes = getAllQuizzes();
  const featured = [...quizzes].sort((a, b) => b.plays - a.plays).slice(0, 4);
  const rankings = weeklyRankings().slice(0, 5);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const digits = pin.replace(/\D/g, "").slice(0, 4);
    navigate(digits ? `/join?pin=${digits}` : "/join");
  };

  const quick = [
    { href: "/host", label: "Host a room", icon: Radio, bg: "bg-k-red", shape: "triangle" as const },
    { href: "/create", label: "Quiz Studio", icon: PenSquare, bg: "bg-k-blue", shape: "diamond" as const },
    { href: "/discover", label: "Discover", icon: Compass, bg: "bg-k-yellow", shape: "circle" as const },
    { href: "/practice", label: "Solo practice", icon: GraduationCap, bg: "bg-k-green", shape: "square" as const },
  ];

  return (
    <div>
      {/* HERO */}
      <section className="relative overflow-hidden bg-k-purple text-white">
        <ShapesBackground />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:pb-24 lg:pt-16">
          <div>
            <span className="inline-flex animate-fade-up items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider">
              <span className="h-2 w-2 animate-pulse rounded-full bg-k-correct" /> ANDZEE • EdTech
            </span>
            <h1 className="mt-5 animate-fade-up text-4xl font-black leading-[1.05] sm:text-6xl" style={{ animationDelay: "80ms" }}>
              The Future
              <br />
              <span className="text-k-gold">Classroom.</span>
            </h1>
            <p className="mt-4 animate-fade-up text-xl font-extrabold text-white sm:text-2xl" style={{ animationDelay: "120ms" }}>
              Learn. Play. Level Up.
            </p>
            <p className="mt-2 max-w-xl animate-fade-up text-base font-semibold text-white/85 sm:text-lg" style={{ animationDelay: "160ms" }}>
              Quiz • Compete • Discover
            </p>

            <form
              onSubmit={submit}
              className="mt-8 flex max-w-md animate-fade-up flex-col gap-2 rounded-lg bg-white p-3 shadow-2xl sm:flex-row"
              style={{ animationDelay: "240ms" }}
            >
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                maxLength={4}
                placeholder="4-digit Game PIN"
                aria-label="Game PIN"
                className="h-14 w-full min-w-0 shrink-0 rounded-md border-2 border-black/15 px-4 text-center text-xl font-black tracking-[0.25em] text-k-ink placeholder:tracking-normal placeholder:text-k-ink/40 focus:border-k-purple focus:outline-none sm:w-auto sm:flex-1"
              />
              <Button type="submit" size="lg" variant="dark" className="h-14">
                Enter
              </Button>
            </form>

            <div className="mt-5 grid max-w-md animate-fade-up grid-cols-2 gap-2.5" style={{ animationDelay: "320ms" }}>
              {quick.map((q) => (
                <a
                  key={q.href}
                  href={q.href}
                  onClick={(e) => { e.preventDefault(); navigate(q.href); }}
                  className={cn("btn-3d group flex items-center gap-2.5 rounded-md px-3.5 py-3 font-extrabold text-white", q.bg)}
                >
                  <Shape shape={q.shape} className="h-5 w-5 shrink-0 transition-transform group-hover:rotate-12" />
                  <span className="flex-1">{q.label}</span>
                  <q.icon className="h-4 w-4 opacity-80" />
                </a>
              ))}
            </div>
          </div>

          <HeroMockup />
        </div>
        <svg viewBox="0 0 1440 60" className="absolute -bottom-px left-0 w-full text-k-gray" preserveAspectRatio="none" aria-hidden="true">
          <path fill="currentColor" d="M0 60V30c240 30 480 30 720 0s480-30 720 0v30z" />
        </svg>
      </section>

      {/* STATS */}
      <section className="mx-auto -mt-2 max-w-7xl px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { k: "4 modes", v: "Real-time multiplayer engines", c: "text-k-red" },
            { k: "Power-ups", v: "50/50 & 2x Boost in every game", c: "text-k-blue" },
            { k: "100% free", v: "Built for classrooms, no ads, no paywalls", c: "text-k-green" },
          ].map((s) => (
            <div key={s.k} className="rounded-lg bg-white p-5 text-center card-shadow">
              <div className={cn("text-2xl font-black", s.c)}>{s.k}</div>
              <div className="text-sm font-semibold text-k-ink/60">{s.v}</div>
            </div>
          ))}
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <h2 className="text-3xl font-black text-k-ink sm:text-4xl">Game on in 3 steps</h2>
          <p className="mt-2 font-semibold text-k-ink/60">From idea to a room full of people in a couple of minutes.</p>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { n: 1, t: "Create", d: "Write questions in the Studio, or start from a ready-made quiz in Discover.", icon: PenSquare, bg: "bg-k-red" },
            { n: 2, t: "Host", d: "Pick a mode and launch a room. Everyone joins with a 4-digit PIN.", icon: Radio, bg: "bg-k-blue" },
            { n: 3, t: "Play", d: "Players answer on their own devices. Fast, correct answers score the most.", icon: Smartphone, bg: "bg-k-green" },
          ].map((s) => (
            <div key={s.n} className="relative overflow-hidden rounded-lg bg-white p-6 card-shadow">
              <span className="absolute -right-3 -top-6 text-[120px] font-black leading-none text-k-purple/[0.06]">{s.n}</span>
              <span className={cn("flex h-12 w-12 items-center justify-center rounded-md text-white", s.bg)}>
                <s.icon className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-xl font-black">{s.t}</h3>
              <p className="mt-1 font-semibold text-k-ink/65">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* MODES */}
      <section className="bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="rounded-full bg-k-purple/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-k-purple">Live multiplayer engines</span>
              <h2 className="mt-3 text-3xl font-black sm:text-4xl">Four competitive modes</h2>
              <p className="mt-1 font-semibold text-k-ink/60">Synchronized timers, speed-based scoring and power-ups in every match.</p>
            </div>
            <a href="/modes" onClick={(e) => { e.preventDefault(); navigate("/modes"); }} className="inline-flex items-center gap-1 font-extrabold text-k-purple hover:underline">
              Explore mode rules <ArrowRight className="h-4 w-4" />
            </a>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODE_LIST.map((id) => {
              const m = MODE_META[id];
              return (
                <article key={id} className={cn("group relative flex flex-col overflow-hidden rounded-lg p-5 text-white shadow-lg transition hover:-translate-y-1", m.bg)}>
                  <Shape shape={m.shape} className="absolute -bottom-8 -right-8 h-36 w-36 text-white/15 transition-transform duration-500 group-hover:rotate-45" />
                  <span className="flex h-11 w-11 items-center justify-center rounded-md bg-white/20">
                    <Shape shape={m.shape} className="h-6 w-6" />
                  </span>
                  <span className="mt-4 text-[11px] font-extrabold uppercase tracking-wider opacity-85">{m.badge}</span>
                  <h3 className="text-2xl font-black">{m.name}</h3>
                  <p className="mt-1.5 flex-1 text-sm font-semibold opacity-90">{m.desc}</p>
                  <div className="relative mt-4 flex gap-2">
                    <Button href={`/host?mode=${id}`} size="sm" variant="white" className="text-k-ink">
                      Host
                    </Button>
                    <Button href={`/practice?mode=${id}`} size="sm" variant="glass">
                      Practice
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* FEATURED */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-black sm:text-4xl">Trending quizzes</h2>
            <p className="mt-1 font-semibold text-k-ink/60">Ready-made quizzes you can host or practice right now.</p>
          </div>
          <a href="/discover" onClick={(e) => { e.preventDefault(); navigate("/discover"); }} className="inline-flex items-center gap-1 font-extrabold text-k-purple hover:underline">
            See all in Discover <ArrowRight className="h-4 w-4" />
          </a>
        </div>
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((q) => (
            <QuizCard key={q.id} quiz={q} onClick={() => setSelected(q)} />
          ))}
        </div>
      </section>

      {/* RANKINGS + INCLUDED */}
      <section className="mx-auto grid max-w-7xl gap-5 px-4 pb-16 sm:px-6 lg:grid-cols-2">
        <div className="rounded-lg bg-white p-6 card-shadow">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-2xl font-black">
              <Trophy className="h-6 w-6 text-k-yellow" /> Weekly rankings
            </h2>
            <a href="/profile" onClick={(e) => { e.preventDefault(); navigate("/profile"); }} className="text-sm font-extrabold text-k-purple hover:underline">
              Full rankings →
            </a>
          </div>
          {rankings.length > 0 ? (
            <ol className="mt-4 space-y-2">
              {rankings.map((r, i) => (
                <li
                  key={r.name + i}
                  className={cn("flex items-center gap-3 rounded-md px-3 py-2.5", r.me ? "bg-k-purple text-white" : "bg-k-gray")}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full text-sm font-black",
                      i === 0 ? "bg-k-gold text-k-ink" : i === 1 ? "bg-k-silver text-k-ink" : i === 2 ? "bg-k-bronze text-white" : "bg-white text-k-ink"
                    )}
                  >
                    {i + 1}
                  </span>
                  <Avatar emoji={r.avatar} className="h-8 w-8 text-lg" />
                  <span className="flex-1 truncate font-extrabold">
                    {r.name} {r.me && <span className="text-xs opacity-75">(you)</span>}
                  </span>
                  <span className="font-black tabular-nums">{fmt(r.points)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="mt-4 rounded-md bg-k-gray px-4 py-8 text-center text-sm font-bold text-k-ink/60">
              No live rankings yet — finish a match to see real scores here.
            </div>
          )}
          <p className="mt-3 text-xs font-semibold text-k-ink/50">Real rankings from completed live matches only — no placeholder scores.</p>
        </div>

        <div className="relative overflow-hidden rounded-lg bg-k-purple-dark p-6 text-white shadow-xl">
          <Shape shape="diamond" className="absolute -right-10 -top-10 h-44 w-44 text-white/[0.06]" />
          <h2 className="flex items-center gap-2 text-2xl font-black">
            <Sparkles className="h-6 w-6 text-k-gold" /> Everything included, free
          </h2>
          <ul className="mt-5 space-y-3">
            {[
              "Quiz Studio with true/false, multi-correct answers, clues & CSV import",
              "4 live modes: Speed Rush, Mystery Quest, Survival Arena & Team Clash",
              "50/50 and 2x Boost power-ups, streaks & fastest-finger bonuses",
              "Live rooms with 4-digit PINs, room lock, anti-cheat alerts & kick controls",
              "Solo practice, self-paced homework challenges & downloadable CSV reports",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5 font-semibold text-white/90">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-k-correct" /> {t}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button href="/practice" variant="white" className="text-k-ink">
              Play now as guest
            </Button>
            <Button href="/profile" variant="glass">
              View profile
            </Button>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="relative overflow-hidden bg-k-purple py-16 text-white">
        <ShapesBackground />
        <div className="relative mx-auto max-w-3xl px-4 text-center">
          <Logo light className="text-5xl sm:text-6xl" />
          <h2 className="mt-4 text-3xl font-black sm:text-4xl">Ready to play?</h2>
          <p className="mt-2 text-lg font-semibold text-white/80">Get a room going in seconds. No sign-up needed.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Button href="/host" size="lg" variant="white" className="text-k-ink">
              <Radio className="h-5 w-5" /> Host a game
            </Button>
            <Button href="/join" size="lg" variant="dark">
              Join with PIN
            </Button>
          </div>
        </div>
      </section>

      <QuizDetailsModal quiz={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function HeroMockup() {
  const tiles = [
    { t: "Venus", bg: "bg-k-red", s: "triangle" as const },
    { t: "Mars", bg: "bg-k-blue", s: "diamond" as const },
    { t: "Jupiter", bg: "bg-k-yellow", s: "circle" as const },
    { t: "Mercury", bg: "bg-k-green", s: "square" as const },
  ];
  return (
    <div className="relative mx-auto w-full max-w-lg animate-fade-up pb-10" style={{ animationDelay: "200ms" }} aria-hidden="true">
      <div className="-rotate-2 rounded-xl bg-k-purple-deep p-2.5 shadow-2xl ring-1 ring-white/10 sm:p-3">
        <div className="relative overflow-hidden rounded-lg bg-k-purple p-3 sm:p-4">
          <ShapesBackground />
          <div className="relative flex items-center justify-between text-[10px] font-extrabold sm:text-xs">
            <Logo light className="text-base sm:text-lg" />
            <span className="rounded-full bg-black/25 px-2 py-0.5">3 of 8</span>
          </div>
          <div className="relative mt-2 rounded bg-white py-2 text-center text-xs font-black text-k-ink sm:py-3 sm:text-base">
            Which planet is known as the Red Planet?
          </div>
          <div className="relative my-3 flex items-center justify-between sm:my-4">
            <span className="flex h-10 w-10 animate-tick items-center justify-center rounded-full bg-k-purple-light text-base font-black sm:h-14 sm:w-14 sm:text-xl">
              12
            </span>
            <span className="animate-bob text-5xl sm:text-6xl">🔴</span>
            <span className="text-center">
              <span className="block text-lg font-black sm:text-2xl">9</span>
              <span className="block text-[9px] font-extrabold sm:text-[11px]">Answers</span>
            </span>
          </div>
          <div className="relative grid grid-cols-2 gap-1.5">
            {tiles.map((t) => (
              <div key={t.t} className={cn("tile-3d flex items-center gap-2 rounded px-2 py-2.5 text-xs font-extrabold sm:py-3.5 sm:text-sm", t.bg)}>
                <Shape shape={t.s} className="h-4 w-4 sm:h-5 sm:w-5" /> {t.t}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* phone */}
      <div className="absolute -bottom-2 -right-2 w-28 rotate-6 rounded-[1.4rem] bg-k-ink p-1.5 shadow-2xl sm:-right-6 sm:w-36">
        <div className="overflow-hidden rounded-[1.1rem] bg-white">
          <div className="flex items-center justify-between px-2 py-1 text-[7px] font-extrabold text-k-ink sm:text-[9px]">
            <span>PIN: 4821</span>
            <span>3 of 8</span>
          </div>
          <div className="grid h-36 grid-cols-2 gap-1 bg-k-purple p-1 sm:h-44">
            {tiles.map((t, i) => (
              <div key={t.t} className={cn("flex items-center justify-center rounded", t.bg, i === 1 && "ring-2 ring-white")}>
                <Shape shape={t.s} className="h-6 w-6 text-white sm:h-8 sm:w-8" />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 text-[8px] font-extrabold text-k-ink sm:text-[10px]">
            <span>🦊 You</span>
            <span className="rounded bg-k-ink px-1.5 text-white">2,450</span>
          </div>
        </div>
      </div>

      {/* floating feedback */}
      <div className="absolute -left-2 -top-5 animate-bob rounded-md bg-k-correct px-3 py-2 text-sm font-black text-white shadow-xl sm:-left-6">
        Correct! +950 🔥
      </div>
      <div className="absolute -left-1 bottom-6 hidden animate-bob items-center gap-1.5 rounded-md bg-white px-3 py-2 text-xs font-black text-k-ink shadow-xl sm:flex" style={{ animationDelay: "0.8s" }}>
        <Trophy className="h-4 w-4 text-k-yellow" /> 1st · Sample
      </div>
    </div>
  );
}
