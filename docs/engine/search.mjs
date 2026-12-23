// Hybrid search: BM25 over words and concepts, plus sparse character TF-IDF vectors,
// fused with reciprocal rank fusion. No model is downloaded or called.
import { normalize, stem } from './normalize.mjs';

const K1 = 1.2;
const B = 0.75;
const RRF_K = 60;
const DEPTH = 20;

const CLITIC = /^(?:[وف])?(?:بال|عال|هال|كال|لل|ال|[بلعك])?/;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Math.log can differ in its last digit between browsers, so it is rounded to give every machine the same ranking.
const log = (x) => Math.round(Math.log(x) * 1e9) / 1e9;

// Lexicon entries are whole words or phrases. "*" matches the rest of a word. Arabic entries also match with attached prefixes.
// Entries are looked up by their first word, which is much faster than trying every entry on every word.
export function compileLexicon(lexicon) {
  const concepts = {};
  const byWord = new Map();
  const open = [];
  Object.entries(lexicon.concepts).forEach(([name, entry], order) => {
    concepts[name] = { weight: entry.w ?? 1, order };
    for (const lang of ['ar', 'en']) {
      for (const raw of entry[lang] ?? []) {
        // A star stays outside normalisation, which would remove it.
        const words = raw.split(' ').flatMap((w) => (w.includes('*') ? [wildcard(w)] : normalize(w).split(' '))).filter(Boolean);
        const item = { name, words, prefixes: lang === 'ar' };
        if (typeof words[0] !== 'string') open.push(item);
        else if (byWord.has(words[0])) byWord.get(words[0]).push(item);
        else byWord.set(words[0], [item]);
      }
    }
  });
  const groups = new Map();
  for (const [name, words] of Object.entries(lexicon.groups)) {
    for (const w of words) { const key = stem(normalize(w)); groups.set(key, [...(groups.get(key) ?? []), name]); }
  }
  return { concepts, byWord, open, groups, stop: new Set([...lexicon.stop.ar, ...lexicon.stop.en].map(normalize)), generic: new Set(lexicon.generic) };
}

const wildcard = (w) => new RegExp(`^${w.split('*').map((p) => escape(normalize(p))).join('\\S*')}$`);
const fits = (part, word) => word !== undefined && (typeof part === 'string' ? part === word : part.test(word));

// The word itself and the word without each prefix it may carry.
function forms(word) {
  const longest = word.match(CLITIC)[0].length;
  const out = [word];
  for (let i = 1; i <= longest && i < word.length; i += 1) if (word.slice(0, i).match(CLITIC)[0].length === i) out.push(word.slice(i));
  return out;
}

// Concepts found in a text, and which words each one covers.
export function findConcepts(normalized, lex) {
  const hits = new Map();
  const words = normalized ? normalized.split(' ') : [];
  words.forEach((word, i) => {
    const mark = (item) => {
      for (let k = 1; k < item.words.length; k += 1) if (!fits(item.words[k], words[i + k])) return;
      if (!hits.has(item.name)) hits.set(item.name, new Set());
      for (let k = 0; k < item.words.length; k += 1) hits.get(item.name).add(i + k);
    };
    const all = forms(word);
    all.forEach((form, bare) => { for (const item of lex.byWord.get(form) ?? []) if (!bare || item.prefixes) mark(item); });
    for (const item of lex.open) if (item.prefixes ? all.some((form) => item.words[0].test(form)) : item.words[0].test(word)) mark(item);
  });
  const found = new Map([...hits].sort((x, y) => lex.concepts[x[0]].order - lex.concepts[y[0]].order));
  // "Not for drinking" also contains "drinking". The longer phrase wins on the words they share.
  if (found.has('nonpotable') && found.has('potable')) {
    for (const i of found.get('nonpotable')) found.get('potable').delete(i);
    if (!found.get('potable').size) found.delete('potable');
  }
  return found;
}

