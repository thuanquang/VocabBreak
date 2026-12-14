import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { originPatterns, ALL_SITES_PATTERN } from '@/core/sites';
import { rpc, type Dashboard } from '@/shared/messages';
import { useResolvedTheme } from './Quiz';

/** Live dashboard data: refreshes when the background says something changed. */
export function useDashboard() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await rpc('dashboard.get'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void reload();
    const soon = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 120);
    };
    const onMsg = (m: unknown) => {
      const push = (m as { vbPush?: string } | undefined)?.vbPush;
      if (push) soon();
    };
    const onVis = () => document.visibilityState === 'visible' && soon();
    browser.runtime.onMessage.addListener(onMsg);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', soon);
    return () => {
      browser.runtime.onMessage.removeListener(onMsg);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', soon);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [reload]);

  return { data, error, reload, setData };
}

export function useNow(every = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

/** Apply theme + motion to <html> for extension pages. */
export function usePageTheme(theme: Dashboard['settings']['theme'] | undefined, motion: Dashboard['settings']['motion'] | undefined) {
  const resolved = useResolvedTheme(theme ?? 'system');
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('vb');
    html.dataset.theme = resolved;
    html.dataset.motion = motion ?? 'system';
    html.style.colorScheme = resolved;
  }, [resolved, motion]);
  return resolved;
}

/**
 * Ask Chrome for access to the learner's sites. Must run inside a click handler on an
 * extension page — Chrome only shows the prompt for a user gesture.
 */
export async function requestSiteAccess(sites: string[] | '*'): Promise<boolean> {
  const origins = sites === '*' ? [ALL_SITES_PATTERN] : sites.flatMap(originPatterns);
  if (!origins.length) return true;
  try {
    return await browser.permissions.request({ origins });
  } catch {
    return false;
  }
}

export function useAsync() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

/**
 * Callback ref that focuses an element once, when it mounts. Stands in for `autoFocus`,
 * which React emulates but Preact (what we ship) leaves to the browser, and browsers only
 * honour it on page load.
 */
export function focusOnMount(el: HTMLElement | null): void {
  if (el && !el.dataset.vbFocused) {
    el.dataset.vbFocused = '1';
    el.focus();
  }
}
