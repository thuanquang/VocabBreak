import type { AnswerKey } from './questions';
import type { Settings } from './settings';
import type { GradeResult, Question } from './types';
import { dayKey, MINUTE } from './time';

export type BreakMode = 'scheduled' | 'practice';

export interface OpenQuestion {
  question: Question;
  key: AnswerKey;
  servedAt: number;
  attempts: number;
}

export interface ActiveBreak {
  id: string;
  mode: BreakMode;
  startedAt: number;
  required: number;
  correct: number;
  mistakes: number;
  current: OpenQuestion | null;
  /** Result of the last answer, kept so a reloaded overlay can show it. */
  last: { result: GradeResult; questionId: string; question: Question; answer: { choiceId?: string; text?: string } } | null;
  penaltyUntil: number;
  /** Card ids used during this break (avoid repeats). */
  used: string[];
  /** Running totals for the end-of-break summary. */
  xp: number;
  unlocked: string[];
  levelAtStart: number;
}

export interface EngineState {
  nextDueAt: number;
  pausedUntil: number;
  skips: { day: string; used: number };
  newCards: { day: string; count: number };
  scheduled: ActiveBreak | null;
  practice: ActiveBreak | null;
}

export function initialEngine(now: number, settings: Settings): EngineState {
  return {
    nextDueAt: now + settings.intervalMinutes * MINUTE,
    pausedUntil: 0,
    skips: { day: dayKey(now), used: 0 },
    newCards: { day: dayKey(now), count: 0 },
    scheduled: null,
    practice: null,
  };
}

export function isPaused(s: EngineState, now: number): boolean {
  return s.pausedUntil > now;
}

/** A scheduled break should start (on the next quiz-site tab). */
export function isDue(s: EngineState, now: number): boolean {
  return !s.scheduled && !isPaused(s, now) && now >= s.nextDueAt;
}

export function skipsLeft(s: EngineState, settings: Settings, now: number): number {
  if (settings.strictMode) return 0;
  const used = s.skips.day === dayKey(now) ? s.skips.used : 0;
  return Math.max(0, settings.skipsPerDay - used);
}

export function newCardsToday(s: EngineState, now: number): number {
  return s.newCards.day === dayKey(now) ? s.newCards.count : 0;
}

export function countNewCard(s: EngineState, now: number): void {
  const today = dayKey(now);
  s.newCards = { day: today, count: (s.newCards.day === today ? s.newCards.count : 0) + 1 };
}

export const PRACTICE_LENGTH = 10;

export function startBreak(
  mode: BreakMode,
  settings: Settings,
  now: number,
  id: string,
  levelAtStart = 1,
): ActiveBreak {
  return {
    id,
    mode,
    startedAt: now,
    required: mode === 'practice' ? PRACTICE_LENGTH : settings.questionsPerBreak,
    correct: 0,
    mistakes: 0,
    current: null,
    last: null,
    penaltyUntil: 0,
    used: [],
    xp: 0,
    unlocked: [],
    levelAtStart,
  };
}

/** Finish the scheduled break and set the next one. */
export function finishScheduled(s: EngineState, settings: Settings, now: number): void {
  s.scheduled = null;
  s.nextDueAt = now + settings.intervalMinutes * MINUTE;
}

/** A finished practice session also counts as a break: push the next one back. */
export function finishPractice(s: EngineState, settings: Settings, now: number): void {
  s.practice = null;
  if (!s.scheduled) s.nextDueAt = Math.max(s.nextDueAt, now + settings.intervalMinutes * MINUTE);
}

export function useSkip(s: EngineState, settings: Settings, now: number): boolean {
  if (!s.scheduled || skipsLeft(s, settings, now) <= 0) return false;
  const today = dayKey(now);
  s.skips = { day: today, used: (s.skips.day === today ? s.skips.used : 0) + 1 };
  finishScheduled(s, settings, now);
  return true;
}

export function pause(s: EngineState, settings: Settings, until: number, now: number): boolean {
  if (settings.strictMode || s.scheduled) return false;
  s.pausedUntil = Math.max(until, now);
  return true;
}

export function resume(s: EngineState, settings: Settings, now: number): void {
  s.pausedUntil = 0;
  // Don't ambush the user the instant they resume.
  s.nextDueAt = Math.max(s.nextDueAt, now + Math.min(settings.intervalMinutes, 5) * MINUTE);
}

/** Settings changed: keep the countdown sensible (never later than the new interval). */
export function onIntervalChanged(s: EngineState, settings: Settings, now: number): void {
  s.nextDueAt = Math.min(s.nextDueAt, now + settings.intervalMinutes * MINUTE);
}
