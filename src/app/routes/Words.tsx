import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { PageProps } from '../App';
import { navigate } from '../router';
import { CEFR_LEVELS, PARTS_OF_SPEECH, TOPICS, type Cefr } from '@/core/types';
import { formatDate, formatNumber, useT, type MessageKey } from '@/shared/i18n';
import { rpc, type LookupResult, type NewWordInput, type WordRow } from '@/shared/messages';
import { speak, speechAvailable } from '@/shared/speech';
import { Dialog, Segmented, toast } from '@/shared/ui/controls';
import { Plus, Search, Speaker } from '@/shared/ui/icons';

type Filter = 'all' | 'mine' | 'unseen' | 'learning' | 'known' | 'mastered';
const PAGE = 60;

function fold(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
}

function plainExample(ex: string): Array<string | { mark: string }> {
  const m = ex.match(/^(.*?)\{\{(.+?)\}\}(.*)$/);
  if (!m) return [ex];
  return [m[1], { mark: m[2] }, m[3]];
}

export function Words({ d, adding }: PageProps & { adding: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<WordRow[] | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [level, setLevel] = useState<Cefr | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<WordRow | null>(null);
  const [confirm, setConfirm] = useState<WordRow | null>(null);
  const [prefill, setPrefill] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows(await rpc('words.list'));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!adding) return;
    void rpc('words.pending').then((w) => setPrefill(w ?? ''));
  }, [adding]);

  const studying = useCallback(
    (w: WordRow) =>
      w.source === 'custom' ||
      (d.settings.levels.includes(w.cefr) && (d.settings.topics.length === 0 || d.settings.topics.includes(w.topic))),
    [d.settings.levels, d.settings.topics],
  );

  const shown = useMemo(() => {
    if (!rows) return [];
    const needle = fold(q.trim());
    const list = rows.filter((w) => {
      if (filter === 'mine' && w.source !== 'custom') return false;
      if (filter !== 'all' && filter !== 'mine' && w.mastery !== filter) return false;
      if (level !== 'all' && w.cefr !== level) return false;
      if (needle && !fold(`${w.word} ${w.vi ?? ''} ${w.def}`).includes(needle)) return false;
      return true;
    });
    // Own words first, then the learner's levels, then alphabetical.
    return list.sort(
      (a, b) =>
        Number(b.source === 'custom') - Number(a.source === 'custom') ||
        Number(studying(b)) - Number(studying(a)) ||
        CEFR_LEVELS.indexOf(a.cefr) - CEFR_LEVELS.indexOf(b.cefr) ||
        a.word.localeCompare(b.word),
    );
  }, [rows, q, filter, level, studying]);

  useEffect(() => setLimit(PAGE), [q, filter, level]);

  const closeForm = () => {
    setEditing(null);
    setPrefill(null);
    if (adding) navigate('words');
  };

  const remove = async (w: WordRow) => {
    setConfirm(null);
    await rpc('words.remove', w.id);
    setOpen(null);
    await load();
  };

  const counts = useMemo(() => {
    const c = { all: 0, mine: 0, unseen: 0, learning: 0, known: 0, mastered: 0 } as Record<Filter, number>;
    for (const w of rows ?? []) {
      c.all++;
      if (w.source === 'custom') c.mine++;
      c[w.mastery]++;
    }
    return c;
  }, [rows]);

  const filters: Filter[] = ['all', 'mine', 'unseen', 'learning', 'known', 'mastered'];
  const filterLabel: Record<Filter, MessageKey> = {
    all: 'words.all',
    mine: 'words.mine',
    unseen: 'words.unseen',
    learning: 'words.learning',
    known: 'words.known',
    mastered: 'words.mastered',
  };

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{rows ? t('words.count', { n: formatNumber(t.lang, rows.length) }) : t('common.loading')}</span>
          <h1>{t('words.title')}</h1>
        </div>
        <button className="btn btn-accent" onClick={() => navigate('words/add')}>
          <Plus width={16} height={16} /> {t('words.add')}
        </button>
      </header>

      <div className="words-bar">
        <label className="search">
          <Search />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('words.search')} aria-label={t('words.search')} />
        </label>
        <select className="select" style={{ width: 150 }} value={level} onChange={(e) => setLevel(e.target.value as Cefr | 'all')} aria-label={t('words.form.level')}>
          <option value="all">{t('words.form.level')}: {t('words.all')}</option>
          {CEFR_LEVELS.map((l) => (
            <option key={l} value={l}>
              {l} · {t(`cefr.${l}` as MessageKey)}
            </option>
          ))}
        </select>
      </div>
      <div style={{ marginBottom: 16 }}>
        <Segmented
          value={filter}
          onChange={setFilter}
          label={t('words.title')}
          options={filters.map((f) => ({
            value: f,
            label: (
              <>
                {t(filterLabel[f])} <span className="muted num">{counts[f]}</span>
              </>
            ),
          }))}
        />
      </div>

      {!rows ? (
        <div className="skeleton" style={{ height: 320 }} />
      ) : shown.length === 0 ? (
        <div className="panel empty">
          <span className="glyph">Aa</span>
          <p>{filter === 'mine' && !q ? t('words.emptyMine') : t('words.empty')}</p>
          {filter === 'mine' && (
            <button className="btn btn-primary" onClick={() => navigate('words/add')}>
              <Plus width={16} height={16} /> {t('words.add')}
            </button>
          )}
        </div>
      ) : (
        <div className="word-list">
          {shown.slice(0, limit).map((w) => (
            <WordItem
              key={w.id}
              w={w}
              open={open === w.id}
              studying={studying(w)}
              accent={d.settings.accent}
              onToggle={() => setOpen(open === w.id ? null : w.id)}
              onEdit={() => setEditing(w)}
              onDelete={() => setConfirm(w)}
              onReset={async () => {
                await rpc('words.reset', w.id);
                toast(t('common.saved'));
                await load();
              }}
            />
          ))}
          {shown.length > limit && (
            <div className="more">
              <button className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + PAGE * 2)}>
                {t('common.next')} · {shown.length - limit}
              </button>
            </div>
          )}
        </div>
      )}

      {(editing || (adding && prefill !== null)) && (
        <WordForm
          initial={editing}
          prefill={prefill ?? ''}
          defaultLevel={d.settings.levels[0] ?? 'B1'}
          onClose={closeForm}
          onSaved={async () => {
            closeForm();
            await load();
            setFilter('mine');
          }}
        />
      )}

      {confirm && (
        <Dialog
          title={t('common.delete')}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirm(null)}>
                {t('common.cancel')}
              </button>
              <button className="btn btn-accent" onClick={() => remove(confirm)}>
                {t('common.delete')}
              </button>
            </>
          }
        >
          <p>{t('words.deleteConfirm', { word: confirm.word })}</p>
        </Dialog>
      )}
    </>
  );
}

