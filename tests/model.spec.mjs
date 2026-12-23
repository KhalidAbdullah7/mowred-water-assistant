import { test, expect } from '@playwright/test';
import { STRINGS } from '../docs/ui/strings.mjs';

const READY = '.model-panel[data-status="ready"]';

async function installFake(page, { caps = {}, loadMode = 'ready', loadEvents = null, autoCancel = false, manualLoad = false, persist = 'resolve' } = {}) {
  await page.addInitScript((opts) => {
    const caps = { secure: true, memory: 8, ...opts.caps };
    window.__workers = [];
    window.__workerLog = [];
    window.__adapterCalls = 0;
    window.__persistCalls = 0;
    window.__fakeConfig = { loadMode: opts.manualLoad ? 'manual' : opts.loadMode, loadEvents: opts.loadEvents, autoCancel: opts.autoCancel };
    try {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        get: () => ({
          persist() {
            window.__persistCalls += 1;
            return opts.persist === 'reject' ? Promise.reject(new Error('persist refused')) : Promise.resolve(false);
          },
        }),
      });
    } catch { /* ignore */ }
    if (caps.secure === false) {
      try { Object.defineProperty(window, 'isSecureContext', { configurable: true, get: () => false }); } catch { /* leave as is */ }
    }
    if ('memory' in opts.caps) {
      const memory = opts.caps.memory;
      try { Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => memory }); } catch { /* ignore */ }
    } else {
      try { Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 8 }); } catch { /* ignore */ }
    }
    if (caps.mobileUA) {
      try { Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }); } catch { /* ignore */ }
    }
    if (caps.uaDataMobile) {
      try { Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ mobile: true, platform: 'Android' }) }); } catch { /* ignore */ }
    }
    if (caps.touchMac) {
      try {
        Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'MacIntel' });
        Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 2 });
      } catch { /* ignore */ }
    }
    if (caps.noGpu) {
      try { Object.defineProperty(navigator, 'gpu', { configurable: true, get: () => undefined }); } catch { /* ignore */ }
    } else {
      try {
        Object.defineProperty(navigator, 'gpu', { configurable: true, get: () => ({ requestAdapter() { window.__adapterCalls += 1; return Promise.resolve(null); } }) });
      } catch { /* ignore */ }
    }
    if (caps.worker === false) {
      try { Object.defineProperty(window, 'Worker', { configurable: true, writable: true, value: undefined }); } catch { /* ignore */ }
    } else {
      class FakeWorker {
        constructor(url, options) {
          this.id = window.__workers.length + 1;
          this.url = String(url);
          this.options = options;
          this.listeners = { message: [], error: [], messageerror: [] };
          this.terminated = false;
          this.timers = [];
          this.generations = [];
          window.__workers.push(this);
          window.__workerLog.push({ kind: 'new', workerId: this.id, url: this.url, options: { type: options?.type } });
        }
        addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
        removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((x) => x !== fn); }
        schedule(ms, fn) {
          const timer = setTimeout(() => { if (!this.terminated) fn(); }, ms);
          this.timers.push(timer);
        }
        emit(data) {
          if (this.terminated) return;
          const copy = JSON.parse(JSON.stringify(data));
          window.__workerLog.push({ kind: 'recv', workerId: this.id, msg: copy });
          const event = new MessageEvent('message', { data: copy });
          for (const fn of this.listeners.message.slice()) fn(event);
        }
        crash(type = 'error') {
          if (this.terminated) return;
          window.__workerLog.push({ kind: 'crash', workerId: this.id, type });
          const event = new Event(type);
          for (const fn of (this.listeners[type] || []).slice()) fn(event);
        }
        terminate() {
          if (this.terminated) return;
          this.terminated = true;
          window.__workerLog.push({ kind: 'terminate', workerId: this.id });
          for (const t of this.timers) clearTimeout(t);
          this.timers = [];
        }
        postMessage(msg) {
          const copy = JSON.parse(JSON.stringify(msg));
          window.__workerLog.push({ kind: 'post', workerId: this.id, msg: copy });
          if (this.terminated) return;
          if (copy.type === 'load') this.load(copy);
          else if (copy.type === 'generate') { this.generations.push(copy); }
          else if (copy.type === 'cancel' && window.__fakeConfig.autoCancel) this.schedule(5, () => this.emit({ type: 'cancelled', id: copy.id }));
        }
        load(msg) {
          const c = window.__fakeConfig || {};
          const id = msg.id;
          if (c.loadMode === 'manual') return;
          if (c.loadMode === 'unsupported') { this.schedule(0, () => this.emit({ type: 'unsupported', id })); return; }
          if (c.loadMode === 'error') {
            this.schedule(0, () => this.emit({ type: 'progress', id, phase: 'probe', file: null, loaded: null, total: null }));
            this.schedule(2, () => this.emit({ type: 'error', id, code: 'network' }));
            return;
          }
          if (c.loadMode === 'hang') {
            this.schedule(0, () => this.emit({ type: 'progress', id, phase: 'download', file: 'model_q4f16.onnx_data', loaded: 100, total: 1000 }));
            return;
          }
          const events = c.loadMode === 'events' && c.loadEvents ? c.loadEvents : [
            { type: 'progress', phase: 'probe', file: null, loaded: null, total: null },
            { type: 'progress', phase: 'download', file: 'model_q4f16.onnx_data', loaded: null, total: null },
            { type: 'progress', phase: 'initialize', file: null, loaded: null, total: null },
            { type: 'ready' },
          ];
          let delay = 0;
          for (const raw of events) {
            delay += raw.delay ?? 1;
            const { delay: _drop, ...rest } = raw;
            this.schedule(delay, () => this.emit({ ...rest, id }));
          }
        }
      }
      try { Object.defineProperty(window, 'Worker', { configurable: true, writable: true, value: FakeWorker }); } catch { /* ignore */ }
    }
    window.__fakeEmit = (data) => {
      const list = window.__workers.filter((w) => !w.terminated);
      const w = list.at(-1) || window.__workers.at(-1);
      if (w) w.emit(data);
    };
    window.__fakeEmitTo = (workerId, data) => {
      const w = window.__workers.find((x) => x.id === workerId);
      if (w) w.emit(data);
    };
    window.__fakeCrash = (type = 'error') => {
      const list = window.__workers.filter((w) => !w.terminated);
      const w = list.at(-1) || window.__workers.at(-1);
      if (w) w.crash(type);
    };
  }, { caps, loadMode, loadEvents, autoCancel, manualLoad, persist });
}

