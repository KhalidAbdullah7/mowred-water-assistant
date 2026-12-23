// node scripts/validate-set.mjs dev|round1|round2
// Checks a question set without asking the assistant anything.
import { TOOLS } from '../docs/engine/tools.mjs';
import { exists, loadEngine, overlaps, readRows, validateRows } from './lib.mjs';
import { STRINGS } from '../docs/ui/strings.mjs';

const SPLITS = ['dev', 'round1', 'round2'];
const split = process.argv[2];
if (!SPLITS.includes(split)) { console.error('Usage: node scripts/validate-set.mjs dev|round1|round2'); process.exit(2); }
if (!exists(`eval/${split}.jsonl`)) { console.error(`eval/${split}.jsonl does not exist`); process.exit(1); }

const engine = loadEngine();
let rows;
try { rows = readRows(`eval/${split}.jsonl`); } catch (e) { console.error(`Not valid JSON lines: ${e.message}`); process.exit(1); }
const errors = validateRows(rows, split, engine);

// A question that nearly repeats another set is an error, because that set was used to build the engine.
const others = SPLITS.filter((s) => s !== split && exists(`eval/${s}.jsonl`)).map((s) => [s, readRows(`eval/${s}.jsonl`)]);
const repeats = overlaps(rows, others.flatMap(([s, list]) => list.map((r) => ({ id: `${s} ${r.id}`, text: r.query }))));
for (const n of repeats) errors.push(`${n.id}: nearly repeats ${n.with} (${n.score}). Write a different question`);
for (const [s, list] of others) {
  if (split !== 'round2' || s !== 'dev') continue;
  const families = new Set(list.map((r) => r.family));
  for (const r of rows) if (families.has(r.family)) errors.push(`${r.id}: family ${r.family} is also in ${s}`);
}

const near = overlaps(rows, [
  ...engine.config.examples.map(([route, text]) => ({ id: `example ${route}`, text })),
  ...Object.entries(STRINGS).flatMap(([l, s]) => s.questions.map((text, i) => ({ id: `suggestion ${l} ${i + 1}`, text }))),
]);
if (split === 'round2') {
  const wanted = Object.keys(TOOLS).length * Object.keys(engine.config.orders).length;
  const pairs = new Set(rows.filter((r) => r.expectedKind === 'tool').map((r) => `${r.tool} ${r.args?.orderId}`));
  if (pairs.size < wanted) errors.push(`tool rows cover ${pairs.size} of ${wanted} tool and order pairs`);
}
for (const n of near) console.log(`close wording: ${n.id} and ${n.with} (${n.score})`);
for (const e of errors) console.log(`error: ${e}`);
console.log(`${rows.length} rows, ${errors.length} errors, ${new Set(near.map((n) => n.id)).size} rows with wording close to an example or a suggestion`);
process.exitCode = errors.length ? 1 : 0;
