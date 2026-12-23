import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { at, loadEngine, overlaps, readJson, readRows, readText, validateRows, DOMAINS } from '../scripts/lib.mjs';
import { isActive } from '../docs/engine/check.mjs';
import { numbersIn } from '../docs/engine/normalize.mjs';
import { STRINGS, arabicCount } from '../docs/ui/strings.mjs';
import { LINE_REASONS } from '../docs/ui/wording.mjs';

const kb = readJson('docs/data/kb.json');
const config = readJson('docs/data/config.json');
const engine = loadEngine();
// SHA-256 of the round 2 questions and results. They change only if someone edits the frozen files.
const FROZEN = ['c42fea40c8b554a1cd2f53e2213720ec399b377050c3eef6072313fd9307fa82', '7ecbf1691bb00243d70fd98f99642a9bb2b464bf02c302e3131ef49c8d8cb671'];

test('every clause is current, bilingual and reachable from a topic', () => {
  const covered = new Set(readJson('content/intents.json').intents.flatMap((i) => i.covers));
  for (const p of kb.passages) {
    assert.ok(isActive(p, config.snapshotDate), p.ref);
    for (const l of ['ar', 'en']) {
      assert.ok(p.variants[l].title && p.variants[l].facts.every((f) => f.text), `${p.ref} ${l}`);
      assert.ok(!p.variants[l].facts.some((f) => /[{}]/.test(f.text)), `${p.ref} has an unfilled value`);
    }
    assert.deepEqual(p.variants.ar.facts.map((f) => f.id), p.variants.en.facts.map((f) => f.id));
    assert.ok(covered.has(p.ref), `${p.ref} has no topic`);
  }
  assert.equal(kb.policies.flatMap((p) => p.clauses).length, kb.passages.length);
});

test('the figures in both languages agree', () => {
  // Times are written with am and pm in English and with words in Arabic, so only the figures are compared.
  for (const p of kb.passages) p.variants.ar.facts.forEach((f, i) => assert.deepEqual([...numbersIn(f.text)].sort(), [...numbersIn(p.variants.en.facts[i].text)].sort(), f.id));
});

test('expired clauses are not published', () => {
  const published = readText('docs/data/kb.json');
  for (const e of readJson('content/expired.json').passages) {
    assert.ok(e.supersededBy && e.validTo <= config.snapshotDate);
    assert.ok(!published.includes(e.ar) && !published.includes(e.en), e.ref);
  }
});

test('every domain has topics, and every topic has examples', () => {
  assert.deepEqual([...new Set(config.intents.map((i) => i.domain))].sort(), [...DOMAINS].sort());
  const routes = new Set(config.examples.map(([r]) => r));
  for (const i of config.intents) assert.ok(routes.has(`answer:${i.id}`), i.id);
});

