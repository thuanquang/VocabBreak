import {
  CEFR_LEVELS,
  QUESTION_KINDS,
  TOPICS,
  type Cefr,
  type MeaningLanguage,
  type QuestionKind,
  type Topic,
  type UiLanguage,
} from './types';
import { normalizeDomain } from './sites';

export type SiteMode = 'list' | 'everywhere';
export type ThemePref = 'system' | 'light' | 'dark';
export type MotionPref = 'system' | 'reduce' | 'full';
export type Accent = 'en-US' | 'en-GB';

export interface Settings {
  version: 1;
  onboarded: boolean;
  uiLanguage: UiLanguage;
  meaningLanguage: MeaningLanguage;
  levels: Cefr[];
  /** Empty array = all topics. */
  topics: Topic[];
  kinds: Record<QuestionKind, boolean>;
  intervalMinutes: number;
  questionsPerBreak: number;
  penaltySeconds: number;
  siteMode: SiteMode;
  /** Sites that get breaks in "list" mode. */
  blockList: string[];
  /** Sites never interrupted in "everywhere" mode. */
  allowList: string[];
  strictMode: boolean;
  skipsPerDay: number;
  dailyGoal: number;
  newPerDay: number;
  autoSpeak: boolean;
  accent: Accent;
  sound: boolean;
  theme: ThemePref;
  motion: MotionPref;
}

export const SITE_PRESETS: Record<string, string[]> = {
  video: ['youtube.com', 'netflix.com', 'twitch.tv', 'tiktok.com'],
  social: ['facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'reddit.com', 'threads.net'],
  news: ['news.google.com', 'cnn.com', 'bbc.com', 'vnexpress.net', 'dantri.com.vn', 'kenh14.vn'],
  shopping: ['shopee.vn', 'lazada.vn', 'amazon.com', 'tiki.vn'],
};

export const DEFAULT_BLOCK_LIST = [
  'youtube.com',
  'facebook.com',
  'tiktok.com',
  'instagram.com',
  'x.com',
  'reddit.com',
];

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  onboarded: false,
  uiLanguage: 'en',
  meaningLanguage: 'both',
  levels: ['A2', 'B1'],
  topics: [],
  kinds: {
    meaning: true,
    listen: true,
    reverse: true,
    'cloze-choice': true,
    'cloze-type': true,
    spell: true,
  },
  intervalMinutes: 25,
  questionsPerBreak: 2,
  penaltySeconds: 12,
  siteMode: 'list',
  blockList: DEFAULT_BLOCK_LIST,
  allowList: [],
  strictMode: false,
  skipsPerDay: 2,
  dailyGoal: 10,
  newPerDay: 10,
  autoSpeak: false,
  accent: 'en-US',
  sound: true,
  theme: 'system',
  motion: 'system',
};

export const LIMITS = {
  intervalMinutes: [5, 180],
  questionsPerBreak: [1, 5],
  penaltySeconds: [5, 120],
  skipsPerDay: [0, 5],
  dailyGoal: [3, 60],
  newPerDay: [0, 40],
} as const satisfies Record<string, readonly [number, number]>;

function clampInt(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function domainList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const out: string[] = [];
  for (const item of value) {
    const d = typeof item === 'string' ? normalizeDomain(item) : null;
    if (d && !out.includes(d)) out.push(d);
  }
  return out.slice(0, 200);
}

/** Repair any stored/synced settings object into a valid Settings. */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;

  const levels = Array.isArray(r.levels)
    ? CEFR_LEVELS.filter((l) => (r.levels as unknown[]).includes(l))
    : d.levels;
  const topics = Array.isArray(r.topics)
    ? TOPICS.filter((t) => (r.topics as unknown[]).includes(t))
    : d.topics;

  const kindsRaw = (r.kinds && typeof r.kinds === 'object' ? r.kinds : {}) as Record<string, unknown>;
  const kinds = Object.fromEntries(
    QUESTION_KINDS.map((k) => [k, typeof kindsRaw[k] === 'boolean' ? kindsRaw[k] : d.kinds[k]]),
  ) as Record<QuestionKind, boolean>;
  // Never allow every kind to be off.
  if (!Object.values(kinds).some(Boolean)) kinds.meaning = true;

  return {
    version: 1,
    onboarded: r.onboarded === true,
    uiLanguage: pick(r.uiLanguage, ['en', 'vi'] as const, d.uiLanguage),
    meaningLanguage: pick(r.meaningLanguage, ['en', 'vi', 'both'] as const, d.meaningLanguage),
    levels: levels.length ? levels : d.levels,
    topics,
    kinds,
    intervalMinutes: clampInt(r.intervalMinutes, LIMITS.intervalMinutes, d.intervalMinutes),
    questionsPerBreak: clampInt(r.questionsPerBreak, LIMITS.questionsPerBreak, d.questionsPerBreak),
    penaltySeconds: clampInt(r.penaltySeconds, LIMITS.penaltySeconds, d.penaltySeconds),
    siteMode: pick(r.siteMode, ['list', 'everywhere'] as const, d.siteMode),
    blockList: domainList(r.blockList, d.blockList),
    allowList: domainList(r.allowList, d.allowList),
    strictMode: r.strictMode === true,
    skipsPerDay: clampInt(r.skipsPerDay, LIMITS.skipsPerDay, d.skipsPerDay),
    dailyGoal: clampInt(r.dailyGoal, LIMITS.dailyGoal, d.dailyGoal),
    newPerDay: clampInt(r.newPerDay, LIMITS.newPerDay, d.newPerDay),
    autoSpeak: r.autoSpeak === true,
    accent: pick(r.accent, ['en-US', 'en-GB'] as const, d.accent),
    sound: typeof r.sound === 'boolean' ? r.sound : d.sound,
    theme: pick(r.theme, ['system', 'light', 'dark'] as const, d.theme),
    motion: pick(r.motion, ['system', 'reduce', 'full'] as const, d.motion),
  };
}
