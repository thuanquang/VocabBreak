import { sanitizeSettings } from '@/core/settings';
import type { Stats } from '@/core/gamification';
import type { Progress } from '@/core/srs';
import { CEFR_LEVELS, type CustomWord, type WordCard } from '@/core/types';
import type { AccountState } from '@/shared/messages';
import { allCustom, db, dirtyRows, markClean, putCustom, putProgress, putRemote } from './db';
import { invalidateCards } from './decks';
import { emit } from './events';
import { getSettings, getStats, getSyncMeta, setSettings, setSyncMeta, withLock } from './store';
import { authProviders, currentUser, supabase, supabaseConfigured } from './supabase';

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

export async function markSettingsDirty(): Promise<void> {
  const meta = await getSyncMeta();
  meta.settingsDirty = true;
  meta.settingsUpdatedAt = Date.now();
  await setSyncMeta(meta);
  scheduleSync(3_000);
}

export async function markStatsDirty(): Promise<void> {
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
  const sb = supabase();
  if (!sb) return;
  const meta = await getSyncMeta();
  let query = sb.from('vb_cards').select('id, cefr, data, published, updated_at').order('updated_at').limit(PAGE);
  if (meta.lastContentPullAt) query = query.gt('updated_at', meta.lastContentPullAt);
  const { data, error } = await query;
  if (error) throw error;
  if (!data?.length) return;
  const add: WordCard[] = [];
  const remove: string[] = [];
  for (const row of data as Array<{ id: string; cefr: string; data: Partial<WordCard>; published: boolean; updated_at: string }>) {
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
  const sb = supabase()!;
  const meta = await getSyncMeta();

  // 1. Settings: newest wins.
  const { data: profile, error: pErr } = await sb
    .from('vb_profiles')
    .select('settings, settings_updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (pErr) throw pErr;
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
    const { error } = await sb
      .from('vb_profiles')
      .upsert({ user_id: userId, settings, settings_updated_at: at }, { onConflict: 'user_id' });
    if (error) throw error;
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
    const { error } = await sb.from('vb_card_progress').upsert(chunk, { onConflict: 'user_id,card_id' });
    if (error) throw error;
  }
  for (let i = 0; i < dirty.custom.length; i += PAGE) {
    const chunk = dirty.custom.slice(i, i + PAGE).map(({ dirty: _d, ...w }) => ({
      user_id: userId,
      id: w.id,
      data: w,
      deleted: !!w.deleted,
      updated_at: w.updatedAt,
    }));
    const { error } = await sb.from('vb_custom_words').upsert(chunk, { onConflict: 'user_id,id' });
    if (error) throw error;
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
    let q = sb.from('vb_card_progress').select('card_id, state, reviewed_at, synced_at').order('synced_at').limit(PAGE);
    if (cursor) q = q.gt('synced_at', cursor);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data as Array<{ card_id: string; state: Progress; reviewed_at: number; synced_at: string }>) {
      const local = await d.get('progress', row.card_id);
      if (!local || Number(row.reviewed_at) > local.reviewedAt) await putProgress(row.state, false);
    }
    cursor = data[data.length - 1].synced_at;
    if (data.length < PAGE) break;
  }
  let wordCursor = overlap(meta.lastWordsPullAt);
  const localWords = new Map((await allCustom(true)).map((w) => [w.id, w]));
  for (;;) {
    let q = sb.from('vb_custom_words').select('id, data, deleted, updated_at, synced_at').order('synced_at').limit(PAGE);
    if (wordCursor) q = q.gt('synced_at', wordCursor);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data as Array<{ id: string; data: CustomWord; deleted: boolean; updated_at: number; synced_at: string }>) {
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
    const { error } = await sb
      .from('vb_device_stats')
      .upsert({ user_id: userId, device_id: meta.deviceId, stats }, { onConflict: 'user_id,device_id' });
    if (error) throw error;
    meta.statsDirty = false;
  }
  const { data: others, error: oErr } = await sb
    .from('vb_device_stats')
    .select('device_id, stats')
    .neq('device_id', meta.deviceId);
  if (oErr) throw oErr;
  meta.others = (others ?? []).map((o) => o.stats as Stats);

  meta.lastSyncAt = Date.now();
  meta.lastError = null;
  await setSyncMeta(meta);
}

export async function syncNow(): Promise<AccountState> {
  if (!supabaseConfigured || syncing) return accountState();
  syncing = true;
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
    emit('state-changed');
  }
  return accountState();
}
