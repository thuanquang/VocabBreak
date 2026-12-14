/** Tiny in-worker event bus so modules don't import each other in a cycle. */
type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();

export type BgEvent = 'data-changed' | 'settings-changed' | 'state-changed' | 'auth-changed';

export function on(event: BgEvent, fn: Listener): void {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(fn);
}

export function emit(event: BgEvent): void {
  for (const fn of listeners.get(event) ?? []) {
    try {
      fn();
    } catch (err) {
      console.error('[VocabBreak] listener failed', event, err);
    }
  }
}
