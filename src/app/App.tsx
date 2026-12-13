import { useEffect, type ReactNode } from 'react';
import { LangContext, useT, type MessageKey } from '@/shared/i18n';
import type { Dashboard } from '@/shared/messages';
import { ToastHost } from '@/shared/ui/controls';
import { useDashboard, usePageTheme } from '@/shared/ui/hooks';
import { Flame, Mark } from '@/shared/ui/icons';
import { navigate, useRoute, type Route } from './router';
import { Today } from './routes/Today';
import { Practice } from './routes/Practice';
import { Words } from './routes/Words';
import { Progress } from './routes/Progress';
import { SettingsPage } from './routes/Settings';
import { Account } from './routes/Account';
import { Welcome } from './routes/Welcome';

export interface PageProps {
  d: Dashboard;
  reload: () => Promise<void>;
}

const NAV: Array<{ route: Route; key: MessageKey; glyph: ReactNode }> = [
  { route: 'today', key: 'nav.today', glyph: <path d="M4 11.5L12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /> },
  { route: 'practice', key: 'nav.practice', glyph: <path d="M8 5.5v13l11-6.5z" /> },
  { route: 'words', key: 'nav.words', glyph: <path d="M5 4.5h10.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10.5M9 8.5h6" /> },
  { route: 'progress', key: 'nav.progress', glyph: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /> },
  { route: 'settings', key: 'nav.settings', glyph: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4.5v5M8 14.5v5" /> },
  { route: 'account', key: 'nav.account', glyph: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0" /> },
];

export function App() {
  const { data, error, reload } = useDashboard();
  usePageTheme(data?.settings.theme, data?.settings.motion);
  const route = useRoute();

  useEffect(() => {
    if (data) document.documentElement.lang = data.settings.uiLanguage;
  }, [data]);

  useEffect(() => {
    if (data && !data.settings.onboarded && route === 'today') navigate('welcome');
  }, [data, route]);

  if (!data) {
    return (
      <div className="boot-screen">
        {error ? <p className="muted">{error}</p> : <Mark className="boot-mark" />}
      </div>
    );
  }

  const props: PageProps = { d: data, reload };

  return (
    <LangContext.Provider value={data.settings.uiLanguage}>
      {route === 'welcome' ? (
        <Welcome {...props} />
      ) : (
        <Shell d={data} route={route}>
          {route === 'today' && <Today {...props} />}
          {route === 'practice' && <Practice {...props} />}
          {(route === 'words' || route === 'words/add') && <Words {...props} adding={route === 'words/add'} />}
          {route === 'progress' && <Progress {...props} />}
          {route === 'settings' && <SettingsPage {...props} />}
          {route === 'account' && <Account {...props} />}
        </Shell>
      )}
      <ToastHost />
    </LangContext.Provider>
  );
}

function Shell({ d, route, children }: { d: Dashboard; route: Route; children: ReactNode }) {
  const t = useT();
  const active = route === 'words/add' ? 'words' : route;
  return (
    <div className="shell">
      <aside className="rail">
        <a className="brand" href="#/today" aria-label="VocabBreak">
          <Mark className="brand-mark" />
          <span className="display">VocabBreak</span>
        </a>
        <nav aria-label="VocabBreak">
          {NAV.map((n) => (
            <a key={n.route} href={`#/${n.route}`} className="nav-item" aria-current={active === n.route ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {n.glyph}
              </svg>
              <span>{t(n.key)}</span>
              {n.route === 'practice' && d.mastery.dueNow > 0 && <span className="count num">{d.mastery.dueNow}</span>}
            </a>
          ))}
        </nav>
        <div className="rail-foot">
          <div className="rail-level">
            <div className="row">
              <b>{t('level.label', { n: d.level.level })}</b>
              <span className="muted">{t(`title.${d.level.title}` as MessageKey)}</span>
            </div>
            <div className="xp">
              <span style={{ width: `${d.level.progress * 100}%` }} />
            </div>
            <span className="muted small num">{t('level.toNext', { n: d.level.span - d.level.into, next: d.level.level + 1 })}</span>
          </div>
          <div className={`rail-streak${d.streak.doneToday ? ' kept' : ''}`}>
            <Flame width={18} height={18} />
            <span className="num">{d.streak.days ? t('streak.days', { n: d.streak.days }) : t('streak.none')}</span>
          </div>
        </div>
      </aside>
      <main className="main" key={active}>
        {children}
      </main>
    </div>
  );
}