test('interface text has the same keys in both languages', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}:${typeof v}`]));
  assert.deepEqual(keys(STRINGS.ar).sort(), keys(STRINGS.en).sort());
  for (const d of [...DOMAINS, 'out_of_scope']) assert.ok(STRINGS.ar.domains[d] && STRINGS.en.domains[d]);
});

test('the about message describes the optional local wording model and no longer denies one', () => {
  const about = config.messages.gap_about_assistant;
  assert.match(about.en, /optional local model/i);
  assert.match(about.en, /lightly edit the wording/);
  assert.match(about.ar, /نموذج محلي اختياري/);
  assert.match(about.ar, /يعدّل الصياغة/);
  assert.doesNotMatch(about.en, /without a language model|no language model/i);
  assert.doesNotMatch(about.ar, /دون نموذج لغوي/);
});

test('Arabic counts agree with the noun', () => {
  assert.match(STRINGS.ar.accuracyBody(108), /^من 108 أسئلة،/);
  assert.match(STRINGS.ar.accuracyLink('80%', 96), /96 سؤالًا$/);
  const words = { one: 'a', two: 'b', few: 'few', many: 'many', hundred: 'hundred' };
  assert.deepEqual([1, 2, 3, 10, 11, 99, 100, 101, 108, 111].map((n) => arabicCount(n, words)), ['a', 'b', '3 few', '10 few', '11 many', '99 many', '100 hundred', '101 hundred', '108 few', '111 many']);
});

test('the first blind round is kept as it was scored', () => {
  const first = readJson('eval/round1-results.json');
  assert.deepEqual([first.runs.length, first.runs[0].answerAccuracy.numerator, first.runs[0].answerAccuracy.denominator], [1, 78, 108]);
  // The questions still match the hash stored with that run, which was taken under the old file name.
  assert.equal(createHash('sha256').update('eval/test.jsonl').update('\0').update(readText('eval/round1.jsonl')).update('\0').digest('hex'), first.runs[0].hashes.test);
  assert.deepEqual(readJson('docs/data/scorecard.json').history, [{ round: 1, answerAccuracy: first.runs[0].answerAccuracy }]);
});

test('the second blind round is frozen, and the scorecard shows its first run', () => {
  const sha = (file) => createHash('sha256').update(readText(file)).digest('hex');
  assert.deepEqual([sha('eval/round2.jsonl'), sha('eval/round2-results.json')], FROZEN);
  const round2 = readJson('eval/round2-results.json');
  // The current questions match the hash of run 2, taken under the old file name.
  const hash = (text) => createHash('sha256').update('eval/test.jsonl').update('\0').update(text).update('\0').digest('hex');
  const now = readText('eval/round2.jsonl');
  assert.equal(hash(now), round2.runs[1].hashes.test);
  assert.equal(round2.correction.id, 'test-160');
  assert.deepEqual(['engine', 'kb', 'config'].map((k) => round2.runs[0].hashes[k] === round2.runs[1].hashes[k]), [true, true, true]);
  const card = readJson('docs/data/scorecard.json');
  const pair = (r) => [r.numerator, r.denominator];
  assert.deepEqual([pair(card.metrics.answerAccuracy), pair(card.metrics.allCases), pair(card.metrics.refusalAccuracy)], [[90, 108], [133, 160], [19, 24]]);
  assert.deepEqual(card.metrics.answerAccuracy, round2.runs[0].answerAccuracy);
  assert.deepEqual([pair(card.correction.before), pair(card.correction.after)], [[133, 160], [134, 160]]);
  assert.deepEqual([card.split, card.commit, card.changedSince, card.counts.total], ['round2', round2.commit, true, 160]);
  assert.deepEqual(card.seen.map((s) => s.round), [1, 2]);
});

test('public files hold no links, emails or phone numbers', () => {
  const walk = (dir) => fs.readdirSync(at(dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(`${dir}/${f.name}`) : [`${dir}/${f.name}`]));
  // The vendored library and its licences are verified separately against the pinned manifest below.
  const allowedByFile = {
    'docs/ui/model-worker.mjs': [
      'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js',
      'https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/resolve/65693412fd6c53fe9bddcebf5e0a99fa08f2a870/',
      'https://huggingface.co',
    ],
    'docs/ui/app.mjs': [
      'https://huggingface.co/onnx-community/LFM3-1.7B-ONNX/blob/65693412fd6c53fe9bddcebf5e0a99fa08f2a870/LICENSE',
    ],
  };
  for (const file of [...walk('docs'), ...walk('content')]) {
    if (file.startsWith('docs/vendor/') || file === 'docs/fonts/LICENSE-alexandria.txt') continue;
    let text = readText(file).replaceAll('http://www.w3.org/2000/svg', '');
    for (const literal of allowedByFile[file] ?? []) text = text.replaceAll(literal, '');
    assert.ok(!/https?:\/\//.test(text), `${file} has a link`);
    assert.ok(!/[\w.]+@[\w-]+\.[a-z]{2,}/i.test(text), `${file} has an email address`);
    if (!file.endsWith('examples.tsv')) assert.ok(!/(?:\+966|\b05\d{8}\b|\b9200\d{5}\b)/.test(text), `${file} has a phone number`);
  }
});

test('vendored files match the pinned manifest with no extras', () => {
  const manifest = readJson('docs/vendor/manifest.json');
  assert.equal(manifest.schemaVersion, 1);
  assert.deepEqual(manifest.model, {
    id: 'onnx-community/LFM3-1.7B-ONNX', revision: '65693412fd6c53fe9bddcebf5e0a99fa08f2a870', dtype: 'q4f16',
    license: 'LFM Open License v1.0 (see the pinned model card)',
  });
  assert.equal(manifest.runtime.transformers, '4.3.2');
  assert.equal(manifest.runtime.onnxruntimeWeb, '1.31.0-dev.20260914-8d85527a0');
  assert.equal(manifest.runtime.bundle, 'transformers.min.js');
  // The library is downloaded, so its address and hash must agree everywhere and match the locked package.
  const library = readText('docs/ui/model-worker.mjs');
  assert.equal(manifest.library.url, 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js');
  assert.ok(library.includes(`'${manifest.library.url}'`) && library.includes(`'${manifest.library.sha256}'`));
  const installed = fs.readFileSync(at('node_modules/@huggingface/transformers/dist/transformers.min.js'));
  assert.equal(createHash('sha256').update(installed).digest('hex'), manifest.library.sha256);
  assert.equal(manifest.runtime.wasmRuntime, 'ort-wasm-simd-threaded.asyncify.mjs');
  assert.equal(manifest.runtime.wasmBinary, 'ort-wasm-simd-threaded.asyncify.wasm');
  assert.equal(manifest.maxFileBytes, 50_000_000);
  // Exact package pins and lockfile entries for the library and its resolved ONNX runtime.
  assert.equal(readJson('package.json').dependencies['@huggingface/transformers'], '4.3.2');
  const lock = readJson('package-lock.json');
  assert.equal(lock.packages['node_modules/@huggingface/transformers'].version, '4.3.2');
  assert.equal(lock.packages['node_modules/onnxruntime-web'].version, '1.31.0-dev.20260914-8d85527a0');
  assert.equal(lock.packages['node_modules/@huggingface/transformers'].dependencies['onnxruntime-web'], '1.31.0-dev.20260914-8d85527a0');
  // Required software credits and licence texts.
  const names = manifest.notices.map((n) => n.name);
  for (const name of ['@huggingface/transformers', 'onnxruntime-web']) assert.ok(names.includes(name), name);
  assert.ok(manifest.files.some((f) => f.path === 'LICENSE-transformers.txt' && f.package === '@huggingface/transformers'));
  assert.ok(manifest.files.some((f) => f.path === 'LICENSE-onnxruntime.txt' && f.package === 'onnxruntime-web'));
  // Exact file set, size cap and hashes. No source maps, Node binaries or unknown files.
  const actual = fs.readdirSync(at('docs/vendor')).sort();
  assert.deepEqual(actual, [...manifest.files.map((f) => f.path), 'manifest.json'].sort());
  for (const entry of manifest.files) {
    assert.ok(/^[A-Za-z0-9._-]+$/.test(entry.path), entry.path);
    assert.ok(!/\.map$|\.node$|\.exe$|\.dll$/i.test(entry.path), entry.path);
    const bytes = fs.readFileSync(at(`docs/vendor/${entry.path}`));
    assert.ok(bytes.length < 50_000_000, `${entry.path} is too large`);
    assert.equal(bytes.length, entry.bytes, entry.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.path);
  }
  const worker = readText('docs/ui/model-worker.mjs');
  assert.ok(worker.includes('65693412fd6c53fe9bddcebf5e0a99fa08f2a870'));
  assert.ok(worker.includes('onnx-community/LFM3-1.7B-ONNX'));
  assert.ok(worker.includes('q4f16'));
  assert.ok(worker.includes('webgpu'));
});

test('wording measurements are pending or a complete measured aggregate', () => {
  const w = readJson('docs/data/wording.json');
  assert.ok(['pending', 'measured'].includes(w.status));
  if (w.status === 'pending') {
    assert.deepEqual(w, { status: 'pending' });
    return;
  }
  assert.equal(w.schemaVersion, 2);
  assert.equal(w.status, 'measured');
  assert.match(w.measuredAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.match(w.commit, /^[0-9a-f]{7,40}$/);
  assert.equal(w.model.id, 'onnx-community/LFM3-1.7B-ONNX');
  assert.equal(w.model.revision, '65693412fd6c53fe9bddcebf5e0a99fa08f2a870');
  assert.equal(w.model.dtype, 'q4f16');
  assert.equal(w.dataset.name, 'eval/dev.jsonl');
  assert.equal(w.dataset.seen, true);
  assert.equal(w.dataset.structuralChecksOnly, true);
  assert.ok(w.counts.eligible > 0 && w.counts.bypass >= 0 && w.counts.total === w.counts.eligible + w.counts.bypass);
  const l = w.lines;
  assert.ok(l.selected > 0 && l.sent > 0);
  assert.ok(Number.isInteger(l.computed ?? 0) && (l.computed ?? 0) >= 0);
  assert.equal(l.selected, l.sent + l.verbatim + (l.computed ?? 0));
  assert.equal(l.sent, l.model + l.replaced);
  assert.equal(l.policy, l.replaced + l.verbatim);
  assert.ok(l.modelChanged <= l.model);
  for (const reason of LINE_REASONS) {
    assert.ok(Number.isInteger(w.reasons[reason]) && w.reasons[reason] >= 0, reason);
  }
  const reasonTotal = Object.values(w.reasons).reduce((a, b) => a + b, 0);
  assert.equal(reasonTotal, l.policy);
  assert.equal(w.reasons.verbatim, l.verbatim);
  assert.equal(l.replaced, reasonTotal - l.verbatim);
  assert.equal(w.checkPassRate.numerator, l.model);
  assert.equal(w.checkPassRate.denominator, l.sent);
  assert.ok(Math.abs(w.checkPassRate.value - l.model / l.sent) < 1e-12);
  for (const key of ['firstTokenMs', 'tokensPerSecond', 'fullAnswerMs']) {
    assert.ok(w[key].n >= 0);
    assert.ok(w[key].median === null || typeof w[key].median === 'number');
    if (w[key].n === 0) assert.equal(w[key].median, null);
  }
  // Only aggregates are published; per-case questions, prompts and outputs stay local.
  const text = readText('docs/data/wording.json');
  for (const key of ['"cases"', '"rows"', '"query"', '"prompt"', '"output"', '"text"', '"accuracy"']) assert.ok(!text.includes(key), `${key} in wording.json`);
});

test('question sets are well formed and do not share wording', () => {
  const dev = readRows('eval/dev.jsonl');
  assert.deepEqual(validateRows(dev, 'dev', engine), []);
  const examples = config.examples.map(([r, text]) => ({ id: r, text }));
  const [round1, round2] = ['round1', 'round2'].map((s) => readRows(`eval/${s}.jsonl`));
  assert.deepEqual(validateRows(round1, 'round1', engine), []);
  assert.deepEqual(validateRows(round2, 'round2', engine), []);
  assert.deepEqual(overlaps([...dev, ...round1, ...round2], examples), []);
  assert.deepEqual(overlaps(round2, [...dev, ...round1].map((r) => ({ id: r.id, text: r.query }))), []);
});

test('the rulebook does not contradict itself, the orders or the policies', () => {
  const rules = readJson('content/rulebook.json').rules;
  const v = Object.fromEntries(Object.entries(rules).map(([k, r]) => [k, r.value]));
  // The stored value and both wordings of each rule show the same figure. Clock times are written differently in each.
  for (const [k, r] of Object.entries(rules)) {
    if (typeof r.value !== 'number') continue;
    for (const l of ['ar', 'en']) assert.ok(numbersIn(r[l]).map((n) => Number(String(n).replace(/[%,]/g, ''))).includes(r.value), `${k} ${l}: ${r[l]}`);
  }
  // Every rule is used by a clause, and no figure is typed into a clause by hand.
  const source = fs.readdirSync(at('content/policies')).map((f) => readText(`content/policies/${f}`)).join('\n');
  for (const k of Object.keys(rules)) assert.ok(source.includes(`{${k}}`), `${k} is not used in any clause`);
  // Larger tankers cost more in total and less per ton, and drinking water costs most.
  const sizes = ['small', 'medium', 'large'];
  for (const type of ['potable', 'nonpotable', 'treated']) {
    const prices = sizes.map((s) => v[`price_${type}_${s}`]);
    const perTon = sizes.map((s, i) => prices[i] / v[`size_${s}`]);
    assert.ok(prices[0] < prices[1] && prices[1] < prices[2] && perTon[0] > perTon[1] && perTon[1] > perTon[2], type);
  }
  for (const s of sizes) assert.ok(v[`price_potable_${s}`] > v[`price_nonpotable_${s}`] && v[`price_nonpotable_${s}`] > v[`price_treated_${s}`], s);
  // Limits that depend on each other.
  assert.ok(v.delivery_start < v.delivery_end);
  assert.ok(v.comp_delay_hours > v.on_demand_hours && v.comp_delay_hours > v.slot_hours);
  assert.ok(v.complaint_reply_hours < v.complaint_close_days * 24 && v.wallet_refund_hours < v.card_refund_days * 24);
  assert.ok(v.privacy_reply_days < v.privacy_done_days && v.account_delete_days <= v.privacy_done_days);
  assert.ok(v.late_cancel_fee < Math.min(...sizes.map((s) => v[`price_treated_${s}`])));
  // Sample orders follow the rules.
  const orders = config.orders;
  assert.ok(orders.A39.delayHours >= v.comp_delay_hours && orders.A22.delayHours < v.comp_delay_hours && orders.A24.delayHours === 0);
  for (const o of Object.values(orders)) assert.ok(v[`price_${o.waterType}_${o.size}`] && o.driver.rating >= v.min_rating);
});

test('no clause gives a figure that differs from the rule behind it', () => {
  const rules = readJson('content/rulebook.json').rules;
  let checked = 0;
  for (const f of fs.readdirSync(at('content/policies'))) {
    const text = readText(`content/policies/${f}`);
    for (const [, id, , ar, en] of text.matchAll(/\["(\w)", "(\w)", "((?:[^"\\]|\\.)*)", "((?:[^"\\]|\\.)*)"/g)) {
      const names = (t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      assert.deepEqual(names(ar), names(en), `${f} ${id}`);
      const fill = (t, l) => t.replace(/\{(\w+)\}/g, (_, k) => rules[k][l]);
      for (const [t, l] of [[ar, 'ar'], [en, 'en']]) {
        const out = JSON.parse(`"${fill(t, l)}"`);
        assert.ok(kb.passages.some((p) => p.variants[l].facts.some((x) => x.text === out)), `${f}: ${out}`);
      }
      checked += 1;
    }
  }
  assert.equal(checked, kb.passages.reduce((n, p) => n + p.variants.ar.facts.length, 0));
});
