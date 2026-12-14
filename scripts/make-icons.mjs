#!/usr/bin/env node
// Render the VocabBreak mark to PNG icons (and store assets) with resvg.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The mark: vermilion tile, pause sign whose right bar is a bookmark ribbon.
// Small sizes get chunkier bars so they stay legible at 16px.
function mark(size) {
  const small = size <= 32;
  const r = small ? 14 : 16;
  const bar = small ? 11 : 9;
  const gap = small ? 6 : 8;
  const top = small ? 14 : 16;
  const h = small ? 36 : 32;
  const x1 = 32 - gap / 2 - bar;
  const x2 = 32 + gap / 2;
  const notch = small ? 5 : 4.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${r}" fill="#D6452A"/>
  <rect x="${x1}" y="${top}" width="${bar}" height="${h}" rx="2.5" fill="#FFFDF8"/>
  <path d="M${x2} ${top + 2.5}a2.5 2.5 0 0 1 2.5-2.5h${bar - 5}a2.5 2.5 0 0 1 2.5 2.5V${top + h + 2}l-${bar / 2} -${notch}L${x2} ${top + h + 2}z" fill="#FFFDF8"/>
</svg>`;
}

function png(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

mkdirSync(join(root, 'public', 'icon'), { recursive: true });
for (const size of [16, 32, 48, 96, 128]) {
  writeFileSync(join(root, 'public', 'icon', `${size}.png`), png(mark(size), size));
}
writeFileSync(join(root, 'public', 'icon', 'mark.svg'), mark(128));

// Store icon: 128×128 canvas with the mark at 96×96 and transparent padding (per Web Store guidance).
const store = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><g transform="translate(16 16) scale(1.5)">${mark(64)
  .replace(/^<svg[^>]*>/, '')
  .replace('</svg>', '')}</g></svg>`;
mkdirSync(join(root, 'store'), { recursive: true });
writeFileSync(join(root, 'store', 'icon-128.png'), png(store, 128));
console.log('icons written to public/icon and store/');
