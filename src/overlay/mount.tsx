import { createRoot, type Root } from 'react-dom/client';
import { browser } from 'wxt/browser';
import tokensCss from '@/shared/styles/tokens.css?inline';
import quizCss from '@/shared/styles/quiz.css?inline';
import overlayCss from './overlay.css?inline';
import { registerFonts } from './fonts';
import { OverlayApp, type OverlayHandle } from './OverlayApp';

const GLOBAL_KEY = '__vocabbreakOverlay__';
/** Marks a lock as ours, so a lock left behind by an earlier copy of the extension is not
 *  mistaken for the page's own state. */
const LOCK_ATTR = 'data-vocabbreak-lock';

interface Instance {
  refresh: () => void;
}

type Win = typeof globalThis & { [GLOBAL_KEY]?: Instance };

/** Lock the page underneath: no scrolling, no focus, no media, until the break is over. */
function lockPage() {
  const html = document.documentElement;
  const body = document.body;
  const saved = {
    htmlOverflow: html.style.getPropertyValue('overflow'),
    htmlPriority: html.style.getPropertyPriority('overflow'),
    bodyOverflow: body?.style.getPropertyValue('overflow') ?? '',
    bodyPriority: body?.style.getPropertyPriority('overflow') ?? '',
    // A body that is inert because of *our* lock (an earlier copy of the extension was
    // reloaded or updated mid-break and could not clean up) was not inert to begin with.
    bodyInert: (body?.inert ?? false) && !body?.hasAttribute(LOCK_ATTR),
  };
  html.style.setProperty('overflow', 'hidden', 'important');
  body?.style.setProperty('overflow', 'hidden', 'important');
  if (body) {
    body.inert = true;
    body.setAttribute(LOCK_ATTR, '');
  }

  const pauseAll = () => {
    document.querySelectorAll<HTMLMediaElement>('video, audio').forEach((m) => {
      if (!m.paused) m.pause();
    });
  };
  const onPlay = (e: Event) => {
    const t = e.target;
    if (t instanceof HTMLMediaElement) t.pause();
  };
  pauseAll();
  document.addEventListener('play', onPlay, true);
  const mediaTimer = setInterval(pauseAll, 1000);

  return () => {
    clearInterval(mediaTimer);
    document.removeEventListener('play', onPlay, true);
    if (saved.htmlOverflow) html.style.setProperty('overflow', saved.htmlOverflow, saved.htmlPriority);
    else html.style.removeProperty('overflow');
    if (body) {
      if (saved.bodyOverflow) body.style.setProperty('overflow', saved.bodyOverflow, saved.bodyPriority);
      else body.style.removeProperty('overflow');
      body.inert = saved.bodyInert;
      body.removeAttribute(LOCK_ATTR);
    }
  };
}

export function mountOverlay(): void {
  const win = globalThis as Win;
  if (win[GLOBAL_KEY]) {
    win[GLOBAL_KEY].refresh();
    return;
  }

  registerFonts();
  // Cards left by an earlier copy of the extension (it can't remove them once reloaded).
  document.querySelectorAll('vocabbreak-overlay').forEach((el) => el.remove());

  const host = document.createElement('vocabbreak-overlay');
  host.setAttribute('aria-live', 'off');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${quizCss}\n${overlayCss}`;
  const container = document.createElement('div');
  shadow.append(style, container);

  // Shadow-DOM events still bubble to the page as events on the host. Stop them here so
  // site shortcuts (YouTube's "k", spacebar scrolling, …) never fire while answering.
  for (const type of ['keydown', 'keyup', 'keypress', 'input', 'wheel', 'touchmove'] as const) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  /** Put keyboard focus back inside the card (input for typing questions, else the card). */
  const focusInside = () => {
    const target =
      shadow.querySelector<HTMLElement>('input:not(:disabled)') ??
      shadow.querySelector<HTMLElement>('.foot .btn-primary:not(:disabled)') ??
      shadow.querySelector<HTMLElement>('.card');
    target?.focus({ preventScroll: true });
  };

  // Keys that land outside the card (focus lost, page grabbed it) are swallowed before the
  // page sees them, and focus goes back to the card.
  const fromUs = (e: Event) => e.composedPath().includes(host);
  /** After the extension is reloaded or updated this copy can't talk to it any more; a
   *  fresh card takes over, so this one removes itself instead of fighting it. */
  const orphaned = () => {
    if (browser.runtime?.id) return false;
    unmount();
    return true;
  };
  const guardKey = (e: KeyboardEvent) => {
    if (orphaned() || fromUs(e)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    focusInside();
  };
  const guardFocus = (e: FocusEvent) => {
    if (!orphaned() && !fromUs(e)) focusInside();
  };
  for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, guardKey, true);
  window.addEventListener('focusin', guardFocus, true);

  const attach = () => {
    if (host.parentNode !== document.documentElement) {
      document.documentElement.append(host);
      requestAnimationFrame(focusInside);
    }
  };
  attach();
  const unlock = lockPage();

  // If a script (or an ad blocker rule) removes or hides us, put the card straight back.
  const observer = new MutationObserver(() => {
    if (orphaned()) return;
    attach();
    if (host.getAttribute('style')) host.removeAttribute('style');
    if (host.hidden) host.hidden = false;
    if (document.body && !document.body.inert) document.body.inert = true;
  });
  observer.observe(document.documentElement, { childList: true });
  observer.observe(host, { attributes: true });
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['inert'] });

  let root: Root | null = createRoot(container);
  const handle: OverlayHandle = { refresh: () => undefined };

  const onMessage = (msg: unknown, _sender: unknown, sendResponse: (r: unknown) => void) => {
    const m = msg as { vbPing?: boolean; vbPush?: string } | undefined;
    if (m?.vbPing) {
      sendResponse('pong');
      return;
    }
    if (m?.vbPush === 'break.changed' || m?.vbPush === 'break.ended') handle.refresh();
    return undefined;
  };
  browser.runtime.onMessage.addListener(onMessage);

  const onVisible = () => {
    if (document.visibilityState === 'visible') handle.refresh();
  };
  document.addEventListener('visibilitychange', onVisible);

  const unmount = () => {
    observer.disconnect();
    for (const type of ['keydown', 'keyup', 'keypress'] as const) window.removeEventListener(type, guardKey, true);
    window.removeEventListener('focusin', guardFocus, true);
    try {
      browser.runtime.onMessage.removeListener(onMessage);
    } catch {
      /* the extension was reloaded: its API is gone along with the listener */
    }
    document.removeEventListener('visibilitychange', onVisible);
    root?.unmount();
    root = null;
    host.remove();
    unlock();
    delete win[GLOBAL_KEY];
  };

  win[GLOBAL_KEY] = { refresh: () => handle.refresh() };
  root.render(<OverlayApp handle={handle} onClose={unmount} />);
}
