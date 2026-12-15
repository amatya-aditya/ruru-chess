/**
 * Multi-language UI helper (`L(el, en)`).
 * Greek and English are built-in (0 KB extra); additional languages load lazily from JSON dictionaries
 * keyed by the English string, falling back cleanly to English when a key is not translated yet.
 */
import { intlLocale, normalizeLang, type AppLang } from '../core/lang.ts';

let lang: AppLang = 'en';
const cache = new Map<AppLang, Record<string, string>>();
let activeDict: Record<string, string> | null = null;
let reqSeq = 0;

export function setLocaleDict(l: AppLang, dict: Record<string, string>): void {
  const next = normalizeLang(l);
  cache.set(next, dict);
  if (lang === next && next !== 'en' && next !== 'el') activeDict = dict;
}

export function setLanguage(l: AppLang): void {
  const next = normalizeLang(l);
  lang = next;
  activeDict = next === 'en' || next === 'el' ? null : (cache.get(next) ?? null);
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

export async function loadLanguage(l: AppLang): Promise<void> {
  const next = normalizeLang(l);
  const seq = ++reqSeq;
  if (next === 'en' || next === 'el') {
    setLanguage(next);
    return;
  }
  let dict = cache.get(next);
  if (!dict) {
    let mod: { default: Record<string, string> } | null = null;
    switch (next) {
      case 'fr':
        mod = await import('./locales/fr.json');
        break;
      case 'de':
        mod = await import('./locales/de.json');
        break;
      case 'es':
        mod = await import('./locales/es.json');
        break;
      case 'ru':
        mod = await import('./locales/ru.json');
        break;
      case 'uk':
        mod = await import('./locales/uk.json');
        break;
      case 'tr':
        mod = await import('./locales/tr.json');
        break;
      case 'uz':
        mod = await import('./locales/uz.json');
        break;
      case 'zh':
        mod = await import('./locales/zh.json');
        break;
    }
    dict = mod?.default ?? {};
    cache.set(next, dict);
  }
  if (seq !== reqSeq) return;
  lang = next;
  activeDict = dict;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

export function language(): AppLang {
  return lang;
}

export function L(el: string, en: string): string {
  if (lang === 'el') return el;
  if (lang === 'en') return en;
  const tr = activeDict?.[en];
  return tr !== undefined && tr !== '' ? tr : en;
}

const nf = () => new Intl.NumberFormat([intlLocale(lang), 'en']);

export function fmtNum(n: number): string {
  return nf().format(n);
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 20040500 -> "2004.05.??" */
export function fmtDate(d: number): string {
  if (!d) return '';
  const y = Math.floor(d / 10000);
  const m = Math.floor(d / 100) % 100;
  const day = d % 100;
  if (!m) return String(y);
  if (!day) return `${y}.${String(m).padStart(2, '0')}`;
  return `${y}.${String(m).padStart(2, '0')}.${String(day).padStart(2, '0')}`;
}

export const RESULTS = ['*', '1-0', '½-½', '0-1'];

export function resultText(r: number): string {
  return RESULTS[r] ?? '*';
}
