import { browser } from 'wxt/browser';
import { checkTyped } from '@/core/answer';
import {
  countNewCard,
  finishPractice,
  finishScheduled,
  isDue,
  isPaused,
  newCardsToday,
  skipsLeft,
  startBreak,
  useSkip,
  type ActiveBreak,
  type BreakMode,
  type EngineState,
} from '@/core/breaks';
import {
  checkAchievements,
  levelInfo,
  mergeStats,
  pruneDays,
  recordAnswer,
  recordBreak,
  visibleStreak,
  type Stats,
} from '@/core/gamification';
import { buildQuestion, isTypingKind, plainExample } from '@/core/questions';
import type { Settings } from '@/core/settings';
import { isQuizSite } from '@/core/sites';
import { masteryOf, pickCard, ratingFor, review, stageOf } from '@/core/srs';
import { dayKey } from '@/core/time';
import type { AnswerInput, GradeResult, WordCard } from '@/core/types';
import type { BreakSummary, BreakView, Push } from '@/shared/messages';
import { addReview, allProgress, getProgress, putProgress } from './db';
import { allCards, candidates } from './decks';
import { emit } from './events';
import {
  getEngine,
  getOverlayTabs,
  getSettings,
  getStats,
  getSyncMeta,
  setEngine,
  setOverlayTabs,
  setStats,
  withLock,
} from './store';

const OVERLAY_FILE = '/overlay.js';

function prefsOf(s: Settings): BreakView['prefs'] {
  return {
    uiLanguage: s.uiLanguage,
    meaningLanguage: s.meaningLanguage,
    autoSpeak: s.autoSpeak,
    accent: s.accent,
    sound: s.sound,
    theme: s.theme,
    motion: s.motion,
  };
}

function slot(engine: EngineState, mode: BreakMode): ActiveBreak | null {
  return mode === 'scheduled' ? engine.scheduled : engine.practice;
}

function phaseOf(b: ActiveBreak, now: number): BreakView['phase'] {
  if (b.current) return 'question';
  if (b.last && b.penaltyUntil > now) return 'penalty';
  if (b.last) return 'feedback';
  return 'question';
}

function viewOf(b: ActiveBreak, engine: EngineState, settings: Settings, now: number, summary: BreakSummary | null = null): BreakView {
  return {
    id: b.id,
    mode: b.mode,
    phase: summary ? 'done' : phaseOf(b, now),
    required: b.required,
    correct: b.correct,
    mistakes: b.mistakes,
    question: b.current?.question ?? null,
    result: b.last?.result ?? null,
    answered: b.current ? null : b.last ? { question: b.last.question, ...b.last.answer } : null,
    penaltyUntil: b.penaltyUntil,
    skipsLeft: b.mode === 'scheduled' ? skipsLeft(engine, settings, now) : 0,
    strict: settings.strictMode,
    summary,
    prefs: prefsOf(settings),
    now,
  };
}

/** Put a fresh question into the break. Returns false if there is nothing to ask. */
async function serveQuestion(b: ActiveBreak, engine: EngineState, settings: Settings, now: number): Promise<boolean> {
  const { cards } = await allCards();
  const pool = candidates(cards, settings);
  if (!pool.length) return false;
  const progress = await allProgress();
  const pick = pickCard({
    now,
    candidates: pool,
    progress,
    exclude: new Set(b.used.slice(-12)),
    newToday: newCardsToday(engine, now),
    newPerDay: settings.newPerDay,
  });
  if (!pick) return false;
  // Distractors come from the same levels when possible, all cards otherwise.
  const distractorPool = pool.length >= 8 ? pool : cards;
  const { question, key } = buildQuestion({
    card: pick.card,
    stage: stageOf(progress.get(pick.card.id)),
    kinds: settings.kinds,
    meaningLanguage: settings.meaningLanguage,
    pool: distractorPool,
  });
  b.current = { question, key, servedAt: now, attempts: 0 };
  b.last = null;
  b.penaltyUntil = 0;
  b.used.push(pick.card.id);
  return true;
}

