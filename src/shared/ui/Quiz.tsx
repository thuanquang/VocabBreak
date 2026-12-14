import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { AnswerInput, Gloss, Question } from '@/core/types';
import type { BreakView } from '@/shared/messages';
import { pickLine, useT, type MessageKey } from '@/shared/i18n';
import { speak, speechAvailable } from '@/shared/speech';
import { playCorrect, playDone, playWrong } from '@/shared/sound';
import { Check, Lock, Mark, Play, Seal, Speaker } from './icons';

export interface QuizProps {
  view: BreakView;
  busy: boolean;
  variant: 'overlay' | 'page';
  onAnswer: (input: AnswerInput) => void;
  onNext: () => void;
  onSkip?: () => void;
  /** Close after "done" (overlay) or end the practice session (page). */
  onExit?: () => void;
  onAgain?: () => void;
}

const TYPING = new Set<Question['kind']>(['cloze-type', 'spell']);

function useNow(active: boolean, every = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [active, every]);
  return now;
}

export function useResolvedTheme(pref: BreakView['prefs']['theme']): 'light' | 'dark' {
  const [dark, setDark] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  if (pref === 'light' || pref === 'dark') return pref;
  return dark ? 'dark' : 'light';
}

function GlossLines({ gloss }: { gloss: Gloss }) {
  return (
    <>
      {gloss.vi && <span className="g-vi">{gloss.vi}</span>}
      {gloss.en && <span className={`g-en${gloss.vi ? '' : ' solo'}`}>{gloss.en}</span>}
    </>
  );
}

function SpeakButton({ text, accent, label }: { text: string; accent: BreakView['prefs']['accent']; label: string }) {
  if (!speechAvailable()) return null;
  return (
    <button type="button" className="speak" onClick={() => void speak(text, accent)} aria-label={label} title={label}>
      <Speaker />
    </button>
  );
}

