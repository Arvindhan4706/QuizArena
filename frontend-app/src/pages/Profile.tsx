import { useEffect, useState } from "react";
import { Award, Dices, Flame, Gamepad2, LogOut, Medal, Radio, Target, Trophy } from "lucide-react";
import { cn } from "@/utils/cn";
import { Avatar, Button, toast } from "@/components/ui";
import { PageBanner, SiteLayout } from "@/components/Layout";
import { getAuthUser, getHistory, getProfile, saveProfile, signOut, useStoreVersion } from "@/lib/store";
import { AVATARS, MODE_META, fmt, ordinal, randomNickname, timeAgo } from "@/lib/meta";
import { refreshRankings, weeklyRankings } from "@/lib/rankings";
import { navigate } from "@/lib/router";

export default function Profile() {
  useStoreVersion();
  const user = getAuthUser();
  const profile = getProfile();
  const [name, setName] = useState(profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [, setRankTick] = useState(0);
  useEffect(() => {
    refreshRankings().then(() => setRankTick((v) => v + 1)).catch(() => {});
  }, []);
  const history = getHistory();
  const played = history.filter((h) => h.role === "player");
  const hosted = history.filter((h) => h.role === "host").length;
  const wins = played.filter((h) => h.rank === 1).length;
  const podiums = played.filter((h) => h.rank > 0 && h.rank <= 3).length;
  const totalQ = played.reduce((s, h) => s + h.total, 0);
  const correct = played.reduce((s, h) => s + h.correct, 0);
  const best = played.reduce((m, h) => Math.max(m, h.bestStreak), 0);
  const points = Number(user?.stats?.totalScore ?? played.reduce((s, h) => s + h.score, 0));
  const rankings = weeklyRankings();
  const myPos = rankings.findIndex((r) => r.me) + 1;

  const save = () => {
    const nick = name.trim();
    if (!nick) return toast("Nickname can't be empty", "error");
    saveProfile({ nickname: nick, avatar });
    toast("Profile saved", "success");
  };

  const stats = [
    { label: "Games played", value: played.length, icon: Gamepad2, c: "bg-k-purple" },
    { label: "Wins", value: wins, icon: Trophy, c: "bg-k-yellow" },
    { label: "Podiums", value: podiums, icon: Medal, c: "bg-k-orange" },
    { label: "Accuracy", value: totalQ ? `${Math.round((correct / totalQ) * 100)}%` : "—", icon: Target, c: "bg-k-green" },
    { label: "Best streak", value: best, icon: Flame, c: "bg-k-red" },
    { label: "Games hosted", value: hosted, icon: Radio, c: "bg-k-blue" },
  ];

  return (
    <SiteLayout active="/profile">
      <PageBanner
        eyebrow="Profile & rankings"
        title={
          <span className="flex items-center gap-4">
            <Avatar emoji={profile.avatar} className="h-16 w-16 text-4xl sm:h-20 sm:w-20 sm:text-5xl" />
            {profile.nickname}
          </span>
        }
        subtitle={user ? `${user.email || "Cloud account"} · ${fmt(points)} pts${myPos > 0 ? ` · rank #${myPos}` : ""}` : "Sign in to sync quizzes & scores across devices"}
      >
        <div className="mt-4 flex flex-wrap gap-2">
          {user ? (
            <Button variant="glass" size="sm" onClick={async () => { await signOut(); toast("Signed out"); navigate("/"); }}>
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          ) : (
            <>
              <Button href="/login?next=/profile" variant="white" size="sm" className="text-k-ink">Sign in</Button>
              <Button href="/register?next=/profile" variant="green" size="sm">Create account</Button>
            </>
          )}
        </div>
      </PageBanner>
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-6">
          <section className="rounded-lg bg-white p-5 card-shadow">
            <h2 className="text-lg font-black">Edit profile</h2>
            <label className="mt-4 block text-sm font-extrabold" htmlFor="pname">
              Nickname
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="pname"
                value={name}
                maxLength={16}
                onChange={(e) => setName(e.target.value)}
                className="h-11 min-w-0 flex-1 rounded-md border-2 border-black/10 px-3 font-extrabold focus:border-k-purple focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setName(randomNickname())}
                className="flex h-11 w-11 items-center justify-center rounded-md border-2 border-black/10 text-k-purple hover:bg-k-lilac"
                aria-label="Random nickname"
              >
                <Dices className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 text-sm font-extrabold">Avatar</div>
            <div className="mt-2 grid grid-cols-8 gap-1.5">
              {AVATARS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAvatar(a)}
                  aria-pressed={avatar === a}
                  className={cn("flex aspect-square items-center justify-center rounded-full text-xl", avatar === a ? "bg-k-purple ring-4 ring-k-purple/20" : "bg-k-gray hover:bg-k-lilac")}
                >
                  {a}
                </button>
              ))}
            </div>
            <Button variant="green" className="mt-5 w-full" onClick={save}>
              Save profile
            </Button>
          </section>

          <section className="grid grid-cols-2 gap-3">
            {stats.map((s) => (
              <div key={s.label} className="rounded-lg bg-white p-4 card-shadow">
                <span className={cn("flex h-9 w-9 items-center justify-center rounded-md text-white", s.c)}>
                  <s.icon className="h-5 w-5" />
                </span>
                <div className="mt-2 text-2xl font-black">{s.value}</div>
                <div className="text-xs font-bold text-k-ink/55">{s.label}</div>
              </div>
            ))}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-lg bg-white p-5 card-shadow">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-black">
                <Award className="h-6 w-6 text-k-yellow" /> Weekly rankings
              </h2>
              <span className="text-xs font-bold text-k-ink/50">Resets every 7 days</span>
            </div>
            {rankings.length > 0 ? (
              <ol className="mt-4 space-y-1.5">
                {rankings.map((r, i) => (
                  <li key={r.name + i} className={cn("flex items-center gap-3 rounded-md px-3 py-2.5", r.me ? "bg-k-purple text-white" : i % 2 ? "bg-white" : "bg-k-gray")}>
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-black",
                        i === 0 ? "bg-k-gold text-k-ink" : i === 1 ? "bg-k-silver text-k-ink" : i === 2 ? "bg-k-bronze text-white" : r.me ? "bg-white text-k-purple" : "bg-black/5"
                      )}
                    >
                      {i + 1}
                    </span>
                    <Avatar emoji={r.avatar} className="h-8 w-8 text-lg" />
                    <span className="min-w-0 flex-1 truncate font-extrabold">
                      {r.name} {r.me && <span className="text-xs opacity-75">(you)</span>}
                    </span>
                    <span className="hidden text-xs font-bold opacity-60 sm:inline">{r.games} {r.games === 1 ? "game" : "games"}</span>
                    <span className="w-20 text-right font-black tabular-nums">{fmt(r.points)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="mt-4 rounded-md bg-k-gray p-6 text-center text-sm font-bold text-k-ink/60">
                No completed live match rankings yet. Finish a game to appear here.
              </div>
            )}
            <p className="mt-3 text-xs font-semibold text-k-ink/50">
              Real scores only — no placeholder XP or demo accounts.
            </p>
          </section>

          <section className="rounded-lg bg-white p-5 card-shadow">
            <h2 className="text-xl font-black">Recent games</h2>
            {history.length === 0 ? (
              <div className="py-8 text-center">
                <div className="text-5xl">🎮</div>
                <p className="mt-2 font-semibold text-k-ink/60">No games yet. Play one and your results will show up here.</p>
                <div className="mt-4 flex justify-center gap-2">
                  <Button href="/practice" variant="green">
                    Solo practice
                  </Button>
                  <Button href="/join" variant="purple">
                    Join with PIN
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-black/5">
                {history.slice(0, 15).map((h) => (
                  <li key={h.id + h.role} className="flex items-center gap-3 py-3">
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-sm font-black text-white",
                        h.role === "host" ? "bg-k-blue" : h.rank === 1 ? "bg-k-gold !text-k-ink" : h.rank <= 3 ? "bg-k-orange" : "bg-k-purple-light"
                      )}
                    >
                      {h.role === "host" ? <Radio className="h-5 w-5" /> : ordinal(h.rank)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-extrabold">{h.quizTitle}</div>
                      <div className="text-xs font-bold text-k-ink/55">
                        <span style={{ color: MODE_META[h.mode].hex }}>{MODE_META[h.mode].name}</span> · {h.players} players · {timeAgo(h.playedAt)}
                      </div>
                    </div>
                    {h.role === "player" ? (
                      <div className="text-right">
                        <div className="font-black tabular-nums">{fmt(h.score)}</div>
                        <div className="text-xs font-bold text-k-ink/55">
                          {h.correct}/{h.total} correct
                        </div>
                      </div>
                    ) : (
                      <span className="rounded bg-blue-50 px-2 py-1 text-xs font-extrabold text-k-blue">Hosted</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </SiteLayout>
  );
}
