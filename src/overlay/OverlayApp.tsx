import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnswerInput } from '@/core/types';
import { LangContext } from '@/shared/i18n';
import { rpc, type BreakView } from '@/shared/messages';
import { Mark } from '@/shared/ui/icons';
import { Quiz, useResolvedTheme } from '@/shared/ui/Quiz';

export interface OverlayHandle {
  refresh: () => void;
}

export function OverlayApp({ handle, onClose }: { handle: OverlayHandle; onClose: () => void }) {
  const [view, setView] = useState<BreakView | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const viewRef = useRef<BreakView | null>(null);
  viewRef.current = view;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(onClose, 240);
  }, [onClose]);

  const load = useCallback(async () => {
    try {
      const v = await rpc('break.get');
      // The break ended elsewhere (another tab, a skip). Keep a "done" card we're showing.
      if (!v) {
        if (viewRef.current?.phase !== 'done') close();
        return;
      }
      setView(v);
    } catch {
      // The extension was reloaded or the worker is unreachable: never trap the user.
      close();
    }
  }, [close]);

  useEffect(() => {
    handle.refresh = () => void load();
    void load();
  }, [handle, load]);

  // Penalty ends → nothing to fetch; the Quiz enables "continue" on its own.
  const act = useCallback(
    async (fn: () => Promise<BreakView | null>) => {
      setBusy(true);
      try {
        const v = await fn();
        if (!v) close();
        else setView(v);
      } catch {
        void load();
      } finally {
        setBusy(false);
      }
    },
    [close, load],
  );

  const theme = useResolvedTheme(view?.prefs.theme ?? 'system');

  return (
    <LangContext.Provider value={view?.prefs.uiLanguage ?? 'en'}>
      <div
        className={`vb-overlay${leaving ? ' leaving' : ''}`}
        data-theme={theme}
        // Clicking empty space must not move focus out of the card.
        onMouseDown={(e) => {
          if (!(e.target as HTMLElement).closest('button, input, select, textarea, a')) e.preventDefault();
        }}
      >
        {view ? (
          <Quiz
            view={view}
            busy={busy}
            variant="overlay"
            onAnswer={(input: AnswerInput) => act(() => rpc('break.answer', input))}
            onNext={() => act(() => rpc('break.next'))}
            onSkip={() => act(() => rpc('break.skip'))}
            onExit={close}
          />
        ) : (
          <Mark className="boot" />
        )}
      </div>
    </LangContext.Provider>
  );
}
