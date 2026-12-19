import { useState, type FormEvent } from "react";
import { ArrowLeft, Dices } from "lucide-react";
import { cn } from "@/utils/cn";
import { Button, Logo, ShapesBackground } from "@/components/ui";
import { SoundToggle } from "@/components/Layout";
import { emitAck, savePlayerCreds } from "@/lib/liveRoom";
import { AVATARS, randomNickname } from "@/lib/meta";
import { getDeviceId, getProfile, saveProfile } from "@/lib/store";
import { navigate } from "@/lib/router";
import { sfx } from "@/lib/sound";

export default function Join({ initialPin }: { initialPin?: string }) {
  const profile = getProfile();
  const cleanInit = (initialPin || "").replace(/\D/g, "").slice(0, 4);
  const [step, setStep] = useState<"pin" | "nick">(cleanInit.length === 4 ? "nick" : "pin");
  const [pin, setPin] = useState(cleanInit);
  const [name, setName] = useState(profile.nickname === "Student" ? "" : profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar || AVATARS[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const checkPin = (e: FormEvent) => {
    e.preventDefault();
    const digits = pin.replace(/\D/g, "").slice(0, 4);
    if (digits.length !== 4) {
      setError("Game PIN must be exactly 4 numbers (e.g. 4821).");
      return;
    }
    setPin(digits);
    setError("");
    setStep("nick");
    sfx.click();
  };

  const submitJoin = async (e: FormEvent) => {
    e.preventDefault();
    const nick = name.trim();
    if (nick.length < 2) {
      setError("Please enter your name or roll number (at least 2 characters).");
      return;
    }
    setBusy(true);
    setError("");
    const res = await emitAck<{ ok?: boolean; error?: string; participantId?: string; token?: string; nickname?: string }>("player:join", {
      code: pin,
      nickname: nick,
      avatar,
      deviceId: getDeviceId(),
    });
    setBusy(false);
    if (!res?.ok || !res.token) {
      setError(res?.error || "Could not join that room. Check the 4-digit PIN and try again.");
      return;
    }
    saveProfile({ nickname: res.nickname || nick, avatar });
    savePlayerCreds({
      code: pin,
      participantId: res.participantId || "",
      token: res.token,
      nickname: res.nickname || nick,
      avatar,
    });
    sfx.join();
    navigate(`/room/${pin}?role=player`);
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center overflow-hidden bg-k-purple text-white">
      <ShapesBackground intense />
      {error && (
        <div role="alert" className="absolute inset-x-0 top-0 z-30 animate-slide-down bg-k-wrong px-4 py-3 text-center font-bold shadow-lg">
          {error}
        </div>
      )}
      <div className="absolute right-3 z-20 flex gap-2" style={{ top: error ? 56 : 12 }}>
        <SoundToggle light />
      </div>

      <div className="relative z-10 flex w-full flex-1 flex-col items-center justify-center px-4 py-16">
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }} aria-label="Andzee home">
          <Logo light className="mb-8 text-6xl sm:text-7xl" />
        </a>

        {step === "pin" ? (
          <form onSubmit={checkPin} className="w-full max-w-xs animate-zoom-in space-y-2.5 rounded-lg bg-white p-4 shadow-2xl">
            <input
              id="join-code"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, "").slice(0, 4));
                setError("");
              }}
              inputMode="numeric"
              maxLength={4}
              placeholder="4-digit Game PIN"
              aria-label="Game PIN"
              autoFocus
              autoComplete="off"
              className="h-12 w-full rounded border-2 border-black/20 text-center text-xl font-black tracking-[0.3em] text-k-ink placeholder:tracking-normal placeholder:font-bold placeholder:text-k-ink/40 focus:border-k-purple focus:outline-none"
            />
            <Button type="submit" variant="dark" className="h-12 w-full">
              Enter
            </Button>
          </form>
        ) : (
          <form onSubmit={(e) => void submitJoin(e)} className="w-full max-w-sm animate-zoom-in rounded-lg bg-white p-4 text-k-ink shadow-2xl">
            <div className="mb-3 rounded-md bg-k-gray px-3 py-2 text-center">
              <div className="text-xs font-bold text-k-ink/60">Joining Game PIN</div>
              <div className="text-2xl font-black tracking-[0.15em] text-k-purple">{pin}</div>
            </div>

            <div className="mb-2 text-center text-xs font-extrabold uppercase tracking-wider text-k-ink/55">Choose Avatar</div>
            <div className="grid grid-cols-6 gap-1.5 pb-3">
              {AVATARS.slice(0, 12).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAvatar(a)}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-full text-xl transition cursor-pointer",
                    avatar === a ? "bg-k-purple ring-4 ring-k-purple/25" : "bg-k-gray hover:bg-k-lilac"
                  )}
                  aria-label={`Avatar ${a}`}
                  aria-pressed={avatar === a}
                >
                  {a}
                </button>
              ))}
            </div>

            <div className="mt-1 flex gap-2">
              <input
                id="join-nick"
                value={name}
                onChange={(e) => {
                  setName(e.target.value.slice(0, 20));
                  setError("");
                }}
                placeholder="Name / Roll No."
                aria-label="Name"
                autoFocus
                maxLength={20}
                className="h-12 min-w-0 flex-1 rounded border-2 border-black/20 px-3 text-center text-lg font-extrabold text-k-ink placeholder:text-k-ink/40 focus:border-k-purple focus:outline-none"
              />
              <button
                id="join-random-name"
                type="button"
                onClick={() => { setName(randomNickname()); setError(""); }}
                className="flex h-12 w-12 items-center justify-center rounded border-2 border-black/10 text-k-purple hover:bg-k-lilac"
                title="Random safe name"
                aria-label="Random safe name"
              >
                <Dices className="h-5 w-5" />
              </button>
            </div>
            <Button id="join-submit-btn" type="submit" variant="dark" className="mt-2.5 h-12 w-full" disabled={busy}>
              {busy ? "Joining…" : "OK, go!"}
            </Button>
            <button
              type="button"
              onClick={() => { setStep("pin"); setError(""); }}
              className="mx-auto mt-3 flex items-center gap-1 text-sm font-bold text-k-ink/60 hover:text-k-purple"
            >
              <ArrowLeft className="h-4 w-4" /> Different PIN
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-xs font-semibold text-white/75">
          Students join from any phone, tablet, or laptop with the 4-digit PIN.
        </div>
      </div>
    </div>
  );
}
