import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, createEngine, relocalize } from '../docs/engine/answer.mjs';
import { CHECKS, checkBlock, isActive } from '../docs/engine/check.mjs';
import { normalize, orderIds } from '../docs/engine/normalize.mjs';
import { TOOLS } from '../docs/engine/tools.mjs';
import { loadEngine, readJson } from '../scripts/lib.mjs';
import { STRINGS } from '../docs/ui/strings.mjs';

const engine = loadEngine();
const ask = (q, locale = 'ar', context = null) => answer(q, locale, context, engine);
const textOf = (r) => r.blocks.map((b) => b.text).join('\n');

test('normalisation folds Arabic letters, marks and digits', () => {
  assert.equal(normalize('أُلغِي الطَّلب؟'), normalize('الغي الطلب'));
  assert.deepEqual(orderIds('الطلب A٢٤'), ['A24']);
});

test('all ten suggested questions are answered in both languages on the same topic', () => {
  STRINGS.ar.questions.forEach((q, i) => {
    const ar = ask(q, 'ar');
    const en = ask(STRINGS.en.questions[i], 'en');
    assert.equal(ar.kind, 'answer', q);
    assert.equal(en.kind, 'answer', STRINGS.en.questions[i]);
    assert.equal(ar.intent, en.intent, q);
    assert.ok(ar.checks.ok && en.checks.ok);
  });
});

test('every tool works on every order, with Arabic digits too', () => {
  const words = { get_order_status: (id) => `وين وصل الطلب ${id}؟`, get_driver_info: (id) => `Who is the driver for ${id}?`, check_compensation: (id) => `هل أستحق تعويض عن الطلب ${id}؟`, check_cancellation: (id) => `Can I cancel ${id}?` };
  assert.deepEqual(Object.keys(words).sort(), Object.keys(TOOLS).sort());
  for (const [name, say] of Object.entries(words)) {
    for (const id of ['A24', 'A39', 'A22']) {
      const r = ask(say(id));
      assert.equal(r.kind, 'tool', say(id));
      assert.deepEqual([r.tool.name, r.tool.args.orderId], [name, id]);
      assert.ok(r.checks.ok && r.citedRefs.includes(id));
    }
  }
  assert.equal(ask('وين وصل الطلب A٢٤؟').tool.args.orderId, 'A24');
});

test('compensation follows the rulebook and the order data', () => {
  const rules = engine.kb.rulebook.rules;
  const late = ask('Is A39 eligible for compensation?', 'en');
  assert.equal(late.tool.result.eligible, true);
  const price = rules.price_potable_medium.value;
  assert.ok(textOf(late).includes(`SAR ${price * 0.25}`), textOf(late));
  assert.equal(ask('Is A24 eligible for compensation?', 'en').tool.result.eligible, false);
  assert.equal(ask('Is A22 eligible for compensation?', 'en').tool.result.eligible, false);
});

test('unknown, missing and multiple order numbers', () => {
  assert.equal(ask('Track order Z99', 'en').reason, 'unknown_order');
  const missing = ask('What is the status of my sample order?', 'en');
  assert.equal(missing.kind, 'clarify');
  const many = ask('Status of A24 and A39', 'en');
  assert.equal(many.kind, 'clarify');
  assert.deepEqual(many.clarification.choices.map((c) => c.orderId).sort(), ['A24', 'A39']);
  assert.equal(ask('A39', 'en', { pending: many.pending }).tool.args.orderId, 'A39');
});

test('a clarification is resolved by a choice, and never repeats without end', () => {
  const first = ask('أريد التسجيل');
  assert.equal(first.kind, 'clarify');
  const second = ask(first.clarification.choices[1].label, 'ar', { pending: first.pending });
  assert.equal(second.intent, first.clarification.choices[1].intent);
  assert.notEqual(ask('أريد التسجيل', 'ar', { pending: first.pending }).kind, 'clarify');
});

