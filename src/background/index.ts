import { browser } from 'wxt/browser';
import { openApp } from '@/shared/nav';
import { breakNow, tick, updateBadge, broadcast } from './engine';
import { on } from './events';
import { registerRpc } from './rpc';
import { getSettings, setPendingWord } from './store';
import { markStatsDirty, scheduleSync, syncNow } from './sync';

const TICK_ALARM = 'vb-tick';
const SYNC_ALARM = 'vb-sync';
const MENU_ID = 'vb-add-word';
const MENU_PRACTICE = 'vb-practice';
const MENU_BREAK = 'vb-break-now';

async function setupMenus(): Promise<void> {
  await browser.contextMenus.removeAll();
  const settings = await getSettings();
  browser.contextMenus.create({
    id: MENU_ID,
    title: settings.uiLanguage === 'vi' ? 'Thêm “%s” vào VocabBreak' : 'Add “%s” to VocabBreak',
    contexts: ['selection'],
  });
  // Right-click on the toolbar icon.
  browser.contextMenus.create({ id: MENU_PRACTICE, title: browser.i18n.getMessage('menuPractice'), contexts: ['action'] });
  browser.contextMenus.create({ id: MENU_BREAK, title: browser.i18n.getMessage('menuBreakNow'), contexts: ['action'] });
}

/**
 * Every listener is registered synchronously when the worker starts, so events that woke
 * the worker are never missed.
 */
export function startBackground(): void {
  registerRpc();

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await setupMenus();
    await browser.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
    await browser.alarms.create(SYNC_ALARM, { periodInMinutes: 30 });
    if (reason === 'install') void openApp('#/welcome');
    void updateBadge();
  });

  browser.runtime.onStartup.addListener(() => {
    void browser.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
    void browser.alarms.create(SYNC_ALARM, { periodInMinutes: 30 });
    void updateBadge();
    void syncNow();
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === TICK_ALARM) {
      void tick();
      void updateBadge();
    } else if (alarm.name === SYNC_ALARM) {
      void syncNow();
    }
  });

  browser.tabs.onActivated.addListener(() => void tick());
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (!tab.active) return;
    if (change.status === 'complete' || change.url) void tick({ id: tabId, url: tab.url });
  });
  browser.windows.onFocusChanged.addListener((windowId) => {
    if (windowId !== browser.windows.WINDOW_ID_NONE) void tick();
  });

  browser.contextMenus.onClicked.addListener(async (info) => {
    if (info.menuItemId === MENU_PRACTICE) return openApp('#/practice');
    if (info.menuItemId === MENU_BREAK) return void (await breakNow());
    if (info.menuItemId !== MENU_ID || !info.selectionText) return;
    await setPendingWord(info.selectionText.trim().slice(0, 60));
    await openApp('#/words/add');
  });

  browser.permissions.onAdded.addListener(() => void tick());

  on('data-changed', () => {
    void markStatsDirty();
    void broadcast({ vbPush: 'state.changed' }).catch(() => undefined);
  });
  on('settings-changed', () => {
    void setupMenus();
    scheduleSync(3_000);
  });
  on('state-changed', () => {
    void browser.runtime.sendMessage({ vbPush: 'state.changed' }).catch(() => undefined);
  });
}
