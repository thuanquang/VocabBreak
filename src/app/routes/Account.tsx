import { useState, type FormEvent } from 'react';
import type { PageProps } from '../App';
import { formatAgo, useT, type MessageKey } from '@/shared/i18n';
import { rpc } from '@/shared/messages';
import { Dialog, toast } from '@/shared/ui/controls';
import { Sync } from '@/shared/ui/icons';
import { focusOnMount } from '@/shared/ui/hooks';

const KNOWN_ERRORS = new Set(['bad-email', 'bad-code', 'rate-limited', 'google-unavailable', 'cancelled', 'offline', 'unknown', 'not-configured']);

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function Account({ d, reload }: PageProps) {
  const t = useT();
  const a = d.account;
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'verify' | 'google' | 'sync' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const errText = (code?: string) =>
    t(code && KNOWN_ERRORS.has(code) ? (`account.err.${code}` as MessageKey) : 'account.err.unknown');

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy('send');
    setError(null);
    const r = await rpc('auth.sendCode', email).catch(() => ({ ok: false, error: 'offline' }));
    setBusy(null);
    if (r.ok) {
      setSentTo(email.trim());
      setCode('');
    } else setError(errText(r.error));
  };

  const verify = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!sentTo) return;
    setBusy('verify');
    setError(null);
    const r = await rpc('auth.verifyCode', sentTo, code).catch(() => ({ ok: false, error: 'offline' }));
    setBusy(null);
    if (r.ok) {
      setSentTo(null);
      await reload();
    } else setError(errText(r.error));
  };

  const google = async () => {
    setBusy('google');
    setError(null);
    const r = await rpc('auth.google').catch(() => ({ ok: false, error: 'unknown' }));
    setBusy(null);
    if (r.ok) await reload();
    else setError(errText(r.error));
  };

  const syncNow = async () => {
    setBusy('sync');
    try {
      await rpc('sync.now');
      await reload();
    } catch {
      toast(t('common.error'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{t('nav.account')}</span>
          <h1>{t('account.title')}</h1>
          <p>{t('account.intro')}</p>
        </div>
      </header>

      {!a.configured ? (
        <div className="panel account-card">
          <p className="muted">{t('account.notConfigured')}</p>
        </div>
      ) : a.signedIn ? (
        <div className="panel account-card">
          <div className="who">
            <span className="avatar">{(a.email ?? '?')[0]}</span>
            <div>
              <span className="eyebrow">{t('account.signedInAs')}</span>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{a.email}</div>
            </div>
          </div>
          <hr className="rule" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="muted" style={{ flex: 1 }}>
              {a.syncing || busy === 'sync'
                ? t('account.syncing')
                : a.lastSyncAt
                  ? t('account.lastSync', { when: formatAgo(t.lang, a.lastSyncAt, d.now) })
                  : t('account.neverSynced')}
            </span>
            <button className="btn btn-ghost btn-sm" onClick={syncNow} disabled={!!busy || a.syncing}>
              <Sync width={15} height={15} /> {t('account.syncNow')}
            </button>
            <button
              className="btn btn-quiet btn-sm"
              onClick={async () => {
                await rpc('auth.signOut');
                await reload();
              }}
            >
              {t('account.signOut')}
            </button>
          </div>
          {a.lastError && <p className="danger small">{t('account.syncError', { msg: a.lastError })}</p>}
          <hr className="rule" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="muted small" style={{ flex: 1, minWidth: 220 }}>
              {t('account.deleteDataBody')}
            </span>
            <button className="btn btn-quiet btn-sm danger" onClick={() => setConfirmDelete(true)} disabled={!!busy}>
              {t('account.deleteData')}
            </button>
          </div>
          {confirmDelete && (
            <Dialog
              title={t('account.deleteData')}
              onClose={() => setConfirmDelete(false)}
              footer={
                <>
                  <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                    {t('common.cancel')}
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={async () => {
                      setConfirmDelete(false);
                      const r = await rpc('auth.deleteData').catch(() => ({ ok: false, error: 'unknown' }));
                      toast(r.ok ? t('account.deleted') : errText(r.error));
                      await reload();
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </>
              }
            >
              <p>{t('account.deleteDataConfirm')}</p>
              <p className="muted">{t('account.deleteDataBody')}</p>
            </Dialog>
          )}
        </div>
      ) : (
        <div className="panel account-card">
          {sentTo ? (
            <form onSubmit={verify} style={{ display: 'grid', gap: 14 }}>
              <p>{t('account.codeSent', { email: sentTo })}</p>
              <label className="field">
                <span className="label">{t('account.code')}</span>
                <input
                  className="input code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  ref={focusOnMount}
                  aria-invalid={!!error}
                />
                <span className="help">{t('account.checkSpam')}</span>
              </label>
              <button className="btn btn-primary" type="submit" disabled={code.length < 6 || !!busy}>
                {busy === 'verify' ? t('account.verifying') : t('account.verify')}
              </button>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => void send()} disabled={!!busy}>
                  {t('account.resend')}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setSentTo(null)}>
                  {t('account.otherEmail')}
                </button>
              </div>
            </form>
          ) : (
            <>
              {a.providers.google && (
                <button className="btn btn-ghost google-btn" onClick={google} disabled={!!busy}>
                  <GoogleG /> {t('account.google')}
                </button>
              )}
              {a.providers.google && a.providers.email && <div className="or">{t('account.or')}</div>}
              {!a.providers.google && !a.providers.email && <p className="muted">{t('account.noProviders')}</p>}
              {a.providers.email && (
                <form onSubmit={send} style={{ display: 'grid', gap: 12 }}>
                  <label className="field">
                    <span className="label">{t('account.email')}</span>
                    <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required aria-invalid={!!error} />
                  </label>
                  <button className="btn btn-primary" type="submit" disabled={!email.trim() || !!busy}>
                    {busy === 'send' ? t('account.sending') : t('account.sendCode')}
                  </button>
                </form>
              )}
            </>
          )}
          {error && (
            <p className="danger small" role="alert">
              {error}
            </p>
          )}
          <p className="muted small">{t('account.privacy')}</p>
        </div>
      )}
    </>
  );
}
