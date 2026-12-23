// node scripts/review-lines.mjs [--out <local-file>]
// Runs every policy line in both languages on the real model and writes a local, uncommitted review file
// with each source line beside the model output and the check result.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { answer } from '../docs/engine/answer.mjs';
import { at, readJson, readRows, loadEngine, stringify } from './lib.mjs';
import { serve } from './serve.mjs';
import {
  allowedModelHost, createGuard, faithful, faithfulCategory, isAlwaysVerbatim,
} from '../docs/ui/wording.mjs';

const MODEL_ID = 'onnx-community/LFM3-1.7B-ONNX';
const REVISION = '65693412fd6c53fe9bddcebf5e0a99fa08f2a870';
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outFile = outIndex >= 0 ? args[outIndex + 1] : 'test-results/lines-review.json';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => { throw new Error(message); };

function validateRequests(requests) {
  for (const req of requests) {
    const url = new URL(req.url);
    if (url.hostname === '127.0.0.1') continue;
    if (url.protocol !== 'https:') fail(`Unexpected non-https request: ${req.url}`);
    if (!allowedModelHost(url.hostname)) fail(`Unexpected external host: ${url.hostname} (${req.url})`);
    if (url.hostname === 'huggingface.co') {
      const pinned = `/onnx-community/${MODEL_ID.split('/')[1]}/resolve/${REVISION}/`;
      const cache = `/api/resolve-cache/models/onnx-community/${MODEL_ID.split('/')[1]}/${REVISION}/`;
      if (!url.pathname.startsWith(pinned) && !url.pathname.startsWith(cache)) fail(`Unpinned hub path: ${url.pathname}`);
    }
  }
}

function collectLines() {
  const engine = loadEngine();
  // Active policy lines plus clause lines the engine can show on development answers.
  // Computed lines have no factId and never go to the model, so they are not reviewed here.
  const kb = readJson('docs/data/kb.json');
  const rows = readRows('eval/dev.jsonl');
  const byLocale = { ar: new Map(), en: new Map() };
  for (const locale of ['ar', 'en']) {
    for (const passage of kb.passages) {
      if (passage.status !== 'active') continue;
      for (const fact of passage.variants[locale].facts) {
        if (!byLocale[locale].has(fact.text)) byLocale[locale].set(fact.text, { locale, text: fact.text, factId: fact.id });
      }
    }
    for (const row of rows) {
      if (row.lang !== locale) continue;
      const result = answer(row.query, locale, null, engine);
      for (const block of result.blocks) {
        if (!block.factId) continue;
        if (!byLocale[locale].has(block.text)) byLocale[locale].set(block.text, { locale, text: block.text, factId: block.factId });
      }
    }
  }
  return { ar: [...byLocale.ar.values()], en: [...byLocale.en.values()] };
}

function outcomeFor(source, raw, locale, hitEos, n) {
  const guard = createGuard({ locale, lines: [source], checkWords: true });
  const step = guard.push(raw);
  let result;
  let reason = null;
  if (step.status === 'reject') {
    reason = step.reason;
  } else if (step.status === 'cut') {
    result = step.result;
    if (!result.ok) reason = result.reason;
  } else {
    result = guard.finish({ truncated: !hitEos && n >= 140, cut: false });
    if (!result.ok) reason = result.reason;
  }
  if (!reason && result?.ok) {
    const drift = faithful(source, result.text, locale);
    if (drift) reason = faithfulCategory(drift);
    else return { source: 'model', reason: null, text: result.text };
  }
  return { source: 'policy', reason: reason ?? 'error', text: source };
}

