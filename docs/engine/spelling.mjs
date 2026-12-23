// Corrects small typing slips in words the policies and examples do not know, such as "pasword" or "canccel".
import { normalize } from './normalize.mjs';

const isArabic = (w) => /[\u0621-\u064a]/.test(w);

// Edit distance with swapped neighbours counted once. Stops early above the limit.
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return limit + 1;
    before = last;
    last = row;
  }
  return last[b.length];
}

// known: words left alone. targets: words a slip may be corrected to, with how often each is used.
export function buildSpelling(known, targets) {
  const byInitial = new Map();
  for (const [w, n] of targets) {
    if (w.length < 5 || /\d/.test(w)) continue;
    if (!byInitial.has(w[0])) byInitial.set(w[0], []);
    byInitial.get(w[0]).push([w, n]);
  }
  const cache = new Map();
  const fix = (word) => {
    const w = word.replace(/(.)\1{2,}/gu, '$1');
    if (w !== word && known.has(w)) return w;
    if (w.length < (isArabic(w) ? 6 : 5) || /\d/.test(w) || known.has(w)) return w;
    if (!isArabic(w) && known.has(w.replace(/(?:s|es|ed|ing|ly|er)$/, ''))) return w;
    const limit = w.length >= 9 ? 2 : 1;
    let best = null;
    for (const [x, n] of byInitial.get(w[0]) ?? []) {
      const d = distance(w, x, limit);
      if (d <= limit && (!best || d < best.d || (d === best.d && (n > best.n || (n === best.n && x < best.x))))) best = { x, d, n };
    }
    return best ? best.x : w;
  };
  return (text) => normalize(text).split(' ').map((w) => {
    if (!cache.has(w)) cache.set(w, fix(w));
    return cache.get(w);
  }).join(' ');
}
