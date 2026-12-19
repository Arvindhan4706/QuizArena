import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";
import { COVER_THEMES, getYoutubeEmbed, isImageUrl, isVideoUrl, type ShapeName } from "@/lib/meta";
import { navigate } from "@/lib/router";
import type { QuizCover } from "@/lib/types";

/* ---------------- shapes ---------------- */

export function Shape({ shape, className }: { shape: ShapeName; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="currentColor">
      {shape === "triangle" && <path d="M16 3.5 29.5 27.5H2.5Z" strokeLinejoin="round" />}
      {shape === "diamond" && <path d="M16 1.5 30.5 16 16 30.5 1.5 16Z" />}
      {shape === "circle" && <circle cx="16" cy="16" r="13.5" />}
      {shape === "square" && <rect x="3.5" y="3.5" width="25" height="25" />}
    </svg>
  );
}

export function Logo({ className, light = false }: { className?: string; light?: boolean }) {
  return (
    <span
      className={cn("inline-block select-none font-black leading-none", light ? "text-white" : "text-k-purple", className)}
      style={{ letterSpacing: "-0.045em" }}
    >
      Andzee<span className="text-k-gold">!</span>
    </span>
  );
}

export function ShapesBackground({ className, intense = false }: { className?: string; intense?: boolean }) {
  const a = intense ? "bg-black/15" : "bg-black/10";
  return (
    <div className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)} aria-hidden="true">
      <div className={cn("absolute -left-28 -top-28 h-80 w-80 animate-float-rev", a)} />
      <div className="absolute -right-24 top-[18%] h-72 w-72 animate-float rounded-full bg-white/[0.06]" />
      <div className={cn("absolute -bottom-36 left-[22%] h-96 w-96 animate-float rounded-full", a)} />
      <Shape shape="triangle" className="absolute -bottom-6 right-[10%] h-60 w-60 animate-float-rev text-white/[0.05]" />
      <div className="absolute left-[6%] top-[52%] h-24 w-24 rotate-12 animate-float bg-white/[0.05]" />
      <Shape shape="circle" className="absolute right-[34%] top-[6%] h-16 w-16 animate-bob text-white/[0.07]" />
    </div>
  );
}

/* ---------------- buttons ---------------- */

const VARIANTS = {
  dark: "bg-k-ink text-white",
  white: "bg-white text-k-ink",
  purple: "bg-k-purple text-white",
  green: "bg-k-green text-white",
  blue: "bg-k-blue text-white",
  red: "bg-k-red text-white",
  yellow: "bg-k-yellow text-white",
  lilac: "bg-k-lilac text-k-purple",
  ghost: "bg-transparent text-current !shadow-none hover:bg-black/5",
  glass: "bg-white/15 text-white hover:bg-white/25 !shadow-none",
} as const;

const SIZES = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-5 text-[15px]",
  lg: "h-14 px-7 text-lg",
  xl: "h-16 px-8 text-xl",
} as const;

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  href?: string;
};

export function Button({ variant = "dark", size = "md", className, href, children, ...rest }: BtnProps) {
  const cls = cn(
    "btn-3d inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-bold disabled:cursor-not-allowed disabled:opacity-50",
    SIZES[size],
    VARIANTS[variant],
    className
  );
  if (href) {
    const clean = href.startsWith("#") ? href.slice(1) : href;
    return (
      <a
        href={clean}
        onClick={(e) => {
          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && clean.startsWith("/")) {
            e.preventDefault();
            navigate(clean);
          }
        }}
        className={cls}
      >
        {children}
      </a>
    );
  }
  return (
    <button type="button" className={cls} {...rest}>
      {children}
    </button>
  );
}

/* ---------------- modal ---------------- */