function revealOf(card: WordCard): GradeResult['card'] {
  return {
    word: card.word,
    pos: card.pos,
    ipa: card.ipa,
    def: card.def,
    vi: card.vi,
    example: plainExample(card.example),
    exampleVi: card.exampleVi,
    cefr: card.cefr,
  };
}

async function masteryCounts(): Promise<{ known: number; mastered: number }> {
  const progress = await allProgress();
  let known = 0;
  let mastered = 0;
  for (const p of progress.values()) {
    const m = masteryOf(p);
    if (m === 'known' || m === 'mastered') known++;
    if (m === 'mastered') mastered++;
  }
  return { known, mastered };
}

/** Stats including the user's other devices, for display and achievements. */
export async function displayStats(local?: Stats): Promise<Stats> {
  const stats = local ?? (await getStats());
  const meta = await getSyncMeta();
  return mergeStats(stats, meta.others);
}

async function grade(b: ActiveBreak, input: AnswerInput, settings: Settings, engine: EngineState, now: number): Promise<void> {
  const open = b.current;
  if (!open || open.question.id !== input.questionId) return;
  const { byId } = await allCards();
  const card = byId.get(open.key.cardId);
  if (!card) {
    // The card vanished (e.g. a custom word deleted mid-break): move on to another one.
    b.current = null;
    if (!(await serveQuestion(b, engine, settings, now))) b.correct = b.required;
    return;
  }

  let correct = false;
  let almost = false;
  let expected: string;
  if (open.key.choiceId) {
    correct = input.choiceId === open.key.choiceId;
    const choice = open.question.choices?.find((c) => c.id === open.key.choiceId);
    expected = choice?.text ?? card.word;
  } else {
    const verdict = checkTyped(input.text ?? '', open.key.accepted ?? []);
    correct = verdict !== 'wrong';
    almost = verdict === 'almost';
    expected = open.key.accepted?.[0] ?? card.word;
  }

  // Trust the worker's clock over the page's, but don't count time before the card was visible.
  const elapsedMs = Math.max(0, Math.min(input.elapsedMs, now - open.servedAt, 10 * 60_000));
  const typing = isTypingKind(open.question.kind);
  const rating = ratingFor({ correct, almost, firstTry: true, elapsedMs, typing });

  const before = await getProgress(card.id);
  if (!before || before.seen === 0) countNewCard(engine, now);
  const after = await review(card.id, before, rating, correct, now);
  await putProgress(after);
  await addReview({ cardId: card.id, at: now, correct, almost, ms: elapsedMs, kind: open.question.kind });

  const stats = await getStats();
  const { xp, combo } = recordAnswer(stats, {
    correct,
    cefr: card.cefr,
    firstTry: !almost,
    elapsedMs,
    now,
    dailyGoal: settings.dailyGoal,
  });
  const merged = await displayStats(stats);
  const counts = await masteryCounts();
  const unlocked = checkAchievements({ stats, ...counts, level: levelInfo(merged.xp).level }, now);
  pruneDays(stats, now);
  await setStats(stats);

  b.xp += xp;
  b.unlocked.push(...unlocked);
  if (correct) b.correct += 1;
  else b.mistakes += 1;
  b.penaltyUntil = !correct && b.mode === 'scheduled' ? now + settings.penaltySeconds * 1000 : 0;
  b.current = null;
  b.last = {
    questionId: open.question.id,
    question: open.question,
    answer: { choiceId: input.choiceId, text: input.text?.slice(0, 80) },
    result: {
      correct,
      almost,
      rating,
      expected,
      expectedChoiceId: open.key.choiceId,
      card: revealOf(card),
      xp,
      combo,
    },
  };
  emit('data-changed');
}

async function summaryOf(b: ActiveBreak, settings: Settings, now: number): Promise<BreakSummary> {
  const stats = await displayStats();
  const today = stats.days[dayKey(now)];
  const levelNow = levelInfo(stats.xp).level;
  return {
    xp: b.xp,
    correct: b.correct,
    mistakes: b.mistakes,
    streak: visibleStreak(stats.streak, dayKey(now)).days,
    goal: { done: today?.correct ?? 0, target: settings.dailyGoal },
    unlocked: b.unlocked,
    levelUp: levelNow > b.levelAtStart ? levelNow : null,
  };
}

