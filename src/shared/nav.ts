import { browser } from 'wxt/browser';

/** Open (or focus) the VocabBreak app tab at a route like "#/practice". */
export async function openApp(route = '#/today'): Promise<void> {
  const base = browser.runtime.getURL('/app.html');
  const url = `${base}${route}`;
  try {
    const contexts = await browser.runtime.getContexts({ contextTypes: ['TAB' as Browser.runtime.ContextType] });
    const existing = contexts.find((c) => c.documentUrl?.startsWith(base) && c.tabId >= 0);
    if (existing) {
      await browser.tabs.update(existing.tabId, { active: true, url });
      if (existing.windowId >= 0) await browser.windows.update(existing.windowId, { focused: true });
      return;
    }
  } catch {
    /* fall through to a new tab */
  }
  await browser.tabs.create({ url });
}
