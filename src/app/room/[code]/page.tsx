'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, CircleHelp, Copy, Crown, Pause, Play, Radio, RotateCw, Trophy, Users, Zap } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { roomTokenKey } from '@/lib/storage';

type PublicQuestion = {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  durationMs: number;
  points: number;
  deadlineAt: number | null;
  hintsAvailable: number;
  correctIndex?: number;
  explanation?: string;
};
type Player = { id: string; nickname: string; avatar: string; score: number; answered: boolean; lastCorrect?: boolean };
type RoomState = {
  code: string; quizTitle: string; mode: string; status: 'lobby' | 'active' | 'paused' | 'results' | 'completed';
  hostName: string; playerCount: number; maxPlayers: number; players: Player[]; questionIndex: number; totalQuestions: number;
  currentQuestion: PublicQuestion | null; answeredCount: number;
};

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = String(params.code || '').toUpperCase();
  const [isHost, setIsHost] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [participantId, setParticipantId] = useState('');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [hint, setHint] = useState('');
  const [hintUsed, setHintUsed] = useState(false);
  const [toast, setToast] = useState('');

  const popToast = useCallback((message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2600); }, []);

  useEffect(() => {
    const hostMode = new URLSearchParams(window.location.search).get('host') === '1';
    setIsHost(hostMode);
    const socket = getSocket();
    let live = true;
    const handleState = (state: RoomState) => { if (live && state.code === code) setRoom(state); };
    const handleDisconnect = () => { if (live) setConnected(false); };
    const handleConnectError = () => { if (live) { setLoading(false); setConnected(false); setError('The live room service could not be reached. Try refreshing this preview.'); } };
    const handleHint = (data: { hint: string; penalty: number }) => { if (live) { setHint(data.hint); setHintUsed(true); popToast(`Hint unlocked · −${data.penalty} points`); } };
    socket.on('room:state', handleState);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('game:hint_revealed', handleHint);

    const bootstrap = () => {
      if (!live) return;
      setConnected(true); setError('');
      if (hostMode) {
        const token = sessionStorage.getItem(roomTokenKey(code, 'host'));
        if (!token) { setLoading(false); setError('The host token is missing from this browser. Please create a new room.'); return; }
        socket.emit('host:reconnect', { code, token }, (response: { ok: boolean; error?: string; state?: RoomState }) => {
          if (!live) return;
          setLoading(false);
          if (!response.ok) setError(response.error || 'This host session has expired.');
          else if (response.state) setRoom(response.state);
        });
      } else {
        const token = localStorage.getItem(roomTokenKey(code, 'player')) || undefined;
        let identity: { nickname: string; avatar: string } | null = null;
        try { identity = JSON.parse(sessionStorage.getItem('quiz-arena:join-identity') || 'null'); } catch { identity = null; }
        if (!identity) { setLoading(false); setError('Choose a nickname before joining this game.'); return; }
        socket.emit('player:join', { code, token, nickname: identity.nickname, avatar: identity.avatar }, (response: { ok: boolean; error?: string; token?: string; participantId?: string; state?: RoomState; ownAnswer?: { answerIndex: number; correct: boolean } }) => {
          if (!live) return;
          setLoading(false);
          if (!response.ok) { setError(response.error || 'Could not join this room.'); return; }
          if (response.token) localStorage.setItem(roomTokenKey(code, 'player'), response.token);
          if (response.participantId) setParticipantId(response.participantId);
          if (response.state) setRoom(response.state);
          if (response.ownAnswer) { setSelectedIndex(response.ownAnswer.answerIndex); setSubmitted(true); }
          else { setSelectedIndex(null); setSubmitted(false); }
        });
      }
    };
    if (socket.connected) bootstrap(); else { socket.once('connect', bootstrap); socket.connect(); }
    return () => { live = false; socket.off('room:state', handleState); socket.off('disconnect', handleDisconnect); socket.off('connect_error', handleConnectError); socket.off('game:hint_revealed', handleHint); socket.off('connect', bootstrap); };
  }, [code, popToast]);

  useEffect(() => {
    setSelectedIndex(null); setSubmitted(false); setHint(''); setHintUsed(false);
  }, [room?.questionIndex]);

  useEffect(() => {
    const deadline = room?.currentQuestion?.deadlineAt;
    if (room?.status !== 'active' || !deadline) { setTimeLeft(0); return; }
    const tick = () => setTimeLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick(); const timer = window.setInterval(tick, 180);
    return () => window.clearInterval(timer);
  }, [room?.status, room?.currentQuestion?.deadlineAt]);

  const socket = getSocket();
  const myPlayer = useMemo(() => room?.players.find((player) => player.id === participantId), [room?.players, participantId]);
  const onlinePlayers = room?.players || [];
  const question = room?.currentQuestion;
  const scoreRank = myPlayer ? onlinePlayers.findIndex((player) => player.id === myPlayer.id) + 1 : null;

  function hostAction(event: 'game:start' | 'game:next' | 'game:pause' | 'game:resume') {
    socket.emit(event, { code }, (response: { ok: boolean; error?: string }) => { if (!response.ok) popToast(response.error || 'That action is not available right now.'); });
  }
  function answer(index: number) {
    if (submitted || !room || room.status !== 'active') return;
    setSelectedIndex(index);
    socket.emit('game:answer', { code, answerIndex: index }, (response: { ok: boolean; error?: string }) => {
      if (!response.ok) { popToast(response.error || 'Your answer could not be sent.'); return; }
      setSubmitted(true);
    });
  }
  function requestHint() {
    if (hintUsed) return;
    socket.emit('hint:request', { code }, (response: { ok: boolean; error?: string; hint?: string; penalty?: number }) => {
      if (!response.ok) { popToast(response.error || 'No hint available.'); return; }
      setHint(response.hint || ''); setHintUsed(true); popToast(`Hint unlocked · −${response.penalty ?? 25} points`);
    });
  }
  async function copyCode() {
    try { await navigator.clipboard.writeText(`${window.location.origin}/join?code=${code}`); popToast('Invite link copied.'); }
    catch { popToast(`Room code: ${code}`); }
  }

  if (loading) return <div className="room-page"><div className="game-stage waiting-screen"><div className="waiting-orbit">✦</div><h2>Opening the arena…</h2><p>Getting your room and crew in sync.</p></div></div>;
  if (error) return <div className="room-error panel"><div className="page-eyebrow" style={{ justifyContent: 'center' }}><span>✦</span> ROOM CHECK-IN</div><h1 className="page-title" style={{ marginTop: 9 }}>A small <span>hiccup.</span></h1><p className="page-lead" style={{ margin: '10px auto 17px' }}>{error}</p><div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}><Link href={isHost ? '/host' : '/join'} className="button button-dark"><ArrowLeft size={14} /> {isHost ? 'Create a new room' : 'Try another code'}</Link><button className="button button-light" onClick={() => window.location.reload()}><RotateCw size={14} /> Retry</button></div></div>;
  if (!room) return null;

  return <div className="room-page">
    <div className="room-topline"><div><div className="room-pill"><span className={`connection-dot ${connected ? '' : 'offline'}`} /> {connected ? 'LIVE ROOM' : 'RECONNECTING'}</div><p className="muted-note" style={{ margin: '6px 0 0' }}>{room.quizTitle} · {room.mode} mode</p></div><div style={{ display: 'flex', gap: 7, alignItems: 'center' }}><button onClick={copyCode} className="inline-small"><Copy size={12} /> <span className="hide-mobile">Invite</span> {room.code}</button><Link href="/" className="inline-small"><ArrowLeft size={12} /> Leave</Link></div></div>
    <div className="room-content">
      <main className="game-stage">
        <div className="game-stage-inner">
          {room.status === 'lobby' && <div className="waiting-screen"><div className="waiting-orbit"><Radio size={32} /></div><div className="room-pill">ROOM {room.code}</div><h2>Waiting on your crew.</h2><p>Share the code. The more, the merrier.</p>{isHost ? <button className="button button-lime" disabled={room.playerCount < 1} onClick={() => hostAction('game:start')}>Start the game <ArrowRight size={15} /></button> : <span className="muted-note">The host will start when everyone’s in.</span>}<div style={{ marginTop: 16, color: '#b9b4c1', fontSize: 9 }}>{room.playerCount} / {room.maxPlayers} players here</div></div>}

          {room.status === 'active' && question && <>
            <div className="game-stage-head"><span>QUESTION {room.questionIndex + 1} <span style={{ color: '#777280' }}>/ {room.totalQuestions}</span></span><span>{isHost ? <><Users size={13} /> {room.answeredCount}/{room.playerCount} answers in</> : <><Zap size={12} /> {myPlayer?.score ?? 0} points</>}</span></div>
            <div className="game-progress"><span style={{ width: `${((room.questionIndex + 1) / room.totalQuestions) * 100}%` }} /></div>
            <div className="game-question-meta">{room.mode === 'mystery' ? '🔎 Clue unlocked' : room.mode === 'survival' ? '🛡️ Survival round' : room.mode === 'team' ? '⚔️ Team clash' : '⚡ Speed round'}</div>
            <h1 className="game-question">{question.prompt}</h1>
            {!isHost ? <div className="answer-grid">{question.options.map((option, index) => <button key={option.id} className={`answer-option ${selectedIndex === index ? 'selected' : ''}`} disabled={submitted} onClick={() => answer(index)}><span className="answer-key">{String.fromCharCode(65 + index)}</span>{option.text}</button>)}</div> : <div className="host-answer-wait"><span className="host-wait-icon">✦</span><b>Your players are thinking…</b><small>Answer key stays hidden until the timer locks.</small><div className="host-controls" style={{ justifyContent: 'center', marginTop: 14 }}><button className="inline-small" onClick={() => hostAction('game:pause')}><Pause size={12} /> Pause round</button></div></div>}
            {hint && !isHost && <div className="game-feedback"><b>Hint unlocked</b>{hint}</div>}
            <div className="game-footer-controls"><div className={`timer-ring ${timeLeft <= 5 ? 'low' : ''}`}>{timeLeft}</div><div style={{ color: '#aaa5b2', fontSize: 9 }}>{isHost ? 'Server timer is running' : submitted ? 'Answer locked in — nice!' : 'Tap an answer to lock it in'}</div>{!isHost && question.hintsAvailable > 0 && <button className="inline-small" disabled={hintUsed || submitted} onClick={requestHint}><CircleHelp size={13} /> {hintUsed ? 'Hint used' : 'Need a hint?'}</button>}</div>
          </>}

          {room.status === 'paused' && <div className="waiting-screen"><div className="waiting-orbit"><Pause size={30} /></div><h2>Quick timeout.</h2><p>The question and remaining time are saved.</p>{isHost ? <button className="button button-lime" onClick={() => hostAction('game:resume')}><Play size={14} /> Resume round</button> : <span className="muted-note">The host will get things rolling again.</span>}</div>}

          {room.status === 'results' && question && <>
            <div className="game-stage-head"><span>QUESTION {room.questionIndex + 1} RESULTS</span><span><Check size={13} /> ANSWERS LOCKED</span></div><div className="game-progress"><span style={{ width: `${((room.questionIndex + 1) / room.totalQuestions) * 100}%` }} /></div><div className="game-question-meta">The answer was</div><h1 className="game-question" style={{ color: 'var(--lime)' }}>{question.options[question.correctIndex ?? 0]?.text}</h1>
            {!isHost && selectedIndex !== null && <div className="game-feedback"><b>{selectedIndex === question.correctIndex ? 'That’s right. Nice one.' : 'Not this time — now you know.'}</b>Your pick: {question.options[selectedIndex]?.text}</div>}
            {question.explanation && <div className="game-feedback"><b>Quick explainer</b>{question.explanation}</div>}
            <div className="game-footer-controls"><div className="room-pill">{room.answeredCount} answers in</div>{isHost ? <button className="button button-lime" onClick={() => hostAction('game:next')}>{room.questionIndex + 1 >= room.totalQuestions ? 'See final scores' : 'Next question'} <ArrowRight size={15} /></button> : <span className="muted-note">Waiting on the host to continue…</span>}</div>
          </>}

          {room.status === 'completed' && <div className="result-hero"><div className="result-trophy">🏆</div><div className="game-question-meta">ROUND COMPLETE</div><h2>That was a good one.</h2><p>{room.quizTitle} · {room.totalQuestions} questions · {room.playerCount} players</p>{myPlayer && <p style={{ color: 'var(--lime)', marginTop: 8 }}>You finished #{scoreRank} with {myPlayer.score} points.</p>}<button className="button button-lime" style={{ marginTop: 18 }} onClick={() => router.push('/')}>Back to the arcade <ArrowRight size={14} /></button></div>}
        </div>
      </main>
      <aside className="game-side-panel">
        <section className="panel"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 className="panel-title" style={{ margin: 0 }}>The crew</h2><span className="room-pill"><Users size={12} /> {room.playerCount}/{room.maxPlayers}</span></div>{onlinePlayers.length ? onlinePlayers.map((player, index) => <div className="score-row" key={player.id}><span className="rank">{String(index + 1).padStart(2, '0')}</span><span className="avatar" style={{ background: ['#d9f681','#d4baff','#ffb198','#a6dff5','#f2c4da'][index % 5] }}>{player.avatar || '⭐'}</span><b>{player.nickname}{player.id === participantId ? ' (you)' : ''}</b><strong>{player.score}</strong>{room.status === 'results' && player.lastCorrect && <Check size={13} style={{ color: '#79aa37' }} />}</div>) : <p className="muted-note" style={{ marginTop: 12 }}>No players yet. Share the room code to get started.</p>}</section>
        <section className="panel"><h2 className="panel-title">Room details</h2><div className="side-stat"><span>Host</span><b>{room.hostName}</b></div><div className="side-stat"><span>Mode</span><b style={{ textTransform: 'capitalize' }}>{room.mode}</b></div><div className="side-stat"><span>Questions</span><b>{room.totalQuestions}</b></div>{isHost && room.status === 'lobby' && <button className="button button-lime button-full" style={{ marginTop: 9 }} onClick={copyCode}><Copy size={13} /> Share invite link</button>}</section>
        {!isHost && <section className="panel" style={{ background: '#eee7fa', borderColor: '#e0d5f3' }}><div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 9, fontWeight: 700, color: '#72549c' }}><Crown size={14} /> GOOD LUCK OUT THERE</div><p className="muted-note" style={{ color: '#786d89', margin: '7px 0 0' }}>Fast answers score more, but a correct one is the real flex.</p></section>}
      </aside>
    </div>
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}
