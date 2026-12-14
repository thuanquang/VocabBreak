import { parseExample } from '@/core/questions';
import { masteryOf } from '@/core/srs';
import { PARTS_OF_SPEECH, TOPICS, CEFR_LEVELS, type CustomWord, type PartOfSpeech, type WordCard } from '@/core/types';
import type { LookupResult, NewWordInput, WordRow } from '@/shared/messages';
import { allCustom, allProgress, db, putCustom, recentReviews } from './db';
import { allCards, invalidateCards } from './decks';
import { emit } from './events';
import { getStats, setStats, withLock } from './store';

const clip = (s: string | undefined, n: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Wrap the first occurrence of the word (or a simple inflection) in {{ }}. */
export function markExample(example: string, word: string): string | undefined {
  const text = clip(example, 240);
  if (!text) return undefined;
  if (parseExample(text)) return text;
  const stem = escapeRegex(word.toLowerCase());
  const re = new RegExp(`\\b(${stem}(?:s|es|ed|d|ing|er|est|ly)?)\\b`, 'i');
  const m = text.match(re);
  if (!m || m.index === undefined) return undefined;
  return `${text.slice(0, m.index)}{{${m[1]}}}${text.slice(m.index + m[1].length)}`;
}

function cleanInput(input: NewWordInput): Omit<CustomWord, 'id' | 'createdAt' | 'updatedAt'> {
  const word = clip(input.word, 60).toLowerCase();
  if (!word) throw new Error('Enter a word.');
  const def = clip(input.def, 200);
  if (!def && !clip(input.vi, 120)) throw new Error('Add a meaning in English or Vietnamese.');
  return {
    word,
    pos: PARTS_OF_SPEECH.includes(input.pos) ? input.pos : 'noun',
    cefr: CEFR_LEVELS.includes(input.cefr) ? input.cefr : 'B1',
    topic: TOPICS.includes(input.topic) ? input.topic : 'everyday',
    def: def || clip(input.vi, 120),
    vi: clip(input.vi, 120) || undefined,
    ipa: clip(input.ipa, 60) || undefined,
    example: input.example ? markExample(input.example, word) : undefined,
    source: 'custom',
  };
}

export async function addWord(input: NewWordInput): Promise<CustomWord> {
  const base = cleanInput(input);
  const existing = (await allCustom()).find((w) => w.word === base.word);
  if (existing) throw new Error(`"${base.word}" is already in your words.`);
  const now = Date.now();
  const slug = base.word.replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  const word: CustomWord = { ...base, id: `my-${slug}-${crypto.randomUUID().slice(0, 6)}`, createdAt: now, updatedAt: now };
  await putCustom(word);
  await withLock(async () => {
    const stats = await getStats();
    stats.wordsAdded += 1;
    await setStats(stats);
  });
  invalidateCards();
  emit('data-changed');
  return word;
}

export async function updateWord(id: string, input: NewWordInput): Promise<CustomWord> {
  const current = (await allCustom()).find((w) => w.id === id);
  if (!current) throw new Error('That word no longer exists.');
  const word: CustomWord = { ...current, ...cleanInput(input), id, updatedAt: Date.now() };
  await putCustom(word);
  invalidateCards();
  emit('data-changed');
  return word;
}

export async function removeWord(id: string): Promise<void> {
  const current = (await allCustom()).find((w) => w.id === id);
  if (!current) return;
  await putCustom({ ...current, deleted: true, updatedAt: Date.now() });
  invalidateCards();
  emit('data-changed');
}

export async function resetWord(cardId: string): Promise<void> {
  const d = await db();
  const row = await d.get('progress', cardId);
  if (!row) return;
  // Keep a tombstone-like fresh state so the reset syncs (newer review time wins).
  await d.put('progress', {
    ...row,
    seen: 0,
    correct: 0,
    state: 0,
    stability: 0,
    dueAt: Date.now(),
    reviewedAt: Date.now(),
    fsrs: { ...row.fsrs, state: 0, stability: 0, difficulty: 0, reps: 0, lapses: 0, dueAt: Date.now(), lastReviewAt: null },
    dirty: 1,
  });
  emit('data-changed');
}

export async function listWords(): Promise<WordRow[]> {
  const [{ cards }, progress] = await Promise.all([allCards(), allProgress()]);
  return cards.map((c) => {
    const p = progress.get(c.id);
    return {
      ...c,
      mastery: masteryOf(p),
      dueAt: p && p.seen > 0 ? p.dueAt : null,
      seen: p?.seen ?? 0,
      correct: p?.correct ?? 0,
    };
  });
}

const POS_MAP: Record<string, PartOfSpeech> = {
  noun: 'noun',
  verb: 'verb',
  adjective: 'adjective',
  adverb: 'adverb',
  preposition: 'preposition',
  conjunction: 'conjunction',
  pronoun: 'pronoun',
  determiner: 'determiner',
  interjection: 'phrase',
};

interface DictEntry {
  word: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string }>;
  meanings?: Array<{ partOfSpeech?: string; definitions?: Array<{ definition?: string; example?: string }> }>;
}

/** Find a word in the bundled decks, or fetch a definition from the free dictionary API. */
export async function lookup(raw: string): Promise<LookupResult> {
  const word = clip(raw, 60).toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (!word) return { word: raw };
  const { cards } = await allCards();
  const known = cards.find((c) => c.word.toLowerCase() === word && c.source !== 'custom');
  if (known) {
    return {
      word: known.word,
      pos: known.pos,
      ipa: known.ipa,
      def: known.def,
      example: known.example,
      vi: known.vi,
      cefr: known.cefr,
      topic: known.topic,
      existingId: known.id,
    };
  }
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (!res.ok) return { word };
    const entries = (await res.json()) as DictEntry[];
    const entry = entries[0];
    const meaning = entry?.meanings?.find((m) => m.definitions?.length);
    const sense = meaning?.definitions?.find((d) => d.example) ?? meaning?.definitions?.[0];
    const ipa = entry?.phonetic ?? entry?.phonetics?.find((p) => p.text)?.text;
    return {
      word,
      pos: POS_MAP[meaning?.partOfSpeech ?? ''] ?? undefined,
      ipa: ipa ? clip(ipa, 60) : undefined,
      def: sense?.definition ? clip(sense.definition, 200).replace(/\.$/, '') : undefined,
      example: sense?.example ? markExample(sense.example, word) : undefined,
    };
  } catch {
    return { word };
  }
}

export async function hardestWords(): Promise<Array<{ card: WordCard; misses: number; seen: number }>> {
  const since = Date.now() - 60 * 24 * 60 * 60 * 1000;
  const [reviews, { byId }] = await Promise.all([recentReviews(since), allCards()]);
  const tally = new Map<string, { misses: number; seen: number }>();
  for (const r of reviews) {
    const t = tally.get(r.cardId) ?? { misses: 0, seen: 0 };
    t.seen += 1;
    if (!r.correct) t.misses += 1;
    tally.set(r.cardId, t);
  }
  return [...tally.entries()]
    .filter(([id, t]) => t.misses > 0 && byId.has(id))
    .sort((a, b) => b[1].misses - a[1].misses || a[1].seen - b[1].seen)
    .slice(0, 12)
    .map(([id, t]) => ({ card: byId.get(id)!, ...t }));
}
