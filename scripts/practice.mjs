// node scripts/practice.mjs eval/practice/batch-1.tsv
// Scores questions written during development on the route they reach. One line each: route, tab, question.
// Routes: answer:topic, clarify:id, escalate:id, refuse:reason, gap:id, tool:name:order. "a / b" accepts either.
import { answer } from '../docs/engine/answer.mjs';
import { loadEngine, readText } from './lib.mjs';
import { routeOf } from './route.mjs';

const engine = loadEngine();
for (const file of process.argv.slice(2)) {
  const rows = readText(file).split('\n').filter((l) => l.includes('\t')).map((l) => l.split('\t'));
  const kinds = {};
  let good = 0;
  for (const [want, query] of rows) {
    const got = routeOf(answer(query, 'ar', null, engine));
    const ok = want.split(' / ').includes(got);
    const kind = want.split(':')[0];
    kinds[kind] = [(kinds[kind]?.[0] ?? 0) + ok, (kinds[kind]?.[1] ?? 0) + 1];
    good += ok;
    if (!ok) console.log(`  ${want}  got ${got}  "${query}"`);
  }
  console.log(`${file}: ${good}/${rows.length} ${((good / rows.length) * 100).toFixed(1)}%  ${Object.entries(kinds).map(([k, [a, b]]) => `${k} ${a}/${b}`).join('  ')}`);
}
