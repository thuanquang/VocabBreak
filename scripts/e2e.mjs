#!/usr/bin/env node
// End-to-end smoke test: loads the built extension into Playwright's Chromium, walks
// onboarding, triggers a real break on a local "quiz site", answers questions, and
// saves screenshots to e2e-artifacts/. Run via `npm run e2e` (builds the e2e variant first).
//
// The quiz site is a tiny local server mapped to quiz.test via host-resolver rules,
// so nothing leaves the machine.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, '.output', 'chrome-mv3-e2e');
const out = join(root, 'e2e-artifacts');
mkdirSync(out, { recursive: true });
const theme = process.argv.includes('--dark') ? 'dark' : 'light';
const shot = (page, name) => page.screenshot({ path: join(out, `${theme}-${name}.png`) });

const html = `<!doctype html><html><head><title>Fake video site</title>
<style>body{font:16px system-ui;margin:0;background:#0f0f0f;color:#eee}header{padding:14px 20px;background:#181818}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:20px}.v{aspect-ratio:16/9;background:linear-gradient(135deg,#3a3a3a,#1d1d1d);border-radius:12px}</style>
</head><body><header><b>FakeTube</b> — a stand-in for a distracting site</header><main>${'<div class="v"></div>'.repeat(9)}</main>
<script>document.addEventListener('keydown',e=>{window.__keys=(window.__keys||0)+1})</script></body></html>`;
const server = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const userDataDir = join(tmpdir(), `vb-e2e-${Date.now()}`);
const ctx = await chromium.launchPersistentContext(userDataDir, {
  headless: false,
  colorScheme: theme,
  viewport: { width: 1280, height: 860 },
  args: [
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    `--host-resolver-rules=MAP quiz.test 127.0.0.1:${port}`,
    '--headless=new',
  ],
});

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exitCode = 1;
};