export function analyze(text, lex) {
  const normalized = normalize(text);
  const words = normalized ? normalized.split(' ') : [];
  const concepts = findConcepts(normalized, lex);
  const content = [];
  words.forEach((w, i) => { if (!lex.stop.has(w)) content.push({ word: w, stem: stem(w), i }); });
  return { normalized, words, concepts, content };
}

function tokensOf(text, lex) {
  const a = analyze(text, lex);
  return [...a.content.map((c) => c.stem), ...[...a.concepts.keys()].map((c) => `#${c}`)];
}

function gramsOf(text) {
  const counts = new Map();
  for (const w of normalize(text).split(' ')) {
    const padded = ` ${w} `;
    for (let n = 3; n <= 5; n += 1) {
      for (let i = 0; i + n <= padded.length; i += 1) {
        const g = padded.slice(i, i + n);
        counts.set(g, (counts.get(g) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function unit(vec) {
  let sum = 0;
  for (const v of vec.values()) sum += v * v;
  const norm = Math.sqrt(sum) || 1;
  for (const [k, v] of vec) vec.set(k, v / norm);
  return vec;
}

export function searchableText(passage, lang) {
  const v = passage.variants[lang];
  return [v.title, v.title, ...v.aliases, ...v.facts.map((f) => f.text)].join(' . ');
}

export function buildIndex(passages, lang, lex) {
  const docs = passages.map((p) => {
    const text = searchableText(p, lang);
    const tf = new Map();
    const tokens = tokensOf(text, lex);
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { ref: p.ref, intent: p.intent, tf, length: tokens.length, grams: gramsOf(text) };
  });
  const n = docs.length;
  const df = new Map();
  const gdf = new Map();
  for (const d of docs) {
    for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    for (const g of d.grams.keys()) gdf.set(g, (gdf.get(g) ?? 0) + 1);
  }
  const idf = (g) => log((n + 1) / ((gdf.get(g) ?? 0) + 1)) + 1;
  for (const d of docs) d.vector = unit(new Map([...d.grams].map(([g, c]) => [g, c * idf(g)])));
  return { lang, docs, n, df, gdf, idf, avg: docs.reduce((s, d) => s + d.length, 0) / (n || 1) };
}

const byScore = (a, b) => b.score - a.score || (a.ref < b.ref ? -1 : 1);

export function bm25(index, query, lex) {
  const terms = [...new Set(tokensOf(query, lex))];
  return index.docs.map((d) => {
    let score = 0;
    for (const t of terms) {
      const tf = d.tf.get(t);
      if (!tf) continue;
      const df = index.df.get(t);
      const idf = log(1 + (index.n - df + 0.5) / (df + 0.5));
      score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * d.length) / index.avg));
    }
    return { ref: d.ref, intent: d.intent, score };
  }).filter((r) => r.score > 0).sort(byScore).slice(0, DEPTH);
}

export function vectors(index, query, depth = DEPTH) {
  const q = unit(new Map([...gramsOf(query)].filter(([g]) => index.gdf.has(g)).map(([g, c]) => [g, c * index.idf(g)])));
  return index.docs.map((d) => {
    let score = 0;
    for (const [g, v] of q) score += v * (d.vector.get(g) ?? 0);
    return { ref: d.ref, intent: d.intent, score };
  }).filter((r) => r.score > 0).sort(byScore).slice(0, depth);
}

export function hybrid(index, query, lex) {
  const lists = [bm25(index, query, lex), vectors(index, query)];
  const fused = new Map();
  for (const list of lists) {
    list.forEach((r, i) => {
      const row = fused.get(r.ref) ?? { ref: r.ref, intent: r.intent, score: 0 };
      row.score += 1 / (RRF_K + i + 1);
      fused.set(r.ref, row);
    });
  }
  return [...fused.values()].sort(byScore);
}

// 0.6 × cosine + 0.4 × share of the question's words the passage covers. A ranking aid, not a probability.
// Returns the best value per topic.
export function confidences(index, analysis, query) {
  const q = unit(new Map([...gramsOf(query)].map(([g, c]) => [g, c * index.idf(g)])));
  const words = analysis.content;
  const best = new Map();
  for (const doc of index.docs) {
    let cosine = 0;
    for (const [g, v] of q) cosine += v * (doc.vector.get(g) ?? 0);
    const covered = new Set();
    for (const [name, positions] of analysis.concepts) {
      if (doc.tf.has(`#${name}`)) positions.forEach((i) => covered.add(i));
    }
    let hit = 0;
    for (const w of words) if (covered.has(w.i) || doc.tf.has(w.stem)) hit += 1;
    const value = 0.6 * cosine + (words.length ? (0.4 * hit) / words.length : 0);
    if (value > (best.get(doc.intent) ?? 0)) best.set(doc.intent, value);
  }
  return best;
}

// ---------- example questions ----------
// Words, word pairs, concepts, word groups and character pieces of each example, as one sparse vector.
// Groups hold words of both languages, so an example in one language also helps a question in the other.

export function exampleFeatures(text, lex) {
  const a = analyze(text, lex);
  const f = new Map();
  const add = (key, v) => f.set(key, (f.get(key) ?? 0) + v);
  for (const [g, c] of gramsOf(text)) add(`g${g}`, 0.3 * c);
  const stems = a.content.map((c) => c.stem);
  stems.forEach((s, i) => { add(`w${s}`, 1); if (i) add(`b${stems[i - 1]} ${s}`, 0.7); });
  const groups = new Set(a.words.flatMap((w) => lex.groups.get(stem(w)) ?? []));
  for (const g of groups) add(`~${g}`, 3);
  for (const c of a.concepts.keys()) add(`#${c}`, 2 * Math.min(1, lex.concepts[c].weight));
  return f;
}

export function buildExamples(examples, lex) {
  const rows = examples.map(([route, text]) => ({ route, text, f: exampleFeatures(text, lex) }));
  const df = new Map();
  for (const r of rows) for (const k of r.f.keys()) df.set(k, (df.get(k) ?? 0) + 1);
  const idf = (k) => log((rows.length + 1) / ((df.get(k) ?? 0) + 1)) + 1;
  // For each feature, the examples that have it. A question then touches only the examples it shares something with.
  const postings = new Map([...df.keys()].map((k) => [k, { rows: [], values: [] }]));
  const weights = new Map([...df.keys()].map((k) => [k, idf(k)]));
  rows.forEach((r, i) => {
    let sum = 0;
    for (const [k, v] of r.f) sum += (v * weights.get(k)) ** 2;
    const norm = Math.sqrt(sum) || 1;
    for (const [k, v] of r.f) { const p = postings.get(k); p.rows.push(i); p.values.push((v * weights.get(k)) / norm); }
  });
  return { rows, idf, postings };
}

// Closeness of a question to each route, 0 to 1: its four nearest examples, the nearest counting most.
const NEAREST = [1, 0.8, 0.6, 0.4];
const NEAREST_SUM = NEAREST.reduce((s, w) => s + w, 0);

export function nearestExamples(index, query, lex, skip) {
  const q = unit(new Map([...exampleFeatures(query, lex)].map(([k, v]) => [k, v * index.idf(k)])));
  const best = new Map();
  const scores = new Float64Array(index.rows.length);
  for (const [k, v] of q) {
    const p = index.postings.get(k);
    if (p) for (let i = 0; i < p.rows.length; i += 1) scores[p.rows[i]] += v * p.values[i];
  }
  index.rows.forEach((r, i) => {
    if (r.text === skip) return;
    if (!best.has(r.route)) best.set(r.route, []);
    best.get(r.route).push(scores[i]);
  });
  return new Map([...best].map(([route, all]) => {
    all.sort((x, y) => y - x);
    return [route, NEAREST.reduce((s, w, i) => s + w * (all[i] ?? 0), 0) / NEAREST_SUM];
  }));
}
