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
  viewport: { width: 1280, height: 800 }, // the Web Store screenshot size,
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

  // ── Your own words: add, edit, export, reset, import, delete ──
  const W = 'quokkaish';
  await app.goto(`chrome-extension://${id}/app.html#/words`);
  await app.getByRole('button', { name: 'Add a word' }).first().click();
  const form = app.getByRole('dialog');
  await form.getByLabel('Word or phrase').fill(W);
  await form.getByLabel('Meaning in Vietnamese').fill('vui vẻ như chuột túi');
  await form.getByLabel('Meaning in English').fill('cheerful like a quokka');
  await form.getByLabel('Example sentence').fill('She was quokkaish all morning.');
  await form.getByRole('button', { name: 'Add to my words' }).click();
  await form.waitFor({ state: 'detached' });
  let mine = await myWords(app);
  if (!mine.some((w) => w.word === W && w.def === 'cheerful like a quokka')) fail('added word was not saved');
  await app.getByRole('button', { name: new RegExp(W) }).click();
  await app.getByRole('button', { name: 'Edit' }).click();
  await form.getByLabel('Meaning in English').fill('cheerful, like a quokka');
  await form.getByRole('button', { name: 'Save' }).click();
  await form.waitFor({ state: 'detached' });
  mine = await myWords(app);
  if (!mine.some((w) => w.word === W && w.def === 'cheerful, like a quokka')) fail('edited word was not saved');
  await shot(app, '22-words-mine');

  // Settings: a level card, the theme and strict mode all save.
  await app.goto(`chrome-extension://${id}/app.html#/settings`);
  await app.getByRole('button', { name: /^C1/ }).click();
  await app.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  await app.getByRole('switch', { name: 'Strict mode' }).click();
  await app.waitForTimeout(400);
  let st = await settings(sw);
  if (!st.levels.includes('C1')) fail('level choice did not save');
  if (st.theme !== 'dark') fail('theme did not save');
  if (!st.strictMode) fail('strict mode did not save');

  // Strict mode: no pausing, from the popup or the API.
  const strictPop = await ctx.newPage();
  await strictPop.goto(`chrome-extension://${id}/popup.html`);
  await strictPop.waitForSelector('.pop-head');
  if (!(await strictPop.getByRole('button', { name: 'Pause' }).isDisabled())) fail('pause is clickable in strict mode');
  const strictPause = await rpcFrom(strictPop, 'engine.pause', 30);
  if (strictPause.ok) fail('engine.pause succeeded in strict mode');
  await strictPop.close();

  await app.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Match system' }).click();
  await app.getByRole('button', { name: /^C1/ }).click();
  await app.getByRole('switch', { name: 'Strict mode' }).click();
  await app.waitForTimeout(400);
  st = await settings(sw);
  if (st.levels.includes('C1') || st.theme !== 'system' || st.strictMode) fail('settings did not switch back');

  // Export a backup through the button.
  const [download] = await Promise.all([app.waitForEvent('download'), app.getByRole('button', { name: 'Export backup' }).click()]);
  const backup = join(userDataDir, 'backup.json');
  await download.saveAs(backup);
  const xpBefore = (await rpcFrom(app, 'dashboard.get')).value.stats.xp;

  // Reset progress (type RESET), then bring it back by importing the backup.
  await app.getByRole('button', { name: 'Reset progress' }).click();
  const resetDialog = app.getByRole('dialog');
  if (!(await resetDialog.getByRole('button', { name: 'Reset progress' }).isDisabled())) fail('reset is allowed before typing RESET');
  await resetDialog.getByRole('textbox').fill('reset');
  await resetDialog.getByRole('button', { name: 'Reset progress' }).click();
  await resetDialog.waitFor({ state: 'detached' });
  if ((await myWords(app)).some((w) => w.word === W)) fail('reset kept the custom word');
  if ((await rpcFrom(app, 'dashboard.get')).value.stats.xp !== 0) fail('reset kept the XP');

  await app.locator('input[type=file]').setInputFiles(backup);
  await app.getByText('Backup imported.').waitFor();
  if (!(await myWords(app)).some((w) => w.word === W)) fail('import did not restore the custom word');
  if ((await rpcFrom(app, 'dashboard.get')).value.stats.xp !== xpBefore) fail('import did not restore the XP');
  await app.locator('input[type=file]').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await app.getByText('That file isn’t a VocabBreak backup.').waitFor();

  // Delete the word through the confirm dialog.
  await app.goto(`chrome-extension://${id}/app.html#/words`);
  await app.getByRole('button', { name: new RegExp(W) }).click();
  await app.getByRole('button', { name: 'Delete' }).click();
  await app.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await app.getByRole('dialog').waitFor({ state: 'detached' });
  if ((await myWords(app)).some((w) => w.word === W)) fail('delete did not remove the word');

  // Right-click "Add to VocabBreak" stores the selection and opens the form prefilled.
  await sw.evaluate(() => chrome.storage.session.set({ pendingWord: 'blanket' }));
  await app.goto(`chrome-extension://${id}/app.html#/words/add`);
  const prefilled = await app.getByRole('dialog').getByLabel('Word or phrase').inputValue();
  if (prefilled !== 'blanket') fail(`selected word not prefilled (got "${prefilled}")`);
  await app.getByRole('dialog').getByText('already in the A2 deck').waitFor({ timeout: 8000 }).catch(() => fail('lookup did not spot the deck word'));
  await app.getByRole('button', { name: 'Cancel' }).click();

  // Popup (rendered as a page)
  const popup = await ctx.newPage();
  popup.on('pageerror', (e) => errors.push(`popup: ${e.message}`));
  await popup.setViewportSize({ width: 360, height: 600 }); // Chrome's popup maximum
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForSelector('.pop-head');
  await popup.waitForTimeout(400);
  console.log('popup content height', await popup.evaluate(() => document.documentElement.scrollHeight));
  await shot(popup, '15-popup');

  // Pause for 30 minutes, then resume.
  await popup.getByRole('button', { name: 'Pause' }).click();
  await popup.getByRole('menuitem', { name: '30 minutes' }).click();
  await popup.getByRole('button', { name: 'Resume' }).waitFor();
  const paused = (await engineState(sw)).pausedUntil - Date.now();
  if (paused < 29 * 60_000 || paused > 31 * 60_000) fail(`pause length off (${Math.round(paused / 1000)} s)`);
  const shown = await popup.locator('.hero .big').textContent();
  if (!/^(30:00|29:[0-5]\d)$/.test(shown.trim())) fail(`paused countdown shows ${shown}`);
  await shot(popup, '15b-popup-paused');
  await popup.getByRole('button', { name: 'Resume' }).click();
  await popup.getByRole('button', { name: 'Pause' }).waitFor();
  if ((await engineState(sw)).pausedUntil > Date.now()) fail('resume did not clear the pause');

  // A real break on the quiz site.
  // The site is already open before it's added to the list (the case where it can't get the
  // site script by loading), and stays open: no reload, no tab event.
  const site = await ctx.newPage();
  site.on('pageerror', (e) => errors.push(`site: ${e.message}`));
  await site.goto('http://quiz.test/');
  await site.bringToFront();
  const heapBefore = await jsHeap(site);

  // Add the quiz site through the real settings call, which registers the site script there.
  const st0 = await settings(sw);
  const upd = await rpcFrom(app, 'settings.update', { penaltySeconds: 5, questionsPerBreak: 2, blockList: [...st0.blockList, 'quiz.test'] });
  if (!upd.ok) fail(`settings.update failed: ${upd.error}`);
  let registered = [];
  for (let i = 0; i < 20 && !registered.some((m) => m.includes('quiz.test')); i++) {
    await app.waitForTimeout(100);
    registered = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((c) => c.matches).flat());
  }
  if (!registered.some((m) => m.includes('quiz.test'))) fail(`site script not registered for quiz.test (${registered})`);
  if (registered.some((m) => m === '<all_urls>' || m === '*://*/*')) fail('site script registered everywhere');
  // The once-a-minute alarm is gone; only the wake alarm (and sync, when signed in) exist.
  const alarms = await sw.evaluate(async () => (await chrome.alarms.getAll()).map((a) => a.name));
  if (alarms.includes('vb-tick')) fail('the per-minute alarm still exists');
  if (!alarms.includes('vb-wake')) fail(`no wake alarm (${alarms})`);

  // Make the break come due in 4 s, then just wait: the page's own script asks for it.
  await sw.evaluate(async () => {
    const at = Date.now() + 4000;
    const s = (await chrome.storage.local.get('engine')).engine;
    s.nextDueAt = at;
    await chrome.storage.local.set({ engine: s, vbDueAt: at });
  });
  // A lock left behind by an earlier copy of the extension (reloaded mid-break) must not
  // survive this break.
  await site.evaluate(() => {
    document.body.inert = true;
    document.body.setAttribute('data-vocabbreak-lock', '');
  });
  const host = site.locator('vocabbreak-overlay');
  if (await site.evaluate(() => !!document.querySelector('vocabbreak-overlay'))) fail('break showed before it was due');
  await host.waitFor({ state: 'attached', timeout: 12_000 });
  await site.waitForTimeout(1200);
  await shot(site, '16-break-question');
  // Only the font subsets the card draws are fetched, from files rather than the script.
  const fontState = await site.evaluate(() => [...document.fonts].filter((f) => f.family.includes('VB')).map((f) => f.status));
  const fontsLoaded = fontState.filter((x) => x === 'loaded').length;
  console.log(`fonts: ${fontsLoaded} of ${fontState.length} faces loaded`);
  if (!fontsLoaded) fail('no break-card fonts loaded');
  if (fontsLoaded === fontState.length) fail('every font face loaded: unicode-range laziness is not working');
  console.log(`page JS heap: ${heapBefore} KB before the break, ${await jsHeap(site)} KB during`);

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

  // "Break now" (popup button and toolbar menu) starts a break on the open site; skip it.
  await site.bringToFront();
  const now = await rpcFrom(popup, 'engine.breakNow');
  if (!now.ok || !now.value.started) fail(`break now did not start (${JSON.stringify(now)})`);
  await host.waitFor({ state: 'attached', timeout: 10_000 });
  await site.waitForTimeout(900);
  const skipsBefore = (await engineState(sw)).skips.used;
  await clickInOverlay(site, 'Skip this break');
  await site.waitForTimeout(1200);
  if (await site.evaluate(() => !!document.querySelector('vocabbreak-overlay'))) fail('skip did not close the break');
  if ((await engineState(sw)).skips.used !== skipsBefore + 1) fail('skip was not counted');
  if (await site.evaluate(() => document.body.inert)) fail('page still inert after skipping');

  // Strict mode: the next break has no skip button.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, strictMode: true } });
  });
  await site.bringToFront();
  await rpcFrom(popup, 'engine.breakNow');
  await host.waitFor({ state: 'attached', timeout: 10_000 });
  await site.waitForTimeout(900);
  if (await overlayHasText(site, 'Skip this break')) fail('skip offered in strict mode');
  await shot(site, '23-break-strict');

  if (errors.length) {
    console.log('errors:\n  ' + errors.join('\n  '));
  }
  console.log(process.exitCode ? 'E2E finished with failures' : 'E2E OK', '→', out);
} finally {
  await ctx.close();
  server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

async function jsHeap(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('Performance.enable');
    const { metrics } = await cdp.send('Performance.getMetrics');
    return Math.round(metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1024);
  } finally {
    await cdp.detach();
  }
}