function WordItem({
  w,
  open,
  studying,
  accent,
  onToggle,
  onEdit,
  onDelete,
  onReset,
}: {
  w: WordRow;
  open: boolean;
  studying: boolean;
  accent: 'en-US' | 'en-GB';
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReset: () => void;
}) {
  const t = useT();
  const now = Date.now();
  return (
    <>
      <button type="button" className="word-row" aria-expanded={open} onClick={onToggle} style={studying ? undefined : { opacity: 0.62 }}>
        <span className="hw">
          <b>{w.word}</b>
          <i>{t(`pos.${w.pos}` as MessageKey)}</i>
        </span>
        <span className="mean">
          {w.vi && <span className="vi">{w.vi}</span>}
          <span className="en">{w.def}</span>
        </span>
        <span className="meta">
          {w.source === 'custom' && <span className="tag teal">{t('words.mine')}</span>}
          <span className="tag">{w.cefr}</span>
          <span className={`mastery ${w.mastery}`} title={t(`words.${w.mastery === 'unseen' ? 'unseen' : w.mastery}` as MessageKey)}>
            <i />
            <i />
            <i />
          </span>
        </span>
      </button>
      {open && (
        <div className="word-detail">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {w.ipa && <span className="muted">{w.ipa}</span>}
            {speechAvailable() && (
              <button className="btn btn-ghost btn-sm" onClick={() => void speak(w.word, accent)}>
                <Speaker width={15} height={15} /> {t('fb.hear')}
              </button>
            )}
            <span className="tag">{t(`topic.${w.topic}` as MessageKey)}</span>
            {!studying && <span className="tag">{t('words.notStudying')}</span>}
          </div>
          {w.example && (
            <p className="ex">
              {plainExample(w.example).map((p, i) => (typeof p === 'string' ? p : <mark key={i}>{p.mark}</mark>))}
              {w.exampleVi && (
                <span className="muted" style={{ display: 'block', fontFamily: 'var(--font-sans)', fontStyle: 'normal', fontSize: 13.5, marginTop: 3 }}>
                  {w.exampleVi}
                </span>
              )}
            </p>
          )}
          <div className="actions">
            <span className="info">
              {w.seen > 0
                ? `${t('words.seen', { n: w.seen })} · ${w.dueAt && w.dueAt <= now ? t('words.dueNow') : w.dueAt ? t('words.due', { when: formatDate(t.lang, w.dueAt) }) : ''}`
                : t('words.unseen')}
            </span>
            {w.seen > 0 && (
              <button className="btn btn-quiet btn-sm" onClick={onReset}>
                {t('words.reset')}
              </button>
            )}
            {w.source === 'custom' && (
              <>
                <button className="btn btn-ghost btn-sm" onClick={onEdit}>
                  {t('common.edit')}
                </button>
                <button className="btn btn-quiet btn-sm danger" onClick={onDelete}>
                  {t('common.delete')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function WordForm({
  initial,
  prefill,
  defaultLevel,
  onClose,
  onSaved,
}: {
  initial: WordRow | null;
  prefill: string;
  defaultLevel: Cefr;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const [f, setF] = useState<NewWordInput>(() =>
    initial
      ? {
          word: initial.word,
          pos: initial.pos,
          def: initial.def,
          vi: initial.vi ?? '',
          example: initial.example?.replace(/\{\{(.+?)\}\}/, '$1') ?? '',
          ipa: initial.ipa ?? '',
          cefr: initial.cefr,
          topic: initial.topic,
        }
      : { word: prefill, pos: 'noun', def: '', vi: '', example: '', ipa: '', cefr: defaultLevel, topic: 'everyday' },
  );
  const [looking, setLooking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof NewWordInput>(k: K, v: NewWordInput[K]) => setF((x) => ({ ...x, [k]: v }));

  const lookup = useCallback(async (word: string) => {
    if (!word.trim()) return;
    setLooking(true);
    setNote(null);
    try {
      const r: LookupResult = await rpc('words.lookup', word.trim());
      setF((x) => ({
        ...x,
        word: r.word || x.word,
        pos: r.pos ?? x.pos,
        def: x.def || r.def || '',
        vi: x.vi || r.vi || '',
        example: x.example || r.example || '',
        ipa: x.ipa || r.ipa || '',
        cefr: r.cefr ?? x.cefr,
        topic: r.topic ?? x.topic,
      }));
      setNote(r.existingId && r.cefr ? t('words.form.inDeck', { level: r.cefr }) : r.def ? t('words.form.found') : t('words.form.notFound'));
    } catch {
      setNote(t('words.form.notFound'));
    } finally {
      setLooking(false);
    }
  }, [t]);

  useEffect(() => {
    if (!initial && prefill) void lookup(prefill);
    // run once for a word sent from the context menu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (initial) await rpc('words.update', initial.id, f);
      else await rpc('words.add', f);
      toast(t('common.saved'));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={initial ? t('words.form.editTitle') : t('words.form.newTitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="word-form" className="btn btn-primary" disabled={saving || !f.word.trim() || (!f.def.trim() && !f.vi?.trim())}>
            {initial ? t('common.save') : t('words.form.saveNew')}
          </button>
        </>
      }
    >
      <form id="word-form" className="form-grid" onSubmit={submit}>
        <label className="field full">
          <span className="label">{t('words.form.word')}</span>
          <div className="lookup-row">
            <input
              className="input"
              value={f.word}
              onChange={(e) => set('word', e.target.value)}
              maxLength={60}
              required
              disabled={!!initial}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !initial) {
                  e.preventDefault();
                  void lookup(f.word);
                }
              }}
            />
            {!initial && (
              <button type="button" className="btn btn-ghost" onClick={() => lookup(f.word)} disabled={looking || !f.word.trim()}>
                {looking ? t('words.form.looking') : t('words.form.lookup')}
              </button>
            )}
          </div>
          {note && <span className="help">{note}</span>}
        </label>
        <label className="field">
          <span className="label">{t('words.form.pos')}</span>
          <select className="select" value={f.pos} onChange={(e) => set('pos', e.target.value as NewWordInput['pos'])}>
            {PARTS_OF_SPEECH.map((p) => (
              <option key={p} value={p}>
                {t(`pos.${p}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">{t('words.form.ipa')}</span>
          <input className="input" value={f.ipa} onChange={(e) => set('ipa', e.target.value)} maxLength={60} placeholder="/ˈwɜːd/" />
        </label>
        <label className="field full">
          <span className="label">{t('words.form.vi')}</span>
          <input className="input" value={f.vi} onChange={(e) => set('vi', e.target.value)} maxLength={120} lang="vi" />
        </label>
        <label className="field full">
          <span className="label">{t('words.form.def')}</span>
          <input className="input" value={f.def} onChange={(e) => set('def', e.target.value)} maxLength={200} />
        </label>
        <label className="field full">
          <span className="label">{t('words.form.example')}</span>
          <textarea className="textarea" value={f.example} onChange={(e) => set('example', e.target.value)} maxLength={240} rows={2} />
          <span className="help">{t('words.form.exampleHint')}</span>
        </label>
        <label className="field">
          <span className="label">{t('words.form.level')}</span>
          <select className="select" value={f.cefr} onChange={(e) => set('cefr', e.target.value as Cefr)}>
            {CEFR_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l} · {t(`cefr.${l}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">{t('words.form.topic')}</span>
          <select className="select" value={f.topic} onChange={(e) => set('topic', e.target.value as NewWordInput['topic'])}>
            {TOPICS.map((tp) => (
              <option key={tp} value={tp}>
                {t(`topic.${tp}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="err full danger">{error}</p>}
      </form>
    </Dialog>
  );
}
