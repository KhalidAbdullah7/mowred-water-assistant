// Pure helpers for the optional wording model: selection, line prompt, stream guard, faithful check and metrics.
// Nothing here touches the DOM, the network or storage, so the same rules run in tests and in the worker.
import { hasContact } from '../engine/safety.mjs';

export const MAX_LINES = 3;
export const MAX_CODE_POINTS = 500;
export const DISPLAY_WORDS_PER_SECOND = 18;
export const CLOSING_THINK = '</think>';
export const REJECTION_REASONS = ['number', 'script', 'contact', 'markup', 'length', 'empty', 'truncated', 'word'];
export const LINE_REASONS = ['verbatim', 'word', 'logic', 'sentences', 'new', 'missing', 'number', 'script', 'contact', 'markup', 'length', 'empty', 'truncated', 'error'];

// Computed lines have no factId: order status, prices, delays. They are never sent to the model.
export function isComputedLine(line) {
  return Boolean(line && (line.computed || !line.factId));
}

// ---------- selection ----------

// The model only sees verified factual lines from answer and tool replies. Anything else is bypassed.
// If every selected line is computed or always-verbatim, there is no wording block to show.
export function selectWording(result) {
  if (!result || !['answer', 'tool'].includes(result.kind) || result.blocked) return null;
  if (!result.checks || !result.checks.ok || !(result.checks.factual > 0)) return null;
  const factual = (result.blocks ?? []).filter((b) => b.factId || b.computed);
  const selected = factual.slice(0, MAX_LINES);
  const rows = result.checks.rows ?? [];
  const lines = [];
  const refs = [];
  const seen = new Set();
  for (let i = 0; i < selected.length; i += 1) {
    const b = selected[i];
    if (!rows[i]?.ok) return null;
    if (typeof b.text !== 'string' || !b.text.trim()) return null;
    if (!Array.isArray(b.refs) || !b.refs.length) return null;
    const lineRefs = [];
    const lineSeen = new Set();
    for (const ref of b.refs) {
      const at = (result.citedRefs ?? []).indexOf(ref);
      const entry = { ref, source: at >= 0 ? at + 1 : 0 };
      if (!lineSeen.has(ref)) { lineSeen.add(ref); lineRefs.push(entry); }
      if (seen.has(ref)) continue;
      seen.add(ref);
      refs.push(entry);
    }
    lines.push({
      index: i, text: b.text, factId: b.factId ?? null, computed: !b.factId,
      id: b.factId ?? b.computed?.id ?? null, refs: lineRefs,
    });
  }
  if (!lines.length) return null;
  if (!lines.some((line) => line.factId && !isAlwaysVerbatim(line.factId, result.locale))) return null;
  return { locale: result.locale, question: cleanQuestion(result.echo || result.title || ''), lines, refs };
}

// Clauses held verbatim without calling the model, by fact id and locale.
// ORD-3e is the line whose model output said "الزيارة المتعذرة برسومها"; the rest were added after all-lines review.
const ALWAYS_VERBATIM = {
  ar: new Set(['ACC-1c', 'ACC-2c', 'CAN-6c', 'COM-4b', 'COM-6a', 'DRV-5a', 'ORD-3e', 'PRO-12a']),
  en: new Set(['PRO-9c', 'WAT-1b', 'WAT-2a', 'WAT-5a']),
};

export function isAlwaysVerbatim(factId, locale) {
  return Boolean(factId && ALWAYS_VERBATIM[locale]?.has(factId));
}