const engineReady = (page) => expect(page.locator('.solid')).toBeEnabled();
const ask = async (page, q) => { await page.locator('#question').fill(q); await page.keyboard.press('Enter'); await expect(page.locator('#answer')).toBeVisible(); };
const enableModel = async (page) => {
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready', { timeout: 5000 });
};
const logOf = (page) => page.evaluate(() => window.__workerLog);
const postsOf = async (page, type) => (await logOf(page)).filter((x) => x.kind === 'post' && x.msg.type === type).map((x) => x.msg);
const lastGen = async (page) => (await postsOf(page, 'generate')).at(-1);
const emit = (page, msg) => page.evaluate((m) => window.__fakeEmit(m), msg);
const emitTo = (page, workerId, msg) => page.evaluate(([id, m]) => window.__fakeEmitTo(id, m), [workerId, msg]);
const firstSentLine = (g) => g.lines.findIndex((line) => !line.verbatim);
const sendDelta = async (page, text, extra = {}) => {
  const g = await lastGen(page);
  const line = extra.line ?? firstSentLine(g);
  await emit(page, { type: 'delta', id: g.id, line, text, n: extra.n ?? 1, firstMs: extra.firstMs ?? 25, elapsedMs: extra.elapsedMs ?? 100 });
  return line;
};
const defaultDoneLines = (g, overrides = {}) => g.lines.map((line, index) => overrides[index] ?? (
  line.verbatim
    ? { index, source: 'policy', reason: 'verbatim', text: line.text }
    : { index, source: 'model', reason: null, text: line.text }
));
const sendDone = async (page, overrides = {}, extra = {}) => {
  const g = await lastGen(page);
  const lines = defaultDoneLines(g, overrides);
  await emit(page, { type: 'done', id: g.id, lines, n: extra.n ?? 3, firstMs: extra.firstMs ?? 25, elapsedMs: extra.elapsedMs ?? 200 });
  return { g, lines };
};
const firstLineText = (page) => page.locator('.wording-line .line-text').first().textContent();
const lineText = (page, index = 0) => page.locator(`.wording-line[data-index="${index}"] .line-text`);
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  page.problems = [];
  page.on('console', (m) => { if (m.type() === 'error') page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push(e.message));
});

test('default Ask starts no worker, GPU probe or network; ordinary submits stay silent', async ({ page }) => {
  await installFake(page);
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('');
  await engineReady(page);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'off');
  await expect(page.locator('.model-enable')).toBeVisible();
  await expect(page.locator('#model-panel')).toContainText('1.1');
  await expect(page.locator('footer')).toContainText('LFM3-1.7B');
  await expect(page.locator('footer a')).toHaveAttribute('href', 'https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/blob/65693412fd6c53fe9bddcebf5e0a99fa08f2a870/LICENSE');
  await expect(page.locator('footer a')).toHaveText('LFM Open License v1.0');
  expect(await page.evaluate(() => window.__workers.length)).toBe(0);
  expect(await page.evaluate(() => window.__adapterCalls)).toBe(0);
  const before = requests.length;
  await ask(page, 'كيف ألغي الطلب؟');
  await expect(page.locator('#wording')).toHaveCount(0);
  await expect(page.locator('.verified-label')).toHaveCount(0);
  await expect(page.locator('#answer')).toContainText('الطلب');
  expect((await logOf(page)).length).toBe(0);
  expect(requests.slice(before)).toEqual([]);
  expect(requests.some((u) => u.includes('wording.json'))).toBe(false);
  expect(page.problems).toEqual([]);
});

for (const [name, caps] of [
  ['mobile user agent', { mobileUA: true }],
  ['mobile UA data', { uaDataMobile: true }],
  ['touch Mac', { touchMac: true }],
  ['reported low memory', { memory: 4 }],
  ['missing WebGPU', { noGpu: true }],
  ['absent Worker', { worker: false }],
  ['insecure context', { secure: false }],
]) {
  test(`capability fallback: ${name} creates no worker and keeps Ask usable`, async ({ page }) => {
    await installFake(page, { caps });
    await page.goto('');
    await engineReady(page);
    await page.locator('.model-enable').click();
    await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'unsupported');
    await expect(page.locator('#model-panel')).toContainText('لا يدعم هذا الجهاز الصياغة المحلية');
    await expect(page.locator('.model-retry')).toBeVisible();
    await page.locator('.model-retry').click();
    await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'unsupported');
    expect(await page.evaluate(() => window.__workers.length)).toBe(0);
    expect(await page.evaluate(() => window.__adapterCalls)).toBe(0);
    await ask(page, 'كيف ألغي الطلب؟');
    await expect(page.locator('#wording')).toHaveCount(0);
    await expect(page.locator('#answer')).toContainText('الطلب');
    expect(page.problems).toEqual([]);
  });
}

test('unknown memory and a narrow desktop pass; phone fallback stays separate', async ({ page }) => {
  await installFake(page, { caps: { memory: undefined } });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await expect(page.locator('.model-disable')).toBeVisible();
  await noSideScroll(page);
});

test('Enable asks for persistent storage and ignores a refusal', async ({ page }) => {
  await installFake(page, { persist: 'reject' });
  await page.goto('');
  await engineReady(page);
  expect(await page.evaluate(() => window.__persistCalls)).toBe(0);
  await enableModel(page);
  expect(await page.evaluate(() => window.__persistCalls)).toBe(1);
  expect(page.problems).toEqual([]);
});

