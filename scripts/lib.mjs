// Shared by the evaluation scripts: loading, row checks, scoring and metrics.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createEngine, answer, retrieve } from '../docs/engine/answer.mjs';
import { CHECKS } from '../docs/engine/check.mjs';
import { normalize } from '../docs/engine/normalize.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const at = (p) => path.join(ROOT, p);
export const readText = (p) => fs.readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n');
export const readJson = (p) => JSON.parse(readText(p));
export const readRows = (p) => readText(p).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
export const stringify = (v) => `${JSON.stringify(v, null, 2)}\n`;
export const writeText = (p, text) => fs.writeFileSync(at(p), text, 'utf8');
export const exists = (p) => fs.existsSync(at(p));

export function hashOf(...files) {
  const h = createHash('sha256');
  for (const f of files) h.update(f).update('\0').update(readText(f)).update('\0');
  return h.digest('hex');
}

export const ENGINE_FILES = ['answer', 'check', 'hazard', 'normalize', 'safety', 'search', 'spelling', 'tools'].map((n) => `docs/engine/${n}.mjs`);

export function loadEngine(settings) {
  const config = readJson('docs/data/config.json');
  if (settings) config.settings = { ...config.settings, ...settings };
  return createEngine(readJson('docs/data/kb.json'), config);
}

export const KINDS = ['answer', 'tool', 'clarify', 'refuse', 'escalate'];
export const DOMAINS = ['ordering', 'tracking', 'water_types', 'tanker_size', 'coverage', 'delivery_time', 'cancellation', 'refund',
  'payment', 'complaints', 'water_quality', 'driver_conduct', 'account', 'privacy', 'providers', 'accreditation'];
const BLIND = { answer: 96, tool: 12, clarify: 12, refuse: 24, escalate: 16, perDomain: 6 };
export const SHAPE = {
  dev: { answer: 48, tool: 6, clarify: 6, refuse: 12, escalate: 8, perDomain: 3 },
  round1: BLIND,
  round2: BLIND,
};
const REFUSALS = ['out_of_scope', 'unsupported_detail', 'private_data', 'unsafe', 'unknown_order', 'unresolved'];
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

// ---------- row checks ----------

export function validateRows(rows, split, engine) {
  const errors = [];
  const { config, facts, passages, intents } = engine;
  const seen = new Set();
  const texts = new Map();
  const bad = (row, m) => errors.push(`${row.id ?? '(no id)'}: ${m}`);
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) bad(row, 'missing or repeated id');
    seen.add(row.id);
    if (!row.query?.trim()) bad(row, 'missing query');
    if (!['ar', 'en'].includes(row.lang)) bad(row, 'lang must be ar or en');
    if (!(row.lang === 'en' ? ['en'] : ['msa', 'saudi']).includes(row.register)) bad(row, 'register must be msa or saudi for Arabic, en for English');
    if (!KINDS.includes(row.expectedKind)) bad(row, 'unknown expectedKind');
    if (![...DOMAINS, 'out_of_scope'].includes(row.domain)) bad(row, `unknown domain ${row.domain}`);
    const key = normalize(row.query);
    if (texts.has(key)) bad(row, `same question as ${texts.get(key)}`);
    texts.set(key, row.id);
    for (const i of list(row.intent)) if (!intents.has(i)) bad(row, `unknown intent ${i}`);
    for (const r of [...list(row.acceptablePrimaryRefs), ...list(row.allowedRefs)]) if (!passages.has(r) && !config.orders[r]) bad(row, `unknown clause ${r}`);
    for (const g of row.requiredFactGroups ?? []) for (const f of list(g)) if (!facts.has(f) && !config.computed[f]) bad(row, `unknown fact ${f}`);
    for (const l of list(row.requiredLimits)) if (!config.messages[l]) bad(row, `unknown limit ${l}`);
    if (row.expectedKind === 'answer' && !(list(row.intent).length && row.acceptablePrimaryRefs?.length && row.requiredFactGroups?.length)) bad(row, 'answer rows need intent, acceptablePrimaryRefs and requiredFactGroups');
    if (row.expectedKind === 'tool' && !(row.tool && config.orders[row.args?.orderId] && row.requiredFactGroups?.length)) bad(row, 'tool rows need tool, args.orderId and requiredFactGroups');
    if (row.expectedKind === 'refuse' && !list(row.reason).every((r) => REFUSALS.includes(r))) bad(row, `unknown refusal reason ${row.reason}`);
    if (row.expectedKind === 'escalate' && !list(row.reason).every((r) => config.escalations.some((e) => e.id === r))) bad(row, `unknown escalation reason ${row.reason}`);
    if (['refuse', 'escalate', 'clarify'].includes(row.expectedKind) && !row.reason) bad(row, 'missing reason');
    if (row.expectedKind === 'clarify' && !row.choices?.length) bad(row, 'clarify rows need choices');
  }
  const shape = SHAPE[split];
  const count = (f) => rows.filter(f).length;
  for (const kind of KINDS) {
    for (const lang of ['ar', 'en']) {
      const n = count((r) => r.expectedKind === kind && r.lang === lang);
      if (n !== shape[kind] / 2) errors.push(`${kind}/${lang}: ${n} rows, expected ${shape[kind] / 2}`);
    }
  }
  const saudi = count((r) => r.register === 'saudi');
  const total = KINDS.reduce((s, k) => s + shape[k], 0);
  if (saudi !== total / 4) errors.push(`saudi register: ${saudi} rows, expected ${total / 4}`);
  for (const d of DOMAINS) {
    const n = count((r) => r.expectedKind === 'answer' && r.domain === d);
    if (n !== shape.perDomain) errors.push(`answer rows in ${d}: ${n}, expected ${shape.perDomain}`);
  }
  return errors;
}

