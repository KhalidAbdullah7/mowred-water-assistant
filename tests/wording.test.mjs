import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISPLAY_WORDS_PER_SECOND, LINE_REASONS, MAX_CODE_POINTS, allowedModelHost, buildLineMessages, checkLine, cleanQuestion, createGuard, extractLineInfo,
  faithful, faithfulCategory, isAlwaysVerbatim, isComputedLine, loadEventPhase, nearestRankMedian, selectWording,
  summarizeLineWording, tokenRate, validateFinal,
} from '../docs/ui/wording.mjs';
import { STRINGS } from '../docs/ui/strings.mjs';
import { readJson, readText } from '../scripts/lib.mjs';
import { serve, WORKER_CSP } from '../scripts/serve.mjs';

const okRows = (n) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, ok: true }));

function fakeResult(overrides = {}) {
  const blocks = overrides.blocks ?? [
    { role: 'summary', text: 'رسالة غير رقمية' },
    { role: 'summary', factId: 'F1', refs: ['REF-1'], text: 'يمكنك إلغاء الطلب قبل انطلاق الصهريج.' },
    { role: 'step', factId: 'F2', refs: ['REF-1', 'REF-2'], text: 'الرسوم 50% بعد الانطلاق.' },
    { role: 'condition', factId: 'F3', refs: ['REF-2'], text: 'الحد الأدنى 8 ساعات.' },
    { role: 'condition', factId: 'F4', refs: ['REF-3'], text: 'التعويض يبدأ من 4 ساعات.' },
    { role: 'next', factId: 'F5', refs: ['REF-3'], text: 'افتح صفحة الطلب.' },
    { role: 'next', factId: 'F6', refs: ['REF-4'], text: 'الرقم السادس 999.' },
  ];
  return {
    kind: 'answer', blocked: false, locale: 'ar', title: 'العنوان', echo: 'كيف ألغي الطلب؟',
    citedRefs: ['REF-1', 'REF-2', 'REF-3', 'REF-4'],
    checks: { ok: true, factual: 6, rows: okRows(6) },
    blocks,
    ...overrides,
  };
}

test('selection keeps order, caps at three lines and maps refs to citedRefs', () => {
  const r = fakeResult();
  const sel = selectWording(r);
  assert.ok(sel);
  assert.equal(sel.locale, 'ar');
  assert.equal(sel.question, 'كيف ألغي الطلب؟');
  assert.equal(sel.lines.length, 3);
  assert.equal(sel.lines[0].text, 'يمكنك إلغاء الطلب قبل انطلاق الصهريج.');
  assert.equal(sel.lines[1].text, 'الرسوم 50% بعد الانطلاق.');
  assert.equal(sel.lines[2].text, 'الحد الأدنى 8 ساعات.');
  assert.equal(sel.lines[0].factId, 'F1');
  assert.deepEqual(sel.lines[1].refs, [{ ref: 'REF-1', source: 1 }, { ref: 'REF-2', source: 2 }]);
  assert.ok(!sel.lines.some((x) => x.text.includes('4 ساعات')));
  assert.deepEqual(sel.refs, [{ ref: 'REF-1', source: 1 }, { ref: 'REF-2', source: 2 }]);
  // A line beyond the first three is not in the allowed set.
  const g = createGuard({ locale: 'ar', lines: sel.lines.map((line) => line.text) });
  g.push('التعويض يبدأ من 4 ساعات.');
  assert.deepEqual(g.finish(), { ok: false, reason: 'number' });
});

test('selection falls back to title and rejects ineligible results', () => {
  const r = fakeResult({ echo: '' });
  assert.equal(selectWording(r).question, 'العنوان');
  assert.equal(cleanQuestion(' سؤال\nثانٍ <b> '), 'سؤال ثانٍ b');
  for (const kind of ['welcome', 'clarify', 'refuse', 'escalate']) assert.equal(selectWording(fakeResult({ kind })), null, kind);
  assert.equal(selectWording(fakeResult({ blocked: true })), null);
  assert.equal(selectWording(fakeResult({ checks: { ok: false, factual: 6, rows: okRows(6) } })), null);
  assert.equal(selectWording(fakeResult({ checks: { ok: true, factual: 0, rows: [] } })), null);
  const badRow = okRows(6); badRow[1].ok = false;
  assert.equal(selectWording(fakeResult({ checks: { ok: true, factual: 6, rows: badRow } })), null);
  const emptyText = fakeResult();
  emptyText.blocks[1] = { ...emptyText.blocks[1], text: '  ' };
  assert.equal(selectWording(emptyText), null);
  const noRefs = fakeResult();
  noRefs.blocks[1] = { ...noRefs.blocks[1], refs: [] };
  assert.equal(selectWording(noRefs), null);
});

