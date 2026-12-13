import { browser } from 'wxt/browser';
import type { BreakMode } from '@/core/breaks';
import type { Settings } from '@/core/settings';
import type { Stats } from '@/core/gamification';
import type { MasterySummary } from '@/core/srs';
import type { AnswerInput, Cefr, CustomWord, GradeResult, Question, Topic, WordCard } from '@/core/types';

export type BreakPhase = 'question' | 'feedback' | 'penalty' | 'done';

export interface UiPrefs {
  uiLanguage: Settings['uiLanguage'];
  meaningLanguage: Settings['meaningLanguage'];
  autoSpeak: boolean;
  accent: Settings['accent'];
  sound: boolean;
  theme: Settings['theme'];
  motion: Settings['motion'];
}

export interface BreakSummary {
  xp: number;
  correct: number;
  mistakes: number;
  streak: number;
  goal: { done: number; target: number };
  unlocked: string[];
  levelUp: number | null;
}

export interface BreakView {
  id: string;
  mode: BreakMode;
  phase: BreakPhase;
  required: number;
  correct: number;
  mistakes: number;
  question: Question | null;
  result: GradeResult | null;
  /** The question just answered and what was given, for feedback. */
  answered: { question: Question; choiceId?: string; text?: string } | null;
  penaltyUntil: number;
  skipsLeft: number;
  strict: boolean;
  summary: BreakSummary | null;
  prefs: UiPrefs;
  now: number;
}

export interface Dashboard {
  settings: Settings;
  stats: Stats;
  level: { level: number; into: number; span: number; progress: number; title: string };
  streak: { days: number; atRisk: boolean; doneToday: boolean; freezes: number; best: number };
  today: { answered: number; correct: number; xp: number; goal: number };
  nextDueAt: number;
  pausedUntil: number;
  breakActive: boolean;
  skipsLeft: number;
  mastery: MasterySummary;
  /** Cards in the levels/topics the learner chose (plus own words). */
  studying: number;
  achievements: Array<{ id: string; icon: string; progress: number; unlockedAt: number | null }>;
  account: AccountState;
  missingSites: string[];
  now: number;
}

export interface AccountState {
  configured: boolean;
  signedIn: boolean;
  email: string | null;
  lastSyncAt: number;
  syncing: boolean;
  lastError: string | null;
  /** Sign-in methods switched on in the Supabase project. */
  providers: { google: boolean; email: boolean };
}

export interface WordRow extends WordCard {
  mastery: 'unseen' | 'learning' | 'known' | 'mastered';
  dueAt: number | null;
  seen: number;
  correct: number;
}

export interface LookupResult {
  word: string;
  pos?: WordCard['pos'];
  ipa?: string;
  def?: string;
  example?: string;
  vi?: string;
  cefr?: Cefr;
  topic?: Topic;
  /** Already in a bundled deck. */
  existingId?: string;
}

export interface NewWordInput {
  word: string;
  pos: WordCard['pos'];
  def: string;
  vi?: string;
  example?: string;
  ipa?: string;
  cefr: Cefr;
  topic: Topic;
}

/** Methods callable from extension pages (popup, app). */
export interface PageApi {
  'dashboard.get': () => Dashboard;
  'settings.update': (patch: Partial<Settings>) => Settings;
  'engine.pause': (minutes: number | 'tomorrow') => { pausedUntil: number };
  'engine.resume': () => { pausedUntil: number };
  'engine.breakNow': () => { started: boolean; reason?: 'no-tab' | 'not-quiz-site' | 'no-permission' };
  'practice.start': () => BreakView;
  'practice.get': () => BreakView | null;
  'practice.answer': (input: AnswerInput) => BreakView;
  'practice.next': () => BreakView;
  'practice.end': () => null;
  'words.list': () => WordRow[];
  'words.lookup': (word: string) => LookupResult;
  'words.add': (input: NewWordInput) => CustomWord;
  'words.update': (id: string, input: NewWordInput) => CustomWord;
  'words.remove': (id: string) => null;
  'words.reset': (id: string) => null;
  'words.pending': () => string | null;
  'stats.hardest': () => Array<{ card: WordCard; misses: number; seen: number }>;
  'data.export': () => string;
  'data.import': (json: string) => { ok: boolean; error?: string };
  'data.reset': () => null;
  'auth.sendCode': (email: string) => { ok: boolean; error?: string };
  'auth.verifyCode': (email: string, code: string) => { ok: boolean; error?: string };
  'auth.google': () => { ok: boolean; error?: string };
  'auth.signOut': () => null;
  'auth.deleteData': () => { ok: boolean; error?: string };
  'sync.now': () => AccountState;
}

/** Methods callable from the injected overlay. */
export interface OverlayApi {
  'break.get': () => BreakView | null;
  'break.answer': (input: AnswerInput) => BreakView;
  'break.next': () => BreakView;
  'break.skip': () => BreakView | null;
}

export type Api = PageApi & OverlayApi;
export type Method = keyof Api;
export type Params<M extends Method> = Parameters<Api[M]>;
export type Result<M extends Method> = ReturnType<Api[M]>;

export interface RpcRequest {
  vbRpc: true;
  method: Method;
  params: unknown[];
}

export type RpcResponse = { ok: true; value: unknown } | { ok: false; error: string };

export async function rpc<M extends Method>(method: M, ...params: Params<M>): Promise<Result<M>> {
  const req: RpcRequest = { vbRpc: true, method, params };
  const res = (await browser.runtime.sendMessage(req)) as RpcResponse | undefined;
  if (!res) throw new Error(`No response for ${method}`);
  if (!res.ok) throw new Error(res.error);
  return res.value as Result<M>;
}

/** Background → overlay/page notifications. */
export type Push =
  | { vbPush: 'break.changed' }
  | { vbPush: 'break.ended' }
  | { vbPush: 'state.changed' };

export const OVERLAY_METHODS: ReadonlySet<Method> = new Set<Method>([
  'break.get',
  'break.answer',
  'break.next',
  'break.skip',
]);
