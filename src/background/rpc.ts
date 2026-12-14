import { browser, type Browser } from 'wxt/browser';
import { isPaused, onIntervalChanged, pause, resume, skipsLeft } from '@/core/breaks';
import { ACHIEVEMENTS, levelInfo, titleFor, visibleStreak } from '@/core/gamification';
import { sanitizeSettings, type Settings } from '@/core/settings';
import { originPatterns } from '@/core/sites';
import { summarize } from '@/core/srs';
import { dayKey, nextMidnight, MINUTE } from '@/core/time';
import {
  OVERLAY_METHODS,
  type Api,
  type Dashboard,
  type Method,
  type RpcRequest,
  type RpcResponse,
} from '@/shared/messages';
import * as auth from './auth';
import { allCustom, allProgress, clearAll, putCustom, putProgress } from './db';
import { allCards, candidates, invalidateCards } from './decks';
import * as engine from './engine';
import { emit } from './events';
import {
  getEngine,
  getSettings,
  getStats,
  setEngine,
  setSettings,
  setStats,
  takePendingWord,
  withLock,
} from './store';
import { accountState, markResetPending, markSettingsDirty, syncNow } from './sync';
import * as words from './words';
import { freshStats } from '@/core/gamification';
import { initialEngine } from '@/core/breaks';
import { sanitizeImport } from './transfer';

/** Settings that may change while a break is on screen (display only). */
const SAFE_DURING_BREAK = new Set<keyof Settings>([
  'uiLanguage',
  'meaningLanguage',
  'autoSpeak',
  'accent',
  'sound',
  'theme',
  'motion',
]);

async function missingSites(settings: Settings): Promise<string[]> {
  if (settings.siteMode === 'everywhere') {
    const ok = await browser.permissions.contains({ origins: ['*://*/*'] });
    return ok ? [] : ['*'];
  }
  const out: string[] = [];
  for (const d of settings.blockList) {
    if (!(await browser.permissions.contains({ origins: originPatterns(d) }))) out.push(d);
  }
  return out;
}

async function dashboard(): Promise<Dashboard> {
  const now = Date.now();
  const [settings, eng, local, progress, { cards }, account] = await Promise.all([
    getSettings(),
    getEngine(),
    getStats(),
    allProgress(),
    allCards(),
    accountState(),
  ]);
  const stats = await engine.displayStats(local);
  const lvl = levelInfo(stats.xp);
  const today = stats.days[dayKey(now)];
  const streak = visibleStreak(stats.streak, dayKey(now));
  const mastery = summarize(cards, progress, now);
  const studying = candidates(cards, settings).length;
  return {
    settings,
    stats,
    level: { ...lvl, title: titleFor(lvl.level) },
    streak: { ...streak, freezes: stats.streak.freezes, best: stats.streak.best },
    today: { answered: today?.answered ?? 0, correct: today?.correct ?? 0, xp: today?.xp ?? 0, goal: settings.dailyGoal },
    nextDueAt: eng.nextDueAt,
    pausedUntil: isPaused(eng, now) ? eng.pausedUntil : 0,
    breakActive: !!eng.scheduled,
    skipsLeft: skipsLeft(eng, settings, now),
    mastery,
    studying,
    achievements: ACHIEVEMENTS.map((a) => ({
      id: a.id,
      icon: a.icon,
      progress: a.progress({ stats, known: mastery.known + mastery.mastered, mastered: mastery.mastered, level: lvl.level }),
      unlockedAt: stats.achievements[a.id] ?? null,
    })),
    account,
    missingSites: await missingSites(settings),
    now,
  };
}

async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const result = await withLock(async () => {
    const [current, eng] = await Promise.all([getSettings(), getEngine()]);
    if (eng.scheduled) {
      const blocked = (Object.keys(patch) as Array<keyof Settings>).filter(
        (k) => !SAFE_DURING_BREAK.has(k) && JSON.stringify(patch[k]) !== JSON.stringify(current[k]),
      );
      if (blocked.length) throw new Error('locked-during-break');
    }
    const next = sanitizeSettings({ ...current, ...patch });
    const now = Date.now();
    // Finishing onboarding starts the clock in setSettings.
    if (current.onboarded && next.intervalMinutes !== current.intervalMinutes) {
      onIntervalChanged(eng, next, now);
      await setEngine(eng);
    }
    if (next.strictMode && isPaused(eng, now)) {
      eng.pausedUntil = 0;
      await setEngine(eng);
    }
    await setSettings(next);
    return next;
  });
  invalidateCards();
  await markSettingsDirty();
  emit('settings-changed');
  void engine.updateBadge();
  return result;
}

async function exportData(): Promise<string> {
  const [settings, stats, progress, custom] = await Promise.all([
    getSettings(),
    getStats(),
    allProgress(),
    allCustom(true),
  ]);
  return JSON.stringify(
    {
      app: 'VocabBreak',
      version: 2,
      exportedAt: new Date().toISOString(),
      settings,
      stats,
      progress: [...progress.values()].map(({ ...p }) => {
        delete (p as { dirty?: number }).dirty;
        return p;
      }),
      custom: custom.map((c) => {
        delete (c as { dirty?: number }).dirty;
        return c;
      }),
    },
    null,
    2,
  );
}

