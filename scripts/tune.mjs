// node scripts/tune.mjs [--check]
// Chooses the confidence floor and the ambiguity gap on development data only: dev, both blind rounds after they were scored, and the example questions.
// Order: exact passes on the three sets, then leave-one-out passes on a sample of the examples, then refusals, higher floor, smaller gap.
import { answer } from '../docs/engine/answer.mjs';
import { exists, hashOf, loadEngine, readRows, readText, scoreRow, stringify, validateRows, writeText } from './lib.mjs';
import { routeOf } from './route.mjs';

const FLOORS = [0.2, 0.25, 0.3, 0.35];
const GAPS = [0, 0.03, 0.06];
const EVERY = 8;
const engine = loadEngine();
const sets = ['dev', 'round1', 'round2'].map((name) => [name, readRows(`eval/${name}.jsonl`)]);
for (const [name, rows] of sets) {
  const errors = validateRows(rows, name, engine);
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
}
const sample = engine.config.examples.filter((_, i) => i % EVERY === 0);

const grid = [];
for (const floor of FLOORS) {
  for (const gap of GAPS) {
    engine.settings = { ...engine.config.settings, floor, gap };
    engine.skipExample = false;
    const [dev, round1, round2] = sets.map(([, rows]) => rows.map((r) => scoreRow(r, engine)));
    const all = [...dev, ...round1, ...round2];
    // Each sampled example is asked with itself removed from the examples.
    engine.skipExample = true;
    const examples = sample.filter(([route, q]) => routeOf(answer(q, 'ar', null, engine)) === route).length;
    const passes = (rows) => rows.filter((r) => r.pass).length;
    grid.push({ floor, gap, dev: passes(dev), round1: passes(round1), round2: passes(round2), examples, refusals: passes(all.filter((r) => r.expected === 'refuse')), expired: all.reduce((s, r) => s + r.expiredCitations, 0) });
  }
}
const [best] = grid.filter((g) => g.expired === 0)
  .sort((a, b) => (b.dev + b.round1 + b.round2) - (a.dev + a.round1 + a.round2) || b.examples - a.examples || b.refusals - a.refusals || b.floor - a.floor || a.gap - b.gap);
const report = stringify({ note: 'Tuned on questions already seen. Round 2 was added only after its published score was frozen. The other settings were chosen by hand on the same data.',
  devHash: hashOf('eval/dev.jsonl'), round1Hash: hashOf('eval/round1.jsonl'), round2Hash: hashOf('eval/round2.jsonl'), rows: { dev: sets[0][1].length, round1: sets[1][1].length, round2: sets[2][1].length }, examplesSampled: sample.length, chosen: { floor: best.floor, gap: best.gap }, grid });
const settings = stringify({ ...engine.config.settings, floor: best.floor, gap: best.gap });

if (process.argv.includes('--check')) {
  const same = exists('eval/tuning.json') && readText('eval/tuning.json') === report && engine.config.settings.floor === best.floor && engine.config.settings.gap === best.gap;
  console.log(same ? `Settings match: floor ${best.floor}, gap ${best.gap}` : 'eval/tuning.json or the settings are out of date');
  process.exitCode = same ? 0 : 1;
} else {
  writeText('eval/tuning.json', report);
  writeText('content/settings.json', settings);
  for (const g of grid) console.log(`floor ${g.floor} gap ${g.gap}  dev ${g.dev}/${sets[0][1].length}  round1 ${g.round1}/${sets[1][1].length}  round2 ${g.round2}/${sets[2][1].length}  examples ${g.examples}/${sample.length}  refusals ${g.refusals}`);
  console.log(`Chosen: floor ${best.floor}, gap ${best.gap}. Run python scripts/build.py next.`);
}
