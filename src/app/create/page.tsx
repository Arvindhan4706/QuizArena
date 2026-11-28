'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Clock3, Eye, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import type { Question, Quiz } from '@/lib/data';
import { featuredQuizzes } from '@/lib/data';
import { readPrivateQuizzes, writePrivateQuizzes } from '@/lib/storage';

function blankQuestion(number: number): Question {
  return { id: `question-${Date.now()}-${number}`, prompt: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', hints: [''], timeLimit: 20 };
}

export default function CreateQuizPage() {
  const router = useRouter();
  const id = useRef(`draft-${Date.now()}`);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subject, setSubject] = useState('Science');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [questions, setQuestions] = useState<Question[]>([blankQuestion(1)]);
  const [saved, setSaved] = useState<'saving' | 'saved'>('saved');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [toast, setToast] = useState('');
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!title.trim() && !questions.some((question) => question.prompt.trim())) return;
    setSaved('saving');
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      const draft: Quiz = { id: id.current, title: title.trim() || 'Untitled quiz', description, category: subject.toUpperCase(), subject, difficulty, questions, plays: 0, creator: 'You' };
      const previous = readPrivateQuizzes().filter((quiz) => quiz.id !== id.current);
      writePrivateQuizzes([draft, ...previous]);
      setSaved('saved');
    }, 450);
    return () => { if (debounce.current) clearTimeout(debounce.current); };
  }, [title, description, subject, difficulty, questions]);

  function updateQuestion(index: number, patch: Partial<Question>) {
    setQuestions((current) => current.map((question, itemIndex) => itemIndex === index ? { ...question, ...patch } : question));
  }

  function updateOption(questionIndex: number, optionIndex: number, value: string) {
    setQuestions((current) => current.map((question, itemIndex) => itemIndex === questionIndex ? { ...question, options: question.options.map((option, i) => i === optionIndex ? value : option) } : question));
  }

  function saveAndHost() {
    if (!title.trim()) { setToast('Give your quiz a title first.'); return; }
    if (!questions.some((question) => question.prompt.trim())) { setToast('Add at least one question to start a room.'); return; }
    const savedQuiz: Quiz = { id: id.current, title: title.trim(), description: description.trim() || 'A private quiz made in Quiz Arena.', category: subject.toUpperCase(), subject, difficulty, questions: questions.filter((question) => question.prompt.trim()), plays: 0, creator: 'You' };
    writePrivateQuizzes([savedQuiz, ...readPrivateQuizzes().filter((quiz) => quiz.id !== id.current)]);
    router.push(`/host?quiz=${encodeURIComponent(savedQuiz.id)}`);
  }

  return <div className="tool-page">
    <div className="page-eyebrow"><span>✦</span> CREATOR STUDIO <span style={{ marginLeft: 'auto', color: saved === 'saved' ? '#5b8121' : '#997139' }}><Save size={12} /> {saved === 'saved' ? 'All changes saved' : 'Saving draft…'}</span></div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><div><h1 className="page-title">Make a quiz <span>your way.</span></h1><p className="page-lead">Build a little friendly competition. Your draft stays private in this browser until you choose to share it.</p></div><Link href="/" className="inline-small"><ArrowLeft size={13} /> Back</Link></div>

    <div className="creator-layout">
      <div>
        <section className="panel">
          <h2 className="panel-title">First, the big picture</h2><p className="panel-help">Set the vibe. You can change all of this later.</p>
          <div className="field-group"><label className="form-label" htmlFor="quiz-title">Quiz title</label><input className="field" id="quiz-title" maxLength={90} placeholder="e.g. The great snack debate" value={title} onChange={(event) => setTitle(event.target.value)} /></div>
          <div className="field-group"><label className="form-label" htmlFor="quiz-description">One-line description</label><textarea className="textarea-field" id="quiz-description" maxLength={240} placeholder="What will players discover?" value={description} onChange={(event) => setDescription(event.target.value)} /></div>
          <div className="field-grid"><div className="field-group"><label className="form-label" htmlFor="subject">Subject</label><select id="subject" className="select-field" value={subject} onChange={(event) => setSubject(event.target.value)}>{['Science','Mathematics','Culture','History','Technology','General knowledge','Environment','Language'].map((option) => <option key={option}>{option}</option>)}</select></div><div className="field-group"><label className="form-label" htmlFor="difficulty">Difficulty</label><select id="difficulty" className="select-field" value={difficulty} onChange={(event) => setDifficulty(event.target.value as typeof difficulty)}><option>Easy</option><option>Medium</option><option>Hard</option></select></div></div>
          <span className="draft-tag">PRIVATE DRAFT</span><span className="muted-note" style={{ marginLeft: 9 }}>Only saved on this device in this prototype.</span>
        </section>

        <section className="panel" style={{ marginTop: 13 }}>
          <h2 className="panel-title">Questions that make the room go “wait, what?”</h2><p className="panel-help">Add a question, four choices, then tap the circle beside the correct answer.</p>
          {questions.map((question, index) => <div className="question-row" key={question.id}>
            <span className="question-number">{String(index + 1).padStart(2, '0')}</span><div className="question-fields">
              <textarea className="textarea-field" aria-label={`Question ${index + 1}`} placeholder="Write your question here…" value={question.prompt} onChange={(event) => updateQuestion(index, { prompt: event.target.value })} />
              <div className="option-input-grid">{question.options.map((option, optionIndex) => <div className="option-field" key={optionIndex}><button type="button" className={`correct-toggle ${question.correctIndex === optionIndex ? 'is-correct' : ''}`} aria-label={`Mark option ${optionIndex + 1} correct`} aria-pressed={question.correctIndex === optionIndex} onClick={() => updateQuestion(index, { correctIndex: optionIndex })}>{question.correctIndex === optionIndex ? <Check size={12} /> : ''}</button><input className="field" aria-label={`Option ${optionIndex + 1}`} placeholder={`Choice ${String.fromCharCode(65 + optionIndex)}`} value={option} onChange={(event) => updateOption(index, optionIndex, event.target.value)} /></div>)}</div>
              <div className="field-grid" style={{ marginTop: 10 }}><div><label className="form-label" htmlFor={`explanation-${index}`}>Answer explanation</label><input id={`explanation-${index}`} className="field" placeholder="Why is that the answer?" value={question.explanation} onChange={(event) => updateQuestion(index, { explanation: event.target.value })} /></div><div><label className="form-label" htmlFor={`hint-${index}`}>Hint (optional)</label><input id={`hint-${index}`} className="field" placeholder="Give them a nudge" value={question.hints[0] || ''} onChange={(event) => updateQuestion(index, { hints: [event.target.value] })} /></div></div>
              <div className="question-controls"><label className="inline-small" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Clock3 size={12} /> <select aria-label="Question timer" value={question.timeLimit} onChange={(event) => updateQuestion(index, { timeLimit: Number(event.target.value) })} style={{ border: 0, background: 'transparent', outline: 0, fontSize: 9 }}><option value={10}>10 sec</option><option value={15}>15 sec</option><option value={20}>20 sec</option><option value={30}>30 sec</option><option value={45}>45 sec</option></select></label>{questions.length > 1 && <button className="inline-small" onClick={() => setQuestions((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={12} /> Remove</button>}</div>
            </div>
          </div>)}
          <button className="inline-small" onClick={() => setQuestions((current) => [...current, blankQuestion(current.length + 1)])}><Plus size={13} /> Add a question</button>
        </section>
      </div>

      <aside className="question-side">
        <section className="panel"><span className="draft-tag">LIVE DRAFT</span><div style={{ margin: '12px 0 15px' }}><h3 style={{ font: "700 17px 'Space Grotesk',sans-serif", margin: '0 0 5px' }}>{title || 'Your quiz title'}</h3><p className="muted-note" style={{ margin: 0 }}>{description || 'A quick preview of your private quiz.'}</p></div><div className="side-stat"><span>Questions</span><b>{questions.length}</b></div><div className="side-stat"><span>Subject</span><b>{subject}</b></div><div className="side-stat"><span>Visibility</span><b>Private</b></div>
          <div className="builder-save"><button className="button button-light" onClick={() => setPreviewOpen(true)}><Eye size={14} /> Preview</button><button className="button button-lime" onClick={saveAndHost}><Save size={14} /> Save & host</button></div>
        </section>
        <section className="panel" style={{ background: '#f0eafb', borderColor: '#e1d5f5' }}><div style={{ color: '#7756a6', display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, fontSize: 10 }}><Sparkles size={15} /> MAKE IT A GOOD ROUND</div><p className="muted-note" style={{ color: '#766c84', margin: '9px 0 0' }}>Keep prompts snappy, add a useful explanation, and give each question enough time to think.</p></section>
      </aside>
    </div>

    {previewOpen && <div className="modal-backdrop" role="presentation" onClick={() => setPreviewOpen(false)}><div className="preview-modal" role="dialog" aria-modal="true" aria-label="Player preview" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setPreviewOpen(false)} aria-label="Close preview">×</button><div className="page-eyebrow"><span>✦</span> PLAYER PREVIEW</div><h2 className="panel-title">{title || 'Your quiz title'}</h2><p className="panel-help">{questions.find((question) => question.prompt.trim())?.prompt || 'Your first question will show up here.'}</p><div className="preview-options">{(questions.find((question) => question.prompt.trim())?.options || ['Choice A','Choice B','Choice C','Choice D']).map((option, index) => <div className="preview-option" key={index}><span>{String.fromCharCode(65 + index)}</span>{option || `Choice ${String.fromCharCode(65 + index)}`}</div>)}</div><p className="muted-note" style={{ marginTop: 12 }}><Clock3 size={12} /> {questions[0]?.timeLimit ?? 20} seconds per question</p></div></div>}
    {toast && <div className="toast" role="status"><b>Heads up:</b> {toast}<button aria-label="Dismiss" onClick={() => setToast('')} style={{ border: 0, background: 'transparent', color: 'white', marginLeft: 9, cursor: 'pointer' }}>×</button></div>}
  </div>;
}
