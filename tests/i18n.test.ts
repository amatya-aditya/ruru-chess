import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_LANGS,
  baseLang,
  googleTranslateCode,
  intlLocale,
  isAppLang,
  normalizeLang,
  type AppLang,
} from '../src/core/lang.ts';
import { cleanFeedback } from '../src/core/feedback.ts';
import { buildTranslateUrl, countryDisplayName } from '../src/core/otb.ts';
import { L, fmtNum, language, loadLanguage, setLanguage, setLocaleDict } from '../src/web/i18n.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const LOCALES_DIR = path.join(ROOT, 'src', 'web', 'locales');
const LOCALE_FILES: Array<Exclude<AppLang, 'en' | 'el'>> = ['fr', 'de', 'es', 'ru', 'uk', 'tr', 'uz', 'zh'];

function walkTs(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'locales') continue;
      walkTs(p, out);
    } else if (/\.(ts|tsx)$/.test(ent.name)) {
      out.push(p);
    }
  }
  return out;
}

function extractStringLiterals(src: string): Set<string> {
  const out = new Set<string>();
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '\'' || c === '"') {
      const q = c;
      i++;
      let s = '';
      while (i < n && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < n) {
          const nx = src[i + 1];
          if (nx === 'n') s += '\n';
          else if (nx === 't') s += '\t';
          else if (nx === 'r') s += '\r';
          else if (nx === 'u' && i + 5 < n) {
            const hex = src.slice(i + 2, i + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              s += String.fromCharCode(parseInt(hex, 16));
              i += 6;
              continue;
            }
            s += nx;
          } else s += nx;
          i += 2;
        } else {
          s += src[i++];
        }
      }
      i++;
      out.add(s);
      continue;
    }
    if (c === '`') {
      i++;
      let s = '';
      let hasExpr = false;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < n) {
          const nx = src[i + 1];
          if (nx === 'n') s += '\n';
          else if (nx === 't') s += '\t';
          else s += nx;
          i += 2;
        } else if (src[i] === '$' && src[i + 1] === '{') {
          hasExpr = true;
          i += 2;
          const exprStart = i;
          let depth = 1;
          while (i < n && depth > 0) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
            i++;
          }
          const exprSrc = src.slice(exprStart, i - 1);
          for (const nested of extractStringLiterals(exprSrc)) out.add(nested);
        } else {
          s += src[i++];
        }
      }
      i++;
      if (!hasExpr) out.add(s);
      continue;
    }
    i++;
  }
  return out;
}

afterEach(() => {
  setLanguage('en');
});

describe('core/lang helpers', () => {
  it('recognizes APP_LANGS and normalizes BCP-47 locale tags', () => {
    expect(APP_LANGS.map((l) => l.code)).toEqual(['en', 'el', 'fr', 'de', 'es', 'ru', 'uk', 'tr', 'uz', 'zh']);
    expect(isAppLang('fr')).toBe(true);
    expect(isAppLang('ru')).toBe(true);
    expect(isAppLang('uk')).toBe(true);
    expect(isAppLang('tr')).toBe(true);
    expect(isAppLang('uz')).toBe(true);
    expect(isAppLang('zh')).toBe(true);
    expect(isAppLang('xx')).toBe(false);
    expect(normalizeLang('fr-CA')).toBe('fr');
    expect(normalizeLang('de_AT')).toBe('de');
    expect(normalizeLang('ru-RU')).toBe('ru');
    expect(normalizeLang('el-GR')).toBe('el');
    expect(normalizeLang('es-MX')).toBe('es');
    expect(normalizeLang('uk-UA')).toBe('uk');
    expect(normalizeLang('tr-TR')).toBe('tr');
    expect(normalizeLang('uz-Latn-UZ')).toBe('uz');
    expect(normalizeLang('zh-CN')).toBe('zh');
    expect(normalizeLang('zh-Hans')).toBe('zh');
    expect(normalizeLang('EN-gb')).toBe('en');
    expect(normalizeLang('unknown', 'en')).toBe('en');
    expect(normalizeLang(null, 'el')).toBe('el');
  });

  it('maps intlLocale, googleTranslateCode, and baseLang cleanly', () => {
    expect(intlLocale('en')).toBe('en-US');
    expect(intlLocale('el')).toBe('el-GR');
    expect(intlLocale('fr')).toBe('fr-FR');
    expect(intlLocale('de')).toBe('de-DE');
    expect(intlLocale('es')).toBe('es-ES');
    expect(intlLocale('ru')).toBe('ru-RU');
    expect(intlLocale('uk')).toBe('uk-UA');
    expect(intlLocale('tr')).toBe('tr-TR');
    expect(intlLocale('uz')).toBe('uz-UZ');
    expect(intlLocale('zh')).toBe('zh-CN');

    expect(googleTranslateCode('fr')).toBe('fr');
    expect(googleTranslateCode('de')).toBe('de');
    expect(googleTranslateCode('es')).toBe('es');
    expect(googleTranslateCode('ru')).toBe('ru');
    expect(googleTranslateCode('uk')).toBe('uk');
    expect(googleTranslateCode('tr')).toBe('tr');
    expect(googleTranslateCode('uz')).toBe('uz');
    expect(googleTranslateCode('zh')).toBe('zh-CN');

    expect(baseLang('el')).toBe('el');
    expect(baseLang('en')).toBe('en');
    expect(baseLang('fr')).toBe('en');
    expect(baseLang('de')).toBe('en');
    expect(baseLang('es')).toBe('en');
    expect(baseLang('ru')).toBe('en');
    expect(baseLang('uk')).toBe('en');
    expect(baseLang('tr')).toBe('en');
    expect(baseLang('uz')).toBe('en');
    expect(baseLang('zh')).toBe('en');
  });
});