async function currentLevel(): Promise<number> {
  return levelInfo((await displayStats()).xp).level;
}

// ───────────────────────────── public API ─────────────────────────────

export async function getView(mode: BreakMode): Promise<BreakView | null> {
  return withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    const b = slot(engine, mode);
    if (!b) return null;
    const now = Date.now();
    if (!b.current && !b.last) {
      if (!(await serveQuestion(b, engine, settings, now))) {
        await endBreakLocked(mode, engine, settings, now);
        return null;
      }
      await setEngine(engine);
    }
    return viewOf(b, engine, settings, now);
  });
}

export async function answer(mode: BreakMode, input: AnswerInput): Promise<BreakView> {
  const view = await withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    const b = slot(engine, mode);
    if (!b) throw new Error('No break in progress');
    const now = Date.now();
    await grade(b, input, settings, engine, now);
    await setEngine(engine);
    return viewOf(b, engine, settings, now);
  });
  if (mode === 'scheduled') void broadcast({ vbPush: 'break.changed' });
  return view;
}

export async function next(mode: BreakMode): Promise<BreakView> {
  const view = await withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    const b = slot(engine, mode);
    if (!b) throw new Error('No break in progress');
    const now = Date.now();
    if (b.current) return viewOf(b, engine, settings, now);
    if (b.penaltyUntil > now) return viewOf(b, engine, settings, now);
    if (b.correct >= b.required) {
      const summary = await summaryOf(b, settings, now);
      const done = viewOf(b, engine, settings, now, summary);
      await endBreakLocked(mode, engine, settings, now);
      return done;
    }
    if (!(await serveQuestion(b, engine, settings, now))) {
      const summary = await summaryOf(b, settings, now);
      const done = viewOf(b, engine, settings, now, summary);
      await endBreakLocked(mode, engine, settings, now);
      return done;
    }
    await setEngine(engine);
    return viewOf(b, engine, settings, now);
  });
  if (mode === 'scheduled') void broadcast({ vbPush: view.phase === 'done' ? 'break.ended' : 'break.changed' });
  return view;
}

async function endBreakLocked(mode: BreakMode, engine: EngineState, settings: Settings, now: number): Promise<void> {
  const b = slot(engine, mode);
  if (b && b.correct > 0) {
    const stats = await getStats();
    recordBreak(stats, now, b.mistakes === 0 && b.correct >= b.required);
    const counts = await masteryCounts();
    const merged = await displayStats(stats);
    checkAchievements({ stats, ...counts, level: levelInfo(merged.xp).level }, now);
    await setStats(stats);
    emit('data-changed');
  }
  if (mode === 'scheduled') finishScheduled(engine, settings, now);
  else finishPractice(engine, settings, now);
  await setEngine(engine);
  emit('state-changed');
  void updateBadge();
}

export async function skip(): Promise<BreakView | null> {
  const ok = await withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    const now = Date.now();
    if (!useSkip(engine, settings, now)) return false;
    const stats = await getStats();
    stats.skipsUsed += 1;
    stats.combo = 0;
    await setStats(stats);
    await setEngine(engine);
    return true;
  });
  if (ok) {
    emit('state-changed');
    void broadcast({ vbPush: 'break.ended' });
    void updateBadge();
    return null;
  }
  return getView('scheduled');
}

export async function startPractice(): Promise<BreakView> {
  await withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    if (!engine.practice) {
      engine.practice = startBreak('practice', settings, Date.now(), crypto.randomUUID(), await currentLevel());
      await setEngine(engine);
    }
  });
  const view = await getView('practice');
  if (!view) throw new Error('There are no words to practise. Pick at least one level.');
  return view;
}

export async function endPractice(): Promise<void> {
  await withLock(async () => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    if (engine.practice) await endBreakLocked('practice', engine, settings, Date.now());
  });
}

// ───────────────────────────── scheduling ─────────────────────────────

async function activeTab(): Promise<{ id: number; url?: string } | null> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id != null ? { id: tab.id, url: tab.url } : null;
}

