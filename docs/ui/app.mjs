import { createEngine, answer, relocalize } from '../engine/answer.mjs';
import { CHECKS } from '../engine/check.mjs';
import { STRINGS } from './strings.mjs';
import { recordOutcome, recordTime, recordVote, resetSession, sessionFigures } from './session.mjs';
import { DISPLAY_WORDS_PER_SECOND, isAlwaysVerbatim, isComputedLine, selectWording, tokenRate } from './wording.mjs';
import { createModelController } from './model.mjs';

const $ = (id) => document.getElementById(id);
const dataUrl = (name) => new URL(`../data/${name}`, import.meta.url);
// Pinned LFM Open License v1.0 file from the model card at the revision we use.
const MODEL_LICENSE_URL = 'https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/blob/65693412fd6c53fe9bddcebf5e0a99fa08f2a870/LICENSE';

const state = {
  locale: 'ar', theme: null, engine: null, status: 'loading', score: null, scoreStatus: 'loading',
  draft: '', asked: '', result: null, vote: null, page: 'ask', clause: null,
  answerId: 0, initialWording: null, wording: { status: 'idle', data: null },
};
const t = () => STRINGS[state.locale];
const model = createModelController({ onChange: onModelChange });
let modelPaintFrame = 0;
const WORD_PACE_MS = 1000 / DISPLAY_WORDS_PER_SECOND;
let wordingDisplay = null;
let paceFrame = 0;
let paceLast = 0;

// ---------- small helpers ----------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

let sayFrame = 0;
let saySeq = 0;
const cancelSay = () => { saySeq += 1; if (sayFrame) cancelAnimationFrame(sayFrame); sayFrame = 0; };
const say = (text) => {
  cancelSay();
  const seq = saySeq;
  $('live').textContent = '';
  sayFrame = requestAnimationFrame(() => { sayFrame = 0; if (seq === saySeq) $('live').textContent = text; });
};
const readPref = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const savePref = (key, value) => { try { localStorage.setItem(key, value); } catch { /* preference lasts for this visit */ } };
const percent = (r) => (r && r.value !== null ? `${(r.value * 100).toFixed(r.value === 1 ? 0 : 1)}%` : t().dash);
const fraction = (r) => (r && r.denominator ? h('bdi', { dir: 'ltr' }, `${r.numerator}/${r.denominator}`) : t().dash);

function tankerMark() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 44 28');
  svg.setAttribute('class', 'mark');
  svg.setAttribute('aria-hidden', 'true');
  const add = (name, attrs) => { const n = document.createElementNS(svg.namespaceURI, name); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); svg.append(n); };
  add('rect', { x: 2, y: 4, width: 27, height: 14, rx: 7 });
  add('path', { d: 'M29 9h6l6 6v7H2M10 8v6M15.500 8v6M21 8v6' });
  add('circle', { cx: 10, cy: 23, r: 3 });
  add('circle', { cx: 32, cy: 23, r: 3 });
  return svg;
}

// The cab of the tanker that carries the question box. It faces right and is mirrored in Arabic.
function tankerCab() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 120 132');
  svg.setAttribute('class', 'cab');
  svg.setAttribute('aria-hidden', 'true');
  const add = (cls, d) => { const n = document.createElementNS(svg.namespaceURI, 'path'); n.setAttribute('class', cls); n.setAttribute('d', d); svg.append(n); };
  add('cab-body', 'M8 14h58c8 0 13 4 17 11l17 33 12 5c4 2 6 5 6 10v41c0 4-3 7-7 7H8z');
  add('cab-window', 'M44 27h21c4 0 6 1 8 5l14 28H44z');
  add('cab-line', 'M34 27v78M44 74h12');
  add('cab-light', 'M106 78h12v12h-12z');
  add('cab-stripe', 'M8 100h110v8H8z');
  return svg;
}

// ---------- optional model wording (markup kept in one render function) ----------

const formatBytes = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes >= 1e3 ? `${(bytes / 1e3).toFixed(0)} kB` : `${bytes} B`);

function phaseLabel(phase) {
  const s = t();
  if (phase === 'download') return s.modelPhaseDownload;
  if (phase === 'initialize') return s.modelPhaseInitialize;
  if (phase === 'probe') return s.modelPhaseProbe;
  return s.dash;
}

function modelPanel() {
  const s = t();
  const ms = model.getState();
  const status = ms.status;
  const note = status === 'unsupported' ? s.modelUnsupported : status === 'failed' ? s.modelFailed : s.modelDownload;
  const stateText = status === 'loading' ? phaseLabel(ms.phase) : status === 'ready' ? s.modelReady : '';
  const actions = h('div', { class: 'model-actions' });
  if (status === 'off') actions.append(h('button', { type: 'button', class: 'outline model-enable', onclick: enableModel }, s.modelEnable));
  else if (status === 'loading') {
    actions.append(h('button', { type: 'button', class: 'outline model-cancel', onclick: cancelModelLoad }, s.modelCancelDownload));
    actions.append(h('span', { class: 'model-cancel-note small muted' }, s.modelCancelNote));
  } else if (status === 'ready') actions.append(h('button', { type: 'button', class: 'outline model-disable', onclick: disableModel }, s.modelDisable));
  else if (status === 'failed' || status === 'unsupported') actions.append(h('button', { type: 'button', class: 'outline model-retry', onclick: retryModel }, s.modelRetry));
  let progress = null;
  if (status === 'loading') {
    const pr = ms.progress;
    const known = pr && pr.loaded !== null && pr.total !== null;
    const props = { class: 'model-progress' };
    if (known) { props.max = pr.total; props.value = pr.loaded; }
    const fileText = pr?.file ? (known ? `${pr.file} — ${formatBytes(pr.loaded)} / ${formatBytes(pr.total)}` : pr.file) : '';
    progress = h('div', { class: 'model-progress-wrap' }, h('progress', props), h('span', { class: 'model-file small muted' }, fileText));
  }
  return h('section', { class: 'model-panel', id: 'model-panel', 'data-status': status, 'data-phase': status === 'loading' ? (ms.phase ?? '') : null, 'aria-labelledby': 'model-title' },
    h('h2', { id: 'model-title', class: 'model-title' }, s.modelWording),
    h('p', { class: 'model-note small muted' }, note),
    stateText ? h('p', { class: 'model-state small' }, stateText) : null,
    progress,
    actions);
}

