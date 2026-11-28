'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Gamepad2, ShieldCheck } from 'lucide-react';

const avatars = ['🍊','🐸','🚀','🦊','🐙','⭐'];
const pinPattern = /^[A-HJ-NP-Z2-9]{6}$/i;

export default function JoinPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState(avatars[0]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get('code');
    if (inviteCode) setCode(inviteCode.toUpperCase().slice(0, 6));
  }, []);

  function joinRoom(event: FormEvent) {
    event.preventDefault(); setError('');
    const cleanCode = code.replace(/\s/g, '').toUpperCase();
    const cleanName = nickname.trim();
    if (!pinPattern.test(cleanCode)) { setError('That code should be six letters or numbers. Double-check it?'); return; }
    if (cleanName.length < 2 || cleanName.length > 18) { setError('Pick a nickname between 2 and 18 characters.'); return; }
    setBusy(true);
    sessionStorage.setItem('quiz-arena:join-identity', JSON.stringify({ nickname: cleanName, avatar }));
    router.push(`/room/${cleanCode}`);
  }

  return <div className="tool-page">
    <div className="page-eyebrow"><span>✦</span> PLAYER CHECK-IN <Link href="/" className="inline-small" style={{ marginLeft: 'auto' }}>Back to arcade</Link></div>
    <div className="join-card panel">
      <div style={{ width: 45, height: 45, borderRadius: 13, display: 'grid', placeItems: 'center', background: '#e9defa', color: '#7656a3', marginBottom: 17 }}><Gamepad2 size={23} /></div>
      <h1 className="page-title" style={{ fontSize: 32 }}>You’re in. <span>Almost.</span></h1>
      <p className="page-lead" style={{ marginBottom: 21 }}>Grab your code, pick a name and let the chaos begin.</p>
      <form onSubmit={joinRoom}>
        <div className="field-group"><label className="form-label" htmlFor="room-code">Room code</label><input id="room-code" autoComplete="off" inputMode="text" className="field pin-input" maxLength={6} placeholder="ABC123" value={code} onChange={(event) => setCode(event.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase())} /></div>
        <div className="field-group" style={{ marginTop: 15 }}><label className="form-label" htmlFor="nickname">Your nickname</label><input id="nickname" className="field" maxLength={18} autoComplete="nickname" placeholder="What should the scoreboard say?" value={nickname} onChange={(event) => setNickname(event.target.value)} /></div>
        <div className="field-group" style={{ marginTop: 17 }}><span className="form-label">Pick your arena face</span><div className="avatar-picker">{avatars.map((item, index) => <button type="button" aria-label={`Choose avatar ${item}`} aria-pressed={avatar === item} key={item} onClick={() => setAvatar(item)} className={`avatar-choice avatar-${String.fromCharCode(97 + index)} ${avatar === item ? 'chosen' : ''}`}>{item}</button>)}</div></div>
        {error && <p className="error-message" role="alert">{error}</p>}
        <button className="button button-dark button-full" style={{ marginTop: 18, minHeight: 47 }} disabled={busy}>{busy ? 'Checking you in…' : <>Let me play <ArrowRight size={16} /></>}</button>
      </form>
      <p className="muted-note" style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', marginTop: 16 }}><ShieldCheck size={13} /> No account needed. Your nickname stays in this room.</p>
    </div>
  </div>;
}
