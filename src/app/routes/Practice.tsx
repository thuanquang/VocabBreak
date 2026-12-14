import { useCallback, useEffect, useState } from 'react';
import type { PageProps } from '../App';
import type { AnswerInput } from '@/core/types';
import { useT } from '@/shared/i18n';
import { rpc, type BreakView } from '@/shared/messages';
import { Quiz } from '@/shared/ui/Quiz';
import { Play } from '@/shared/ui/icons';
import { focusOnMount } from '@/shared/ui/hooks';

export function Practice({ d, reload }: PageProps) {
  const t = useT();
  const [view, setView] = useState<BreakView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void rpc('practice.get')
      .then((v) => setView(v))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  const act = useCallback(
    async (fn: () => Promise<BreakView | null>) => {
      setBusy(true);
      setError(null);
      try {
        setView(await fn());
      } catch (e) {
        setError(e instanceof Error ? e.message : t('common.error'));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  const start = () => act(() => rpc('practice.start'));
  const end = async () => {
    await act(() => rpc('practice.end'));
    void reload();
  };

  if (!loaded) return null;

  if (view) {
    return (
      <div className="practice-stage">
        <Quiz
          view={view}
          busy={busy}
          variant="page"
          onAnswer={(input: AnswerInput) => act(() => rpc('practice.answer', input))}
          onNext={() => act(() => rpc('practice.next'))}
          onExit={end}
          onAgain={start}
        />
        {error && (
          <p className="muted" style={{ textAlign: 'center', marginTop: 14 }}>
            {error}
          </p>
        )}
      </div>
    );
  }

  const noLevels = d.studying === 0;

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('nav.practice')}</span>
          <h1>{t('practice.title')}</h1>
        </div>
      </header>
      <section className="panel practice-intro">
        <div>
          <h2>{d.mastery.dueNow > 0 ? t('today.due') : t('practice.start')}</h2>
          <p>{noLevels ? t('practice.empty') : t('practice.intro')}</p>
          <div className="facts">
            <span className="tag">{d.settings.levels.join(' · ')}</span>
            {d.mastery.dueNow > 0 && <span className="tag accent">{t('popup.dueWords', { n: d.mastery.dueNow })}</span>}
            <span className="tag teal">{t('today.goalBody', { done: d.today.correct, target: d.today.goal })}</span>
          </div>
          {error && (
            <p className="danger" style={{ marginTop: 12 }}>
              {error}
            </p>
          )}
        </div>
        {noLevels ? (
          <a className="btn btn-primary" href="#/settings">
            {t('nav.settings')}
          </a>
        ) : (
          <button className="btn btn-primary" onClick={start} disabled={busy} ref={focusOnMount}>
            <Play width={16} height={16} />
            {t('practice.start')}
          </button>
        )}
      </section>
    </>
  );
}