function placeholderLine(line, index) {
  const computed = isComputedLine(line);
  const verbatim = !computed && Boolean(line.verbatim);
  return {
    index, sourceText: line.text, computed, verbatim,
    status: computed ? 'computed' : verbatim ? 'policy' : 'waiting',
    source: computed ? 'computed' : verbatim ? 'policy' : null,
    reason: computed ? 'computed' : verbatim ? 'verbatim' : null,
    text: computed || verbatim ? line.text : '', count: 0,
  };
}

function currentWording() {
  const g = model.getState().gen;
  if (g && g.job.answerId === state.answerId) return g;
  const job = state.initialWording;
  if (job && job.answerId === state.answerId) {
    return {
      id: null, job, status: 'queued', n: 0, firstMs: 0, elapsedMs: 0, reason: null,
      lines: job.lines.map((line, index) => placeholderLine(line, index)),
    };
  }
  return null;
}

const wordingActive = (gen) => gen.status === 'queued' || gen.status === 'streaming';

function wordingSpeedText(gen) {
  const s = t();
  if (!['queued', 'streaming', 'done'].includes(gen.status)) return s.dash;
  const rate = tokenRate(gen.n, gen.elapsedMs);
  return rate && rate > 0 ? `${rate.toFixed(1)} ${s.tps}` : s.dash;
}

function clauseLinesOf(gen) {
  return (gen.lines ?? []).filter((line, index) => !(line.computed || isComputedLine(gen.job.lines[index])));
}

function wordingCheckText(gen) {
  const s = t();
  if (wordingActive(gen)) return s.checking;
  if (gen.status === 'done') {
    const clauses = clauseLinesOf(gen);
    const matched = clauses.filter((line) => line.source === 'model').length;
    return clauses.length ? s.wordingCheck(matched, clauses.length) : s.incomplete;
  }
  return s.incomplete;
}

function wordingNoteText(gen) {
  const s = t();
  if (gen.status === 'stopped' || gen.status === 'cancelled') return s.wordingStopped;
  if (gen.status === 'rejected') return s.wordingHidden;
  if (gen.status === 'failed') return s.modelFailed;
  return '';
}

function pipelineRefs(job) {
  const s = t();
  return h('ul', { class: 'pipeline-refs' }, job.refs.map((entry) => {
    const found = policyOf(entry.ref);
    const label = found ? s.clause(found.passage.n) : s.orderSource(entry.ref);
    const cls = found ? 'ref-link' : 'ref-link order-ref';
    if (entry.source > 0) {
      return h('li', {}, h('a', { class: cls, href: `#source-${entry.source}`, onclick: (e) => openSource(e, entry.source) }, label));
    }
    return h('li', {}, h('span', { class: cls }, label));
  }));
}

function lineLabelFor(sourceLine, lineState) {
  const s = t();
  const computed = Boolean(lineState?.computed || lineState?.source === 'computed' || isComputedLine(sourceLine));
  if (computed || lineState?.source === 'verified') return s.verifiedText;
  return lineState?.source === 'policy' ? s.policyLineLabel : s.modelLineLabel;
}

function wordingLineMarkup(sourceLine, lineState, index) {
  const s = t();
  const state = lineState ?? placeholderLine(sourceLine, index);
  const computed = Boolean(state.computed || state.source === 'computed' || isComputedLine(sourceLine));
  return h('li', {
    class: 'wording-line',
    'data-index': index,
    'data-status': state.status,
    'data-source': state.source ?? 'pending',
    'data-reason': state.reason ?? '',
    'data-verbatim': state.verbatim ? 'true' : 'false',
    'data-computed': computed ? 'true' : 'false',
  },
    h('div', { class: 'line-output' },
      h('span', { class: 'line-label' }, lineLabelFor(sourceLine, state)),
      h('p', { class: 'line-text', dir: 'auto' }, state.text || '')),
    computed ? null : h('div', { class: 'line-clause' },
      h('span', { class: 'line-column-label' }, s.clauseColumnLabel),
      h('p', { class: 'line-clause-text', dir: 'auto' }, sourceLine.text)));
}

function wordingSection(gen) {
  const s = t();
  const active = wordingActive(gen);
  const step = (name, label, value) => h('li', { class: 'pipeline-step', 'data-step': name },
    h('span', { class: 'pipeline-label' }, label), h('div', { class: 'pipeline-value' }, value));
  return h('section', { class: 'wording', id: 'wording', 'data-status': gen.status, 'data-pacing': 'false', 'aria-labelledby': 'wording-title' },
    h('div', { class: 'wording-head' },
      h('h3', { id: 'wording-title' }, s.modelWording),
      active ? h('span', { class: 'wording-writing small muted' }, s.wordingWriting) : null,
      active ? h('button', { type: 'button', class: 'outline wording-stop', onclick: stopWording }, s.stop) : null),
    h('p', { class: 'wording-note small' }, wordingNoteText(gen)),
    h('ol', { class: 'wording-pipeline' },
      step('question', s.pipelineQuestion, h('span', { class: 'pipeline-question', dir: 'auto' }, gen.job.question)),
      step('sources', s.sources, pipelineRefs(gen.job)),
      step('wording', s.pipelineWording, h('span', { class: 'wording-speed' }, wordingSpeedText(gen))),
      step('check', s.pipelineCheck, h('span', { class: 'check-state' }, wordingCheckText(gen)))),
    h('ol', { class: 'wording-lines', lang: gen.job.locale },
      gen.job.lines.map((sourceLine, index) => wordingLineMarkup(sourceLine, gen.lines?.[index], index))),
    h('p', { class: 'wording-limit small muted' }, s.wordingLimit));
}