test('loading shows real file progress, no fake percentage, supports cancel and retry', async ({ page }) => {
  await installFake(page, { loadMode: 'events', loadEvents: [
    { type: 'progress', phase: 'probe', file: null, loaded: null, total: null, delay: 1 },
  ] });
  await page.goto('');
  await engineReady(page);
  // Ask stays usable during loading and does not queue wording.
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'loading');
  await expect(page.locator('.model-state')).toHaveText('جارٍ فحص الجهاز');
  await ask(page, 'كيف ألغي الطلب؟');
  await expect(page.locator('#wording')).toHaveCount(0);
  await expect(page.locator('.model-cancel')).toBeVisible();
  await expect(page.locator('.model-cancel-note')).toHaveText('إلغاء التنزيل يعني أن التنزيل التالي يبدأ من الصفر.');
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'loading');
  // Drive progress manually on the current worker.
  const loadId = (await logOf(page)).find((x) => x.kind === 'post' && x.msg.type === 'load').msg.id;
  const workerId = await page.evaluate(() => window.__workers[0].id);
  await emitTo(page, workerId, { type: 'progress', id: loadId, phase: 'download', file: 'model_q4f16.onnx_data', loaded: null, total: null });
  await expect(page.locator('.model-state')).toHaveText('جارٍ التنزيل');
  await expect(page.locator('.model-file')).toHaveText('model_q4f16.onnx_data');
  await expect(page.locator('.model-progress')).not.toHaveAttribute('value');
  await emitTo(page, workerId, { type: 'progress', id: loadId, phase: 'download', file: 'model_q4f16.onnx_data', loaded: 500, total: 1000 });
  await expect(page.locator('.model-progress')).toHaveAttribute('value', '500');
  await expect(page.locator('.model-progress')).toHaveAttribute('max', '1000');
  await expect(page.locator('.model-file')).toContainText('/');
  // A second file replaces the first file's numbers instead of summing callbacks.
  await emitTo(page, workerId, { type: 'progress', id: loadId, phase: 'download', file: 'tokenizer.json', loaded: 300, total: 400 });
  await expect(page.locator('.model-progress')).toHaveAttribute('value', '300');
  await expect(page.locator('.model-progress')).toHaveAttribute('max', '400');
  await expect(page.locator('.model-file')).toContainText('tokenizer.json');
  await expect(page.locator('.model-panel')).not.toContainText('100%');
  // Cancel terminates the worker immediately and returns to off.
  await page.locator('.model-cancel').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'off');
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  // Explicit new enable uses a new worker and can become ready.
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'ready'; });
  await enableModel(page);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('.model-disable')).toBeVisible();
  expect(await page.evaluate(() => window.__workers.length)).toBe(2);
  expect(page.problems).toEqual([]);
});

test('cache-like unknown sizes stay indeterminate and ready applies on the next submit only', async ({ page }) => {
  await installFake(page, { manualLoad: true });
  await page.goto('');
  await engineReady(page);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'loading');
  const workerId = await page.evaluate(() => window.__workers[0].id);
  const loadId = (await logOf(page)).find((x) => x.kind === 'post' && x.msg.type === 'load').msg.id;
  await emitTo(page, workerId, { type: 'progress', id: loadId, phase: 'initialize', file: 'model_q4f16.onnx_data', loaded: null, total: null });
  await expect(page.locator('.model-state')).toHaveText('جارٍ تجهيز النموذج');
  await expect(page.locator('.model-panel')).not.toContainText('جارٍ التنزيل');
  await expect(page.locator('.model-progress')).not.toHaveAttribute('value');
  await expect(page.locator('.model-file')).toHaveText('model_q4f16.onnx_data');
  await emitTo(page, workerId, { type: 'ready', id: loadId });
  await expect(page.locator(READY)).toBeVisible();
  // The existing answer was not silently rewritten.
  await expect(page.locator('#wording')).toHaveCount(0);
  const before = (await postsOf(page, 'generate')).length;
  expect(before).toBe(0);
  await page.locator('#question').fill('كيف ألغي الطلب؟');
  await page.keyboard.press('Enter');
  const g = await lastGen(page);
  expect(g.locale).toBe('ar');
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  expect(page.problems).toEqual([]);
});

test('worker unsupported, load failure and crash leave Ask usable; retry is explicit', async ({ page }) => {
  await installFake(page, { loadMode: 'unsupported' });
  await page.goto('');
  await engineReady(page);
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'unsupported');
  await expect(page.locator('#model-panel')).toContainText('لا يدعم هذا الجهاز الصياغة المحلية');
  await expect(page.locator('.model-retry')).toBeVisible();
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  await ask(page, 'كيف ألغي الطلب؟');
  await expect(page.locator('#wording')).toHaveCount(0);
  // A transient unsupported probe can be retried explicitly.
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'ready'; });
  await page.locator('.model-retry').click();
  await expect(page.locator(READY)).toBeVisible();
  expect(await page.evaluate(() => window.__workers.length)).toBe(2);

  // Reload a second worker: crash during load, then explicit retry.
  await page.reload();
  await engineReady(page);
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'manual'; });
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'loading');
  await page.evaluate(() => window.__fakeCrash('error'));
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('#model-panel')).toContainText('تعذّر تشغيل النموذج');
  await expect(page.locator('.model-retry')).toBeVisible();
  expect(await page.evaluate(() => window.__workers.at(-1).terminated)).toBe(true);
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'ready'; });
  await page.locator('.model-retry').click();
  await expect(page.locator(READY)).toBeVisible();
  expect(await page.evaluate(() => window.__workers.length)).toBe(2);
  await ask(page, 'كيف ألغي الطلب؟');
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  expect(page.problems).toEqual([]);
});

