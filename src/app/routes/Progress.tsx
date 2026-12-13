import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { PageProps } from '../App';
import { CEFR_LEVELS, type WordCard } from '@/core/types';
import { addDays, dayKey, parseDayKey } from '@/core/time';
import { formatDate, formatNumber, useT, type MessageKey } from '@/shared/i18n';
import { rpc, type Dashboard } from '@/shared/messages';
import { Meter } from '@/shared/ui/controls';

export function AchievementTile({ a }: { a: Dashboard['achievements'][number] }) {
  const t = useT();
  const got = !!a.unlockedAt;
  return (
    <div className={`ach${got ? ' got' : ''}`}>
      <span className="medal" aria-hidden="true">
        {a.icon}
      </span>
      <div className="txt">
        <b>{t(`ach.${a.id}.name` as MessageKey)}</b>
        <span>{t(`ach.${a.id}.desc` as MessageKey)}</span>
        {got ? (
          <span className="small">{t('progress.unlockedOn', { date: formatDate(t.lang, a.unlockedAt!) })}</span>
        ) : (
          <Meter value={a.progress} tone="ink" label={`${Math.round(a.progress * 100)}%`} />
        )}
      </div>
    </div>
  );
}

const WEEKS = 53;

function Heatmap({ d }: { d: Dashboard }) {
  const t = useT();
  const cells = useMemo(() => {
    const todayKey = dayKey(d.now);
    // Start on the Monday WEEKS-1 weeks ago so columns are whole weeks.
    const dow = (new Date(d.now).getDay() + 6) % 7;
    const start = addDays(todayKey, -dow - (WEEKS - 1) * 7);
    const out: Array<{ key: string; n: number; future: boolean; today: boolean; date: Date }> = [];
    for (let i = 0; i < WEEKS * 7; i++) {
      const key = addDays(start, i);
      out.push({
        key,
        n: d.stats.days[key]?.correct ?? 0,
        future: key > todayKey,
        today: key === todayKey,
        date: parseDayKey(key),
      });
    }
    return out;
  }, [d.now, d.stats.days]);

  const goal = Math.max(1, d.settings.dailyGoal);
  const level = (n: number) => (n === 0 ? '' : n < goal * 0.5 ? 'l1' : n < goal ? 'l2' : n < goal * 2 ? 'l3' : 'l4');

  const months: Array<{ col: number; label: string }> = [];
  for (let w = 0; w < WEEKS; w++) {
    // Label the column holding the 1st of each month (skip a cramped first label).
    const first = cells[w * 7].date;
    const last = cells[w * 7 + 6].date;
    const hasFirst = first.getDate() === 1 || last.getMonth() !== first.getMonth();
    if (!hasFirst || w > WEEKS - 2) continue;
    months.push({ col: w, label: formatDate(t.lang, last, { month: 'short' }) });
  }

  return (
    <div className="panel heat-wrap">
      <div className="heat-scroll" style={{ '--weeks': WEEKS } as CSSProperties}>
        <div className="heat-months" aria-hidden="true">
          {Array.from({ length: WEEKS }, (_, w) => {
            const m = months.find((x) => x.col === w);
            return <span key={w}>{m?.label ?? ''}</span>;
          })}
        </div>
        <div className="heat" role="img" aria-label={t('progress.activityBody')}>
          {cells.map((c) => (
            <i
              key={c.key}
              className={`${level(c.n)}${c.future ? ' future' : ''}${c.today ? ' today' : ''}`}
              title={t('progress.dayTip', { date: formatDate(t.lang, c.date, { weekday: 'short', day: 'numeric', month: 'short' }), n: c.n })}
            />
          ))}
        </div>
      </div>
      <div className="heat-legend" aria-hidden="true">
        {t('progress.less')}
        <i />
        <i className="l1" />
        <i className="l2" />
        <i className="l3" />
        <i className="l4" />
        {t('progress.more')}
      </div>
    </div>
  );
}

export function Progress({ d }: PageProps) {
  const t = useT();
  const [hard, setHard] = useState<Array<{ card: WordCard; misses: number; seen: number }> | null>(null);
  useEffect(() => {
    void rpc('stats.hardest').then(setHard).catch(() => setHard([]));
  }, []);

  const s = d.stats;
  const accuracy = s.answered ? Math.round((s.correct / s.answered) * 100) : 0;
  const sorted = [...d.achievements].sort((a, b) => {
    if (!!a.unlockedAt !== !!b.unlockedAt) return a.unlockedAt ? -1 : 1;
    if (a.unlockedAt && b.unlockedAt) return b.unlockedAt - a.unlockedAt;
    return b.progress - a.progress;
  });
  const unlocked = d.achievements.filter((a) => a.unlockedAt).length;

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('nav.progress')}</span>
          <h1>{t('progress.title')}</h1>
        </div>
      </header>

      <div className="kpis">
        {[
          [formatNumber(t.lang, s.answered), t('progress.answered')],
          [`${accuracy}%`, t('progress.accuracy')],
          [formatNumber(t.lang, s.xp), t('progress.totalXp')],
          [formatNumber(t.lang, s.streak.best), t('progress.bestStreak')],
          [formatNumber(t.lang, s.breaks), t('progress.breaks')],
        ].map(([v, k]) => (
          <div className="panel kpi" key={k}>
            <b className="num">{v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>

      <section className="section">
        <div className="section-head">
          <h2>{t('progress.activity')}</h2>
          <p>{t('progress.activityBody')}</p>
        </div>
        <Heatmap d={d} />
      </section>

      <div className="two-col section">
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="section-head">
            <h2>{t('progress.byLevel')}</h2>
          </div>
          <p className="muted small" style={{ marginTop: -8 }}>
            {t('progress.byLevelBody')}
          </p>
          <div className="panel levels">
            {CEFR_LEVELS.map((l) => {
              const v = d.mastery.byLevel[l];
              const total = Math.max(1, v.total);
              return (
                <div className="level-row" key={l} title={t(`cefr.${l}` as MessageKey)}>
                  <span className="code">{l}</span>
                  <div className="stack" aria-label={`${v.known}/${v.total}`}>
                    <span className="known" style={{ width: `${(v.known / total) * 100}%` }} />
                    <span className="mastered" style={{ width: `${(v.mastered / total) * 100}%` }} />
                  </div>
                  <span className="n num">
                    {v.known}/{v.total}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="section-head">
            <h2>{t('progress.hardest')}</h2>
          </div>
          <p className="muted small" style={{ marginTop: -8 }}>
            {t('progress.hardestBody')}
          </p>
          <div className="panel hard-list">
            {hard === null ? (
              <div className="skeleton" style={{ height: 120, margin: 16 }} />
            ) : hard.length === 0 ? (
              <div className="empty">
                <span className="glyph">✓</span>
                {t('progress.hardestEmpty')}
              </div>
            ) : (
              hard.slice(0, 8).map((h) => (
                <div key={h.card.id}>
                  <b>{h.card.word}</b>
                  <span className="vi">{h.card.vi ?? h.card.def}</span>
                  <span className="tag accent num">{t('progress.misses', { n: h.misses })}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>{t('progress.achievements')}</h2>
          <p className="num">
            {unlocked}/{d.achievements.length}
          </p>
        </div>
        <div className="ach-row">
          {sorted.map((a) => (
            <AchievementTile key={a.id} a={a} />
          ))}
        </div>
      </section>
    </>
  );
}
