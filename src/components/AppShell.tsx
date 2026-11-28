'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Compass, Gamepad2, Plus, Radio, Sparkles, Swords } from 'lucide-react';

const links = [
  { href: '/', label: 'Discover', icon: Compass },
  { href: '/join', label: 'Join a game', icon: Gamepad2 },
  { href: '/host', label: 'Host a game', icon: Radio },
  { href: '/create', label: 'Create a quiz', icon: Plus },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="app-frame">
      <aside className="sidebar">
        <Link href="/" className="brand-lockup" aria-label="Quiz Arena home">
          <span className="brand-mark"><Swords size={19} strokeWidth={2.5} /></span>
          <span className="brand-name">quiz<span>arena</span><sup>™</sup></span>
        </Link>
        <div className="side-caption">YOUR PLAYGROUND</div>
        <nav className="side-nav" aria-label="Main navigation">
          {links.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return <Link key={href} href={href} className={`side-link ${active ? 'active' : ''}`}><Icon size={18} />{label}{href === '/host' && <span className="nav-live-dot" />}</Link>;
          })}
        </nav>
        <div className="side-spacer" />
        <div className="side-streak"><span className="streak-icon">✦</span><div><b>Keep your streak alive</b><small>Play a quick round today</small></div><ArrowUpRight size={15} /></div>
        <div className="side-profile"><div className="profile-avatar">A</div><div className="profile-info"><b>Guest explorer</b><small>Level 01 · Rookie</small></div><span className="profile-menu">•••</span></div>
        <p className="side-footer">Made for curious minds <span>✦</span></p>
      </aside>
      <main className="main-column">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark"><Swords size={17} /></span><span className="brand-name">quiz<span>arena</span></span></div>
          <div className="topbar-note"><span className="online-pulse" /> THE GAME IS BETTER TOGETHER</div>
          <div className="topbar-actions"><Link href="/join" className="topbar-join">Got a code? <b>Join game</b><ArrowUpRight size={14} /></Link><div className="top-avatar">A</div></div>
        </header>
        <div className="page-content">{children}</div>
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {links.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return <Link key={href} href={href} className={active ? 'active' : ''}><Icon size={20} /><span>{label.split(' ')[0]}</span></Link>;
        })}
      </nav>
    </div>
  );
}