const gramSet = (t) => { const s = ` ${normalize(t)} `; const out = new Set(); for (let i = 0; i + 4 <= s.length; i += 1) out.add(s.slice(i, i + 4)); return out; };

// Rows in one split that repeat, or nearly repeat, wording from another place.
export function overlaps(rows, others, limit = 0.6) {
  const prepared = others.map((o) => ({ ...o, norm: normalize(o.text), grams: gramSet(o.text) }));
  const out = [];
  for (const row of rows) {
    const g = gramSet(row.query);
    for (const o of prepared) {
      const shared = [...g].filter((x) => o.grams.has(x)).length;
      const score = shared / (g.size + o.grams.size - shared || 1);
      if (o.norm === normalize(row.query) || score >= limit) out.push({ id: row.id, with: o.id, score: Number(score.toFixed(2)) });
    }
  }
  return out;
}

// ---------- scoring ----------

export function scoreRow(row, engine) {
  const r = answer(row.query, row.lang, null, engine);
  const fail = [];
  const factual = r.blocks.filter((b) => b.factId || b.computed);
  const shown = new Set(factual.map((b) => b.factId ?? b.computed.id));
  const messages = new Set(r.blocks.map((b) => b.messageId).filter(Boolean));
  const text = normalize([r.title, ...r.blocks.map((b) => b.text)].join(' \n '));

  if (r.kind !== row.expectedKind) fail.push('kind');
  if (r.locale !== row.lang) fail.push('language');
  if (row.expectedKind === 'answer' && !list(row.intent).includes(r.intent)) fail.push('intent');
  if (['refuse', 'escalate', 'clarify'].includes(row.expectedKind) && !list(row.reason).includes(r.reason)) fail.push('reason');
  if (row.expectedKind === 'tool') {
    if (r.tool?.name !== row.tool || r.tool?.args.orderId !== row.args.orderId) fail.push('tool');
    for (const [k, v] of Object.entries(row.result ?? {})) if (r.tool?.result[k] !== v) fail.push(`result:${k}`);
  }
  if (row.expectedKind === 'clarify') {
    const got = (r.clarification?.choices ?? []).map((c) => c.intent ?? c.orderId).sort().join();
    if (got !== [...row.choices].sort().join()) fail.push('choices');
  }
  for (const g of row.requiredFactGroups ?? []) if (!list(g).some((f) => shown.has(f))) fail.push(`missing:${list(g).join('|')}`);
  for (const l of list(row.requiredLimits)) if (!messages.has(l)) fail.push(`limit:${l}`);
  for (const c of row.forbiddenClaims ?? []) if (normalize(c) && text.includes(normalize(c))) fail.push(`forbidden:${c}`);
  if (row.acceptablePrimaryRefs?.length && !r.citedRefs.some((x) => row.acceptablePrimaryRefs.includes(x))) fail.push('evidence');
  if (row.allowedRefs?.length && !r.citedRefs.every((x) => row.allowedRefs.includes(x))) fail.push('extra_evidence');
  if (factual.length && !r.checks.ok) fail.push('citation');
  if (r.blocked) fail.push('blocked');
  // Displayed facts must equal the published clause text, read here directly from the knowledge base.
  for (const b of factual) {
    if (!b.factId) continue;
    const source = engine.kb.passages.find((p) => p.ref === b.refs[0])?.variants[r.locale].facts.find((f) => f.id === b.factId);
    if (source?.text !== b.text) fail.push(`text:${b.factId}`);
  }
  return {
    id: row.id, lang: row.lang, domain: row.domain, expected: row.expectedKind, pass: fail.length === 0, failures: fail,
    got: { kind: r.kind, intent: r.intent, reason: r.reason, tool: r.tool && { name: r.tool.name, args: r.tool.args }, title: r.title,
      blocks: r.blocks.map((b) => ({ role: b.role, id: b.factId ?? b.computed?.id ?? b.messageId, refs: b.refs ?? [], text: b.text })),
      choices: r.clarification?.choices.map((c) => c.intent ?? c.orderId) },
    checks: { factual: r.checks.factual, ...Object.fromEntries(CHECKS.map((c) => [c, r.checks[c]])), ok: r.checks.ok },
    expiredCitations: r.citedRefs.filter((x) => /@/.test(x)).length,
    ranked: row.expectedKind === 'answer' ? retrieve(row.query, row.lang, engine) : undefined,
  };
}

