#!/usr/bin/env node
// Web Store assets: copies the chosen e2e screenshots (1280x800) into store/screenshots/ and
// renders the 440x280 promo tile with the extension's own fonts and colours.
// Run `npm run e2e` and `npm run e2e -- --dark` first.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = join(root, 'e2e-artifacts');
const out = join(root, 'store');
mkdirSync(join(out, 'screenshots'), { recursive: true });

const SHOTS = [
  ['light-16-break-question', '1-break'],
  ['light-19-break-correct', '2-feedback'],
  ['dark-13-practice-question', '3-practice-dark'],
  ['light-09-words', '4-words'],
];
for (const [from, to] of SHOTS) {
  const src = join(art, `${from}.png`);
  if (!existsSync(src)) throw new Error(`missing ${src}: run the e2e tests first`);
  copyFileSync(src, join(out, 'screenshots', `${to}.png`));
}

// Inlined: a page set with setContent can't load file:// fonts.
const font = (pkg, file) =>
  `data:font/woff2;base64,${readFileSync(join(root, 'node_modules', pkg, 'files', file)).toString('base64')}`;
const html = `<!doctype html><html><head><style>
@font-face { font-family: F; src: url(${font('@fontsource-variable/fraunces', 'fraunces-latin-opsz-normal.woff2')}); font-weight: 100 900; }
@font-face { font-family: F; font-style: italic; src: url(${font('@fontsource-variable/fraunces', 'fraunces-latin-opsz-italic.woff2')}); font-weight: 100 900; }
@font-face { font-family: S; src: url(${font('@fontsource/be-vietnam-pro', 'be-vietnam-pro-latin-500-normal.woff2')}); font-weight: 500; }
* { margin: 0; box-sizing: border-box; }
body { width: 440px; height: 280px; background: #f6f1e6; color: #1b1814; font-family: S; overflow: hidden; position: relative; }
.mark { position: absolute; left: 32px; top: 30px; width: 40px; height: 40px; }
.brand { position: absolute; left: 82px; top: 36px; font: 600 22px/28px F; letter-spacing: -0.01em; }
h1 { position: absolute; left: 32px; top: 96px; font: 600 48px/1 F; letter-spacing: -0.015em; word-spacing: 0.04em; font-variation-settings: 'opsz' 72; }
h1 em { color: #c83e22; font-style: italic; font-weight: 500; }
p { position: absolute; left: 32px; top: 170px; width: 380px; font-size: 15px; line-height: 1.45; color: #5d554b; }
.tag { position: absolute; left: 32px; bottom: 26px; display: flex; gap: 8px; }
.tag span { border: 1px solid #d9cfbe; border-radius: 99px; padding: 4px 11px; font-size: 12px; color: #5d554b; background: #fffdf8; }
.ribbon { position: absolute; right: 34px; top: 0; width: 34px; height: 92px; background: #c83e22; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%); }
</style></head><body>
<svg class="mark" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#D6452A"/><rect x="19" y="16" width="9" height="32" rx="2.5" fill="#FFFDF8"/><path d="M36 18.5a2.5 2.5 0 0 1 2.5-2.5h4a2.5 2.5 0 0 1 2.5 2.5V50l-4.5 -4.5L36 50z" fill="#FFFDF8"/></svg>
<div class="brand">VocabBreak</div>
<div class="ribbon"></div>
<h1>Earn your <em>scroll.</em></h1>
<p>Short English vocabulary breaks<br>on the sites you scroll.</p>
<div class="tag"><span>CEFR A1–C2</span><span>Spaced repetition</span><span>English · Tiếng Việt</span></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(out, 'promo-440x280.png') });
await browser.close();
console.log('store assets written to store/');
