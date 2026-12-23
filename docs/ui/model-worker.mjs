// Dedicated module worker for the optional local wording model.
// It runs transformers.js on WebGPU, streams checked prefixes, and never logs or stores prompt text.
import {
  allowedModelHost, buildLineMessages, checkLine, CLOSING_THINK, createGuard, faithful, faithfulCategory,
  isAlwaysVerbatim, isComputedLine, LINE_REASONS, loadEventPhase, MAX_LINES,
} from './wording.mjs';

const MODEL_ID = 'onnx-community/LFM3-1.7B-ONNX';
const REVISION = '65693412fd6c53fe9bddcebf5e0a99fa08f2a870';
const DTYPE = 'q4f16';
const MAX_NEW_TOKENS = 140;

const VENDOR_BASE = new URL('../vendor/', import.meta.url);
// The library is fetched from its published package and runs only if its SHA-256 matches this pin.
const LIBRARY_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const LIBRARY_SHA256 = '8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb';
const LIBRARY_CACHE = 'mowred-library';
const VENDOR_FILES = new Set(['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']);
const HF_PREFIX = `https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/resolve/${REVISION}/`;
const HF_CACHE_PREFIX = `/api/resolve-cache/models/onnx-community/LFM3-1.7B-ONNX/${REVISION}/`;

// ---------- fetch guard (installed before importing the library) ----------

const nativeFetch = globalThis.fetch.bind(globalThis);
let networkLocked = false;

function blocked() { throw new TypeError('Request blocked by the model worker'); }