async function canScript(url: string): Promise<boolean> {
  try {
    const origin = new URL(url).origin;
    return await browser.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

async function overlayAlive(tabId: number): Promise<boolean> {
  try {
    const res = await browser.tabs.sendMessage(tabId, { vbPing: true });
    return res === 'pong';
  } catch {
    return false;
  }
}

async function ensureOverlay(tabId: number): Promise<boolean> {
  if (await overlayAlive(tabId)) return true;
  try {
    // The site script comes along, so a tab that never had it (opened before its site was
    // added) still asks for the next break, and gets the card back after a reload.
    await browser.scripting.executeScript({ target: { tabId }, files: [OVERLAY_FILE, '/sentinel.js'] });
    const tabs = await getOverlayTabs();
    await setOverlayTabs([...tabs, tabId]);
    return true;
  } catch (err) {
    console.debug('[VocabBreak] cannot show break in tab', tabId, err);
    return false;
  }
}

export type TickResult = { started: boolean; reason?: 'no-tab' | 'not-quiz-site' | 'no-permission' };

/**
 * Called on alarms, tab switches, navigations and focus changes. Starts a due break on the
 * active quiz-site tab, or makes sure an active break is visible there.
 */
export async function tick(tabHint?: { id: number; url?: string }): Promise<TickResult> {
  const tab = tabHint ?? (await activeTab());
  const decision = await withLock(async (): Promise<TickResult & { show?: number }> => {
    const [settings, engine] = await Promise.all([getSettings(), getEngine()]);
    if (!settings.onboarded) return { started: false };
    if (!tab) return { started: false, reason: 'no-tab' };
    if (!tab.url || !isQuizSite(tab.url, settings)) return { started: false, reason: 'not-quiz-site' };
    if (!(await canScript(tab.url))) return { started: false, reason: 'no-permission' };
    const now = Date.now();
    if (engine.scheduled) return { started: false, show: tab.id };
    if (!isDue(engine, now)) return { started: false };
    engine.scheduled = startBreak('scheduled', settings, now, crypto.randomUUID(), await currentLevel());
    await setEngine(engine);
    return { started: true, show: tab.id };
  });
  if (decision.show != null) {
    await ensureOverlay(decision.show);
    void updateBadge();
  }
  return { started: decision.started, reason: decision.reason };
}

/** "Take a break now" from the popup. */
export async function breakNow(): Promise<TickResult> {
  const tab = await activeTab();
  await withLock(async () => {
    const engine = await getEngine();
    if (!engine.scheduled) {
      engine.nextDueAt = Date.now();
      engine.pausedUntil = 0;
      await setEngine(engine);
    }
  });
  const res = await tick(tab ?? undefined);
  if (res.started) return res;
  // Couldn't show it here: leave it due so it appears on the next quiz site instead.
  return res;
}

export async function broadcast(push: Push): Promise<void> {
  const tabs = await getOverlayTabs();
  const alive: number[] = [];
  await Promise.all(
    tabs.map(async (id) => {
      try {
        await browser.tabs.sendMessage(id, push);
        alive.push(id);
      } catch {
        /* tab closed or navigated */
      }
    }),
  );
  await setOverlayTabs(push.vbPush === 'break.ended' ? [] : alive);
  try {
    await browser.runtime.sendMessage({ vbPush: 'state.changed' } satisfies Push);
  } catch {
    /* no extension page open */
  }
}

export async function updateBadge(): Promise<void> {
  const [engine, settings] = await Promise.all([getEngine(), getSettings()]);
  const now = Date.now();
  let text = '';
  let color = '#D6452A';
  if (!settings.onboarded) text = '';
  else if (engine.scheduled) text = '!';
  else if (isPaused(engine, now)) {
    text = 'II';
    color = '#6B6358';
  } else if (isDue(engine, now)) text = '•';
  await browser.action.setBadgeText({ text });
  await browser.action.setBadgeBackgroundColor({ color });
  try {
    await browser.action.setBadgeTextColor?.({ color: '#FFFDF8' });
  } catch {
    /* older Chrome */
  }
}