function stopPace() {
  if (paceFrame) { cancelAnimationFrame(paceFrame); paceFrame = 0; }
  paceLast = 0;
}

function clearWordingDisplay() {
  stopPace();
  wordingDisplay = null;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function displayUnits(text) {
  if (!text) return [];
  const units = [];
  const re = /\s*\S+\s*/gu;
  let pos = 0;
  for (const match of text.matchAll(re)) {
    if (match.index > pos) units.push(text.slice(pos, match.index));
    units.push(match[0]);
    pos = match.index + match[0].length;
  }
  if (pos < text.length) units.push(text.slice(pos));
  return units;
}

function queueAdded(entry, target) {
  if (typeof target !== 'string' || !target) return false;
  if (!target.startsWith(entry.accepted)) {
    entry.accepted = target;
    entry.shown = target;
    entry.queue.length = 0;
    return true;
  }
  const added = target.slice(entry.accepted.length);
  if (!added) return false;
  entry.accepted = target;
  entry.queue.push(...displayUnits(added));
  return true;
}

function nextQueuedLine(display) {
  for (const pair of display.lines) {
    if (pair[1].queue.length) return { index: pair[0], entry: pair[1] };
  }
  return null;
}

function paintPacedLineText(display, index, entry) {
  const text = display.root.querySelector(`.wording-line[data-index="${index}"] .line-text`);
  if (text && text.textContent !== entry.shown) text.textContent = entry.shown;
}

function paceTick(now) {
  paceFrame = 0;
  const display = wordingDisplay;
  if (!display) return;
  if (paceLast === 0) paceLast = now - WORD_PACE_MS;
  if (now - paceLast > WORD_PACE_MS * 5) paceLast = now - WORD_PACE_MS;
  let emitted = 0;
  while (now - paceLast >= WORD_PACE_MS && emitted < 2) {
    const next = nextQueuedLine(display);
    if (!next) break;
    let unit = next.entry.queue.shift();
    while (unit !== undefined && !/\S/.test(unit)) {
      next.entry.shown += unit;
      paintPacedLineText(display, next.index, next.entry);
      unit = next.entry.queue.shift();
    }
    if (unit === undefined) { paceLast += WORD_PACE_MS; continue; }
    next.entry.shown += unit;
    paintPacedLineText(display, next.index, next.entry);
    paceLast += WORD_PACE_MS;
    emitted += 1;
  }
  const more = nextQueuedLine(display) !== null;
  display.root.dataset.pacing = more ? 'true' : 'false';
  if (more) paceFrame = requestAnimationFrame(paceTick);
  else paceLast = 0;
}

function schedulePace() {
  if (paceFrame) return;
  paceFrame = requestAnimationFrame(paceTick);
}

function paintModelWording(gen) {
  const root = $('wording');
  if (!root) return;
  const s = t();
  const active = wordingActive(gen);
  root.dataset.status = gen.status;
  const newRoot = !wordingDisplay || wordingDisplay.root !== root || wordingDisplay.answerId !== gen.job.answerId;
  if (newRoot) {
    stopPace();
    wordingDisplay = { root, answerId: gen.job.answerId, lines: new Map() };
  }
  const display = wordingDisplay;
  display.root = root;
  const reduced = reducedMotion();
  const terminalInstant = !wordingActive(gen) && (newRoot || gen.status !== 'done');
  if (reduced || terminalInstant) stopPace();
  root.querySelectorAll('.wording-line').forEach((item) => {
    const index = Number(item.dataset.index);
    const line = gen.lines?.[index];
    const sourceLine = gen.job.lines[index];
    if (!line || !sourceLine) return;
    if (!display.lines.has(index)) display.lines.set(index, { shown: '', accepted: '', queue: [] });
    const entry = display.lines.get(index);
    const computed = Boolean(line.computed || line.source === 'computed' || isComputedLine(sourceLine));
    const direct = (target) => {
      entry.queue.length = 0;
      entry.accepted = target;
      entry.shown = target;
    };
    if (computed) direct(sourceLine.text);
    else if (reduced || terminalInstant) direct(line.text || '');
    else if (line.source === 'policy' || line.source === 'verified' || line.status === 'failed') direct(line.text || '');
    else if (line.source === 'computed') direct(sourceLine.text);
    else if (line.source === 'model' || line.status === 'streaming' || line.status === 'waiting') {
      queueAdded(entry, line.text || '');
    } else direct(line.text || '');
    item.dataset.status = line.status;
    item.dataset.source = line.source ?? 'pending';
    item.dataset.reason = line.reason ?? '';
    const label = item.querySelector('.line-label');
    if (label) label.textContent = lineLabelFor(sourceLine, line);
    const text = item.querySelector('.line-text');
    if (text) text.textContent = entry.shown;
  });
  if (!reduced && !terminalInstant) {
    const queued = nextQueuedLine(display) !== null;
    root.dataset.pacing = queued ? 'true' : 'false';
    if (queued) schedulePace();
    else { stopPace(); }
  } else {
    root.dataset.pacing = 'false';
  }
  const speedEl = root.querySelector('.wording-speed');
  if (speedEl) speedEl.textContent = wordingSpeedText(gen);
  const checkEl = root.querySelector('.check-state');
  if (checkEl) {
    checkEl.textContent = wordingCheckText(gen);
    if (gen.status === 'done') {
      const clauses = clauseLinesOf(gen);
      const matched = clauses.filter((line) => line.source === 'model').length;
      checkEl.dataset.matched = String(matched);
      checkEl.dataset.total = String(clauses.length);
    }
  }
  const noteEl = root.querySelector('.wording-note');
  if (noteEl) noteEl.textContent = wordingNoteText(gen);
  const writingEl = root.querySelector('.wording-writing');
  const stopEl = root.querySelector('.wording-stop');
  if (active) {
    if (writingEl) writingEl.textContent = s.wordingWriting;
    return;
  }
  const stopFocused = stopEl && document.activeElement === stopEl;
  stopEl?.remove();
  writingEl?.remove();
  if (stopFocused) $('answer-title')?.focus({ preventScroll: true });
}

function paintModel() {
  const ms = model.getState();
  const panel = $('model-panel');
  if (panel) {
    if (panel.dataset.status !== ms.status) {
      panel.replaceWith(modelPanel());
    } else if (ms.status === 'loading') {
      const s = t();
      const stateEl = panel.querySelector('.model-state');
      if (stateEl) stateEl.textContent = phaseLabel(ms.phase);
      panel.dataset.phase = ms.phase ?? '';
      const pr = ms.progress;
      const prog = panel.querySelector('.model-progress');
      const fileEl = panel.querySelector('.model-file');
      const known = pr && pr.loaded !== null && pr.total !== null;
      if (prog) {
        if (known) { prog.max = pr.total; prog.value = pr.loaded; }
        else { prog.removeAttribute('value'); prog.removeAttribute('max'); }
      }
      if (fileEl) fileEl.textContent = pr?.file ? (known ? `${pr.file} — ${formatBytes(pr.loaded)} / ${formatBytes(pr.total)}` : pr.file) : '';
    }
  }
  const gen = currentWording();
  if (gen) paintModelWording(gen);
}

function scheduleModelPaint() {
  if (modelPaintFrame) return;
  modelPaintFrame = requestAnimationFrame(() => { modelPaintFrame = 0; paintModel(); });
}

function cancelModelPaint() {
  if (modelPaintFrame) { cancelAnimationFrame(modelPaintFrame); modelPaintFrame = 0; }
}

function removeWordingUI() {
  const root = $('wording');
  const stop = root?.querySelector('.wording-stop');
  const stopFocused = stop && document.activeElement === stop;
  clearWordingDisplay();
  root?.remove();
  document.querySelector('.verified-label')?.remove();
  if (stopFocused) $('answer-title')?.focus({ preventScroll: true });
}

function enableModel() { model.enable(); scheduleModelPaint(); }
function cancelModelLoad() { cancelModelPaint(); model.cancelLoad(); scheduleModelPaint(); }
function retryModel() { model.enable(); scheduleModelPaint(); }
function disableModel() {
  cancelModelPaint();
  cancelSay();
  clearWordingDisplay();
  model.disable();
  removeWordingUI();
  scheduleModelPaint();
}
function stopWording() { clearWordingDisplay(); model.stop(); }

function onModelChange(ms, event) {
  if (event?.type === 'terminal') {
    if (event.job && event.job.answerId === state.answerId && state.page === 'ask') {
      const s = t();
      if (event.status === 'done') say(`${s.answered}: ${state.result?.title ?? ''}`);
      else if (event.status === 'rejected') say(s.wordingHidden);
      else if (event.status === 'stopped' || event.status === 'cancelled') say(s.wordingStopped);
      else if (event.status === 'failed') say(s.modelFailed);
    }
    cancelModelPaint();
    paintModel();
    return;
  }
  scheduleModelPaint();
}

// ---------- header and footer ----------

function renderChrome() {
  const s = t();
  document.documentElement.lang = state.locale;
  document.documentElement.dir = s.dir;
  document.title = s.titles[state.page];
  $('skip').textContent = s.skip;
  const link = (page) => h('a', { href: `#${page}`, 'aria-current': state.page === page ? 'page' : null }, s[page]);
  const dark = isDark();
  $('header').replaceChildren(h('div', { class: 'wrap bar' },
    h('a', { class: 'brand', href: '#ask' }, tankerMark(), h('span', {}, s.brand)),
    h('nav', { 'aria-label': s.nav }, link('ask'), link('score'), link('policies')),
    h('div', { class: 'tools' },
      h('button', { type: 'button', class: 'plain', id: 'theme', onclick: toggleTheme }, dark ? s.themeLight : s.themeDark),
      h('button', { type: 'button', class: 'plain', id: 'language', lang: s.otherCode, onclick: toggleLanguage }, s.other))));
  $('footer').replaceChildren(h('div', { class: 'wrap' },
    h('p', {}, s.footer),
    h('p', { class: 'small' }, s.modelCredit, ' ', h('a', { href: MODEL_LICENSE_URL, rel: 'noopener noreferrer' }, s.modelLicense), '.')));
}

const isDark = () => (state.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';

function applyTheme() {
  if (state.theme) document.documentElement.dataset.theme = state.theme;
  else delete document.documentElement.dataset.theme;
}

function toggleTheme() {
  state.theme = isDark() ? 'light' : 'dark';
  savePref('mowred.theme', state.theme);
  applyTheme();
  renderChrome();
  $('theme').focus();
}

function toggleLanguage() {
  keepDraft();
  cancelModelPaint();
  cancelSay();
  clearWordingDisplay();
  model.invalidate();
  state.locale = t().otherCode;
  savePref('mowred.language', state.locale);
  // The same answer is shown again in the other language. It is not a new interaction.
  if (state.result) state.result = relocalize(state.result, state.locale, state.engine);
  render();
  showClause();
  $('language').focus({ preventScroll: true });
}

// ---------- ask page ----------

const keepDraft = () => { const box = $('question'); if (box) state.draft = box.value; };

function submit(text, resolve = null) {
  const query = text.trim();
  if (!query) { $('question')?.focus(); return; }
  if (state.status !== 'ready') return;
  cancelSay();
  cancelModelPaint();
  clearWordingDisplay();
  model.invalidate();
  const start = performance.now();
  const pending = resolve ?? state.result?.pending ?? null;
  // The answer follows the language of the question. The page follows too, so both stay in one direction.
  state.result = answer(query, state.locale, pending ? { pending } : null, state.engine);
  if (state.result.locale !== state.locale) { state.locale = state.result.locale; savePref('mowred.language', state.locale); }
  // The engine decides what may be shown back. Private numbers never are.
  state.asked = state.result.echo;
  state.draft = '';
  state.vote = null;
  state.answerId += 1;
  const selection = state.result && model.getState().status === 'ready' ? selectWording(state.result) : null;
  const job = selection ? {
    answerId: state.answerId, locale: selection.locale, question: selection.question,
    lines: selection.lines.map((line) => {
      const computed = isComputedLine(line);
      return { ...line, computed, verbatim: !computed && isAlwaysVerbatim(line.factId, selection.locale) };
    }),
    refs: selection.refs,
  } : null;
  state.initialWording = job;
  render();
  recordTime(performance.now() - start);
  recordOutcome(state.result.kind);
  $('answer-title').focus({ preventScroll: true });
  if (job) $('wording')?.scrollIntoView({ block: 'start', behavior: 'auto' });
  else $('answer')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  state.initialWording = null;
  const started = job ? model.submit(job) : false;
  if (started) {
    scheduleModelPaint();
  } else {
    if (job) removeWordingUI();
    say(`${t().answered}: ${state.result.title}`);
  }
}

function askForm() {
  const s = t();
  const box = h('textarea', { id: 'question', rows: 2, dir: 'auto', maxlength: 400, placeholder: s.placeholder, 'aria-describedby': 'hint', autocomplete: 'off',
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(box.value); } } });
  box.value = state.draft;
  return h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); submit(box.value); } },
    h('label', { for: 'question' }, s.label), box,
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'solid', disabled: state.status !== 'ready' }, s.submit), h('span', { id: 'hint', class: 'muted small' }, s.hint)));
}

