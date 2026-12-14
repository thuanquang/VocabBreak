import { browser } from 'wxt/browser';
import { sanitizeSettings } from '@/core/settings';
import type { Stats } from '@/core/gamification';
import type { Progress } from '@/core/srs';
import { CEFR_LEVELS, type CustomWord, type WordCard } from '@/core/types';
import type { AccountState } from '@/shared/messages';
import { allCustom, db, dirtyRows, markClean, putCustom, putProgress, putRemote } from './db';
import { invalidateCards } from './decks';
import { emit } from './events';
import { getSettings, getStats, getSyncMeta, setSettings, setSyncMeta, withLock } from './store';
import { authProviders, currentUser, select, supabaseConfigured, upsert, remove } from './supabase';

export const SYNC_ALARM = 'vb-sync';

/** The 30-minute sync runs only while someone is signed in; signed out, nothing wakes for it. */
export async function syncAlarm(): Promise<void> {
  if (supabaseConfigured && (await currentUser().catch(() => null))) {
    const existing = await browser.alarms.get(SYNC_ALARM);
    if (!existing) await browser.alarms.create(SYNC_ALARM, { periodInMinutes: 30 });
  } else {
    await browser.alarms.clear(SYNC_ALARM);
  }
}

let syncing = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Debounced sync after local changes. */
export function scheduleSync(delayMs = 8_000): void {
  if (!supabaseConfigured) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, delayMs);
}

/** Edits that land while a sync is running are re-marked when it finishes. */
let dirtiedDuringSync: { settings: boolean; stats: boolean } | null = null;
let syncAgain = false;

export async function markSettingsDirty(): Promise<void> {
  if (dirtiedDuringSync) dirtiedDuringSync.settings = true;
  const meta = await getSyncMeta();
  meta.settingsDirty = true;
  meta.settingsUpdatedAt = Date.now();
  await setSyncMeta(meta);
  scheduleSync(3_000);
}

/** Called by a reset: clear this account's synced progress and words on the next sync. */
export async function markResetPending(): Promise<void> {
  const user = await currentUser().catch(() => null);
  if (!user) return; // signed out: the reset is for this device only
  const meta = await getSyncMeta();
  meta.pendingResetFor = user.id;
  await setSyncMeta(meta);
  scheduleSync(1_000);
}

export async function markStatsDirty(): Promise<void> {
  if (dirtiedDuringSync) dirtiedDuringSync.stats = true;
  const meta = await getSyncMeta();
  meta.statsDirty = true;
  await setSyncMeta(meta);
  scheduleSync();
}

export async function accountState(): Promise<AccountState> {
  const meta = await getSyncMeta();
  const user = await currentUser().catch(() => null);
  return {
    configured: supabaseConfigured,
    signedIn: !!user,
    email: user?.email ?? null,
    lastSyncAt: meta.lastSyncAt,
    syncing,
    lastError: meta.lastError,
    providers: await authProviders(),
  };
}

const PAGE = 500;

function overlap(cursor: string | null): string | null {
  if (!cursor) return null;
  const t = Date.parse(cursor);
  return Number.isFinite(t) ? new Date(t - 10_000).toISOString() : cursor;
}

async function pullContent(): Promise<void> {
  if (!supabaseConfigured) return;
  const meta = await getSyncMeta();
  const data = await select<{ id: string; cefr: string; data: Partial<WordCard>; published: boolean; updated_at: string }>(
    'vb_cards',
    'id,cefr,data,published,updated_at',
    { order: 'updated_at', limit: PAGE, anon: true, filters: meta.lastContentPullAt ? [['updated_at', 'gt', meta.lastContentPullAt]] : [] },
  );
  if (!data.length) return;
  const add: WordCard[] = [];
  const remove: string[] = [];
  for (const row of data) {
    const d = row.data ?? {};
    if (!row.published || !CEFR_LEVELS.includes(row.cefr as WordCard['cefr']) || !d.word || !d.def) {
      remove.push(row.id);
      continue;
    }
    add.push({
      id: row.id,
      word: String(d.word),
      pos: d.pos ?? 'noun',
      cefr: row.cefr as WordCard['cefr'],
      ipa: d.ipa,
      def: String(d.def),
      vi: d.vi,
      example: d.example,
      exampleVi: d.exampleVi,
      topic: d.topic ?? 'everyday',
      source: 'deck',
    });
  }
  await putRemote(add, remove);
  meta.lastContentPullAt = data[data.length - 1].updated_at;
  await setSyncMeta(meta);
  invalidateCards();
}

