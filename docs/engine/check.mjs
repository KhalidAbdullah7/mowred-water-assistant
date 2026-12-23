// Five structural checks on every factual line before it is shown.
// They confirm where a line came from and that it still matches that clause. They do not judge meaning.
import { numbersIn } from './normalize.mjs';

export const CHECKS = ['cited', 'exists', 'given', 'inForce', 'supports'];

export function isActive(passage, date) {
  return passage.status === 'active'
    && (!passage.validFrom || passage.validFrom <= date)
    && (!passage.validTo || date < passage.validTo);
}

// deps: { passages: Map(ref → passage), orders, date, renderComputed(block, locale) }
export function checkBlock(block, locale, given, deps) {
  const refs = block.refs ?? [];
  const known = (r) => deps.passages.has(r) || Object.hasOwn(deps.orders, r);
  const live = (r) => Object.hasOwn(deps.orders, r) || (deps.passages.has(r) && isActive(deps.passages.get(r), deps.date));
  const result = {
    cited: refs.length > 0,
    exists: refs.length > 0 && refs.every(known),
    given: refs.length > 0 && refs.every((r) => given.includes(r)),
    inForce: refs.length > 0 && refs.every(live),
    supports: supported(block, locale, refs, deps),
  };
  return { ...result, ok: CHECKS.every((c) => result[c]) };
}

function supported(block, locale, refs, deps) {
  if (block.computed) {
    // A computed line must equal its template filled with values recomputed from the rulebook and order data.
    return refs.length > 0 && deps.renderComputed(block, locale) === block.text;
  }
  if (refs.length !== 1 || !block.factId) return false;
  const fact = deps.passages.get(refs[0])?.variants[locale].facts.find((f) => f.id === block.factId);
  if (!fact || fact.text !== block.text) return false;
  const allowed = new Set(numbersIn(fact.text));
  return numbersIn(block.text).every((n) => allowed.has(n));
}

export function checkAnswer(blocks, locale, given, deps) {
  const factual = blocks.filter((b) => b.factId || b.computed);
  const rows = factual.map((b) => ({ id: b.factId ?? b.computed.id, ...checkBlock(b, locale, given, deps) }));
  const summary = Object.fromEntries(CHECKS.map((c) => [c, rows.every((r) => r[c])]));
  return { factual: factual.length, ...summary, ok: rows.every((r) => r.ok), rows };
}
