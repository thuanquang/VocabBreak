import frLatin from '@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2?inline';
import frLatinItalic from '@fontsource-variable/fraunces/files/fraunces-latin-opsz-italic.woff2?inline';
import frVi from '@fontsource-variable/fraunces/files/fraunces-vietnamese-opsz-normal.woff2?inline';
import frViItalic from '@fontsource-variable/fraunces/files/fraunces-vietnamese-opsz-italic.woff2?inline';
import bv400 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-400-normal.woff2?inline';
import bv500 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-500-normal.woff2?inline';
import bv600 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-600-normal.woff2?inline';
import bvVi400 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-400-normal.woff2?inline';
import bvVi500 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-500-normal.woff2?inline';
import bvVi600 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-600-normal.woff2?inline';

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const VIETNAMESE =
  'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';

let registered = false;

/**
 * Fonts travel inside the overlay bundle as data URLs: no network requests and no
 * web-accessible resources a site could probe. Family names are prefixed so they can't
 * clash with the page's own fonts.
 */
export function registerFonts(): void {
  if (registered || typeof FontFace === 'undefined') return;
  registered = true;
  const faces: Array<[string, string, FontFaceDescriptors]> = [
    ['VB Fraunces', frLatin, { weight: '100 900', style: 'normal', unicodeRange: LATIN }],
    ['VB Fraunces', frLatinItalic, { weight: '100 900', style: 'italic', unicodeRange: LATIN }],
    ['VB Fraunces', frVi, { weight: '100 900', style: 'normal', unicodeRange: VIETNAMESE }],
    ['VB Fraunces', frViItalic, { weight: '100 900', style: 'italic', unicodeRange: VIETNAMESE }],
    ['VB Sans', bv400, { weight: '400', unicodeRange: LATIN }],
    ['VB Sans', bv500, { weight: '500', unicodeRange: LATIN }],
    ['VB Sans', bv600, { weight: '600 700', unicodeRange: LATIN }],
    ['VB Sans', bvVi400, { weight: '400', unicodeRange: VIETNAMESE }],
    ['VB Sans', bvVi500, { weight: '500', unicodeRange: VIETNAMESE }],
    ['VB Sans', bvVi600, { weight: '600 700', unicodeRange: VIETNAMESE }],
  ];
  for (const [family, url, desc] of faces) {
    try {
      const face = new FontFace(family, `url(${url}) format('woff2')`, { display: 'swap', ...desc });
      document.fonts.add(face);
      void face.load().catch(() => undefined);
    } catch {
      /* the page's CSP may forbid data: fonts; system fonts take over */
    }
  }
}