async function importData(json: string): Promise<{ ok: boolean; error?: string }> {
  const parsed = sanitizeImport(json);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const { data } = parsed;
  await withLock(async () => {
    const current = await getSettings();
    await setSettings({ ...data.settings, onboarded: current.onboarded || data.settings.onboarded });
    await setStats(data.stats);
  });
  // A backup never rolls back newer work on this device (or newer work synced from another
  // one, which the server would reject anyway, leaving this device out of step).
  const [localProgress, localCustom] = await Promise.all([allProgress(), allCustom(true)]);
  const customById = new Map(localCustom.map((c) => [c.id, c]));
  for (const p of data.progress) {
    const mine = localProgress.get(p.cardId);
    if (!mine || mine.reviewedAt < p.reviewedAt) await putProgress(p);
  }
  for (const c of data.custom) {
    const mine = customById.get(c.id);
    if (!mine || mine.updatedAt < c.updatedAt) await putCustom(c);
  }
  invalidateCards();
  await markSettingsDirty();
  emit('data-changed');
  emit('settings-changed');
  return { ok: true };
}

async function resetData(): Promise<void> {
  await clearAll();
  await markResetPending();
  await withLock(async () => {
    const settings = await getSettings();
    await setStats(freshStats());
    await setEngine(initialEngine(Date.now(), settings));
  });
  invalidateCards();
  emit('data-changed');
  void engine.broadcast({ vbPush: 'break.ended' });
  void engine.updateBadge();
}

type Handlers = { [M in Method]: (...args: Parameters<Api[M]>) => Promise<ReturnType<Api[M]>> | ReturnType<Api[M]> };

const handlers: Handlers = {
  'dashboard.get': dashboard,
  'settings.update': updateSettings,
  'engine.pause': async (minutes) => {
    const res = await withLock(async () => {
      const [settings, eng] = await Promise.all([getSettings(), getEngine()]);
      const now = Date.now();
      const until = minutes === 'tomorrow' ? nextMidnight(now) : now + Math.max(5, Math.min(minutes, 24 * 60)) * MINUTE;
      if (!pause(eng, settings, until, now)) throw new Error(settings.strictMode ? 'strict' : 'locked-during-break');
      await setEngine(eng);
      return { pausedUntil: eng.pausedUntil };
    });
    void engine.updateBadge();
    emit('state-changed');
    return res;
  },
  'engine.resume': async () => {
    const res = await withLock(async () => {
      const [settings, eng] = await Promise.all([getSettings(), getEngine()]);
      resume(eng, settings, Date.now());
      await setEngine(eng);
      return { pausedUntil: 0 };
    });
    void engine.updateBadge();
    emit('state-changed');
    return res;
  },
  'engine.breakNow': () => engine.breakNow(),
  'practice.start': () => engine.startPractice(),
  'practice.get': () => engine.getView('practice'),
  'practice.answer': (input) => engine.answer('practice', input),
  'practice.next': () => engine.next('practice'),
  'practice.end': async () => {
    await engine.endPractice();
    return null;
  },
  'words.list': () => words.listWords(),
  'words.lookup': (w) => words.lookup(w),
  'words.add': (input) => words.addWord(input),
  'words.update': (id, input) => words.updateWord(id, input),
  'words.remove': async (id) => {
    await words.removeWord(id);
    return null;
  },
  'words.reset': async (id) => {
    await words.resetWord(id);
    return null;
  },
  'words.pending': () => takePendingWord(),
  'stats.hardest': () => words.hardestWords(),
  'data.export': exportData,
  'data.import': importData,
  'data.reset': async () => {
    await resetData();
    return null;
  },
  'auth.sendCode': (email) => auth.sendCode(email),
  'auth.verifyCode': async (email, code) => {
    const res = await auth.verifyCode(email, code);
    if (res.ok) void syncNow();
    return res;
  },
  'auth.google': async () => {
    const res = await auth.signInWithGoogle();
    if (res.ok) void syncNow();
    return res;
  },
  'auth.deleteData': () => auth.deleteSyncedData(),
  'auth.signOut': async () => {
    await auth.signOut();
    return null;
  },
  'sync.now': () => syncNow(),
  'break.get': () => engine.getView('scheduled'),
  'break.answer': (input) => engine.answer('scheduled', input),
  'break.next': () => engine.next('scheduled'),
  'break.skip': () => engine.skip(),
};

function isExtensionPage(sender: Browser.runtime.MessageSender): boolean {
  if (sender.id !== browser.runtime.id) return false;
  const base = browser.runtime.getURL('/');
  return !!sender.url && sender.url.startsWith(base);
}

function isOverlay(sender: Browser.runtime.MessageSender): boolean {
  return sender.id === browser.runtime.id && !!sender.tab && !isExtensionPage(sender);
}

export function registerRpc(): void {
  browser.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
    const req = msg as RpcRequest | undefined;
    if (!req || req.vbRpc !== true || typeof req.method !== 'string') return undefined;
    const handler = handlers[req.method as Method] as ((...a: unknown[]) => unknown) | undefined;
    const allowed = OVERLAY_METHODS.has(req.method) ? isOverlay(sender) || isExtensionPage(sender) : isExtensionPage(sender);
    if (!handler || !allowed) {
      sendResponse({ ok: false, error: 'forbidden' } satisfies RpcResponse);
      return undefined;
    }
    Promise.resolve()
      .then(() => handler(...(Array.isArray(req.params) ? req.params : [])))
      .then(
        (value) => sendResponse({ ok: true, value } satisfies RpcResponse),
        (err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies RpcResponse),
      );
    return true;
  });
}
