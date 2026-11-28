'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, ArrowUp, Clock3, Flame, Gamepad2, Search, Sparkles, Users, Zap } from 'lucide-react';
import { featuredQuizzes, formatPlays, type Quiz } from '@/lib/data';
import { readPrivateQuizzes } from '@/lib/storage';

const filters = ['All games', 'Science', 'Culture', 'Math', 'History', 'Tech'];
const colors = ['art-lime', 'art-violet', 'art-coral', 'art-blue', 'art-pink', 'art-yellow'];
const artMarks = ['✦', '⌘', '∿', '◈', '✳', '⏣'];

export default function HomePage() {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('All games');
  const [privateQuizzes, setPrivateQuizzes] = useState<Quiz[]>([]);
  useEffect(() => setPrivateQuizzes(readPrivateQuizzes()), []);

  const quizzes = useMemo(() => [...privateQuizzes, ...featuredQuizzes], [privateQuizzes]);
  const visible = quizzes.filter((quiz) => {
    const matchesFilter = activeFilter === 'All games' || quiz.subject.toLowerCase() === activeFilter.toLowerCase();
    const matchesQuery = `${quiz.title} ${quiz.description} ${quiz.category} ${quiz.creator}`.toLowerCase().includes(query.toLowerCase());
    return matchesFilter && matchesQuery;
  });

  return <div className="home-page">
    <section className="hero-panel">
      <div className="hero-topline"><span className="eyebrow"><Sparkles size={13} /> YOUR NEXT “ONE MORE ROUND”</span><span className="hero-index">01 <i>/</i> 05</span></div>
      <div className="hero-copy">
        <p className="hero-kicker">LEARN LOUD. PLAY PROUD.</p>
        <h1>Brainpower<br /><span>looks good</span><br />on you<span className="hero-period">.</span></h1>
        <p className="hero-subtitle">Your people. Your questions. One very competitive group chat.</p>
        <div className="hero-ctas"><Link href="/join" className="button button-lime">Jump into a game <ArrowRight size={17} /></Link><Link href="/host" className="hero-secondary">Host your own <ArrowUpRight size={15} /></Link></div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
        <div className="hero-sun">✦</div>
        <div className="hero-sticker sticker-question">?</div>
        <div className="hero-sticker sticker-bolt">↗</div>
        <div className="hero-spark spark-a">✳</div><div className="hero-spark spark-b">✦</div>
        <div className="hero-score-card"><span>YOUR CREW</span><b>4 in the lead</b><small>until you join, anyway.</small></div>
        <div className="hero-player player-one">M</div><div className="hero-player player-two">J</div><div className="hero-player player-three">K</div>
      </div>
      <div className="hero-foot"><span><span className="online-pulse" /> 1,284 players are warming up</span><span>NO SIGN-UP TO PLAY <b>↗</b></span></div>
    </section>

    <section className="quick-actions" aria-label="Quick actions">
      <Link href="/join" className="quick-action quick-join"><span className="quick-icon"><Gamepad2 size={20} /></span><span><b>Join with a code</b><small>Hop into your crew’s game</small></span><ArrowRight size={17} /></Link>
      <Link href="/host" className="quick-action quick-host"><span className="quick-icon"><Zap size={20} /></span><span><b>Start a room</b><small>Pick a quiz. Bring your people.</small></span><ArrowRight size={17} /></Link>
      <Link href="/create" className="quick-action quick-create"><span className="quick-icon"><Sparkles size={20} /></span><span><b>Make a quiz</b><small>Put your niche knowledge to work</small></span><ArrowRight size={17} /></Link>
    </section>

    <section className="discovery-section">
      <div className="section-heading"><div><p className="eyebrow dark-eyebrow"><span className="tiny-star">✦</span> THE ARCADE</p><h2>Find your next <span>rabbit hole.</span></h2><p className="section-subtitle">Good questions. Great company. Questionable victory dances.</p></div><Link href="/create" className="text-link">Build something new <ArrowUpRight size={15} /></Link></div>
      <div className="discovery-tools"><div className="filter-row" role="tablist" aria-label="Filter quizzes">{filters.map((filter) => <button key={filter} role="tab" aria-selected={activeFilter === filter} className={`filter-chip ${activeFilter === filter ? 'selected' : ''}`} onClick={() => setActiveFilter(filter)}>{filter}</button>)}</div><label className="search-box"><Search size={16} /><input aria-label="Search quizzes" placeholder="Search the arena" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label></div>
      <div className="quiz-grid">
        {visible.map((quiz, index) => <article className="quiz-card" key={quiz.id}>
          <div className={`quiz-art ${colors[index % colors.length]}`}><span className="quiz-category">{quiz.category}</span><span className="quiz-art-mark">{artMarks[index % artMarks.length]}</span><span className="quiz-art-label">{index === 0 ? 'TODAY’S PICK' : `${String(index + 1).padStart(2, '0')} / ARENA`}</span></div>
          <div className="quiz-card-body"><div className="quiz-card-title-row"><h3>{quiz.title}</h3><span className={`difficulty difficulty-${quiz.difficulty.toLowerCase()}`}>{quiz.difficulty}</span></div><p className="quiz-description">{quiz.description}</p><div className="quiz-card-meta"><span><Users size={14} /> {formatPlays(quiz.plays)} plays</span><span><Clock3 size={14} /> {Math.max(2, Math.round(quiz.questions.length * 0.4))} min</span><span className="creator-name">by {quiz.creator}</span></div><Link href={`/host?quiz=${encodeURIComponent(quiz.id)}`} className="card-play-link">Play with friends <ArrowRight size={15} /></Link></div>
        </article>)}
        {visible.length === 0 && <div className="empty-state"><span>◌</span><h3>No quizzes in this corner yet.</h3><p>Try another filter or make the first one.</p><Link href="/create" className="button button-dark">Create a quiz <ArrowRight size={15} /></Link></div>}
      </div>
      <div className="load-more-row"><span>SHOWING {visible.length} GOOD REASONS TO PLAY</span><button onClick={() => { setActiveFilter('All games'); setQuery(''); }}>Back to all games <ArrowUp size={14} /></button></div>
    </section>

    <section className="bottom-banner"><div className="banner-icon"><Flame size={22} fill="currentColor" /></div><div><span className="eyebrow">YOUR FRIENDS THINK THEY KNOW EVERYTHING?</span><h2>Prove it. <span>Nicely.</span></h2></div><Link href="/host" className="button button-lime">Start a room <ArrowRight size={16} /></Link><div className="banner-confetti" aria-hidden="true">✦　✳　✦</div></section>
    <footer className="page-footer"><span>© 2026 QUIZ ARENA — MADE FOR CURIOUS MINDS</span><span>PLAY FAIR. STAY CURIOUS. <b>✦</b></span></footer>
  </div>;
}
