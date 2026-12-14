import { browser } from 'wxt/browser';
import { markAllDirty } from './db';
import { emit } from './events';
import { getSyncMeta, setSyncMeta } from './store';
import { oauthExchange, oauthStart, rpcCall, sendOtp, signOutLocal, supabaseConfigured, verifyOtp } from './supabase';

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
  if (!supabaseConfigured) return { ok: false, error: 'not-configured' };
  const clean = email.trim().toLowerCase();
  if (!EMAIL.test(clean)) return { ok: false, error: 'bad-email' };
  try {
    await sendOtp(clean);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: friendly((err as Error).message) };
  }
}

export async function verifyCode(email: string, code: string): Promise<Outcome> {
  if (!supabaseConfigured) return { ok: false, error: 'not-configured' };
  const token = code.replace(/\D/g, '');
  if (token.length < 6) return { ok: false, error: 'bad-code' };
  try {
    await verifyOtp(email.trim().toLowerCase(), token);
  } catch (err) {
    return { ok: false, error: friendly((err as Error).message) };
  }
  emit('auth-changed');
  emit('state-changed');
  emit('data-changed');
  return { ok: true };
}

export async function signInWithGoogle(): Promise<Outcome> {
  if (!supabaseConfigured) return { ok: false, error: 'not-configured' };
  const flow = await oauthStart('google', browser.identity.getRedirectURL());
  let finalUrl: string | undefined;
  try {
    finalUrl = await browser.identity.launchWebAuthFlow({ url: flow.url, interactive: true });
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
  try {
    await oauthExchange(code, flow.verifier);
  } catch (err) {
    return { ok: false, error: friendly((err as Error).message) };
  }
  emit('auth-changed');
  emit('state-changed');
  emit('data-changed');
  return { ok: true };
}

export async function signOut(): Promise<void> {
  if (!supabaseConfigured) return;
  await signOutLocal();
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
  emit('auth-changed');
  emit('state-changed');
}

/** Delete everything this account has stored on the server, then sign out. Local data stays. */
export async function deleteSyncedData(): Promise<Outcome> {
  if (!supabaseConfigured) return { ok: false, error: 'not-configured' };
  try {
    await rpcCall('vb_delete_my_data');
  } catch (err) {
    return { ok: false, error: friendly((err as Error).message) };
  }
  await signOut();
  return { ok: true };
}