/** Example sentence with the headword (or its inflection) highlighted. */
function Example({ text, word }: { text: string; word: string }) {
  const parts = useMemo(() => {
    const first = word.toLowerCase().split(' ')[0];
    const stem = first.slice(0, Math.max(3, first.length - 2)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = text.match(new RegExp(`\\b(${stem}[\\w'-]*)`, 'i'));
    if (!m || m.index === undefined) return [text];
    return [text.slice(0, m.index), <mark key="m">{m[1]}</mark>, text.slice(m.index + m[1].length)];
  }, [text, word]);
  return <>{parts}</>;
}

function Sense({ gloss, compact }: { gloss: Gloss; compact?: boolean }) {
  return (
    <div className={`sense${compact ? ' compact' : ''}`}>
      {!compact && <span className="n">1</span>}
      {gloss.en && <span className="en">{gloss.en}</span>}
      {gloss.vi && <span className={`vi${gloss.en ? '' : ' only'}`}>{gloss.vi}</span>}
    </div>
  );
}

function Choices({
  q,
  busy,
  onPick,
  feedback,
}: {
  q: Question;
  busy: boolean;
  onPick?: (id: string) => void;
  feedback?: { right?: string; picked?: string };
}) {
  if (!q.choices) return null;
  const words = q.kind === 'reverse' || q.kind === 'cloze-choice';
  return (
    <ol className={`choices${words ? ' words' : ''}`}>
      {q.choices.map((c, i) => {
        let cls = 'choice';
        if (feedback) {
          if (c.id === feedback.right) cls += ' right';
          else if (c.id === feedback.picked) cls += ' picked-wrong';
          else cls += ' dim';
        }
        return (
          <li key={c.id}>
            <button
              type="button"
              className={cls}
              onClick={onPick ? () => onPick(c.id) : undefined}
              disabled={busy || !!feedback}
              aria-pressed={feedback ? c.id === feedback.picked : undefined}
            >
              <span className="kbd">{i + 1}</span>
              <span className="txt">{c.text ? <span className="w">{c.text}</span> : c.gloss ? <GlossLines gloss={c.gloss} /> : null}</span>
              {feedback && c.id === feedback.right && <Check className="tick" />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function Quiz({ view, busy, variant, onAnswer, onNext, onSkip, onExit, onAgain }: QuizProps) {
  const t = useT();
  const q = view.question;
  const result = view.result;
  const prefs = view.prefs;
  const [typed, setTyped] = useState('');
  const [playing, setPlaying] = useState(false);
  const startedAt = useRef(Date.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const soundedFor = useRef<string | null>(null);
  const doneAt = useRef(0);

  const penaltyActive = view.phase === 'penalty';
  const now = useNow(penaltyActive || view.phase === 'done');
  const penaltyLeft = Math.max(0, Math.ceil((view.penaltyUntil - now) / 1000));
  const penaltyOver = penaltyActive && penaltyLeft <= 0;
  const canContinue = (view.phase === 'feedback' || penaltyOver) && !busy;

  // A new question: reset, start the clock, speak if this kind needs audio.
  useEffect(() => {
    if (!q) return;
    setTyped('');
    startedAt.current = Date.now();
    const say = q.speak ?? (prefs.autoSpeak && q.kind === 'meaning' ? q.word : undefined);
    if (say) {
      setPlaying(true);
      void speak(say, prefs.accent).finally(() => setPlaying(false));
    }
    requestAnimationFrame(() => {
      // Typing questions focus the field; choice questions focus the card itself so no
      // option looks pre-selected (number keys and Tab still work from there).
      if (TYPING.has(q.kind)) inputRef.current?.focus({ preventScroll: true });
      else rootRef.current?.querySelector<HTMLElement>('.card')?.focus({ preventScroll: true });
    });
    // Only when the question changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.id]);

  // A result arrived: one sound, then focus "continue".
  useEffect(() => {
    if (!result || view.phase === 'question' || view.phase === 'done') return;
    const key = `${view.id}:${view.answered?.question.id}`;
    if (soundedFor.current === key) return;
    soundedFor.current = key;
    if (prefs.sound) (result.correct ? playCorrect : playWrong)();
    if (prefs.autoSpeak) void speak(result.card.word, prefs.accent);
    requestAnimationFrame(() => (nextRef.current && !nextRef.current.disabled ? nextRef.current : rootRef.current?.querySelector<HTMLElement>('.card'))?.focus());
  }, [result, view.phase, view.id, view.answered, prefs.sound, prefs.autoSpeak, prefs.accent]);

  useEffect(() => {
    if (penaltyOver) nextRef.current?.focus();
  }, [penaltyOver]);

  useEffect(() => {
    if (view.phase !== 'done') return;
    doneAt.current = Date.now();
    if (prefs.sound) playDone();
    requestAnimationFrame(() => nextRef.current?.focus());
  }, [view.phase, prefs.sound]);

  // The overlay closes itself a few seconds after "done".
  const closeIn = view.phase === 'done' && doneAt.current ? Math.max(0, Math.ceil((doneAt.current + 6000 - now) / 1000)) : 6;
  useEffect(() => {
    if (variant === 'overlay' && view.phase === 'done' && doneAt.current && closeIn <= 0) onExit?.();
  }, [variant, view.phase, closeIn, onExit]);

  const submitChoice = useCallback(
    (choiceId: string) => {
      if (!q || busy || view.phase !== 'question') return;
      onAnswer({ questionId: q.id, choiceId, elapsedMs: Date.now() - startedAt.current });
    },
    [q, busy, view.phase, onAnswer],
  );

  const submitTyped = useCallback(() => {
    if (!q || busy || view.phase !== 'question' || !typed.trim()) return;
    onAnswer({ questionId: q.id, text: typed, elapsedMs: Date.now() - startedAt.current });
  }, [q, busy, view.phase, typed, onAnswer]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keystrokes stay inside the card; the page underneath never sees them.
    e.stopPropagation();
    if (view.phase === 'question' && q?.choices && !TYPING.has(q.kind)) {
      const n = Number(e.key);
      if (n >= 1 && n <= q.choices.length) {
        e.preventDefault();
        submitChoice(q.choices[n - 1].id);
      }
    }
    if (e.key === 'Enter' && canContinue && (e.target as HTMLElement).tagName !== 'BUTTON') {
      e.preventDefault();
      onNext();
    }
  };

  const theme = useResolvedTheme(prefs.theme);
  const shownQuestion = q ?? view.answered?.question ?? null;
  const letter = view.phase !== 'question' && result ? result.card.word[0] : q?.kind === 'meaning' && q.word ? q.word[0] : '';

  let body: ReactNode;
  if (view.phase === 'done' && view.summary) {
    body = <Done view={view} />;
  } else if (q && view.phase === 'question') {
    body = (
      <QuestionBody
        q={q}
        typed={typed}
        setTyped={setTyped}
        inputRef={inputRef}
        submitChoice={submitChoice}
        submitTyped={submitTyped}
        busy={busy}
        playing={playing}
        setPlaying={setPlaying}
        prefs={prefs}
      />
    );
  } else if (result) {
    const answered = view.answered;
    const line = result.correct
      ? result.almost
        ? t('fb.almost')
        : pickLine(t.lang, 'fb.correctLines', view.correct * 7 + result.card.word.length)
      : t('fb.wrong');
    body = (
      <>
        <div className={`verdict ${result.correct ? (result.almost ? 'almost' : 'ok') : 'no'}`} role="status" aria-live="polite">
          <span className="label">{line}</span>
          {result.xp > 0 && <span className="pill xp">+{result.xp} XP</span>}
          {result.correct && result.combo >= 3 && <span className="pill combo">{t('fb.combo', { n: result.combo })}</span>}
        </div>
        {answered?.question.choices && !TYPING.has(answered.question.kind) ? (
          !result.correct && (
            <Choices q={answered.question} busy feedback={{ right: result.expectedChoiceId, picked: answered.choiceId }} />
          )
        ) : (
          (!result.correct || result.almost) && (
            <div className="expected">
              {t('fb.answerWas')} <b>{result.expected}</b>
              {answered?.text && !result.correct && (
                <>
                  {' '}
                  · <s>{answered.text}</s>
                </>
              )}
            </div>
          )
        )}
        <Entry view={view} />
      </>
    );
  } else {
    body = <p className="prompt">{t('break.loadError')}</p>;
  }

  const penaltyMs = Math.max(0, view.penaltyUntil - view.now);
  const cefr = shownQuestion?.cefr ?? result?.card.cefr;

  return (
    <div
      ref={rootRef}
      className="vb vb-quiz"
      data-theme={theme}
      data-motion={prefs.motion}
      onKeyDown={onKeyDown}
      role={variant === 'overlay' ? 'dialog' : undefined}
      aria-modal={variant === 'overlay' ? true : undefined}
      aria-labelledby="vb-title"
    >
      <article className="card" data-letter={letter} tabIndex={-1}>
        <header className="head">
          <Mark className="mark" />
          <span className="eyebrow" id="vb-title">
            {view.mode === 'practice' ? t('break.practice') : t('break.title')}
          </span>
          <span className="spacer" />
          {view.phase !== 'done' && (
            <>
              <span className="dots" role="img" aria-label={t('break.progress', { done: view.correct, total: view.required })}>
                {Array.from({ length: view.required }, (_, i) => (
                  <span key={i} className={`dot${i < view.correct ? ' is-done' : i === view.correct ? ' is-now' : ''}`} />
                ))}
              </span>
              {cefr && <span className="chip">{cefr}</span>}
            </>
          )}
        </header>
        {penaltyActive && !penaltyOver && (
          <div className="penalty-line" aria-hidden="true">
            <span key={view.penaltyUntil} style={{ animationDuration: `${penaltyMs}ms` }} />
          </div>
        )}
        <section className="body">{body}</section>
        <footer className="foot">
          <div className="left">
            {view.phase === 'question' && q && !TYPING.has(q.kind) && q.choices && (
              <span>
                <span className="kbd">1</span>–<span className="kbd">{q.choices.length}</span> {t('q.keys')}
              </span>
            )}
            {view.phase === 'question' && q && TYPING.has(q.kind) && (
              <span>
                <span className="kbd">Enter</span> {t('q.enter')}
              </span>
            )}
            {penaltyActive && !penaltyOver && <span className="penalty-note">{t('fb.penalty', { s: penaltyLeft })}</span>}
            {view.phase === 'done' && variant === 'overlay' && <span>{t('break.closingIn', { s: closeIn })}</span>}
            {view.mode === 'scheduled' && view.phase !== 'done' && view.strict && (
              <span className="strict">
                <Lock width={14} height={14} /> {t('break.strict')}
              </span>
            )}
          </div>
          {view.mode === 'scheduled' && view.phase === 'question' && !view.strict && onSkip && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={onSkip}
              disabled={busy || view.skipsLeft <= 0}
              title={view.skipsLeft > 0 ? t('break.skipsLeft', { n: view.skipsLeft }) : t('break.noSkips')}
            >
              {t('break.skip')}
              {view.skipsLeft > 0 && <span className="num">· {view.skipsLeft}</span>}
            </button>
          )}
          {view.mode === 'practice' && view.phase !== 'done' && onExit && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={onExit} disabled={busy}>
              {t('break.endPractice')}
            </button>
          )}
          {view.phase === 'question' && q && TYPING.has(q.kind) && (
            <button type="button" className="btn btn-primary" onClick={submitTyped} disabled={busy || !typed.trim()}>
              {t('q.check')}
            </button>
          )}
          {(view.phase === 'feedback' || view.phase === 'penalty') && (
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={onNext} disabled={!canContinue}>
              {penaltyActive && !penaltyOver ? (
                <span className="countdown">{t('fb.penaltyShort', { s: penaltyLeft })}</span>
              ) : view.correct >= view.required ? (
                t('fb.finish')
              ) : (
                t('fb.next')
              )}
            </button>
          )}
          {view.phase === 'done' && variant === 'page' && onAgain && (
            <button type="button" className="btn btn-ghost" onClick={onAgain}>
              {t('break.practiceAgain')}
            </button>
          )}
          {view.phase === 'done' && (
            <button ref={nextRef} type="button" className="btn btn-primary" onClick={onExit}>
              {variant === 'overlay' ? t('break.backToBrowsing') : t('common.done')}
            </button>
          )}
        </footer>
      </article>
    </div>
  );
}

function QuestionBody({
  q,
  typed,
  setTyped,
  inputRef,
  submitChoice,
  submitTyped,
  busy,
  playing,
  setPlaying,
  prefs,
}: {
  q: Question;
  typed: string;
  setTyped: (s: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  submitChoice: (id: string) => void;
  submitTyped: () => void;
  busy: boolean;
  playing: boolean;
  setPlaying: (b: boolean) => void;
  prefs: BreakView['prefs'];
}) {
  const t = useT();
  const prompt = t(`q.${q.kind}` as MessageKey);
  const replay = () => {
    if (!q.speak) return;
    setPlaying(true);
    void speak(q.speak, prefs.accent).finally(() => setPlaying(false));
  };

  const listen = q.speak && (
    <button type="button" className={`listen${playing ? ' playing' : ''}`} onClick={replay} aria-label={t('q.playAgain')}>
      <span className="disc">
        <Play />
      </span>
      <span>{t('q.playAgain')}</span>
    </button>
  );

  const hint = q.hint && <div className="hint">{t('q.hint', { first: q.hint.first, n: q.hint.length })}</div>;

  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      submitTyped();
    }
  };

  const inputProps = {
    ref: inputRef,
    value: typed,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTyped(e.target.value),
    onKeyDown: onEnter,
    autoComplete: 'off',
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'aria-label': t('q.typeHere'),
    disabled: busy,
    maxLength: 60,
  } as const;

  switch (q.kind) {
    case 'meaning':
      return (
        <>
          <p className="prompt">{prompt}</p>
          <div>
            <h1 className="headword">
              <span className="word">{q.word}</span>
              <span className="pos">{t(`pos.${q.pos}` as MessageKey)}</span>
            </h1>
            <div className="say-row">
              {q.ipa && <span className="ipa">{q.ipa}</span>}
              {q.word && <SpeakButton text={q.word} accent={prefs.accent} label={t('fb.hear')} />}
            </div>
          </div>
          <Choices q={q} busy={busy} onPick={submitChoice} />
        </>
      );
    case 'listen':
      return (
        <>
          <p className="prompt">{prompt}</p>
          {listen}
          <Choices q={q} busy={busy} onPick={submitChoice} />
        </>
      );
    case 'reverse':
      return (
        <>
          <p className="prompt">
            {prompt} <i className="pos-hint">{t(`pos.${q.pos}` as MessageKey)}</i>
          </p>
          {q.gloss && <Sense gloss={q.gloss} />}
          <Choices q={q} busy={busy} onPick={submitChoice} />
        </>
      );
    case 'cloze-choice':
      return (
        <>
          <p className="prompt">{prompt}</p>
          <p className="sentence">
            {q.sentence?.before}
            <span className="blank" aria-label="blank">
              ______
            </span>
            {q.sentence?.after}
          </p>
          <Choices q={q} busy={busy} onPick={submitChoice} />
        </>
      );
    case 'cloze-type':
      return (
        <>
          <p className="prompt">{prompt}</p>
          <p className="sentence">
            {q.sentence?.before}
            <input {...inputProps} className="blank-input" size={Math.max(4, (q.hint?.length ?? 6) + 1)} placeholder={q.hint ? `${q.hint.first}…` : ''} />
            {q.sentence?.after}
          </p>
          {q.gloss && (
            <div className="gloss-hint">
              {q.gloss.vi && <b>{q.gloss.vi}</b>}
              {q.gloss.vi && q.gloss.en && ' — '}
              {q.gloss.en}
            </div>
          )}
          {hint}
        </>
      );
    case 'spell':
      return (
        <>
          <p className="prompt">{prompt}</p>
          <div className="spell-row">
            {listen}
            {q.gloss && <Sense gloss={q.gloss} compact />}
          </div>
          <div className="type-row">
            <input {...inputProps} className="type-field" placeholder={t('q.typeHere')} />
          </div>
          {hint}
        </>
      );
  }
}

function Entry({ view }: { view: BreakView }) {
  const t = useT();
  const r = view.result!;
  const prefs = view.prefs;
  const c = r.card;
  const showVi = prefs.meaningLanguage !== 'en' && !!c.vi;
  const showEn = prefs.meaningLanguage !== 'vi' || !c.vi;
  return (
    <div className={`entry${r.correct ? ' ok' : ''}`}>
      <div className="top">
        <span className="hw">{c.word}</span>
        <span className="pos">{t(`pos.${c.pos}` as MessageKey)}</span>
        {c.ipa && <span className="ipa">{c.ipa}</span>}
        <SpeakButton text={c.word} accent={prefs.accent} label={t('fb.hear')} />
      </div>
      <div className="defs">
        {showVi && <div className="vi">{c.vi}</div>}
        {showEn && <div className="def">{c.def}</div>}
      </div>
      {c.example && (
        <p className="ex">
          <Example text={c.example} word={c.word} />
          {c.exampleVi && prefs.meaningLanguage !== 'en' && <span className="ex-vi">{c.exampleVi}</span>}
        </p>
      )}
    </div>
  );
}

function Done({ view }: { view: BreakView }) {
  const t = useT();
  const s = view.summary!;
  return (
    <div className="done" role="status">
      <Seal className="seal" />
      <h2>{view.mode === 'practice' ? t('break.practiceDone') : t('break.doneTitle')}</h2>
      {view.mode !== 'practice' && <p>{t('break.doneBody')}</p>}
      {s.levelUp && <div className="levelup">{t('break.levelUp', { n: s.levelUp })}</div>}
      <div className="tallies">
        <div className="tally">
          <span className="v">+{s.xp}</span>
          <span className="k">XP</span>
        </div>
        <div className="tally">
          <span className="v">{s.streak}</span>
          <span className="k">{t('break.streakLabel')}</span>
        </div>
        <div className="tally">
          <span className="v">
            {Math.min(s.goal.done, s.goal.target)}/{s.goal.target}
          </span>
          <span className="k">{t('today.goal')}</span>
        </div>
      </div>
      {s.unlocked.length > 0 && (
        <div className="unlocks">
          {s.unlocked.map((id) => (
            <div className="unlock" key={id}>
              <span className="medal">★</span>
              <div>
                <b>{t(`ach.${id}.name` as MessageKey)}</b>
                <span>{t(`ach.${id}.desc` as MessageKey)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
