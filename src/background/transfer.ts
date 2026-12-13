import { freshStats, type Stats } from '@/core/gamification';
import { sanitizeSettings, type Settings } from '@/core/settings';
import type { Progress } from '@/core/srs';
import { CEFR_LEVELS, PARTS_OF_SPEECH, TOPICS, type CustomWord } from '@/core/types';

export interface ImportData {
  settings: Settings;
  stats: Stats;
  progress: Progress[];
  custom: CustomWord[];
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

function cleanProgress(raw: unknown): Progress | null {
  const p = raw as Partial<Progress> | null;
  if (!p || typeof p.cardId !== 'string' || !p.fsrs || typeof p.fsrs !== 'object') return null;
  return {
    cardId: p.cardId.slice(0, 200),
    fsrs: p.fsrs,
    dueAt: num(p.dueAt, Date.now()),
    state: num(p.state),
    stability: num(p.stability),
    seen: num(p.seen),
    correct: num(p.correct),
    firstSeenAt: num(p.firstSeenAt, Date.now()),
    reviewedAt: num(p.reviewedAt, Date.now()),
  };
}

function cleanCustom(raw: unknown): CustomWord | null {
  const w = raw as Partial<CustomWord> | null;
  const word = str(w?.word, 60);
  const def = str(w?.def, 200);
  if (!w || typeof w.id !== 'string' || !word || !def) return null;
  return {
    id: w.id.slice(0, 120),
    word,
    def,
    pos: PARTS_OF_SPEECH.includes(w.pos as never) ? (w.pos as CustomWord['pos']) : 'noun',
    cefr: CEFR_LEVELS.includes(w.cefr as never) ? (w.cefr as CustomWord['cefr']) : 'B1',
    topic: TOPICS.includes(w.topic as never) ? (w.topic as CustomWord['topic']) : 'everyday',
    vi: str(w.vi, 120),
    ipa: str(w.ipa, 60),
    example: str(w.example, 240),
    exampleVi: str(w.exampleVi, 240),
    source: 'custom',
    createdAt: num(w.createdAt, Date.now()),
    updatedAt: num(w.updatedAt, Date.now()),
    deleted: w.deleted === true,
  };
}

export function sanitizeImport(json: string): { ok: true; data: ImportData } | { ok: false; error: string } {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'not-json' };
  }
  if (!raw || raw.app !== 'VocabBreak') return { ok: false, error: 'not-vocabbreak' };
  const stats = { ...freshStats(), ...((raw.stats as object) ?? {}) } as Stats;
  return {
    ok: true,
    data: {
      settings: sanitizeSettings(raw.settings),
      stats,
      progress: (Array.isArray(raw.progress) ? raw.progress : []).map(cleanProgress).filter((p): p is Progress => !!p),
      custom: (Array.isArray(raw.custom) ? raw.custom : []).map(cleanCustom).filter((c): c is CustomWord => !!c),
    },
  };
}