async function rpcFrom(page, method, ...params) {
  return page.evaluate(
    async ([method, params]) => {
      const res = await chrome.runtime.sendMessage({ vbRpc: true, method, params });
      return res ?? { ok: false, error: 'no response' };
    },
    [method, params],
  );
}

async function myWords(page) {
  const r = await rpcFrom(page, 'words.list');
  return (r.value ?? []).filter((w) => w.source === 'custom');
}

async function settings(sw) {
  return sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
}

async function engineState(sw) {
  return sw.evaluate(async () => (await chrome.storage.local.get('engine')).engine);
}

/** Pages can't see into the closed shadow root, but DevTools can: find a button by text and click its centre. */
async function overlayButton(page, text) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const textOf = (n) => (n.nodeType === 3 ? n.nodeValue : '') + (n.children ?? []).map(textOf).join('') + (n.shadowRoots ?? []).map(textOf).join('');
    let found = null;
    const walk = (n) => {
      if (found) return;
      if (n.nodeName === 'BUTTON' && textOf(n).includes(text)) found = n;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) walk(c);
    };
    walk(root);
    if (!found) return null;
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: found.backendNodeId });
    const q = model.border;
    return { x: (q[0] + q[4]) / 2, y: (q[1] + q[5]) / 2 };
  } finally {
    await cdp.detach();
  }
}

async function overlayHasText(page, text) {
  return !!(await overlayButton(page, text));
}

async function clickInOverlay(page, text) {
  const at = await overlayButton(page, text);
  if (!at) return fail(`no "${text}" button in the break card`);
  await page.mouse.click(at.x, at.y);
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
