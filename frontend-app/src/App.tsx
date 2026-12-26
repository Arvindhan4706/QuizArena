import { useEffect, type ReactNode } from "react";
import { useRoute } from "@/lib/router";
import { Button, Shape, Toaster } from "@/components/ui";
import { SiteLayout } from "@/components/Layout";
import Home from "@/pages/Home";
import Join from "@/pages/Join";
import Host from "@/pages/Host";
import Practice from "@/pages/Practice";
import Discover from "@/pages/Discover";
import Modes from "@/pages/Modes";
import Studio from "@/pages/Studio";
import Library from "@/pages/Library";
import Profile from "@/pages/Profile";
import LiveRoom from "@/pages/LiveRoom";
import Auth, { VerifyEmailPage } from "@/pages/Auth";
import Challenge from "@/pages/Challenge";
import { AboutPage, FaqPage, PrivacyPage, TermsPage } from "@/pages/InfoPages";

const TITLES: Record<string, string> = {
  "/": "Andzee! — The Future Classroom · Live Multiplayer Quiz Games",
  "/join": "Enter Game PIN — Andzee!",
  "/host": "Host a Live Room — Andzee!",
  "/practice": "Solo Practice — Andzee!",
  "/discover": "Discover Quizzes — Andzee!",
  "/modes": "Game Modes & Rules — Andzee!",
  "/create": "Quiz Studio — Andzee!",
  "/library": "My Games — Andzee!",
  "/profile": "Profile & Rankings — Andzee!",
  "/login": "Sign In — Andzee!",
  "/register": "Create Account — Andzee!",
  "/verify-email": "Verify Email — Andzee!",
  "/faq": "Help & FAQ — Andzee!",
  "/about": "About & Contact — Andzee!",
  "/privacy": "Privacy Policy — Andzee!",
  "/terms": "Terms of Use — Andzee!",
};

export default function App() {
  const { path, params, hash } = useRoute();

  useEffect(() => {
    if (path.startsWith("/room/")) document.title = `Live Room ${path.slice(6)} — Andzee!`;
    else if (path.startsWith("/challenge/")) document.title = "Homework Challenge — Andzee!";
    else document.title = TITLES[path] || "Andzee!";
  }, [path]);

  let page: ReactNode;
  if (path.startsWith("/room/")) {
    const code = path.slice(6).replace(/\D/g, "").slice(0, 4);
    page = <LiveRoom key={code + (params.get("role") || "")} code={code} roleParam={params.get("role")} />;
  } else if (path === "/challenge" || path.startsWith("/challenge/")) {
    const code = path.startsWith("/challenge/") ? path.slice(11).replace(/\D/g, "").slice(0, 4) : params.get("code") || undefined;
    page = <Challenge key={hash} code={code} showResults={params.get("results") === "1"} />;
  } else {
    switch (path) {
      case "/":
        page = (
          <SiteLayout active="/">
            <Home />
          </SiteLayout>
        );
        break;
      case "/join":
        page = <Join key={hash} initialPin={params.get("pin") || params.get("code") || undefined} />;
        break;
      case "/host":
        page = <Host key={hash} params={params} />;
        break;
      case "/practice":
        page = <Practice key={hash} params={params} />;
        break;
      case "/discover":
        page = <Discover params={params} />;
        break;
      case "/modes":
        page = <Modes />;
        break;
      case "/create":
        page = <Studio key={hash} params={params} />;
        break;
      case "/library":
        page = <Library />;
        break;
      case "/profile":
      case "/collection":
      case "/settings":
      case "/history":
        page = <Profile />;
        break;
      case "/login":
        page = <Auth mode="login" nextPath={params.get("next")} />;
        break;
      case "/register":
        page = <Auth mode="register" nextPath={params.get("next")} />;
        break;
      case "/verify-email":
        page = <VerifyEmailPage token={params.get("token")} />;
        break;
      case "/faq":
        page = <FaqPage />;
        break;
      case "/about":
        page = <AboutPage />;
        break;
      case "/privacy":
        page = <PrivacyPage />;
        break;
      case "/terms":
        page = <TermsPage />;
        break;
      default:
        page = (
          <SiteLayout active="">
            <NotFound />
          </SiteLayout>
        );
    }
  }

  return (
    <>
      {page}
      <Toaster />
    </>
  );
}

function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <div className="flex gap-2">
        {(["triangle", "diamond", "circle", "square"] as const).map((s, i) => (
          <span
            key={s}
            className={`flex h-14 w-14 animate-bob items-center justify-center rounded-md ${["bg-k-red", "bg-k-blue", "bg-k-yellow", "bg-k-green"][i]}`}
            style={{ animationDelay: `${i * 0.12}s` }}
          >
            <Shape shape={s} className="h-7 w-7 text-white" />
          </span>
        ))}
      </div>
      <h1 className="mt-8 text-4xl font-black">Oops! Wrong answer.</h1>
      <p className="mt-2 font-semibold text-k-ink/60">We couldn't find that page. Let's get you back in the game.</p>
      <div className="mt-6 flex gap-2">
        <Button href="/" variant="purple">Go home</Button>
        <Button href="/join" variant="dark">Enter a PIN</Button>
      </div>
    </div>
  );
}