test('tool order-only refs stay order ids with their citedRefs index', () => {
  const computedOnly = fakeResult({
    kind: 'tool', title: 'الطلب A39', echo: 'ما حالة الطلب A39؟', citedRefs: ['A39'],
    checks: { ok: true, factual: 1, rows: okRows(1) },
    blocks: [{ role: 'verdict', computed: { id: 'status_main', input: { orderId: 'A39' } }, refs: ['A39'], text: 'الطلب A39 في الطريق.' }],
  });
  // A computed line has no fact id, so a set of only computed lines has no wording block and no model call.
  assert.equal(selectWording(computedOnly), null);
  const line = { role: 'verdict', computed: { id: 'comp_on_time', input: { orderId: 'A24' } }, refs: ['A24'], text: 'الطلب A24 لا يستحق التعويض لأنه غير متأخر عن موعده.' };
  const clause = { role: 'condition', factId: 'DLY-3a', refs: ['DLY-3'], text: 'تستحق تعويضًا إذا بلغ التأخير 8 ساعات أو أكثر بعد الموعد المؤكد وكان السبب من المزوّد.' };
  const r = fakeResult({
    kind: 'tool', title: 'تعويض الطلب A24', echo: 'كم تعويض الطلب A24؟', citedRefs: ['A24', 'DLY-3'],
    checks: { ok: true, factual: 2, rows: okRows(2) },
    blocks: [line, clause],
  });
  const sel = selectWording(r);
  assert.deepEqual(sel.refs, [{ ref: 'A24', source: 1 }, { ref: 'DLY-3', source: 2 }]);
  assert.deepEqual(sel.lines.map((x) => x.text), [line.text, clause.text]);
  assert.equal(isComputedLine(sel.lines[0]), true);
  assert.equal(sel.lines[0].factId, null);
  assert.equal(sel.lines[0].computed, true);
  assert.equal(isComputedLine(sel.lines[1]), false);
  const texts = sel.lines.map((x) => x.text);
  assert.equal(validateFinal(line.text, { locale: 'ar', lines: texts }).ok, true);
  // The digits of an ID are not standalone figures.
  assert.deepEqual(validateFinal('قيمة 24 ريالًا.', { locale: 'ar', lines: texts }), { ok: false, reason: 'number' });
});

test('computed lines are selected for display but never sent, and every-verbatim sets have no block', () => {
  const computed = { role: 'verdict', computed: { id: 'status_main' }, refs: ['REF-1'], text: 'الطلب A24 في الطريق.' };
  const verbatim = { role: 'condition', factId: 'COM-4b', refs: ['REF-1'], text: 'لا نبيع بياناتك.' };
  const factual = { role: 'condition', factId: 'F1', refs: ['REF-1'], text: 'يمكنك إلغاء الطلب قبل انطلاق الصهريج.' };
  const make = (blocks) => fakeResult({
    checks: { ok: true, factual: blocks.filter((b) => b.factId || b.computed).length, rows: okRows(blocks.length) },
    blocks,
  });
  assert.equal(selectWording(make([computed])), null);
  assert.equal(selectWording(make([verbatim])), null);
  assert.equal(selectWording(make([computed, verbatim])), null);
  const mixed = selectWording(make([computed, verbatim, factual]));
  assert.ok(mixed);
  assert.deepEqual(mixed.lines.map((l) => [l.factId, l.computed]), [[null, true], ['COM-4b', false], ['F1', false]]);
});

test('the small always-verbatim lists are kept by fact id and locale', () => {
  for (const id of ['ACC-1c', 'ACC-2c', 'CAN-6c', 'COM-4b', 'COM-6a', 'DRV-5a', 'ORD-3e', 'PRO-12a']) assert.equal(isAlwaysVerbatim(id, 'ar'), true, id);
  for (const id of ['PRO-9c', 'WAT-1b', 'WAT-2a', 'WAT-5a']) assert.equal(isAlwaysVerbatim(id, 'en'), true, id);
  assert.equal(isAlwaysVerbatim('ORD-3e', 'en'), false);
  assert.equal(isAlwaysVerbatim('PRO-9c', 'ar'), false);
  assert.equal(isAlwaysVerbatim('ORD-1a', 'ar'), false);
  assert.equal(isAlwaysVerbatim('ORD-1a', 'en'), false);
  assert.equal(isAlwaysVerbatim(null, 'ar'), false);
});

