import { useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import type { PageProps } from '../App';
import { LIMITS, SITE_PRESETS, type Settings } from '@/core/settings';
import { normalizeDomain, originPatterns } from '@/core/sites';
import { CEFR_LEVELS, QUESTION_KINDS, TOPICS, type Cefr, type Topic } from '@/core/types';
import { useT, type MessageKey } from '@/shared/i18n';
import { rpc } from '@/shared/messages';
import { Chips, Dialog, Segmented, Stepper, Switch, toast } from '@/shared/ui/controls';
import { requestSiteAccess } from '@/shared/ui/hooks';
import { Check, Cross } from '@/shared/ui/icons';

export function Row({ label, help, children, stack }: { label: ReactNode; help?: ReactNode; children: ReactNode; stack?: boolean }) {
  return (
    <div className={`setting${stack ? ' stack' : ''}`}>
      <div>
        <div className="label">{label}</div>
        {help && <div className="help">{help}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

export function LevelCards({ value, onChange }: { value: Cefr[]; onChange: (v: Cefr[]) => void }) {
  const t = useT();
  return (
    <div className="level-cards" role="group" aria-label={t('settings.levels')}>
      {CEFR_LEVELS.map((l) => {
        const on = value.includes(l);
        return (
          <button
            key={l}
            type="button"
            className="level-card"
            aria-pressed={on}
            onClick={() => {
              const next = on ? value.filter((x) => x !== l) : [...value, l];
              if (next.length) onChange(CEFR_LEVELS.filter((x) => next.includes(x)));
            }}
          >
            <Check className="tick" />
            <span className="code">{l}</span>
            <b>{t(`cefr.${l}` as MessageKey)}</b>
            <span>{t(`cefr.${l}.body` as MessageKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SiteEditor({
  sites,
  missing,
  onChange,
  askAccess,
}: {
  sites: string[];
  missing: string[];
  onChange: (next: string[]) => void;
  askAccess: boolean;
}) {
  const t = useT();
  const [input, setInput] = useState('');
  const [err, setErr] = useState(false);

  const add = async (raw: string[]) => {
    const domains = raw.map(normalizeDomain).filter((x): x is string => !!x);
    if (!domains.length) {
      setErr(true);
      return;
    }
    const fresh = domains.filter((x) => !sites.includes(x));
    setErr(false);
    setInput('');
    if (!fresh.length) return;
    // Ask while we still have the click's user gesture.
    if (askAccess) await requestSiteAccess(fresh);
    onChange([...sites, ...fresh]);
  };

  const remove = (domain: string) => {
    onChange(sites.filter((x) => x !== domain));
    if (askAccess) void browser.permissions.remove({ origins: originPatterns(domain) }).catch(() => undefined);
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="site-list">
        {sites.map((s) => {
          const miss = askAccess && missing.includes(s);
          return (
            <span key={s} className={`site${miss ? ' missing' : ''}`}>
              {s}
              {miss && (
                <button type="button" className="warn" style={{ width: 'auto', padding: '0 6px' }} onClick={() => void requestSiteAccess([s]).then(() => onChange([...sites]))}>
                  {t('settings.needsAccess')}
                </button>
              )}
              <button type="button" onClick={() => remove(s)} aria-label={`${t('common.delete')} ${s}`}>
                <Cross width={13} height={13} />
              </button>
            </span>
          );
        })}
      </div>
      <form
        className="add-site"
        onSubmit={(e) => {
          e.preventDefault();
          void add([input]);
        }}
      >
        <input
          className="input"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setErr(false);
          }}
          placeholder={t('settings.addSite')}
          aria-invalid={err}
          aria-label={t('settings.addSite')}
          autoCapitalize="off"
          spellCheck={false}
        />
        <button className="btn btn-primary" type="submit" disabled={!input.trim()}>
          {t('settings.addSiteButton')}
        </button>
      </form>
      {err && <span className="help danger">{t('settings.badSite')}</span>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="muted small">{t('settings.presets')}:</span>
        {Object.entries(SITE_PRESETS).map(([k, list]) => (
          <button key={k} type="button" className="chip-btn" onClick={() => void add(list)}>
            + {t(`settings.preset.${k}` as MessageKey)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SettingsPage({ d, reload }: PageProps) {
  const t = useT();
  const [s, setS] = useState<Settings>(d.settings);
  const [resetOpen, setResetOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setS(d.settings), [d.settings]);

  const update = async (patch: Partial<Settings>) => {
    setS((x) => ({ ...x, ...patch }));
    try {
      await rpc('settings.update', patch);
      await reload();
    } catch (e) {
      setS(d.settings);
      toast(e instanceof Error && e.message === 'locked-during-break' ? t('common.lockedDuringBreak') : t('common.error'));
    }
  };

  const setMode = async (mode: Settings['siteMode']) => {
    if (mode === 'everywhere' && !(await requestSiteAccess('*'))) {
      toast(t('welcome.accessDenied'));
      return;
    }
    if (mode === 'list') await requestSiteAccess(s.blockList);
    await update({ siteMode: mode });
  };

  const exportData = async () => {
    const json = await rpc('data.export');
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `vocabbreak-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const importData = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const r = await rpc('data.import', text);
    toast(r.ok ? t('settings.importDone') : t('settings.importFailed'));
    if (fileRef.current) fileRef.current.value = '';
    await reload();
  };

  const locked = d.breakActive;
  const stepInterval = (v: number, dir: 1 | -1) => {
    const steps = [5, 10, 15, 20, 25, 30, 40, 45, 60, 90, 120, 180];
    if (dir > 0) return steps.find((x) => x > v) ?? v;
    return [...steps].reverse().find((x) => x < v) ?? v;
  };

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('nav.settings')}</span>
          <h1>{t('settings.title')}</h1>
          {locked && <p>{t('common.lockedDuringBreak')}</p>}
        </div>
      </header>

      <section className="section" style={{ marginTop: 0 }}>
        <h2>{t('settings.learning')}</h2>
        <div className="panel settings-group">
          <Row label={t('settings.levels')} help={t('settings.levelsBody')} stack>
            <LevelCards value={s.levels} onChange={(levels) => update({ levels })} />
          </Row>
          <Row label={t('settings.topics')} help={t('settings.topicsBody')} stack>
            <Chips<Topic>
              values={s.topics}
              label={t('settings.topics')}
              options={TOPICS.map((tp) => ({ value: tp, label: t(`topic.${tp}` as MessageKey) }))}
              onToggle={(tp) => update({ topics: s.topics.includes(tp) ? s.topics.filter((x) => x !== tp) : [...s.topics, tp] })}
            />
          </Row>
          <Row label={t('settings.meaningLang')}>
            <Segmented
              value={s.meaningLanguage}
              label={t('settings.meaningLang')}
              onChange={(meaningLanguage) => update({ meaningLanguage })}
              options={(['en', 'vi', 'both'] as const).map((v) => ({ value: v, label: t(`settings.meaning.${v}`) }))}
            />
          </Row>
          <Row label={t('settings.kinds')} help={t('settings.kindsBody')} stack>
            <Chips
              values={QUESTION_KINDS.filter((k) => s.kinds[k])}
              label={t('settings.kinds')}
              options={QUESTION_KINDS.map((k) => ({ value: k, label: t(`kind.${k}` as MessageKey) }))}
              onToggle={(k) => {
                const kinds = { ...s.kinds, [k]: !s.kinds[k] };
                if (Object.values(kinds).some(Boolean)) void update({ kinds });
              }}
            />
          </Row>
          <Row label={t('settings.newPerDay')}>
            <Stepper value={s.newPerDay} min={LIMITS.newPerDay[0]} max={LIMITS.newPerDay[1]} step={5} onChange={(newPerDay) => update({ newPerDay })} label={t('settings.newPerDay')} />
          </Row>
          <Row label={t('settings.dailyGoal')}>
            <Stepper value={s.dailyGoal} min={LIMITS.dailyGoal[0]} max={LIMITS.dailyGoal[1]} step={1} onChange={(dailyGoal) => update({ dailyGoal })} label={t('settings.dailyGoal')} />
          </Row>
        </div>
      </section>

      <section className="section">
        <h2>{t('settings.breaks')}</h2>
        <div className="panel settings-group">
          <Row label={t('settings.interval')}>
            <Stepper
              value={s.intervalMinutes}
              min={LIMITS.intervalMinutes[0]}
              max={LIMITS.intervalMinutes[1]}
              step={stepInterval}
              format={(v) => t('common.minutes', { n: v })}
              onChange={(intervalMinutes) => update({ intervalMinutes })}
              label={t('settings.interval')}
              disabled={locked}
            />
          </Row>
          <Row label={t('settings.questionsPerBreak')}>
            <Stepper
              value={s.questionsPerBreak}
              min={LIMITS.questionsPerBreak[0]}
              max={LIMITS.questionsPerBreak[1]}
              onChange={(questionsPerBreak) => update({ questionsPerBreak })}
              label={t('settings.questionsPerBreak')}
              disabled={locked}
            />
          </Row>
          <Row label={t('settings.penalty')}>
            <Stepper
              value={s.penaltySeconds}
              min={LIMITS.penaltySeconds[0]}
              max={LIMITS.penaltySeconds[1]}
              step={(v, dir) => v + dir * (v >= 30 ? 10 : v >= 10 ? 5 : 1)}
              format={(v) => t('common.seconds', { n: v })}
              onChange={(penaltySeconds) => update({ penaltySeconds })}
              label={t('settings.penalty')}
              disabled={locked}
            />
          </Row>
          <Row label={t('settings.skips')}>
            <Stepper
              value={s.skipsPerDay}
              min={LIMITS.skipsPerDay[0]}
              max={LIMITS.skipsPerDay[1]}
              onChange={(skipsPerDay) => update({ skipsPerDay })}
              label={t('settings.skips')}
              disabled={locked || s.strictMode}
            />
          </Row>
          <Row label={t('settings.strict')} help={t('settings.strictBody')}>
            <Switch checked={s.strictMode} onChange={(strictMode) => update({ strictMode })} label={t('settings.strict')} disabled={locked} />
          </Row>
        </div>
      </section>

      <section className="section">
        <h2>{t('settings.sites')}</h2>
        <div className="panel settings-group">
          <Row label={t('settings.siteMode')} stack>
            <div className="mode-cards">
              {(['list', 'everywhere'] as const).map((m) => (
                <button key={m} type="button" className="mode-card" aria-pressed={s.siteMode === m} onClick={() => setMode(m)} disabled={locked}>
                  <b>{t(`settings.siteMode.${m}`)}</b>
                  <span>{t(`settings.siteMode.${m}Body`)}</span>
                </button>
              ))}
            </div>
          </Row>
          {s.siteMode === 'list' ? (
            <Row label={t('settings.blockList')} stack>
              <SiteEditor sites={s.blockList} missing={d.missingSites} askAccess onChange={(blockList) => update({ blockList })} />
            </Row>
          ) : (
            <Row label={t('settings.allowList')} stack>
              <SiteEditor sites={s.allowList} missing={[]} askAccess={false} onChange={(allowList) => update({ allowList })} />
            </Row>
          )}
        </div>
      </section>

      <section className="section">
        <h2>{t('settings.display')}</h2>
        <div className="panel settings-group">
          <Row label={t('settings.uiLanguage')}>
            <Segmented
              value={s.uiLanguage}
              label={t('settings.uiLanguage')}
              onChange={(uiLanguage) => update({ uiLanguage })}
              options={[
                { value: 'en', label: 'English' },
                { value: 'vi', label: 'Tiếng Việt' },
              ]}
            />
          </Row>
          <Row label={t('settings.autoSpeak')}>
            <Switch checked={s.autoSpeak} onChange={(autoSpeak) => update({ autoSpeak })} label={t('settings.autoSpeak')} />
          </Row>
          <Row label={t('settings.accent')}>
            <Segmented
              value={s.accent}
              label={t('settings.accent')}
              onChange={(accent) => update({ accent })}
              options={[
                { value: 'en-US', label: t('settings.accent.us') },
                { value: 'en-GB', label: t('settings.accent.gb') },
              ]}
            />
          </Row>
          <Row label={t('settings.sound')}>
            <Switch checked={s.sound} onChange={(sound) => update({ sound })} label={t('settings.sound')} />
          </Row>
          <Row label={t('settings.theme')}>
            <Segmented
              value={s.theme}
              label={t('settings.theme')}
              onChange={(theme) => update({ theme })}
              options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`settings.theme.${v}`) }))}
            />
          </Row>
          <Row label={t('settings.motion')}>
            <Segmented
              value={s.motion}
              label={t('settings.motion')}
              onChange={(motion) => update({ motion })}
              options={(['system', 'reduce', 'full'] as const).map((v) => ({ value: v, label: t(`settings.motion.${v}`) }))}
            />
          </Row>
        </div>
      </section>

      <section className="section">
        <h2>{t('settings.data')}</h2>
        <div className="panel settings-group">
          <Row label={t('settings.export')} help={t('settings.exportBody')}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={exportData}>
                {t('settings.export')}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                {t('settings.import')}
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void importData(e.target.files?.[0])} />
            </div>
          </Row>
          <Row label={<span className="danger">{t('settings.reset')}</span>} help={t('settings.resetBody')}>
            <button className="btn btn-ghost btn-sm danger" onClick={() => setResetOpen(true)} disabled={locked}>
              {t('settings.reset')}
            </button>
          </Row>
        </div>
      </section>

      {resetOpen && <ResetDialog onClose={() => setResetOpen(false)} onDone={reload} />}
    </>
  );
}

function ResetDialog({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = text.trim().toUpperCase() === 'RESET';
  return (
    <Dialog
      title={t('settings.reset')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-accent"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              await rpc('data.reset');
              toast(t('settings.resetDone'));
              onClose();
              await onDone();
            }}
          >
            {t('settings.reset')}
          </button>
        </>
      }
    >
      <p className="muted">{t('settings.resetBody')}</p>
      <label className="field">
        <span className="label">{t('settings.resetConfirm')}</span>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      </label>
    </Dialog>
  );
}
