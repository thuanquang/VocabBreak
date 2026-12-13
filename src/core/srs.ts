import { DefaultScheduler, Rating as FsrsRating } from 'ts-fsrs';
import type { Cefr, Rating, WordCard } from './types';
import { DAY } from './time';

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler>>;
/** newCard's declared type omits `stabilityFast`, which FSRS-7 fills in at runtime. */
type FsrsCard = ReturnType<Scheduler['newCard']> & { stabilityFast: number };
type ReviewFn = (input: { card: FsrsCard; grade: FsrsRating; now: Date }) => { card: FsrsCard };

/** JSON-safe FSRS card (dates as epoch ms). */
export type StoredFsrs = Omit<FsrsCard, 'dueAt' | 'lastReviewAt'> & {
  dueAt: number;
  lastReviewAt: number | null;
};

/** Per-card learning progress, stored locally and synced. */
export interface Progress {
  cardId: string;
  fsrs: StoredFsrs;
  /** Copies of FSRS fields kept top-level for indexing and stats. */
  dueAt: number;
  state: number; // 0 new, 1 learning, 2 review, 3 relearning
  stability: number;
  seen: number;
  correct: number;
  firstSeenAt: number;
  reviewedAt: number;
}

let schedulerPromise: Promise<Scheduler> | null = null;

export function getScheduler(): Promise<Scheduler> {
  schedulerPromise ??= DefaultScheduler({
    enableFuzz: true,
    desiredRetention: 0.9,
    learningSteps: ['3m', '15m'],
    relearningSteps: ['8m'],
    maximumInterval: 365,
    // Keep learning steps: a missed word should come back at the next break, not tomorrow.
    allowModelOverride: false,
  });
  return schedulerPromise;
}

function toStored(card: FsrsCard): StoredFsrs {
  return {
    ...card,
    dueAt: card.dueAt.getTime(),
    lastReviewAt: card.lastReviewAt ? card.lastReviewAt.getTime() : null,
  };
}

function fromStored(stored: StoredFsrs): FsrsCard {
  return {
    ...stored,
    dueAt: new Date(stored.dueAt),
    lastReviewAt: stored.lastReviewAt == null ? null : new Date(stored.lastReviewAt),
  } as FsrsCard;
}

/** Apply one review. Returns the updated progress (or a new one for an unseen card). */
export async function review(
  cardId: string,
  existing: Progress | undefined,
  rating: Rating,
  correct: boolean,
  now: number,
): Promise<Progress> {
  const scheduler = await getScheduler();
  const base = (existing ? fromStored(existing.fsrs) : scheduler.newCard({ now: new Date(now) })) as FsrsCard;
  // Reviews must never go back in time (clock changes, sync from a device with skew).
  const lastReview = base.lastReviewAt ? base.lastReviewAt.getTime() : 0;
  const at = new Date(Math.max(now, lastReview + 1));
  const grade = ([FsrsRating.Again, FsrsRating.Hard, FsrsRating.Good, FsrsRating.Easy] as const)[rating - 1]!;
  // The scheduler's overloads don't line up for one fixed version; call it with its runtime shape.
  const { card } = (scheduler.review.bind(scheduler) as unknown as ReviewFn)({ card: base, grade, now: at });
  const stored = toStored(card);
  stored.cardId = cardId;
  return {
    cardId,
    fsrs: stored,
    dueAt: stored.dueAt,
    state: stored.state,
    stability: stored.stability,
    seen: (existing?.seen ?? 0) + 1,
    correct: (existing?.correct ?? 0) + (correct ? 1 : 0),
    firstSeenAt: existing?.firstSeenAt ?? now,
    reviewedAt: at.getTime(),
  };
}

export type Stage = 'new' | 'learning' | 'review';

export function stageOf(p: Progress | undefined): Stage {
  if (!p || p.seen === 0) return 'new';
  if (p.state !== 2 || p.stability < 4 || p.correct < 2) return 'learning';
  return 'review';
}

export type Mastery = 'unseen' | 'learning' | 'known' | 'mastered';