test('the always-verbatim list is checked before the model and the check-result text names line counts', () => {
  assert.equal(STRINGS.ar.wordingCheck(3, 3), 'طابقت كل الأسطر البنود (3 من 3)');
  assert.equal(STRINGS.ar.wordingCheck(2, 2), 'طابق السطران البندين (2 من 2)');
  assert.equal(STRINGS.ar.wordingCheck(1, 1), 'طابق السطر البند (1 من 1)');
  assert.equal(STRINGS.ar.wordingCheck(2, 3), 'طابق البنود 2 من 3، والباقي نص البند');
  assert.equal(STRINGS.ar.wordingCheck(1, 2), 'طابق البنود 1 من 2، والباقي نص البند');
  assert.equal(STRINGS.ar.wordingCheck(0, 3), 'لم يطابق أي سطر، والمعروض نص البنود');
  assert.equal(STRINGS.ar.wordingCheck(0, 2), 'لم يطابق أي سطر، والمعروض نص البندين');
  assert.equal(STRINGS.ar.wordingCheck(0, 1), 'لم يطابق أي سطر، والمعروض نص البند');
  assert.equal(STRINGS.en.wordingCheck(3, 3), 'All lines matched the clauses (3 of 3)');
  assert.equal(STRINGS.en.wordingCheck(2, 2), 'Both lines matched the clauses (2 of 2)');
  assert.equal(STRINGS.en.wordingCheck(1, 1), 'The line matched the clause (1 of 1)');
  assert.equal(STRINGS.en.wordingCheck(2, 3), '2 of 3 lines matched the clauses; the rest is clause text');
  assert.equal(STRINGS.en.wordingCheck(1, 2), '1 of 2 lines matched the clauses; the rest is clause text');
  assert.equal(STRINGS.en.wordingCheck(0, 3), 'No lines matched the clauses; clause text is shown');
  assert.equal(STRINGS.en.wordingCheck(0, 2), 'No lines matched the clauses; clause text is shown');
  assert.equal(STRINGS.en.wordingCheck(0, 1), 'No line matched the clause; clause text is shown');
});

test('prompt snapshots match the line prompts and three worked pairs verbatim', () => {
  const ar = buildLineMessages('ar', 'السطر الأول');
  assert.deepEqual(ar, [
    { role: 'system', content: 'عدّل الجملة تعديلًا خفيفًا لتصبح أسهل على العميل. أبقِ أغلب كلماتها كما هي، وأبقِ كل رقم وشرط ونفي وكل نص بين «». لا تضف معلومة.' },
    { role: 'user', content: 'تكلفة الزيارة 40 ريالًا، وتسقط إذا حجزتها قبل 6 أيام أو أكثر.' },
    { role: 'assistant', content: 'تكلفة الزيارة 40 ريالًا، وتسقط عنك إذا حجزتها قبل 6 أيام أو أكثر.' },
    { role: 'user', content: 'لا يدخل الزائر دون بطاقة، ولا تُسلَّم البطاقة لغير صاحبها.' },
    { role: 'assistant', content: 'لا يدخل الزائر من دون بطاقة، ولا تُسلَّم البطاقة إلا لصاحبها.' },
    { role: 'user', content: 'من صفحة الحجز اختر «تغيير الموعد»، ثم اليوم الجديد وأكّد.' },
    { role: 'assistant', content: 'افتح صفحة الحجز واختر «تغيير الموعد»، ثم حدد اليوم الجديد وأكّد.' },
    { role: 'user', content: 'السطر الأول' },
  ]);
  assert.equal(ar.length, 8);
  assert.deepEqual(buildLineMessages('en', 'Line one'), [
    { role: 'system', content: 'Make a light edit so the sentence reads more easily for a customer. Keep most of its words as they are. Keep every figure, condition, “not” and quoted label. Add no information.' },
    { role: 'user', content: 'A visit costs SAR 40, and the fee is waived if you book 6 days ahead or more.' },
    { role: 'assistant', content: 'A visit costs SAR 40, and the fee is waived for you if you book 6 days ahead or more.' },
    { role: 'user', content: 'No visitor enters without a card, and the card is given only to its owner.' },
    { role: 'assistant', content: 'No visitor can enter without a card, and the card is only given to its owner.' },
    { role: 'user', content: 'On the booking page choose “Change date”, then the new day, and confirm.' },
    { role: 'assistant', content: 'On the booking page, choose “Change date”, then the new day, and confirm.' },
    { role: 'user', content: 'Line one' },
  ]);
});

test('word-by-word Arabic chunks keep an order ID intact when the chunk ends with a space', () => {
  const lines = ['الطلب A39: في الطريق، وقيمته 180 ريالًا.', 'السائق D-03، ولوحة T-105.'];
  const g = createGuard({ locale: 'ar', lines });
  for (const chunk of ['الطلب ', 'A39 ', 'في ', 'الطريق، ', 'وقيمته ', '180 ', 'ريالًا. ', 'السائق ', 'D-03 ', 'ولوحة ', 'T-105.']) {
    const step = g.push(chunk);
    assert.notEqual(step.status, 'reject', `${chunk} -> ${step.reason}`);
  }
  const fin = g.finish();
  assert.equal(fin.ok, true);
});

test('tatweel is ignored in the script check', () => {
  const lines = ['الحد 3 ساعات.'];
  const ok = validateFinal('الحد بـ 3 ساعات.', { locale: 'ar', lines });
  assert.equal(ok.ok, true);
  assert.equal(ok.count, 1);
});