async function guardedFetch(input, init = {}) {
  if (networkLocked) blocked();
  const isRequest = typeof Request !== 'undefined' && input instanceof Request;
  const raw = isRequest ? input.url : String(input);
  const method = String(init.method ?? (isRequest ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') blocked();
  if (init.body != null || (isRequest && input.body != null)) blocked();
  const url = new URL(raw, self.location.href);
  if (url.origin === self.location.origin) {
    const decoded = decodeURIComponent(url.pathname);
    if (!decoded.startsWith(VENDOR_BASE.pathname)) blocked();
    const name = decoded.slice(VENDOR_BASE.pathname.length);
    if (!VENDOR_FILES.has(name)) blocked();
    const res = await nativeFetch(url, { method, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'manual', headers: init.headers });
    if (res.status >= 300 && res.status < 400) blocked();
    return res;
  }
  if (url.origin !== 'https://huggingface.co' || !url.pathname.startsWith(new URL(HF_PREFIX).pathname)) blocked();
  // Cross-origin manual redirects hide the Location header, so follow the hub redirect here and
  // verify the final URL before handing the response to the library. The request must start at
  // the pinned hub URL; regional .hf.co and .huggingface.co hosts are accepted as final hosts.
  const res = await nativeFetch(url, { method, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', headers: init.headers });
  const finalUrl = new URL(res.url || url.href);
  if (finalUrl.protocol !== 'https:') blocked();
  if (finalUrl.hostname === 'huggingface.co') {
    if (!finalUrl.pathname.startsWith(HF_CACHE_PREFIX) && !finalUrl.pathname.startsWith(new URL(HF_PREFIX).pathname)) blocked();
  } else if (!allowedModelHost(finalUrl.hostname)) {
    blocked();
  }
  return res;
}

self.fetch = guardedFetch;

// ---------- pinned library ----------

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// The saved copy is hashed too, so a damaged or changed file is never run.
async function importLibrary() {
  const cache = await caches.open(LIBRARY_CACHE).catch(() => null);
  const saved = await cache?.match(LIBRARY_URL);
  let bytes = saved ? await saved.arrayBuffer() : null;
  if (!bytes || await sha256Hex(bytes) !== LIBRARY_SHA256) {
    const res = await nativeFetch(LIBRARY_URL, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!res.ok) throw new TypeError('library fetch failed');
    bytes = await res.arrayBuffer();
    if (await sha256Hex(bytes) !== LIBRARY_SHA256) throw new Error('library hash mismatch');
    await cache?.put(LIBRARY_URL, new Response(bytes, { headers: { 'content-type': 'text/javascript' } })).catch(() => {});
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try { return await import(url); } finally { URL.revokeObjectURL(url); }
}

// ---------- worker state ----------

let lib = null;
let tokenizer = null;
let model = null;
let loadPromise = null;
let loadWaiters = [];
let eosIds = new Set();
let closeIds = [];
let activeGen = null;
let generating = false;

const post = (msg) => self.postMessage(msg);
const roundMs = (ms) => Math.max(1, Math.round(ms));

function sendProgress(phase, file = null, loaded = null, total = null) {
  for (const id of loadWaiters) post({ type: 'progress', id, phase, file, loaded, total });
}

function sendToWaiters(msg) {
  const ids = [...loadWaiters];
  loadWaiters = [];
  for (const id of ids) post({ ...msg, id });
}

async function probe() {
  if (!navigator.gpu || typeof navigator.gpu.requestAdapter !== 'function') return false;
  let adapter = null;
  try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { return false; }
  if (!adapter) return false;
  if (adapter.isFallbackAdapter === true || adapter.info?.isFallbackAdapter === true) return false;
  if (!adapter.features?.has('shader-f16')) return false;
  return true;
}

function errorCode(error) {
  const text = `${error?.name ?? ''} ${error?.message ?? ''}`.toLowerCase();
  if (/quota|storage|cache|securityerror/.test(text)) return 'storage';
  if (/device.*lost|lost.*device/.test(text)) return 'device_lost';
  if (/out of memory|bad_alloc|allocation|oom/.test(text)) return 'allocation';
  if (error?.name === 'TypeError' || /fetch|network|load failed/.test(text)) return 'network';
  return 'load_failed';
}
function idList(value) {
  if (value === null || value === undefined) return [];
  if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'string') return [String(value)];
  return Array.from(value, (x) => String(x));
}

function collectEos() {
  const ids = new Set();
  const add = (value) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value) || (typeof value === 'object' && typeof value.length === 'number')) {
      for (const v of value) add(v);
      return;
    }
    ids.add(String(value));
  };
  add(tokenizer?.eos_token_id);
  add(model?.generation_config?.eos_token_id);
  add(model?.config?.eos_token_id);
  return ids;
}

async function loadModel() {
  sendProgress('probe');
  if (!(await probe())) { sendToWaiters({ type: 'unsupported' }); return; }
  const mod = await importLibrary();
  lib = mod;
  const { env } = mod;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  env.backends.onnx.wasm.wasmPaths = VENDOR_BASE.href;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;

  // transformers 4.3.2 probes tokenizer_config.json on "main" before loading the pinned revision.
  // Keep network access pinned by giving that metadata lookup a cached marker; the real files still
  // come from the pinned revision and remain pinned in the browser cache.
  let cachedAtStart;
  try {
    const cache = await caches.open(env.cacheKey || 'transformers-cache');
    cachedAtStart = new Set((await cache.keys()).map((request) => request.url));
    const mainMeta = `https://huggingface.co/${MODEL_ID}/resolve/main/tokenizer_config.json`;
    if (!cachedAtStart.has(mainMeta)) {
      await cache.put(mainMeta, new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '2' } }));
    }
  } catch {
    throw new Error('storage unavailable');
  }
  const modelFiles = ['tokenizer.json', 'tokenizer_config.json', 'config.json', 'generation_config.json', 'onnx/model_q4f16.onnx', 'onnx/model_q4f16.onnx_data'];
  const allCached = modelFiles.every((file) => cachedAtStart.has(HF_PREFIX + file));
  let initializingSent = false;
  const markInitialize = (file = null, loaded = null, total = null) => {
    initializingSent = true;
    sendProgress('initialize', file, loaded, total);
  };
  if (allCached) markInitialize();
  else sendProgress('download');

  const seen = new Map();
  const progress = (event) => {
    if (!event || event.status === 'progress_total') return;
    if (!event.file) return;
    const cached = cachedAtStart.has(HF_PREFIX + event.file);
    const phase = loadEventPhase(event, cached);
    if (cached) {
      if (!seen.has(event.file)) {
        seen.set(event.file, { loaded: null, total: null });
        markInitialize(event.file);
      }
      return;
    }
    if (phase === 'initialize') {
      markInitialize();
      return;
    }
    if (event.status === 'progress') {
      const loaded = Number.isFinite(event.loaded) ? event.loaded : null;
      const total = Number.isFinite(event.total) && event.total > 0 ? event.total : null;
      const previous = seen.get(event.file);
      // Replace this file's byte count; callbacks are cumulative per file and must not be summed.
      if (previous && previous.loaded === loaded && previous.total === total) return;
      seen.set(event.file, { loaded, total });
      sendProgress('download', event.file, loaded, total);
    } else if (event.status === 'download' || event.status === 'initiate') {
      const previous = seen.get(event.file);
      if (!previous) {
        seen.set(event.file, { loaded: null, total: null });
        sendProgress('download', event.file, null, null);
      }
    }
  };

  tokenizer = await mod.AutoTokenizer.from_pretrained(MODEL_ID, { revision: REVISION, progress_callback: progress });
  model = await mod.AutoModelForCausalLM.from_pretrained(MODEL_ID, { revision: REVISION, dtype: DTYPE, device: 'webgpu', progress_callback: progress });
  eosIds = collectEos();
  try {
    closeIds = idList(tokenizer.encode(CLOSING_THINK, { add_special_tokens: false }));
  } catch { closeIds = []; }
  if (!initializingSent) markInitialize();
  // Generate one token before reporting ready so shader compilation is not paid by the first real answer.
  // The input is a fixed harmless user turn and its output is discarded; nothing is posted or stored.
  const warmMessages = [{ role: 'user', content: '.' }];
  const warmInputs = tokenizer.apply_chat_template(warmMessages, { add_generation_prompt: true, return_dict: true, enable_thinking: false });
  networkLocked = true;
  try {
    await model.generate({ ...warmInputs, max_new_tokens: 1, do_sample: false });
  } finally {
    networkLocked = false;
  }
  sendToWaiters({ type: 'ready' });
}

