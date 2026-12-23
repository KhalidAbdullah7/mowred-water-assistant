// node scripts/measure-wording.mjs [--details <local-file>]
// Real-model integration test and measurement for line-by-line wording.
// It runs eval/dev.jsonl in file order in headed Chrome with normal WebGPU, records cold/warm load
// separately, asserts the line contract, then writes docs/data/wording.json.
// Everything except aggregates stays local; --details is only for a local diagnostic copy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { answer } from '../docs/engine/answer.mjs';
import { STRINGS } from '../docs/ui/strings.mjs';
import {
  allowedModelHost, checkLine, faithfulCategory, isAlwaysVerbatim, isComputedLine, LINE_REASONS, selectWording,
  summarizeLineWording,
} from '../docs/ui/wording.mjs';
import { ROOT, loadEngine, readJson, readRows, stringify, writeText } from './lib.mjs';
import { serve } from './serve.mjs';

const MODEL_ID = 'onnx-community/LFM3-1.7B-ONNX';
const REVISION = '65693412fd6c53fe9bddcebf5e0a99fa08f2a870';
const ALLOWED_HOSTS = allowedModelHost;
const args = process.argv.slice(2);
const detailIndex = args.indexOf('--details');
const detailsFile = detailIndex >= 0 ? args[detailIndex + 1] : null;

