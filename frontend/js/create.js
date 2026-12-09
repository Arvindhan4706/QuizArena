(() => {
  'use strict';
  const { api, esc, safeUrl, toast, onAuthReady, ensureGuestSession } = window.QA;

  const DRAFT_KEY = 'qa_create_draft_v2';
  const SUBJECTS = ['Computer Science', 'Mathematics', 'Science', 'History', 'Literature', 'Geography', 'General'];
  const CATEGORIES = ['General', 'STEM', 'Humanities', 'Languages', 'Competitive Prep', 'Pop Culture'];

  function parseCsvRecords(csvText) {
    const rows = [];
    let current = [];
    let cell = '';
    let inQuotes = false;
    const text = String(csvText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        current.push(cell.trim());
        cell = '';
      } else if (ch === '\n') {
        current.push(cell.trim());
        if (current.some((c) => c !== '')) rows.push(current);
        current = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    if (cell.length > 0 || current.length > 0) {
      current.push(cell.trim());
      if (current.some((c) => c !== '')) rows.push(current);
    }
    return rows;
  }

  function blankQuestion(idx = 1) {
    return {
      id: `q-${Date.now()}-${idx}`,
      prompt: '',
      options: ['', '', '', ''],
      correctIndex: 0,
      explanation: '',
      hints: [],
      timeLimit: 20,
      mediaType: 'none',
      mediaUrl: '',
    };
  }

  function initCreator() {
    const root = document.getElementById('studio-root');
    if (!root) return;

    const editQuizId = new URLSearchParams(location.search).get('id') || '';
    const state = {
      id: editQuizId || '',
      title: '',
      subject: 'General',
      category: 'General',
      difficulty: 'Medium',
      questions: [blankQuestion(1)],
      activeIdx: 0,
      reviewBanner: false,
      saving: false,
      dirty: false,
      previewIdx: null,
      qualityReport: null,
    };

    window.addEventListener('beforeunload', (e) => {
      if (state.dirty && !state.saving) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    const listEl = document.getElementById('q-sidebar-list');
    const editorEl = document.getElementById('q-editor-panel');
    const statusEl = document.getElementById('studio-status');
    const recoveryEl = document.getElementById('draft-recovery-banner');
    const reviewEl = document.getElementById('ai-review-banner');
    const titleInput = document.getElementById('quiz-title');
    const subjectSelect = document.getElementById('quiz-subject');
    const categorySelect = document.getElementById('quiz-category');
    const diffSelect = document.getElementById('quiz-difficulty');

    subjectSelect.innerHTML = SUBJECTS.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    categorySelect.innerHTML = CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

    function saveLocalDraft() {
      state.dirty = true;
      if (state.id) return;
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
          title: state.title,
          subject: state.subject,
          category: state.category,
          difficulty: state.difficulty,
          questions: state.questions,
          savedAt: Date.now(),
        }));
      } catch {}
    }

    function syncMetaInputs() {
      titleInput.value = state.title;
      subjectSelect.value = SUBJECTS.includes(state.subject) ? state.subject : 'General';
      categorySelect.value = CATEGORIES.includes(state.category) ? state.category : 'General';
      diffSelect.value = state.difficulty;
    }

    titleInput.oninput = () => { state.title = titleInput.value; saveLocalDraft(); };
    subjectSelect.onchange = () => { state.subject = subjectSelect.value; saveLocalDraft(); };
    categorySelect.onchange = () => { state.category = categorySelect.value; saveLocalDraft(); };
    diffSelect.onchange = () => { state.difficulty = diffSelect.value; saveLocalDraft(); };

    function renderAll() {
      reviewEl.classList.toggle('hidden', !state.reviewBanner);
      document.getElementById('q-count-pill').textContent = `${state.questions.length} Question${state.questions.length === 1 ? '' : 's'}`;

      listEl.innerHTML = state.questions.map((q, i) => `
        <button type="button" data-select-q="${i}" class="w-full text-left rounded-lg border px-3 py-2.5 transition-all ${state.activeIdx === i ? 'border-light-primary bg-light-primary/10 text-light-on-surface font-semibold' : 'border-light-outline-variant bg-light-surface-bright text-light-on-surface-variant hover:border-light-primary/60'}">
          <div class="flex items-center justify-between gap-2 text-label-sm">
            <span class="font-mono font-bold">Q${i + 1}</span>
            <span class="text-[11px] opacity-75">${q.timeLimit}s</span>
          </div>
          <div class="mt-1 text-body-md truncate">${esc(q.prompt || 'Untitled question...')}</div>
        </button>
      `).join('');

      listEl.querySelectorAll('[data-select-q]').forEach((btn) => {
        btn.onclick = () => {
          state.activeIdx = Number(btn.getAttribute('data-select-q'));
          renderAll();
        };
      });

      const q = state.questions[state.activeIdx] || state.questions[0];
      if (!q) return;

      const mediaPreviewUrl = (q.mediaType === 'image' || q.mediaType === 'upload') ? safeUrl(q.mediaUrl) : '';
      const isUploadMode = q.mediaType === 'upload' || (q.mediaType === 'image' && String(q.mediaUrl || '').startsWith('data:image/'));
      editorEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div class="flex items-center gap-2">
            <span class="rounded-md bg-light-primary px-2.5 py-1 font-mono text-label-md font-bold text-light-on-primary">Question ${state.activeIdx + 1}</span>
            <select id="q-timelimit" aria-label="Question time limit" class="rounded-lg border border-light-outline-variant bg-light-surface px-3 py-1.5 text-label-md font-semibold text-light-on-surface">
              ${[10, 15, 20, 30, 45, 60, 90].map((s) => `<option value="${s}" ${q.timeLimit === s ? 'selected' : ''}>${s}s timer</option>`).join('')}
            </select>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" id="q-up-btn" class="rounded-lg border border-light-outline-variant p-2 text-light-on-surface-variant hover:bg-light-surface-container-low" title="Move Up" ${state.activeIdx === 0 ? 'disabled' : ''}>
              <span class="material-symbols-outlined text-[18px]">arrow_upward</span>
            </button>
            <button type="button" id="q-down-btn" class="rounded-lg border border-light-outline-variant p-2 text-light-on-surface-variant hover:bg-light-surface-container-low" title="Move Down" ${state.activeIdx === state.questions.length - 1 ? 'disabled' : ''}>
              <span class="material-symbols-outlined text-[18px]">arrow_downward</span>
            </button>
            <button type="button" id="q-dup-btn" class="rounded-lg border border-light-outline-variant p-2 text-light-on-surface-variant hover:bg-light-surface-container-low" title="Duplicate question">
              <span class="material-symbols-outlined text-[18px]">content_copy</span>
            </button>
            <button type="button" id="q-del-btn" class="rounded-lg border border-light-error/30 p-2 text-light-error hover:bg-light-error-container/40" title="Delete question" ${state.questions.length <= 1 ? 'disabled' : ''}>
              <span class="material-symbols-outlined text-[18px]">delete</span>
            </button>
          </div>
        </div>

        <div class="mt-4 space-y-4">
          <div>
            <label for="q-prompt-input" class="block text-label-lg font-semibold text-light-on-surface">Question Prompt <span class="text-light-error">*</span></label>
            <textarea id="q-prompt-input" rows="3" placeholder="Ask a clear question..." class="mt-1.5 w-full rounded-lg border border-light-outline-variant bg-light-surface-bright px-3.5 py-2.5 text-body-lg text-light-on-surface focus:border-light-primary">${esc(q.prompt)}</textarea>
          </div>

          <div class="grid sm:grid-cols-2 gap-3 rounded-lg border border-light-outline-variant bg-light-surface-container-low p-3.5">
            <div>
              <label for="q-media-type" class="block text-label-md font-semibold text-light-on-surface">Optional Question Media</label>
              <select id="q-media-type" class="mt-1 w-full rounded-lg border border-light-outline-variant bg-light-surface-bright px-3 py-2 text-body-md">
                <option value="none" ${q.mediaType === 'none' ? 'selected' : ''}>None</option>
                <option value="image" ${q.mediaType === 'image' && !isUploadMode ? 'selected' : ''}>Image URL</option>
                <option value="upload" ${isUploadMode ? 'selected' : ''}>Upload Image</option>
              </select>
            </div>
            <div>
              ${isUploadMode ? `
                <div id="q-media-dropzone" class="rounded-lg border-2 border-dashed border-light-outline-variant bg-light-surface-bright p-3 text-center transition-colors">
                  <label for="q-media-file" class="block cursor-pointer text-label-md font-semibold text-light-on-surface">Drag &amp; drop image here or click to upload (PNG/JPG/WebP, max 1MB)</label>
                  <input id="q-media-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="mt-2 w-full text-body-sm" />
                </div>
              ` : `
                <label for="q-media-url" class="block text-label-md font-semibold text-light-on-surface">HTTPS Image URL</label>
                <input id="q-media-url" type="url" value="${esc(q.mediaUrl || '')}" ${q.mediaType === 'none' ? 'disabled' : ''} placeholder="https://example.com/diagram.png" class="mt-1 w-full rounded-lg border border-light-outline-variant bg-light-surface-bright px-3 py-2 text-body-md disabled:opacity-50" />
              `}
            </div>
            ${mediaPreviewUrl ? `<div class="sm:col-span-2 flex items-center gap-3"><img src="${esc(mediaPreviewUrl)}" alt="Question preview" class="max-h-40 rounded-lg border border-light-outline-variant object-contain" /><button type="button" id="q-media-clear" class="rounded-lg border border-light-outline-variant px-2.5 py-1 text-label-sm text-light-error hover:bg-light-error-container/30">Remove</button></div>` : ''}
          </div>

          <div>
            <div class="flex items-center justify-between">
              <span class="text-label-lg font-semibold text-light-on-surface">Answer Choices (select one or more correct)</span>
              <span class="text-label-sm text-light-on-surface-variant">At least 2 options required</span>
            </div>
            <div class="mt-2 grid sm:grid-cols-2 gap-3">
              ${q.options.map((opt, oi) => {
                const selectedSet = Array.isArray(q.correctIndices) && q.correctIndices.length ? q.correctIndices : [q.correctIndex];
                const isChecked = selectedSet.includes(oi);
                return `
                <div class="flex items-center gap-2 rounded-lg border p-2.5 ${isChecked ? 'border-light-primary bg-light-primary-container/35' : 'border-light-outline-variant bg-light-surface-bright'}">
                  <input type="checkbox" name="correct-opt" value="${oi}" ${isChecked ? 'checked' : ''} aria-label="Mark option ${oi + 1} as correct" class="h-4 w-4 accent-[#4B6700]" />
                  <input type="text" data-opt-idx="${oi}" value="${esc(opt)}" placeholder="Option ${oi + 1}${oi < 2 ? ' *' : ' (optional)'}" class="flex-1 bg-transparent text-body-md text-light-on-surface focus:outline-none" />
                </div>`;
              }).join('')}
            </div>
          </div>

          <div class="grid sm:grid-cols-2 gap-4">
            <div>
              <label for="q-explanation" class="block text-label-md font-semibold text-light-on-surface">Answer Explanation</label>
              <input id="q-explanation" type="text" value="${esc(q.explanation || '')}" placeholder="Shown right after each round..." class="mt-1 w-full rounded-lg border border-light-outline-variant bg-light-surface-bright px-3 py-2 text-body-md" />
            </div>
            <div>
              <label for="q-hints" class="block text-label-md font-semibold text-light-on-surface">Mystery Clues / Hints (separate with |)</label>
              <input id="q-hints" type="text" value="${esc((q.hints || []).join(' | '))}" placeholder="Clue 1 | Clue 2 | Clue 3" class="mt-1 w-full rounded-lg border border-light-outline-variant bg-light-surface-bright px-3 py-2 text-body-md" />
            </div>
          </div>
        </div>
      `;

      editorEl.querySelector('#q-prompt-input').oninput = (e) => {
        q.prompt = e.target.value;
        const sb = listEl.querySelector(`[data-select-q="${state.activeIdx}"] div:last-child`);
        if (sb) sb.textContent = q.prompt || 'Untitled question...';
        saveLocalDraft();
      };
      editorEl.querySelector('#q-timelimit').onchange = (e) => { q.timeLimit = Number(e.target.value); saveLocalDraft(); renderAll(); };
      editorEl.querySelector('#q-media-type').onchange = (e) => { q.mediaType = e.target.value; if (q.mediaType === 'none') q.mediaUrl = ''; saveLocalDraft(); renderAll(); };
      const urlInput = editorEl.querySelector('#q-media-url');
      if (urlInput) urlInput.onchange = (e) => { q.mediaUrl = e.target.value.trim(); saveLocalDraft(); renderAll(); };
      const fileInput = editorEl.querySelector('#q-media-file');
      const dropzone = editorEl.querySelector('#q-media-dropzone');
      const handleImageFile = (file) => {
        if (!file) return;
        if (file.size > 1024 * 1024) {
          toast('Image must be 1 MB or smaller.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          q.mediaType = 'image';
          q.mediaUrl = String(reader.result || '');
          saveLocalDraft();
          renderAll();
          toast('Image uploaded to question!', 'success');
        };
        reader.readAsDataURL(file);
      };
      if (fileInput) {
        fileInput.onchange = (e) => handleImageFile(e.target.files?.[0]);
      }
      if (dropzone) {
        dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add('border-light-primary', 'bg-light-primary-container/20'); };
        dropzone.ondragleave = () => { dropzone.classList.remove('border-light-primary', 'bg-light-primary-container/20'); };
        dropzone.ondrop = (e) => {
          e.preventDefault();
          dropzone.classList.remove('border-light-primary', 'bg-light-primary-container/20');
          handleImageFile(e.dataTransfer?.files?.[0]);
        };
      }
      const clearMediaBtn = editorEl.querySelector('#q-media-clear');
      if (clearMediaBtn) {
        clearMediaBtn.onclick = () => { q.mediaType = 'none'; q.mediaUrl = ''; saveLocalDraft(); renderAll(); };
      }
      editorEl.querySelector('#q-explanation').oninput = (e) => { q.explanation = e.target.value; saveLocalDraft(); };
      editorEl.querySelector('#q-hints').oninput = (e) => {
        q.hints = e.target.value.split('|').map((s) => s.trim()).filter(Boolean);
        saveLocalDraft();
      };
      editorEl.querySelectorAll('input[name="correct-opt"]').forEach((r) => {
        r.onchange = () => {
          const checked = [...editorEl.querySelectorAll('input[name="correct-opt"]:checked')].map((el) => Number(el.value));
          if (checked.length === 0) {
            r.checked = true;
            toast('Select at least one correct option.', 'warn');
            return;
          }
          q.correctIndices = checked;
          q.correctIndex = checked[0];
          saveLocalDraft();
          renderAll();
        };
      });
      editorEl.querySelectorAll('[data-opt-idx]').forEach((inp) => {
        inp.oninput = () => {
          q.options[Number(inp.getAttribute('data-opt-idx'))] = inp.value;
          saveLocalDraft();
        };
      });
      editorEl.querySelector('#q-up-btn').onclick = () => {
        if (state.activeIdx <= 0) return;
        const [item] = state.questions.splice(state.activeIdx, 1);
        state.questions.splice(state.activeIdx - 1, 0, item);
        state.activeIdx -= 1;
        saveLocalDraft();
        renderAll();
      };
      editorEl.querySelector('#q-down-btn').onclick = () => {
        if (state.activeIdx >= state.questions.length - 1) return;
        const [item] = state.questions.splice(state.activeIdx, 1);
        state.questions.splice(state.activeIdx + 1, 0, item);
        state.activeIdx += 1;
        saveLocalDraft();
        renderAll();
      };
      editorEl.querySelector('#q-dup-btn').onclick = () => {
        const clone = { ...q, id: `q-${Date.now()}-copy`, options: [...q.options], hints: [...(q.hints || [])] };
        state.questions.splice(state.activeIdx + 1, 0, clone);
        state.activeIdx += 1;
        saveLocalDraft();
        renderAll();
      };
      editorEl.querySelector('#q-del-btn').onclick = () => {
        if (state.questions.length <= 1) return;
        state.questions.splice(state.activeIdx, 1);
        state.activeIdx = Math.min(state.activeIdx, state.questions.length - 1);
        saveLocalDraft();
        renderAll();
      };
    }

    document.getElementById('add-mcq-btn').onclick = () => {
      state.questions.push(blankQuestion(state.questions.length + 1));
      state.activeIdx = state.questions.length - 1;
      saveLocalDraft();
      renderAll();
    };

    document.getElementById('add-tf-btn').onclick = () => {
      state.questions.push({
        id: `q-${Date.now()}-tf`,
        prompt: '',
        options: ['True', 'False', '', ''],
        correctIndex: 0,
        explanation: '',
        hints: [],
        timeLimit: 15,
        mediaType: 'none',
        mediaUrl: '',
      });
      state.activeIdx = state.questions.length - 1;
      saveLocalDraft();
      renderAll();
    };

    document.getElementById('review-approve-btn').onclick = () => {
      state.reviewBanner = false;
      renderAll();
      toast('Imported drafts marked as reviewed.', 'success');
    };

    // CSV Import
    const csvFile = document.getElementById('csv-file-input');
    document.getElementById('csv-import-btn').onclick = () => csvFile.click();
    csvFile.onchange = async () => {
      const file = csvFile.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.csv')) {
          throw new Error('Choose a CSV file smaller than 2 MB.');
        }
        const records = parseCsvRecords((await file.text()).replace(/^\uFEFF/, ''));
        if (records.length < 2) throw new Error('CSV must include headers and at least 1 question.');
        if (records.length > 501) throw new Error('Maximum 500 questions per CSV.');
        const headers = records[0].map((h) => h.toLowerCase());
        const idx = (k) => headers.indexOf(k);
        if (idx('prompt') < 0 || idx('correctindex') < 0) throw new Error('Missing required columns: prompt, correctIndex.');
        const optCols = [1, 2, 3, 4].map((n) => {
          const i1 = idx(`option${n}`);
          const i2 = idx(`option${String.fromCharCode(96 + n)}`);
          return i1 >= 0 ? i1 : i2;
        });
        if (optCols[0] < 0 || optCols[1] < 0) throw new Error('Include option1 & option2 (or optionA & optionB).');
        const imported = [];
        let skipped = 0;
        records.slice(1).forEach((cells, rIdx) => {
          const prompt = cells[idx('prompt')] || '';
          const opts = optCols.map((ci) => (ci >= 0 ? cells[ci] || '' : '')).filter(Boolean);
          const correctIndex = Number(cells[idx('correctindex')]);
          if (!prompt || opts.length < 2 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= opts.length) {
            skipped += 1;
            return;
          }
          imported.push({
            id: `csv-${Date.now()}-${rIdx}`,
            prompt,
            options: opts.length < 4 ? [...opts, '', ''].slice(0, 4) : opts.slice(0, 4),
            correctIndex,
            explanation: idx('explanation') >= 0 ? cells[idx('explanation')] || '' : '',
            hints: idx('hints') >= 0 ? (cells[idx('hints')] || '').split('|').filter(Boolean) : [],
            timeLimit: Math.min(120, Math.max(5, Number(cells[idx('timelimit')]) || 20)),
            mediaType: 'none',
            mediaUrl: '',
          });
        });
        if (!imported.length) throw new Error('No valid question rows found in CSV.');
        const replaceBlank = state.questions.length === 1 && !state.questions[0].prompt.trim();
        state.questions = replaceBlank ? imported : [...state.questions, ...imported];
        state.activeIdx = 0;
        state.reviewBanner = true;
        saveLocalDraft();
        renderAll();
        toast(`Loaded ${imported.length} CSV questions${skipped ? ` (${skipped} invalid rows skipped)` : ''}.`, 'success');
      } catch (err) {
        toast(err.message || 'CSV import failed.', 'error');
      } finally {
        csvFile.value = '';
      }
    };

    // Analyze button
    document.getElementById('analyze-btn').onclick = async () => {
      const cleaned = state.questions.map((q) => ({ prompt: q.prompt, explanation: q.explanation }));
      const res = await api('/api/ai/analyze', { method: 'POST', body: JSON.stringify({ questions: cleaned }) });
      if (!res.ok) return toast(res.error || 'Analysis failed.', 'error');
      const box = document.getElementById('quality-report');
      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="flex items-center justify-between">
          <strong>Quality Audit (${res.totalAnalyzed} questions)</strong>
          <button type="button" onclick="this.parentElement.parentElement.classList.add('hidden')" class="text-xs underline">Dismiss</button>
        </div>
        <p class="mt-1 text-body-md">
          Duplicates: <strong>${res.duplicates.length}</strong> · Warnings: <strong>${res.warnings.length}</strong>
        </p>
        ${res.warnings.slice(0, 5).map((w) => `<div class="text-label-sm mt-1">• Q${w.questionNumber}: ${esc(w.issue)}</div>`).join('')}
      `;
    };

    // Preview Modal
    const prevModal = document.getElementById('preview-modal');
    const renderPreview = () => {
      const q = state.questions[state.previewIdx];
      if (!q) return;
      document.getElementById('preview-body').innerHTML = `
        <div class="flex items-center justify-between text-label-md text-dark-on-surface-variant">
          <span>Question ${state.previewIdx + 1} / ${state.questions.length}</span>
          <span class="font-mono text-electric-lime">${q.timeLimit}s</span>
        </div>
        <h3 class="mt-3 font-display text-headline-md font-bold text-warm-white">${esc(q.prompt || '(No prompt yet)')}</h3>
        <div class="mt-4 grid sm:grid-cols-2 gap-3">
          ${q.options.filter((o) => o.trim()).map((o, i) => `
            <div class="rounded-lg border p-3 ${i === q.correctIndex ? 'border-electric-lime bg-electric-lime/10 text-electric-lime font-semibold' : 'border-dark-outline-variant bg-dark-surface-container text-warm-white'}">
              ${esc(o)} ${i === q.correctIndex ? '✓' : ''}
            </div>
          `).join('')}
        </div>
        ${q.explanation ? `<p class="mt-4 rounded-lg bg-dark-surface-container p-3 text-body-md text-dark-on-surface-variant">${esc(q.explanation)}</p>` : ''}
        <div class="mt-5 flex justify-between">
          <button type="button" id="pv-prev" class="rounded-lg border border-dark-outline-variant px-4 py-2 text-label-md" ${state.previewIdx === 0 ? 'disabled' : ''}>Previous</button>
          <button type="button" id="pv-next" class="rounded-lg bg-electric-lime px-4 py-2 text-label-md font-bold text-dark-on-primary" ${state.previewIdx >= state.questions.length - 1 ? 'disabled' : ''}>Next</button>
        </div>
      `;
      prevModal.querySelector('#pv-prev').onclick = () => { if (state.previewIdx > 0) { state.previewIdx--; renderPreview(); } };
      prevModal.querySelector('#pv-next').onclick = () => { if (state.previewIdx < state.questions.length - 1) { state.previewIdx++; renderPreview(); } };
    };
    document.getElementById('preview-btn').onclick = () => {
      state.previewIdx = state.activeIdx;
      renderPreview();
      prevModal.classList.remove('hidden');
    };
    document.getElementById('preview-close-btn').onclick = () => prevModal.classList.add('hidden');

    async function saveQuiz(launchAfter = false) {
      statusEl.textContent = '';
      if (state.title.trim().length < 2) {
        statusEl.textContent = 'Give your quiz a title (at least 2 characters).';
        return;
      }
      const cleanedQuestions = [];
      for (let i = 0; i < state.questions.length; i++) {
        const q = state.questions[i];
        const rawOpts = q.options.map((o) => String(o || '').trim());
        const opts = rawOpts.filter(Boolean);
        if (!q.prompt.trim()) {
          statusEl.textContent = `Question ${i + 1} needs a prompt.`;
          state.activeIdx = i;
          renderAll();
          return;
        }
        if (opts.length < 2) {
          statusEl.textContent = `Question ${i + 1} needs at least 2 answer options.`;
          state.activeIdx = i;
          renderAll();
          return;
        }
        const chosenText = rawOpts[q.correctIndex];
        let normalizedCorrect = opts.indexOf(chosenText);
        if (normalizedCorrect < 0) {
          statusEl.textContent = `Question ${i + 1}: select a non-empty option as the correct answer.`;
          state.activeIdx = i;
          renderAll();
          return;
        }
        cleanedQuestions.push({
          id: q.id,
          prompt: q.prompt.trim(),
          options: opts,
          correctIndex: normalizedCorrect,
          explanation: (q.explanation || '').trim(),
          hints: (q.hints || []).slice(0, 3),
          timeLimit: q.timeLimit || 20,
          mediaType: q.mediaType || 'none',
          mediaUrl: q.mediaType === 'image' ? (q.mediaUrl || '').trim() : '',
        });
      }

      const payload = {
        id: state.id || undefined,
        title: state.title.trim(),
        subject: state.subject,
        category: state.category,
        difficulty: state.difficulty,
        questions: cleanedQuestions,
      };
      const saveBtn = document.getElementById('save-quiz-btn');
      const hostBtn = document.getElementById('save-host-btn');
      saveBtn.disabled = true;
      hostBtn.disabled = true;

      const endpoint = state.id ? `/api/quizzes/${encodeURIComponent(state.id)}` : '/api/quizzes';
      const method = state.id ? 'PUT' : 'POST';
      await ensureGuestSession();
      const res = await api(endpoint, { method, body: JSON.stringify(payload) });

      saveBtn.disabled = false;
      hostBtn.disabled = false;

      if (!res.ok) {
        const msg = res.error || 'Could not save quiz.';
        statusEl.textContent = msg;
        toast(msg, 'error');
        return;
      }

      localStorage.removeItem(DRAFT_KEY);
      state.dirty = false;
      state.id = res.quiz.id;
      toast('Quiz saved to your studio library!', 'success');
      if (launchAfter) {
        location.href = `/host?quizId=${encodeURIComponent(res.quiz.id)}`;
      } else {
        location.href = '/library';
      }
    }

    document.getElementById('save-quiz-btn').onclick = () => saveQuiz(false);
    document.getElementById('save-host-btn').onclick = () => saveQuiz(true);

    onAuthReady(async ({ user }) => {
      if (editQuizId) {
        if (!user) await ensureGuestSession();
        const res = await api(`/api/quizzes/${encodeURIComponent(editQuizId)}`);
        if (!res.ok || !res.quiz) {
          toast(res.error || 'Quiz not found.', 'error');
          return;
        }
        state.id = res.quiz.id;
        state.title = res.quiz.title;
        state.subject = res.quiz.subject || 'General';
        state.category = res.quiz.category || 'General';
        state.difficulty = res.quiz.difficulty || 'Medium';
        state.questions = res.quiz.questions.map((q) => ({
          ...q,
          options: q.options.length < 4 ? [...q.options, '', ''].slice(0, 4) : q.options.slice(0, 4),
          hints: q.hints || [],
          mediaType: q.mediaType || 'none',
          mediaUrl: q.mediaUrl || '',
        }));
        syncMetaInputs();
        renderAll();
        return;
      }

      // Check local draft
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.title || parsed.questions?.some((q) => q.prompt))) {
            recoveryEl.classList.remove('hidden');
            document.getElementById('draft-restore-btn').onclick = () => {
              state.title = parsed.title || '';
              state.subject = parsed.subject || 'General';
              state.category = parsed.category || 'General';
              state.difficulty = parsed.difficulty || 'Medium';
              state.questions = parsed.questions?.length ? parsed.questions : [blankQuestion(1)];
              syncMetaInputs();
              renderAll();
              recoveryEl.classList.add('hidden');
            };
            document.getElementById('draft-discard-btn').onclick = () => {
              localStorage.removeItem(DRAFT_KEY);
              recoveryEl.classList.add('hidden');
            };
          }
        }
      } catch {}
      syncMetaInputs();
      renderAll();
    });
  }

  document.addEventListener('DOMContentLoaded', initCreator);
})();