async function main() {
  const { ar, en } = collectLines();
  const lines = [...ar, ...en];
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mowred-review-lines-'));
  const { server, url } = await serve(0);
  const requests = [];
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false, channel: 'chrome', viewport: { width: 1280, height: 720 },
  });
  try {
    context.on('request', (req) => requests.push({ url: req.url() }));
    const page = await context.newPage();
    page.setDefaultTimeout(0);
    await page.route('**/review-blank.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Line review</title>' }));
    await page.route('**/vendor/transformers.min.js', (route) => route.fulfill({ contentType: 'text/javascript', path: at('node_modules/@huggingface/transformers/dist/transformers.min.js') }));
    await page.goto(url + 'review-blank.html', { waitUntil: 'domcontentloaded' });
    const vendorDir = await page.evaluate(() => new URL('vendor/', document.baseURI).href);
    await page.evaluate(async ({ vendorDir, modelId, revision }) => {
      const cache = await caches.open('transformers-cache');
      const mainMeta = `https://huggingface.co/${modelId}/resolve/main/tokenizer_config.json`;
      if (!(await cache.match(mainMeta))) await cache.put(mainMeta, new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '2' } }));
      const T = await import(new URL('vendor/transformers.min.js', document.baseURI).href);
      T.env.allowLocalModels = false;
      T.env.allowRemoteModels = true;
      T.env.useBrowserCache = true;
      T.env.backends.onnx.wasm.wasmPaths = vendorDir;
      T.env.backends.onnx.wasm.numThreads = 1;
      T.env.backends.onnx.wasm.proxy = false;
      const wording = await import(new URL('ui/wording.mjs', document.baseURI).href);
      const tok = await T.AutoTokenizer.from_pretrained(modelId, { revision });
      const model = await T.AutoModelForCausalLM.from_pretrained(modelId, { revision, dtype: 'q4f16', device: 'webgpu' });
      const eos = new Set();
      const add = (v) => {
        if (v === null || v === undefined) return;
        if (Array.isArray(v) || (typeof v === 'object' && typeof v.length === 'number')) { for (const x of v) add(x); return; }
        eos.add(String(v));
      };
      add(tok.eos_token_id);
      add(model.generation_config?.eos_token_id);
      add(model.config?.eos_token_id);
      window.__review = { T, tok, model, eos, wording };
    }, { vendorDir, modelId: MODEL_ID, revision: REVISION });

    const review = [];
    for (let i = 0; i < lines.length; i += 1) {
      const entry = lines[i];
      const generated = await page.evaluate(async ({ locale, text }) => {
        const { tok, model, eos, wording } = window.__review;
        const messages = wording.buildLineMessages(locale, text);
        const inputs = tok.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true, enable_thinking: false });
        const inputLen = inputs.input_ids.dims.at(-1);
        const start = performance.now();
        const out = await model.generate({ ...inputs, max_new_tokens: 140, do_sample: false });
        const elapsedMs = Math.round(performance.now() - start);
        const ids = out.slice(null, [inputLen, null]).tolist()[0];
        const raw = tok.decode(ids, { skip_special_tokens: true });
        const last = ids.length ? String(ids[ids.length - 1]) : '';
        return { raw, n: ids.length, hitEos: eos.has(last), elapsedMs };
      }, { locale: entry.locale, text: entry.text });
      const outcome = outcomeFor(entry.text, generated.raw, entry.locale, generated.hitEos, generated.n);
      const alwaysVerbatim = isAlwaysVerbatim(entry.factId, entry.locale);
      const product = alwaysVerbatim
        ? { source: 'policy', reason: 'verbatim', text: entry.text }
        : outcome;
      review.push({
        locale: entry.locale,
        factId: entry.factId,
        source: entry.text,
        output: outcome.text,
        checkResult: outcome.source === 'model' ? 'kept' : outcome.reason,
        kept: outcome.source === 'model',
        changed: outcome.source === 'model' && outcome.text !== entry.text,
        alwaysVerbatim,
        productSource: product.source,
        productReason: product.reason,
        productOutput: product.text,
        modelRaw: generated.raw.trim(),
        tokens: generated.n,
        hitEos: generated.hitEos,
        ms: generated.elapsedMs,
      });
      if ((i + 1) % 50 === 0 || i + 1 === lines.length) console.log(`reviewed ${i + 1}/${lines.length}`);
    }
    validateRequests(requests);
    const summary = {
      generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      model: { id: MODEL_ID, revision: REVISION, dtype: 'q4f16' },
      counts: {
        ar: ar.length, en: en.length,
        kept: review.filter((x) => x.kept).length,
        keptChanged: review.filter((x) => x.kept && x.changed).length,
        replaced: review.filter((x) => !x.kept).length,
        alwaysVerbatim: review.filter((x) => x.alwaysVerbatim).length,
      },
      lines: review,
    };
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, stringify(summary), 'utf8');
    console.log(`review written: ${outFile}`);
    console.log(`lines ${review.length}, kept ${summary.counts.kept} (changed ${summary.counts.keptChanged}), replaced ${summary.counts.replaced}`);
  } finally {
    await context.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    for (let i = 0; i < 5; i += 1) {
      try { fs.rmSync(profileDir, { recursive: true, force: true }); break; } catch { await sleep(300); }
    }
  }
}

main().catch((error) => {
  console.error(`review-lines failed: ${error.message}`);
  process.exitCode = 1;
});
