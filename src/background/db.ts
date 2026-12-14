import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Progress } from '@/core/srs';
import type { CustomWord, QuestionKind, WordCard } from '@/core/types';

export interface ReviewEntry {
  id?: number;
  cardId: string;
  at: number;
  correct: boolean;
  almost: boolean;
  ms: number;
  kind: QuestionKind;
}

export type ProgressRow = Progress & { dirty: 0 | 1 };
export type CustomRow = CustomWord & { dirty: 0 | 1 };

interface VocabDB extends DBSchema {
  progress: { key: string; value: ProgressRow; indexes: { dueAt: number; dirty: number } };
  reviews: { key: number; value: ReviewEntry; indexes: { at: number; cardId: string } };
  custom: { key: string; value: CustomRow; indexes: { dirty: number } };
  /** Extra cards published on the server (`vocab_cards`). */
  remote: { key: string; value: WordCard };
}

let dbPromise: Promise<IDBPDatabase<VocabDB>> | null = null;

export function db(): Promise<IDBPDatabase<VocabDB>> {
  dbPromise ??= openDB<VocabDB>('vocabbreak', 1, {
    upgrade(d) {
      const progress = d.createObjectStore('progress', { keyPath: 'cardId' });
      progress.createIndex('dueAt', 'dueAt');
      progress.createIndex('dirty', 'dirty');
      const reviews = d.createObjectStore('reviews', { keyPath: 'id', autoIncrement: true });
      reviews.createIndex('at', 'at');
      reviews.createIndex('cardId', 'cardId');
      const custom = d.createObjectStore('custom', { keyPath: 'id' });
      custom.createIndex('dirty', 'dirty');
      d.createObjectStore('remote', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

export async function allProgress(): Promise<Map<string, Progress>> {
  const rows = await (await db()).getAll('progress');
  return new Map(rows.map((r) => [r.cardId, r]));
}

export async function getProgress(cardId: string): Promise<Progress | undefined> {
  return (await db()).get('progress', cardId);
}

export async function putProgress(p: Progress, dirty = true): Promise<void> {
  await (await db()).put('progress', { ...p, dirty: dirty ? 1 : 0 });
}

export async function addReview(r: ReviewEntry): Promise<void> {
  const d = await db();
  await d.add('reviews', r);
  // Keep the log bounded.
  const count = await d.count('reviews');
  if (count > 6000) {
    const tx = d.transaction('reviews', 'readwrite');
    let cursor = await tx.store.index('at').openCursor();
    let toDelete = count - 5000;
    while (cursor && toDelete-- > 0) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  }
}

export async function recentReviews(since: number): Promise<ReviewEntry[]> {
  return (await db()).getAllFromIndex('reviews', 'at', IDBKeyRange.lowerBound(since));
}

export async function allCustom(includeDeleted = false): Promise<CustomWord[]> {
  const rows = await (await db()).getAll('custom');
  return rows.filter((r) => includeDeleted || !r.deleted);
}

export async function putCustom(w: CustomWord, dirty = true): Promise<void> {
  await (await db()).put('custom', { ...w, dirty: dirty ? 1 : 0 });
}

export async function dirtyRows(): Promise<{ progress: ProgressRow[]; custom: CustomRow[] }> {
  const d = await db();
  return {
    progress: await d.getAllFromIndex('progress', 'dirty', 1),
    custom: await d.getAllFromIndex('custom', 'dirty', 1),
  };
}

/**
 * Mark pushed rows clean — but only if they haven't changed since they were pushed
 * (an answer given mid-sync must still go up next time).
 */
export async function markClean(
  progress: Array<{ id: string; at: number }>,
  custom: Array<{ id: string; at: number }>,
): Promise<void> {
  const d = await db();
  const tx = d.transaction(['progress', 'custom'], 'readwrite');
  for (const { id, at } of progress) {
    const row = await tx.objectStore('progress').get(id);
    if (row && row.reviewedAt === at) await tx.objectStore('progress').put({ ...row, dirty: 0 });
  }
  for (const { id, at } of custom) {
    const row = await tx.objectStore('custom').get(id);
    if (row && row.updatedAt === at) await tx.objectStore('custom').put({ ...row, dirty: 0 });
  }
  await tx.done;
}

/** After signing out, everything local counts as unsynced for whichever account comes next. */
export async function markAllDirty(): Promise<void> {
  const d = await db();
  const tx = d.transaction(['progress', 'custom'], 'readwrite');
  for (const row of await tx.objectStore('progress').getAll()) await tx.objectStore('progress').put({ ...row, dirty: 1 });
  for (const row of await tx.objectStore('custom').getAll()) await tx.objectStore('custom').put({ ...row, dirty: 1 });
  await tx.done;
}

export async function allRemote(): Promise<WordCard[]> {
  return (await db()).getAll('remote');
}

export async function putRemote(cards: WordCard[], removedIds: string[]): Promise<void> {
  const d = await db();
  const tx = d.transaction('remote', 'readwrite');
  for (const c of cards) await tx.store.put(c);
  for (const id of removedIds) await tx.store.delete(id);
  await tx.done;
}

export async function clearAll(): Promise<void> {
  const d = await db();
  await Promise.all([d.clear('progress'), d.clear('reviews'), d.clear('custom')]);
}
