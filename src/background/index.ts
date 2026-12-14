import { browser } from 'wxt/browser';
import { openApp } from '@/shared/nav';
import { breakNow, tick, updateBadge, broadcast } from './engine';
import { on } from './events';
import { registerRpc } from './rpc';
import { syncSentinel } from './sentinel';
import { getSettings, publishDue, setPendingWord, WAKE_ALARM } from './store';
import { markStatsDirty, scheduleSync, syncAlarm, syncNow, SYNC_ALARM } from './sync';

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
 * The worker is meant to sleep. It wakes for: one alarm at the next moment that matters
 * (break due, pause over), a message from the site script when a break is due on a page
 * that's on screen, the 30-minute sync while signed in, and the learner's own clicks.
 * No tab, navigation or focus listeners: those fire constantly in every tab.
 *
 * Every listener is registered synchronously when the worker starts, so events that woke
 * the worker are never missed.
 */
export function startBackground(): void {
  registerRpc();

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await browser.alarms.clear('vb-tick'); // the once-a-minute alarm of earlier versions
    await setupMenus();
    await publishDue();
    await syncSentinel(true);
    await syncAlarm();
    if (reason === 'install') void openApp('#/welcome');
    void updateBadge();
  });

  browser.runtime.onStartup.addListener(() => {
    void publishDue();
    void updateBadge();
    void syncNow().then(() => syncAlarm());
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === WAKE_ALARM) {
      await tick();
      await updateBadge();
      await publishDue();
    } else if (alarm.name === SYNC_ALARM) {
      void syncNow();
    }
  });

  browser.runtime.onMessage.addListener((msg: unknown, sender) => {
    if ((msg as { vbDue?: boolean } | null)?.vbDue !== true) return undefined;
    if (sender.id !== browser.runtime.id || sender.tab?.id == null) return undefined;
    void tick({ id: sender.tab.id, url: sender.tab.url });
    return undefined;
  });

  browser.contextMenus.onClicked.addListener(async (info) => {
    if (info.menuItemId === MENU_PRACTICE) return openApp('#/practice');
    if (info.menuItemId === MENU_BREAK) return void (await breakNow());
    if (info.menuItemId !== MENU_ID || !info.selectionText) return;
    await setPendingWord(info.selectionText.trim().slice(0, 60));
    await openApp('#/words/add');
  });

  browser.permissions.onAdded.addListener(async () => {
    await syncSentinel(true);
    void tick();
  });
  browser.permissions.onRemoved.addListener(() => void syncSentinel());

  on('data-changed', () => {
    void markStatsDirty();
    void broadcast({ vbPush: 'state.changed' }).catch(() => undefined);
  });
  on('settings-changed', () => {
    void setupMenus();
    void syncSentinel();
    scheduleSync(3_000);
  });
  on('auth-changed', () => void syncAlarm());
  on('state-changed', () => {
    void browser.runtime.sendMessage({ vbPush: 'state.changed' }).catch(() => undefined);
  });
}
