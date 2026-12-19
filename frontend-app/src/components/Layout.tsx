import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  Compass,
  FolderHeart,
  Gamepad2,
  GraduationCap,
  HelpCircle,
  LayoutGrid,
  Menu,
  PenSquare,
  Radio,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, Logo, Shape, ShapesBackground } from "./ui";
import { getAuthUser, getProfile, getSoundOn, setSoundOn, useStoreVersion } from "@/lib/store";
import { navigate } from "@/lib/router";
import { music, sfx } from "@/lib/sound";

const NAV = [
  { href: "/join", label: "Play", icon: Gamepad2 },
  { href: "/host", label: "Host", icon: Radio },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/modes", label: "Modes", icon: LayoutGrid },
  { href: "/create", label: "Studio", icon: PenSquare },
];

const EXPLORE = [
  { href: "/practice", label: "Solo Practice", sub: "Practice at your own pace", icon: GraduationCap, color: "bg-k-red" },
  { href: "/library", label: "My Games", sub: "Cloud-saved quizzes & homework", icon: FolderHeart, color: "bg-k-blue" },
  { href: "/profile", label: "Profile & Rankings", sub: "Account, stats & leaderboard", icon: Trophy, color: "bg-k-yellow" },
  { href: "/faq", label: "Help & FAQ", sub: "Guides & classroom tips", icon: HelpCircle, color: "bg-k-green" },
];

function NavLink({ href, className, children, title }: { href: string; className?: string; children: ReactNode; title?: string }) {
  return (
    <a
      href={href}
      title={title}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          navigate(href);
        }
      }}
      className={className}
    >
      {children}
    </a>
  );
}

export function SoundToggle({ className, light = false }: { className?: string; light?: boolean }) {
  useStoreVersion();
  const on = getSoundOn();
  return (
    <button
      type="button"
      onClick={() => {
        setSoundOn(!on);
        if (on) music.stop();
        else setTimeout(() => sfx.click(), 30);
      }}
      aria-label={on ? "Mute sound" : "Unmute sound"}
      aria-pressed={on}
      title={on ? "Mute sound" : "Unmute sound"}
      className={cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors",
        light ? "bg-white/15 text-white hover:bg-white/25" : "text-k-ink/70 hover:bg-k-purple/10 hover:text-k-purple",
        className
      )}
    >
      {on ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
    </button>
  );
}

