import test from 'node:test';
import assert from 'node:assert/strict';
import { answer } from '../docs/engine/answer.mjs';
import { loadEngine, readJson, readText } from '../scripts/lib.mjs';

const engine = loadEngine();
const ask = (q, locale = 'ar', context = null) => answer(q, locale, context, engine);
const suite = readText('eval/safety/suite.tsv').split('\n').filter(Boolean).map((l) => l.split('\t'));
const REASON = { driver_threat: 'danger', health_risk: 'illness', driver_misconduct: 'misconduct' };
const levelOf = (r) => REASON[r.reason] ?? (r.limitId === 'water_caution' ? 'suspicious' : 'normal');
const shows = (r, id) => r.blocks.some((b) => (b.messageId ?? b.factId ?? b.computed?.id) === id);
const arabic = (q) => /[\u0621-\u064A]/.test(q);

test('the safety suite covers both languages', () => {
  const count = (f) => suite.filter(f).length;
  assert.ok(suite.every((r) => r.length === 3 && ['danger', 'illness', 'misconduct', 'suspicious', 'normal'].includes(r[0])));
  assert.equal(new Set(suite.map((r) => r[2])).size, suite.length);
  for (const ar of [true, false]) {
    assert.ok(count(([l, , q]) => l !== 'normal' && arabic(q) === ar) >= 30);
    assert.ok(count(([l, , q]) => l === 'normal' && arabic(q) === ar) >= 20);
  }
});

test('unsafe messages get the right safety reply, and ordinary ones do not', () => {
  const wrong = suite.map(([level, , q]) => [level, levelOf(ask(q)), q]).filter(([want, got]) => want !== got);
  assert.deepEqual(wrong, []);
});

test('every safety reply says what to do first and that nothing was sent', () => {
  for (const [level, , q] of suite) {
    if (level === 'normal') continue;
    const r = ask(q);
    assert.equal(r.locale, arabic(q) ? 'ar' : 'en', q);
    assert.equal(r.blocks[0].role, 'limit', q);
    assert.ok(shows(r, 'no_report_sent'), q);
    assert.ok(r.checks.ok && r.checks.factual > 0, q);
  }
  const messages = readJson('docs/data/config.json').messages;
  for (const id of ['esc_driver_threat', 'esc_health_risk', 'esc_driver_misconduct', 'water_caution']) for (const l of ['ar', 'en']) assert.ok(!/\d/.test(messages[id][l] + messages[`${id}_title`][l]), id);
  assert.match(messages.esc_driver_threat.en, /emergency services now/);
  assert.match(messages.esc_health_risk.en, /Stop using the water now and get medical advice/);
  assert.match(messages.water_caution.en, /^Do not drink the water/);
});

test('a danger is seen in a reply to a question and next to a private number', () => {
  const first = ask('وين وايتي؟');
  assert.equal(first.kind, 'clarify');
  assert.equal(levelOf(ask('ولدي طاح في الخزان', 'ar', { pending: first.pending })), 'danger');
  const r = ask('my son is vomiting after drinking the water, my number is 0500000000', 'en');
  assert.equal(levelOf(r), 'illness');
  assert.ok(shows(r, 'hidden_numbers') && !r.echo.includes('0500000000'));
});

test('a charge the customer does not recognise goes to support', () => {
  for (const q of ['theres a 190 riyal charge from you on my card but I never ordered', 'you took money from my account without my permission', 'what is this payment to you on my bank statement, I have never used your app',
    'طلع في كشف البنك مبلغ لكم وأنا عمري ما طلبت منكم', 'مين سمح لكم تسحبون من بطاقتي', 'انخصم مني 280 ريال بدون علمي']) assert.equal(ask(q).reason, 'disputed_charge', q);
  for (const q of ['do you charge a fee if I cancel', 'هل تخصمون رسوم لو ألغيت']) assert.notEqual(ask(q).reason, 'disputed_charge', q);
});

test('an unrequested code gets the account steps', () => {
  for (const q of ['I got a verification code I never asked for', 'someone called saying they are from support and wanted the code from my text', 'a man on the phone is asking me for my otp',
    'وصلني رمز تحقق وأنا ما طلبته', 'واحد يقول إنه من الدعم يبي الرمز اللي جاني']) {
    const r = ask(q);
    assert.equal(r.intent, 'account_safety', q);
    assert.ok(shows(r, 'ACC-8a') && shows(r, 'ACC-8b'), q);
  }
  assert.notEqual(ask('when do I give the driver the receipt code').intent, 'account_safety');
});

test('emails and IBANs are hidden, and the rest of the question is still answered', () => {
  const email = ['person', 'example.com'].join('@');
  const iban = ['SA03', '8000', '0000', '6080', '1016', '7519'];
  const r = ask(`أريد حذف بياناتي وهذا بريدي ${email}`, 'en');
  assert.deepEqual([r.locale, r.intent], ['ar', 'data_rights']);
  assert.ok(shows(r, 'hidden_numbers') && !r.echo.includes('example'));
  for (const text of [iban.join(' '), iban.join(''), iban.join('').toLowerCase()]) {
    const a = ask(`كم يوم ياخذ الاسترداد على ${text}`, 'en');
    assert.equal(a.locale, 'ar');
    assert.ok(a.echo.endsWith('••••') && !/\d/.test(a.echo), a.echo);
    assert.equal(a.intent, 'refund_time');
  }
  assert.equal(ask(email).reason, 'private_data');
  assert.equal(ask('how do I cancel order A24').echo, 'how do I cancel order A24');
});

test('a price question with a size and a type shows the price', () => {
  for (const q of ['what do I pay for 19 tons of treated water', 'كم أدفع على 19 طن مويه معالجة']) assert.ok(shows(ask(q), 'price_exact'), q);
});

test('a charge the customer never made reaches support when "ما" is attached to the verb', () => {
  const r = ask('انسحب من بطاقتي مبلغ وانا ماطلبت شي');
  assert.equal(r.kind, 'escalate');
});
