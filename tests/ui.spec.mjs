import { test, expect } from '@playwright/test';
import { answer } from '../docs/engine/answer.mjs';
import { STRINGS } from '../docs/ui/strings.mjs';
import { loadEngine } from '../scripts/lib.mjs';

const engine = loadEngine();
const ready = (page) => expect(page.locator('.solid')).toBeEnabled();
const ask = async (page, q) => { await page.locator('#question').fill(q); await page.keyboard.press('Enter'); await expect(page.locator('#answer')).toBeVisible(); };
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  page.problems = [];
  page.on('console', (m) => { if (m.type() === 'error') page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push(e.message));
});

for (const locale of ['ar', 'en']) {
  test(`suggested questions show the engine's answer (${locale})`, async ({ page }) => {
    await page.goto('');
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    if (locale === 'en') await page.locator('#language').click();
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    for (const q of STRINGS[locale].questions) {
      await page.locator('.top button', { hasText: q }).click();
      const want = answer(q, locale, null, engine);
      await expect(page.locator('#answer-title')).toHaveText(want.title);
      await expect(page.locator('#answer-title')).toBeFocused();
      const shown = await page.locator('#answer').innerText();
      for (const b of want.blocks) expect(shown).toContain(b.text);
      await expect(page.locator('.sources li[id]')).toHaveCount(want.citedRefs.length);
      await noSideScroll(page);
      await ask(page, q);
      await expect(page.locator('#answer-title')).toHaveText(want.title);
    }
    expect(requests).toEqual([]);
    expect(page.problems).toEqual([]);
  });
}

test('a source opens in place, links to its clause and back', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('.cite').first().click();
  await expect(page.locator('#source-1 details')).toHaveAttribute('open', '');
  await page.locator('#source-1 a').click();
  await expect(page).toHaveURL(/#policies\/[A-Z]{3}-\d+$/);
  await expect(page.locator('.clause.target')).toBeInViewport();
  await page.locator('.back').click();
  await expect(page.locator('#answer')).toBeVisible();
});

test('a clause link works when opened directly', async ({ page }) => {
  await page.goto('#policies/REF-3');
  await expect(page.locator('#at-REF-3')).toBeInViewport();
  await expect(page.locator('#at-REF-3')).toHaveClass(/target/);
  await expect(page.locator('.policy')).toHaveCount(14);
  await noSideScroll(page);
});

test('clarification, sample orders, referral and refusal', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await ask(page, 'أريد التسجيل');
  await expect(page.locator('.card')).toHaveClass(/clarify/);
  await page.locator('.choices button').first().click();
  await expect(page.locator('.card')).toHaveClass(/answer/);
  await page.locator('.chip', { hasText: 'A39' }).click();
  await expect(page.locator('.card')).toHaveClass(/tool/);
  await expect(page.locator('.demo')).toBeVisible();
  await ask(page, 'الغي لي الطلب A24');
  await expect(page.locator('.card')).toHaveClass(/escalate/);
  await ask(page, 'وش عاصمة اليابان؟');
  await expect(page.locator('.card')).toHaveClass(/refuse/);
  await page.locator('a[href="#score"]').first().click();
  const session = page.locator('.session');
  await expect(session).toContainText('2 من 4');
  await expect(session).toContainText('1 من 4');
});

test('keyboard, blank question and new question', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await page.keyboard.press('Tab');
  await expect(page.locator('#skip')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.locator('.solid').click();
  await expect(page.locator('#question')).toBeFocused();
  await expect(page.locator('#answer')).toHaveCount(0);
  await page.locator('#question').fill('سطر');
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('#answer')).toHaveCount(0);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('.feedback .plain').click();
  await expect(page.locator('#question')).toBeFocused();
});

test('votes can change, language changes are not counted, reset clears', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('#vote-helpful').click();
  await page.locator('#vote-unhelpful').click();
  await expect(page.locator('#vote-helpful')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#language').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#answer-title')).toHaveText(/^[A-Z]/);
  await page.locator('a[href="#score"]').first().click();
  await expect(page.locator('.session')).toContainText('1 of 1');
  await expect(page.locator('.session')).toContainText('0 of 1');
  await page.locator('.session button').click();
  await expect(page.locator('.session')).not.toContainText('1 of 1');
});

test('the question is not kept in the address, storage or cookies', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await ask(page, 'my secret garden needs water, how do I order?');
  const kept = await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }, document.cookie]));
  expect(kept).not.toContain('garden');
  await ask(page, 'my password is hunter2');
  await expect(page.locator('main')).not.toContainText('hunter2');
});

test('private numbers in a reply are not shown back', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await page.locator('#language').click();
  await ask(page, 'fees?');
  await expect(page.locator('.card')).toHaveClass(/clarify/);
  await ask(page, 'my card number is 4111 1111 1111 1111, what is the cancel fee');
  await expect(page.locator('.card')).toHaveClass(/refuse/);
  await ask(page, 'the driver threatened me, my number is 0551234567');
  await expect(page.locator('.card')).toHaveClass(/escalate/);
  const shown = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll('textarea')].map((x) => x.value).join());
  expect(shown).not.toContain('4111');
  expect(shown).not.toContain('0551234567');
});

test('a greeting is welcomed and not counted', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await ask(page, 'السلام عليكم');
  await expect(page.locator('.kind')).toHaveText(STRINGS.ar.kinds.welcome);
  await expect(page.locator('.feedback')).toHaveCount(0);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('a[href="#score"]').first().click();
  await expect(page.locator('.session')).toContainText('1 من 1');
});

