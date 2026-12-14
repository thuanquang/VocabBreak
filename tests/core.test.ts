import { describe, expect, it } from 'vitest';
import { checkTyped, editDistance, normalizeAnswer } from '../src/core/answer';
import { hostMatches, isQuizSite, normalizeDomain, pageHost } from '../src/core/sites';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';
import {
  checkAchievements,
  freshStats,
  levelInfo,
  mergeStats,
  recordAnswer,
  touchStreak,
  visibleStreak,
  xpForLevel,
} from '../src/core/gamification';
import { buildQuestion, parseExample, pickDistractors } from '../src/core/questions';
import { masteryOf, pickCard, ratingFor, review, stageOf, type Progress } from '../src/core/srs';
import {
  finishPractice,
  finishScheduled,
  initialEngine,
  isDue,
  pause,
  skipsLeft,
  useSkip,
  startBreak,
} from '../src/core/breaks';
import { addDays, dayKey, daysBetween } from '../src/core/time';
import type { WordCard } from '../src/core/types';

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const card = (word: string, extra: Partial<WordCard> = {}): WordCard => ({
  id: `t-${word}`,
  word,
  pos: 'noun',
  cefr: 'A2',
  def: `definition of something (${word.length})`,
  vi: `nghĩa ${word}`,
  example: `I really like this {{${word}}} a lot.`,
  topic: 'everyday',
  source: 'deck',
  ...extra,
});

describe('sites', () => {
  it('normalises user input to a bare domain', () => {
    expect(normalizeDomain('https://www.YouTube.com/watch?v=1')).toBe('youtube.com');
    expect(normalizeDomain('*.reddit.com')).toBe('reddit.com');
    expect(normalizeDomain('m.facebook.com:443/home')).toBe('m.facebook.com');
    expect(normalizeDomain('localhost')).toBe('localhost');
    expect(normalizeDomain('not a domain')).toBeNull();
    expect(normalizeDomain('youtube')).toBeNull();
    expect(normalizeDomain('')).toBeNull();
  });

  it('stores non-ASCII domains the way tab addresses report them', () => {
    const d = normalizeDomain('Bücher.de');
    expect(d).toBe('xn--bcher-kva.de');
    expect(isQuizSite('https://www.bücher.de/x', { ...DEFAULT_SETTINGS, siteMode: 'list', blockList: [d!] })).toBe(true);
  });

  it('matches subdomains but not lookalikes', () => {
    expect(hostMatches('m.youtube.com', 'youtube.com')).toBe(true);
    expect(hostMatches('youtube.com', 'youtube.com')).toBe(true);
    expect(hostMatches('notyoutube.com', 'youtube.com')).toBe(false);
    expect(hostMatches('youtube.com.evil.io', 'youtube.com')).toBe(false);
  });

  it('ignores query strings and fragments (no #localhost bypass)', () => {
    const rules = { siteMode: 'everywhere' as const, blockList: [], allowList: ['localhost'] };
    expect(isQuizSite('https://youtube.com/watch#localhost', rules)).toBe(true);
    expect(isQuizSite('https://youtube.com/?x=localhost', rules)).toBe(true);
    expect(isQuizSite('http://localhost:3000/', rules)).toBe(false);
  });

  it('only covers web pages', () => {
    const rules = { siteMode: 'everywhere' as const, blockList: [], allowList: [] };
    expect(isQuizSite('chrome://extensions', rules)).toBe(false);
    expect(isQuizSite('file:///C:/a.html', rules)).toBe(false);
    expect(isQuizSite('https://chromewebstore.google.com/detail/x', rules)).toBe(false);
    expect(pageHost('https://Example.COM./a')).toBe('example.com');
  });

  it('list mode covers only listed sites', () => {
    const rules = { siteMode: 'list' as const, blockList: ['youtube.com'], allowList: [] };
    expect(isQuizSite('https://www.youtube.com/', rules)).toBe(true);
    expect(isQuizSite('https://github.com/', rules)).toBe(false);
  });
});