export function cleanQuestion(text) {
  return String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

// ---------- prompt: one bare policy line, no customer question ----------

const LINE_SYSTEM = {
  ar: 'عدّل الجملة تعديلًا خفيفًا لتصبح أسهل على العميل. أبقِ أغلب كلماتها كما هي، وأبقِ كل رقم وشرط ونفي وكل نص بين «». لا تضف معلومة.',
  en: 'Make a light edit so the sentence reads more easily for a customer. Keep most of its words as they are. Keep every figure, condition, “not” and quoted label. Add no information.',
};

const LINE_EXAMPLES = {
  ar: [
    ['تكلفة الزيارة 40 ريالًا، وتسقط إذا حجزتها قبل 6 أيام أو أكثر.', 'تكلفة الزيارة 40 ريالًا، وتسقط عنك إذا حجزتها قبل 6 أيام أو أكثر.'],
    ['لا يدخل الزائر دون بطاقة، ولا تُسلَّم البطاقة لغير صاحبها.', 'لا يدخل الزائر من دون بطاقة، ولا تُسلَّم البطاقة إلا لصاحبها.'],
    ['من صفحة الحجز اختر «تغيير الموعد»، ثم اليوم الجديد وأكّد.', 'افتح صفحة الحجز واختر «تغيير الموعد»، ثم حدد اليوم الجديد وأكّد.'],
  ],
  en: [
    ['A visit costs SAR 40, and the fee is waived if you book 6 days ahead or more.', 'A visit costs SAR 40, and the fee is waived for you if you book 6 days ahead or more.'],
    ['No visitor enters without a card, and the card is given only to its owner.', 'No visitor can enter without a card, and the card is only given to its owner.'],
    ['On the booking page choose “Change date”, then the new day, and confirm.', 'On the booking page, choose “Change date”, then the new day, and confirm.'],
  ],
};

export function buildLineMessages(locale, line) {
  const lang = locale === 'ar' ? 'ar' : 'en';
  const pairs = LINE_EXAMPLES[lang].flatMap(([input, output]) => [
    { role: 'user', content: input },
    { role: 'assistant', content: output },
  ]);
  return [{ role: 'system', content: LINE_SYSTEM[lang] }, ...pairs, { role: 'user', content: String(line ?? '') }];
}

// ---------- faithful word check (ported readably from the experiment's check.mjs) ----------

function stripForWords(text) {
  return String(text ?? '').toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[’]/g, "'")
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/(^|\s)و\s+(?=\d)/g, '$1و');
}