test('final punctuation accepts closing brackets and quotes after the sentence mark', () => {
  const lines = ['هذا نص تجريبي.'];
  for (const text of ['هذا نص تجريبي.)', 'هذا نص تجريبي."', 'هذا نص تجريبي؟]', 'هذا نص تجريبي!»']) {
    assert.equal(validateFinal(text, { locale: 'ar', lines }).ok, true, text);
  }
  assert.deepEqual(validateFinal('هذا نص تجريبي)', { locale: 'ar', lines }), { ok: false, reason: 'truncated' });
});

test('accepted answers match figures, scripts and punctuation, with zero figures allowed', () => {
  const lines = ['يمكنك إلغاء الطلب مجانًا قبل انطلاق الصهريج.', 'بعد انطلاق الصهريج تُطبّق رسوم 50% بعد الانطلاق.', 'الحد الأدنى 8 ساعات.'];
  const ok = validateFinal('يمكنك إلغاء الطلب مجانًا قبل انطلاق الصهريج، وتُطبّق رسوم 50% بعد انطلاقه.', { locale: 'ar', lines });
  assert.equal(ok.ok, true);
  assert.equal(ok.count, 1);
  const none = validateFinal('يمكنك إلغاء الطلب مجانًا قبل انطلاق الصهريج.', { locale: 'ar', lines });
  assert.equal(none.ok, true);
  assert.equal(none.count, 0);
  const repeated = validateFinal('الحد الأدنى 8 ساعات، وبعد 8 ساعات يمكنك المتابعة.', { locale: 'ar', lines });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.count, 2);
  const en = validateFinal('You can cancel free before the tanker leaves, and a 50% fee applies after it leaves.', { locale: 'en', lines: [
    'You can cancel free before the tanker leaves.', 'A 50% fee applies after the tanker leaves.',
  ] });
  assert.equal(en.ok, true);
  assert.equal(en.count, 1);
  assert.equal(validateFinal('You can cancel free before the tanker leaves!', { locale: 'en', lines: ['You can cancel free before the tanker leaves.'] }).ok, true);
});