function sampleOrders() {
  const s = t();
  return h('div', { class: 'samples' }, h('span', { class: 'small muted', id: 'samples-label' }, s.tryOrder),
    h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'samples-label' },
      ['A24', 'A39', 'A22'].map((id) => h('button', { type: 'button', class: 'chip', disabled: state.status !== 'ready', onclick: () => submit(s.orderQuery(id)) }, h('bdi', { dir: 'ltr' }, id)))));
}

function accuracyLine() {
  const s = t();
  const card = state.score;
  if (!card) return null;
  const m = card.metrics?.answerAccuracy;
  return h('p', { class: 'small muted' }, h('a', { href: '#score' }, card.status === 'measured' ? s.accuracyLink(percent(m), m.denominator) : s.accuracyPending));
}

function topQuestions() {
  const s = t();
  return h('aside', { class: 'top', 'aria-labelledby': 'top-title' }, h('h2', { id: 'top-title' }, s.top),
    h('ul', {}, s.questions.map((q) => h('li', {}, h('button', { type: 'button', disabled: state.status !== 'ready', onclick: () => submit(q) }, h('span', {}, q), h('span', { class: 'arrow', 'aria-hidden': 'true' }, state.locale === 'ar' ? '←' : '→'))))));
}

function askPage() {
  const s = t();
  const answered = Boolean(state.result);
  return h('div', { class: 'ask-page' },
    h('div', { class: `wrap hero${answered ? ' answered' : ''}` },
      h('h1', { class: answered ? 'compact' : '' }, s.h1),
      answered ? null : h('p', { class: 'lead' }, s.lead),
      h('div', { class: 'truck' },
        h('div', { class: 'tank' }, h('p', { class: 'eyebrow' }, s.eyebrow), askForm()),
        tankerCab(),
        h('div', { class: 'wheels', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'))),
      sampleOrders()),
    h('div', { class: 'wrap ask-grid' },
      h('div', { class: 'main' },
        modelPanel(), statusLine(), answered ? answerCard() : null,
        h('p', { class: 'small muted' }, s.method), h('div', { id: 'accuracy' }, accuracyLine())),
      topQuestions()));
}

function statusLine() {
  const s = t();
  if (state.status === 'loading') return h('p', { class: 'muted state' }, s.loading);
  if (state.status === 'failed') return h('div', { class: 'notice error', role: 'alert' }, h('p', {}, s.failed), h('button', { type: 'button', class: 'outline', onclick: load }, s.retry));
  return state.result ? null : h('p', { class: 'muted state' }, s.empty);
}

// ---------- answer card ----------

function answerCard() {
  const s = t();
  const r = state.result;
  const refs = r.citedRefs;
  const cites = (b) => (b.refs ?? []).map((ref) => { const n = refs.indexOf(ref) + 1; return h('a', { class: 'cite', href: `#source-${n}`, 'aria-label': s.cite(n), onclick: (e) => openSource(e, n) }, h('bdi', {}, String(n))); });
  const pick = (...roles) => r.blocks.filter((b) => roles.includes(b.role));
  const line = (tag, b, cls) => h(tag, { class: cls, dir: 'auto' }, b.text, ' ', cites(b));
  const section = (title, body) => (body.length ? h('section', {}, h('h3', {}, title), body) : null);

  const lead = pick('verdict', 'question', 'limit');
  const summary = pick('summary');
  const steps = pick('step');
  const conditions = pick('condition');
  const next = pick('next');
  // In a refusal or a referral, policy lines come after the limit under their own heading.
  const aside = r.kind === 'refuse' || r.kind === 'escalate';
  const wording = currentWording();
  return h('article', { class: `card ${r.kind}`, id: 'answer', 'aria-labelledby': 'answer-title' },
    h('p', { class: 'kind' }, s.kinds[r.kind]),
    h('h2', { id: 'answer-title', tabindex: '-1' }, r.title),
    state.asked ? h('p', { class: 'asked small muted' }, `${s.youAsked}: `, h('bdi', {}, state.asked)) : null,
    r.kind === 'tool' ? h('p', { class: 'demo small' }, s.toolNote) : null,
    wording ? wordingSection(wording) : null,
    wording ? h('p', { class: 'verified-label small muted' }, s.verifiedText) : null,
    lead.map((b) => line('p', b, 'key')),
    r.clarification ? choices(r) : null,
    aside ? section(s.related, summary.map((b) => line('p', b))) : summary.map((b, i) => line('p', b, i === 0 && !lead.length ? 'key' : '')),
    section(s.steps, steps.length ? [h(steps.length > 1 ? 'ol' : 'ul', {}, steps.map((b) => line('li', b)))] : []),
    section(s.conditions, conditions.length ? [h('ul', {}, conditions.map((b) => line('li', b)))] : []),
    section(s.next, next.map((b) => line('p', b))),
    pick('referral').map((b) => line('p', b, 'referral small')),
    refs.length ? sources(r) : null,
    r.checks.factual ? checksBox(r) : null,
    r.kind === 'clarify' || r.kind === 'welcome' ? null : feedback());
}

function choices(r) {
  return h('div', { class: 'choices' }, r.clarification.choices.map((c) => h('button', { type: 'button', class: 'outline', onclick: () => submit(c.label, r.pending) }, c.orderId ? h('bdi', { dir: 'ltr' }, c.label) : c.label)));
}

function policyOf(ref) {
  const passage = state.engine.passages.get(ref);
  return passage ? { passage, policy: state.engine.kb.policies.find((p) => p.id === passage.policy) } : null;
}

function sources(r) {
  const s = t();
  return h('section', { class: 'sources' }, h('h3', {}, s.sources), h('ol', {}, r.citedRefs.map((ref, i) => {
    const found = policyOf(ref);
    const id = `source-${i + 1}`;
    if (!found) return h('li', { id, tabindex: '-1' }, h('details', {}, h('summary', {}, s.orderSource(ref)), h('p', { class: 'small' }, s.orderSourceBody)));
    const v = found.passage.variants[state.locale];
    return h('li', { id, tabindex: '-1' }, h('details', {},
      h('summary', {}, `${found.policy.title[state.locale]}${state.locale === 'ar' ? '، ' : ', '}${s.clause(found.passage.n)}: `, h('span', { class: 'muted' }, v.title)),
      h('div', { class: 'clause-text' }, v.facts.map((f) => h('p', {}, f.text))),
      h('p', {}, h('a', { href: `#policies/${ref}` }, s.openPolicy))));
  })));
}

function openSource(event, n) {
  event.preventDefault();
  const item = $(`source-${n}`);
  item.querySelector('details').open = true;
  item.scrollIntoView({ block: 'center' });
  item.querySelector('summary').focus();
}

function checksBox(r) {
  const s = t();
  return h('details', { class: 'checks' }, h('summary', {}, s.checks),
    h('p', { class: 'small' }, s.checksPassed(CHECKS.length, r.checks.factual)),
    h('ul', { class: 'small' }, CHECKS.map((c) => h('li', {}, s.checkNames[c]))),
    h('p', { class: 'small muted' }, s.checksLimit));
}

function feedback() {
  const s = t();
  const vote = (value) => () => {
    if (state.vote === value) return;
    recordVote(value, state.vote);
    state.vote = value;
    for (const v of ['helpful', 'unhelpful']) $(`vote-${v}`).setAttribute('aria-pressed', String(v === value));
    say(s.thanks);
  };
  const button = (value, label) => h('button', { type: 'button', class: 'outline small', id: `vote-${value}`, 'aria-pressed': String(state.vote === value), onclick: vote(value) }, label);
  return h('div', { class: 'feedback' }, h('div', { class: 'vote', role: 'group', 'aria-labelledby': 'vote-label' }, h('span', { id: 'vote-label' }, s.helpful), button('helpful', s.yes), button('unhelpful', s.no)),
    h('button', { type: 'button', class: 'plain', onclick: newQuestion }, s.newQuestion));
}

function newQuestion() {
  cancelModelPaint();
  cancelSay();
  clearWordingDisplay();
  model.invalidate();
  state.result = null;
  state.asked = '';
  state.draft = '';
  render();
  $('question').focus();
}

// ---------- policies page ----------

function policiesPage() {
  const s = t();
  if (state.status !== 'ready') return h('div', { class: 'wrap page' }, h('h1', {}, s.policiesTitle), statusLine());
  const { kb, passages } = state.engine;
  const l = state.locale;
  return h('div', { class: 'wrap page policies' },
    state.result ? h('p', {}, h('a', { href: '#ask', class: 'back' }, s.back)) : null,
    h('h1', {}, s.policiesTitle), h('p', { class: 'lead' }, s.policiesLead), h('p', { class: 'small muted' }, s.policyVersion(kb.version, kb.validFrom)),
    h('div', { class: 'policy-grid' },
      h('nav', { class: 'toc', 'aria-label': s.policyList }, h('ul', {}, h('li', {}, h('a', { href: '#policies/rules' }, s.rules)), kb.policies.map((p) => h('li', {}, h('a', { href: `#policies/${p.id}` }, p.title[l]))))),
      h('div', {},
        h('section', { id: 'at-rules', tabindex: '-1' }, h('h2', {}, s.rules), h('p', {}, s.rulesLead),
          h('details', { class: 'rules' }, h('summary', {}, s.showRules),
            h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, s.ruleName), h('th', { scope: 'col' }, s.ruleValue))),
              h('tbody', {}, Object.entries(kb.rulebook.rules).map(([, r]) => h('tr', {}, h('th', { scope: 'row' }, r.label[l]), h('td', {}, r[l]))))))),
        kb.policies.map((p) => h('section', { class: 'policy', id: `at-${p.id}`, tabindex: '-1' }, h('h2', {}, p.title[l]), h('p', { class: 'muted' }, p.intro[l]),
          p.clauses.map((ref) => {
            const c = passages.get(ref);
            const v = c.variants[l];
            return h('section', { class: 'clause', id: `at-${ref}`, tabindex: '-1' },
              h('h3', {}, h('a', { href: `#policies/${ref}`, class: 'num', 'aria-label': `${s.linkTo} ${s.clause(c.n)}` }, s.clause(c.n)), ' ', v.title),
              h('ul', {}, v.facts.map((f) => h('li', {}, f.text))));
          }))))));
}

