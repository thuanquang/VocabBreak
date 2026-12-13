import { browser } from 'wxt/browser';
import { markAllDirty } from './db';
import { emit } from './events';
import { getSyncMeta, setSyncMeta } from './store';
import { supabase } from './supabase';

type Outcome = { ok: boolean; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function friendly(message: string | undefined): string {
  const m = (message ?? '').toLowerCase();
  if (m.includes('rate limit') || m.includes('only request this after')) return 'rate-limited';
  if (m.includes('expired') || m.includes('invalid')) return 'bad-code';
  if (m.includes('provider is not enabled') || m.includes('unsupported provider')) return 'google-unavailable';
  if (m.includes('fetch') || m.includes('network')) return 'offline';
  return 'unknown';
}

export async function sendCode(email: string): Promise<Outcome> {
  const sb = supabase();
  if (!sb) return { ok: false, error: 'not-configured' };
  const clean = email.trim().toLowerCase();
  if (!EMAIL.test(clean)) return { ok: false, error: 'bad-email' };
  const { error } = await sb.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: true } });
  return error ? { ok: false, error: friendly(error.message) } : { ok: true };
}

export async function verifyCode(email: string, code: string): Promise<Outcome> {
  const sb = supabase();
  if (!sb) return { ok: false, error: 'not-configured' };
  const token = code.replace(/\D/g, '');
  if (token.length < 6) return { ok: false, error: 'bad-code' };
  const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
  if (error) return { ok: false, error: friendly(error.message) };
  emit('state-changed');
  emit('data-changed');
  return { ok: true };
}

export async function signInWithGoogle(): Promise<Outcome> {
  const sb = supabase();
  if (!sb) return { ok: false, error: 'not-configured' };
  const redirectTo = browser.identity.getRedirectURL();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) return { ok: false, error: friendly(error?.message) };
  let finalUrl: string | undefined;
  try {
    finalUrl = await browser.identity.launchWebAuthFlow({ url: data.url, interactive: true });
  } catch (err) {
    const msg = String(err);
    return { ok: false, error: msg.includes('did not approve') || msg.includes('closed') ? 'cancelled' : 'unknown' };
  }
  if (!finalUrl) return { ok: false, error: 'cancelled' };
  const url = new URL(finalUrl);
  const code = url.searchParams.get('code');
  const errDesc = url.searchParams.get('error_description');
  if (errDesc) return { ok: false, error: friendly(errDesc) };
  if (!code) return { ok: false, error: 'unknown' };
  const { error: exErr } = await sb.auth.exchangeCodeForSession(code);
  if (exErr) return { ok: false, error: friendly(exErr.message) };
  emit('state-changed');
  emit('data-changed');
  return { ok: true };
}

export async function signOut(): Promise<void> {
  const sb = supabase();
  if (!sb) return;
  await sb.auth.signOut({ scope: 'local' });
  const meta = await getSyncMeta();
  meta.others = [];
  meta.lastProgressPullAt = null;
  meta.lastWordsPullAt = null;
  meta.lastSyncAt = 0;
  meta.settingsDirty = true;
  meta.statsDirty = true;
  meta.lastError = null;
  await setSyncMeta(meta);
  await markAllDirty();
  emit('state-changed');
}

/** Delete everything this account has stored on the server, then sign out. Local data stays. */
export async function deleteSyncedData(): Promise<Outcome> {
  const sb = supabase();
  if (!sb) return { ok: false, error: 'not-configured' };
  const { error } = await sb.rpc('vb_delete_my_data');
  if (error) return { ok: false, error: friendly(error.message) };
  await signOut();
  return { ok: true };
}