test('line streaming shows checked prefixes, labels and pipeline values and keeps verified text usable', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  expect(g.locale).toBe('ar');
  expect(g.lines.length).toBeGreaterThan(0);
  expect(g.lines.length).toBeLessThanOrEqual(3);
  expect(Object.hasOwn(g, 'question')).toBe(false);
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  await expect(page.locator('.wording-writing')).toHaveText('جارٍ تعديل الصياغة');
  await expect(page.locator('.wording-stop')).toBeVisible();
  await expect(page.locator('.wording-speed')).toHaveText('—');
  await expect(page.locator('.check-state')).toHaveText('قيد الفحص');
  await expect(page.locator('.pipeline-step[data-step="question"]')).not.toBeEmpty();
  const refs = await page.locator('.pipeline-refs .ref-link').allInnerTexts();
  expect(refs.length).toBeGreaterThan(0);
  expect(await page.locator('.pipeline-refs a.ref-link').first().getAttribute('href')).toMatch(/^#source-\d+$/);
  const clauses = await page.locator('.line-clause-text').allInnerTexts();
  expect(clauses).toEqual(g.lines.map((line) => line.text));
  await expect(page.locator('.wording-limit')).toHaveText('المودل يعدّل الصياغة تعديلًا خفيفًا، والسطر الذي يخرج عن كلمات البند يُستبدل بنص البند.');
  // All verified lines stay in the article beneath the wording slot.
  const article = await page.locator('#answer').innerText();
  for (const line of g.lines) expect(article).toContain(line.text);
  const sourceCount = await page.locator('.sources li[id]').count();
  expect(sourceCount).toBeGreaterThan(0);
  // No scroll or focus changes on a delta.
  await page.evaluate(() => window.scrollTo(0, 60));
  const before = await page.evaluate(() => ({ y: window.scrollY, focused: document.activeElement?.id || document.activeElement?.className || '' }));
  const source = g.lines[0].text;
  const partial = source.slice(0, Math.min(20, source.length));
  await sendDelta(page, partial, { n: 5, firstMs: 30, elapsedMs: 200 });
  await expect(lineText(page, 0)).toHaveText(partial);
  await expect(page.locator('.wording-speed')).toHaveText('25.0 رمز/ث');
  expect(await page.locator('.wording-speed').evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
  await expect(page.locator('.wording-speed')).not.toHaveAttribute('dir', 'ltr');
  await expect(page.locator('.check-state')).toHaveText('قيد الفحص');
  const after = await page.evaluate(() => ({ y: window.scrollY, focused: document.activeElement?.id || document.activeElement?.className || '' }));
  expect(after.y).toBe(before.y);
  expect(after.focused).toBe(before.focused);
  // Sources remain usable during streaming.
  await page.locator('.cite').first().click();
  await expect(page.locator('#source-1 details')).toHaveAttribute('open', '');
  await expect(page.locator('#answer-title')).toHaveText(/./);
  await sendDone(page, {}, { n: 8, firstMs: 30, elapsedMs: 400 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  for (let i = 0; i < g.lines.length; i += 1) {
    await expect(lineText(page, i)).toHaveText(g.lines[i].text);
    await expect(page.locator(`.wording-line[data-index="${i}"] .line-label`)).toHaveText('صياغة المودل');
    await expect(page.locator(`.wording-line[data-index="${i}"]`)).toHaveAttribute('data-source', 'model');
  }
  await expect(page.locator('.wording-speed')).toHaveText('20.0 رمز/ث');
  await expect(page.locator('.check-state')).toHaveText(STRINGS.ar.wordingCheck(g.lines.length, g.lines.length));
  await expect(page.locator('.wording-stop')).toHaveCount(0);
  await expect(page.locator('.wording-writing')).toHaveCount(0);
  await expect(page.locator('.wording-note')).toHaveText('');
  await expect(page.locator('#live')).toHaveText(/^ظهرت الإجابة: /);
  await expect(page.locator('.wording')).not.toHaveAttribute('aria-live');
  expect(page.problems).toEqual([]);
});

test('Stop clears the preview immediately, moves focus, cancels and keeps the worker warm', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  await sendDelta(page, g.lines[0].text.slice(0, 15), { n: 4, firstMs: 20, elapsedMs: 80 });
  await expect(lineText(page, 0)).not.toHaveText('');
  await expect(page.locator('#live')).toHaveText('');
  await page.locator('.wording-stop').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'stopped');
  // Unfinished lines show their verified text and label.
  await expect(page.locator('.line-text')).toHaveText(g.lines.map((line) => line.text));
  await expect(page.locator('.line-label')).toHaveText(g.lines.map(() => 'النص الموثّق'));
  await expect(page.locator('.wording-line')).toHaveCount(g.lines.length);
  for (let i = 0; i < g.lines.length; i += 1) await expect(page.locator(`.wording-line[data-index="${i}"]`)).toHaveAttribute('data-source', 'verified');
  await expect(page.locator('.wording-note')).toHaveText('توقفت الصياغة.');
  await expect(page.locator('.wording-stop')).toHaveCount(0);
  await expect(page.locator('#answer-title')).toBeFocused();
  await expect(page.locator('#live')).toHaveText('توقفت الصياغة.');
  await expect(page.locator('.check-state')).toHaveText('لم يكتمل');
  const log = await logOf(page);
  expect(log.some((x) => x.kind === 'post' && x.msg.type === 'cancel' && x.msg.id === g.id)).toBe(true);
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(false);
  await expect(page.locator(READY)).toBeVisible();
  // Late events from the old set are ignored.
  await emit(page, { type: 'delta', id: g.id, line: 0, text: g.lines[0].text, n: 9, firstMs: 20, elapsedMs: 300 });
  await emit(page, { type: 'done', id: g.id, lines: defaultDoneLines(g), n: 9, firstMs: 20, elapsedMs: 300 });
  await expect(page.locator('.line-text')).toHaveText(g.lines.map((line) => line.text));
  await expect(page.locator('.line-label')).toHaveText(g.lines.map(() => 'النص الموثّق'));
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'stopped');
  expect(page.problems).toEqual([]);
});

test('new submits cancel the old job and queue only the newest until its terminal event', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g1 = await lastGen(page);
  await sendDelta(page, g1.lines[0].text.slice(0, 12), { n: 2, firstMs: 20, elapsedMs: 60 });
  await ask(page, 'كيف أطلب وايت مياه؟');
  await ask(page, 'ما هي أوقات التوصيل؟');
  const posts = await logOf(page);
  const generates = posts.filter((x) => x.kind === 'post' && x.msg.type === 'generate').map((x) => x.msg);
  expect(generates.length).toBe(1);
  expect(posts.some((x) => x.kind === 'post' && x.msg.type === 'cancel' && x.msg.id === g1.id)).toBe(true);
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'queued');
  // Terminal acknowledgement of the old job dispatches only the newest queued job.
  await emit(page, { type: 'cancelled', id: g1.id });
  const g3 = await lastGen(page);
  expect(g3.id).not.toBe(g1.id);
  expect(g3.lines[0].text).toContain('التوصيل');
  const all = (await postsOf(page, 'generate')).map((x) => x.id);
  expect(all.length).toBe(2);
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  // A late answer from the old job cannot overwrite the new one.
  await emit(page, { type: 'delta', id: g1.id, line: 0, text: 'نص قديم', n: 1, firstMs: 1, elapsedMs: 1 });
  await expect(page.locator('.line-text')).toHaveText(['', '', '']);
  await expect(page.locator('#live')).toHaveText('');
  // Stop discards a queued job on a later invalidation.
  await page.locator('.wording-stop').click();
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'stopped');
  await emit(page, { type: 'cancelled', id: g3.id });
  await expect(page.locator('.line-text')).toHaveText(g3.lines.map((line) => line.text));
  await expect(page.locator('.line-label')).toHaveText(g3.lines.map(() => 'النص الموثّق'));
  expect((await postsOf(page, 'generate')).length).toBe(2);
  expect(page.problems).toEqual([]);
});

