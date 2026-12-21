import { useState, type ReactNode } from "react";
import { Check, CheckCircle2, Search } from "lucide-react";
import { cn } from "@/utils/cn";
import { CoverArt, Shape } from "./ui";
import type { BotSkill, GameSettings, ModeId, Quiz } from "@/lib/types";
import { MODE_LIST, MODE_META } from "@/lib/meta";

export function SetupCard({ step, title, action, children, className }: { step?: number; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 max-w-full rounded-lg bg-white p-4 card-shadow sm:p-5", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-lg font-black sm:text-xl">
          {step && <span className="flex h-7 w-7 items-center justify-center rounded-full bg-k-purple text-sm font-black text-white">{step}</span>}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function QuizPicker({ quizzes, value, onChange }: { quizzes: Quiz[]; value?: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const list = quizzes.filter((z) => !term || `${z.title} ${z.subject} ${z.author}`.toLowerCase().includes(term));
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-k-ink/40" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search quizzes…"
          aria-label="Search quizzes"
          className="h-11 w-full rounded-md border-2 border-black/10 bg-k-gray pl-9 pr-3 font-semibold focus:border-k-purple focus:bg-white focus:outline-none"
        />
      </div>
      <div className="mt-3 grid max-h-[430px] gap-2 overflow-y-auto p-1 sm:grid-cols-2">
        {list.map((z) => {
          const active = value === z.id;
          return (
            <button
              key={z.id}
              type="button"
              onClick={() => onChange(z.id)}
              className={cn(
                "flex items-center gap-3 rounded-md border-2 bg-white p-2 text-left transition",
                active ? "border-k-purple ring-4 ring-k-purple/15" : "border-black/5 hover:border-k-purple/40"
              )}
            >
              <CoverArt cover={z.cover} className="h-14 w-20 shrink-0 rounded" emojiClass="text-3xl" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold">{z.title || "Untitled quiz"}</span>
                <span className="block truncate text-xs font-bold text-k-ink/55">
                  {z.questions.length} Qs · {z.subject} · {z.difficulty}
                </span>
                {!z.isSeed && <span className="mt-0.5 inline-block rounded bg-k-lilac px-1.5 text-[10px] font-extrabold text-k-purple">YOURS</span>}
              </span>
              {active && <CheckCircle2 className="h-5 w-5 shrink-0 text-k-purple" />}
            </button>
          );
        })}
        {list.length === 0 && <p className="col-span-full py-6 text-center font-semibold text-k-ink/50">No quizzes match “{q}”.</p>}
      </div>
    </div>
  );
}

export function ModePicker({ value, onChange }: { value: ModeId; onChange: (m: ModeId) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {MODE_LIST.map((id) => {
        const m = MODE_META[id];
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-pressed={active}
            className={cn(
              "relative overflow-hidden rounded-lg p-4 text-left text-white transition",
              m.bg,
              active ? "scale-[1.01] shadow-xl ring-4 ring-k-purple ring-offset-2" : "opacity-75 hover:opacity-100"
            )}
          >
            <Shape shape={m.shape} className="absolute -bottom-6 -right-6 h-24 w-24 text-white/15" />
            <div className="text-[11px] font-extrabold uppercase tracking-wider opacity-85">{m.badge}</div>
            <div className="text-xl font-black">{m.name}</div>
            <p className="relative mt-1 text-sm font-semibold opacity-90">{m.desc}</p>
            {active && (
              <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-white">
                <Check className="h-4 w-4" style={{ color: m.hex }} strokeWidth={4} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Range({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between text-sm font-extrabold">
        <label>{label}</label>
        <span className="rounded bg-k-lilac px-2 py-0.5 text-k-purple">{value}</span>
      </div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full" aria-label={label} />
      {hint && <p className="text-xs font-semibold text-k-ink/50">{hint}</p>}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-bold">
      {label}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-k-green" : "bg-black/20")}
      >
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

export function SettingsPanel({
  settings,
  onChange,
  mode,
  variant,
}: {
  settings: GameSettings;
  onChange: (s: GameSettings) => void;
  mode: ModeId;
  variant: "host" | "practice";
}) {
  const set = (patch: Partial<GameSettings>) => onChange({ ...settings, ...patch });
  return (
    <div className="space-y-5">
      {variant === "host" && (
        <Range label="Max players" value={settings.maxPlayers} min={2} max={500} onChange={(v) => set({ maxPlayers: v })} />
      )}
      {mode === "survival" && (
        <Range label="Survival lives" value={settings.lives} min={1} max={5} onChange={(v) => set({ lives: v })} hint="Wrong or missed answers cost one life." />
      )}
      {variant === "practice" && (
        <Range
          label="Bot opponents"
          value={settings.bots}
          min={0}
          max={15}
          onChange={(v) => set({ bots: v })}
          hint="Set to 0 to practice completely solo with no bot votes."
        />
      )}
      {variant === "practice" && settings.bots > 0 && (
        <div>
          <div className="text-sm font-extrabold">Bot skill</div>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-md bg-k-gray p-1">
            {(["easy", "normal", "hard"] as BotSkill[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => set({ botSkill: s })}
                className={cn(
                  "rounded py-1.5 text-sm font-extrabold capitalize transition",
                  settings.botSkill === s ? "bg-white text-k-purple shadow" : "text-k-ink/60 hover:text-k-ink"
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      {variant === "host" && (
        <>
          <div>
            <label htmlFor="displaymode" className="text-sm font-extrabold">
              Question Display Mode
            </label>
            <select
              id="displaymode"
              value={settings.displayMode || "smartboard_only"}
              onChange={(e) => set({ displayMode: e.target.value as GameSettings["displayMode"] })}
              className="mt-2 h-11 w-full rounded-md border-2 border-black/10 bg-white px-3 text-sm font-bold focus:border-k-purple focus:outline-none"
            >
              <option value="smartboard_only">Smartboard Q (players tap options)</option>
              <option value="player_and_smartboard">Player + Smartboard Q &amp; options</option>
              <option value="smartboard_question_private_options">Smartboard Q + private options</option>
            </select>
          </div>
          <div>
            <label htmlFor="progmode" className="text-sm font-extrabold">
              Question Progression
            </label>
            <select
              id="progmode"
              value={settings.progressionMode || "manual"}
              onChange={(e) => set({ progressionMode: e.target.value as GameSettings["progressionMode"] })}
              className="mt-2 h-11 w-full rounded-md border-2 border-black/10 bg-white px-3 text-sm font-bold focus:border-k-purple focus:outline-none"
            >
              <option value="manual">Manual (host clicks Next Question)</option>
              <option value="auto">Automatic (poll → Top 5 → next question)</option>
            </select>
          </div>
        </>
      )}
      {variant === "host" && (
        <div>
          <label htmlFor="anticheat" className="text-sm font-extrabold">
            Anti-cheat protection
          </label>
          <select
            id="anticheat"
            value={settings.antiCheat}
            onChange={(e) => {
              const v = e.target.value as GameSettings["antiCheat"];
              set({ antiCheat: v, shuffleOptions: v !== "standard", shuffleQuestions: v === "tournament" });
            }}
            className="mt-2 h-11 w-full rounded-md border-2 border-black/10 bg-white px-3 text-sm font-bold focus:border-k-purple focus:outline-none"
          >
            <option value="standard">Standard: deadlines & answer validation</option>
            <option value="strict">Strict: shuffled answer order</option>
            <option value="tournament">Tournament: full shuffle & sealed room</option>
          </select>
        </div>
      )}
      <div className="space-y-3 rounded-md bg-k-gray p-3">
        <Toggle label="Shuffle answer order" checked={settings.shuffleOptions} onChange={(v) => set({ shuffleOptions: v })} />
        <Toggle label="Shuffle question order" checked={settings.shuffleQuestions} onChange={(v) => set({ shuffleQuestions: v })} />
      </div>
    </div>
  );
}
