#!/usr/bin/env node
// Validate the bundled CEFR decks: shape, allowed values, unique ids/words across levels,
// and that every example sentence marks exactly one target with {{ }}.
// Usage: node scripts/check-decks.mjs [--fix]   (--fix drops cross-level duplicate words,
// keeping the lowest level, and rewrites the files)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const POS = ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'determiner', 'phrasal-verb', 'phrase'];
const TOPICS = ['everyday', 'people', 'home', 'food', 'travel', 'work', 'school', 'health', 'nature', 'technology', 'money', 'feelings', 'society', 'culture', 'science', 'abstract'];
const fix = process.argv.includes('--fix');

const errors = [];
const warnings = [];
const seenIds = new Map();
const seenWords = new Map();
const decks = {};
let total = 0;

for (const level of LEVELS) {
  const file = join(root, 'public', 'decks', `${level.toLowerCase()}.json`);
  if (!existsSync(file)) {
    errors.push(`${level}: missing ${file}`);
    continue;
  }
  let deck;
  try {
    deck = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    errors.push(`${level}: invalid JSON (${e.message})`);
    continue;
  }
  decks[level] = { file, deck };
  if (deck.level !== level) errors.push(`${level}: "level" is ${JSON.stringify(deck.level)}`);
  if (!Array.isArray(deck.cards)) {
    errors.push(`${level}: "cards" is not an array`);
    continue;
  }
  for (const [i, c] of deck.cards.entries()) {
    const where = `${level}[${i}] ${c?.word ?? '?'}`;
    for (const k of ['id', 'word', 'pos', 'def', 'topic']) {
      if (typeof c[k] !== 'string' || !c[k].trim()) errors.push(`${where}: missing ${k}`);
    }
    if (c.pos && !POS.includes(c.pos)) errors.push(`${where}: bad pos "${c.pos}"`);
    if (c.topic && !TOPICS.includes(c.topic)) errors.push(`${where}: bad topic "${c.topic}"`);
    if (c.word && c.word !== c.word.toLowerCase()) warnings.push(`${where}: word not lowercase`);
    if (c.def && c.def.length > 140) warnings.push(`${where}: long definition (${c.def.length})`);
    if (c.vi !== undefined && (typeof c.vi !== 'string' || !c.vi.trim())) errors.push(`${where}: empty vi`);
    if (c.ipa !== undefined && !/^\/.+\/$/.test(c.ipa)) warnings.push(`${where}: ipa not in slashes`);
    if (c.example !== undefined) {
      const marks = c.example.match(/\{\{(.+?)\}\}/g) ?? [];
      if (marks.length !== 1) errors.push(`${where}: example needs exactly one {{target}} (has ${marks.length})`);
      else {
        const target = marks[0].slice(2, -2).toLowerCase();
        const head = c.word.toLowerCase().split(' ')[0];
        const stem = head.slice(0, Math.max(3, Math.min(head.length, 4)));
        if (!target.includes(stem) && !target.startsWith(head.slice(0, 2))) warnings.push(`${where}: {{${target}}} doesn't look like a form of the word`);
      }
      if (c.exampleVi && /\{\{|\}\}/.test(c.exampleVi)) errors.push(`${where}: braces in exampleVi`);
    } else warnings.push(`${where}: no example`);
    if (seenIds.has(c.id)) errors.push(`${where}: duplicate id ${c.id} (also ${seenIds.get(c.id)})`);
    seenIds.set(c.id, level);
    const key = `${(c.word ?? '').toLowerCase()}|${c.pos}`;
    if (seenWords.has(key)) {
      const msg = `${where}: duplicate word+pos (also in ${seenWords.get(key)})`;
      (fix ? warnings : errors).push(msg);
      c.__dupe = true;
    } else seenWords.set(key, level);
    total++;
  }
}

if (fix) {
  for (const { file, deck } of Object.values(decks)) {
    const before = deck.cards.length;
    deck.cards = deck.cards.filter((c) => !c.__dupe);
    if (deck.cards.length !== before) {
      writeFileSync(file, JSON.stringify(deck, null, 2) + '\n');
      console.log(`fixed ${file}: removed ${before - deck.cards.length} duplicates`);
    }
  }
}

for (const level of LEVELS) {
  const n = decks[level]?.deck.cards?.filter((c) => !c.__dupe).length ?? 0;
  console.log(`${level}: ${n} cards`);
}
console.log(`total: ${total} cards`);
if (warnings.length) console.log(`\n${warnings.length} warning(s):\n  ${warnings.slice(0, 40).join('\n  ')}${warnings.length > 40 ? '\n  …' : ''}`);
if (errors.length) {
  console.error(`\n${errors.length} error(s):\n  ${errors.slice(0, 60).join('\n  ')}`);
  process.exit(1);
}
console.log('\nDecks OK');