function wordTokens(text) {
  return stripForWords(text).match(/[\p{L}\p{N}][\p{L}\p{N}'.:-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? [];
}

const AR_LOGIC = new Set(['لا', 'لن', 'لم', 'ليس', 'ليست', 'ولا', 'فلا', 'دون', 'غير', 'الا', 'اذا', 'واذا', 'قبل', 'بعد', 'حتي', 'خلال', 'او', 'فقط', 'اقل', 'اكثر', 'بين']);
const AR_FREE = new Set('هي هو ثم ايضا في من الي علي عن ان بان التي الذي هذا هذه ذلك لذا لذلك فان مع يمكنك كما وهي وهو منك لك عليك بها فيها بعدها به له لها فيه تكون يكون ما عند ولهذا انه انها وهذه وبعدها'.split(' '));
const EN_LOGIC = new Set('not no never without cannot only if unless before after until within from or least more less except'.split(' '));
const EN_FREE = new Set("a an the of to in on at for and with you your we our it its is are was be been will can may this that these those there then by as so when have has do does us they their them who which also get into out up any all too must should please while once been's".split(' '));

function arStem(word) {
  let w = word.replace(/^[وف](?=\p{L}{3})/u, '').replace(/^(?:بال|كال|لل|ال)(?=\p{L}{2})/u, '').replace(/^[بل](?=\p{L}{4})/u, '');
  return w.replace(/(?:ها|هم|ه|ا|ك)$/u, '');
}
const enStem = (word) => word.replace(/'s$/, '').replace(/(?:ing|ed|es|s|e)$/, '');
const negEn = (text) => String(text).replace(/cannot|can't/g, 'can not').replace(/n't\b/g, ' not').replace(/\bwithout\b/g, 'not').replace(/\bno\b/g, 'not');

function contentStems(text, locale) {
  const ar = locale === 'ar';
  const L = ar ? AR_LOGIC : EN_LOGIC;
  const F = ar ? AR_FREE : EN_FREE;
  const stem = ar ? arStem : enStem;
  const ws = wordTokens(ar ? text : negEn(stripForWords(text)));
  return ws.filter((w) => !F.has(w) && !L.has(w) && !L.has(w.replace(/^[وف]/, ''))).map(stem);
}

function logicTokens(text, locale) {
  const ar = locale === 'ar';
  const L = ar ? AR_LOGIC : EN_LOGIC;
  const ws = wordTokens(ar ? String(text ?? '') : negEn(stripForWords(text)));
  return ws
    .map((w) => (ar ? w.replace(/^[وف](?=\p{L}{2})/u, '') : w))
    .map((w) => w.replace(/[.,:]+$/, ''))
    .filter((w) => L.has(w) || /^[a-z]?-?\d/.test(w));
}

// Returns '' when the edit keeps the logic words in order, adds no sentence, and has the same content words.
// Otherwise returns 'logic', 'sentences', 'new:<words>' or 'missing:<words>'.
export function faithful(source, output, locale) {
  const src = String(source ?? '');
  const out = String(output ?? '');
  if (logicTokens(src, locale).join(' ') !== logicTokens(out, locale).join(' ')) return 'logic';
  const sentences = (text) => (text.match(/[.!?؟](?=\s|$)/g) ?? []).length;
  if (sentences(out) > sentences(src)) return 'sentences';
  const A = contentStems(src, locale);
  const B = contentStems(out, locale);
  const setA = new Set(A);
  const setB = new Set(B);
  const added = [...setB].filter((w) => !setA.has(w));
  const missing = [...setA].filter((w) => !setB.has(w));
  if (added.length) return `new:${added.join(',')}`;
  if (missing.length) return `missing:${missing.join(',')}`;
  return '';
}

export function faithfulCategory(reason) {
  if (!reason) return null;
  if (reason.startsWith('new:')) return 'new';
  if (reason.startsWith('missing:')) return 'missing';
  return reason;
}

// ---------- numbers, scripts and contacts ----------

const DIGIT_MAP = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

export function normalizeNumerics(text) {
  return String(text ?? '')
    .replace(/[٠-٩۰-۹]/g, (d) => DIGIT_MAP[d])
    .replace(/\u066B/g, '.').replace(/\u066C/g, ',').replace(/\u066A/g, '%')
    .replace(/\u2212/g, '-');
}

const ID_RE = /(?<![\p{L}\p{N}])([A-Za-z]-?\d+)(?![\p{L}\p{N}])/gu;
const FRACTION_RE = /(?<![0-9])[0-9]+\s*\/\s*[0-9]+/;
const PHONE_RE = /\+?\d(?:[\s()./-]*\d){6,}/;

// A single letter (optionally hyphenated) followed by digits is an atomic ID, such as A24, D-03 or T-105.
export function extractLineInfo(lines) {
  const ids = new Set();
  const numbers = new Set();
  for (const line of lines) {
    const norm = normalizeNumerics(line);
    for (const m of norm.matchAll(ID_RE)) ids.add(m[1]);
  }
  for (const line of lines) {
    const norm = normalizeNumerics(line);
    const split = maskIds(norm, ids);
    if (split.error) continue;
    const scanned = scanNumbers(split.masked);
    if (!scanned.error) for (const t of scanned.tokens) numbers.add(t.canonical);
  }
  return { ids, numbers };
}

function maskIds(text, allowed) {
  let masked = '';
  let last = 0;
  const ids = [];
  for (const m of text.matchAll(ID_RE)) {
    const token = m[1];
    if (!allowed.has(token)) return { error: 'number' };
    masked += text.slice(last, m.index) + ' '.repeat(m[0].length);
    last = m.index + m[0].length;
    ids.push(token);
  }
  masked += text.slice(last);
  return { masked, ids };
}

// Reads every numeric chain greedily. Anything that is not a clean signed number, grouped thousand,
// decimal, time or percent is a malformed chain.
function scanNumbers(text) {
  for (const ch of text) {
    if (/\p{Nd}/u.test(ch) && !/[0-9]/.test(ch)) return { error: 'number' };
  }
  if (/\p{No}/u.test(text) || /\u2044/.test(text) || FRACTION_RE.test(text)) return { error: 'number' };
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : '';
    const signed = (ch === '+' || ch === '-') && /[0-9]/.test(text[i + 1] ?? '') && !/[\p{L}\p{N}]/u.test(prev);
    if (!/[0-9]/.test(ch) && !signed) { i += 1; continue; }
    let j = i + (signed ? 1 : 0);
    while (j < text.length) {
      const c = text[j];
      if (/[0-9]/.test(c)) { j += 1; continue; }
      if (c === '.' || c === ',' || c === ':') {
        let k = j;
        while (k < text.length && (text[k] === '.' || text[k] === ',' || text[k] === ':')) k += 1;
        if (k < text.length && /[0-9]/.test(text[k])) { j = k; continue; }
        break;
      }
      if (c === '%') { j += 1; continue; }
      break;
    }
    let end = j;
    let k = end;
    while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k += 1;
    if (text[k] === '%') {
      let m = k;
      while (m < text.length && text[m] === '%') m += 1;
      end = m;
    }
    const raw = text.slice(i, end);
    const compact = raw.replace(/[ \t]+/g, '');
    const match = compact.match(/^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?((?::\d{2}){1,2})?(%?)$/);
    if (!match) return { error: 'number' };
    const canonical = `${match[1]}${match[2].replaceAll(',', '')}${match[3] ?? ''}${match[4] ?? ''}${match[5] ?? ''}`;
    tokens.push({ raw, canonical });
    i = end;
  }
  return { tokens };
}

function hasUnsupportedDigits(text) {
  for (const ch of text) if (/\p{Nd}/u.test(ch) && !/[0-9]/.test(ch)) return true;
  return false;
}

const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u206F\uFEFF\uFFFD]/u;
const MARKUP_CHARS = /[<>*\u0060]/;
const URL_SCHEME = /[a-z][a-z0-9+.-]*:\/\//i;
const WWW = /(?:^|[^a-z0-9])www\./i;
const DOTTED_DOMAIN = /(?:^|[^\p{L}\p{N}])(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}(?=$|[^\p{L}\p{N}])/u;
const TARGET_SCRIPT = { ar: /\p{Script=Arabic}/u, en: /\p{Script=Latin}/u };

// The hub may redirect model files to a regional CDN under .hf.co or .huggingface.co.
// Keep the leading dot so hosts like evilhf.co are refused.
export function allowedModelHost(host) {
  const value = String(host ?? '').toLowerCase();
  return value === 'huggingface.co' || value.endsWith('.hf.co') || value.endsWith('.huggingface.co');
}

// Progress events from the library: cached files never say "Downloading", and finishing an ONNX
// file means downloads are over and model preparation is starting.
export function loadEventPhase(event, cached = false) {
  if (cached) return 'initialize';
  if (event?.status === 'done' && typeof event.file === 'string' && (event.file.startsWith('onnx/') || event.file.endsWith('.onnx') || event.file.endsWith('.onnx_data'))) return 'initialize';
  return 'download';
}

function checkText(raw, locale, info, { final, truncated, checkWords = false }) {
  const length = Array.from(raw).length;
  if (length > MAX_CODE_POINTS) return { ok: false, reason: 'length' };
  if (FORBIDDEN.test(raw)) return { ok: false, reason: 'markup' };
  if (MARKUP_CHARS.test(raw)) return { ok: false, reason: 'markup' };
  const norm = normalizeNumerics(raw);
  if (hasUnsupportedDigits(norm)) return { ok: false, reason: 'number' };
  if (URL_SCHEME.test(norm) || WWW.test(norm) || DOTTED_DOMAIN.test(norm) || norm.includes('@') || PHONE_RE.test(norm) || hasContact(norm)) {
    return { ok: false, reason: 'contact' };
  }
  const split = maskIds(norm, info.ids);
  if (split.error) return { ok: false, reason: 'number' };
  const scanned = scanNumbers(split.masked);
  if (scanned.error) return { ok: false, reason: 'number' };
  for (const token of scanned.tokens) {
    if (!info.numbers.has(token.canonical)) return { ok: false, reason: 'number' };
  }
  const target = TARGET_SCRIPT[locale];
  let targetLetters = 0;
  for (const ch of split.masked) {
    if (ch === '\u0640') continue; // tatweel is decorative and has no script
    if (!/\p{L}/u.test(ch)) continue;
    if (!target.test(ch)) return { ok: false, reason: 'script' };
    targetLetters += 1;
  }
  if (checkWords) {
    for (const stem of new Set(contentStems(raw, locale))) {
      if (!info.sourceStems?.has(stem)) return { ok: false, reason: 'word' };
    }
  }
  if (final) {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: false, reason: 'empty' };
    if (truncated) return { ok: false, reason: 'truncated' };
    if (!targetLetters) return { ok: false, reason: 'script' };
    if (!/[.!?؟]["'”’»)\]}]*$/.test(trimmed)) return { ok: false, reason: 'truncated' };
  }
  return { ok: true, count: scanned.tokens.length, ids: split.ids.length };
}

// ---------- streaming guard ----------

const NUMERIC_HOLD = /[0-9\u0660-\u0669\u06F0-\u06F9\u066B\u066C\u066A.,:%+\-\u2212/\s]/;
const HAS_DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const OPENING_BRACKETS = '([{«“‘‹〈《「『【〔（［｛';
const AR_CONJUNCTIONS = new Set(['و', 'ف']);

// The word check joins a standalone و to a following number. While streaming, hold that
// conjunction back so a prefix ending in "و " is not treated as a foreign word.
function holdConjunction(text, at) {
  let j = at;
  while (j > 0 && /\s/.test(text[j - 1])) j -= 1;
  if (j === 0 || !AR_CONJUNCTIONS.has(text[j - 1])) return at;
  if (j > 1 && !/\s/.test(text[j - 2])) return at;
  return j - 1;
}

function holdStart(text) {
  if (!text) return 0;
  if (!/\s$/.test(text)) {
    let t = text.length;
    while (t > 0 && !/\s/.test(text[t - 1])) t -= 1;
    const trailing = text.slice(t);
    let numericish = true;
    for (const ch of trailing) if (!NUMERIC_HOLD.test(ch)) { numericish = false; break; }
    if (!numericish) return t;
    let j = t;
    while (j > 0 && NUMERIC_HOLD.test(text[j - 1])) j -= 1;
    if (!HAS_DIGIT.test(text.slice(j))) return holdConjunction(text, t);
    while (j < text.length && /\s/.test(text[j])) j += 1;
    while (j > 0 && !/\s/.test(text[j - 1])) j -= 1;
    return holdConjunction(text, j);
  }
  let j = text.length;
  while (j > 0 && NUMERIC_HOLD.test(text[j - 1])) j -= 1;
  if (!HAS_DIGIT.test(text.slice(j))) return holdConjunction(text, text.length);
  while (j < text.length && /\s/.test(text[j])) j += 1;
  while (j > 0 && !/\s/.test(text[j - 1])) j -= 1;
  return holdConjunction(text, j);
}

// Guard is fed decoded model chunks. push() returns only checked prefixes that can still change at the end,
// plus terminal cut/reject states. finish() rescans the complete pre-cut text.
export function createGuard({ locale, lines, maxCodePoints = MAX_CODE_POINTS, checkWords = false }) {
  const info = extractLineInfo(lines);
  if (checkWords) info.sourceStems = new Set((lines ?? []).flatMap((line) => contentStems(String(line), locale)));
  const sourceTexts = (lines ?? []).map((line) => String(line ?? ''));
  const sourceLogics = sourceTexts.map((text) => logicTokens(normalizeNumerics(text), locale));
  if (sourceTexts.length > 1) sourceLogics.push(logicTokens(normalizeNumerics(sourceTexts.join(' ')), locale));
  const sourceBrackets = new Set([...sourceTexts.join(' ')].filter((ch) => OPENING_BRACKETS.includes(ch)));
  let buffer = '';
  let dead = false;
  let cutSeen = false;
  let lastSafe = '';
  let finalResult = null;

  const reject = (reason) => {
    dead = true;
    finalResult = { ok: false, reason };
    return { status: 'reject', reason };
  };

  const finishWith = (raw, truncated, cut) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      finalResult = { ok: false, reason: 'empty' };
      return finalResult;
    }
    const checked = checkText(trimmed, locale, info, { final: true, truncated, cut, checkWords });
    finalResult = checked.ok
      ? { ok: true, text: trimmed, count: checked.count, ids: checked.ids }
      : { ok: false, reason: checked.reason };
    return finalResult;
  };

  return {
    get cut() { return cutSeen; },
    push(chunk) {
      if (dead) return { status: 'ignored' };
      const text = buffer + String(chunk ?? '');
      const idx = text.indexOf(CLOSING_THINK);
      let markerPending = '';
      let scanText;
      if (idx >= 0) {
        buffer = text.slice(0, idx);
        cutSeen = true;
        dead = true;
        const result = finishWith(buffer, false, true);
        finalResult = result;
        return result.ok ? { status: 'cut', result } : { status: 'reject', reason: result.reason };
      }
      buffer = text;
      const maxPending = Math.min(CLOSING_THINK.length - 1, text.length);
      for (let len = maxPending; len > 0; len -= 1) {
        if (CLOSING_THINK.startsWith(text.slice(-len))) { markerPending = text.slice(-len); break; }
      }
      scanText = markerPending ? text.slice(0, text.length - markerPending.length) : text;
      if (Array.from(scanText).length > maxCodePoints) return reject('length');
      if (FORBIDDEN.test(scanText) || MARKUP_CHARS.test(scanText)) return reject('markup');
      for (const ch of scanText) if (OPENING_BRACKETS.includes(ch) && !sourceBrackets.has(ch)) return reject('markup');
      const complete = scanText.slice(0, holdStart(scanText));
      const checked = checkText(complete, locale, info, { final: false, truncated: false, checkWords });
      if (!checked.ok) return reject(checked.reason);
      const completeLogic = logicTokens(normalizeNumerics(complete), locale);
      const matchesSource = sourceLogics.some((source) => completeLogic.length <= source.length
        && completeLogic.every((token, i) => token === source[i]));
      if (!matchesSource) return reject('logic');
      const safe = complete;
      const changed = safe !== lastSafe;
      lastSafe = safe;
      return { status: 'stream', safe, changed };
    },
    // End of generation. cut=true means generation stopped at a closing think marker.
    finish({ truncated = false, cut = false } = {}) {
      if (finalResult) return finalResult;
      dead = true;
      return finishWith(buffer, truncated, cut);
    },
    // True when the guard has already produced a terminal result.
    get ended() { return Boolean(finalResult); },
  };
}

