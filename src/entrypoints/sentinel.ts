/**
 * A few hundred bytes that run on the learner's chosen sites only (registered at runtime
 * with scripting.registerContentScripts, so nothing runs anywhere else).
 *
 * It lets the background worker sleep: instead of waking on every tab switch and page load
 * in every tab, the worker hears from a page only when that page is on screen and a break
 * is due. `vbDueAt` is written by the worker: a timestamp, 0 while a break is in progress,
 * absent when there are no breaks.
 */
export default defineUnlistedScript(() => {
  const w = globalThis as unknown as { __vbSentinel?: boolean };
  if (w.__vbSentinel) return;
  w.__vbSentinel = true;

  // The raw chrome API: no polyfill or wrapper, to keep this file tiny.
  const api = (
    globalThis as unknown as {
      chrome: {
        storage: {
          local: {
            get(key: string): Promise<Record<string, unknown>>;
            onChanged: { addListener(fn: (changes: Record<string, unknown>) => void): void };
          };
        };
        runtime: { sendMessage(msg: unknown): Promise<unknown> };
      };
    }
  ).chrome;
  let timer = 0;

  const check = (): void => {
    clearTimeout(timer);
    if (document.visibilityState !== 'visible') return;
    api.storage.local.get('vbDueAt').then(
      (r) => {
        const at = r.vbDueAt as number | undefined;
        if (typeof at !== 'number') return;
        const wait = at - Date.now();
        if (wait <= 0) {
          api.runtime.sendMessage({ vbDue: true }).catch(() => undefined);
          // A break that couldn't start (permission revoked, worker busy) is retried later.
          timer = setTimeout(check, 60_000) as unknown as number;
        } else {
          timer = setTimeout(check, Math.min(wait + 500, 2 ** 31 - 1)) as unknown as number;
        }
      },
      () => undefined, // extension reloaded or removed: stay quiet
    );
  };

  document.addEventListener('visibilitychange', check);
  // Interval changed, paused, break taken elsewhere: re-time.
  api.storage.local.onChanged.addListener((changes) => {
    if ('vbDueAt' in changes) check();
  });
  check();
});