// ---------- scorecard page ----------

function bar(r) {
  const el = h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'fill' }));
  el.firstChild.style.inlineSize = `${(r?.value ?? 0) * 100}%`;
  return el;
}

const ratioCell = (r) => (!r?.denominator ? h('td', { class: 'num-cell muted' }, t().dash) : h('td', { class: 'num-cell' }, h('span', { class: 'value' }, percent(r)), ' ', h('span', { class: 'muted' }, fraction(r)), bar(r)));

function table(caption, head, rows) {
  return h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': caption },
    h('table', {}, h('caption', {}, caption), h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows)));
}

// Earlier rounds used other questions, so the line says so and stays small.
function historyLine(card) {
  const s = t();
  if (!card.history?.length) return null;
  return h('p', { class: 'small muted history' }, card.history.map((x) => s.round(x.round, percent(x.answerAccuracy), x.answerAccuracy.numerator, x.answerAccuracy.denominator)).join(' '), ' ', s.roundNote);
}

function measured(card) {
  const s = t();
  const m = card.metrics;
  const target = (key) => (card.targets[key] === undefined ? s.dash : `${card.targets[key] * 100}%`);
  const row = (key) => h('tr', {}, h('th', { scope: 'row' }, s.metrics[key], h('span', { class: 'note' }, s.metricNotes[key])), ratioCell(m[key]), h('td', {}, target(key)));
  const group = (data, names) => Object.entries(data).filter(([, v]) => v.allCases.denominator).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, names[k]), ratioCell(v.answerAccuracy), ratioCell(v.allCases)));
  return [
    h('section', { class: 'headline' }, h('h2', {}, s.accuracy), h('p', { class: 'figure' }, percent(m.answerAccuracy), ' ', h('span', { class: 'muted' }, fraction(m.answerAccuracy))),
      h('p', {}, s.accuracyBody(m.answerAccuracy.denominator)), h('p', { class: 'small muted' }, `${s.target}: ${target('answerAccuracy')}. ${s.scripted}`), h('p', { class: 'small frozen' }, s.frozen(card.commit.slice(0, 7))), historyLine(card)),
    table(s.others, [s.metric, s.result, s.target], ['refusalAccuracy', 'citationValidity', 'allCases', 'falseRefusals'].map(row)),
    table(s.byLanguage, [s.language, s.answers, s.all], group(card.byLanguage, s.languages)),
    table(s.byDomain, [s.topic, s.answers, s.all], group(card.byDomain, s.domains)),
    h('section', {}, table(s.retrieval, [s.method_, 'Hit@1', 'Hit@5', 'MRR@5'],
      Object.entries(card.retrieval.overall).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, s.methods[k]), ratioCell(v.hit1), ratioCell(v.hit5), h('td', {}, v.mrr5.value === null ? s.dash : v.mrr5.value.toFixed(2))))), h('p', { class: 'small muted' }, s.retrievalBody)),
    h('details', { class: 'how' }, h('summary', {}, s.how), h('ul', {}, s.howItems.map((x) => h('li', {}, x)), h('li', {}, s.corrected(card.correction.before, card.correction.after))),
      h('h3', {}, s.seen), h('p', {}, s.seenBody), h('ul', {}, card.seen.map((x) => h('li', {}, s.round(x.round, percent(x.answerAccuracy), x.answerAccuracy.numerator, x.answerAccuracy.denominator))))),
  ];
}

