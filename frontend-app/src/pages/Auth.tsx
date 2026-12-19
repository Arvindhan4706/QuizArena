import { useState, type FormEvent } from "react";
import { Button, Logo, ShapesBackground, toast } from "@/components/ui";
import { apiFetch, type AuthUser } from "@/lib/api";
import { refreshQuizzes, setAuthUser } from "@/lib/store";
import { navigate } from "@/lib/router";

export default function Auth({ mode, nextPath }: { mode: "login" | "register"; nextPath?: string | null }) {
  const isReg = mode === "register";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
