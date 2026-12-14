import type { Cefr } from './types';
import { dayKey, daysBetween } from './time';

export interface DayStat {
  answered: number;
  correct: number;
  xp: number;
  breaks: number;
  goalMet?: boolean;
}

export interface Streak {
  current: number;
  best: number;
  lastDay: string | null;
  freezes: number;
}

export interface Stats {
  xp: number;
  answered: number;
  correct: number;
  combo: number;
  bestCombo: number;
  breaks: number;
  perfectBreaks: number;
  fastAnswers: number;
  skipsUsed: number;
  wordsAdded: number;
  days: Record<string, DayStat>;
  streak: Streak;
  achievements: Record<string, number>;
  flags: { comeback?: boolean; nightOwl?: boolean };
}

export const EMPTY_STATS: Stats = {
  xp: 0,
  answered: 0,
  correct: 0,
  combo: 0,
  bestCombo: 0,
  breaks: 0,
  perfectBreaks: 0,
  fastAnswers: 0,
  skipsUsed: 0,
  wordsAdded: 0,
  days: {},
  streak: { current: 0, best: 0, lastDay: null, freezes: 0 },
  achievements: {},
  flags: {},
};

export function freshStats(): Stats {
  return structuredClone(EMPTY_STATS);
}

export const BASE_XP: Record<Cefr, number> = { A1: 5, A2: 6, B1: 8, B2: 10, C1: 12, C2: 15 };
export const FAST_MS = 5_000;
export const MAX_FREEZES = 2;

export function xpFor(o: { cefr: Cefr; firstTry: boolean; combo: number; fast: boolean }): number {
  const base = BASE_XP[o.cefr] * (o.firstTry ? 1 : 0.5);
  return Math.round(base + Math.min(Math.max(o.combo - 1, 0), 5) + (o.fast ? 2 : 0));
}

/** Cumulative XP needed to reach `level` (level 1 = 0). */
export function xpForLevel(level: number): number {
  return level <= 1 ? 0 : Math.round(40 * Math.pow(level - 1, 1.6));
}

export function levelInfo(xp: number): { level: number; into: number; span: number; progress: number } {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  const floor = xpForLevel(level);
  const span = xpForLevel(level + 1) - floor;
  return { level, into: xp - floor, span, progress: span ? (xp - floor) / span : 0 };
}

export type TitleKey =
  | 'newcomer'
  | 'explorer'
  | 'reader'
  | 'wordsmith'
  | 'linguist'
  | 'scholar'
  | 'lexicographer';

export function titleFor(level: number): TitleKey {
  if (level >= 30) return 'lexicographer';
  if (level >= 20) return 'scholar';
  if (level >= 15) return 'linguist';
  if (level >= 10) return 'wordsmith';
  if (level >= 6) return 'reader';
  if (level >= 3) return 'explorer';
  return 'newcomer';
}

function bumpDay(stats: Stats, key: string): DayStat {
  stats.days[key] ??= { answered: 0, correct: 0, xp: 0, breaks: 0 };
  return stats.days[key];
}

/** Advance the streak because the learner got something right on `today`. */
export function touchStreak(streak: Streak, today: string): { streak: Streak; comeback: boolean } {
  const s = { ...streak };
  let comeback = false;
  if (s.lastDay === today) return { streak: s, comeback };
  if (!s.lastDay) {
    s.current = 1;
  } else {
    const gap = daysBetween(s.lastDay, today);
    if (gap <= 0) return { streak: s, comeback };
    if (gap === 1) {
      s.current += 1;
    } else {
      const missed = gap - 1;
      comeback = gap >= 8;
      if (s.freezes >= missed) {
        s.freezes -= missed;
        s.current += 1;
      } else {
        s.current = 1;
      }
    }
  }
  s.lastDay = today;
  s.best = Math.max(s.best, s.current);
  if (s.current > 0 && s.current % 7 === 0 && s.freezes < MAX_FREEZES) s.freezes += 1;
  return { streak: s, comeback };
}

/** Streak as it should be displayed today (0 if broken beyond what freezes cover). */
export function visibleStreak(streak: Streak, today: string): { days: number; atRisk: boolean; doneToday: boolean } {
  if (!streak.lastDay) return { days: 0, atRisk: false, doneToday: false };
  const gap = daysBetween(streak.lastDay, today);
  if (gap <= 0) return { days: streak.current, atRisk: false, doneToday: true };
  if (gap === 1) return { days: streak.current, atRisk: true, doneToday: false };
  if (gap - 1 <= streak.freezes) return { days: streak.current, atRisk: true, doneToday: false };
  return { days: 0, atRisk: false, doneToday: false };
}

export interface AnswerEvent {
  correct: boolean;
  cefr: Cefr;
  firstTry: boolean;
  elapsedMs: number;
  now: number;
  dailyGoal: number;
}

/** Apply an answer to stats. Returns the XP earned and the combo after the answer. */
export function recordAnswer(stats: Stats, e: AnswerEvent): { xp: number; combo: number; goalJustMet: boolean } {
  const today = dayKey(e.now);
  const day = bumpDay(stats, today);
  stats.answered += 1;
  day.answered += 1;
  if (!e.correct) {
    stats.combo = 0;
    return { xp: 0, combo: 0, goalJustMet: false };
  }
  stats.correct += 1;
  day.correct += 1;
  stats.combo = e.firstTry ? stats.combo + 1 : 1;
  stats.bestCombo = Math.max(stats.bestCombo, stats.combo);
  const fast = e.firstTry && e.elapsedMs < FAST_MS;
  if (fast) stats.fastAnswers += 1;
  const xp = xpFor({ cefr: e.cefr, firstTry: e.firstTry, combo: stats.combo, fast });
  stats.xp += xp;
  day.xp += xp;
  const { streak, comeback } = touchStreak(stats.streak, today);
  stats.streak = streak;
  if (comeback) stats.flags.comeback = true;
  const hour = new Date(e.now).getHours();
  if (hour < 4) stats.flags.nightOwl = true;
  let goalJustMet = false;
  if (!day.goalMet && day.correct >= e.dailyGoal) {
    day.goalMet = true;
    goalJustMet = true;
  }
  return { xp, combo: stats.combo, goalJustMet };
}