const fail = (message) => { throw new Error(message); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function observeInit() {
  const Native = window.Worker;
  const observe = { workers: [], csp: [], domPartial: false };
  window.__wordingObserve = observe;
  class ObservedWorker extends Native {
    constructor(url, options) {
      super(url, options);
      const entry = { url: String(url), type: options?.type ?? null, events: [] };
      observe.workers.push(entry);
      this.addEventListener('message', (event) => {
        try { entry.events.push({ dir: 'in', data: event.data }); } catch { /* ignore */ }
      });
      const post = this.postMessage.bind(this);
      this.postMessage = (message, transfer) => {
        try { entry.events.push({ dir: 'out', data: message }); } catch { /* ignore */ }
        if (transfer === undefined) return post(message);
        return post(message, transfer);
      };
    }
  }
  window.Worker = ObservedWorker;
  window.addEventListener('securitypolicyviolation', (event) => {
    observe.csp.push({ directive: event.violatedDirective, blocked: event.blockedURI });
  });
  const checkPartial = () => {
    const root = document.getElementById('wording');
    if (!root) return;
    const streaming = [...root.querySelectorAll('.wording-line[data-status="streaming"] .line-text')];
    if (root.dataset.status === 'streaming' && streaming.some((el) => (el.textContent || '').trim().length > 0)) observe.domPartial = true;
  };
  const start = () => {
    const target = document.body || document.documentElement;
    if (!target) return;
    new MutationObserver(checkPartial).observe(target, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-status', 'data-source'],
    });
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
}

function appCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function validateRequests(requests) {
  for (const req of requests) {
    const url = new URL(req.url);
    if (url.hostname === '127.0.0.1') continue;
    if (req.url === 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js') continue; // hash-checked by the worker
    if (url.protocol !== 'https:') fail(`Unexpected non-https request: ${req.url}`);
    if (!ALLOWED_HOSTS(url.hostname)) fail(`Unexpected external host: ${url.hostname} (${req.url})`);
    if (url.hostname === 'huggingface.co') {
      const pinned = `/onnx-community/${MODEL_ID.split('/')[1]}/resolve/${REVISION}/`;
      const cache = `/api/resolve-cache/models/onnx-community/${MODEL_ID.split('/')[1]}/${REVISION}/`;
      if (!url.pathname.startsWith(pinned) && !url.pathname.startsWith(cache)) fail(`Unpinned hub path: ${url.pathname}`);
    }
    if (/jsdelivr|unpkg|cdnjs|googleapis|gstatic|esm\.sh|skypack/i.test(url.hostname)) fail(`Third-party code host: ${url.hostname}`);
  }
}

async function waitForModel(page, status, timeout = 600000) {
  await page.waitForFunction((s) => document.querySelector('.model-panel')?.dataset.status === s, status, { timeout });
}

async function waitForEngine(page) {
  await page.locator('.solid').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('.solid')?.disabled, null, { timeout: 30000 });
}

async function workerEvents(page) {
  return page.evaluate(() => window.__wordingObserve?.workers[0]?.events ?? []);
}

async function main() {
  const engine = loadEngine();
  const rows = readRows('eval/dev.jsonl');
  if (rows.length !== 80) fail(`Expected 80 dev rows, found ${rows.length}`);
  const packageJson = readJson('package.json');
  const lock = readJson('package-lock.json');
  const manifest = readJson('docs/vendor/manifest.json');
  if (packageJson.dependencies?.['@huggingface/transformers'] !== '4.3.2') fail('transformers is not pinned to 4.3.2');
  if (lock.packages?.['node_modules/onnxruntime-web']?.version !== manifest.runtime.onnxruntimeWeb) fail('onnxruntime-web lock entry does not match the vendor manifest');

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mowred-wording-profile-'));
  const { server, url } = await serve(0);
  const port = Number(new URL(url).port);
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    channel: 'chrome',
    viewport: { width: 1280, height: 720 },
    acceptDownloads: false,
  });
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  const responses = new Map();
  const details = { eligible: [], bypass: [] };

  try {
    await context.addInitScript(observeInit);
    context.on('request', (req) => {
      // The checked library starts from memory, so its blob address is not network traffic.
      if (!req.url().startsWith('blob:http://127.0.0.1:')) requests.push({ url: req.url(), method: req.method(), resourceType: req.resourceType(), port });
    });
    context.on('response', async (res) => {
      try {
        const headers = await res.allHeaders();
        responses.set(res.url(), { status: res.status(), contentType: headers['content-type'] || '', contentLength: Number(headers['content-length'] || 0) || 0 });
      } catch { /* ignore */ }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(0);
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await waitForEngine(page);
    await page.waitForSelector('.model-panel[data-status="off"]', { timeout: 30000 });
    if ((await page.evaluate(() => window.__wordingObserve.workers.length)) !== 0) fail('A worker was created before Enable');
    if ((await page.evaluate(() => window.__wordingObserve.csp.length)) !== 0) fail('Page CSP violations before Enable');

    // Cold opt-in: download from the pinned hub into a fresh profile.
    let mark = requests.length;
    const coldStart = performance.now();
    await page.locator('.model-enable').click();
    await waitForModel(page, 'ready');
    const coldReadyMs = Math.round(performance.now() - coldStart);
    const coldEvents = await workerEvents(page);
    const coldRequests = requests.slice(mark).map((r) => r.url);
    const coldExternal = coldRequests.filter((u) => !u.startsWith(url));
    validateRequests(requests.slice(mark));
    if (!coldExternal.some((u) => u.startsWith(`https://huggingface.co/onnx-community/${MODEL_ID.split('/')[1]}/resolve/${REVISION}/`))) {
      fail('Cold load did not request the pinned model path. Worker network observation may be missing.');
    }
    if (coldRequests.some((u) => /wording\.json/.test(u))) fail('wording.json was fetched on Ask');
    const coldFiles = new Map();
    for (const event of coldEvents) {
      if (event.dir === 'in' && event.data?.type === 'progress' && event.data.file && event.data.phase === 'download') {
        const prev = coldFiles.get(event.data.file) || { loaded: 0, total: 0 };
        coldFiles.set(event.data.file, {
          loaded: Number.isFinite(event.data.loaded) ? Math.max(prev.loaded, event.data.loaded) : prev.loaded,
          total: Number.isFinite(event.data.total) ? Math.max(prev.total, event.data.total) : prev.total,
        });
      }
    }
    const coldProgressBytes = [...coldFiles.values()].reduce((n, f) => n + (f.total || f.loaded), 0);
    const coldHeaderBytes = coldRequests.filter((u) => !u.startsWith(url)).reduce((n, u) => n + (responses.get(u)?.contentLength || 0), 0);
    const coldTransferBytes = coldHeaderBytes || coldProgressBytes;
    if (!coldProgressBytes) fail('No model download progress was observed on the cold load');
    const coldObserve = await page.evaluate(() => ({
      workers: window.__wordingObserve.workers.map((w) => ({ url: w.url, type: w.type })),
      csp: window.__wordingObserve.csp,
    }));
    if (coldObserve.workers.length !== 1) fail(`Expected one worker on cold load, got ${coldObserve.workers.length}`);
    const workerPath = new URL('/ui/model-worker.mjs', url).pathname;
    if (!coldObserve.workers[0].url.includes(workerPath) || coldObserve.workers[0].type !== 'module') fail(`Unexpected worker URL or type: ${JSON.stringify(coldObserve.workers[0])}`);
    if (coldObserve.csp.length) fail(`CSP violations on cold load: ${JSON.stringify(coldObserve.csp)}`);
    const coldPhases = coldEvents.filter((e) => e.dir === 'in' && e.data?.type === 'progress').map((e) => e.data.phase);
    for (const phase of ['probe', 'download', 'initialize']) if (!coldPhases.includes(phase)) fail(`Missing load phase on cold load: ${phase}`);
    if (!coldEvents.some((e) => e.dir === 'in' && e.data?.type === 'ready')) fail('No ready message on cold load');

    // Reload and opt in again to verify the browser cache is reused with no model download.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForEngine(page);
    await page.waitForSelector('.model-panel[data-status="off"]', { timeout: 30000 });
    const warmMark = requests.length;
    const warmStart = performance.now();
    await page.locator('.model-enable').click();
    await waitForModel(page, 'ready');
    const warmReadyMs = Math.round(performance.now() - warmStart);
    const warmEvents = await workerEvents(page);
    const warmRequests = requests.slice(warmMark).map((r) => r.url);
    validateRequests(requests.slice(warmMark));
    const warmExternal = warmRequests.filter((u) => !u.startsWith(url));
    const warmHeaderBytes = warmExternal.reduce((n, u) => n + (responses.get(u)?.contentLength || 0), 0);
    const warmTransferBytes = warmHeaderBytes;
    if (warmExternal.length) fail(`Warm cache load still used the network: ${warmExternal.join(', ')}`);
    if (warmHeaderBytes !== 0) fail(`Warm cache load transferred ${warmHeaderBytes} bytes`);
    if (warmEvents.some((e) => e.dir === 'in' && e.data?.type === 'ready') === false) fail('No ready message on warm load');
    const cacheKeys = await page.evaluate(async () => {
      if (!('caches' in window)) return [];
      const keys = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) keys.push(req.url);
      }
      return keys;
    });
    if (!cacheKeys.some((k) => k.startsWith(`https://huggingface.co/onnx-community/${MODEL_ID.split('/')[1]}/resolve/${REVISION}/`))) fail('Model files were not found in the browser cache after the warm load');
    const warmObserve = await page.evaluate(() => ({ workers: window.__wordingObserve.workers.length, csp: window.__wordingObserve.csp }));
    if (warmObserve.workers !== 1) fail(`Expected one worker on warm load, got ${warmObserve.workers}`);
    if (warmObserve.csp.length) fail(`CSP violations on warm load: ${JSON.stringify(warmObserve.csp)}`);

    const runtimeRequestsMark = requests.length;
    const gpuInfo = await page.evaluate(async () => {
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return { gpu: 'unavailable', f16: false };
      const info = adapter.info || {};
      const parts = [info.vendor, info.architecture, info.device, info.description].filter(Boolean);
      return { gpu: parts.join(' / ') || 'WebGPU adapter', fallback: adapter.isFallbackAdapter === true, f16: adapter.features.has('shader-f16') };
    });
    if (!gpuInfo.f16 || gpuInfo.fallback) fail(`Adapter is not a usable f16 WebGPU adapter: ${JSON.stringify(gpuInfo)}`);
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const chromeVersion = userAgent.match(/Chrome\/(\d+(?:\.\d+)+)/)?.[0] || userAgent.match(/HeadlessChrome\/(\d+(?:\.\d+)+)/)?.[0] || userAgent;
    const commit = appCommit() || 'unknown';
    if (!/^[0-9a-f]{40}$/.test(commit)) fail('Could not read the app commit from .git/HEAD');

    // Run the development questions in file order through the real Ask form.
    const lineAnswers = [];
    let localeState = await page.evaluate(() => document.documentElement.lang || 'ar');
    let previousPending = null;
    let observedPartial = false;
    let arabicModelKept = 0;
    let englishModelKept = 0;
    let toolCompleted = 0;
    let toolModelKept = 0;
    let eligibleCount = 0;
    let bypassCount = 0;
    let streamedAr = 0;
    let streamedEn = 0;
    let replacedSeen = false;

    for (const row of rows) {
      // The Ask page carries a pending clarification into the next submit, so the local comparison does too.
      const local = answer(row.query, localeState, previousPending ? { pending: previousPending } : null, engine);
      localeState = local.locale;
      previousPending = local.pending;
      const selection = selectWording(local);
      const beforeEvents = await page.evaluate(() => window.__wordingObserve.workers[0]?.events.length ?? 0);
      if (selection) await page.evaluate(() => { window.__wordingObserve.domPartial = false; });
      try {
        await page.locator('#question').fill(row.query);
        await page.keyboard.press('Enter');
        await page.waitForFunction((title) => document.querySelector('#answer-title')?.textContent === title, local.title, { timeout: 15000 });
      } catch (error) {
        const diag = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          title: document.querySelector('#answer-title')?.textContent ?? null,
          panel: document.querySelector('.model-panel')?.dataset.status ?? null,
          value: document.querySelector('#question')?.value ?? null,
        })).catch((e) => ({ evalError: e.message }));
        fail(`${row.id}: ${error.message.split('\n')[0]} local=${JSON.stringify({ title: local.title, kind: local.kind, locale: local.locale })} diag=${JSON.stringify(diag)}`);
      }
      const card = await page.locator('#answer').evaluate((el) => ({
        kind: [...el.classList].find((c) => ['answer', 'tool', 'clarify', 'refuse', 'escalate', 'welcome'].includes(c)) || '',
        text: el.innerText,
        sources: el.querySelectorAll('.sources li[id]').length,
        wording: Boolean(el.querySelector('#wording')),
      }));
      if (card.kind !== local.kind) fail(`${row.id}: card kind ${card.kind} != ${local.kind}`);
      for (const block of local.blocks) if (block.text && !card.text.includes(block.text)) fail(`${row.id}: missing engine line: ${block.text}`);
      if (card.sources !== local.citedRefs.length) fail(`${row.id}: source count ${card.sources} != ${local.citedRefs.length}`);
      if (!selection) {
        bypassCount += 1;
        if (card.wording) fail(`${row.id}: ineligible reply showed a wording block`);
        const evs = await page.evaluate((from) => window.__wordingObserve.workers[0]?.events.slice(from) ?? [], beforeEvents);
        if (evs.some((e) => e.dir === 'out' && e.data?.type === 'generate')) fail(`${row.id}: ineligible reply reached the model`);
        details.bypass.push({ id: row.id, kind: local.kind, locale: local.locale });
        continue;
      }
      eligibleCount += 1;
      const observed = await page.waitForFunction(({ from }) => {
        const worker = window.__wordingObserve.workers[0];
        if (!worker) return null;
        const events = worker.events.slice(from);
        const out = events.find((e) => e.dir === 'out' && e.data?.type === 'generate');
        if (!out) return null;
        const id = out.data.id;
        const related = events.filter((e) => e.data?.id === id && e.dir === 'in');
        const terminal = related.find((e) => ['done', 'rejected', 'cancelled', 'error', 'unsupported'].includes(e.data?.type));
        if (!terminal) return null;
        return { gen: out.data, terminal: terminal.data, events: related };
      }, { from: beforeEvents }, { timeout: 60000, polling: 25 });
      const { gen, terminal, events } = await observed.jsonValue();
      if (gen.locale !== selection.locale) fail(`${row.id}: generate locale ${gen.locale} != ${selection.locale}`);
      if (Object.hasOwn(gen, 'question')) fail(`${row.id}: generate message includes a question`);
      if (!Array.isArray(gen.lines) || gen.lines.length !== selection.lines.length) fail(`${row.id}: generate lines count differs from selection`);
      const expectedLines = selection.lines.map((line) => ({
        text: line.text, factId: line.factId ?? null,
        verbatim: !isComputedLine(line) && isAlwaysVerbatim(line.factId, selection.locale),
        computed: isComputedLine(line),
      }));
      if (JSON.stringify(gen.lines) !== JSON.stringify(expectedLines)) fail(`${row.id}: generate lines differ from selection`);
      if (terminal.type === 'error' || terminal.type === 'unsupported' || terminal.type === 'cancelled' || terminal.type === 'rejected') fail(`${row.id}: generation infrastructure failure: ${JSON.stringify(terminal)}`);
      if (!Array.isArray(terminal.lines) || terminal.lines.length !== selection.lines.length) fail(`${row.id}: terminal lines count is wrong`);
      const deltas = events.filter((e) => e.data?.type === 'delta').map((e) => e.data);
      const lineEvents = events.filter((e) => e.data?.type === 'line').map((e) => e.data);
      const domSaw = await page.evaluate(() => window.__wordingObserve.domPartial);
      // The display may still be revealing checked words at reading pace after the model terminal event.
      await page.waitForFunction(() => {
        const root = document.getElementById('wording');
        return Boolean(root) && root.dataset.pacing !== 'true';
      }, null, { timeout: 30000 });
      const present = await page.evaluate(() => [...document.querySelectorAll('#wording .wording-line')].map((el) => ({
        source: el.dataset.source, reason: el.dataset.reason, label: el.querySelector('.line-label')?.textContent ?? '',
        text: el.querySelector('.line-text')?.textContent ?? '', clause: el.querySelector('.line-clause-text')?.textContent ?? '',
        hasClause: Boolean(el.querySelector('.line-clause')),
      })));
      const checkState = await page.locator('#wording .check-state').textContent();
      const clauseLines = selection.lines.filter((line) => !isComputedLine(line));
      const expectedCheck = STRINGS[selection.locale].wordingCheck(
        terminal.lines.filter((line) => line.source === 'model').length, clauseLines.length,
      );
      if (checkState !== expectedCheck) fail(`${row.id}: wording check text ${JSON.stringify(checkState)} != ${JSON.stringify(expectedCheck)}`);
      const caseLines = [];
      let modelKept = 0;
      let caseHasPartial = false;
      for (let index = 0; index < selection.lines.length; index += 1) {
        const sourceLine = selection.lines[index];
        const computed = isComputedLine(sourceLine);
        const verbatim = !computed && isAlwaysVerbatim(sourceLine.factId, selection.locale);
        const result = terminal.lines.find((line) => line.index === index);
        if (!result) fail(`${row.id}: missing line result ${index}`);
        if (computed) {
          if (result.source !== 'computed' || result.reason !== 'computed' || result.text !== sourceLine.text) fail(`${row.id}: computed line ${index} was not kept as verified text`);
          if (deltas.some((d) => d.line === index)) fail(`${row.id}: computed line ${index} streamed from the model`);
        }
        if (verbatim) {
          if (result.source !== 'policy' || result.reason !== 'verbatim' || result.text !== sourceLine.text) fail(`${row.id}: verbatim line ${index} was not kept as policy text`);
          if (deltas.some((d) => d.line === index)) fail(`${row.id}: verbatim line ${index} streamed from the model`);
        }
        if (result.source === 'model') {
          const checked = checkLine(sourceLine.text, result.text, selection.locale);
          if (!checked.ok) fail(`${row.id}: kept model line ${index} fails the check: ${checked.reason}`);
          if (result.reason !== null && result.reason !== undefined) fail(`${row.id}: model line ${index} has a reason`);
          modelKept += 1;
        } else if (computed) {
          if (result.text !== sourceLine.text) fail(`${row.id}: computed line ${index} text differs from verified text`);
        } else {
          if (result.text !== sourceLine.text) fail(`${row.id}: policy line ${index} text differs from the clause`);
          if (!LINE_REASONS.includes(result.reason)) fail(`${row.id}: unknown line reason ${result.reason}`);
          if (!verbatim) replacedSeen = true;
        }
        if (result.source === 'policy' && !verbatim) replacedSeen = true;
        const lineEvent = lineEvents.find((e) => e.line === index);
        if (!lineEvent || lineEvent.source !== result.source || lineEvent.reason !== result.reason || lineEvent.text !== result.text) fail(`${row.id}: line event ${index} differs from done result`);
        const shown = present[index];
        if (!shown) fail(`${row.id}: wording line ${index} is missing from the page`);
        if (shown.source !== result.source) fail(`${row.id}: displayed source ${shown.source} != ${result.source}`);
        if (shown.reason !== (result.reason ?? '')) fail(`${row.id}: displayed reason ${shown.reason} != ${result.reason}`);
        if (computed) {
          if (shown.hasClause) fail(`${row.id}: computed line ${index} was shown as a clause`);
        } else if (shown.clause !== sourceLine.text) fail(`${row.id}: displayed clause differs for line ${index}`);
        if (shown.text !== result.text) fail(`${row.id}: displayed text differs for line ${index}`);
        const expectedLabel = result.source === 'model' ? STRINGS[selection.locale].modelLineLabel
          : result.source === 'policy' ? STRINGS[selection.locale].policyLineLabel : STRINGS[selection.locale].verifiedText;
        if (shown.label.trim() !== expectedLabel) fail(`${row.id}: displayed label ${shown.label} != ${expectedLabel}`);
        const lineDeltas = deltas.filter((d) => d.line === index && typeof d.text === 'string' && d.text.trim().length > 0);
        if (lineDeltas.length && result.source === 'model') {
          const shorter = lineDeltas.some((d) => d.text.trimEnd().length < result.text.length && result.text.startsWith(d.text.trimEnd()));
          if (shorter) caseHasPartial = true;
        } else if (lineDeltas.length) {
          caseHasPartial = true;
        }
        caseLines.push({
          index, factId: sourceLine.factId ?? null, sourceText: sourceLine.text, verbatim, computed,
          source: result.source, reason: result.reason ?? null, text: result.text,
        });
      }
      if (caseHasPartial) observedPartial = true;
      if (caseHasPartial && domSaw) {
        if (selection.locale === 'ar') streamedAr += 1;
        else streamedEn += 1;
      }
      if (modelKept > 0) {
        if (selection.locale === 'ar') arabicModelKept += 1;
        else englishModelKept += 1;
        if (local.kind === 'tool') toolModelKept += 1;
      }
      if (local.kind === 'tool') toolCompleted += 1;
      const answerItem = {
        id: row.id, kind: local.kind, locale: local.locale, status: 'done',
        lines: caseLines, n: terminal.n ?? 0, firstMs: terminal.firstMs ?? 0, elapsedMs: terminal.elapsedMs ?? 0,
      };
      lineAnswers.push(answerItem);
      details.eligible.push({
        ...answerItem, question: selection.question,
        deltas: deltas.map((d) => ({ line: d.line, text: d.text, n: d.n, firstMs: d.firstMs, elapsedMs: d.elapsedMs })),
      });
    }

    if (eligibleCount + bypassCount !== rows.length) fail('Case count does not add up');
    if (eligibleCount === 0 || bypassCount === 0) fail(`Expected both eligible and bypass cases, got ${eligibleCount} and ${bypassCount}`);
    if (!observedPartial) fail('No safe partial output was observed before completion');
    if (streamedAr < 1 || streamedEn < 1) fail(`Need visible Arabic and English streaming, got ar=${streamedAr} en=${streamedEn}`);
    if (arabicModelKept < 1 || englishModelKept < 1) fail(`Need kept model lines in both languages, got ar=${arabicModelKept} en=${englishModelKept}`);
    if (toolCompleted < 1) fail('Need at least one tool reply');
    if (!replacedSeen) fail('The measurement should include at least one replaced line');
    if (requests.length !== runtimeRequestsMark) {
      fail(`Unexpected network requests during the question run: ${requests.slice(runtimeRequestsMark).map((r) => r.url).join(', ')}`);
    }
    const postObserve = await page.evaluate(() => ({ csp: window.__wordingObserve.csp, workers: window.__wordingObserve.workers.length }));
    if (postObserve.csp.length) fail(`CSP violations during the question run: ${JSON.stringify(postObserve.csp)}`);
    if (pageErrors.length) fail(`Page errors: ${pageErrors.join(' | ')}`);
    if (consoleErrors.length) fail(`Console errors: ${consoleErrors.join(' | ')}`);
    validateRequests(requests);

    const summary = summarizeLineWording(lineAnswers);
    if (summary.lines.selected !== summary.lines.sent + summary.lines.verbatim + summary.lines.computed) fail('Line totals do not add up');
    if (summary.lines.policy !== summary.lines.replaced + summary.lines.verbatim) fail('Policy line totals do not add up');
    if (summary.lines.model + summary.lines.replaced !== summary.lines.sent) fail('Sent line totals do not add up');
    const measured = {
      schemaVersion: 2,
      status: 'measured',
      measuredAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      commit,
      model: {
        id: MODEL_ID,
        revision: REVISION,
        dtype: 'q4f16',
        runtime: `@huggingface/transformers ${manifest.runtime.transformers} / onnxruntime-web ${manifest.runtime.onnxruntimeWeb}`,
        browser: chromeVersion,
        gpu: gpuInfo.gpu,
      },
      dataset: { name: 'eval/dev.jsonl', seen: true, structuralChecksOnly: true },
      counts: { total: rows.length, eligible: eligibleCount, bypass: bypassCount },
      lines: summary.lines,
      reasons: summary.reasons,
      checkPassRate: summary.checkPassRate,
      firstTokenMs: summary.firstTokenMs,
      tokensPerSecond: summary.tokensPerSecond,
      fullAnswerMs: summary.fullAnswerMs,
      load: {
        coldReadyMs,
        coldTransferBytes,
        warmReadyMs,
        warmTransferBytes,
        cachedFiles: cacheKeys.length,
      },
    };
    writeText('docs/data/wording.json', stringify(measured));
    if (detailsFile) fs.writeFileSync(path.resolve(detailsFile), JSON.stringify(details, null, 2));

    const pct = (r) => (r.value === null ? '—' : `${(r.value * 100).toFixed(1)}% (${r.numerator}/${r.denominator})`);
    console.log('Wording measurement complete');
    console.log(`  eligible answers   ${eligibleCount} (bypass ${bypassCount})`);
    console.log(`  lines sent         ${measured.lines.sent}`);
    console.log(`  lines from model   ${measured.lines.model} (${measured.lines.modelChanged} differ from clause)`);
    console.log(`  lines policy       ${measured.lines.policy} (verbatim ${measured.lines.verbatim}, replaced ${measured.lines.replaced})`);
    console.log(`  check pass rate    ${pct(measured.checkPassRate)} (lines kept / lines sent, seen dev questions)`);
    console.log(`  reasons            ${JSON.stringify(measured.reasons)}`);
    console.log(`  first token median ${measured.firstTokenMs.median ?? '—'} ms (n=${measured.firstTokenMs.n})`);
    console.log(`  speed median       ${measured.tokensPerSecond.median === null ? '—' : measured.tokensPerSecond.median.toFixed(1) + ' tokens/s'} (n=${measured.tokensPerSecond.n})`);
    console.log(`  full answer median ${measured.fullAnswerMs.median ?? '—'} ms (n=${measured.fullAnswerMs.n})`);
    console.log(`  cold load          ${coldReadyMs} ms, ${coldTransferBytes} bytes (${coldFiles.size} files)`);
    console.log(`  warm load          ${warmReadyMs} ms, ${warmTransferBytes} bytes (${cacheKeys.length} cache entries)`);
    console.log(`  visible streaming  ar=${streamedAr} en=${streamedEn}, model kept answers ar=${arabicModelKept} en=${englishModelKept}, tool=${toolCompleted} (model kept ${toolModelKept})`);
    console.log(`  browser / GPU      ${chromeVersion} / ${gpuInfo.gpu}`);
    if (detailsFile) console.log(`  local details      ${path.resolve(detailsFile)}`);
  } finally {
    await context.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    for (let i = 0; i < 5; i += 1) {
      try { fs.rmSync(profileDir, { recursive: true, force: true }); break; } catch { await sleep(300); }
    }
  }
}

main().catch((error) => {
  console.error(`measure-wording failed: ${error.message}`);
  if (process.env.WORDING_STACK) console.error(error.stack);
  process.exitCode = 1;
});