function startLoad(id) {
  loadWaiters.push(id);
  if (model && tokenizer) {
    sendToWaiters({ type: 'ready' });
    return;
  }
  if (!loadPromise) {
    loadPromise = loadModel()
      .catch((error) => {
        sendToWaiters({ type: 'error', code: errorCode(error) });
        try { model?.dispose?.(); } catch { /* ignore */ }
        model = null;
        tokenizer = null;
      })
      .finally(() => { loadPromise = null; });
  }
}

async function generateLine({ id, lang, index, text, active, metrics }) {
  const guard = createGuard({ locale: lang, lines: [text], checkWords: true });
  const messages = buildLineMessages(lang, text);
  const inputs = tokenizer.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true, enable_thinking: false });
  const criteria = new lib.InterruptableStoppingCriteria();
  criteria.reset();
  active.criteria = criteria;
  const stopping_criteria = new lib.StoppingCriteriaList([criteria]);
  let lineN = 0;
  let hitEos = false;
  let recent = [];
  let closeSeen = false;
  let rejectedReason = null;
  let lastSafe = '';
  let suppress = false;

  const streamer = new lib.TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    token_callback_function: (tokens) => {
      if (suppress) return;
      lineN += 1;
      metrics.n += 1;
      if (!metrics.firstMs) metrics.firstMs = performance.now() - metrics.start;
      const next = idList(tokens);
      if (next.length) {
        const lastToken = next[next.length - 1];
        if (eosIds.has(lastToken)) hitEos = true;
        recent = recent.concat(next);
        if (closeIds.length && recent.length > closeIds.length) recent = recent.slice(-closeIds.length);
        if (closeIds.length && recent.length === closeIds.length && recent.every((x, i) => x === closeIds[i])) {
          closeSeen = true;
          criteria.interrupt();
        }
      }
    },
    callback_function: (textChunk) => {
      if (suppress) return;
      const step = guard.push(textChunk);
      if (step.status === 'reject') {
        rejectedReason = step.reason;
        suppress = true;
        criteria.interrupt();
        return;
      }
      if (step.status === 'cut') {
        suppress = true;
        criteria.interrupt();
        return;
      }
      if (step.status === 'stream' && step.changed && step.safe.length && step.safe !== lastSafe) {
        lastSafe = step.safe;
        post({
          type: 'delta', id, line: index, text: step.safe, n: metrics.n,
          firstMs: metrics.firstMs ? roundMs(metrics.firstMs) : 0, elapsedMs: roundMs(performance.now() - metrics.start),
        });
      }
    },
  });

  if (!metrics.started) { metrics.started = true; metrics.start = performance.now(); }
  generating = true;
  networkLocked = true;
  let failure = null;
  try {
    await model.generate({ ...inputs, max_new_tokens: MAX_NEW_TOKENS, do_sample: false, streamer, stopping_criteria });
  } catch (error) {
    failure = error;
  } finally {
    networkLocked = false;
    generating = false;
  }
  if (active.cancelRequested) return null;

  let reason = null;
  if (rejectedReason) reason = rejectedReason;
  else if (failure) reason = 'error';
  else {
    let result;
    if (guard.ended) result = guard.finish({ cut: true, truncated: false });
    else if (closeSeen) result = guard.finish({ cut: true, truncated: false });
    else result = guard.finish({ truncated: !hitEos && lineN >= MAX_NEW_TOKENS, cut: false });
    if (!result.ok) reason = result.reason;
    else {
      const drift = faithful(text, result.text, lang);
      if (!drift) return { index, source: 'model', reason: null, text: result.text };
      reason = faithfulCategory(drift);
    }
  }
  const safeReason = reason && LINE_REASONS.includes(reason) ? reason : 'error';
  return { index, source: 'policy', reason: safeReason, text };
}

