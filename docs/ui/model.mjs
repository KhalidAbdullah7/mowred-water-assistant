// Controller for the optional local wording model. It owns the worker lifetime, job queue, timers and display state.
// Importing this module does not create a worker, request a GPU adapter, fetch anything or read storage.
import { checkLine, isAlwaysVerbatim, isComputedLine, LINE_REASONS } from './wording.mjs';

const LOAD_TIMEOUT_MS = 120_000;
const GENERATION_TIMEOUT_MS = 45_000;
const CANCEL_ACK_TIMEOUT_MS = 8_000;

function emptyGen(job, status) {
  return {
    id: job.id,
    job,
    status,
    lines: job.lines.map((line, index) => {
      const computed = isComputedLine(line);
      const verbatim = !computed && Boolean(line.verbatim);
      return {
        index,
        sourceText: line.text,
        computed,
        verbatim,
        status: computed ? 'computed' : verbatim ? 'policy' : 'waiting',
        source: computed ? 'computed' : verbatim ? 'policy' : null,
        reason: computed ? 'computed' : verbatim ? 'verbatim' : null,
        text: computed || verbatim ? line.text : '',
        count: 0,
      };
    }),
    n: 0,
    firstMs: 0,
    elapsedMs: 0,
    reason: null,
  };
}

export function capabilityProblem() {
  if (globalThis.isSecureContext === false) return 'insecure';
  if (typeof Worker !== 'function') return 'worker';
  let gpu = null;
  try { gpu = navigator.gpu; } catch { gpu = null; }
  if (!gpu) return 'webgpu';
  const ua = navigator.userAgent || '';
  const uaData = navigator.userAgentData;
  if (uaData?.mobile === true || /Android|iPhone|iPad|iPod/i.test(ua)) return 'mobile';
  if ((/Mac/i.test(navigator.platform || '') || /Macintosh/i.test(ua)) && (navigator.maxTouchPoints ?? 0) > 1) return 'touch_mac';
  const memory = navigator.deviceMemory;
  if (typeof memory === 'number' && memory < 8) return 'memory';
  return null;
}

