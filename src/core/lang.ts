/**
 * Supported UI languages (zero-dependency, shared by server, web app, and relay).
 */

export const APP_LANGS = [
  { code: 'en', name: 'English', intl: 'en-US' },
  { code: 'el', name: 'Ελληνικά', intl: 'el-GR' },
  { code: 'fr', name: 'Français', intl: 'fr-FR' },
  { code: 'de', name: 'Deutsch', intl: 'de-DE' },
  { code: 'es', name: 'Español', intl: 'es-ES' },
  { code: 'ru', name: 'Русский', intl: 'ru-RU' },
  { code: 'uk', name: 'Українська', intl: 'uk-UA' },
  { code: 'tr', name: 'Türkçe', intl: 'tr-TR' },
  { code: 'uz', name: "O'zbekcha", intl: 'uz-UZ' },
  { code: 'zh', name: '中文 (简体)', intl: 'zh-CN' },
] as const;

export type AppLang = (typeof APP_LANGS)[number]['code'];

const LANG_SET = new Set<string>(APP_LANGS.map((l) => l.code));
const INTL_MAP: Record<AppLang, string> = Object.fromEntries(APP_LANGS.map((l) => [l.code, l.intl])) as Record<AppLang, string>;

export function isAppLang(v: unknown): v is AppLang {
  return typeof v === 'string' && LANG_SET.has(v);
}

/** Normalizes a language code or BCP-47 locale tag (e.g. 'fr-CA' -> 'fr', 'de_AT' -> 'de') to a supported AppLang. */
export function normalizeLang(v: unknown, fallback: AppLang = 'en'): AppLang {
  if (typeof v !== 'string') return fallback;
  const s = v.trim().toLowerCase();
  if (!s) return fallback;
  const primary = s.split(/[-_]/)[0];
  return isAppLang(primary) ? primary : fallback;
}

export function intlLocale(l: AppLang): string {
  return INTL_MAP[l] ?? 'en-US';
}

/** Target language parameter (`tl`) for Google Translate URLs. */
export function googleTranslateCode(l: AppLang): string {
  return l === 'zh' ? 'zh-CN' : l;
}

/** Bilingual fallback ('el' or 'en') for long-form Greek/English lessons, legal texts, and Electron ScreenSnip. */
export function baseLang(l: AppLang): 'el' | 'en' {
  return l === 'el' ? 'el' : 'en';
}