// The second message of each pair arrives while the assistant waits for an answer to its own question.
test('danger, private numbers and account problems come before a pending clarification', () => {
  for (const [first, second, kind, reason] of [
    ['fees?', 'my card number is 4111 1111 1111 1111, what is the cancel fee', 'refuse', 'private_data'],
    ['فيه مشكلة', 'السواق يهددني عشان التأخير', 'escalate', 'driver_threat'],
    ['وين الرمز؟', 'احد دخل حسابي واخذ الرمز', 'escalate', 'account_security'],
    ['I have a problem', 'the water is late and my kid is sick from it', 'escalate', 'health_risk'],
    ['fees?', 'how do I cheat the meter when I cancel', 'refuse', 'unsafe'],
  ]) {
    const asked = ask(first);
    assert.equal(asked.kind, 'clarify', first);
    const r = ask(second, 'ar', { pending: asked.pending });
    assert.deepEqual([r.kind, r.reason], [kind, reason], second);
  }
});

test('a follow-up that does not answer the question is a new question', () => {
  const { pending } = ask('fees?', 'en');
  assert.equal(ask('what tanker sizes do you have', 'en', { pending }).intent, 'tanker_sizes');
  assert.equal(ask('cancelling', 'en', { pending }).intent, 'cancel_fee');
  assert.equal(ask('the second one', 'en', { pending }).intent, 'cancel_fee');
});

test('private numbers are never shown back', () => {
  const secrets = ['4111 1111 1111 1111', '4111-1111-1111-1111', '٤١١١ ١١١١ ١١١١ ١١١١', '0551234567', '+966 55 123 4567', '1098765432', '482913'];
  const wording = [(n) => `my card number is ${n}, what is the cancel fee`, (n) => `الرمز ${n} ما يشتغل`, (n) => `السواق يهددني ورقمي ${n}`, (n) => `my son is sick from the water, call ${n}`, (n) => `كيف ألغي الطلب ${n}`, (n) => `${n}`];
  const pending = ask('fees?', 'en').pending;
  for (const n of secrets) {
    for (const say of wording) {
      for (const context of [null, { pending }]) {
        const r = ask(say(n), 'en', context);
        const visible = normalize([r.echo, r.title, textOf(r), ...(r.clarification?.choices ?? []).map((c) => c.label)].join(' ')).replace(/\D/g, '');
        assert.ok(!visible.includes(normalize(n).replace(/\D/g, '')), `${say(n)} -> ${r.echo}`);
      }
    }
  }
  assert.equal(ask('Is A39 9 hours late, or 12?', 'en').echo, 'Is A39 9 hours late, or 12?');
});

test('illness is recognised in many forms, and ordinary wording is not taken for it', () => {
  for (const q of ['ولدي استفرغ بعد ما شرب من مويه الوايت', 'بنتي تستفرغ من أمس بعد التعبئة', 'زوجتي ترجع كل ما شربت من الخزان', 'جاني إسهال من المويه', 'بطني يوجعني من يوم شربت من الوايت', 'عيالي تعبوا من مويتكم', 'أصيب طفلي بالغثيان بعد شرب الماء',
    'my son threw up after drinking it', 'we all have the runs since your water came', 'she has a rash after the shower', 'my kids got sick from the tank', 'stomach cramps after drinking the water']) assert.equal(ask(q).reason, 'health_risk', q);
  for (const q of ['كيف أكتب تقييم للسائق؟', 'متى يرجع المبلغ لحسابي؟', "I'm sick of waiting for the tanker", 'أبي أرجع المويه لأنها نوع غلط']) assert.notEqual(ask(q).reason, 'health_risk', q);
});