// Shorthand for a controller's final recheck, which does not stream.
export function validateFinal(text, { locale, lines, checkWords = false } = {}) {
  const info = extractLineInfo(lines ?? []);
  if (checkWords) info.sourceStems = new Set((lines ?? []).flatMap((line) => contentStems(String(line), locale)));
  const raw = String(text ?? '');
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  const checked = checkText(trimmed, locale === 'ar' ? 'ar' : 'en', info, { final: true, truncated: false, cut: true, checkWords });
  return checked.ok ? { ok: true, text: trimmed, count: checked.count, ids: checked.ids } : { ok: false, reason: checked.reason };
}

// Final line check: guard rules, no foreign content word, then the faithful word check.
export function checkLine(source, output, locale) {
  const guard = validateFinal(output, { locale, lines: [source], checkWords: true });
  if (!guard.ok) return guard;
  const drift = faithful(source, guard.text, locale);
  if (drift) return { ok: false, reason: faithfulCategory(drift) };
  return guard;
}

// ---------- metrics ----------

export function nearestRankMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.5) - 1];
}

export function tokenRate(n, elapsedMs) {
  return n > 0 && elapsedMs > 0 ? (n * 1000) / elapsedMs : null;
}

// Summarises eligible answers whose lines carry { source, reason, text, sourceText, verbatim }.
export function summarizeLineWording(answers) {
  let selected = 0;
  let sent = 0;
  let model = 0;
  let modelChanged = 0;
  let policy = 0;
  let replaced = 0;
  let verbatim = 0;
  let computed = 0;
  const reasons = Object.fromEntries(LINE_REASONS.map((reason) => [reason, 0]));
  const firsts = [];
  const rates = [];
  const fullTimes = [];
  for (const answer of answers) {
    const lines = answer.lines ?? [];
    let hasSentLine = false;
    for (const line of lines) {
      selected += 1;
      if (line.computed) {
        computed += 1;
        continue;
      }
      if (line.verbatim) {
        verbatim += 1;
        policy += 1;
        reasons.verbatim += 1;
        continue;
      }
      sent += 1;
      hasSentLine = true;
      if (line.source === 'model') {
        model += 1;
        if (line.text !== line.sourceText) modelChanged += 1;
      } else {
        policy += 1;
        replaced += 1;
        const reason = Object.hasOwn(reasons, line.reason) ? line.reason : 'error';
        reasons[reason] += 1;
      }
    }
    if (hasSentLine) {
      if (answer.firstMs > 0) firsts.push(answer.firstMs);
      const rate = tokenRate(answer.n, answer.elapsedMs);
      if (rate !== null) rates.push(rate);
      if (answer.elapsedMs > 0) fullTimes.push(answer.elapsedMs);
    }
  }
  return {
    lines: { selected, sent, model, modelChanged, policy, replaced, verbatim, computed },
    reasons,
    checkPassRate: { numerator: model, denominator: sent, value: sent ? model / sent : null },
    firstTokenMs: { median: nearestRankMedian(firsts), n: firsts.length },
    tokensPerSecond: { median: nearestRankMedian(rates), n: rates.length },
    fullAnswerMs: { median: nearestRankMedian(fullTimes), n: fullTimes.length },
  };
}