function unmeasured(card) {
  const s = t();
  const targets = Object.entries(card.targets).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, s.metrics[k]), h('td', {}, k === 'browserP95Ms' ? s.ms(v) : `${v * 100}%`), h('td', { class: 'muted' }, s.dash)));
  return [h('section', { class: 'headline' }, h('h2', {}, s.accuracy), h('p', { class: 'figure pending' }, s.notMeasured), h('p', {}, s.notMeasuredBody), historyLine(card)),
    table(s.plan, [s.metric, s.target, s.result], targets)];
}

function sessionBox() {
  const s = t();
  const f = sessionFigures();
  const rate = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : s.noData);
  const row = (key, value, note) => h('div', {}, h('dt', {}, s.sessionRows[key]), h('dd', {}, value, note ? h('span', { class: 'muted small' }, ` ${note}`) : null));
  const count = (n) => row(n, rate(f[n], f.done), f.done ? s.of(f[n], f.done) : null);
  const time = (k) => row(k, f[k] === null ? s.noData : s.ms(f[k]), f.timed ? `n = ${f.timed}` : null);
  return h('section', { class: 'session', id: 'session' }, h('h2', {}, s.session), h('p', { class: 'small muted' }, s.sessionBody),
    h('p', { class: 'small muted' }, s.sessionTiming),
    h('dl', {}, count('contained'), count('escalated'), count('refused'), row('helpful', rate(f.helpful, f.votes), f.votes ? s.of(f.helpful, f.votes) : null), time('p50'), time('p95')),
    h('button', { type: 'button', class: 'outline', onclick: () => { resetSession(); state.vote = null; render(); $('session').querySelector('button').focus(); } }, s.reset));
}