export function createModelController({ onChange = () => {} } = {}) {
  const state = {
    status: 'off', // off | loading | ready | unsupported | failed
    failure: null,
    phase: null,
    progress: null,
    gen: null,
  };
  let files = {};
  let seq = 0;
  let epoch = 0;
  let worker = null;
  let loadId = 0;
  let loadTimer = null;
  let genTimer = null;
  let ackTimer = null;
  let busy = null; // { id, job, cancelSent } for the generation sent to the worker and awaiting its terminal event
  let pending = null; // newest eligible job waiting while an older generation is draining

  const emit = (event = null) => { onChange(state, event); };

  function clearTimer(kind) {
    if (kind === 'load' && loadTimer) { clearTimeout(loadTimer); loadTimer = null; }
    if (kind === 'gen' && genTimer) { clearTimeout(genTimer); genTimer = null; }
    if (kind === 'ack' && ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
  }
  function clearAllTimers() {
    clearTimer('load'); clearTimer('gen'); clearTimer('ack');
  }

  function terminateWorker() {
    clearAllTimers();
    const old = worker;
    worker = null;
    epoch += 1;
    busy = null;
    pending = null;
    if (old) { try { old.terminate(); } catch { /* already gone */ } }
  }

  function failWorker(code, eventJob = null) {
    const genJob = state.gen?.job ?? null;
    const failedJob = genJob ?? eventJob ?? busy?.job ?? pending?.job ?? null;
    const failedId = failedJob?.id ?? null;
    terminateWorker();
    state.status = 'failed';
    state.failure = code;
    state.phase = null;
    state.progress = null;
    if (state.gen && (state.gen.status === 'queued' || state.gen.status === 'streaming')) {
      state.gen = {
        ...state.gen,
        status: 'failed',
        reason: null,
        lines: state.gen.lines.map((line) => ({ ...line, status: 'failed', source: null, reason: null, text: '', count: 0 })),
      };
    }
    emit({ type: 'terminal', status: 'failed', id: failedId, job: failedJob });
  }

  function failLoad(code) {
    terminateWorker();
    state.status = 'failed';
    state.failure = code;
    state.phase = null;
    state.progress = null;
    emit();
  }

  function startLoadTimer(id) {
    clearTimer('load');
    const token = epoch;
    loadTimer = setTimeout(() => {
      if (worker && status() === 'loading' && loadId === id && epoch === token) failLoad('timeout');
    }, LOAD_TIMEOUT_MS);
  }

  function startGenTimer(id) {
    clearTimer('gen');
    const token = epoch;
    genTimer = setTimeout(() => {
      if (worker && busy?.id === id && epoch === token) failWorker('timeout', busy.job);
    }, GENERATION_TIMEOUT_MS);
  }

  function startAckTimer(id) {
    if (ackTimer) return;
    const token = epoch;
    ackTimer = setTimeout(() => {
      if (worker && busy?.id === id && epoch === token) failWorker('no_ack', busy.job);
    }, CANCEL_ACK_TIMEOUT_MS);
  }

  function status() { return state.status; }

  function sendCancel() {
    if (!worker || !busy || busy.cancelSent) return;
    busy.cancelSent = true;
    clearTimer('gen');
    startAckTimer(busy.id);
    worker.postMessage({ type: 'cancel', id: busy.id });
  }

  function dispatch(job) {
    const id = job.id;
    state.gen = emptyGen(job, 'streaming');
    busy = { id, job, cancelSent: false };
    startGenTimer(id);
    worker.postMessage({
      type: 'generate',
      id,
      locale: job.locale,
      lines: job.lines.map((line) => ({
        text: line.text, factId: line.factId ?? null,
        verbatim: Boolean(line.verbatim), computed: isComputedLine(line),
      })),
    });
  }

  function dispatchPending() {
    if (worker && state.status === 'ready' && !busy && pending) {
      const job = pending.job;
      pending = null;
      dispatch(job);
    }
  }

  function onTerminal(id, event) {
    clearTimer('gen');
    clearTimer('ack');
    if (!busy || busy.id !== id) return;
    const wasCancelled = busy.cancelSent;
    const wasCurrent = !wasCancelled && state.gen?.id === id;
    busy = null;
    if (wasCurrent) emit(event);
    dispatchPending();
    if (!wasCurrent) emit();
  }

  function policyReason(reason, line) {
    if (isComputedLine(line)) return 'computed';
    if (line.verbatim) return 'verbatim';
    return typeof reason === 'string' && LINE_REASONS.includes(reason) ? reason : 'error';
  }

  // Recheck a line result before it reaches the page. Any failure falls back to its policy text.
  function checkedLine(gen, result, index) {
    const sourceLine = gen.job.lines[index];
    const computed = isComputedLine(sourceLine);
    const base = {
      index,
      sourceText: sourceLine.text,
      computed,
      verbatim: !computed && Boolean(sourceLine.verbatim),
      text: sourceLine.text,
      status: computed ? 'computed' : 'policy',
      source: computed ? 'computed' : 'policy',
      reason: policyReason(result?.reason, sourceLine),
      count: 0,
    };
    if (computed) return base;
    if (!sourceLine.verbatim && result?.source === 'model' && typeof result.text === 'string') {
      const checked = checkLine(sourceLine.text, result.text, gen.job.locale);
      if (checked.ok) {
        return { ...base, text: checked.text, status: 'model', source: 'model', reason: null, count: checked.count };
      }
      return { ...base, reason: policyReason(checked.reason, sourceLine) };
    }
    return base;
  }

  function onMessage(w, msg) {
    if (w !== worker || !msg || typeof msg !== 'object') return;
    if (msg.type === 'progress') {
      if (state.status !== 'loading' || msg.id !== loadId) return;
      if (!['probe', 'download', 'initialize'].includes(msg.phase)) return;
      startLoadTimer(loadId);
      state.phase = msg.phase;
      const file = typeof msg.file === 'string' ? msg.file : null;
      const loaded = Number.isFinite(msg.loaded) ? msg.loaded : null;
      const total = Number.isFinite(msg.total) && msg.total > 0 ? msg.total : null;
      state.progress = { phase: msg.phase, file, loaded, total };
      if (file) files = { ...files, [file]: { loaded, total } };
      emit();
      return;
    }
    if (msg.type === 'ready') {
      if (state.status !== 'loading' || msg.id !== loadId) return;
      clearTimer('load');
      state.status = 'ready';
      state.failure = null;
      state.phase = 'ready';
      state.progress = null;
      emit();
      return;
    }
    if (msg.type === 'unsupported') {
      if (state.status !== 'loading' || msg.id !== loadId) return;
      terminateWorker();
      state.status = 'unsupported';
      state.failure = 'unsupported';
      state.phase = null;
      state.progress = null;
      emit();
      return;
    }
    if (msg.type === 'error' && state.status === 'loading' && msg.id === loadId) {
      failLoad(typeof msg.code === 'string' ? msg.code : 'load_failed');
      return;
    }
    if (!['delta', 'line', 'done', 'cancelled', 'error'].includes(msg.type)) return;
    if (!busy || msg.id !== busy.id) return;
    const gen = state.gen;
    const current = !busy.cancelSent && gen?.id === msg.id;
    if (msg.type === 'delta') {
      if (!current || gen.status !== 'streaming') return;
      const index = msg.line;
      if (!Number.isInteger(index) || index < 0 || index >= gen.lines.length) return;
      const line = gen.lines[index];
      if (line.computed || line.source === 'computed' || line.source === 'policy' || line.verbatim) return;
      if (typeof msg.text !== 'string' || !msg.text.startsWith(line.text)) return;
      if (Array.from(msg.text).length > 500) return;
      if (!Number.isFinite(msg.n) || !Number.isFinite(msg.elapsedMs)) return;
      line.status = 'streaming';
      line.source = null;
      line.reason = null;
      line.text = msg.text;
      gen.n = Math.max(0, Math.trunc(msg.n));
      gen.firstMs = Number.isFinite(msg.firstMs) ? msg.firstMs : gen.firstMs;
      gen.elapsedMs = msg.elapsedMs;
      startGenTimer(msg.id);
      emit();
      return;
    }
    if (msg.type === 'line') {
      if (!current || gen.status !== 'streaming') return;
      const index = msg.line;
      if (!Number.isInteger(index) || index < 0 || index >= gen.lines.length) return;
      if (gen.lines[index]?.computed || isComputedLine(gen.job.lines[index])) return;
      if (typeof msg.text !== 'string' || Array.from(msg.text).length > 500) return;
      gen.lines[index] = { ...gen.lines[index], ...checkedLine(gen, msg, index) };
      startGenTimer(msg.id);
      emit();
      return;
    }
    if (msg.type === 'done') {
      if (!current) { onTerminal(msg.id, null); return; }
      const results = Array.isArray(msg.lines) ? msg.lines : [];
      const nextLines = gen.job.lines.map((_, index) => {
        const result = results.find((item) => item && item.index === index) ?? null;
        const checked = checkedLine(gen, result, index);
        return { ...gen.lines[index], ...checked };
      });
      // A lost GPU device or a broken runtime can make every sent line error while the worker stays alive.
      const sentIndexes = gen.job.lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => !isComputedLine(line) && !line.verbatim)
        .map(({ index }) => index);
      if (sentIndexes.length > 0 && sentIndexes.every((index) => nextLines[index].reason === 'error')) {
        failWorker('generation_failed', gen.job);
        return;
      }
      gen.lines = nextLines;
      gen.n = Number.isFinite(msg.n) ? Math.max(0, Math.trunc(msg.n)) : gen.n;
      gen.firstMs = Number.isFinite(msg.firstMs) ? msg.firstMs : gen.firstMs;
      gen.elapsedMs = Number.isFinite(msg.elapsedMs) ? msg.elapsedMs : gen.elapsedMs;
      gen.status = 'done';
      gen.reason = null;
      onTerminal(msg.id, { type: 'terminal', status: 'done', id: msg.id, job: gen.job });
      return;
    }
    if (msg.type === 'cancelled') {
      if (current) {
        state.gen = { ...gen, status: 'cancelled' };
        onTerminal(msg.id, { type: 'terminal', status: 'cancelled', id: msg.id, job: gen.job });
      } else {
        onTerminal(msg.id, null);
      }
      return;
    }
    if (msg.type === 'error') {
      failWorker(typeof msg.code === 'string' ? msg.code : 'generation_failed', busy.job);
    }
  }

  function onWorkerError(w, code) {
    if (w !== worker) return;
    if (state.status === 'loading') failLoad(code);
    else failWorker(code, busy?.job ?? state.gen?.job ?? null);
  }

  function enable() {
    if (state.status === 'loading' || state.status === 'ready') return;
    const problem = capabilityProblem();
    if (problem) {
      state.status = 'unsupported';
      state.failure = problem;
      state.phase = null;
      state.progress = null;
      emit();
      return;
    }
    // Ask the browser to keep the model cache; refusal is harmless.
    try {
      const request = navigator.storage?.persist?.();
      if (request && typeof request.catch === 'function') request.catch(() => {});
    } catch { /* storage persistence is optional */ }
    if (worker) terminateWorker();
    state.status = 'loading';
    state.failure = null;
    state.phase = 'probe';
    state.progress = null;
    state.gen = null;
    files = {};
    let w;
    try {
      w = new Worker(new URL('./model-worker.mjs', import.meta.url), { type: 'module' });
    } catch {
      failLoad('worker');
      return;
    }
    worker = w;
    epoch += 1;
    w.addEventListener('message', (event) => onMessage(w, event.data));
    w.addEventListener('error', () => onWorkerError(w, 'worker'));
    w.addEventListener('messageerror', () => onWorkerError(w, 'worker'));
    loadId = ++seq;
    startLoadTimer(loadId);
    w.postMessage({ type: 'load', id: loadId });
    emit();
  }

  function cancelLoad() {
    if (state.status !== 'loading') return;
    terminateWorker();
    state.status = 'off';
    state.failure = null;
    state.phase = null;
    state.progress = null;
    state.gen = null;
    emit();
  }

  function invalidate() {
    pending = null;
    if (worker && busy && !busy.cancelSent) sendCancel();
    state.gen = null;
    emit();
  }

  // Leaving Ask cancels unfinished work but keeps a completed wording with its answer.
  function cancelUnfinished() {
    pending = null;
    if (worker && busy && !busy.cancelSent) sendCancel();
    if (state.gen && (state.gen.status === 'queued' || state.gen.status === 'streaming')) {
      state.gen = null;
      emit();
    }
  }

  function stop() {
    const gen = state.gen;
    if (!gen || (gen.status !== 'queued' && gen.status !== 'streaming')) return;
    pending = null;
    if (worker && busy && !busy.cancelSent) sendCancel();
    state.gen = {
      ...gen,
      status: 'stopped',
      reason: null,
      lines: gen.lines.map((line, index) => {
        if (line.source === 'model' || line.source === 'policy' || line.computed || line.source === 'computed' || line.source === 'verified') return line;
        return {
          ...line, status: 'verified', source: 'verified', reason: 'stopped',
          text: gen.job.lines[index]?.text ?? line.sourceText ?? '', count: 0,
        };
      }),
    };
    emit({ type: 'terminal', status: 'stopped', id: gen.id, job: gen.job });
  }

  function disable() {
    terminateWorker();
    state.status = 'off';
    state.failure = null;
    state.phase = null;
    state.progress = null;
    state.gen = null;
    emit();
  }

  // App calls this for a new answer that is eligible for wording. It replaces any queued job with the newest one.
  function submit(job) {
    if (state.status !== 'ready') return false;
    const lines = (job.lines ?? []).map((line) => ({
      ...line,
      verbatim: Boolean(line.verbatim ?? isAlwaysVerbatim(line.factId, job.locale)),
    }));
    const withId = { ...job, lines, id: ++seq };
    state.gen = emptyGen(withId, 'queued');
    if (busy) {
      pending = { job: withId };
      sendCancel();
      emit();
      return true;
    }
    pending = null;
    dispatch(withId);
    emit();
    return true;
  }

  return { getState: () => state, enable, cancelLoad, retry: enable, invalidate, cancelUnfinished, stop, disable, submit };
}