test('a failed line falls back to its clause; controller rechecks model lines', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  let g = await lastGen(page);
  await sendDelta(page, g.lines[0].text.slice(0, 12), { n: 2, firstMs: 20, elapsedMs: 60 });
  await expect(lineText(page, 0)).not.toHaveText('');
  await emit(page, { type: 'line', id: g.id, line: 0, source: 'policy', reason: 'word', text: g.lines[0].text });
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-source', 'policy');
  await expect(page.locator('.wording-line[data-index="0"] .line-label')).toHaveText('نص البند');
  await expect(lineText(page, 0)).toHaveText(g.lines[0].text);
  await sendDone(page, { 0: { index: 0, source: 'policy', reason: 'word', text: g.lines[0].text } }, { n: 4, firstMs: 20, elapsedMs: 120 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-source', 'policy');
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-reason', 'word');
  await expect(page.locator('.wording-line[data-index="0"] .line-label')).toHaveText('نص البند');
  await expect(page.locator('.wording-line[data-index="1"] .line-label')).toHaveText('صياغة المودل');
  await expect(page.locator('.check-state')).toHaveText('طابق البنود 2 من 3، والباقي نص البند');
  await expect(page.locator('.wording-stop')).toHaveCount(0);
  await expect(page.locator('#live')).toHaveText(/^ظهرت الإجابة: /);
  const article = await page.locator('#answer').innerText();
  for (const line of g.lines) expect(article).toContain(line.text);

  // A done model line that fails the controller recheck becomes policy text too.
  await ask(page, 'كيف ألغي الطلب؟');
  g = await lastGen(page);
  await sendDone(page, { 0: { index: 0, source: 'model', reason: null, text: 'هذه صياغة فيها رقم 999999.' } }, { n: 3, firstMs: 20, elapsedMs: 100 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-source', 'policy');
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-reason', 'number');
  await expect(page.locator('.wording-line[data-index="0"] .line-label')).toHaveText('نص البند');
  await expect(lineText(page, 0)).toHaveText(g.lines[0].text);
  await expect(page.locator('.wording-line[data-index="1"]')).toHaveAttribute('data-source', 'model');
  await expect(page.locator('.check-state')).toHaveText('طابق البنود 2 من 3، والباقي نص البند');
  expect(page.problems).toEqual([]);
});

test('theme and voting keep wording; language, new question, leaving Ask and disable cancel it cleanly', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  const partial = g.lines[0].text.slice(0, 12);
  await sendDelta(page, partial, { n: 2, firstMs: 20, elapsedMs: 60 });
  await expect(lineText(page, 0)).toHaveText(partial);
  // Theme change does not regenerate or clear the stream.
  const generatesBefore = (await postsOf(page, 'generate')).length;
  await page.locator('#theme').click();
  await expect(lineText(page, 0)).toHaveText(partial);
  // Voting does not regenerate either.
  await page.locator('#vote-helpful').click();
  await expect(lineText(page, 0)).toHaveText(partial);
  expect((await postsOf(page, 'generate')).length).toBe(generatesBefore);
  // Language switch invalidates the wording and cancels the old job, but keeps the worker warm.
  await page.locator('#language').click();
  await expect(page.locator('#wording')).toHaveCount(0);
  await expect(page.locator('#answer')).toBeVisible();
  const cancels = await postsOf(page, 'cancel');
  expect(cancels.at(-1).id).toBe(g.id);
  await expect(page.locator(READY)).toBeVisible();
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(false);
  await emit(page, { type: 'cancelled', id: g.id });
  // New question clears wording and cancels the whole set.
  await ask(page, 'How do I cancel an order?');
  const g2 = await lastGen(page);
  await sendDelta(page, g2.lines[0].text.slice(0, 10), { n: 2, firstMs: 20, elapsedMs: 60 });
  await page.locator('.feedback .plain').click();
  await expect(page.locator('#answer')).toHaveCount(0);
  expect((await postsOf(page, 'cancel')).at(-1).id).toBe(g2.id);
  await emit(page, { type: 'cancelled', id: g2.id });
  // Leaving Ask cancels; returning shows only the verified answer and never regenerates.
  await ask(page, 'How do I cancel an order?');
  const g3 = await lastGen(page);
  await sendDelta(page, g3.lines[0].text.slice(0, 10), { n: 2, firstMs: 20, elapsedMs: 60 });
  await page.locator('nav a[href="#score"]').click();
  await expect(page.locator('#wording')).toHaveCount(0);
  expect((await postsOf(page, 'cancel')).at(-1).id).toBe(g3.id);
  await emit(page, { type: 'cancelled', id: g3.id });
  const generatesAfterCancel = (await postsOf(page, 'generate')).length;
  await page.locator('nav a[href="#ask"]').click();
  await expect(page.locator('#answer')).toBeVisible();
  await expect(page.locator('#wording')).toHaveCount(0);
  expect((await postsOf(page, 'generate')).length).toBe(generatesAfterCancel);
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(false);
  // Disable terminates immediately and removes the wording block.
  await ask(page, 'How do I cancel an order?');
  const g4 = await lastGen(page);
  await sendDelta(page, g4.lines[0].text.slice(0, 10), { n: 2, firstMs: 20, elapsedMs: 60 });
  await page.locator('.model-disable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'off');
  await expect(page.locator('#wording')).toHaveCount(0);
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  await expect(page.locator('#answer')).toContainText('cancel');
  // Returning to Ask still does not regenerate.
  await page.locator('nav a[href="#score"]').click();
  await page.locator('nav a[href="#ask"]').click();
  expect((await postsOf(page, 'generate')).length).toBe(generatesAfterCancel + 1);
  expect(page.problems).toEqual([]);
});

test('a completed wording stays with its answer after visiting Policies', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  const text = g.lines[0].text;
  await sendDelta(page, text.slice(0, Math.min(12, text.length)), { n: 2, firstMs: 20, elapsedMs: 60 });
  await sendDone(page, {}, { n: 5, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await expect(lineText(page, 0)).toHaveText(text);
  await page.locator('nav a[href="#policies"]').click();
  await expect(page.locator('#wording')).toHaveCount(0);
  await page.locator('nav a[href="#ask"]').click();
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await expect(lineText(page, 0)).toHaveText(text);
  for (let i = 0; i < g.lines.length; i += 1) await expect(lineText(page, i)).toHaveText(g.lines[i].text);
  expect((await postsOf(page, 'generate')).length).toBe(1);
  expect((await postsOf(page, 'cancel')).length).toBe(0);
  expect(page.problems).toEqual([]);
});

test('only answer and tool replies generate; ineligible kinds bypass and tool refs label order ids separately', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  for (const q of ['السلام عليكم', 'أريد التسجيل', 'وش عاصمة اليابان؟', 'الغي لي الطلب A24']) {
    await ask(page, q);
    await expect(page.locator('#wording')).toHaveCount(0);
  }
  expect((await postsOf(page, 'generate')).length).toBe(0);
  // A tool set with only computed lines has no wording block and never calls the model.
  await page.locator('.chip', { hasText: 'A39' }).click();
  await expect(page.locator('#answer')).toBeVisible();
  await expect(page.locator('#wording')).toHaveCount(0);
  expect((await postsOf(page, 'generate')).length).toBe(0);
  // A tool set with a computed line and clauses keeps computed lines as verified text and never streams them.
  await ask(page, 'كم تعويض الطلب A24؟');
  const g = await lastGen(page);
  expect(g).toBeTruthy();
  expect(g.lines[0].computed).toBe(true);
  expect(g.lines[0].factId).toBe(null);
  expect(g.lines.slice(1).every((line) => line.computed === false && line.factId)).toBe(true);
  const refs = await page.locator('.pipeline-refs .ref-link').evaluateAll((els) => els.map((e) => ({ text: e.textContent, cls: e.className })));
  expect(refs.some((r) => r.cls.includes('order-ref') && r.text.includes('A24'))).toBe(true);
  expect(refs.some((r) => r.cls.includes('ref-link') && !r.cls.includes('order-ref'))).toBe(true);
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  await emit(page, { type: 'delta', id: g.id, line: 0, text: g.lines[0].text.slice(0, 10), n: 5, firstMs: 20, elapsedMs: 100 });
  await expect(page.locator('.wording-line[data-index="0"] .line-text')).toHaveText(g.lines[0].text);
  await expect(page.locator('.wording-speed')).toHaveText('—');
  await sendDone(page, { 0: { index: 0, source: 'computed', reason: 'computed', text: g.lines[0].text } }, { n: 5, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  const computed = page.locator('.wording-line[data-index="0"]');
  await expect(computed).toHaveAttribute('data-computed', 'true');
  await expect(computed).toHaveAttribute('data-source', 'computed');
  await expect(computed.locator('.line-label')).toHaveText(STRINGS.ar.verifiedText);
  await expect(computed.locator('.line-text')).toHaveText(g.lines[0].text);
  await expect(computed.locator('.line-clause')).toHaveCount(0);
  await expect(page.locator('.wording-line[data-index="1"] .line-label')).toHaveText(STRINGS.ar.modelLineLabel);
  await expect(page.locator('.wording-line[data-index="1"] .line-clause')).toHaveCount(1);
  // The check count covers only the clause lines sent to the model.
  await expect(page.locator('.check-state')).toHaveText('طابق السطران البندين (2 من 2)');
  await expect(page.locator('.check-state')).toHaveAttribute('data-matched', '2');
  await expect(page.locator('.check-state')).toHaveAttribute('data-total', '2');
  expect(page.problems).toEqual([]);
});

test('failure after a preview and generation errors clear prose and keep verified text', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  await sendDelta(page, g.lines[0].text.slice(0, 12), { n: 2, firstMs: 20, elapsedMs: 60 });
  await page.evaluate(() => window.__fakeCrash('messageerror'));
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.line-text')).toHaveText(['', '', '']);
  await expect(page.locator('.wording-note')).toHaveText('تعذّر تشغيل النموذج، وستظهر الإجابة الموثّقة كالمعتاد.');
  await expect(page.locator('.wording-stop')).toHaveCount(0);
  await expect(page.locator('.check-state')).toHaveText('لم يكتمل');
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.model-retry')).toBeVisible();
  await expect(page.locator('#answer')).toContainText(g.lines[0].text);
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  expect(page.problems).toEqual([]);
});

test('timers: load watchdog, generation watchdog and cancel acknowledgement', async ({ page }) => {
  await page.clock.install();
  await installFake(page, { manualLoad: true });
  await page.goto('');
  await engineReady(page);
  // Load watchdog: 120 s without progress.
  await page.locator('.model-enable').click();
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'loading');
  await page.clock.fastForward(120_001);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.model-retry')).toBeVisible();
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  await ask(page, 'كيف ألغي الطلب؟');
  await expect(page.locator('#wording')).toHaveCount(0);

  // Prepare a second worker manually.
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'manual'; });
  await page.locator('.model-retry').click();
  const workerId = await page.evaluate(() => window.__workers.at(-1).id);
  const loadId = (await logOf(page)).filter((x) => x.kind === 'post' && x.msg.type === 'load').at(-1).msg.id;
  await emitTo(page, workerId, { type: 'progress', id: loadId, phase: 'probe', file: null, loaded: null, total: null });
  await emitTo(page, workerId, { type: 'ready', id: loadId });
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready');
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  await page.clock.fastForward(45_001);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.wording-note')).toHaveText('تعذّر تشغيل النموذج، وستظهر الإجابة الموثّقة كالمعتاد.');
  expect(await page.evaluate(() => window.__workers.at(-1).terminated)).toBe(true);

  // Cancel acknowledgement: 8 s without a terminal event.
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'manual'; });
  await page.locator('.model-retry').click();
  const wid3 = await page.evaluate(() => window.__workers.at(-1).id);
  const lid3 = (await logOf(page)).filter((x) => x.kind === 'post' && x.msg.type === 'load').at(-1).msg.id;
  await emitTo(page, wid3, { type: 'ready', id: lid3 });
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready');
  await ask(page, 'كيف ألغي الطلب؟');
  const g3 = await lastGen(page);
  await sendDelta(page, g3.lines[0].text.slice(0, 10), { n: 2, firstMs: 20, elapsedMs: 60 });
  await page.locator('.wording-stop').click();
  await emitTo(page, wid3, { type: 'cancelled', id: g3.id });
  // No late timeout: cancelled arrived in time.
  await page.clock.fastForward(2_001);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready');
  await ask(page, 'كيف ألغي الطلب؟');
  const g4 = await lastGen(page);
  await page.locator('.wording-stop').click();
  await page.clock.fastForward(7_000);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'ready');
  await page.clock.fastForward(1_001);
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.model-retry')).toBeVisible();
  expect(await page.evaluate(() => window.__workers.at(-1).terminated)).toBe(true);
  expect(g4.id).toBeTruthy();
  expect(page.problems).toEqual([]);
});

