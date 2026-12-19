import { PageBanner, SiteLayout } from "@/components/Layout";

export function FaqPage() {
  const items = [
    ["How do students join from their own phones?", "Open Andzee on any phone, tap Play (or go to /join), enter the 4-digit Game PIN shown on the teacher's screen, pick an avatar and enter your name or roll number."],
    ["Are my quizzes saved if I switch computers?", "Yes! Sign in with a teacher account and every quiz saves directly to the cloud database — open the same account from home or a college lab computer."],
    ["How do anti-cheat alerts work?", "During active questions, browser tab switches, window focus changes, and fullscreen exits are sent live to the Host's alert center. The host can Dismiss, Warn, or Kick players, lock the room, and enable shuffled options/questions. Browser monitoring cannot inspect other apps or private device activity."],
    ["Can I assign a quiz as homework?", "Yes! Open My Games (/library), click Assign on any quiz, optionally set a deadline, and share the generated /challenge/PIN link. View per-student scores and per-question % correct anytime."],
    ["How do I export a teacher report?", "At the end of any live quiz podium, click Download Report CSV to get a two-section Excel-ready report with Student Summary and per-question % correct breakdown."],
  ];
  return (
    <SiteLayout active="/faq">
      <PageBanner eyebrow="Help" title="Help &amp; FAQ" subtitle="Quick answers for teachers, hosts, and students." />
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-10 sm:px-6">
        {items.map(([q, a]) => (
          <div key={q} className="rounded-lg bg-white p-5 card-shadow">
            <h2 className="text-lg font-black text-k-ink">{q}</h2>
            <p className="mt-1.5 text-sm font-semibold leading-relaxed text-k-ink/70">{a}</p>
          </div>
        ))}
      </div>
    </SiteLayout>
  );
}

export function AboutPage() {
  return (
    <SiteLayout active="/about">
      <PageBanner eyebrow="About" title="ANDZEE • EdTech" subtitle="The Future Classroom. Learn. Play. Level Up. — Quiz • Compete • Discover." />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-10 sm:px-6">
        <div className="rounded-lg bg-white p-6 card-shadow space-y-3">
          <h2 className="text-2xl font-black">Built for real classrooms</h2>
          <p className="font-semibold leading-relaxed text-k-ink/75">
            Andzee lets teachers build rich interactive quizzes with images, videos, explanations, polls, word clouds, sliders, ordering, and typed answers — then host live rooms with a simple 4-digit PIN or assign self-paced homework challenges.
          </p>
        </div>
        <div className="rounded-lg bg-white p-6 card-shadow space-y-2">
          <h2 className="text-xl font-black">Contact &amp; Feedback</h2>
          <p className="text-sm font-semibold text-k-ink/75">
            For classroom setup help, bug reports, or feedback, reach out to the Andzee team via your institution administrator or email <a href="mailto:support@andzee.edu" className="text-k-purple hover:underline">support@andzee.edu</a>.
          </p>
        </div>
      </div>
    </SiteLayout>
  );
}

export function PrivacyPage() {
  return (
    <SiteLayout active="/privacy">
      <PageBanner eyebrow="Legal" title="Privacy Policy" subtitle="Clear, student-safe privacy standards." />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-10 sm:px-6">
        <div className="rounded-lg bg-white p-6 card-shadow space-y-3 text-sm font-semibold leading-relaxed text-k-ink/75">
          <p>Andzee stores only what is needed to run quizzes and classrooms: teacher account credentials (hashed passwords or OAuth tokens), created quizzes, homework submissions, and live game scores.</p>
          <p>Students joining with a 4-digit PIN do not need an account. During active live questions, browser focus/tab-switch and fullscreen-exit events are reported only to the room host for classroom fair-play checks; Andzee never accesses private apps, files, messages, camera, or microphone.</p>
          <p>Teachers may delete their quizzes and accounts at any time from their Profile or Library.</p>
        </div>
      </div>
    </SiteLayout>
  );
}

export function TermsPage() {
  return (
    <SiteLayout active="/terms">
      <PageBanner eyebrow="Legal" title="Terms of Use" subtitle="Rules for keeping Andzee safe and enjoyable for everyone." />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-10 sm:px-6">
        <div className="rounded-lg bg-white p-6 card-shadow space-y-3 text-sm font-semibold leading-relaxed text-k-ink/75">
          <p>By using Andzee, you agree to keep quizzes, display names, and classroom interactions respectful and free of harassment, profanity, or illegal content.</p>
          <p>Hosts are responsible for managing their rooms, locking rooms when ready, and moderating participants using the built-in Warn and Kick controls.</p>
          <p>Andzee is provided as-is for educational and community quiz competitions without ads or paywalls.</p>
        </div>
      </div>
    </SiteLayout>
  );
}
