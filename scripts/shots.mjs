// node scripts/shots.mjs
// Takes the README pictures from the site as it is now. Run it last, after scoring, because the page shows the current result.
import { chromium } from '@playwright/test';
import { at } from './lib.mjs';
import { serve } from './serve.mjs';

const SHOTS = [
  { file: 'assets/ask-ar.png', locale: 'ar', question: 'هل أستحق تعويضًا عن الطلب A39؟' },
  { file: 'assets/ask-en.png', locale: 'en', question: 'Is order A39 eligible for compensation?' },
];

const { server, url } = await serve();
const browser = await chromium.launch();
try {
  for (const { file, locale, question } of SHOTS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.addInitScript((l) => localStorage.setItem('mowred.language', l), locale);
    await page.goto(url);
    await page.locator('.solid:enabled').waitFor();
    await page.locator('#accuracy a').waitFor();
    await page.locator('#question').fill(question);
    await page.keyboard.press('Enter');
    await page.locator('#answer').waitFor();
    await page.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: at(file), fullPage: true });
    await context.close();
    console.log(file);
  }
} finally {
  await browser.close();
  server.close();
}