test('an unknown stored language does not blank the page', async ({ page }) => {
  for (const value of ['constructor', '__proto__', 'fr', '']) {
    await page.addInitScript((v) => localStorage.setItem('mowred.language', v), value);
    await page.goto('');
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  }
  expect(page.problems).toEqual([]);
});

test('theme follows the system, then the choice, and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe('rgb(8, 23, 34)');
  await page.locator('#theme').click();
  expect(await background()).toBe('rgb(237, 243, 248)');
  await page.reload();
  expect(await background()).toBe('rgb(237, 243, 248)');
});

test('a failed policy load can be retried', async ({ page }) => {
  let fail = true;
  await page.route('**/data/kb.json', (r) => (fail ? r.abort() : r.continue()));
  await page.goto('');
  await expect(page.locator('.notice.error')).toBeVisible();
  await expect(page.locator('.solid')).toBeDisabled();
  fail = false;
  await page.locator('.notice.error button').click();
  await ready(page);
  await ask(page, 'كيف ألغي الطلب؟');
});

test('a missing scorecard and blocked storage do not stop answers', async ({ page }) => {
  await page.addInitScript(() => {
    for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { get() { throw new Error('blocked'); } });
  });
  await page.route('**/data/scorecard.json', (r) => r.fulfill({ status: 500 }));
  await page.goto('');
  await ready(page);
  await ask(page, 'كيف ألغي الطلب؟');
  await page.locator('nav a[href="#score"]').click();
  await expect(page.locator('.notice')).toBeVisible();
  await expect(page.locator('.session')).toContainText('1 من 1');
});

test('the scorecard shows measured and unmeasured states', async ({ page }) => {
  const card = { status: 'not_measured', split: 'round2', targets: { answerAccuracy: 0.85, browserP95Ms: 300 }, history: [{ round: 1, answerAccuracy: { numerator: 78, denominator: 108, value: 78 / 108 } }] };
  await page.route('**/data/scorecard.json', (r) => r.fulfill({ json: card }));
  await page.goto('#score');
  await expect(page.locator('.figure')).toHaveText(STRINGS.ar.notMeasured);
  await expect(page.locator('.history')).toContainText('الجولة الأولى: 72.2% (78 من 108)');
  const r = (n, d) => ({ numerator: n, denominator: d, value: d ? n / d : null });
  const group = { answerAccuracy: r(40, 54), allCases: r(60, 80) };
  const search = { hit1: r(60, 96), hit5: r(80, 96), mrr5: { sum: 67.2, n: 96, value: 0.7 } };
  Object.assign(card, { status: 'measured', commit: 'abcdef1234567', correction: { rows: 1, before: r(121, 160), after: r(122, 160) }, seen: [{ round: 1, answerAccuracy: r(100, 108), allCases: r(150, 160) }], metrics: { answerAccuracy: r(81, 108), refusalAccuracy: r(20, 24), citationValidity: r(130, 130), allCases: r(121, 160), falseRefusals: r(5, 108) },
    byLanguage: { ar: group, en: group }, byDomain: { refund: group, privacy: { answerAccuracy: r(0, 0), allCases: r(0, 0) } }, retrieval: { overall: { bm25: search, vectors: search, hybrid: search } } });
  await page.reload();
  await expect(page.locator('.figure')).toContainText('75.0%');
  await expect(page.locator('.figure')).toContainText('81/108');
  await expect(page.locator('.history')).toContainText('72.2%');
  await expect(page.locator('.frozen')).toContainText('abcdef1');
  await page.locator('.how summary').click();
  await expect(page.locator('.how')).toContainText('121 من 160');
  await expect(page.locator('.how')).toContainText('122 من 160');
  await expect(page.locator('.how h3')).toHaveText(STRINGS.ar.seen);
  const heads = await page.locator('main th[scope="col"]').allInnerTexts();
  expect(heads.filter((x) => !x.trim())).toEqual([]);
  await noSideScroll(page);
  expect(page.problems).toEqual([]);
});

test('each safety reply leads with what to do and says nothing was sent', async ({ page }) => {
  await page.goto('');
  await ready(page);
  for (const [q, title, line] of [['طفلي طاح في الخزان', 'اتصل بالطوارئ الآن', 'ابتعد عن مصدر الخطر'], ['عيالي مسهلين من المويه', 'واستشر طبيبًا', 'أوقف استخدام المياه الآن'],
    ['المويه طعمها غريب، نقدر نشربها؟', 'لا تشرب هذه المياه', 'حتى تُفحص'], ['السواق يعاكس بنتي', 'سلوك خطير أو مزعج', 'لا ترد على السائق']]) {
    await ask(page, q);
    await expect(page.locator('#answer-title')).toContainText(title);
    await expect(page.locator('#answer .key').first()).toContainText(line);
    await expect(page.locator('#answer .referral').last()).toContainText('لم يُرسل أي بلاغ');
  }
  expect(page.problems).toEqual([]);
});

test('controls are at least 44 pixels high on a phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.goto('');
  await ready(page);
  await ask(page, 'كيف ألغي الطلب؟');
  const small = await page.locator('button, header a').evaluateAll((all) => all.filter((x) => x.getBoundingClientRect().height < 43.5).map((x) => x.textContent));
  expect(small).toEqual([]);
});
