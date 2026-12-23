// Text normalisation for search only. Displayed text is never changed here.

const DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d])
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/(\p{L})[’‘']ll(?!\p{L})/gu, '$1 will')
    .replace(/[’‘']/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/([اوي])\1+/g, '$1')
    .replace(/(?<=^| )ما(?=(?:طلب|سوي|اشتري|دفع|وافق|وصل|جاني|عرف|لقي|سجل|انا )\S*(?: |$))/g, 'ما ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Arabic one-letter and article prefixes. The remaining stem keeps at least three letters.
const PREFIXES = ['وبال', 'فبال', 'وال', 'فال', 'بال', 'كال', 'هال', 'عال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل'];
const SUFFIXES = ['كما', 'هما', 'ها', 'هم', 'كم', 'نا', 'ني', 'ات', 'ين', 'ون', 'يه', 'ه', 'ي', 'ك'];

export function stem(word) {
  if (/^[a-z0-9]+$/.test(word)) return stemEnglish(word);
  let w = word;
  for (const p of PREFIXES) {
    if (w.startsWith(p) && w.length - p.length >= 3) { w = w.slice(p.length); break; }
  }
  for (const s of SUFFIXES) {
    if (w.endsWith(s) && w.length - s.length >= 3) { w = w.slice(0, -s.length); break; }
  }
  return w;
}

function stemEnglish(w) {
  if (/\d/.test(w) || w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return undouble(w.slice(0, -3));
  if (w.endsWith('ed') && w.length > 4) return undouble(w.slice(0, -2));
  if (w.endsWith('es') && /(s|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w.endsWith('e') && w.length > 4 ? w.slice(0, -1) : w;
}

function undouble(w) {
  const base = /([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss)$/.test(w) ? w.slice(0, -1) : w;
  return base.endsWith('e') && base.length > 4 ? base.slice(0, -1) : base;
}

// An email address or an IBAN. Both are private, and neither says anything about the language of the question.
export const CONTACT = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*|\b(?:sa\s?|[a-z]{2})\d{2}(?:[\s-]?(?=[a-z]{0,4}\d)[a-z\d]{2,4}){3,8}(?![a-z\d])/giu;

// The answer language follows the script of the question, ignoring order codes, numbers and addresses.
export function detectLanguage(text, fallback = 'ar') {
  const cleaned = String(text ?? '').replace(CONTACT, ' ').replace(/\b[A-Za-z]\s?-?[\d٠-٩]+\b/g, ' ');
  const ar = (cleaned.match(/[\u0621-\u064A]/g) ?? []).length;
  const en = (cleaned.match(/[A-Za-z]/g) ?? []).length;
  if (ar === en) return fallback;
  return ar > en ? 'ar' : 'en';
}

export function numbersIn(text) {
  return (String(text ?? '').replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d]).match(/\d+(?:[.,:]\d+)*/g) ?? [])
    .map((n) => n.replace(/,/g, '').replace(/\.$/, ''));
}

// Sample order codes such as A39, a-39 or A٣٩.
export function orderIds(text) {
  const t = String(text ?? '').normalize('NFKC').replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d]);
  const ids = [];
  for (const m of t.matchAll(/(?<![A-Za-z0-9'’])([A-Za-z])\s?-?\s?(\d{2,4})(?![A-Za-z0-9])/g)) {
    // "a 12 ton tanker" and "a 19-ton" are sizes, not order codes.
    if (/^\s*-?\s*(ton|t\b|طن|hour|hr|min|day|l\b|lit|sar|riyal|percent|%)/i.test(t.slice(m.index + m[0].length))) continue;
    if (/^[a-z]\s/i.test(m[0]) && m[1] === 'a') continue;
    ids.push(m[1].toUpperCase() + m[2]);
  }
  return [...new Set(ids)];
}
