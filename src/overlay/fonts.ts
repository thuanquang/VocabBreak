import { browser } from 'wxt/browser';

const f = (name: string) => `/fonts/${name}.woff2`;

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const VIETNAMESE =
  'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';


/**
 * Font files are web-accessible with `use_dynamic_url`, so their URL changes every browser
 * session and a site can't probe for the extension with it. Each face carries a
 * unicode-range and nothing is loaded eagerly: the browser fetches only the subsets the card
 * actually draws (usually two or three of the ten files) and the bytes never sit in the
 * page's JavaScript heap, as they did when they were inlined as data URLs. Family names are
 * prefixed so they can't clash with the page's own fonts.
 */
export function registerFonts(): void {
  // Kept on the script's global, not in a module variable: every break injects the card
  // afresh into the same isolated world, and the faces only need adding once per page.
  const g = globalThis as { __vbFonts?: boolean };
  if (g.__vbFonts || typeof FontFace === 'undefined') return;
  g.__vbFonts = true;
  const faces: Array<[string, string, FontFaceDescriptors]> = [
    ['VB Fraunces', f('fraunces-latin-opsz-normal'), { weight: '100 900', style: 'normal', unicodeRange: LATIN }],
    ['VB Fraunces', f('fraunces-latin-opsz-italic'), { weight: '100 900', style: 'italic', unicodeRange: LATIN }],
    ['VB Fraunces', f('fraunces-vietnamese-opsz-normal'), { weight: '100 900', style: 'normal', unicodeRange: VIETNAMESE }],
    ['VB Fraunces', f('fraunces-vietnamese-opsz-italic'), { weight: '100 900', style: 'italic', unicodeRange: VIETNAMESE }],
    ['VB Sans', f('be-vietnam-pro-latin-400-normal'), { weight: '400', unicodeRange: LATIN }],
    ['VB Sans', f('be-vietnam-pro-latin-500-normal'), { weight: '500', unicodeRange: LATIN }],
    ['VB Sans', f('be-vietnam-pro-latin-600-normal'), { weight: '600 700', unicodeRange: LATIN }],
    ['VB Sans', f('be-vietnam-pro-vietnamese-400-normal'), { weight: '400', unicodeRange: VIETNAMESE }],
    ['VB Sans', f('be-vietnam-pro-vietnamese-500-normal'), { weight: '500', unicodeRange: VIETNAMESE }],
    ['VB Sans', f('be-vietnam-pro-vietnamese-600-normal'), { weight: '600 700', unicodeRange: VIETNAMESE }],
  ];
  for (const [family, url, desc] of faces) {
    try {
      const href = browser.runtime.getURL(url as '/');
      document.fonts.add(new FontFace(family, `url(${href}) format('woff2')`, { display: 'swap', ...desc }));
    } catch {
      /* fonts unavailable: the system fonts in the stack take over */
    }
  }
}
