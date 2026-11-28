'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Copy, Radio, Users } from 'lucide-react';
import { featuredQuizzes, modes, type Mode, type Quiz } from '@/lib/data';
import { readPrivateQuizzes, roomTokenKey } from '@/lib/storage';
import { getSocket } from '@/lib/socket';

export default function HostPage() {
  const router = useRouter();
  const [privateQuizzes, setPrivateQuizzes] = useState<Quiz[]>([]);
  const quizzes = useMemo(() => [...privateQuizzes, ...featuredQuizzes], [privateQuizzes]);
  const [selectedQuizId, setSelectedQuizId] = useState(featuredQuizzes[0].id);
  const [mode, setMode] = useState<Mode>('speed');
  const [maxPlayers, setMaxPlayers] = useState(20);
  const [roomCode, setRoomCode] = useState('');
  const [playerCount, setPlayerCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const saved = readPrivateQuizzes();
    setPrivateQuizzes(saved);
    const requested = new URLSearchParams(window.location.search).get('quiz');
    if (requested && [...saved, ...featuredQuizzes].some((quiz) => quiz.id === requested)) setSelectedQuizId(requested);
  }, []);

  useEffect(() => {
    if (!roomCode) return;
    const socket = getSocket();
    const update = (snapshot: { playerCount?: number }) => setPlayerCount(snapshot.playerCount ?? 0);
    socket.on('room:state', update);
    return () => { socket.off('room:state', update); };
  }, [roomCode]);

  const selectedQuiz = quizzes.find((quiz) => quiz.id === selectedQuizId) || featuredQuizzes[0];

  function createRoom() {
    setBusy(true); setError('');
    const socket = getSocket();
    const payload = { quiz: selectedQuiz, mode, maxPlayers, hostName: 'Arena host' };
    const send = () => socket.emit('room:create', payload, (response: { ok: boolean; code?: string; hostToken?: string; error?: string; playerCount?: number }) => {
      setBusy(false);
      if (!response.ok || !response.code || !response.hostToken) { setError(response.error || 'Could not create the room. Try again.'); return; }
      const code = response.code.toUpperCase();
      sessionStorage.setItem(roomTokenKey(code, 'host'), response.hostToken);
      setRoomCode(code); setPlayerCount(response.playerCount ?? 0);
      router.push(`/room/${code}?host=1`);
    });
    if (socket.connected) send(); else {
      socket.once('connect', send);
      socket.connect();
      const timeout = setTimeout(() => { if (!socket.connected) { setBusy(false); setError('The room server is not responding yet. Refresh and try again.'); socket.off('connect', send); } }, 9000);
      socket.once('connect', () => clearTimeout(timeout));
      socket.once('connect_error', () => { clearTimeout(timeout); setBusy(false); setError('Could not reach the live room service. Check the preview server and try again.'); });
    }
  }

  async function copyInvite() {
    const invite = `${window.location.origin}/join?code=${roomCode}`;
    try { await navigator.clipboard.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setError(`Invite link: ${invite}`); }
  }

  return <div className="tool-page">
    <div className="page-eyebrow"><span>✦</span> HOST CONSOLE <Link href="/" className="inline-small" style={{ marginLeft: 'auto' }}><ArrowLeft size={12} /> Back to arcade</Link></div>
    <h1 className="page-title">Pick your <span>arena.</span></h1><p className="page-lead">Set the scene, grab your code and let the friendly rivalry begin.</p>
    <div className="host-layout">
      <div>
        <section className="panel"><h2 className="panel-title">Choose a quiz</h2><p className="panel-help">Pick one of the arena’s favorites or use a private quiz you made.</p>
          {quizzes.map((quiz, index) => <label className={`quiz-select-card ${selectedQuizId === quiz.id ? 'selected' : ''}`} key={quiz.id}><input type="radio" name="quiz" value={quiz.id} checked={selectedQuizId === quiz.id} onChange={() => setSelectedQuizId(quiz.id)} /><span className="select-art" style={{ background: ['#dbf681','#d5baff','#ffab91','#9bd7f5'][index % 4] }}>{['✦','⌘','∿','◈'][index % 4]}</span><span style={{ flex: 1 }}><b>{quiz.title}</b><small>{quiz.questions.length} questions · {quiz.subject} · {quiz.difficulty}</small></span><Check size={15} style={{ color: selectedQuizId === quiz.id ? '#8261ac' : 'transparent', margin: '12px 4px 0 0' }} /></label>)}
        </section>
        <section className="panel"><h2 className="panel-title">Choose a game mode</h2><p className="panel-help">Every mode uses the same quiz, with a different kind of chaos.</p><div className="mode-grid">{modes.map((item) => <button key={item.id} className={`mode-card mode-${item.color} ${mode === item.id ? 'chosen' : ''}`} onClick={() => setMode(item.id)} aria-pressed={mode === item.id}><span className="mode-icon">{item.icon}</span><b>{item.name}</b><small>{item.subtitle}</small></button>)}</div></section>
      </div>
      <aside>
        <section className="panel"><h2 className="panel-title">Room settings</h2><p className="panel-help">Quick defaults, ready when you are.</p><label className="form-label" htmlFor="max-players">Player limit</label><select id="max-players" className="select-field" value={maxPlayers} onChange={(event) => setMaxPlayers(Number(event.target.value))}><option value={8}>8 players</option><option value={20}>20 players</option><option value={35}>35 players</option><option value={50}>50 players</option></select><div className="side-stat" style={{ marginTop: 13 }}><span>Questions</span><b>{selectedQuiz.questions.length}</b></div><div className="side-stat"><span>Game mode</span><b>{modes.find((item) => item.id === mode)?.name}</b></div><div className="side-stat"><span>Room access</span><b>Code + invite</b></div>
          {!roomCode ? <button className="button button-dark button-full" style={{ marginTop: 10 }} onClick={createRoom} disabled={busy}>{busy ? 'Opening your room…' : <>Create room <ArrowRight size={15} /></>}</button> : <div className="room-code-display"><small>YOUR ROOM CODE</small><b>{roomCode}</b><button onClick={copyInvite}><Copy size={12} /> {copied ? 'Copied!' : 'Copy invite link'}</button></div>}
          {error && <p className="error-message" role="alert">{error}</p>}
          <p className="muted-note" style={{ marginTop: 12 }}><Radio size={12} /> Live room state is held in memory by the prototype server and resets if it restarts.</p>
        </section>
        <section className="panel" style={{ marginTop: 13, background: '#e8f8c9', borderColor: '#d8efaa' }}><div style={{ display: 'flex', gap: 9, alignItems: 'center', color: '#526e1c', fontSize: 10, fontWeight: 700 }}><Users size={15} /> YOUR PEOPLE, YOUR RULES</div><p className="muted-note" style={{ color: '#687c3f', margin: '7px 0 0' }}>No account required for players to join. Share the room code and let them in.</p></section>
      </aside>
    </div>
  </div>;
}
