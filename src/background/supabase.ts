import { browser } from 'wxt/browser';

/**
 * A small Supabase client: just the auth and REST calls VocabBreak makes.
 *
 * supabase-js bundles realtime, storage, functions and a full auth client (~220 KB
 * minified), and the background worker re-parses its bundle every time Chrome wakes it.
 * This file is a few KB. Sessions are stored under the same key and in the same shape
 * supabase-js used, so people who signed in with the old client stay signed in.
 */

const URL_ = import.meta.env.WXT_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.WXT_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(URL_ && KEY);

const STORAGE_KEY = URL_ ? `sb:sb-${new URL(URL_).hostname.split('.')[0]}-auth-token` : 'sb:none';

interface Session {
  access_token: string;
  refresh_token: string;
  /** Seconds since the epoch. */
  expires_at: number;
  user: { id: string; email?: string | null };
}

export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// ── HTTP ─────────────────────────────────────────────────

async function request<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('apikey', KEY!);
  headers.set('Authorization', `Bearer ${init.token ?? KEY}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${URL_}${path}`, { ...init, headers });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const b = (body ?? {}) as Record<string, unknown>;
    const msg = b.msg ?? b.error_description ?? b.message ?? b.error ?? `HTTP ${res.status}`;
    throw new SupabaseError(String(msg), res.status);
  }
  return body as T;
}

// ── Session ──────────────────────────────────────────────

async function readSession(): Promise<Session | null> {
  const raw = (await browser.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  if (typeof raw !== 'string') return null;
  try {
    const s = JSON.parse(raw) as Session;
    return s.access_token && s.refresh_token && s.user?.id ? s : null;
  } catch {
    return null;
  }
}

async function writeSession(s: Session | null): Promise<void> {
  if (s) await browser.storage.local.set({ [STORAGE_KEY]: JSON.stringify(s) });
  else await browser.storage.local.remove(STORAGE_KEY);
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
  user: Session['user'];
};

function toSession(t: TokenResponse): Session {
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: t.expires_at ?? Math.floor(Date.now() / 1000) + t.expires_in,
    user: { id: t.user.id, email: t.user.email ?? null },
  };
}

let refreshing: Promise<Session | null> | null = null;

/** The current session, refreshed when it's within a minute of expiring. */
async function session(): Promise<Session | null> {
  const s = await readSession();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s;
  refreshing ??= (async () => {
    try {
      const t = await request<TokenResponse>('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      });
      const next = toSession(t);
      await writeSession(next);
      return next;
    } catch (err) {
      // A rejected refresh token means the session is over; a network error doesn't.
      if (err instanceof SupabaseError && (err.status === 400 || err.status === 401)) {
        await writeSession(null);
        return null;
      }
      throw err;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function currentUser(): Promise<{ id: string; email: string | null } | null> {
  if (!supabaseConfigured) return null;
  const s = await session().catch(async () => readSession());
  return s ? { id: s.user.id, email: s.user.email ?? null } : null;
}

// ── Auth ─────────────────────────────────────────────────

export async function sendOtp(email: string): Promise<void> {
  await request('/auth/v1/otp', { method: 'POST', body: JSON.stringify({ email, create_user: true, data: {} }) });
}

export async function verifyOtp(email: string, token: string): Promise<void> {
  const t = await request<TokenResponse>('/auth/v1/verify', {
    method: 'POST',
    body: JSON.stringify({ type: 'email', email, token }),
  });
  await writeSession(toSession(t));
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** PKCE: returns the URL to open and the verifier to exchange the code with. */
export async function oauthStart(provider: 'google', redirectTo: string): Promise<{ url: string; verifier: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const q = new URLSearchParams({ provider, redirect_to: redirectTo, code_challenge: challenge, code_challenge_method: 's256' });
  return { url: `${URL_}/auth/v1/authorize?${q}`, verifier };
}

export async function oauthExchange(code: string, verifier: string): Promise<void> {
  const t = await request<TokenResponse>('/auth/v1/token?grant_type=pkce', {
    method: 'POST',
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  });
  await writeSession(toSession(t));
}

/** Forget the session here; the server-side refresh token is revoked when reachable. */
export async function signOutLocal(): Promise<void> {
  const s = await readSession();
  await writeSession(null);
  if (s) await request('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).catch(() => undefined);
}

// ── REST (PostgREST) ─────────────────────────────────────

type Filter = [column: string, op: 'eq' | 'neq' | 'gt', value: string | number];

async function token(): Promise<string | null> {
  return (await session())?.access_token ?? null;
}

export async function select<T>(
  table: string,
  columns: string,
  opts: { filters?: Filter[]; order?: string; limit?: number; anon?: boolean } = {},
): Promise<T[]> {
  const q = new URLSearchParams({ select: columns });
  for (const [col, op, value] of opts.filters ?? []) q.append(col, `${op}.${value}`);
  if (opts.order) q.set('order', `${opts.order}.asc`);
  if (opts.limit) q.set('limit', String(opts.limit));
  return request<T[]>(`/rest/v1/${table}?${q}`, { token: opts.anon ? null : await token() });
}

export async function upsert(table: string, rows: object | object[], onConflict: string): Promise<void> {
  await request(`/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
    token: await token(),
  });
}

/** Delete rows (row-level security limits it to the signed-in user's own). */
export async function remove(table: string, filters: Filter[]): Promise<void> {
  const q = new URLSearchParams();
  for (const [col, op, value] of filters) q.append(col, `${op}.${value}`);
  await request(`/rest/v1/${table}?${q}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' },
    token: await token(),
  });
}

export async function rpcCall(fn: string, args: object = {}): Promise<void> {
  await request(`/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args), token: await token() });
}

// ── Project settings ─────────────────────────────────────

let providerCache: { at: number; value: { google: boolean; email: boolean } } | null = null;

/** Which sign-in methods the project has switched on (public endpoint, cached for 10 minutes). */
export async function authProviders(): Promise<{ google: boolean; email: boolean }> {
  if (!supabaseConfigured) return { google: false, email: false };
  if (providerCache && Date.now() - providerCache.at < 600_000) return providerCache.value;
  try {
    const body = await request<{ external?: Record<string, boolean> }>('/auth/v1/settings');
    const value = { google: !!body.external?.google, email: !!body.external?.email };
    providerCache = { at: Date.now(), value };
    return value;
  } catch {
    // Offline or blocked: offer both and let the attempt report the real problem.
    return { google: true, email: true };
  }
}
