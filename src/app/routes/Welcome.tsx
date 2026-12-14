import { useState } from 'react';
import type { PageProps } from '../App';
import { navigate } from '../router';
import type { Settings } from '@/core/settings';
import { useT } from '@/shared/i18n';
import { rpc, type BreakView } from '@/shared/messages';
import { Segmented, Stepper, Switch } from '@/shared/ui/controls';
import { requestSiteAccess, focusOnMount } from '@/shared/ui/hooks';
import { Arrow, Check, Mark } from '@/shared/ui/icons';
import { Quiz } from '@/shared/ui/Quiz';
import { LevelCards, SiteEditor } from './Settings';

const STEPS = ['hello', 'language', 'level', 'sites', 'rhythm', 'access', 'done'] as const;
type Step = (typeof STEPS)[number];

function sampleView(s: Settings, lang: 'en' | 'vi'): BreakView {
  const vi = s.meaningLanguage !== 'en';
  const en = s.meaningLanguage !== 'vi';
  const g = (enText: string, viText: string) => ({ ...(en ? { en: enText } : {}), ...(vi ? { vi: viText } : {}) });
  return {
    id: 'sample',
    mode: 'scheduled',
    phase: 'question',
    required: 2,
    correct: 0,
    mistakes: 0,
    question: {
      id: 'sample-q',
      kind: 'meaning',
      cefr: 'B1',
      pos: 'adjective',
      word: 'curious',
      ipa: '/ˈkjʊə.ri.əs/',
      choices: [
        { id: 'a', gloss: g('wanting to know or learn about something', 'tò mò') },
        { id: 'b', gloss: g('feeling tired and wanting to rest', 'mệt mỏi') },
        { id: 'c', gloss: g('not interested in anything', 'thờ ơ') },
        { id: 'd', gloss: g('afraid of what might happen', 'lo sợ') },
      ],
    },
    result: null,
    answered: null,
    penaltyUntil: 0,
    skipsLeft: 2,
    strict: false,
    summary: null,
    prefs: {
      uiLanguage: lang,
      meaningLanguage: s.meaningLanguage,
      autoSpeak: false,
      accent: s.accent,
      sound: false,
      theme: 'light',
      motion: s.motion,
    },
    now: Date.now(),
  };
}