test('wording.json is fetched only on Scorecard and its pending, failed and measured states patch independently', async ({ page }) => {
  await installFake(page);
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('');
  await engineReady(page);
  expect(requests.some((u) => u.includes('wording.json'))).toBe(false);
  const baseline = await page.locator('.eyebrow').innerText();
  expect(baseline).toBeTruthy();

  // Pending fixture, independent of whether the repository has been measured yet.
  await page.route('**/data/wording.json', (r) => r.fulfill({ json: { status: 'pending' } }));
  await page.locator('nav a[href="#score"]').click();
  await expect(page.locator('#wording-score')).toContainText('لم تُقس بعد');
  await expect(page.locator('#wording-score')).toContainText('أسئلة التطوير');
  expect(requests.filter((u) => u.includes('wording.json')).length).toBe(1);
  const mainFigure = await page.locator('.headline .figure').innerText();
  expect(mainFigure).toContain('83.3%');

  // Failed wording fetch leaves the scorecard intact.
  await page.route('**/data/wording.json', (r) => r.fulfill({ status: 500 }));
  await page.reload();
  await expect(page.locator('#wording-score .notice')).toHaveText('تعذّر تحميل أرقام صياغة المودل.');
  await expect(page.locator('.headline .figure')).toContainText('83.3%');
  await expect(page.locator('.session')).toBeVisible();
  page.problems.length = 0; // the intentional 500 logs one browser network error

  // Measured fixture.
  const measured = {
    schemaVersion: 2, status: 'measured', measuredAt: '2026-12-22T12:00:00Z', commit: 'abcdef1',
    model: { id: 'onnx-community/LFM3-1.7B-ONNX', revision: '65693412fd6c53fe9bddcebf5e0a99fa08f2a870', dtype: 'q4f16', runtime: '@huggingface/transformers 4.3.2', browser: 'Chrome', gpu: 'GPU' },
    dataset: { name: 'eval/dev.jsonl', seen: true, structuralChecksOnly: true },
    counts: { total: 80, eligible: 55, bypass: 25 },
    lines: { selected: 160, sent: 150, model: 90, modelChanged: 30, policy: 70, replaced: 60, verbatim: 10 },
    reasons: { verbatim: 10, word: 30, logic: 10, sentences: 5, new: 0, missing: 10, number: 5, script: 0, contact: 0, markup: 0, length: 0, empty: 0, truncated: 0, error: 0 },
    checkPassRate: { numerator: 90, denominator: 150, value: 90 / 150 },
    firstTokenMs: { median: 120.4, n: 45 },
    tokensPerSecond: { median: 95, n: 45 },
    fullAnswerMs: { median: 2400, n: 45 },
  };
  await page.unroute('**/data/wording.json');
  await page.route('**/data/wording.json', (r) => r.fulfill({ json: measured }));
  await page.reload();
  await expect(page.locator('.wording-figures')).toContainText('أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه');
  await expect(page.locator('.wording-figures')).toContainText('60.0%');
  await expect(page.locator('.wording-figures')).toContainText('90/150');
  await expect(page.locator('.wording-figures > div').filter({ hasText: 'منها ما يختلف عن نص البند' }).locator('dd')).toHaveText('30');
  await expect(page.locator('.wording-figures')).toContainText('120 مللي ثانية');
  await expect(page.locator('.wording-figures')).toContainText('n = 45');
  await expect(page.locator('.wording-figures')).toContainText('95.0 رمز/ث');
  await expect(page.locator('.wording-figures')).toContainText('زمن الإجابة كاملة');
  await expect(page.locator('.wording-figures')).toContainText('2400 مللي ثانية');
  await expect(page.locator('#wording-score')).toContainText('الأزمنة أعلاه لتوليد النموذج فقط.');
  await expect(page.locator('#wording-score')).not.toContainText('الإجابة الموثّقة');
  await expect(page.locator('.session')).toContainText('الأزمنة هنا للإجابة الموثّقة فقط، لا لصياغة المودل.');
  await expect(page.locator('.headline .figure')).toContainText('83.3%');

  // Measured with no passed lines shows a dash and n = 0 for timing.
  await page.unroute('**/data/wording.json');
  await page.route('**/data/wording.json', (r) => r.fulfill({ json: { ...measured, checkPassRate: { numerator: 0, denominator: 150, value: 0 }, firstTokenMs: { median: null, n: 0 }, tokensPerSecond: { median: null, n: 0 }, fullAnswerMs: { median: null, n: 0 } } }));
  await page.reload();
  await expect(page.locator('.wording-figures')).toContainText('n = 0');
  await expect(page.locator('.wording-figures')).toContainText('—');
  expect(page.problems).toEqual([]);
});