function wordingScoreContent() {
  const s = t();
  const w = state.wording;
  if (w.status === 'failed') return h('p', { class: 'notice' }, s.wordingLoadFailed);
  if (w.status !== 'ready' || !w.data) return h('p', { class: 'muted' }, s.wordingLoading);
  const d = w.data;
  if (d.status !== 'measured') {
    return [h('p', { class: 'wording-pending' }, s.notMeasured), h('p', { class: 'small muted' }, s.wordingScope), h('p', { class: 'small muted' }, s.wordingPrivacy)];
  }
  const ratio = d.checkPassRate ?? { numerator: 0, denominator: 0, value: null };
  const first = d.firstTokenMs ?? { median: null, n: 0 };
  const speed = d.tokensPerSecond ?? { median: null, n: 0 };
  const full = d.fullAnswerMs ?? { median: null, n: 0 };
  const row = (label, value, n) => h('div', {},
    h('dt', {}, label),
    h('dd', {}, value, n === undefined ? null : h('span', { class: 'muted small' }, ` n = ${n}`)));
  return [
    h('dl', { class: 'wording-figures' },
      row(s.checkPassRate, ratio.denominator ? h('span', {}, percent(ratio), ' ', fraction(ratio)) : s.dash),
      row(s.differFromClause, d.lines?.modelChanged === undefined ? s.dash : String(d.lines.modelChanged)),
      row(s.firstTokenTime, first.median === null || first.median === undefined ? s.dash : s.ms(Math.round(first.median)), first.n ?? 0),
      row(s.generationSpeed, speed.median === null || speed.median === undefined ? s.dash : `${Number(speed.median).toFixed(1)} ${s.tps}`, speed.n ?? 0),
      row(s.fullAnswerTime, full.median === null || full.median === undefined ? s.dash : s.ms(Math.round(full.median)), full.n ?? 0)),
    h('p', { class: 'small muted' }, s.wordingScope),
    h('p', { class: 'small muted' }, s.wordingPrivacy),
    h('p', { class: 'small muted' }, s.wordingModelTiming),
    h('p', { class: 'small muted' }, s.wordingLimit),
  ];
}

