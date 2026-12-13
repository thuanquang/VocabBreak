import type { PageProps } from '../App';
import { formatClock, formatDate, formatDuration, formatNumber, useT, type MessageKey } from '@/shared/i18n';
import { Ring, Meter } from '@/shared/ui/controls';
import { requestSiteAccess, useNow } from '@/shared/ui/hooks';
import { Arrow, Flame, Snow } from '@/shared/ui/icons';
import { AchievementTile } from './Progress';

export function Today({ d, reload }: PageProps) {
  const t = useT();
  const now = useNow(1000);
  const hour = new Date(now).getHours();
  const greeting: MessageKey = hour < 4 ? 'today.late' : hour < 12 ? 'today.morning' : hour < 18 ? 'today.afternoon' : 'today.evening';
  const goalPct = d.today.goal ? d.today.correct / d.today.goal : 0;
  const paused = d.pausedUntil > now;
  const remaining = d.nextDueAt - now;
  const known = d.mastery.known + d.mastery.mastered;

  const recent = d.achievements
    .filter((a) => a.unlockedAt)
    .sort((a, b) => (b.unlockedAt ?? 0) - (a.unlockedAt ?? 0))
    .slice(0, 3);
  // Closest to unlocking, one per family (streak-3 and streak-7 shouldn't both show).
  const families = new Set<string>();
  const upcoming = d.achievements
    .filter((a) => !a.unlockedAt)
    .sort((a, b) => b.progress - a.progress)
    .filter((a) => {
      const fam = a.id.split('-')[0];
      if (families.has(fam)) return false;
      families.add(fam);
      return true;
    })
    .slice(0, Math.max(0, 3 - recent.length));

  const grant = async () => {
    if (await requestSiteAccess(d.missingSites.includes('*') ? '*' : d.missingSites)) await reload();
  };

  let breakBody;
  if (d.breakActive) {
    breakBody = <div className="count ready">{t('popup.breakActive')}</div>;
  } else if (paused) {
    breakBody = (
      <>
        <div className="count ready">{t('popup.paused')}</div>
        <p className="muted">{t('popup.pausedUntil', { time: formatClock(t.lang, d.pausedUntil) })}</p>
      </>
    );
  } else if (remaining <= 0) {
    breakBody = (
      <>
        <div className="count ready">{t('popup.breakReady')}</div>
        <p className="muted">{t('popup.breakReadyHint')}</p>
      </>
    );
  } else {
    breakBody = (
      <>
        <div className="count num">{formatDuration(t.lang, remaining)}</div>
        <p className="muted">
          {t('settings.interval')} {t('common.minutes', { n: d.settings.intervalMinutes })} ·{' '}
          {d.settings.siteMode === 'list' ? d.settings.blockList.slice(0, 3).join(', ') + (d.settings.blockList.length > 3 ? '…' : '') : t('settings.siteMode.everywhere')}
        </p>
      </>
    );
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{formatDate(t.lang, now, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <h1>{t(greeting)}.</h1>
          <p>{t('today.studying', { n: formatNumber(t.lang, d.studying), levels: d.settings.levels.join(' · ') })}</p>
        </div>
      </header>

      {d.missingSites.length > 0 && (
        <div className="notice" style={{ marginBottom: 16 }}>
          <div className="grow">
            {d.missingSites.includes('*')
              ? t('popup.missingAll')
              : t('popup.missingSites', { sites: d.missingSites.join(', ') })}
          </div>
          <button className="btn btn-primary btn-sm" onClick={grant}>
            {t('popup.grant')}
          </button>
        </div>
      )}

      <div className="today-grid">
        <section className="panel goal-card">
          <Ring value={goalPct} size={132} stroke={11} label={t('today.goalBody', { done: d.today.correct, target: d.today.goal })}>
            <div className="ring-big num">
              {Math.min(d.today.correct, d.today.goal)}
              <small>/ {d.today.goal}</small>
            </div>
          </Ring>
          <div>
            <span className="eyebrow">{t('today.goal')}</span>
            <h3>{goalPct >= 1 ? t('today.goalDone') : t('today.goalBody', { done: d.today.correct, target: d.today.goal })}</h3>
            <div className="xp-today">
              <span className="tag accent num">+{d.today.xp} XP</span>
              <span className="tag num">
                {d.today.answered ? Math.round((d.today.correct / d.today.answered) * 100) : 0}% {t('progress.accuracy').toLowerCase()}
              </span>
            </div>
          </div>
        </section>

        <section className="panel break-card">
          <span className="eyebrow">{t('today.nextBreak')}</span>
          {breakBody}
        </section>

        <section className={`panel stat-card${d.streak.days ? '' : ' cold'}`}>
          <span className="eyebrow">{t('today.streak')}</span>
          <div className="v num">
            <Flame />
            {d.streak.days}
          </div>
          <div className="sub">
            <span>{d.streak.doneToday ? t('streak.doneToday') : d.streak.days ? t('streak.atRisk') : t('streak.none')}</span>
          </div>
          <div className="sub">
            <span>{t('streak.best', { n: d.streak.best })}</span>
            {d.streak.freezes > 0 && (
              <span className="tag teal">
                <Snow width={12} height={12} style={{ marginRight: 4 }} />
                {t('streak.freezes', { n: d.streak.freezes })}
              </span>
            )}
          </div>
        </section>

        <section className="panel stat-card">
          <span className="eyebrow">{t('today.wordsKnown')}</span>
          <div className="v num">{formatNumber(t.lang, known)}</div>
          <div className="sub">
            <span>{t('today.mastered', { n: d.mastery.mastered })}</span>
          </div>
          <Meter value={d.studying ? known / d.studying : 0} tone="teal" label={t('today.wordsKnown')} />
        </section>

        <section className="panel stat-card">
          <span className="eyebrow">{t('level.label', { n: d.level.level })}</span>
          <div className="v">{t(`title.${d.level.title}` as MessageKey)}</div>
          <div className="sub">
            <span className="num">{t('level.toNext', { n: d.level.span - d.level.into, next: d.level.level + 1 })}</span>
          </div>
          <Meter value={d.level.progress} label={t('level.label', { n: d.level.level })} />
        </section>

        <section className="panel cta-card">
          <span className="glyph" aria-hidden="true">
            Aa
          </span>
          <div className="grow">
            <h3>{d.mastery.dueNow > 0 ? t('today.due') : t('practice.title')}</h3>
            <p>{d.mastery.dueNow > 0 ? `${t('today.dueBody')} · ${t('popup.dueWords', { n: d.mastery.dueNow })}` : t('practice.intro')}</p>
          </div>
          <a className="btn" href="#/practice">
            {d.mastery.dueNow > 0 ? t('today.practiceCta', { n: Math.min(10, d.mastery.dueNow) }) : t('today.practiceCtaNone')}
            <Arrow width={16} height={16} />
          </a>
        </section>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>{t('today.recent')}</h2>
          <a href="#/progress">{t('today.allAchievements')}</a>
        </div>
        <div className="ach-row">
          {[...recent, ...upcoming].map((a) => (
            <AchievementTile key={a.id} a={a} />
          ))}
        </div>
      </section>
    </>
  );
}
