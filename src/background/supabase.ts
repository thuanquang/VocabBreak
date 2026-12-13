import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { browser } from 'wxt/browser';

const URL_ = import.meta.env.WXT_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.WXT_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(URL_ && KEY);

/** Auth session storage backed by chrome.storage.local (service workers have no localStorage). */
const storage = {
  async getItem(key: string): Promise<string | null> {
    const res = await browser.storage.local.get(`sb:${key}`);
    return (res[`sb:${key}`] as string | undefined) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await browser.storage.local.set({ [`sb:${key}`]: value });
  },
  async removeItem(key: string): Promise<void> {
    await browser.storage.local.remove(`sb:${key}`);
  },
};

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  client ??= createClient(URL_!, KEY!, {
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
    global: { headers: { 'x-client-info': 'vocabbreak-extension' } },
  });
  return client;
}

let providerCache: { at: number; value: { google: boolean; email: boolean } } | null = null;

/** Which sign-in methods the project has switched on (public endpoint, cached for 10 minutes). */
export async function authProviders(): Promise<{ google: boolean; email: boolean }> {
  if (!supabaseConfigured) return { google: false, email: false };
  if (providerCache && Date.now() - providerCache.at < 600_000) return providerCache.value;
  try {
    const res = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY! } });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { external?: Record<string, boolean> };
    const value = { google: !!body.external?.google, email: !!body.external?.email };
    providerCache = { at: Date.now(), value };
    return value;
  } catch {
    // Offline or blocked: offer both and let the attempt report the real problem.
    return { google: true, email: true };
  }
}

export async function currentUser(): Promise<{ id: string; email: string | null } | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? null } : null;
}
