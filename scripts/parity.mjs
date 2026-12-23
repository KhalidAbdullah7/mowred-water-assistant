// node scripts/parity.mjs
// Asks the same questions in Chromium and in Node and compares the full results.
// Uses the dev, round 1 and round 2 questions. Also reports answer time in the browser.
import { chromium } from '@playwright/test';
import { answer } from '../docs/engine/answer.mjs';
import { loadEngine, readRows } from './lib.mjs';
import { serve } from './serve.mjs';

const splits = ['dev', 'round1', 'round2'];
const inputs = splits.flatMap((s) => readRows(`eval/${s}.jsonl`)).map(({ id, query, lang }) => ({ id, query, lang }));
const engine = loadEngine();
const local = inputs.map((r) => JSON.stringify(answer(r.query, r.lang, null, engine)));

const { server, url } = await serve();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(url);
  const remote = await page.evaluate(async (rows) => {
    const mod = await import(new URL('engine/answer.mjs', document.baseURI).href);
    const [kb, config] = await Promise.all(['kb', 'config'].map((n) => fetch(`data/${n}.json`).then((r) => r.json())));
    const e = mod.createEngine(kb, config);
    mod.answer(rows[0].query, rows[0].lang, null, e);
    return rows.map((r) => { const t = performance.now(); const out = mod.answer(r.query, r.lang, null, e); return { ms: performance.now() - t, out: JSON.stringify(out) }; });
  }, inputs);
  const different = inputs.filter((r, i) => remote[i].out !== local[i]);
  const times = remote.map((r) => r.ms).sort((a, b) => a - b);
  const rank = (p) => times[Math.ceil(p * times.length) - 1].toFixed(1);
  console.log(`${splits.join(', ')}: ${inputs.length - different.length} of ${inputs.length} results identical in Chromium and Node`);
  console.log(`answer time in Chromium on this machine: p50 ${rank(0.5)} ms, p95 ${rank(0.95)} ms`);
  for (const r of different) console.log(`  different: ${r.id} ${r.query}`);
  process.exitCode = different.length ? 1 : 0;
} finally {
  await browser.close();
  server.close();
}
