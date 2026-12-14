import { browser } from 'wxt/browser';
import { initialEngine, isPaused, type EngineState } from '@/core/breaks';
import { freshStats, type Stats } from '@/core/gamification';
import { sanitizeSettings, type Settings } from '@/core/settings';
import { MINUTE } from '@/core/time';

/** Small, frequently-read state lives in chrome.storage.local. */
interface LocalShape {
  settings: Settings;
  engine: EngineState;
  stats: Stats;
  sync: SyncMeta;
}

export interface SyncMeta {
  deviceId: string;
  /** Stats from the user's other devices (summed into what we display). */
  others: Stats[];
  lastSyncAt: number;
  /** synced_at cursors for pulling the user's rows. */
  lastProgressPullAt: string | null;
  lastWordsPullAt: string | null;
  lastContentPullAt: string | null;
  settingsUpdatedAt: number;
  statsDirty: boolean;
  settingsDirty: boolean;
  /** A reset made while signed in, still to be applied to this account's synced copy. */
  pendingResetFor: string | null;
  lastError: string | null;
}

function newSyncMeta(): SyncMeta {
  return {
    deviceId: crypto.randomUUID(),
    others: [],
    lastSyncAt: 0,
    lastProgressPullAt: null,
    lastWordsPullAt: null,
    lastContentPullAt: null,
    settingsUpdatedAt: 0,
    statsDirty: false,
    settingsDirty: false,
    pendingResetFor: null,
    lastError: null,
  };
}

async function read<K extends keyof LocalShape>(key: K): Promise<LocalShape[K] | undefined> {
  const res = await browser.storage.local.get(key);
  return res[key] as LocalShape[K] | undefined;
}

async function write<K extends keyof LocalShape>(key: K, value: LocalShape[K]): Promise<void> {
  await browser.storage.local.set({ [key]: value });
}

export async function getSettings(): Promise<Settings> {
  return sanitizeSettings(await read('settings'));
}

export async function getEngine(): Promise<EngineState> {
  const e = await read('engine');
  if (e && typeof e.nextDueAt === 'number') {
    e.practice ??= null;
    e.scheduled ??= null;
    e.newCards ??= { day: '', count: 0 };
    e.skips ??= { day: '', used: 0 };
    return e;
  }
  return initialEngine(Date.now(), await getSettings());
}

export async function setEngine(e: EngineState): Promise<void> {
  await write('engine', e);
  await publishDue(e);
}

export async function setSettings(s: Settings): Promise<void> {
  const prev = await read('settings');
  await write('settings', s);
  if (s.onboarded && !prev?.onboarded) {
    // However onboarding got finished (the setup flow, a sync from another computer, an
    // imported backup), the first break comes one interval later.
    const e = await getEngine();
    e.nextDueAt = Date.now() + s.intervalMinutes * MINUTE;
    await setEngine(e);
  } else {
    await publishDue(undefined, s);
  }
}

export const WAKE_ALARM = 'vb-wake';

/** Last value written, so the hot path (every answer writes the engine) skips no-op writes. */
let published: { due: number | null; wake: number | null } | undefined;

/**
 * Tell the site script when the next break is due (`vbDueAt`: a time, 0 while a break is on,
 * absent when there are no breaks) and set one alarm for the next moment the badge or a
 * break changes. This replaces a once-a-minute alarm and listeners on every tab event.
 */
export async function publishDue(e?: EngineState, s?: Settings): Promise<void> {
  const [engine, settings] = await Promise.all([e ?? getEngine(), s ?? getSettings()]);
  const now = Date.now();
  let due: number | null = null;
  let wake: number | null = null;
  if (settings.onboarded) {
    const paused = isPaused(engine, now);
    if (engine.scheduled) due = 0;
    else {
      due = paused ? Math.max(engine.nextDueAt, engine.pausedUntil) : engine.nextDueAt;
      wake = paused ? engine.pausedUntil : engine.nextDueAt;
    }
  }
  if (published?.due === due && published.wake === wake) return;
  published = { due, wake };
  await Promise.all([
    due === null ? browser.storage.local.remove('vbDueAt') : browser.storage.local.set({ vbDueAt: due }),
    wake !== null && wake > now ? browser.alarms.create(WAKE_ALARM, { when: wake }) : browser.alarms.clear(WAKE_ALARM),
  ]);
}

export async function getStats(): Promise<Stats> {
  const s = await read('stats');
  if (!s) return freshStats();
  // Fill in any fields added in later versions.
  return { ...freshStats(), ...s, streak: { ...freshStats().streak, ...s.streak }, flags: { ...s.flags } };
}

export async function setStats(s: Stats): Promise<void> {
  await write('stats', s);
}

export async function getSyncMeta(): Promise<SyncMeta> {
  const m = await read('sync');
  return m ? { ...newSyncMeta(), ...m } : newSyncMeta();
}

export async function setSyncMeta(m: SyncMeta): Promise<void> {
  await write('sync', m);
}

/** Serialise read-modify-write sections so concurrent events can't lose updates. */
let chain: Promise<unknown> = Promise.resolve();
export function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/** Tabs that currently host an overlay (session-scoped). */
export async function getOverlayTabs(): Promise<number[]> {
  const res = await browser.storage.session.get('overlayTabs');
  return (res.overlayTabs as number[] | undefined) ?? [];
}

export async function setOverlayTabs(ids: number[]): Promise<void> {
  await browser.storage.session.set({ overlayTabs: [...new Set(ids)] });
}

/** A word captured from the context menu, waiting for the Words page to pick it up. */
export async function setPendingWord(text: string | null): Promise<void> {
  if (text) await browser.storage.session.set({ pendingWord: text });
  else await browser.storage.session.remove('pendingWord');
}

export async function takePendingWord(): Promise<string | null> {
  const res = await browser.storage.session.get('pendingWord');
  await browser.storage.session.remove('pendingWord');
  return (res.pendingWord as string | undefined) ?? null;
}
