import type { Stage } from './srs';
import type { Gloss, MeaningLanguage, Question, QuestionKind, WordCard } from './types';

/** What the background keeps secret while a question is open. */
export interface AnswerKey {
  cardId: string;
  kind: QuestionKind;
  choiceId?: string;
  accepted?: string[];
}

const STAGE_KINDS: Record<Stage, QuestionKind[]> = {
  new: ['meaning', 'listen'],
  learning: ['reverse', 'cloze-choice', 'meaning'],
  review: ['cloze-type', 'spell', 'cloze-choice', 'reverse'],
};

const FALLBACK_ORDER: QuestionKind[] = ['meaning', 'reverse', 'cloze-choice', 'listen', 'cloze-type', 'spell'];

const CLOZE = /\{\{(.+?)\}\}/;

export function parseExample(example: string | undefined): { before: string; target: string; after: string } | null {
  if (!example) return null;
  const m = example.match(CLOZE);
  if (!m || m.index === undefined) return null;
  return {
    before: example.slice(0, m.index),
    target: m[1],
    after: example.slice(m.index + m[0].length),
  };
}

/** Example with the braces removed, for display. */
export function plainExample(example: string | undefined): string | undefined {
  return example?.replace(/\{\{(.+?)\}\}/g, '$1');
}

export function glossFor(card: WordCard, lang: MeaningLanguage): Gloss {
  if (lang === 'en' || !card.vi) return { en: card.def };
  if (lang === 'vi') return { vi: card.vi };
  return { vi: card.vi, en: card.def };
}

function feasible(kind: QuestionKind, card: WordCard, pool: WordCard[]): boolean {
  const hasExample = !!parseExample(card.example);
  const enoughChoices = pool.filter((c) => c.id !== card.id && c.word !== card.word).length >= 3;
  switch (kind) {
    case 'meaning':
    case 'listen':
    case 'reverse':
      return enoughChoices;
    case 'cloze-choice':
      return hasExample && enoughChoices;
    case 'cloze-type':
      return hasExample;
    case 'spell':
      return true;
  }
}

export function chooseKind(
  card: WordCard,
  stage: Stage,
  enabled: Record<QuestionKind, boolean>,
  pool: WordCard[],
  rng: () => number = Math.random,
): QuestionKind {
  const options = STAGE_KINDS[stage].filter((k) => enabled[k] && feasible(k, card, pool));
  if (options.length) return options[Math.floor(rng() * options.length)];
  const fallback = FALLBACK_ORDER.find((k) => enabled[k] && feasible(k, card, pool));
  return fallback ?? 'spell';
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const LEVEL_INDEX = { A1: 0, A2: 1, B1: 2, B2: 3, C1: 4, C2: 5 } as const;

function suffixClass(form: string): string {
  const f = form.toLowerCase();
  if (f.endsWith('ing')) return 'ing';
  if (f.endsWith('ed')) return 'ed';
  if (f.endsWith('ly')) return 'ly';
  if (f.endsWith('s') && !f.endsWith('ss')) return 's';
  return '';
}

/**
 * Pick distractors: same part of speech and nearby level first, never a card whose
 * word or meaning duplicates the target's.
 */
export function pickDistractors(card: WordCard, pool: WordCard[], rng: () => number, count = 3): WordCard[] {
  const seenWords = new Set([card.word.toLowerCase()]);
  const seenVi = new Set(card.vi ? [card.vi.toLowerCase()] : []);
  const targetForm = parseExample(card.example)?.target ?? card.word;
  const targetSuffix = suffixClass(targetForm);

  const scored = shuffle(pool, rng)
    .filter((c) => c.id !== card.id)
    .map((c) => {
      let score = 0;
      if (c.pos === card.pos) score += 4;
      score -= Math.abs(LEVEL_INDEX[c.cefr] - LEVEL_INDEX[card.cefr]);
      if (suffixClass(parseExample(c.example)?.target ?? c.word) === targetSuffix) score += 1;
      if (c.topic === card.topic) score += 0.5;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);

  const out: WordCard[] = [];
  for (const { c } of scored) {
    const w = c.word.toLowerCase();
    const v = c.vi?.toLowerCase();
    if (seenWords.has(w) || (v && seenVi.has(v))) continue;
    seenWords.add(w);
    if (v) seenVi.add(v);
    out.push(c);
    if (out.length === count) break;
  }
  return out;
}

function makeId(rng: () => number): string {
  return Math.floor(rng() * 36 ** 8)
    .toString(36)
    .padStart(8, '0');
}

export function buildQuestion(opts: {
  card: WordCard;
  stage: Stage;
  kinds: Record<QuestionKind, boolean>;
  meaningLanguage: MeaningLanguage;
  pool: WordCard[];
  rng?: () => number;
  forceKind?: QuestionKind;
}): { question: Question; key: AnswerKey } {
  const rng = opts.rng ?? Math.random;
  const { card, pool, meaningLanguage } = opts;
  const kind = opts.forceKind ?? chooseKind(card, opts.stage, opts.kinds, pool, rng);
  const question: Question = {
    id: makeId(rng),
    kind,
    cefr: card.cefr,
    pos: card.pos,
  };
  const key: AnswerKey = { cardId: card.id, kind };
  const example = parseExample(card.example);

  const setChoices = (make: (c: WordCard) => { text?: string; gloss?: Gloss }) => {
    const options = shuffle([card, ...pickDistractors(card, pool, rng)], rng);
    question.choices = options.map((c, i) => ({ id: `c${i}`, ...make(c) }));
    key.choiceId = question.choices[options.indexOf(card)].id;
  };

  switch (kind) {
    case 'meaning':
      question.word = card.word;
      question.ipa = card.ipa;
      setChoices((c) => ({ gloss: glossFor(c, meaningLanguage) }));
      break;
    case 'listen':
      question.speak = card.word;
      setChoices((c) => ({ gloss: glossFor(c, meaningLanguage) }));
      break;
    case 'reverse':
      question.gloss = glossFor(card, meaningLanguage);
      setChoices((c) => ({ text: c.word }));
      break;
    case 'cloze-choice': {
      if (!example) throw new Error('cloze needs an example');
      question.sentence = { before: example.before, after: example.after };
      setChoices((c) => ({ text: c === card ? example.target : (parseExample(c.example)?.target ?? c.word) }));
      break;
    }
    case 'cloze-type': {
      if (!example) throw new Error('cloze needs an example');
      question.sentence = { before: example.before, after: example.after };
      question.gloss = glossFor(card, meaningLanguage);
      question.hint = { first: example.target[0], length: example.target.length };
      key.accepted = [example.target];
      break;
    }
    case 'spell':
      question.speak = card.word;
      question.gloss = glossFor(card, meaningLanguage);
      question.hint = { first: card.word[0], length: card.word.length };
      key.accepted = [card.word];
      break;
  }
  return { question, key };
}

export function isTypingKind(kind: QuestionKind): boolean {
  return kind === 'cloze-type' || kind === 'spell';
}