async function syncUserData(userId: string): Promise<void> {
  const meta = await getSyncMeta();

  // 0. A reset made while signed in clears the synced copy too, before anything is pulled
  //    back down. Only for the account that was signed in when the reset happened.
  if (meta.pendingResetFor === userId) {
    await remove('vb_card_progress', [['user_id', 'eq', userId]]);
    await remove('vb_custom_words', [['user_id', 'eq', userId]]);
    meta.pendingResetFor = null;
    meta.statsDirty = true;
    await setSyncMeta(meta);
  }

  // 1. Settings: newest wins.
  const [profile] = await select<{ settings: unknown; settings_updated_at: number }>('vb_profiles', 'settings,settings_updated_at', {
    filters: [['user_id', 'eq', userId]],
    limit: 1,
  });
  const remoteAt = Number(profile?.settings_updated_at ?? 0);
  if (profile && remoteAt > meta.settingsUpdatedAt && !meta.settingsDirty) {
    await withLock(async () => {
      const local = await getSettings();
      await setSettings({ ...sanitizeSettings(profile.settings), onboarded: local.onboarded || true });
    });
    meta.settingsUpdatedAt = remoteAt;
    emit('settings-changed');
  } else if (!profile || meta.settingsDirty || meta.settingsUpdatedAt > remoteAt) {
    const settings = await getSettings();
    const at = meta.settingsUpdatedAt || Date.now();
    await upsert('vb_profiles', { user_id: userId, settings, settings_updated_at: at }, 'user_id');
    meta.settingsDirty = false;
    meta.settingsUpdatedAt = at;
  }

  // 2. Push local changes.
  const dirty = await dirtyRows();
  for (let i = 0; i < dirty.progress.length; i += PAGE) {
    const chunk = dirty.progress.slice(i, i + PAGE).map(({ dirty: _d, ...p }) => ({
      user_id: userId,
      card_id: p.cardId,
      state: p,
      due_at: p.dueAt,
      reviewed_at: p.reviewedAt,
    }));
    await upsert('vb_card_progress', chunk, 'user_id,card_id');
  }
  for (let i = 0; i < dirty.custom.length; i += PAGE) {
    const chunk = dirty.custom.slice(i, i + PAGE).map(({ dirty: _d, ...w }) => ({
      user_id: userId,
      id: w.id,
      data: w,
      deleted: !!w.deleted,
      updated_at: w.updatedAt,
    }));
    await upsert('vb_custom_words', chunk, 'user_id,id');
  }
  await markClean(
    dirty.progress.map((p) => ({ id: p.cardId, at: p.reviewedAt })),
    dirty.custom.map((c) => ({ id: c.id, at: c.updatedAt })),
  );

  // 3. Pull other devices' changes since the last pull.
  // Start a little before the last cursor: a row committed late with an earlier
  // synced_at would otherwise be skipped. Re-reading rows is harmless (newest wins).
  let cursor = overlap(meta.lastProgressPullAt);
  const d = await db();
  for (;;) {
    const data = await select<{ card_id: string; state: Progress; reviewed_at: number; synced_at: string }>(
      'vb_card_progress',
      'card_id,state,reviewed_at,synced_at',
      { order: 'synced_at', limit: PAGE, filters: cursor ? [['synced_at', 'gt', cursor]] : [] },
    );
    if (!data.length) break;
    for (const row of data) {
      const local = await d.get('progress', row.card_id);
      if (!local || Number(row.reviewed_at) > local.reviewedAt) await putProgress(row.state, false);
    }
    cursor = data[data.length - 1].synced_at;
    if (data.length < PAGE) break;
  }
  let wordCursor = overlap(meta.lastWordsPullAt);
  const localWords = new Map((await allCustom(true)).map((w) => [w.id, w]));
  for (;;) {
    const data = await select<{ id: string; data: CustomWord; deleted: boolean; updated_at: number; synced_at: string }>(
      'vb_custom_words',
      'id,data,deleted,updated_at,synced_at',
      { order: 'synced_at', limit: PAGE, filters: wordCursor ? [['synced_at', 'gt', wordCursor]] : [] },
    );
    if (!data.length) break;
    for (const row of data) {
      const local = localWords.get(row.id);
      if (!local || Number(row.updated_at) > local.updatedAt) {
        await putCustom({ ...row.data, deleted: row.deleted, source: 'custom' }, false);
      }
    }
    wordCursor = data[data.length - 1].synced_at;
    if (data.length < PAGE) break;
  }
  invalidateCards();
  if (cursor) meta.lastProgressPullAt = cursor;
  if (wordCursor) meta.lastWordsPullAt = wordCursor;

  // 4. Stats: push this device's, read the others'.
  if (meta.statsDirty || !meta.lastSyncAt) {
    const stats = await getStats();
    await upsert('vb_device_stats', { user_id: userId, device_id: meta.deviceId, stats }, 'user_id,device_id');
    meta.statsDirty = false;
  }
  const others = await select<{ device_id: string; stats: Stats }>('vb_device_stats', 'device_id,stats', {
    filters: [['device_id', 'neq', meta.deviceId]],
  });
  meta.others = others.map((o) => o.stats);

  meta.lastSyncAt = Date.now();
  meta.lastError = null;
  await setSyncMeta(meta);
}

export async function syncNow(): Promise<AccountState> {
  if (!supabaseConfigured) return accountState();
  if (syncing) {
    syncAgain = true;
    return accountState();
  }
  syncing = true;
  syncAgain = false;
  dirtiedDuringSync = { settings: false, stats: false };
  emit('state-changed');
  try {
    await pullContent().catch((err) => console.debug('[VocabBreak] content pull failed', err));
    const user = await currentUser();
    if (user) await syncUserData(user.id);
  } catch (err) {
    const meta = await getSyncMeta();
    meta.lastError = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
    await setSyncMeta(meta);
    console.warn('[VocabBreak] sync failed', err);
  } finally {
    syncing = false;
    const dirtied = dirtiedDuringSync;
    dirtiedDuringSync = null;
    // The sync wrote back the dirty flags it started with; restore any set meanwhile.
    if (dirtied?.settings) await markSettingsDirty();
    if (dirtied?.stats) await markStatsDirty();
    if (syncAgain && !dirtied?.settings && !dirtied?.stats) scheduleSync(1_000);
    emit('state-changed');
  }
  return accountState();
}