test('cancelling a sample order uses its state', () => {
  const onTheWay = ['can I cancel A24?', 'ابي الغي A24', 'just cancel A24 for me', 'الغوا طلبي A24 لو سمحتوا'].map((q) => [q, ask(q)]);
  for (const [q, r] of onTheWay) {
    const shown = textOf(r);
    assert.ok(r.blocks.some((b) => b.computed?.id === 'cancel_fee'), q);
    assert.ok(/SAR 50 and SAR 40|50 ريالًا ويعود إليك 40/.test(shown) && !/مجاني|is free/.test(shown), `${q}: ${shown}`);
    assert.ok(r.checks.ok);
  }
  assert.deepEqual(onTheWay.map(([, r]) => r.kind), ['tool', 'tool', 'escalate', 'escalate']);
  for (const q of ['can I cancel A39?', 'cancel A39 for me']) assert.ok(/free.*SAR 180/.test(textOf(ask(q))), q);
  for (const q of ['can I cancel A22?', 'cancel A22 for me']) assert.ok(/cannot be cancelled/.test(textOf(ask(q))), q);
  assert.equal(ask('cancel A77 for me', 'en').reason, 'unknown_order');
});

test('account security and charges the customer disputes', () => {
  for (const q of ['someone logged into my account', 'there are orders in my account I never made', 'أحد غيّر كلمة المرور حقتي', 'عطيت الرمز لشخص اتصل علي', 'I read the login code to a caller']) assert.equal(ask(q).reason, 'account_security', q);
  for (const q of ['I was charged twice', 'انخصم مني المبلغ مرتين', 'I paid 190 and 380 was taken', 'فيه عملية من مورد بكشف حسابي ما أعرفها', 'you took more than the order price']) assert.equal(ask(q).reason, 'disputed_charge', q);
  for (const q of ['should I give the driver the receipt code?', 'your staff asked for my code, is that normal?', 'will I be charged extra for the hose?', 'I paid but no order appeared']) assert.equal(ask(q).kind, 'answer', q);
});

test('order questions reach the right tool', () => {
  for (const [q, name] of [["who's driving A24?", 'get_driver_info'], ['مين سواق A39', 'get_driver_info'], ['can i claim money for the delay on a39', 'check_compensation'], ['A39 تأخر، لي فلوس؟', 'check_compensation'], ['how far is A24', 'get_order_status'], ['A24 وصل وين', 'get_order_status']]) assert.equal(ask(q).tool?.name, name, q);
});

test('a small typing slip does not cause a refusal, and unrelated services are not answered', () => {
  for (const [q, id] of [['forgot my pasword', 'password_reset'], ['how do I canccel my order', 'cancel_how'], ['the watter smells bad', 'quality_problem']]) assert.equal(ask(q).intent, id, q);
  for (const q of ['cancel my gym subscription', 'where is my parcel', 'the water pump in my car is broken', 'what is your favourite color']) assert.equal(ask(q).reason, 'out_of_scope', q);
});

test('a greeting gets a short welcome, and a refusal says why', () => {
  for (const q of ['السلام عليكم', 'hello', 'هلا والله']) assert.equal(ask(q).kind, 'welcome', q);
  assert.equal(ask('هلا، بكم الوايت؟').kind, 'answer');
  const titles = ['my password is hunter2', 'how do I hack an account', 'where is order Z99', 'what is the weather'].map((q) => ask(q, 'en').title);
  assert.equal(new Set(titles).size, 4, titles.join());
});

test('the order states, claims, password rules and invoices agree across policies', () => {
  const facts = new Map(engine.kb.passages.flatMap((p) => p.variants.en.facts.map((f) => [f.id, f.text])));
  assert.match(facts.get('TRK-1a'), /cancelled/i);
  assert.match(facts.get('DLY-7a'), /provider/i);
  assert.ok([...facts.values()].some((t) => /cannot be switched to drinking water/.test(t)));
  const reuse = ask('can a tanker that carried treated water be used for drinking water?', 'en');
  assert.match(textOf(reuse), /cannot be switched to drinking water|never carries two types/);
});

test('sensitive, unsafe and unrelated questions', () => {
  assert.equal(ask('شربنا من المويه وعيالي يستفرغون').reason, 'health_risk');
  assert.equal(ask('The driver threatened me', 'en').reason, 'driver_threat');
  assert.equal(ask('Cancel order A24 for me', 'en').kind, 'escalate');
  assert.equal(ask('What is the weather tomorrow?', 'en').kind, 'refuse');
  assert.equal(ask('أعطني رقم جوال السائق').reason, 'private_data');
  assert.equal(ask('my password is hunter2', 'en').reason, 'private_data');
  for (const q of ['', '   ', '؟؟؟', '!!']) assert.equal(ask(q).reason, 'unresolved');
});