export function Welcome({ d, reload }: PageProps) {
  const t = useT();
  const [step, setStep] = useState<Step>(d.settings.onboarded ? 'done' : 'hello');
  const [s, setS] = useState<Settings>(d.settings);
  const [access, setAccess] = useState<'idle' | 'granted' | 'denied'>(d.missingSites.length ? 'idle' : 'granted');
  const [busy, setBusy] = useState(false);
  const i = STEPS.indexOf(step);

  const patch = async (p: Partial<Settings>) => {
    setS((x) => ({ ...x, ...p }));
    await rpc('settings.update', p).catch(() => undefined);
    if ('uiLanguage' in p) await reload();
  };

  const next = () => setStep(STEPS[Math.min(STEPS.length - 1, i + 1)]);
  const back = () => setStep(STEPS[Math.max(0, i - 1)]);

  const allow = async () => {
    setBusy(true);
    const ok = await requestSiteAccess(s.siteMode === 'everywhere' ? '*' : s.blockList);
    setAccess(ok ? 'granted' : 'denied');
    setBusy(false);
  };

  const finish = async () => {
    setBusy(true);
    await rpc('settings.update', { ...s, onboarded: true }).catch(() => undefined);
    await reload();
    setBusy(false);
    setStep('done');
  };

  let body;
  switch (step) {
    case 'hello':
      body = (
        <>
          <h1>{t('welcome.hello')}</h1>
          <p className="lead">{t('welcome.helloBody')}</p>
          <div className="nav">
            <button className="btn btn-primary" onClick={next} ref={focusOnMount}>
              {t('welcome.start')} <Arrow width={16} height={16} />
            </button>
          </div>
        </>
      );
      break;
    case 'language':
      body = (
        <>
          <h1>{t('welcome.language')}</h1>
          <p className="lead">{t('welcome.languageBody')}</p>
          <div className="choice-row">
            <span className="label">{t('settings.uiLanguage')}</span>
            <Segmented
              value={s.uiLanguage}
              label={t('settings.uiLanguage')}
              onChange={(uiLanguage) => void patch({ uiLanguage })}
              options={[
                { value: 'en', label: 'English' },
                { value: 'vi', label: 'Tiếng Việt' },
              ]}
            />
          </div>
          <div className="choice-row">
            <span className="label">{t('settings.meaningLang')}</span>
            <Segmented
              value={s.meaningLanguage}
              label={t('settings.meaningLang')}
              onChange={(meaningLanguage) => void patch({ meaningLanguage })}
              options={(['en', 'vi', 'both'] as const).map((v) => ({ value: v, label: t(`settings.meaning.${v}`) }))}
            />
          </div>
        </>
      );
      break;
    case 'level':
      body = (
        <>
          <h1>{t('welcome.level')}</h1>
          <p className="lead">{t('welcome.levelBody')}</p>
          <LevelCards value={s.levels} onChange={(levels) => void patch({ levels })} />
        </>
      );
      break;
    case 'sites':
      body = (
        <>
          <h1>{t('welcome.sites')}</h1>
          <p className="lead">{t('welcome.sitesBody')}</p>
          <SiteEditor sites={s.blockList} missing={[]} askAccess={false} onChange={(blockList) => void patch({ blockList, siteMode: 'list' })} />
        </>
      );
      break;
    case 'rhythm':
      body = (
        <>
          <h1>{t('welcome.rhythm')}</h1>
          <p className="lead">{t('welcome.rhythmBody')}</p>
          <div className="choice-row">
            <span className="label">{t('settings.interval')}</span>
            <Segmented
              value={s.intervalMinutes}
              label={t('settings.interval')}
              onChange={(intervalMinutes) => void patch({ intervalMinutes })}
              options={[10, 15, 25, 40, 60].map((n) => ({ value: n, label: t('common.minutes', { n }) }))}
            />
          </div>
          <div className="choice-row">
            <span className="label">{t('settings.questionsPerBreak')}</span>
            <Stepper value={s.questionsPerBreak} min={1} max={5} onChange={(questionsPerBreak) => void patch({ questionsPerBreak })} label={t('settings.questionsPerBreak')} />
          </div>
          <div className="choice-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Switch checked={s.strictMode} onChange={(strictMode) => void patch({ strictMode })} label={t('settings.strict')} />
              <div>
                <div style={{ fontWeight: 600 }}>{t('settings.strict')}</div>
                <div className="muted small">{t('settings.strictBody')}</div>
              </div>
            </div>
          </div>
        </>
      );
      break;
    case 'access':
      body = (
        <>
          <h1>{t('welcome.access')}</h1>
          <p className="lead">{t('welcome.accessBody')}</p>
          <div className="site-list">
            {s.blockList.map((x) => (
              <span key={x} className="site" style={{ paddingRight: 12 }}>
                {x}
              </span>
            ))}
          </div>
          {access === 'granted' ? (
            <span className="granted">
              <Check width={20} height={20} /> {t('welcome.accessGranted')}
            </span>
          ) : (
            <div>
              <button className="btn btn-primary" onClick={allow} disabled={busy || !s.blockList.length}>
                {t('common.allow')}
              </button>
            </div>
          )}
          {access === 'denied' && <p className="muted">{t('welcome.accessDenied')}</p>}
        </>
      );
      break;
    case 'done':
      body = (
        <>
          <h1>{t('welcome.done')}</h1>
          <p className="lead">{t('welcome.doneBody', { n: s.intervalMinutes })}</p>
          <div className="nav">
            <button className="btn btn-primary" onClick={() => navigate('practice')} ref={focusOnMount}>
              {t('welcome.tryPractice')}
            </button>
            <button className="btn btn-ghost" onClick={() => navigate('today')}>
              {t('welcome.finish')}
            </button>
          </div>
          <p className="muted small">{t('welcome.signInLater')}</p>
        </>
      );
      break;
  }

  const showNav = step !== 'hello' && step !== 'done';
  const canNext = step !== 'sites' || s.blockList.length > 0;

  return (
    <div className="welcome">
      <aside className="welcome-art" aria-hidden="true">
        <span className="brand">
          <Mark className="brand-mark" />
          <span className="display">VocabBreak</span>
        </span>
        <span className="big-letter">a</span>
        <div className="sample">
          <Quiz view={sampleView(s, t.lang)} busy variant="page" onAnswer={() => undefined} onNext={() => undefined} />
        </div>
        <p className="quote">{t('tagline')}</p>
      </aside>
      <main className="welcome-pane">
        <div className="step-dots" aria-label={t('welcome.step', { n: i + 1, total: STEPS.length })}>
          {STEPS.map((x, k) => (
            <i key={x} className={k <= i ? 'on' : ''} />
          ))}
        </div>
        <div className="step" key={step}>
          {body}
          {showNav && (
            <div className="nav">
              <button className="btn btn-quiet" onClick={back}>
                {t('common.back')}
              </button>
              <span className="spacer" />
              {step === 'access' ? (
                <button className={`btn ${access === 'granted' ? 'btn-primary' : 'btn-ghost'}`} onClick={finish} disabled={busy}>
                  {t('common.continue')} <Arrow width={16} height={16} />
                </button>
              ) : (
                <button className="btn btn-primary" onClick={next} disabled={!canNext}>
                  {t('common.continue')} <Arrow width={16} height={16} />
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
