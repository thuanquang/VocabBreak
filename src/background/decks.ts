import { browser } from 'wxt/browser';
import { CEFR_LEVELS, type Cefr, type WordCard } from '@/core/types';
import type { Settings } from '@/core/settings';
import { allCustom, allRemote } from './db';

interface DeckFile {
  level: Cefr;
  version: number;
  cards: Array<Omit<WordCard, 'cefr' | 'source'>>;
}

let bundled: WordCard[] | null = null;
let cache: { at: number; cards: WordCard[]; byId: Map<string, WordCard> } | null = null;

async function loadBundled(): Promise<WordCard[]> {
  if (bundled) return bundled;
  const out: WordCard[] = [];
  await Promise.all(
    CEFR_LEVELS.map(async (level) => {
      try {
        const url = (browser.runtime.getURL as (path: string) => string)(`/decks/${level.toLowerCase()}.json`);
        const res = await fetch(url);
        if (!res.ok) return;
        const deck = (await res.json()) as DeckFile;
        for (const c of deck.cards) out.push({ ...c, cefr: level, source: 'deck' });
      } catch (err) {
        console.warn('[VocabBreak] deck failed to load', level, err);
      }
    }),
  );
  bundled = out;
  return out;
}

/** Every card: bundled decks, server-published cards, and the user's own words. */
export async function allCards(): Promise<{ cards: WordCard[]; byId: Map<string, WordCard> }> {
  if (cache && Date.now() - cache.at < 15_000) return cache;
  const [deck, remote, custom] = await Promise.all([loadBundled(), allRemote(), allCustom()]);
  const byId = new Map<string, WordCard>();
  for (const c of deck) byId.set(c.id, c);
  for (const c of remote) byId.set(c.id, { ...c, source: 'deck' });
  for (const c of custom) byId.set(c.id, c);
  cache = { at: Date.now(), cards: [...byId.values()], byId };
  return cache;
}

export function invalidateCards(): void {
  cache = null;
}

/** Cards the learner has chosen to study (levels + topics), plus all their own words. */
export function candidates(cards: WordCard[], settings: Settings): WordCard[] {
  const levels = new Set(settings.levels);
  const topics = settings.topics.length ? new Set(settings.topics) : null;
  return cards.filter(
    (c) => c.source === 'custom' || (levels.has(c.cefr) && (!topics || topics.has(c.topic))),
  );
}