/** "Known" = in long-term review; "mastered" = remembered for 3+ weeks. */
export function masteryOf(p: Progress | undefined): Mastery {
  if (!p || p.seen === 0) return 'unseen';
  if (p.state === 2 && p.stability >= 21) return 'mastered';
  if (p.state === 2) return 'known';
  return 'learning';
}

export interface PickOptions {
  now: number;
  /** Cards allowed by the user's level/topic choices, plus their own words. */
  candidates: WordCard[];
  progress: Map<string, Progress>;
  /** Card ids to avoid (recently shown). */
  exclude: Set<string>;
  newToday: number;
  newPerDay: number;
  rng?: () => number;
}

export interface Pick {
  card: WordCard;
  isNew: boolean;
}

/**
 * Choose the next card: the most overdue review first, then a new card (own words first)
 * while under the daily new-card cap, then the review that's coming due soonest.
 */
export function pickCard(o: PickOptions): Pick | null {
  const rng = o.rng ?? Math.random;
  const usable = o.candidates.filter((c) => !o.exclude.has(c.id));
  if (!usable.length) {
    // Everything excluded (tiny deck): allow repeats rather than nothing.
    if (!o.candidates.length) return null;
    return { card: o.candidates[Math.floor(rng() * o.candidates.length)], isNew: !o.progress.has(o.candidates[0].id) };
  }

  const seen: Array<{ card: WordCard; p: Progress }> = [];
  const unseen: WordCard[] = [];
  for (const card of usable) {
    const p = o.progress.get(card.id);
    if (p && p.seen > 0) seen.push({ card, p });
    else unseen.push(card);
  }

  const due = seen.filter((s) => s.p.dueAt <= o.now).sort((a, b) => a.p.dueAt - b.p.dueAt);
  if (due.length) {
    // A little variety among the three most overdue so the order isn't mechanical.
    const top = due.slice(0, Math.min(3, due.length));
    return { card: top[Math.floor(rng() * top.length)].card, isNew: false };
  }

  if (unseen.length && o.newToday < o.newPerDay) {
    const own = unseen.filter((c) => c.source === 'custom');
    const pool = own.length ? own : unseen;
    return { card: pool[Math.floor(rng() * pool.length)], isNew: true };
  }

  if (seen.length) {
    seen.sort((a, b) => a.p.dueAt - b.p.dueAt);
    return { card: seen[0].card, isNew: false };
  }

  // New-card cap reached and nothing learned yet: still teach something.
  return { card: unseen[Math.floor(rng() * unseen.length)], isNew: true };
}

/** Map a graded answer to an FSRS rating. */
export function ratingFor(opts: {
  correct: boolean;
  almost: boolean;
  firstTry: boolean;
  elapsedMs: number;
  typing: boolean;
}): Rating {
  if (!opts.correct) return 1;
  if (opts.almost || !opts.firstTry || opts.elapsedMs > 20_000) return 2;
  if (opts.typing && opts.elapsedMs < 6_000) return 4;
  return 3;
}

export interface MasterySummary {
  unseen: number;
  learning: number;
  known: number;
  mastered: number;
  byLevel: Record<Cefr, { total: number; known: number; mastered: number }>;
  dueNow: number;
}

export function summarize(cards: WordCard[], progress: Map<string, Progress>, now: number): MasterySummary {
  const byLevel = Object.fromEntries(
    (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as Cefr[]).map((l) => [l, { total: 0, known: 0, mastered: 0 }]),
  ) as MasterySummary['byLevel'];
  const s: MasterySummary = { unseen: 0, learning: 0, known: 0, mastered: 0, byLevel, dueNow: 0 };
  for (const card of cards) {
    const p = progress.get(card.id);
    const m = masteryOf(p);
    s[m] += 1;
    const lvl = byLevel[card.cefr];
    lvl.total += 1;
    if (m === 'known' || m === 'mastered') lvl.known += 1;
    if (m === 'mastered') lvl.mastered += 1;
    if (p && p.seen > 0 && p.dueAt <= now) s.dueNow += 1;
  }
  return s;
}

/** Days until a card is next due, rounded, for display. */
export function daysUntil(p: Progress, now: number): number {
  return Math.max(0, Math.round((p.dueAt - now) / DAY));
}
