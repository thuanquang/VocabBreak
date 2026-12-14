import { useCallback, useState } from 'react';
import { LangContext, formatClock, formatDuration, formatNumber, translate, type MessageKey } from '@/shared/i18n';
import { rpc, type Dashboard } from '@/shared/messages';
import { openApp } from '@/shared/nav';
import { Ring, useDismiss } from '@/shared/ui/controls';
import { requestSiteAccess, useDashboard, useNow, usePageTheme } from '@/shared/ui/hooks';
import { Arrow, Flame, Gear, Lock, Mark, Pause, Play, Snow } from '@/shared/ui/icons';

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function Popup() {
  const { data, reload } = useDashboard();
  usePageTheme(data?.settings.theme, data?.settings.motion);
  if (!data) {
    return (
      <div className="pop">
        <div className="skeleton" style={{ height: 40 }} />
        <div className="skeleton" style={{ height: 150 }} />
        <div className="skeleton" style={{ height: 90 }} />
      </div>
    );
  }
  return (
    <LangContext.Provider value={data.settings.uiLanguage}>
      <PopupBody d={data} reload={reload} />
    </LangContext.Provider>
  );
}

function PopupBody({ d, reload }: { d: Dashboard; reload: () => Promise<void> }) {
  const lang = d.settings.uiLanguage;
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(lang, k, v);
  // The ticker can lag fresh data by up to a second; never show more time than is left.
  const now = Math.max(useNow(1000), Date.now());
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const menuRef = useDismiss(menu, closeMenu);
  const [busy, setBusy] = useState(false);

  const go = (route: string) => {
    void openApp(route).then(() => window.close());
  };

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setNote(e instanceof Error && e.message === 'strict' ? t('popup.strictNoPause') : t('common.error'));
    } finally {
      setBusy(false);
    }
  };

  const breakNow = () =>
    act(async () => {
      const r = await rpc('engine.breakNow');
      if (r.started) window.close();
      else if (r.reason === 'not-quiz-site') setNote(t('popup.notQuizSite'));
      else if (r.reason === 'no-permission') setNote(t('popup.noPermission'));
      else setNote(t('popup.notQuizSite'));
    });

  const pause = (m: number | 'tomorrow') => {
    setMenu(false);
    void act(() => rpc('engine.pause', m));
  };

  const grant = async () => {
    const ok = await requestSiteAccess(d.missingSites.includes('*') ? '*' : d.missingSites);
    if (ok) await reload();
  };

  const paused = d.pausedUntil > now;
  const remaining = d.nextDueAt - now;
  const intervalMs = d.settings.intervalMinutes * 60_000;
  const due = !paused && remaining <= 0;
  const goalPct = d.today.goal ? d.today.correct / d.today.goal : 0;
  const known = d.mastery.known + d.mastery.mastered;
  const strict = d.settings.strictMode;

  let hero;
  if (!d.settings.onboarded) {
    hero = (
      <section className="hero setup">
        <h2 className="display">{t('popup.finishSetup')}</h2>
        <p className="muted">{t('popup.finishSetupBody')}</p>
        <button className="btn btn-primary" onClick={() => go('#/welcome')}>
          {t('popup.finishSetup')} <Arrow width={16} height={16} />
        </button>
      </section>
    );
  } else if (d.breakActive) {
    hero = (
      <section className="hero">
        <span className="eyebrow">{t('popup.breakActive')}</span>
        <div className="big display ready">
          <Lock width={34} height={34} />
        </div>
        <p className="muted">{t('break.paused')}</p>
      </section>
    );
  } else if (paused) {
    const tomorrow = d.pausedUntil - now > 12 * 3600_000;
    hero = (
      <section className="hero">
        <span className="eyebrow">{t('popup.paused')}</span>
        <div className="big display num">{tomorrow ? '—' : clock(d.pausedUntil - now)}</div>
        <p className="muted">{t('popup.pausedUntil', { time: formatClock(lang, d.pausedUntil) })}</p>
      </section>
    );
  } else if (due) {
    hero = (
      <section className="hero">
        <span className="eyebrow">{t('popup.breakReady')}</span>
        <div className="big display ready">
          <span className="pulse" />
          {t('time.now')}
        </div>
        <p className="muted">{t('popup.breakReadyHint')}</p>
      </section>
    );
  } else {
    const progress = 1 - Math.min(1, remaining / intervalMs);
    hero = (
      <section className="hero">
        <span className="eyebrow">{t('popup.nextBreak')}</span>
        <div className="big display num" aria-label={formatDuration(lang, remaining)}>
          {remaining >= 3600_000 ? formatDuration(lang, remaining) : clock(remaining)}
        </div>
        <div className="timeline" aria-hidden="true">
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      </section>
    );
  }

  const missing = d.settings.onboarded && d.missingSites.length > 0;

  return (
    <div className="pop">
      <header className="pop-head">
        <Mark className="logo" />
        <span className="wordmark display">VocabBreak</span>
        <span className="lvl" title={t('level.toNext', { n: d.level.span - d.level.into, next: d.level.level + 1 })}>
          <b>{t('level.label', { n: d.level.level })}</b>
          <span>{t(`title.${d.level.title}` as MessageKey)}</span>
        </span>
        <button className="btn btn-quiet btn-icon" onClick={() => go('#/settings')} aria-label={t('nav.settings')} title={t('nav.settings')}>
          <Gear width={18} height={18} />
        </button>
      </header>

      {hero}

      {missing && (
        <div className="notice">
          <div className="grow">
            {d.missingSites.includes('*')
              ? t('popup.missingAll')
              : t('popup.missingSites', { sites: d.missingSites.slice(0, 3).join(', ') + (d.missingSites.length > 3 ? '…' : '') })}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={grant}>
            {t('popup.grant')}
          </button>
        </div>
      )}

      <section className="tiles">
        <div className={`tile streak${d.streak.atRisk ? ' risk' : ''}${d.streak.doneToday ? ' kept' : ''}`}>
          <div className="top">
            <Flame className="flame" />
            <b className="num">{d.streak.days}</b>
            {d.streak.freezes > 0 && (
              <span className="freeze" title={t('streak.freezes', { n: d.streak.freezes })}>
                <Snow width={12} height={12} />
                {d.streak.freezes}
              </span>
            )}
          </div>
          <span className="label">
            {d.streak.days ? (d.streak.doneToday ? t('streak.doneToday') : d.streak.atRisk ? t('streak.atRisk') : t('today.streak')) : t('streak.none')}
          </span>
        </div>
        <div className="tile goal">
          <div className="top">
            <Ring value={goalPct} size={22} stroke={4} label={t('today.goalBody', { done: d.today.correct, target: d.today.goal })} />
            <b className="num">
              {Math.min(d.today.correct, d.today.goal)}
              <small>/{d.today.goal}</small>
            </b>
          </div>
          <span className="label">{goalPct >= 1 ? t('popup.goalMet') : t('today.goal')}</span>
        </div>
        <div className="tile known">
          <div className="top">
            <b className="num">{formatNumber(lang, known)}</b>
          </div>
          <span className="label">{t('today.wordsKnown')}</span>
        </div>
      </section>

      {note && <p className="pop-note">{note}</p>}

      <section className="actions">
        <button className="btn btn-primary grow" onClick={() => go('#/practice')}>
          <Play width={16} height={16} /> {t('popup.practice')}
          {d.mastery.dueNow > 0 && <span className="due-badge num">{d.mastery.dueNow}</span>}
        </button>
        {d.settings.onboarded && !d.breakActive && !paused && (
          <button className="btn btn-ghost" onClick={breakNow} disabled={busy}>
            {t('popup.breakNow')}
          </button>
        )}
        {d.settings.onboarded &&
          (paused ? (
            <button className="btn btn-ghost" onClick={() => act(() => rpc('engine.resume'))} disabled={busy}>
              {t('popup.resume')}
            </button>
          ) : (
            <div className="menu-wrap" ref={menuRef}>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setMenu((m) => !m)}
                disabled={busy || strict || d.breakActive}
                aria-haspopup="menu"
                aria-expanded={menu}
                aria-label={t('popup.pause')}
                title={strict ? t('popup.strictNoPause') : t('popup.pause')}
              >
                {strict ? <Lock width={16} height={16} /> : <Pause width={16} height={16} />}
              </button>
              {menu && (
                <div className="menu" role="menu" style={{ right: 0, bottom: 'calc(100% + 8px)' }}>
                  <button role="menuitem" onClick={() => pause(30)}>
                    {t('popup.pause30')}
                  </button>
                  <button role="menuitem" onClick={() => pause(60)}>
                    {t('popup.pause60')}
                  </button>
                  <button role="menuitem" onClick={() => pause(120)}>
                    {t('popup.pause120')}
                  </button>
                  <button role="menuitem" onClick={() => pause('tomorrow')}>
                    {t('popup.pauseTomorrow')}
                  </button>
                </div>
              )}
            </div>
          ))}
      </section>

      <footer className="pop-foot">
        <button className="link" onClick={() => go('#/today')}>
          {t('popup.openApp')} <Arrow width={14} height={14} />
        </button>
        <div className="xpbar" title={t('level.toNext', { n: d.level.span - d.level.into, next: d.level.level + 1 })}>
          <span style={{ width: `${d.level.progress * 100}%` }} />
        </div>
      </footer>
    </div>
  );
}
