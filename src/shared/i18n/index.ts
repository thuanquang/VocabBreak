import { createContext, useContext } from 'react';
import type { UiLanguage } from '@/core/types';
import { en, type MessageKey } from './en';
import { vi } from './vi';

export type { MessageKey };

const dictionaries: Record<UiLanguage, Record<MessageKey, string>> = { en, vi };

export type Vars = Record<string, string | number>;

/** Translate. "a|b" messages pick singular/plural by `n`. */
export function translate(lang: UiLanguage, key: MessageKey, vars?: Vars): string {
  let text: string = dictionaries[lang][key] ?? en[key] ?? key;
  if (text.includes('|') && vars && typeof vars.n === 'number' && !key.endsWith('Lines')) {
    const [one, many] = text.split('|');
    text = vars.n === 1 ? one : (many ?? one);
  }
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  }
  return text;
}

export type T = (key: MessageKey, vars?: Vars) => string;

export const LangContext = createContext<UiLanguage>('en');

export function useT(): T & { lang: UiLanguage } {
  const lang = useContext(LangContext);
  const fn = ((key: MessageKey, vars?: Vars) => translate(lang, key, vars)) as T & { lang: UiLanguage };
  fn.lang = lang;
  return fn;
}

export function pickLine(lang: UiLanguage, key: MessageKey, seed: number): string {
  const lines = dictionaries[lang][key].split('|');
  return lines[Math.abs(seed) % lines.length];
}

/** "4 min", "1 h 5 min" — a compact duration. */
export function formatDuration(lang: UiLanguage, ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return translate(lang, 'time.seconds', { n: total });
  const minutes = Math.ceil(total / 60);
  if (minutes < 60) return translate(lang, 'time.minutes', { n: minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? translate(lang, 'time.hours', { h, m }) : translate(lang, 'time.hoursOnly', { h });
}

export function formatAgo(lang: UiLanguage, at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return translate(lang, 'time.ago.now');
  if (s < 3600) return translate(lang, 'time.ago.minutes', { n: Math.floor(s / 60) });
  if (s < 86400) return translate(lang, 'time.ago.hours', { n: Math.floor(s / 3600) });
  return translate(lang, 'time.ago.days', { n: Math.floor(s / 86400) });
}

export function formatClock(lang: UiLanguage, at: number): string {
  return new Date(at).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: 'numeric', minute: '2-digit' });
}

export function formatDate(lang: UiLanguage, at: number | Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  return new Date(at).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', opts);
}

export function formatNumber(lang: UiLanguage, n: number): string {
  return n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
}
