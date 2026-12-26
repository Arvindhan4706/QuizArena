import { useEffect, useState, type FormEvent } from "react";
import { Button, Logo, ShapesBackground, toast } from "@/components/ui";
import { apiFetch, type AuthUser } from "@/lib/api";
import { refreshQuizzes, setAuthUser } from "@/lib/store";
import { navigate } from "@/lib/router";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured: "Google sign-in is not configured on this server yet. Use email & password or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
  google_auth_failed: "Google sign-in could not be completed. Please try again.",
};

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

export default function Auth({ mode, nextPath }: { mode: "login" | "register"; nextPath?: string | null }) {
  const isReg = mode === "register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get("oauth_error");
    if (oauthErr) {
      setError(OAUTH_ERROR_MESSAGES[oauthErr] || "Google sign-in failed. Please try again.");
    }
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await apiFetch<{ ok?: boolean; error?: string; user?: AuthUser; sessionToken?: string }>(
      isReg ? "/api/auth/register" : "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify(isReg ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password }),
      }
    );
    setBusy(false);
    if (!res.ok || !res.data.user) {
      setError(res.data.error || "Could not sign in. Please check your details.");
      return;
    }
    setAuthUser(res.data.user, res.data.sessionToken);
    await refreshQuizzes().catch(() => {});
    toast(isReg ? "Account created! Welcome to Andzee!" : "Welcome back!", "success");
    navigate(nextPath && nextPath.startsWith("/") ? nextPath : "/library");
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-k-purple px-4 py-12 text-white">
      <ShapesBackground intense />
      {error && (
        <div role="alert" className="absolute inset-x-0 top-0 z-30 animate-slide-down bg-k-wrong px-4 py-3 text-center font-bold shadow-lg">
          {error}
        </div>
      )}
      <div className="relative z-10 w-full max-w-sm text-center">
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }} aria-label="Andzee home">
          <Logo light className="mb-6 text-6xl" />
        </a>
        <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-lg bg-white p-5 text-left text-k-ink shadow-2xl">
          <h1 className="text-center text-2xl font-black">{isReg ? "Create Teacher Account" : "Sign in to Andzee"}</h1>
          <p className="text-center text-xs font-semibold text-k-ink/60">
            Save quizzes in the cloud &amp; host live rooms from any computer.
          </p>
          {isReg && (
            <div>
              <label className="mb-1 block text-xs font-extrabold uppercase text-k-ink/60" htmlFor="auth-name">Full Name</label>
              <input id="auth-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Andrew Sir" className="h-11 w-full rounded border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none" />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase text-k-ink/60" htmlFor="auth-email">Email</label>
            <input id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teacher@school.edu" className="h-11 w-full rounded border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold uppercase text-k-ink/60" htmlFor="auth-pass">Password</label>
            <input id="auth-pass" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder={isReg ? "Min 10 chars, upper, lower, number" : "Your password"} className="h-11 w-full rounded border-2 border-black/15 px-3 font-bold focus:border-k-purple focus:outline-none" />
          </div>
          <Button type="submit" variant="green" className="h-12 w-full" disabled={busy}>
            {busy ? "Please wait…" : isReg ? "Create Account" : "Sign in"}
          </Button>
          <div className="flex items-center gap-3 py-1">
            <span className="h-px flex-1 bg-black/10" />
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-k-ink/45">or</span>
            <span className="h-px flex-1 bg-black/10" />
          </div>
          <a
            id="google-signin-btn"
            href="/api/auth/google"
            className="flex h-12 w-full items-center justify-center gap-2.5 rounded-md border-2 border-black/15 bg-white px-4 text-sm font-extrabold text-k-ink shadow-sm transition hover:bg-k-gray"
          >
            <GoogleIcon />
            <span>{isReg ? "Sign up with Google" : "Continue with Google"}</span>
          </a>
          <div className="pt-2 text-center text-xs font-bold text-k-ink/70">
            {isReg ? "Already have an account? " : "New to Andzee? "}
            <a
              href={isReg ? "/login" : "/register"}
              onClick={(e) => {
                e.preventDefault();
                navigate(`${isReg ? "/login" : "/register"}${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ""}`);
              }}
              className="text-k-purple hover:underline"
            >
              {isReg ? "Sign in" : "Create one free"}
            </a>
          </div>
        </form>
      </div>
    </div>
  );
}

export function VerifyEmailPage({ token }: { token: string | null }) {
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email address…");

  useEffect(() => {
    let alive = true;
    const t = (token || "").trim();
    if (t.length < 16) {
      setStatus("error");
      setMessage("Verification link is invalid or missing a token.");
      return;
    }
    apiFetch<{ ok: boolean; message?: string; error?: string }>("/api/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token: t }),
    })
      .then((res) => {
        if (!alive) return;
        if (res.ok && res.data.ok) {
          setStatus("ok");
          setMessage(res.data.message || "Email address verified successfully.");
        } else {
          setStatus("error");
          setMessage(res.data.error || "Verification link is invalid or expired.");
        }
      })
      .catch(() => {
        if (!alive) return;
        setStatus("error");
        setMessage("Could not verify your email right now. Please try again.");
      });
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-k-purple px-4 py-12 text-white">
      <ShapesBackground intense />
      <div className="relative z-10 w-full max-w-md rounded-xl bg-white p-6 text-center text-k-ink shadow-2xl">
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }} className="inline-block">
          <Logo className="text-4xl" />
        </a>
        <h1 className="mt-4 text-2xl font-black">
          {status === "loading" ? "Verifying email…" : status === "ok" ? "Email verified!" : "Verification failed"}
        </h1>
        <p className="mt-2 text-sm font-semibold text-k-ink/70">{message}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="purple" onClick={() => navigate(status === "ok" ? "/library" : "/login")}>
            {status === "ok" ? "Go to My Games" : "Sign in"}
          </Button>
          <Button variant="lilac" onClick={() => navigate("/")}>Home</Button>
        </div>
      </div>
    </div>
  );
}