export function Modal({
  open,
  onClose,
  children,
  className,
  title,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={cn(
          "relative max-h-[92vh] w-full max-w-lg animate-zoom-in overflow-y-auto rounded-t-2xl bg-white text-k-ink shadow-2xl sm:rounded-xl",
          className
        )}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {title && (
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-black/10 bg-white px-5 py-4">
            <h2 className="text-lg font-extrabold">{title}</h2>
            <button onClick={onClose} className="rounded-full p-1.5 text-k-ink/60 hover:bg-black/5 hover:text-k-ink" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/* ---------------- toasts ---------------- */

type ToastItem = { id: number; msg: string; tone: "success" | "error" | "info" };
let toasts: ToastItem[] = [];
const toastSubs = new Set<(t: ToastItem[]) => void>();
const notify = () => toastSubs.forEach((fn) => fn(toasts));

export function toast(msg: string, tone: ToastItem["tone"] = "info") {
  const t = { id: Date.now() + Math.random(), msg, tone };
  toasts = [...toasts, t].slice(-3);
  notify();
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    notify();
  }, 3200);
}

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>(toasts);
  useEffect(() => {
    toastSubs.add(setList);
    return () => {
      toastSubs.delete(setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[300] flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto animate-fade-up rounded-md px-5 py-3 text-sm font-bold text-white shadow-xl",
            t.tone === "success" && "bg-k-green",
            t.tone === "error" && "bg-k-red",
            t.tone === "info" && "bg-k-ink"
          )}
        >
          {t.msg}
        </div>
      ))}
    </div>
  );
}

/* ---------------- media ---------------- */

export function CoverArt({
  cover,
  className,
  emojiClass = "text-6xl",
}: {
  cover: QuizCover;
  className?: string;
  emojiClass?: string;
}) {
  const [imgErr, setImgErr] = useState(false);
  return (
    <div
      className={cn("relative flex items-center justify-center overflow-hidden", className)}
      style={{ background: COVER_THEMES[cover.theme % COVER_THEMES.length] }}
    >
      {cover.imageUrl && !imgErr ? (
        <img src={cover.imageUrl} alt="" onError={() => setImgErr(true)} className="h-full w-full object-cover" />
      ) : (
        <>
          <Shape shape="circle" className="absolute -right-6 -top-6 h-24 w-24 text-white/10" />
          <Shape shape="triangle" className="absolute -bottom-5 -left-4 h-20 w-20 text-black/10" />
          <span className={cn("relative drop-shadow-[0_6px_10px_rgba(0,0,0,0.25)]", emojiClass)}>{cover.emoji}</span>
        </>
      )}
    </div>
  );
}

export function MediaView({ media, className, emojiClass = "text-7xl sm:text-8xl" }: { media?: string; className?: string; emojiClass?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [media]);
  if (!media) return null;
  if (isVideoUrl(media)) {
    const yt = getYoutubeEmbed(media);
    if (yt) {
      return (
        <iframe
          src={yt}
          title="Question video"
          allowFullScreen
          className={cn("aspect-video w-full max-w-md rounded-md border-0 shadow-lg", className)}
        />
      );
    }
    return <video src={media} controls className={cn("max-h-56 w-full max-w-md rounded-md bg-black shadow-lg", className)} />;
  }
  if (isImageUrl(media)) {
    if (broken) {
      return (
        <div role="alert" className={cn("rounded-md bg-white/15 px-3 py-2 text-xs font-extrabold text-white/90", className)}>
          Image unavailable
        </div>
      );
    }
    return <img src={media} alt="" onError={() => setBroken(true)} className={cn("max-h-full max-w-full rounded-md object-contain shadow-lg", className)} />;
  }
  return (
    <div className={cn("flex items-center justify-center", className)}>
      <span className={cn("animate-pop-in drop-shadow-[0_8px_16px_rgba(0,0,0,0.3)]", emojiClass)}>{media}</span>
    </div>
  );
}

export function Avatar({ emoji, className }: { emoji: string; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-white shadow-sm", className)}>
      <span className="leading-none">{emoji}</span>
    </span>
  );
}

/* ---------------- hooks ---------------- */

/** Re-renders on an interval and returns Date.now(). */
export function useNow(active = true, interval = 100) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), interval);
    return () => window.clearInterval(id);
  }, [active, interval]);
  return now;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-block h-10 w-10 animate-spin rounded-full border-4 border-white/30 border-t-white", className)}
      aria-label="Loading"
    />
  );
}