test('invented figures, malformed numbers and fractions are rejected', () => {
  const lines = ['سعر الصهريج 45 ريالًا.', 'التعويض 25% من السعر.'];
  assert.deepEqual(validateFinal('قيمة التعويض 11.25 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر 46 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر 45.0 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر 45.25 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('التعويض 25 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('التعويض 25% من السعر.', { locale: 'ar', lines }).ok, true);
  assert.deepEqual(validateFinal('السعر 1,23 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر 45/2 ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر ½ ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
  const grouped = validateFinal('المبلغ 1,000 ريالًا.', { locale: 'ar', lines: ['المبلغ 1000 ريالًا.'] });
  assert.equal(grouped.ok, true);
  assert.equal(grouped.count, 1);
  const time = validateFinal('الموعد 6:00 صباحًا.', { locale: 'ar', lines: ['الموعد بين 6:00 صباحًا و11:00 مساءً.'] });
  assert.equal(time.ok, true);
  const badTime = validateFinal('الموعد 6:30 صباحًا.', { locale: 'ar', lines: ['الموعد بين 6:00 صباحًا و11:00 مساءً.'] });
  assert.deepEqual(badTime, { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('السعر १२ ريالًا.', { locale: 'ar', lines }), { ok: false, reason: 'number' });
});

test('digit variants and Arabic separators normalise; spacing before percent is ignored', () => {
  const lines = ['الرسوم ٥٠٪ من السعر.', 'المدة ٨ ساعات.', 'السعر ١٢٫٥ ريالًا.', 'المبلغ ١٬٠٠٠ ريال.'];
  assert.equal(validateFinal('الرسوم 50% من السعر.', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('الرسوم ۵۰٪ من السعر.', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('الرسوم 50 % من السعر.', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('المدة 8 ساعات، والسعر 12.5 ريالًا.', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('المبلغ 1000 ريال.', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('المبلغ 1,000 ريال.', { locale: 'ar', lines }).ok, true);
  const split = createGuard({ locale: 'ar', lines });
  assert.equal(split.push('الرسوم 50').status, 'stream');
  assert.equal(split.push(' %').status, 'stream');
  assert.equal(split.push(' من السعر.').status, 'stream');
  const fin = split.finish();
  assert.equal(fin.ok, true);
  assert.equal(fin.count, 1);
});

test('split numbers and times are held until their boundary', () => {
  const lines = ['المبلغ 100 ريال.', 'الموعد 6:00 صباحًا.', 'السعر 45 ريالًا.', 'التعويض 25% من السعر.'];
  const g1 = createGuard({ locale: 'ar', lines });
  assert.equal(g1.push('المبلغ 1').status, 'stream');
  const partial = g1.push('00');
  assert.equal(partial.status, 'stream');
  assert.equal(partial.safe, 'المبلغ '); // the numeric run is still withheld
  g1.push(' ريال.');
  assert.equal(g1.finish().ok, true);
  assert.equal(g1.finish().count, 1);

  const g2 = createGuard({ locale: 'ar', lines });
  g2.push('الموعد 6:');
  g2.push('00 صباحًا.');
  assert.equal(g2.finish().ok, true);

  const g3 = createGuard({ locale: 'ar', lines });
  assert.equal(g3.push('قيمة 11').status, 'stream');
  const bad = g3.push('.25 ريالًا.');
  assert.equal(bad.status, 'reject');
  assert.equal(bad.reason, 'number');

  const g4 = createGuard({ locale: 'ar', lines });
  g4.push('التعويض 25');
  g4.push(' %');
  assert.equal(g4.push(' من السعر.').status, 'stream');
  assert.equal(g4.finish().ok, true);

  const g5 = createGuard({ locale: 'ar', lines });
  g5.push('الموعد 6:');
  g5.push('30 صباحًا.');
  assert.deepEqual(g5.finish(), { ok: false, reason: 'number' });
});

test('mixed-script words and wrong scripts are rejected', () => {
  const arLines = ['الوايت وصل إلى العنوان.'];
  assert.deepEqual(validateFinal('الوait وصل إلى العنوان.', { locale: 'ar', lines: arLines }), { ok: false, reason: 'script' });
  assert.equal(validateFinal('الوايت وصل إلى العنوان.', { locale: 'ar', lines: arLines }).ok, true);
  const enLines = ['The tanker arrived at the address.'];
  assert.deepEqual(validateFinal('The tanker arrived at the address. الوait', { locale: 'en', lines: enLines }), { ok: false, reason: 'script' });
  assert.deepEqual(validateFinal('123.', { locale: 'en', lines: ['The number 123.'] }), { ok: false, reason: 'script' });
});

test('authorised IDs are atomic, masked for script checks, and exclude their digits', () => {
  const arLines = ['الطلب A24: في الطريق، وقيمته 90 ريالًا.', 'السائق D-07، ولوحة T-105.'];
  const info = extractLineInfo(arLines);
  assert.ok(info.ids.has('A24') && info.ids.has('D-07') && info.ids.has('T-105'));
  assert.ok(info.numbers.has('90'));
  assert.ok(!info.numbers.has('24') && !info.numbers.has('7') && !info.numbers.has('105'));
  assert.equal(validateFinal('الطلب A24 في الطريق، وقيمته 90 ريالًا.', { locale: 'ar', lines: arLines }).ok, true);
  assert.equal(validateFinal('السائق D-07 ولوحة T-105.', { locale: 'ar', lines: arLines }).ok, true);
  assert.deepEqual(validateFinal('الطلب A99 في الطريق.', { locale: 'ar', lines: arLines }), { ok: false, reason: 'number' });
  assert.deepEqual(validateFinal('قيمة 24 ريالًا.', { locale: 'ar', lines: arLines }), { ok: false, reason: 'number' });
  const enLines = ['Order A24 is on the way. It costs SAR 90.'];
  assert.equal(validateFinal('Order A24 is on the way and costs SAR 90.', { locale: 'en', lines: enLines }).ok, true);
  assert.deepEqual(validateFinal('Order a24 is on the way.', { locale: 'en', lines: enLines }), { ok: false, reason: 'number' });
});

test('contacts split across chunks are rejected before unsafe text is emitted', () => {
  const lines = ['You can pay by card at the order page.'];
  const cases = [
    ['You can pay by card at ', 'example.', 'com', ' now.'],
    ['You can pay by card at ', 'help@', 'example.', 'org', ' now.'],
    ['Call 055', ' 123', ' 4567 now.'],
    ['Call +966 55', ' 123 4567 now.'],
    ['الموقع ', 'مثال.', 'كوم', ' الآن.'],
  ];
  for (const chunks of cases) {
    const g = createGuard({ locale: chunks[0].includes('الموقع') ? 'ar' : 'en', lines });
    let rejected = null;
    let last = '';
    for (const c of chunks) {
      const step = g.push(c);
      if (step.status === 'reject') { rejected = step.reason; break; }
      if (step.status === 'stream') { last = step.safe; }
    }
    assert.equal(rejected, 'contact', chunks.join(''));
    assert.ok(!/@|example\.|مثال\.|0551234567/.test(last), last);
  }
  const single = validateFinal('Visit www.example.com now.', { locale: 'en', lines });
  assert.deepEqual(single, { ok: false, reason: 'contact' });
  assert.deepEqual(validateFinal('Write to me@example.com.', { locale: 'en', lines }), { ok: false, reason: 'contact' });
  assert.deepEqual(validateFinal('Call 0551234567.', { locale: 'en', lines }), { ok: false, reason: 'contact' });
});

test('closing think is cut, the marker and duplicate suffix are discarded', () => {
  const lines = ['You can cancel before the tanker leaves.'];
  const g = createGuard({ locale: 'en', lines });
  assert.equal(g.push('You can cancel before the tanker leaves.').status, 'stream');
  assert.equal(g.push('</thi').status, 'stream');
  const cut = g.push('nk> You can cancel before the tanker leaves.');
  assert.equal(cut.status, 'cut');
  assert.equal(cut.result.ok, true);
  assert.equal(cut.result.text, 'You can cancel before the tanker leaves.');
  assert.equal(cut.result.count, 0);
  assert.equal(g.push('anything else').status, 'ignored');
  assert.deepEqual(g.finish(), { ok: true, text: 'You can cancel before the tanker leaves.', count: 0, ids: 0 });

  const same = createGuard({ locale: 'en', lines });
  const both = same.push('You can cancel before the tanker leaves.</think>You can cancel before the tanker leaves.');
  assert.equal(both.status, 'cut');
  assert.equal(both.result.text, 'You can cancel before the tanker leaves.');
  const unfinished = createGuard({ locale: 'en', lines });
  const bad = unfinished.push('You can cancel </think>before the tanker leaves.');
  assert.equal(bad.status, 'reject');
  assert.equal(bad.reason, 'truncated');
  const noPunct = createGuard({ locale: 'en', lines });
  const bad2 = noPunct.push('You can cancel</think>.');
  assert.equal(bad2.status, 'reject');
  assert.equal(bad2.reason, 'truncated');
});

test('markup, forbidden characters, empty text, truncation and the length cap', () => {
  const lines = ['هذا نص تجريبي.'];
  for (const bad of ['هذا <b>نص</b> تجريبي.', '<think>هذا نص تجريبي.', 'هذا \u200fنص تجريبي.', 'هذا\u200b نص تجريبي.', 'هذا \ufffd نص تجريبي.', 'هذا \u0007 نص تجريبي.', 'هذا *نص* تجريبي.', 'هذا `نص` تجريبي.']) {
    assert.equal(validateFinal(bad, { locale: 'ar', lines }).reason, 'markup', bad);
    const g = createGuard({ locale: 'ar', lines });
    const step = g.push(bad);
    if (step.status !== 'stream') assert.equal(step.reason, 'markup');
    else assert.equal(g.finish().reason, 'markup');
  }
  assert.equal(validateFinal('   ', { locale: 'ar', lines }).reason, 'empty');
  assert.equal(validateFinal('هذا نص تجريبي', { locale: 'ar', lines }).reason, 'truncated');
  assert.equal(validateFinal('هذا نص تجريبي."', { locale: 'ar', lines }).ok, true);
  assert.equal(validateFinal('هذا نص تجريبي؟', { locale: 'ar', lines }).ok, true);
  const g = createGuard({ locale: 'ar', lines });
  g.push('هذا نص تجريبي.');
  assert.equal(g.finish({ truncated: true }).reason, 'truncated');
  const long = `${'ا'.repeat(MAX_CODE_POINTS)}.`;
  assert.equal(validateFinal(long, { locale: 'ar', lines }).reason, 'length');
  const lg = createGuard({ locale: 'ar', lines });
  assert.equal(lg.push(long).reason, 'length');
});

test('faithful catches the regression rows from real outputs', () => {
  const cases = [
    ['ar', 'يُقفل الدخول 30 دقيقة بعد 5 محاولات غير صحيحة، ثم يُفتح تلقائيًا.', 'يُقفل الدخول بعد 30 دقيقة من 5 محاولات غير صحيحة، ثم يُفتح تلقائيًا.'],
    ['en', 'Top up the wallet by card, from SAR 50, and use the balance to pay for orders.', 'Top up the wallet by card for SAR 50, and use the balance to pay for orders.'],
    ['en', 'If the outcome does not satisfy you, appeal within 7 days and a team not involved in the first decision reviews it.', 'If the outcome does not satisfy you, appeal within 7 days and a team not involved in the first decision. Review it.'],
    ['ar', 'فترة الوصول في الطلب المجدول طولها 3 ساعات، والتزام المزوّد يكون بالفترة كاملة لا بدقيقة محددة.', 'فترة الوصول في الطلب المجدول طولها 3 ساعات، والتزام المزوّد يكون بالفترة كاملة لا بدائية محددة.'],
    ['ar', 'إذا عرض عليك سائق خدمة منها فهي خارج مورِد، ولا تشملها سياساته.', 'إذا عرضتني سائق خدمة، فهو خارج منِد، ولا تشمله سياساته.'],
    ['ar', 'لا نبيع بياناتك، ولا يرى المزوّد والسائق إلا ما يحتاجانه لتوصيل طلبك.', 'لا نبيع بياناتك، ولا يرى المزوّد والسائق ما يحتاجه لتوصيل طلبك.'],
    ['ar', 'لم يتأكد الاستلام بعد.', 'لم يتأكد الاستلام بعد، يرجى تأكيد تفاصيل الحجز أو التواصل مع الفريق.'],
  ];
  for (const [locale, source, output] of cases) {
    assert.notEqual(faithful(source, output, locale), '', `${locale} ${source}`);
    const checked = checkLine(source, output, locale);
    assert.equal(checked.ok, false, `${locale} ${source}`);
    assert.ok(LINE_REASONS.includes(checked.reason), checked.reason);
  }
  assert.equal(faithful('If A then B.', 'If A then B.', 'en'), '');
  assert.equal(faithfulCategory('new:foo'), 'new');
  assert.equal(faithfulCategory('missing:bar'), 'missing');
  assert.equal(faithfulCategory('logic'), 'logic');
});

test('real model outputs kept in all-lines review pass the line check', () => {
  const fixtures = readJson('tests/wording-fixtures.json');
  for (const locale of ['ar', 'en']) {
    assert.ok(fixtures[locale].length >= 10);
    for (const row of fixtures[locale]) {
      const checked = checkLine(row.source, row.output, locale);
      assert.equal(checked.ok, true, `${locale} ${row.id}: ${checked.reason}`);
      assert.equal(checked.text, row.output);
    }
  }
});

test('accepted real outputs also stream through the guard word by word without a rejection', () => {
  const fixtures = readJson('tests/wording-fixtures.json');
  for (const locale of ['ar', 'en']) {
    for (const row of fixtures[locale]) {
      const g = createGuard({ locale, lines: [row.source], checkWords: true });
      for (const part of row.output.split(/(\s+)/).filter(Boolean)) {
        const step = g.push(part);
        assert.notEqual(step.status, 'reject', `${locale} ${row.id}: ${step.reason}`);
      }
      assert.equal(g.finish().ok, true, `${locale} ${row.id}`);
    }
  }
  // A conjunction joined to the following number is held instead of looking like a foreign word.
  const source = 'مياه صالحة للشرب: 130 ريالًا لسعة 12 طنًا، و180 ريالًا لسعة 19 طنًا، و280 ريالًا لسعة 32 طنًا.';
  const output = source.replace(/، و/g, '، و ');
  assert.equal(faithful(source, output, 'ar'), '');
  const g = createGuard({ locale: 'ar', lines: [source], checkWords: true });
  for (const part of output.split(/(\s+)/).filter(Boolean)) {
    const step = g.push(part);
    assert.notEqual(step.status, 'reject', `${JSON.stringify(part)}: ${step.reason}`);
  }
  assert.equal(g.finish().ok, true);
});

test('streaming guard requires source-order logic and numbers, known brackets and a prefix check', () => {
  const wrong = createGuard({ locale: 'en', lines: ['The fee is 50.'], checkWords: true });
  assert.equal(wrong.push('The fee is ').status, 'stream');
  const logic = wrong.push('not ');
  assert.equal(logic.status, 'reject');
  assert.equal(logic.reason, 'logic');
  const arWrong = createGuard({ locale: 'ar', lines: ['التعويض 25% من السعر.'], checkWords: true });
  assert.equal(arWrong.push('التعويض 25% من ').status, 'stream');
  const arLogic = arWrong.push('ليس ');
  assert.equal(arLogic.status, 'reject');
  assert.equal(arLogic.reason, 'logic');
  const bracketed = createGuard({ locale: 'en', lines: ['The fee is 50.'], checkWords: true });
  const bracket = bracketed.push('The fee (is ');
  assert.equal(bracket.status, 'reject');
  assert.equal(bracket.reason, 'markup');
  const allowed = createGuard({ locale: 'ar', lines: ['اختر «طلباتي» ثم أكّد.'], checkWords: true });
  assert.equal(allowed.push('اختر «طلباتي» ثم أكّد.').status, 'stream');
  assert.equal(allowed.finish().ok, true);
  const partial = createGuard({ locale: 'en', lines: ['You can cancel before the tanker leaves.'], checkWords: true });
  assert.equal(partial.push('You can canc').status, 'stream');
  assert.equal(partial.push('el before the tanker leaves.').status, 'stream');
  assert.equal(partial.finish().ok, true);
  assert.equal(DISPLAY_WORDS_PER_SECOND, 18);
});

test('a foreign content word stops a line before it is displayed', () => {
  const source = 'فترة الوصول في الطلب المجدول طولها 3 ساعات، والتزام المزوّد يكون بالفترة كاملة لا بدقيقة محددة.';
  const g = createGuard({ locale: 'ar', lines: [source], checkWords: true });
  assert.equal(g.push('فترة الوصول في الطلب المجدول طولها 3 ساعات، والتزام المزوّد يكون بالفترة كاملة لا ').status, 'stream');
  assert.equal(g.push('بدا').status, 'stream');
  const step = g.push('ئية ');
  assert.equal(step.status, 'reject');
  assert.equal(step.reason, 'word');
  const en = createGuard({ locale: 'en', lines: ['The fee is SAR 50.'], checkWords: true });
  assert.equal(en.push('The fee is ').status, 'stream');
  const bad = en.push('cost ');
  assert.equal(bad.status, 'reject');
  assert.equal(bad.reason, 'word');
});

test('line metrics count model, changed, replaced, verbatim and computed lines separately', () => {
  assert.equal(nearestRankMedian([]), null);
  assert.equal(nearestRankMedian([4, 1, 3, 2]), 2);
  assert.equal(nearestRankMedian([1, 2, 3, 4, 5]), 3);
  assert.equal(tokenRate(0, 100), null);
  assert.equal(tokenRate(10, 0), null);
  assert.equal(tokenRate(10, 200), 50);
  const answers = [
    { n: 10, firstMs: 100, elapsedMs: 1000, lines: [
      { sourceText: 'A.', text: 'A.', source: 'model', reason: null, verbatim: false },
      { sourceText: 'B.', text: 'B changed.', source: 'model', reason: null, verbatim: false },
      { sourceText: 'C.', text: 'C.', source: 'policy', reason: 'verbatim', verbatim: true },
    ] },
    { n: 20, firstMs: 300, elapsedMs: 1000, lines: [
      { sourceText: 'D.', text: 'D.', source: 'policy', reason: 'word', verbatim: false },
      { sourceText: 'E.', text: 'E.', source: 'model', reason: null, verbatim: false },
      { sourceText: 'F.', text: 'F.', source: 'computed', reason: 'computed', verbatim: false, computed: true },
    ] },
  ];
  const s = summarizeLineWording(answers);
  assert.deepEqual(s.lines, { selected: 6, sent: 4, model: 3, modelChanged: 1, policy: 2, replaced: 1, verbatim: 1, computed: 1 });
  assert.equal(s.reasons.verbatim, 1);
  assert.equal(s.reasons.word, 1);
  assert.equal(s.reasons.computed, undefined);
  assert.deepEqual(s.checkPassRate, { numerator: 3, denominator: 4, value: 0.75 });
  assert.deepEqual(s.firstTokenMs, { median: 100, n: 2 });
  assert.deepEqual(s.tokensPerSecond, { median: 10, n: 2 });
  assert.deepEqual(s.fullAnswerMs, { median: 1000, n: 2 });
  for (const reason of LINE_REASONS) assert.ok(Object.hasOwn(s.reasons, reason));
});

test('model hosts, load phases, warm-up order and CSPs match the pinned rules', () => {
  const worker = readText('docs/ui/model-worker.mjs');
  const measure = readText('scripts/measure-wording.mjs');
  for (const host of ['huggingface.co', 'us.aws.cdn.hf.co', 'cas-bridge.xethub.hf.co', 'cdn-lfs-us-1.hf.co', 'foo.huggingface.co']) {
    assert.equal(allowedModelHost(host), true, host);
  }
  for (const host of ['evilhf.co', 'evil-hf.co', 'hf.co', 'huggingface.co.evil.com', '']) {
    assert.equal(allowedModelHost(host), false, host);
  }
  assert.equal(loadEventPhase({ status: 'progress', file: 'x' }, true), 'initialize');
  assert.equal(loadEventPhase({ status: 'progress', file: 'x' }, false), 'download');
  assert.equal(loadEventPhase({ status: 'done', file: 'onnx/model_q4f16.onnx_data' }, false), 'initialize');
  assert.equal(loadEventPhase({ status: 'done', file: 'config.json' }, false), 'download');
  assert.ok(worker.includes('allowedModelHost'));
  assert.ok(worker.includes('loadEventPhase'));
  assert.ok(worker.includes('buildLineMessages'));
  assert.ok(worker.includes('isAlwaysVerbatim'));
  assert.ok(worker.includes('checkWords: true'));
  assert.ok(worker.includes('max_new_tokens: 1'));
  const warm = worker.indexOf('max_new_tokens: 1');
  const readyPositions = [...worker.matchAll(/type: 'ready'/g)].map((m) => m.index);
  assert.ok(readyPositions.length > 0 && readyPositions.every((i) => i > warm), 'warm-up must finish before ready');
  assert.ok(worker.includes('MAX_NEW_TOKENS = 140'));
  assert.ok(!worker.includes('/xet-bridge-us/'));
  assert.ok(!measure.includes('/xet-bridge-us/'));
  assert.ok(measure.includes('ALLOWED_HOSTS = allowedModelHost'));
  assert.equal(WORKER_CSP, "default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'none'; connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co https://*.huggingface.co");
});

test('serving enforces the pinned CSPs and wasm content type', async () => {
  const { server, url } = await serve(0);
  try {
    const html = await (await fetch(url)).text();
    assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"/);
    const worker = await fetch(`${url}ui/model-worker.mjs`);
    assert.equal(worker.headers.get('content-security-policy'), WORKER_CSP);
    assert.equal(WORKER_CSP, "default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'none'; connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co https://*.huggingface.co");
    assert.ok(!/['"]unsafe-eval['"]/.test(WORKER_CSP));
    const wasm = await fetch(`${url}vendor/ort-wasm-simd-threaded.asyncify.wasm`, { method: 'HEAD' });
    assert.equal(wasm.headers.get('content-type'), 'application/wasm');
    const manifest = await (await fetch(`${url}vendor/manifest.json`)).json();
    assert.equal(manifest.model.revision, '65693412fd6c53fe9bddcebf5e0a99fa08f2a870');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