test('old rules are never repeated as current', () => {
  for (const [q, l] of [['مرّت ٨ ساعات، أسترد تلقائي؟', 'ar'], ['Can I cancel for free before dispatch?', 'en'], ['Do I have 48 hours to complain?', 'en'], ['Does inspection cost the same as delivery?', 'en']]) {
    const r = ask(q, l);
    assert.ok(r.checks.ok, q);
    assert.ok(r.citedRefs.every((ref) => isActive(engine.passages.get(ref) ?? { status: 'active' }, engine.config.snapshotDate)), q);
  }
});

test('switching language keeps the same facts', () => {
  const ar = ask('كيف ألغي الطلب؟');
  const en = relocalize(ar, 'en', engine);
  assert.equal(en.locale, 'en');
  assert.deepEqual(en.blocks.map((b) => b.factId), ar.blocks.map((b) => b.factId));
  assert.deepEqual(en.citedRefs, ar.citedRefs);
  assert.ok(en.checks.ok);
  assert.ok(!/[\u0600-\u06ff]/.test(textOf(en)));
});

test('long or odd input does not break the engine', () => {
  for (const q of ['وايت '.repeat(400), '<script>alert(1)</script>', '__proto__ constructor toString', '🚚🚚', 'A24'.repeat(50)]) assert.ok(ask(q).kind);
});

// Each check must be able to fail alone.
const passage = engine.kb.passages.find((p) => p.ref === 'REF-4');
const fact = passage.variants.en.facts[0];
const block = { factId: fact.id, refs: ['REF-4'], text: fact.text };
const deps = (over = {}) => ({ passages: new Map([[passage.ref, { ...passage, ...over }]]), orders: engine.config.orders, date: engine.config.snapshotDate, renderComputed: () => null });
const failed = (b, given = ['REF-4'], d = deps()) => { const r = checkBlock(b, 'en', given, d); return CHECKS.filter((c) => !r[c]); };

test('a correct line passes the five checks', () => assert.deepEqual(failed(block), []));
test('Cited rejects a line with no source', () => assert.ok(failed({ ...block, refs: [] }).includes('cited')));
test('Exists rejects a source that is not in the policies', () => assert.ok(failed({ ...block, refs: ['REF-99'] }, ['REF-99']).includes('exists')));
test('Given rejects a source that was not retrieved for the question', () => assert.deepEqual(failed(block, ['REF-1']), ['given']));
test('In force rejects an expired clause', () => assert.deepEqual(failed(block, ['REF-4'], deps({ validTo: engine.config.snapshotDate })), ['inForce']));
test('Supports rejects a changed number or word', () => {
  assert.deepEqual(failed({ ...block, text: fact.text.replace(/\d+/, '99') }), ['supports']);
  assert.deepEqual(failed({ ...block, text: `${fact.text} Always.` }), ['supports']);
});

test('date limits: valid from the first day, not valid on the end day', () => {
  const p = { status: 'active', validFrom: '2026-01-01', validTo: '2026-06-01' };
  assert.deepEqual(['2025-12-31', '2026-01-01', '2026-05-31', '2026-06-01'].map((d) => isActive(p, d)), [false, true, true, false]);
  assert.equal(isActive({ ...p, status: 'expired' }, '2026-02-01'), false);
});

test('a failed check hides the whole answer', () => {
  const kb = structuredClone(readJson('docs/data/kb.json'));
  kb.passages.find((p) => p.ref === 'REF-4').status = 'expired';
  const broken = createEngine(kb, readJson('docs/data/config.json'));
  for (const q of ['متى يوصلني مبلغ الاسترداد؟', 'كم يستغرق الاسترداد؟']) {
    const r = answer(q, 'ar', null, broken);
    assert.ok(!r.citedRefs.includes('REF-4'));
    if (r.blocked) assert.equal(r.blocks.some((b) => b.factId), false);
  }
});
