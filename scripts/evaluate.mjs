// node scripts/evaluate.mjs dev|round1|round2|card [--check]
// dev, round1 and round2 write eval/<name>-report.json with the current engine. All three sets were used while building, so their figures do not measure accuracy.
// card writes docs/data/scorecard.json. Its headline is read from the frozen first run of round 2 and never from the current engine.
import { TARGETS, exists, loadEngine, measure, pct, readJson, readRows, readText, scoreRow, stringify, validateRows, writeText } from './lib.mjs';

const args = process.argv.slice(2);
const name = args.find((a) => ['dev', 'round1', 'round2', 'card'].includes(a));
const check = args.includes('--check');
if (!name) { console.error('Usage: node scripts/evaluate.mjs dev|round1|round2|card [--check]'); process.exit(2); }

const engine = loadEngine();

function save(file, value) {
  const text = stringify(value);
  if (!check) { writeText(file, text); return; }
  if (!exists(file) || readText(file) !== text) { console.error(`${file} is out of date`); process.exitCode = 1; }
}

function run(set) {
  const rows = readRows(`eval/${set}.jsonl`);
  const errors = validateRows(rows, set, engine);
  if (errors.length) { console.error(`eval/${set}.jsonl has problems:\n${errors.join('\n')}`); process.exit(1); }
  const scored = rows.map((r) => scoreRow(r, engine));
  return { rows, scored, result: measure(rows, scored) };
}

function print(title, { metrics: m, byLanguage, retrieval }) {
  console.log(title);
  console.log(`  answer accuracy    ${pct(m.answerAccuracy)}`);
  console.log(`  all cases          ${pct(m.allCases)}`);
  console.log(`  refusal accuracy   ${pct(m.refusalAccuracy)}`);
  console.log(`  false refusals     ${pct(m.falseRefusals)}`);
  console.log(`  citation validity  ${pct(m.citationValidity)}   expired citations ${m.expiredCitations}`);
  for (const l of ['ar', 'en']) console.log(`  ${l} answer accuracy ${pct(byLanguage[l].answerAccuracy)}`);
  for (const [k, v] of Object.entries(m.byKind)) console.log(`  ${k.padEnd(8)} ${pct(v)}`);
  for (const [k, v] of Object.entries(retrieval.overall)) console.log(`  ${k.padEnd(8)} hit@1 ${pct(v.hit1)}  hit@5 ${pct(v.hit5)}  MRR@5 ${v.mrr5.value.toFixed(3)}`);
}

if (name === 'card') {
  const round1 = readJson('eval/round1-results.json');
  const round2 = readJson('eval/round2-results.json');
  const [first, second] = round2.runs;
  const frozen = measure(readRows(round2.set), round2.results);
  // Questions the builder has seen. They show whether faults were fixed, and nothing about new questions.
  const seen = ['round1', 'round2'].map((set, i) => { const m = run(set).result.metrics; return { round: i + 1, answerAccuracy: m.answerAccuracy, allCases: m.allCases }; });
  save('docs/data/scorecard.json', { schemaVersion: 2, snapshot: engine.config.snapshotDate, status: 'measured', split: 'round2', commit: round2.commit, changedSince: true, targets: TARGETS,
    history: [{ round: 1, answerAccuracy: round1.runs[0].answerAccuracy }], correction: { rows: 1, before: first.allCases, after: second.allCases }, seen, ...frozen });
  print('Published figures, round 2 as first scored', frozen);
  for (const s of seen) console.log(`Questions already seen, round ${s.round}, current engine: ${pct(s.answerAccuracy)}, all cases ${pct(s.allCases)}`);
} else {
  const { rows, scored, result } = run(name);
  save(`eval/${name}-report.json`, { note: 'Questions already seen. Used to tune and fix the engine, so these figures are not a measure of accuracy.', settings: engine.settings, ...result,
    failures: scored.filter((r) => !r.pass).map(({ id, failures, got }) => ({ id, failures, kind: got.kind, intent: got.intent, reason: got.reason })) });
  print(`${name}: ${rows.length} questions already seen by the builder`, result);
  for (const r of scored.filter((x) => !x.pass)) console.log(`  miss ${r.id} [${r.got.kind}:${r.got.intent ?? r.got.reason}] ${r.failures.join(', ')}  "${rows.find((x) => x.id === r.id).query}"`);
}
