// node scripts/readme.mjs [--check]
// Fills the verified-results and model-wording blocks in README.md from docs/data JSON files, so no figure is typed by hand.
import { readJson, readText, writeText, pct } from './lib.mjs';

const card = readJson('docs/data/scorecard.json');
const wording = readJson('docs/data/wording.json');
const goal = (k) => `${card.targets[k] * 100}%`;
const m = card.metrics;
const row = (ar, en, value, target) => `|${ar}|${en}|${value}|${target}|`;
const version = card.commit.slice(0, 7);
const { before, after } = card.correction;
const results = ['|المقياس|Metric|Result|Target|', '|---|---|---:|---:|',
  row('دقة الإجابات', 'Answer accuracy', pct(m.answerAccuracy), goal('answerAccuracy')),
  row('دقة الإجابات بالعربية', 'Arabic answer accuracy', pct(card.byLanguage.ar.answerAccuracy), '—'),
  row('دقة الإجابات بالإنجليزية', 'English answer accuracy', pct(card.byLanguage.en.answerAccuracy), '—'),
  row('دقة الامتناع', 'Refusal accuracy', pct(m.refusalAccuracy), goal('refusalAccuracy')),
  row('امتناع خاطئ', 'False refusals', pct(m.falseRefusals), '—'),
  row('كل الحالات', 'All cases', pct(m.allCases), '—'),
  row('سلامة المراجع', 'Citation validity', pct(m.citationValidity), goal('citationValidity')),
  row('البند الصحيح ضمن أول 5 نتائج', 'Right clause in the top 5', pct(card.retrieval.overall.hybrid.hit5), goal('hybridHit5')),
  '', `هذه نتائج أول تشغيل، وقيست على نسخة تطوير سابقة (\`${version}\`) قبل هذا الريبو. أُصلحت بعدها رسائل السلامة وبعض الصياغات، ولم يُرفع الرقم.`,
  '', `These are the results of the first run, measured on an earlier development version (\`${version}\`) from before this repository. Safety replies and some wording were fixed after this measurement, and the figure was not raised.`,
  '', `عُدّل السبب المتوقع لسؤال واحد بعد القياس. كل الحالات قبل التعديل ${pct(before)}، وبعده ${pct(after)}. يعرض الجدول النتيجة الأولى.`,
  '', `The expected reason of one question was corrected after scoring. All cases were ${pct(before)} before the correction and ${pct(after)} after it. The table shows the first figure.`,
  '', `الجولة الأولى: ${pct(card.history[0].answerAccuracy)}. أسئلة كل جولة مختلفة، فلا تُقارن النتيجتان مباشرة.`,
  '', `Round 1: ${pct(card.history[0].answerAccuracy)}. Each round used different questions, so the two results are not directly comparable.`];

function wordingBody(w) {
  if (w.status !== 'measured') {
    return ['### صياغة المودل · Model wording', '', 'لم تُقس بعد. · Not yet measured.'];
  }
  const l = w.lines;
  const r = w.reasons;
  const rate = w.checkPassRate;
  const ms = (v) => (v.median === null || v.median === undefined ? '—' : `${Math.round(v.median)} ms (n=${v.n})`);
  const speed = (v) => (v.median === null || v.median === undefined ? '—' : `${Number(v.median).toFixed(1)} tokens/s (n=${v.n})`);
  const reasons = Object.entries(r).filter(([k, n]) => k !== 'verbatim' && n > 0).map(([k, n]) => `${k} ${n}`).join('، ') || '—';
  return [
    '### صياغة المودل · Model wording',
    '',
    'أرقام من أسئلة التطوير التي رآها الفريق، وفحوص شكلية فقط. نسبة اجتياز الفحوص هي أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه، وليست دقة الإجابات ولا تُدمج معها.',
    '',
    'Figures from seen development questions, structural checks only. Check pass rate is model lines that passed the check out of lines sent to it; it is not answer accuracy and is not combined with it.',
    '',
    `- أسطر المودل التي اجتازت الفحص من مجموع الأسطر المرسلة إليه · Model lines that passed the check out of lines sent to it: **${(rate.value * 100).toFixed(1)}%** (${rate.numerator}/${rate.denominator} lines)`,
    `- منها ما يختلف عن نص البند · Of those, differ from the clause: ${l.modelChanged}`,
    `- أسئلة مؤهلة · Eligible answers: ${w.counts.eligible} (${w.counts.bypass} bypass)`,
    `- أسطر أُرسلت إلى النموذج · Lines sent to the model: ${l.sent}`,
    `- أسطر استُبدلت بنص البند · Lines replaced with clause text: ${l.replaced} — ${reasons}`,
    `- أسطر محسوبة تبقى كما هي · Computed lines kept as they are: ${l.computed ?? 0}`,
    `- أسطر تبقى حرفيًا · Always-verbatim lines: ${l.verbatim}`,
    `- وسيط أول رمز · Median first token: ${ms(w.firstTokenMs)}`,
    `- وسيط سرعة التوليد · Median generation speed: ${speed(w.tokensPerSecond)}`,
    `- وسيط زمن الإجابة كاملة · Median full answer time: ${ms(w.fullAnswerMs)}`,
  ];
}

function replaceBlock(text, name, body) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  if (text.split(start).length !== 2 || text.split(end).length !== 2) {
    console.error(`README.md needs one ${name} block`);
    process.exit(1);
  }
  return `${text.split(start)[0]}${start}\n${body.join('\n')}\n${end}${text.split(end)[1]}`;
}

const text = readText('README.md');
let next = replaceBlock(text, 'results', results);
next = replaceBlock(next, 'wording', wordingBody(wording));
if (process.argv.includes('--check')) {
  if (next !== text) { console.error('The README results block is out of date'); process.exitCode = 1; }
} else {
  writeText('README.md', next);
  console.log(`README results block: round 2, version ${version}; wording: ${wording.status}`);
}