export function recordBreak(stats: Stats, now: number, perfect: boolean): void {
  stats.breaks += 1;
  if (perfect) stats.perfectBreaks += 1;
  bumpDay(stats, dayKey(now)).breaks += 1;
}

/** Drop day records older than ~13 months to keep storage small. */
export function pruneDays(stats: Stats, now: number): void {
  const today = dayKey(now);
  for (const key of Object.keys(stats.days)) {
    if (daysBetween(key, today) > 400) delete stats.days[key];
  }
}

export interface AchievementContext {
  stats: Stats;
  known: number;
  mastered: number;
  level: number;
}

export interface AchievementDef {
  id: string;
  icon: string;
  /** Progress towards the goal, 0..1. */
  progress: (c: AchievementContext) => number;
}

const ratio = (v: number, target: number) => Math.min(1, v / target);
const goalDays = (s: Stats) => Object.values(s.days).filter((d) => d.goalMet).length;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-word', icon: '✦', progress: (c) => ratio(c.stats.correct, 1) },
  { id: 'streak-3', icon: '3', progress: (c) => ratio(c.stats.streak.best, 3) },
  { id: 'streak-7', icon: '7', progress: (c) => ratio(c.stats.streak.best, 7) },
  { id: 'streak-30', icon: '30', progress: (c) => ratio(c.stats.streak.best, 30) },
  { id: 'streak-100', icon: '100', progress: (c) => ratio(c.stats.streak.best, 100) },
  { id: 'known-25', icon: '25', progress: (c) => ratio(c.known, 25) },
  { id: 'known-100', icon: '100', progress: (c) => ratio(c.known, 100) },
  { id: 'known-500', icon: '500', progress: (c) => ratio(c.known, 500) },
  { id: 'mastered-50', icon: '★', progress: (c) => ratio(c.mastered, 50) },
  { id: 'mastered-250', icon: '★★', progress: (c) => ratio(c.mastered, 250) },
  { id: 'goal-7', icon: '◎', progress: (c) => ratio(goalDays(c.stats), 7) },
  { id: 'perfect-10', icon: '✓', progress: (c) => ratio(c.stats.perfectBreaks, 10) },
  { id: 'quick-25', icon: '⚡', progress: (c) => ratio(c.stats.fastAnswers, 25) },
  { id: 'combo-15', icon: '×15', progress: (c) => ratio(c.stats.bestCombo, 15) },
  { id: 'level-5', icon: 'V', progress: (c) => ratio(c.level, 5) },
  { id: 'level-10', icon: 'X', progress: (c) => ratio(c.level, 10) },
  { id: 'level-20', icon: 'XX', progress: (c) => ratio(c.level, 20) },
  { id: 'own-words-10', icon: '✎', progress: (c) => ratio(c.stats.wordsAdded, 10) },
  { id: 'comeback', icon: '↺', progress: (c) => (c.stats.flags.comeback ? 1 : 0) },
  { id: 'night-owl', icon: '☾', progress: (c) => (c.stats.flags.nightOwl ? 1 : 0) },
];

/** Unlock anything newly complete. Returns the ids unlocked by this call. */
export function checkAchievements(c: AchievementContext, now: number): string[] {
  const unlocked: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (c.stats.achievements[a.id]) continue;
    if (a.progress(c) >= 1) {
      c.stats.achievements[a.id] = now;
      unlocked.push(a.id);
    }
  }
  return unlocked;
}

/** Combine this device's stats with other devices' (for signed-in users). */
export function mergeStats(local: Stats, others: Stats[]): Stats {
  if (!others.length) return local;
  const merged = structuredClone(local);
  for (const o of others) {
    merged.xp += o.xp;
    merged.answered += o.answered;
    merged.correct += o.correct;
    merged.bestCombo = Math.max(merged.bestCombo, o.bestCombo);
    merged.breaks += o.breaks;
    merged.perfectBreaks += o.perfectBreaks;
    merged.fastAnswers += o.fastAnswers;
    merged.wordsAdded += o.wordsAdded;
    for (const [k, d] of Object.entries(o.days ?? {})) {
      const m = (merged.days[k] ??= { answered: 0, correct: 0, xp: 0, breaks: 0 });
      m.answered += d.answered;
      m.correct += d.correct;
      m.xp += d.xp;
      m.breaks += d.breaks;
      m.goalMet = m.goalMet || d.goalMet;
    }
    for (const [id, at] of Object.entries(o.achievements ?? {})) {
      merged.achievements[id] = Math.min(merged.achievements[id] ?? at, at);
    }
    merged.flags = { ...o.flags, ...merged.flags };
    // Streak: take whichever device has the more recent and longer run.
    const a = merged.streak;
    const b = o.streak;
    if (b?.lastDay && (!a.lastDay || b.lastDay > a.lastDay || (b.lastDay === a.lastDay && b.current > a.current))) {
      merged.streak = { ...b, best: Math.max(a.best, b.best), freezes: Math.max(a.freezes, b.freezes) };
    } else {
      merged.streak = { ...a, best: Math.max(a.best, b?.best ?? 0) };
    }
  }
  return merged;
}