describe('locale JSON files integrity', () => {
  const dicts = Object.fromEntries(
    LOCALE_FILES.map((code) => {
      const raw = fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8');
      return [code, { raw, data: JSON.parse(raw) as Record<string, string> }];
    }),
  ) as Record<(typeof LOCALE_FILES)[number], { raw: string; data: Record<string, string> }>;

  it('all 8 locale JSONs have >= 500 keys, 100% key parity, non-empty values, LF, and 0 em/en-dashes', () => {
    const baseKeys = Object.keys(dicts.fr.data);
    expect(baseKeys.length).toBeGreaterThanOrEqual(500);

    for (const code of LOCALE_FILES) {
      const { raw, data } = dicts[code];
      expect(raw.includes('\r\n')).toBe(false);
      expect(/[\u2013\u2014]/.test(raw)).toBe(false);

      const keys = Object.keys(data);
      expect(keys).toEqual(baseKeys);
      for (const k of keys) {
        expect(typeof data[k]).toBe('string');
        expect(data[k].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('every key in locale JSONs exists verbatim in src/web, src/core, or relay/web', () => {
    const literals = new Set<string>();
    for (const rel of ['src/web', 'src/core', 'relay/web']) {
      for (const file of walkTs(path.join(ROOT, rel))) {
        const src = fs.readFileSync(file, 'utf8');
        for (const lit of extractStringLiterals(src)) literals.add(lit);
      }
    }
    const orphan = Object.keys(dicts.fr.data).filter((k) => !literals.has(k));
    expect(orphan).toEqual([]);
  });
});

describe('web/i18n runtime L() and loadLanguage()', () => {
  it('translates keys in FR/DE/ES/RU and falls back to English for unknown keys', async () => {
    await loadLanguage('el');
    expect(language()).toBe('el');
    expect(L('Βάσεις', 'Databases')).toBe('Βάσεις');

    await loadLanguage('en');
    expect(language()).toBe('en');
    expect(L('Βάσεις', 'Databases')).toBe('Databases');

    await loadLanguage('fr');
    expect(language()).toBe('fr');
    expect(L('Βάσεις', 'Databases')).toBe('Bases de données');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Gaffe');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('de');
    expect(language()).toBe('de');
    expect(L('Βάσεις', 'Databases')).toBe('Datenbanken');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Patzer');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('es');
    expect(language()).toBe('es');
    expect(L('Βάσεις', 'Databases')).toBe('Bases de datos');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Error grave');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('ru');
    expect(language()).toBe('ru');
    expect(L('Βάσεις', 'Databases')).toBe('Базы данных');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Зевок');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');
    expect(fmtNum(1234)).toContain('234');

    await loadLanguage('uk');
    expect(language()).toBe('uk');
    expect(L('Βάσεις', 'Databases')).toBe('Бази даних');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Позіх');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('tr');
    expect(language()).toBe('tr');
    expect(L('Βάσεις', 'Databases')).toBe('Veritabanları');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Büyük hata');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('uz');
    expect(language()).toBe('uz');
    expect(L('Βάσεις', 'Databases')).toBe('Bazalar');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('Qo\'pol xato');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');

    await loadLanguage('zh');
    expect(language()).toBe('zh');
    expect(L('Βάσεις', 'Databases')).toBe('棋谱库');
    expect(L('Σοβαρό λάθος', 'Blunder')).toBe('漏着');
    expect(L('Κάτι άγνωστο', 'Unknown synthetic key 123')).toBe('Unknown synthetic key 123');
  });

  it('translates Stream A PDF Header Snip & layout model keys across all 8 JSON languages', async () => {
    const streamAKeys = [
      'Header',
      'Page layout model',
      'Page layout model: installed',
      'Back to the built-in dictionary',
    ] as const;

    for (const code of LOCALE_FILES) {
      await loadLanguage(code);
      for (const key of streamAKeys) {
        const val = L(key, key);
        expect(val.length).toBeGreaterThan(0);
        expect(val).not.toBe(key);
      }
    }

    await loadLanguage('fr');
    expect(L('Κεφαλίδα', 'Header')).toBe('En-tête');
    expect(L('Μοντέλο διάταξης σελίδας', 'Page layout model')).toBe('Modèle de mise en page');
    expect(L('Μοντέλο διάταξης σελίδας: εγκαταστάθηκε', 'Page layout model: installed')).toBe('Modèle de mise en page : installé');
    expect(L('Πίσω στο ενσωματωμένο λεξικό', 'Back to the built-in dictionary')).toBe('Retour au dictionnaire intégré');

    await loadLanguage('zh');
    expect(L('Κεφαλίδα', 'Header')).toBe('对局头');
    expect(L('Μοντέλο διάταξης σελίδας', 'Page layout model')).toBe('页面版面模型');
    expect(L('Μοντέλο διάταξης σελίδας: εγκαταστάθηκε', 'Page layout model: installed')).toBe('页面版面模型：已安装');
    expect(L('Πίσω στο ενσωματωμένο λεξικό', 'Back to the built-in dictionary')).toBe('返回内置词典');
  });

  it('supports setLocaleDict for isolated tests and resets dictionary for EN/EL', async () => {
    setLocaleDict('fr', { Save: 'Enregistrer-Test' });
    setLanguage('fr');
    expect(L('Αποθήκευση', 'Save')).toBe('Enregistrer-Test');

    await loadLanguage('en');
    expect(L('Αποθήκευση', 'Save')).toBe('Save');
  });
});

describe('OTB and feedback multi-language integration', () => {
  it('formats country names and Google Translate URL for all 8 JSON languages', () => {
    expect(countryDisplayName('GR', 'fr')).toBe('Grèce');
    expect(countryDisplayName('GR', 'de')).toBe('Griechenland');
    expect(countryDisplayName('GR', 'es')).toBe('Grecia');
    expect(countryDisplayName('GR', 'ru')).toBe('Греция');
    expect(countryDisplayName('GR', 'uk')).toBe('Греція');
    expect(countryDisplayName('GR', 'tr')).toBe('Yunanistan');
    expect(countryDisplayName('GR', 'uz')).toBe('Gretsiya');
    expect(countryDisplayName('GR', 'zh')).toBe('希腊');

    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'fr')).toContain('tl=fr');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'de')).toContain('tl=de');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'ru')).toContain('tl=ru');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'uk')).toContain('tl=uk');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'tr')).toContain('tl=tr');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'uz')).toContain('tl=uz');
    expect(buildTranslateUrl('https://example.org/brochure.pdf', 'zh')).toContain('tl=zh-CN');
  });

  it('preserves new AppLang codes in cleanFeedback', () => {
    expect(cleanFeedback({ kind: 'idea', text: 'Great app', lang: 'fr' })?.lang).toBe('fr');
    expect(cleanFeedback({ kind: 'bug', text: 'Bug report', lang: 'de-DE' })?.lang).toBe('de');
    expect(cleanFeedback({ kind: 'other', text: 'Hola', lang: 'es' })?.lang).toBe('es');
    expect(cleanFeedback({ kind: 'idea', text: 'Привет', lang: 'ru' })?.lang).toBe('ru');
    expect(cleanFeedback({ kind: 'idea', text: 'Привіт', lang: 'uk-UA' })?.lang).toBe('uk');
    expect(cleanFeedback({ kind: 'idea', text: 'Merhaba', lang: 'tr-TR' })?.lang).toBe('tr');
    expect(cleanFeedback({ kind: 'idea', text: 'Salom', lang: 'uz-Latn-UZ' })?.lang).toBe('uz');
    expect(cleanFeedback({ kind: 'idea', text: '你好世界', lang: 'zh-CN' })?.lang).toBe('zh');
  });
});