describe('answer checking', () => {
  it('normalises case, accents, quotes and spacing', () => {
    expect(normalizeAnswer('  Café  ')).toBe('cafe');
    expect(normalizeAnswer('don’t')).toBe("don't");
    expect(normalizeAnswer('Give   Up!')).toBe('give up');
  });

  it('computes edit distance with transpositions', () => {
    expect(editDistance('recieve', 'receive')).toBe(1);
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
  });

  it('accepts exact, forgives small typos on longer words, rejects others', () => {
    expect(checkTyped('Reluctant', ['reluctant'])).toBe('exact');
    expect(checkTyped('reluctent', ['reluctant'])).toBe('almost');
    expect(checkTyped('cat', ['car'])).toBe('wrong');
    expect(checkTyped('e-mail', ['email'])).toBe('exact');
    expect(checkTyped('', ['x'])).toBe('wrong');
    expect(checkTyped('acommodation', ['accommodation'])).toBe('almost');
  });
});

describe('settings', () => {
  it('repairs bad values', () => {
    const s = sanitizeSettings({
      intervalMinutes: 1,
      levels: ['B2', 'Z9'],
      kinds: { meaning: false, listen: false, reverse: false, 'cloze-choice': false, 'cloze-type': false, spell: false },
      blockList: ['https://www.youtube.com/x', 'junk', 'youtube.com'],
      siteMode: 'nope',
    });
    expect(s.intervalMinutes).toBe(5);
    expect(s.levels).toEqual(['B2']);
    expect(s.kinds.meaning).toBe(true);
    expect(s.blockList).toEqual(['youtube.com']);
    expect(s.siteMode).toBe('list');
  });

  it('returns defaults for garbage', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('time', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-03-01', '2026-03-02')).toBe(1);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('streaks', () => {
  it('extends on consecutive days and resets after a gap', () => {
    let s = { current: 0, best: 0, lastDay: null as string | null, freezes: 0 };
    s = touchStreak(s, '2026-01-01').streak;
    s = touchStreak(s, '2026-01-02').streak;
    s = touchStreak(s, '2026-01-02').streak;
    expect(s.current).toBe(2);
    s = touchStreak(s, '2026-01-05').streak;
    expect(s.current).toBe(1);
    expect(s.best).toBe(2);
  });

  it('earns a freeze every 7 days and spends it on a missed day', () => {
    let s = { current: 0, best: 0, lastDay: null as string | null, freezes: 0 };
    for (let i = 0; i < 7; i++) s = touchStreak(s, addDays('2026-01-01', i)).streak;
    expect(s.current).toBe(7);
    expect(s.freezes).toBe(1);
    // Miss Jan 8, come back Jan 9.
    expect(visibleStreak(s, '2026-01-09')).toEqual({ days: 7, atRisk: true, doneToday: false });
    s = touchStreak(s, '2026-01-09').streak;
    expect(s.current).toBe(8);
    expect(s.freezes).toBe(0);
    expect(visibleStreak(s, '2026-01-12').days).toBe(0);
  });
});

describe('xp, levels and achievements', () => {
  it('has a monotonic level curve', () => {
    expect(xpForLevel(1)).toBe(0);
    for (let l = 2; l < 40; l++) expect(xpForLevel(l)).toBeGreaterThan(xpForLevel(l - 1));
    expect(levelInfo(0).level).toBe(1);
    expect(levelInfo(xpForLevel(5)).level).toBe(5);
    expect(levelInfo(xpForLevel(5) - 1).level).toBe(4);
  });

  it('awards xp with combo and speed bonuses and tracks the daily goal', () => {
    const stats = freshStats();
    const now = new Date(2026, 0, 1, 12).getTime();
    const a = recordAnswer(stats, { correct: true, cefr: 'B1', firstTry: true, elapsedMs: 3000, now, dailyGoal: 2 });
    expect(a.xp).toBe(8 + 0 + 2);
    const b = recordAnswer(stats, { correct: true, cefr: 'B1', firstTry: true, elapsedMs: 9000, now, dailyGoal: 2 });
    expect(b.xp).toBe(8 + 1);
    expect(b.goalJustMet).toBe(true);
    const c = recordAnswer(stats, { correct: false, cefr: 'B1', firstTry: true, elapsedMs: 9000, now, dailyGoal: 2 });
    expect(c.combo).toBe(0);
    expect(stats.answered).toBe(3);
    expect(stats.correct).toBe(2);
    expect(stats.streak.current).toBe(1);
    expect(stats.days[dayKey(now)].goalMet).toBe(true);
  });

  it('unlocks achievements once', () => {
    const stats = freshStats();
    stats.correct = 1;
    const ctx = { stats, known: 30, mastered: 0, level: 1 };
    expect(checkAchievements(ctx, 1)).toEqual(expect.arrayContaining(['first-word', 'known-25']));
    expect(checkAchievements(ctx, 2)).toEqual([]);
  });

  it('merges stats across devices', () => {
    const a = freshStats();
    const b = freshStats();
    a.xp = 10;
    b.xp = 5;
    b.days['2026-01-01'] = { answered: 2, correct: 1, xp: 5, breaks: 1 };
    b.achievements['first-word'] = 100;
    const m = mergeStats(a, [b]);
    expect(m.xp).toBe(15);
    expect(m.days['2026-01-01'].correct).toBe(1);
    expect(m.achievements['first-word']).toBe(100);
    expect(a.xp).toBe(10);
  });
});

describe('questions', () => {
  const pool = ['apple', 'banana', 'cherry', 'grape', 'lemon', 'mango'].map((w) => card(w));

  it('parses cloze examples', () => {
    expect(parseExample('She {{went}} home.')).toEqual({ before: 'She ', target: 'went', after: ' home.' });
    expect(parseExample('No marker')).toBeNull();
  });

  it('never repeats the target in distractors', () => {
    const d = pickDistractors(pool[0], pool, seeded(3));
    expect(d).toHaveLength(3);
    expect(d.map((c) => c.word)).not.toContain('apple');
    expect(new Set(d.map((c) => c.word)).size).toBe(3);
  });

  it('builds a multiple-choice question whose key points at the target', () => {
    const { question, key } = buildQuestion({
      card: pool[0],
      stage: 'new',
      kinds: { ...DEFAULT_SETTINGS.kinds },
      meaningLanguage: 'vi',
      pool,
      rng: seeded(7),
      forceKind: 'meaning',
    });
    expect(question.word).toBe('apple');
    expect(question.choices).toHaveLength(4);
    const right = question.choices!.find((c) => c.id === key.choiceId)!;
    expect(right.gloss?.vi).toBe('nghĩa apple');
    expect(JSON.stringify(question)).not.toContain('"key"');
  });

  it('builds typing questions without leaking the answer', () => {
    const { question, key } = buildQuestion({
      card: pool[1],
      stage: 'review',
      kinds: { ...DEFAULT_SETTINGS.kinds },
      meaningLanguage: 'en',
      pool,
      rng: seeded(2),
      forceKind: 'cloze-type',
    });
    expect(key.accepted).toEqual(['banana']);
    expect(question.sentence?.before).toBe('I really like this ');
    expect(JSON.stringify(question)).not.toContain('banana');
    expect(question.hint).toEqual({ first: 'b', length: 6 });
  });

  it('falls back to a feasible kind when examples are missing', () => {
    const lonely = card('solo', { example: undefined });
    const { question } = buildQuestion({
      card: lonely,
      stage: 'review',
      kinds: { ...DEFAULT_SETTINGS.kinds, spell: false, reverse: false },
      meaningLanguage: 'en',
      pool: [lonely, ...pool],
      rng: seeded(5),
    });
    expect(['meaning', 'listen']).toContain(question.kind);
  });
});

describe('spaced repetition', () => {
  it('moves a card through learning to review', async () => {
    const now = Date.UTC(2026, 0, 1);
    let p: Progress | undefined;
    p = await review('x', p, 3, true, now);
    expect(p.seen).toBe(1);
    expect(stageOf(p)).toBe('learning');
    p = await review('x', p, 3, true, p.dueAt + 1000);
    p = await review('x', p, 3, true, p.dueAt + 1000);
    expect(p.correct).toBe(3);
    expect(p.dueAt).toBeGreaterThan(now);
    expect(['known', 'mastered', 'learning']).toContain(masteryOf(p));
    const again = await review('x', p, 1, false, p.dueAt + 1000);
    expect(again.dueAt - (p.dueAt + 1000)).toBeLessThan(60 * 60 * 1000);
  });

  it('never reviews back in time', async () => {
    const p = await review('y', undefined, 3, true, 1_000_000);
    const q = await review('y', p, 3, true, 10);
    expect(q.reviewedAt).toBeGreaterThan(p.reviewedAt);
  });

  it('picks due cards first, then new cards under the cap', async () => {
    const now = Date.UTC(2026, 0, 10);
    const cards = ['a', 'b', 'c'].map((w) => card(w));
    const progress = new Map<string, Progress>();
    const pa = await review('t-a', undefined, 3, true, now - 10 * 86400000);
    progress.set('t-a', { ...pa, dueAt: now - 1 });
    const due = pickCard({ now, candidates: cards, progress, exclude: new Set(), newToday: 0, newPerDay: 5 });
    expect(due?.card.id).toBe('t-a');
    progress.set('t-a', { ...pa, dueAt: now + 86400000 });
    const fresh = pickCard({ now, candidates: cards, progress, exclude: new Set(), newToday: 0, newPerDay: 5 });
    expect(fresh?.isNew).toBe(true);
    const capped = pickCard({ now, candidates: cards, progress, exclude: new Set(), newToday: 5, newPerDay: 5 });
    expect(capped?.card.id).toBe('t-a');
  });

  it('prefers the learner’s own words among new cards', () => {
    const cards = [card('deckword'), card('mine', { source: 'custom' })];
    const pick = pickCard({
      now: 0,
      candidates: cards,
      progress: new Map(),
      exclude: new Set(),
      newToday: 0,
      newPerDay: 5,
      rng: seeded(9),
    });
    expect(pick?.card.word).toBe('mine');
  });

  it('maps answers to ratings', () => {
    expect(ratingFor({ correct: false, almost: false, firstTry: true, elapsedMs: 1, typing: false })).toBe(1);
    expect(ratingFor({ correct: true, almost: true, firstTry: true, elapsedMs: 1, typing: true })).toBe(2);
    expect(ratingFor({ correct: true, almost: false, firstTry: true, elapsedMs: 3000, typing: true })).toBe(4);
    expect(ratingFor({ correct: true, almost: false, firstTry: true, elapsedMs: 8000, typing: false })).toBe(3);
  });
});

describe('break engine', () => {
  const settings = { ...DEFAULT_SETTINGS, intervalMinutes: 10, skipsPerDay: 1 };

  it('becomes due after the interval and resets when finished', () => {
    const now = 1_000_000;
    const s = initialEngine(now, settings);
    expect(isDue(s, now)).toBe(false);
    expect(isDue(s, now + 10 * 60000)).toBe(true);
    s.scheduled = startBreak('scheduled', settings, now, 'b1');
    expect(isDue(s, now + 20 * 60000)).toBe(false);
    finishScheduled(s, settings, now + 20 * 60000);
    expect(s.nextDueAt).toBe(now + 30 * 60000);
  });

  it('limits skips per day and disables them in strict mode', () => {
    const now = new Date(2026, 0, 1, 10).getTime();
    const s = initialEngine(now, settings);
    s.scheduled = startBreak('scheduled', settings, now, 'b1');
    expect(skipsLeft(s, settings, now)).toBe(1);
    expect(useSkip(s, settings, now)).toBe(true);
    s.scheduled = startBreak('scheduled', settings, now, 'b2');
    expect(useSkip(s, settings, now)).toBe(false);
    expect(skipsLeft(s, { ...settings, strictMode: true }, now + 86400000)).toBe(0);
  });

  it('blocks pausing in strict mode and during a break', () => {
    const s = initialEngine(0, settings);
    expect(pause(s, { ...settings, strictMode: true }, 1000, 0)).toBe(false);
    s.scheduled = startBreak('scheduled', settings, 0, 'b');
    expect(pause(s, settings, 1000, 0)).toBe(false);
  });

  it('practice pushes the next break back', () => {
    const s = initialEngine(0, settings);
    s.nextDueAt = 60000;
    s.practice = startBreak('practice', settings, 0, 'p');
    finishPractice(s, settings, 30000);
    expect(s.nextDueAt).toBe(30000 + 10 * 60000);
  });
});
