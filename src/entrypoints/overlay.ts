import { mountOverlay } from '@/overlay/mount';

/**
 * Injected by the background worker (scripting.executeScript) only when a break is due on
 * a site the learner chose. There is no always-on content script.
 */
export default defineUnlistedScript(() => {
  mountOverlay();
});