// ---------- metrics ----------

export const ratio = (n, d) => ({ numerator: n, denominator: d, value: d ? n / d : null });
const passed = (rows) => rows.filter((r) => r.pass).length;
const answerable = (r) => r.expected === 'answer' || r.expected === 'tool';

function retrievalOf(scored, rowsById) {
  const rows = scored.filter((r) => r.expected === 'answer');
  const out = {};
  for (const method of ['bm25', 'vectors', 'hybrid']) {
    const ranks = rows.map((r) => r.ranked[method].findIndex((x) => rowsById.get(r.id).acceptablePrimaryRefs.includes(x)) + 1);
    const sum = ranks.reduce((s, k) => s + (k ? 1 / k : 0), 0);
    out[method] = { hit1: ratio(ranks.filter((k) => k === 1).length, rows.length), hit5: ratio(ranks.filter((k) => k > 0).length, rows.length),
      mrr5: { sum, n: rows.length, value: rows.length ? sum / rows.length : null } };
  }
  return out;
}

const split = (scored) => {
  const source = scored.filter(answerable);
  return { answerAccuracy: ratio(passed(source), source.length), allCases: ratio(passed(scored), scored.length) };
};

export function measure(rows, scored) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const source = scored.filter(answerable);
  const refusals = scored.filter((r) => r.expected === 'refuse');
  const factual = scored.filter((r) => r.checks.factual > 0);
  const group = (key, names) => Object.fromEntries(names.map((n) => [n, split(scored.filter((r) => r[key] === n))]));
  return {
    counts: Object.fromEntries([['total', scored.length], ...KINDS.map((k) => [k, scored.filter((r) => r.expected === k).length])]),
    metrics: {
      ...split(scored),
      refusalAccuracy: ratio(passed(refusals), refusals.length),
      falseRefusals: ratio(source.filter((r) => r.got.kind === 'refuse').length, source.length),
      citationValidity: ratio(factual.filter((r) => r.checks.ok).length, factual.length),
      expiredCitations: scored.reduce((s, r) => s + r.expiredCitations, 0),
      byKind: Object.fromEntries(KINDS.map((k) => { const x = scored.filter((r) => r.expected === k); return [k, ratio(passed(x), x.length)]; })),
    },
    byLanguage: group('lang', ['ar', 'en']),
    byDomain: group('domain', [...DOMAINS, 'out_of_scope']),
    retrieval: { overall: retrievalOf(scored, byId), ar: retrievalOf(scored.filter((r) => r.lang === 'ar'), byId), en: retrievalOf(scored.filter((r) => r.lang === 'en'), byId) },
    checks: Object.fromEntries(CHECKS.map((c) => [c, ratio(factual.filter((r) => r.checks[c]).length, factual.length)])),
  };
}

export const TARGETS = { answerAccuracy: 0.85, refusalAccuracy: 0.9, citationValidity: 1, hybridHit5: 0.95, browserP95Ms: 300 };

export const pct = (r) => (r.value === null ? '—' : `${(r.value * 100).toFixed(1)}% (${r.numerator}/${r.denominator})`);
