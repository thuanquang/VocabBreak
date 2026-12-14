/**
 * Site matching. Everything is done on the parsed hostname, never on the raw URL,
 * so "?q=localhost" or "#youtube.com" can't change the outcome.
 */

const NEVER_SCHEMES = new Set(['http:', 'https:']);

/**
 * Normalise user input like "https://www.YouTube.com/watch?v=1" or "*.reddit.com"
 * to a bare registrable-ish domain: "youtube.com", "reddit.com".
 * Returns null for anything that isn't a plausible hostname.
 */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // scheme
  s = s.replace(/^\*\./, ''); // wildcard prefix
  s = s.split(/[/?#]/)[0]; // path, query, fragment
  s = s.replace(/^[^@]*@/, ''); // userinfo
  s = s.replace(/:\d+$/, ''); // port
  s = s.replace(/^www\./, '');
  s = s.replace(/\.$/, '');
  if (s.length > 253) return null;
  if (s === 'localhost') return s;
  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s;
  const labels = s.split('.');
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!/^[a-z0-9¡-￿](?:[a-z0-9¡-￿-]{0,61}[a-z0-9¡-￿])?$/.test(label)) {
      return null;
    }
  }
  // Stored the way browsers report hosts (punycode, e.g. "bücher.de" → "xn--bcher-kva.de"),
  // so it matches tab addresses and permission patterns.
  try {
    return new URL(`http://${s}`).hostname;
  } catch {
    return null;
  }
}

/** Hostname of a URL if it's an ordinary web page we may cover, else null. */
export function pageHost(url: string | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!NEVER_SCHEMES.has(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  // The Chrome Web Store can't be scripted; skip it rather than fail.
  if (host === 'chromewebstore.google.com' || (host === 'chrome.google.com' && u.pathname.startsWith('/webstore'))) {
    return null;
  }
  return host;
}

/** True if `host` is `domain` or one of its subdomains. */
export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export interface SiteRules {
  siteMode: 'list' | 'everywhere';
  blockList: string[];
  allowList: string[];
}

/** Should a break be shown on this URL? */
export function isQuizSite(url: string | undefined, rules: SiteRules): boolean {
  const host = pageHost(url);
  if (!host) return false;
  if (rules.siteMode === 'list') {
    return rules.blockList.some((d) => hostMatches(host, d));
  }
  return !rules.allowList.some((d) => hostMatches(host, d));
}

/** Match patterns for chrome.permissions covering a domain and its subdomains. */
export function originPatterns(domain: string): string[] {
  return [`*://${domain}/*`, `*://*.${domain}/*`];
}

export const ALL_SITES_PATTERN = '*://*/*';