function wordingScoreBox() {
  const s = t();
  return h('section', { class: 'wording-score' }, h('h2', {}, s.modelWording), h('div', { id: 'wording-score' }, wordingScoreContent()));
}

async function loadWording() {
  state.wording = { status: 'loading', data: null };
  try {
    state.wording = { status: 'ready', data: await getJson('wording.json') };
  } catch {
    state.wording = { status: 'failed', data: null };
  }
  // Only the wording block is redrawn, so the rest of the scorecard is not touched.
  if (state.page === 'score') $('wording-score')?.replaceChildren(...[].concat(wordingScoreContent()));
}

function ensureWording() {
  if (state.wording.status === 'idle') loadWording();
}

function scorePage() {
  const s = t();
  const card = state.score;
  const body = state.scoreStatus === 'failed' ? h('p', { class: 'notice' }, s.scoreLoadFailed) : !card ? h('p', { class: 'muted' }, s.loading) : card.status === 'measured' ? measured(card) : unmeasured(card);
  return h('div', { class: 'wrap page score' }, h('h1', {}, s.scoreTitle), h('div', { class: 'score-grid' }, h('div', { class: 'stack' }, body, wordingScoreBox()), sessionBox()));
}

// ---------- navigation and loading ----------

const PAGES = { ask: askPage, score: scorePage, policies: policiesPage };

function render() {
  renderChrome();
  $('main').replaceChildren(PAGES[state.page]());
  if (state.page === 'score') ensureWording();
}

function readHash() {
  const [page, clause] = location.hash.slice(1).split('/');
  if (!Object.hasOwn(PAGES, page) && page) return false;
  state.page = page || 'ask';
  state.clause = clause ?? null;
  return true;
}

function showClause() {
  if (state.page !== 'policies' || !state.clause) return;
  const target = $(`at-${state.clause}`);
  if (!target) return;
  document.querySelectorAll('.target').forEach((x) => x.classList.remove('target'));
  target.classList.add('target');
  if (state.clause === 'rules') target.querySelector('details').open = true;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}

function navigate() {
  const before = state.page;
  keepDraft();
  if (!readHash()) return;
  if (before === 'ask' && state.page !== 'ask') {
    cancelModelPaint();
    cancelSay();
    clearWordingDisplay();
    model.cancelUnfinished();
  }
  if (before !== state.page || !$('main').hasChildNodes()) {
    render();
    if (!state.clause) { window.scrollTo(0, 0); $('main').focus({ preventScroll: true }); }
  }
  showClause();
}

const getJson = async (name) => {
  const res = await fetch(dataUrl(name));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
};

async function load() {
  keepDraft();
  state.status = 'loading';
  render();
  try {
    const [kb, config] = await Promise.all([getJson('kb.json'), getJson('config.json')]);
    state.engine = createEngine(kb, config);
    state.status = 'ready';
  } catch {
    state.status = 'failed';
  }
  keepDraft();
  render();
  showClause();
}

// A scorecard problem never blocks the Ask page.
async function loadScore() {
  try { state.score = await getJson('scorecard.json'); state.scoreStatus = 'ready'; } catch { state.scoreStatus = 'failed'; }
  // Only the parts that show these figures are redrawn, so typing and reading are not interrupted.
  if (state.page === 'score') render();
  else $('accuracy')?.replaceChildren(accuracyLine() ?? '');
}

state.locale = Object.hasOwn(STRINGS, readPref('mowred.language') ?? '') ? readPref('mowred.language') : 'ar';
state.theme = ['light', 'dark'].includes(readPref('mowred.theme')) ? readPref('mowred.theme') : null;
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!state.theme) renderChrome(); });
$('skip').addEventListener('click', (e) => { e.preventDefault(); $('main').focus(); });
window.addEventListener('hashchange', navigate);
readHash();
load();
loadScore();
