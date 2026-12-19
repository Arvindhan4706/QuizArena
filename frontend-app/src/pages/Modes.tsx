import { Check, Clock, Divide, Flame, Lock, Shield, Shuffle, Zap } from "lucide-react";
import { cn } from "@/utils/cn";
import { Button, Shape } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { MODE_LIST, MODE_META } from "@/lib/meta";

const EXTRA: Record<string, { best: string; example: string }> = {
  speed: { best: "Quick-fire rounds, warm-ups, competitive groups", example: "3 correct in a row = 1.5x multiplier on the next correct answer." },
  mystery: { best: "Tricky topics, study sessions, deduction fans", example: "Revealing 2 clues on an 800-pt answer leaves you 730 pts." },
  survival: { best: "Big groups, finales, high-stakes showdowns", example: "With 3 lives, your third wrong answer knocks you out." },
  team: { best: "Classrooms, parties, office socials", example: "A squad on a 3-round streak gives each correct member +150 pts." },
};

export default function Modes() {
  return (
    <SiteLayout active="/modes">
      <PageBanner
        eyebrow="4 live multiplayer engines"
        title="Game modes & rules"
        subtitle="Every mode uses synchronized timers, speed-based scoring and power-ups. Pick the one that suits your crowd."
      >
        <div className="mt-6 flex flex-wrap gap-2">
          {MODE_LIST.map((id) => (
            <a key={id} href={`#mode-${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`mode-${id}`)?.scrollIntoView({ behavior: "smooth" }); }} className={cn("btn-3d inline-flex items-center gap-2 rounded-md px-4 py-2 font-extrabold", MODE_META[id].bg)}>
              <Shape shape={MODE_META[id].shape} className="h-4 w-4" /> {MODE_META[id].name}
            </a>
          ))}
        </div>
      </PageBanner>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
        {MODE_LIST.map((id, i) => {
          const m = MODE_META[id];
          return (
            <section id={`mode-${id}`} key={id} className="scroll-mt-24 overflow-hidden rounded-xl bg-white card-shadow lg:grid lg:grid-cols-[360px_1fr]">
              <div className={cn("relative flex flex-col justify-between overflow-hidden p-6 text-white sm:p-8", m.bg, i % 2 === 1 && "lg:order-last")}>
                <Shape shape={m.shape} className="absolute -bottom-12 -right-12 h-56 w-56 text-white/15" />
                <div className="relative">
                  <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-white/20">
                    <Shape shape={m.shape} className="h-8 w-8" />
                  </span>
                  <div className="mt-5 text-xs font-extrabold uppercase tracking-wider opacity-85">{m.badge}</div>
                  <h2 className="text-3xl font-black sm:text-4xl">{m.name}</h2>
                  <p className="mt-1 text-lg font-bold opacity-90">{m.tagline}</p>
                </div>
                <div className="relative mt-8 flex flex-wrap gap-2">
                  <Button href={`/host?mode=${id}`} variant="white" className="text-k-ink">
                    Host {m.name}
                  </Button>
                  <Button href={`/practice?mode=${id}`} variant="glass">
                    Practice
                  </Button>
                </div>
              </div>
              <div className="p-6 sm:p-8">
                <p className="text-lg font-semibold text-k-ink/80">{m.desc}</p>
                <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wider text-k-ink/50">Rules</h3>
                <ul className="mt-2 space-y-2.5">
                  {m.rules.map((r) => (
                    <li key={r} className="flex items-start gap-2.5 font-semibold">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white" style={{ background: m.hex }}>
                        <Check className="h-3 w-3" strokeWidth={4} />
                      </span>
                      {r}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-k-gray p-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-k-ink/50">Best for</div>
                    <div className="mt-1 font-bold">{EXTRA[id].best}</div>
                  </div>
                  <div className="rounded-lg bg-k-gray p-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-k-ink/50">Example</div>
                    <div className="mt-1 font-bold">{EXTRA[id].example}</div>
                  </div>
                </div>
              </div>
            </section>
          );
        })}

        {/* scoring + power-ups */}
        <section className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-xl bg-k-purple-dark p-6 text-white shadow-xl lg:col-span-1">
            <Clock className="h-8 w-8 text-k-gold" />
            <h2 className="mt-3 text-2xl font-black">How points work</h2>
            <div className="mt-4 rounded-md bg-black/25 p-3 font-mono text-sm font-bold">
              points = 1000 × (1 − (time ÷ limit) ÷ 2)
            </div>
            <ul className="mt-4 space-y-2 text-sm font-semibold text-white/85">
              <li>• An instant correct answer earns close to 1,000 pts.</li>
              <li>• A correct answer at the buzzer still earns 500 pts.</li>
              <li>• Wrong or missing answers earn 0.</li>
              <li>• Double-points questions are worth 2x. No-points questions are worth 0.</li>
            </ul>
          </div>
          <div className="rounded-xl bg-white p-6 card-shadow">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-k-blue text-white">
              <Divide className="h-6 w-6" />
            </span>
            <h3 className="mt-3 text-xl font-black">50/50 power-up</h3>
            <p className="mt-1 font-semibold text-k-ink/70">
              Removes two wrong answers (one on 3-answer questions). Usable once per game, before you answer.
            </p>
          </div>
          <div className="rounded-xl bg-white p-6 card-shadow">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-k-orange text-white">
              <Zap className="h-6 w-6" />
            </span>
            <h3 className="mt-3 text-xl font-black">2x Boost power-up</h3>
            <p className="mt-1 font-semibold text-k-ink/70">
              Doubles your points for one question, after all other bonuses. Usable once per game. If you answer wrong, it's gone.
            </p>
          </div>
        </section>

        <section className="rounded-xl bg-white p-6 card-shadow sm:p-8">
          <h2 className="text-2xl font-black">Fair-play controls</h2>
          <p className="mt-1 font-semibold text-k-ink/60">Hosts pick a protection level when they launch a room.</p>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {[
              { icon: Shield, t: "Standard", d: "The host checks every answer against the deadline. Each player gets one answer per question, and correct answers are hidden from devices until the reveal.", c: "bg-k-green" },
              { icon: Shuffle, t: "Strict", d: "Everything in Standard, plus answer options are shuffled so nobody can memorize the order.", c: "bg-k-blue" },
              { icon: Lock, t: "Tournament", d: "Full question and answer shuffle. The room seals the moment the game starts.", c: "bg-k-red" },
            ].map((x) => (
              <div key={x.t} className="rounded-lg border-2 border-black/5 p-5">
                <span className={cn("flex h-10 w-10 items-center justify-center rounded-md text-white", x.c)}>
                  <x.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-3 text-lg font-black">{x.t}</h3>
                <p className="mt-1 text-sm font-semibold text-k-ink/65">{x.d}</p>
              </div>
            ))}
          </div>
          <p className="mt-5 flex items-center gap-2 text-sm font-bold text-k-ink/60">
            <Flame className="h-4 w-4 text-k-orange" /> Answer streaks are tracked in every mode and drive the Speed Rush multiplier.
          </p>
        </section>
      </div>
    </SiteLayout>
  );
}