try {
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  console.log('extension id', id);
  const errors = [];
  sw.on('console', (m) => m.type() === 'error' && errors.push(`sw: ${m.text()}`));

  // Onboarding opens automatically on install.
  await new Promise((r) => setTimeout(r, 800));
  let app = ctx.pages().find((p) => p.url().includes('/app.html'));
  app ??= await ctx.newPage();
  app.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  app.on('console', (m) => m.type() === 'error' && errors.push(`app: ${m.text()}`));
  await app.goto(`chrome-extension://${id}/app.html#/welcome`);
  await app.waitForSelector('.welcome-pane h1');
  await app.waitForTimeout(600);
  await shot(app, '01-welcome');

  const cont = () => app.getByRole('button', { name: /Continue/ }).click();
  await app.getByRole('button', { name: /Set up/ }).click();
  await app.waitForTimeout(300);
  await shot(app, '02-language');
  await cont();
  await app.getByRole('button', { name: /A1/ }).click();
  await app.waitForTimeout(250);
  await shot(app, '03-level');
  await cont();
  await shot(app, '04-sites');
  await cont();
  await app.getByRole('button', { name: '10 min' }).click();
  await shot(app, '05-rhythm');
  await cont();
  await shot(app, '06-access');
  await cont();
  await app.waitForSelector('text=all set');
  await shot(app, '07-done');

  // Today, Words, Progress, Settings, Account
  for (const [route, name] of [
    ['today', '08-today'],
    ['words', '09-words'],
    ['progress', '10-progress'],
    ['settings', '11-settings'],
    ['account', '12-account'],
  ]) {
    await app.goto(`chrome-extension://${id}/app.html#/${route}`);
    await app.waitForTimeout(700);
    await shot(app, name);
  }

  // Practice round
  await app.goto(`chrome-extension://${id}/app.html#/practice`);
  await app.getByRole('button', { name: /Start a round/ }).click();
  await app.waitForSelector('.vb-quiz .card');
  await app.waitForTimeout(500);
  await shot(app, '13-practice-question');
  await answerOnce(app);
  await app.waitForTimeout(700);
  await shot(app, '14-practice-feedback');

  // Popup (rendered as a page)
  const popup = await ctx.newPage();
  popup.on('pageerror', (e) => errors.push(`popup: ${e.message}`));
  await popup.setViewportSize({ width: 360, height: 600 }); // Chrome's popup maximum
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForSelector('.pop-head');
  await popup.waitForTimeout(400);
  console.log('popup content height', await popup.evaluate(() => document.documentElement.scrollHeight));
  await shot(popup, '15-popup');

  // A real break on the quiz site.
  const site = await ctx.newPage();
  site.on('pageerror', (e) => errors.push(`site: ${e.message}`));
  await site.goto('http://quiz.test/');
  await site.bringToFront();
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, penaltySeconds: 5, questionsPerBreak: 2, blockList: [...settings.blockList, 'quiz.test'] } });
    const s = (await chrome.storage.local.get('engine')).engine;
    s.nextDueAt = Date.now() - 1000;
    await chrome.storage.local.set({ engine: s });
  });
  // Trigger a tick by reloading (tabs.onUpdated → complete).
  await site.reload();
  const host = site.locator('vocabbreak-overlay');
  await host.waitFor({ state: 'attached', timeout: 10_000 });
  await site.waitForTimeout(1200);
  await shot(site, '16-break-question');

  // Closed shadow root: the page cannot reach inside.
  const open = await site.evaluate(() => document.querySelector('vocabbreak-overlay')?.shadowRoot ?? null);
  if (open !== null) fail('shadow root is reachable from the page');
  // The page is inert and its key handlers don't fire.
  const inert = await site.evaluate(() => document.body.inert);
  if (!inert) fail('page body is not inert during a break');

  // Removing the overlay brings it straight back.
  await site.evaluate(() => document.querySelector('vocabbreak-overlay')?.remove());
  await site.waitForTimeout(300);
  if (!(await site.evaluate(() => !!document.querySelector('vocabbreak-overlay')))) fail('overlay did not re-attach after removal');

  // Answer through the keyboard. The first answer is deliberately wrong (penalty path),
  // then the right answers are read from the worker's answer key.
  await site.keyboard.press(String(((await answerIndex(sw)) ?? 0) === 0 ? 2 : 1));
  await site.waitForTimeout(900);
  await shot(site, '17-break-wrong');
  const leaked = await site.evaluate(() => window.__keys ?? 0);
  if (leaked) fail(`${leaked} key events leaked to the page`);
  await site.waitForTimeout(5600); // penalty (5 s in this run)
  await shot(site, '18-break-penalty-over');
  await site.keyboard.press('Enter');
  await site.waitForTimeout(800);

  for (let i = 0; i < 8; i++) {
    if (await site.evaluate(() => !document.querySelector('vocabbreak-overlay'))) break;
    const key = await answerKey(sw);
    if (!key) {
      // Between questions or on the summary card.
      await site.keyboard.press('Enter');
      await site.waitForTimeout(700);
      continue;
    }
    if (key.idx != null && key.idx >= 0) await site.keyboard.press(String(key.idx + 1));
    else {
      await site.keyboard.type(key.accepted ?? 'x');
      await site.keyboard.press('Enter');
    }
    await site.waitForTimeout(900);
    if (i === 0) await shot(site, '19-break-correct');
    await site.keyboard.press('Enter');
    await site.waitForTimeout(900);
    if (await site.evaluate(() => !!document.querySelector('vocabbreak-overlay'))) await shot(site, `20-break-step-${i}`);
  }
  await site.waitForTimeout(7000); // the summary closes itself
  if (await site.evaluate(() => !!document.querySelector('vocabbreak-overlay'))) fail('overlay still open after finishing the break');
  if (await site.evaluate(() => document.body.inert)) fail('page still inert after the break');
  await shot(site, '21-after-break');

  if (errors.length) {
    console.log('errors:\n  ' + errors.join('\n  '));
  }
  console.log(process.exitCode ? 'E2E finished with failures' : 'E2E OK', '→', out);
} finally {
  await ctx.close();
  server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

async function answerOnce(page) {
  const typing = await page.$('.vb-quiz .type-field, .vb-quiz .blank-input');
  if (typing) {
    await typing.fill('test');
    await page.keyboard.press('Enter');
  } else {
    await page.click('.vb-quiz .choice >> nth=0');
  }
}

async function answerKey(sw) {
  return sw.evaluate(async () => {
    const e = (await chrome.storage.local.get('engine')).engine;
    const cur = e?.scheduled?.current;
    if (!cur) return null;
    const idx = cur.question.choices ? cur.question.choices.findIndex((c) => c.id === cur.key.choiceId) : null;
    return { idx, accepted: cur.key.accepted?.[0] ?? null };
  });
}

async function answerIndex(sw) {
  return (await answerKey(sw))?.idx ?? null;
}