test('layout pairs writing and clause columns per line and stacks on phones', async ({ page }) => {
  await installFake(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  await sendDone(page, {}, { n: 8, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await page.evaluate(() => document.getElementById('answer').scrollIntoView({ block: 'start' }));
  const geometry = () => page.evaluate(() => {
    const first = document.querySelector('.wording-line');
    const out = first.querySelector('.line-output').getBoundingClientRect();
    const clause = first.querySelector('.line-clause').getBoundingClientRect();
    const box = document.getElementById('wording').getBoundingClientRect();
    return {
      outX: out.x, clauseX: clause.x, outTop: out.top, clauseTop: clause.top,
      outBottom: out.bottom, clauseTopAfter: clause.top, bottom: box.bottom,
      steps: document.querySelectorAll('.wording-pipeline .pipeline-step').length,
    };
  });
  const ar = await geometry();
  expect(ar.steps).toBe(4);
  expect(ar.outX).toBeGreaterThan(ar.clauseX);
  expect(Math.abs(ar.outTop - ar.clauseTop)).toBeLessThan(2);
  expect(ar.bottom).toBeLessThanOrEqual(720);

  await page.locator('#language').click();
  await ask(page, 'How do I cancel an order?');
  await sendDone(page, {}, { n: 8, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  await page.evaluate(() => document.getElementById('answer').scrollIntoView({ block: 'start' }));
  const en = await geometry();
  expect(en.outX).toBeLessThan(en.clauseX);
  expect(Math.abs(en.outTop - en.clauseTop)).toBeLessThan(2);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('#language').click();
  await ask(page, 'كيف ألغي الطلب؟');
  await sendDone(page, {}, { n: 8, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'done');
  const phone = await geometry();
  expect(phone.outBottom).toBeLessThanOrEqual(phone.clauseTop + 1);
  await noSideScroll(page);
  expect(page.problems).toEqual([]);
});

test('English direction, dark theme, keyboard use and 375 px layout stay usable', async ({ page }, info) => {
  await installFake(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('');
  await engineReady(page);
  await page.locator('#language').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  // Keyboard activation of Enable.
  await page.locator('.model-enable').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(READY)).toBeVisible();
  await expect(page.locator('.model-disable')).toHaveText('Disable');
  await page.locator('#question').fill('How do I cancel an order?');
  await page.keyboard.press('Enter');
  const g = await lastGen(page);
  expect(g.locale).toBe('en');
  await expect(page.locator('.wording-writing')).toHaveText('Editing wording');
  await expect(page.locator('.wording-stop')).toHaveText('Stop');
  await expect(page.locator('.line-column-label').first()).toHaveText('Clause it read');
  await expect(page.locator('.line-label').first()).toHaveText('Model wording');
  await sendDelta(page, g.lines[0].text.slice(0, 20), { n: 3, firstMs: 20, elapsedMs: 100 });
  await expect(page.locator('.wording-speed')).toContainText('tokens/s');
  await expect(page.locator('.check-state')).toHaveText('Checking');
  await expect(page.locator('.wording-limit')).toHaveText("The model only edits lightly. A line that departs from the clause's words is replaced by the clause.");
  await noSideScroll(page);
  if (info.project.name === 'phone') {
    const small = await page.locator('button').evaluateAll((all) => all.filter((x) => x.getBoundingClientRect().height < 43.5).map((x) => x.textContent));
    expect(small).toEqual([]);
  }
  // A long filename during loading wraps instead of overflowing.
  await page.locator('.wording-stop').click();
  await page.locator('.model-disable').click();
  await page.evaluate(() => { window.__fakeConfig.loadMode = 'manual'; });
  await page.locator('.model-enable').click();
  const wid = await page.evaluate(() => window.__workers.at(-1).id);
  const lid = (await logOf(page)).filter((x) => x.kind === 'post' && x.msg.type === 'load').at(-1).msg.id;
  await emitTo(page, wid, { type: 'progress', id: lid, phase: 'download', file: 'very_long_model_filename_that_should_wrap_inside_the_panel.onnx_data', loaded: 1234567890, total: 9876543210 });
  await expect(page.locator('.model-file')).toContainText('very_long_model_filename');
  await expect(page.locator('.model-cancel-note')).toHaveText('Cancelling means the next download starts again from zero.');
  await noSideScroll(page);
  expect(page.problems).toEqual([]);
});

test('paced display brings wording into view, reveals checked words slowly and keeps real generation speed', async ({ page }) => {
  await installFake(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'streaming');
  expect(await page.evaluate(() => {
    const r = document.getElementById('wording').getBoundingClientRect();
    return r.top >= -1 && r.top < window.innerHeight;
  })).toBe(true);
  const full = g.lines[0].text;
  const started = Date.now();
  await sendDelta(page, full, { line: 0, n: 10, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'true');
  await expect(lineText(page, 0)).not.toHaveText(full);
  // The reported speed is the real generation figure, not the display pace.
  await expect(page.locator('.wording-speed')).toHaveText('50.0 رمز/ث');
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'false', { timeout: 10000 });
  const elapsed = Date.now() - started;
  await expect(lineText(page, 0)).toHaveText(full);
  const words = full.trim().split(/\s+/).length;
  expect(words).toBeGreaterThan(3);
  expect(elapsed).toBeGreaterThan(120);
  expect(elapsed).toBeLessThan(5000);
  expect(page.problems).toEqual([]);
});

test('Stop clears a paced queue and shows verified text; a rejected queued line shows its clause directly', async ({ page }) => {
  await installFake(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  let g = await lastGen(page);
  await sendDelta(page, g.lines[0].text, { line: 0, n: 10, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'true');
  await page.waitForFunction(() => (document.querySelector('.wording-line[data-index="0"] .line-text')?.textContent || '').length > 0);
  const partial = await lineText(page, 0).textContent();
  expect(partial.length).toBeGreaterThan(0);
  expect(partial.length).toBeLessThan(g.lines[0].text.length);
  await page.locator('.wording-stop').click();
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'stopped');
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'false');
  await expect(page.locator('.line-text')).toHaveText(g.lines.map((line) => line.text));
  await expect(page.locator('.line-label')).toHaveText(g.lines.map(() => STRINGS.ar.verifiedText));
  await expect(page.locator('.wording-note')).toHaveText('توقفت الصياغة.');
  await page.waitForTimeout(250);
  await expect(page.locator('.line-text')).toHaveText(g.lines.map((line) => line.text));
  await emit(page, { type: 'cancelled', id: g.id });
  // A line rejected while its words are queued shows the clause straight away.
  await ask(page, 'كيف أطلب وايت مياه؟');
  g = await lastGen(page);
  await sendDelta(page, g.lines[0].text, { line: 0, n: 10, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'true');
  await page.waitForFunction(() => (document.querySelector('.wording-line[data-index="0"] .line-text')?.textContent || '').length > 0);
  await emit(page, { type: 'line', id: g.id, line: 0, source: 'policy', reason: 'word', text: g.lines[0].text });
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-source', 'policy');
  await expect(page.locator('.wording-line[data-index="0"]')).toHaveAttribute('data-reason', 'word');
  await expect(page.locator('.wording-line[data-index="0"] .line-label')).toHaveText(STRINGS.ar.policyLineLabel);
  await expect(lineText(page, 0)).toHaveText(g.lines[0].text);
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'false');
  expect(page.problems).toEqual([]);
});

test('a new question clears a paced reveal immediately', async ({ page }) => {
  await installFake(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  await sendDelta(page, g.lines[0].text, { line: 0, n: 10, firstMs: 20, elapsedMs: 200 });
  await expect(page.locator('#wording')).toHaveAttribute('data-pacing', 'true');
  await page.locator('.feedback .plain').click();
  await expect(page.locator('#answer')).toHaveCount(0);
  await expect(page.locator('#wording')).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(page.locator('#wording')).toHaveCount(0);
  await emit(page, { type: 'cancelled', id: g.id });
  expect(page.problems).toEqual([]);
});

test('when every sent line errors the model panel fails with Retry and the verified answer stays', async ({ page }) => {
  await installFake(page);
  await page.goto('');
  await engineReady(page);
  await enableModel(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const g = await lastGen(page);
  const overrides = {};
  g.lines.forEach((line, index) => {
    if (!line.verbatim && !line.computed) overrides[index] = { index, source: 'policy', reason: 'error', text: line.text };
  });
  expect(Object.keys(overrides).length).toBeGreaterThan(0);
  await sendDone(page, overrides, { n: 2, firstMs: 20, elapsedMs: 100 });
  await expect(page.locator('.model-panel')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.model-retry')).toBeVisible();
  await expect(page.locator('#wording')).toHaveAttribute('data-status', 'failed');
  await expect(page.locator('.wording-note')).toHaveText('تعذّر تشغيل النموذج، وستظهر الإجابة الموثّقة كالمعتاد.');
  await expect(page.locator('.wording-stop')).toHaveCount(0);
  const answer = await page.locator('#answer').innerText();
  for (const line of g.lines) expect(answer).toContain(line.text);
  expect(await page.evaluate(() => window.__workers[0].terminated)).toBe(true);
  expect(page.problems).toEqual([]);
});
