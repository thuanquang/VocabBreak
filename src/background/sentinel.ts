import { browser } from 'wxt/browser';
import { getSettings } from './store';

const ID = 'vb-sentinel';
const FILE = '/sentinel.js' as const;

/** Match patterns for the learner's sites, limited to the ones Chrome lets us script. */
async function patterns(): Promise<{ matches: string[]; excludeMatches: string[] }> {
  const s = await getSettings();
  if (!s.onboarded) return { matches: [], excludeMatches: [] };
  const forDomain = (d: string) => [`*://${d}/*`, `*://*.${d}/*`];
  if (s.siteMode === 'everywhere') {
    const all = await browser.permissions.contains({ origins: ['*://*/*'] });
    return { matches: all ? ['*://*/*'] : [], excludeMatches: s.allowList.flatMap(forDomain) };
  }
  // Checked one pattern at a time: a site may be granted without its subdomains, or the reverse.
  const candidates = s.blockList.flatMap(forDomain);
  const granted = await Promise.all(candidates.map((p) => browser.permissions.contains({ origins: [p] })));
  return { matches: candidates.filter((_, i) => granted[i]), excludeMatches: [] };
}

/**
 * Keep the site script registered for exactly the learner's sites. Cheap when nothing
 * changed; call after settings or permission changes.
 */
export async function syncSentinel(injectOpenTabs = false): Promise<void> {
  // Serialised: settings and permission events often arrive together.
  const run = queue.then(() => syncNow(injectOpenTabs));
  queue = run.catch(() => undefined);
  return run;
}

let queue: Promise<unknown> = Promise.resolve();

async function syncNow(injectOpenTabs: boolean): Promise<void> {
  const want = await patterns();
  const [current] = await browser.scripting.getRegisteredContentScripts({ ids: [ID] });
  const same =
    current &&
    JSON.stringify(current.matches ?? []) === JSON.stringify(want.matches) &&
    JSON.stringify(current.excludeMatches ?? []) === JSON.stringify(want.excludeMatches);
  if (!same) {
    if (current) await browser.scripting.unregisterContentScripts({ ids: [ID] });
    if (want.matches.length) {
      await browser.scripting.registerContentScripts([
        {
          id: ID,
          js: [FILE],
          matches: want.matches,
          ...(want.excludeMatches.length ? { excludeMatches: want.excludeMatches } : {}),
          runAt: 'document_idle',
          persistAcrossSessions: true,
        },
      ]);
    }
  }
  if ((injectOpenTabs || !same) && want.matches.length) {
    // Tabs opened before the script was registered (install, newly added or granted site).
    // Single-page sites like YouTube never reload on their own to pick it up.
    const tabs = await browser.tabs.query({ url: want.matches });
    await Promise.all(
      tabs.map((t) =>
        t.id == null ? null : browser.scripting.executeScript({ target: { tabId: t.id }, files: [FILE] }).catch(() => undefined),
      ),
    );
  }
}