async function runGenerate(msg) {
  const { id, locale } = msg;
  if (!model || !tokenizer || !lib) { post({ type: 'error', id, code: 'not_ready' }); return; }
  if (activeGen) { post({ type: 'error', id, code: 'busy' }); return; }
  const lang = locale === 'ar' ? 'ar' : 'en';
  const safeLines = Array.isArray(msg.lines)
    ? msg.lines.slice(0, MAX_LINES).map((line) => ({
      text: String(line?.text ?? ''), factId: line?.factId ?? null,
      verbatim: Boolean(line?.verbatim), computed: isComputedLine({ factId: line?.factId ?? null, computed: line?.computed }),
    }))
    : [];
  const active = { id, criteria: null, cancelRequested: false };
  activeGen = active;
  const metrics = { started: false, start: 0, n: 0, firstMs: 0 };
  const results = [];
  for (let index = 0; index < safeLines.length; index += 1) {
    if (active.cancelRequested) break;
    const entry = safeLines[index];
    let outcome;
    if (entry.computed) {
      outcome = { index, source: 'computed', reason: 'computed', text: entry.text };
    } else if (entry.verbatim || isAlwaysVerbatim(entry.factId, lang)) {
      outcome = { index, source: 'policy', reason: 'verbatim', text: entry.text };
    } else {
      try {
        outcome = await generateLine({ id, lang, index, text: entry.text, active, metrics });
      } catch {
        outcome = { index, source: 'policy', reason: 'error', text: entry.text };
      }
    }
    if (active.cancelRequested) break;
    if (!outcome) outcome = { index, source: 'policy', reason: 'error', text: entry.text };
    results.push(outcome);
    post({ type: 'line', id, line: outcome.index, source: outcome.source, reason: outcome.reason, text: outcome.text });
  }
  if (active.cancelRequested) {
    activeGen = null;
    post({ type: 'cancelled', id });
    return;
  }
  const elapsedMs = metrics.started ? roundMs(performance.now() - metrics.start) : 0;
  const firstMs = metrics.firstMs ? roundMs(metrics.firstMs) : 0;
  activeGen = null;
  post({ type: 'done', id, lines: results, n: metrics.n, firstMs, elapsedMs });
}

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'load') {
    startLoad(msg.id);
  } else if (msg.type === 'generate') {
    runGenerate(msg).catch(() => {
      if (activeGen?.id === msg.id) activeGen = null;
      post({ type: 'error', id: msg.id, code: 'generation_failed' });
    });
  } else if (msg.type === 'cancel') {
    if (activeGen && activeGen.id === msg.id && !activeGen.cancelRequested) {
      activeGen.cancelRequested = true;
      activeGen.criteria?.interrupt();
    }
  }
});