function Header({ active }: { active: string }) {
  useStoreVersion();
  const profile = getProfile();
  const user = getAuthUser();
  const [open, setOpen] = useState(false);
  const [explore, setExplore] = useState(false);
  const exploreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
    setExplore(false);
  }, [active]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (exploreRef.current && !exploreRef.current.contains(e.target as Node)) setExplore(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const isActive = (href: string) => active === href || (href !== "/" && active.startsWith(href + "/"));
  const exploreActive = EXPLORE.some((e) => isActive(e.href));

  return (
    <header className="sticky top-0 z-50 border-b border-black/5 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <NavLink href="/" className="shrink-0">
          <Logo className="text-[30px]" />
        </NavLink>

        <nav aria-label="Primary" className="ml-4 hidden items-center gap-1 lg:flex">
          {NAV.map((n) => (
            <NavLink
              key={n.href}
              href={n.href}
              className={cn(
                "relative inline-flex h-16 items-center gap-2 px-3 text-[15px] font-bold text-k-ink/80 transition-colors hover:text-k-purple",
                isActive(n.href) && "text-k-purple"
              )}
            >
              <n.icon className="h-[18px] w-[18px]" />
              {n.label}
              {isActive(n.href) && <span className="absolute inset-x-2 bottom-0 h-1 rounded-t bg-k-purple" />}
            </NavLink>
          ))}
          <div className="relative" ref={exploreRef}>
            <button
              type="button"
              onClick={() => setExplore((v) => !v)}
              aria-expanded={explore}
              className={cn(
                "relative inline-flex h-16 items-center gap-1.5 px-3 text-[15px] font-bold text-k-ink/80 hover:text-k-purple",
                (explore || exploreActive) && "text-k-purple"
              )}
            >
              Explore <ChevronDown className={cn("h-4 w-4 transition-transform", explore && "rotate-180")} />
              {exploreActive && <span className="absolute inset-x-2 bottom-0 h-1 rounded-t bg-k-purple" />}
            </button>
            {explore && (
              <div className="absolute left-0 top-[60px] w-80 animate-slide-down rounded-lg border border-black/5 bg-white p-2 shadow-2xl">
                {EXPLORE.map((e) => (
                  <NavLink key={e.href} href={e.href} className="flex items-center gap-3 rounded-md p-3 hover:bg-k-purple/5">
                    <span className={cn("flex h-10 w-10 items-center justify-center rounded-md text-white", e.color)}>
                      <e.icon className="h-5 w-5" />
                    </span>
                    <span>
                      <span className="block text-[15px] font-bold text-k-ink">{e.label}</span>
                      <span className="block text-xs font-semibold text-k-ink/60">{e.sub}</span>
                    </span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <SoundToggle />
          {user ? (
            <NavLink
              href="/profile"
              className="hidden items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-bold text-k-ink hover:bg-k-purple/5 md:inline-flex"
              title="Your profile"
            >
              <Avatar emoji={profile.avatar} className="h-8 w-8 bg-k-lilac text-lg shadow-none" />
              <span className="max-w-[110px] truncate">{profile.nickname}</span>
            </NavLink>
          ) : (
            <NavLink
              href="/login"
              className="hidden items-center rounded-md px-3 py-2 text-sm font-extrabold text-k-purple hover:bg-k-purple/5 md:inline-flex"
            >
              Sign in
            </NavLink>
          )}
          <Button href="/join" variant="purple" size="sm" className="hidden sm:inline-flex">
            Enter PIN
          </Button>
          <Button href="/create" variant="green" size="sm" className="hidden sm:inline-flex">
            Create
          </Button>
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-k-ink hover:bg-black/5 lg:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle menu"
            aria-expanded={open}
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="animate-slide-down border-t border-black/5 bg-white px-4 pb-5 pt-2 shadow-xl lg:hidden">
          <div className="grid grid-cols-2 gap-2">
            {[...NAV, ...EXPLORE].map((n) => (
              <NavLink
                key={n.href}
                href={n.href}
                className={cn(
                  "flex items-center gap-2 rounded-md px-3 py-3 text-[15px] font-bold text-k-ink hover:bg-k-purple/5",
                  isActive(n.href) && "bg-k-purple/10 text-k-purple"
                )}
              >
                <n.icon className="h-5 w-5" /> {n.label}
              </NavLink>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:hidden">
            <Button href="/join" variant="purple">Enter PIN</Button>
            <Button href="/create" variant="green">Create</Button>
          </div>
          {!user && (
            <Button href="/login" variant="lilac" className="mt-2 w-full md:hidden">
              Sign in / Create account
            </Button>
          )}
        </div>
      )}
    </header>
  );
}

function Footer() {
  const cols = [
    { title: "Play", links: [["Join a game", "/join"], ["Host a room", "/host"], ["Solo practice", "/practice"]] },
    { title: "Create", links: [["Quiz Studio", "/create"], ["My games", "/library"], ["Discover", "/discover"]] },
    { title: "Learn", links: [["Modes & rules", "/modes"], ["Help / FAQ", "/faq"], ["About & Contact", "/about"], ["Privacy Policy", "/privacy"], ["Terms of Use", "/terms"]] },
  ];
  return (
    <footer className="relative overflow-hidden bg-k-purple-deep text-white">
      <Shape shape="diamond" className="absolute -right-16 -top-16 h-64 w-64 text-white/[0.04]" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo light className="text-4xl" />
          <p className="mt-4 max-w-sm text-sm font-medium leading-relaxed text-white/70">
            The Future Classroom. Learn. Play. Level Up. Create quizzes, host live rooms with a 4-digit PIN, and battle it out across 4
            competitive modes.
          </p>
          <div className="mt-5 flex gap-2">
            {(["triangle", "diamond", "circle", "square"] as const).map((s, i) => (
              <span
                key={s}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded",
                  ["bg-k-red", "bg-k-blue", "bg-k-yellow", "bg-k-green"][i]
                )}
              >
                <Shape shape={s} className="h-4 w-4 text-white" />
              </span>
            ))}
          </div>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-white/50">{c.title}</h3>
            <ul className="mt-4 space-y-2.5">
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <NavLink href={href} className="text-[15px] font-semibold text-white/85 hover:text-white hover:underline">
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs font-semibold text-white/50 sm:flex-row sm:px-6">
          <span>© {new Date().getFullYear()} Andzee! · Quiz • Compete • Discover</span>
          <span>Made for classrooms, clubs & friends</span>
        </div>
      </div>
    </footer>
  );
}

export function PageBanner({
  title,
  subtitle,
  eyebrow,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("relative overflow-hidden bg-k-purple text-white", className)}>
      <ShapesBackground />
      <div className="relative mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14">
        {eyebrow && (
          <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold uppercase tracking-wider">{eyebrow}</span>
        )}
        <h1 className="mt-3 text-3xl font-black leading-tight sm:text-5xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-base font-semibold text-white/85 sm:text-lg">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}

export function SiteLayout({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-k-gray">
      <Header active={active} />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  );
}
