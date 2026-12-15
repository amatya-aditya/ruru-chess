/** Puzzle themes (src/data/puzzle-themes.json): Greek/English names, th1/th2 bitmask bits, rating weights. */
import fs from 'node:fs';
import type { WeightClass } from '../../core/glicko2.ts';

export interface ThemeDef {
  key: string;
  /** bit in mask (0-51 in th1, 52+ in th2); null for virtual themes (mix, playerGames) */
  bit: number | null;
  group: string;
  cat: string;
  weight: WeightClass;
  /** whether it counts in the performance dashboard (PuzzleDashboard.relevantThemes) */
  dashboard: boolean;
  el: string;
  en: string;
  descEl: string;
  descEn: string;
}

interface ThemeFile {
  groups: Record<string, { el: string; en: string }>;
  categories: Record<string, { el: string; en: string }>;
  difficulty: Record<string, { delta: number; el: string; en: string }>;
  themes: ThemeDef[];
}

const DATA = JSON.parse(fs.readFileSync(new URL('../../data/puzzle-themes.json', import.meta.url), 'utf8')) as ThemeFile;

export const THEMES: readonly ThemeDef[] = DATA.themes;
export const THEME_GROUPS = DATA.groups;
export const THEME_CATEGORIES = DATA.categories;
export const DIFFICULTIES = DATA.difficulty;
export const BY_KEY = new Map(THEMES.map((t) => [t.key, t]));
const BY_BIT: (ThemeDef | undefined)[] = [];
for (const t of THEMES) if (t.bit !== null) BY_BIT[t.bit] = t;

/** Bits per mask: 52 so values stay safe JavaScript integers (< 2^53). */
export const BITS_PER_MASK = 52;

/** Key-to-bit map (for workers). */
export const themeBits = (): Record<string, number> => Object.fromEntries(THEMES.filter((t) => t.bit !== null).map((t) => [t.key, t.bit as number]));

export interface Mask {
  m1: number;
  m2: number;
}

/** Mask from bit index (arithmetic, not bitwise: JS bitwise operators are 32-bit). */
export function addBit(mask: Mask, bit: number): void {
  if (bit < BITS_PER_MASK) {
    const v = 2 ** bit;
    if (Math.floor(mask.m1 / v) % 2 === 0) mask.m1 += v;
  } else {
    const v = 2 ** (bit - BITS_PER_MASK);
    if (Math.floor(mask.m2 / v) % 2 === 0) mask.m2 += v;
  }
}

export const hasBit = (m: number, bit: number): boolean => Math.floor(m / 2 ** bit) % 2 === 1;

/** Masks from theme keys; unknown keys are returned separately. */
export function maskOf(keys: readonly string[]): Mask & { unknown: string[] } {
  const mask = { m1: 0, m2: 0, unknown: [] as string[] };
  for (const k of keys) {
    const t = BY_KEY.get(k);
    if (t && t.bit !== null) addBit(mask, t.bit);
    else if (!t) mask.unknown.push(k);
  }
  return mask;
}

/** Theme keys from bitmasks. */
export function keysOf(th1: number, th2: number): string[] {
  const out: string[] = [];
  let a = th1;
  for (let b = 0; a > 0 && b < BITS_PER_MASK; b++) {
    if (a % 2 === 1) {
      const t = BY_BIT[b];
      if (t) out.push(t.key);
      a -= 1;
    }
    a /= 2;
  }
  let c = th2;
  for (let b = 0; c > 0 && b < BITS_PER_MASK; b++) {
    if (c % 2 === 1) {
      const t = BY_BIT[b + BITS_PER_MASK];
      if (t) out.push(t.key);
      c -= 1;
    }
    c /= 2;
  }
  return out;
}

/** List of set bits (for per-theme counts). */
export function bitsOf(th1: number, th2: number, out: number[] = []): number[] {
  out.length = 0;
  let a = th1;
  for (let b = 0; a > 0; b++) {
    if (a % 2 === 1) {
      out.push(b);
      a -= 1;
    }
    a /= 2;
  }
  let c = th2;
  for (let b = 0; c > 0; b++) {
    if (c % 2 === 1) {
      out.push(b + BITS_PER_MASK);
      c -= 1;
    }
    c /= 2;
  }
  return out;
}

export interface ThemeName {
  key: string;
  el: string;
  en: string;
}

/** Theme name in Greek and English (for all API responses). */
export function themeName(key: string): ThemeName {
  const t = BY_KEY.get(key);
  return { key, el: t?.el ?? key, en: t?.en ?? key };
}

export const themeNames = (keys: readonly string[]): ThemeName[] => keys.map(themeName);

/**
 * Rating weight category from the session's theme (Lichess angle). With multiple themes,
 * picks the most "telling" one (lowest win weight) to prevent easy rating farming.
 */
export function weightClassOf(angle: readonly string[]): WeightClass {
  const order: WeightClass[] = ['obvious', 'hinting', 'neutral', 'mix'];
  let best: WeightClass = 'mix';
  for (const k of angle) {
    const t = BY_KEY.get(k);
    const w = t ? t.weight : 'mix';
    if (order.indexOf(w) < order.indexOf(best)) best = w;
  }
  return best;
}
