export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type Cefr = (typeof CEFR_LEVELS)[number];

export const TOPICS = [
  'everyday',
  'people',
  'home',
  'food',
  'travel',
  'work',
  'school',
  'health',
  'nature',
  'technology',
  'money',
  'feelings',
  'society',
  'culture',
  'science',
  'abstract',
] as const;
export type Topic = (typeof TOPICS)[number];

export const PARTS_OF_SPEECH = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'preposition',
  'conjunction',
  'pronoun',
  'determiner',
  'phrasal-verb',
  'phrase',
] as const;
export type PartOfSpeech = (typeof PARTS_OF_SPEECH)[number];

/** A vocabulary item. Bundled deck cards and the user's own words share this shape. */
export interface WordCard {
  id: string;
  word: string;
  pos: PartOfSpeech;
  cefr: Cefr;
  ipa?: string;
  /** Learner definition in English, never containing the headword. */
  def: string;
  /** Vietnamese meaning. Optional for the user's own words. */
  vi?: string;
  /** Example sentence; the target form is wrapped like {{this}}. */
  example?: string;
  exampleVi?: string;
  topic: Topic;
  source: 'deck' | 'custom';
}

export interface CustomWord extends WordCard {
  source: 'custom';
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export const QUESTION_KINDS = [
  'meaning',
  'listen',
  'reverse',
  'cloze-choice',
  'cloze-type',
  'spell',
] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export type MeaningLanguage = 'en' | 'vi' | 'both';
export type UiLanguage = 'en' | 'vi';

/** A gloss shown to the learner: English definition and/or Vietnamese meaning. */
export interface Gloss {
  en?: string;
  vi?: string;
}

/** What the quiz UI receives. Never contains which answer is right. */
export interface Question {
  id: string;
  kind: QuestionKind;
  cefr: Cefr;
  pos: PartOfSpeech;
  /** Headword (shown for meaning; hidden for reverse/cloze/spell). */
  word?: string;
  ipa?: string;
  /** Meaning shown as the prompt (reverse, spell, cloze hint). */
  gloss?: Gloss;
  /** Sentence split around the blank (cloze kinds). */
  sentence?: { before: string; after: string };
  /** Text to speak aloud (listen/spell). */
  speak?: string;
  /** Multiple-choice options: either glosses (meaning/listen) or words. */
  choices?: Array<{ id: string; text?: string; gloss?: Gloss }>;
  /** Typing hint: first letter and length of the expected answer. */
  hint?: { first: string; length: number };
}

export type Rating = 1 | 2 | 3 | 4; // Again, Hard, Good, Easy

export interface AnswerInput {
  questionId: string;
  choiceId?: string;
  text?: string;
  elapsedMs: number;
}

export interface CardReveal {
  word: string;
  pos: PartOfSpeech;
  ipa?: string;
  def: string;
  vi?: string;
  example?: string;
  exampleVi?: string;
  cefr: Cefr;
}

export interface GradeResult {
  correct: boolean;
  /** Correct but with a small spelling slip. */
  almost: boolean;
  rating: Rating;
  /** The answer that was expected (for typing) or the id of the right choice. */
  expected: string;
  expectedChoiceId?: string;
  card: CardReveal;
  xp: number;
  combo: number;
}
