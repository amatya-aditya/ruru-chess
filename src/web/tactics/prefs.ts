/** Trainer preferences per "Improve" page (`ui.tactics`, `ui.tacticsEndgame`, `ui.tacticsStrategy`): mode, selection filters, Rush, Woodpecker, stats. */
import { NO_FILTERS, type Color, type PickFilters } from './api.ts';
import type { Section } from './sections.ts';

export type TacticsMode = 'rated' | 'review' | 'storm' | 'streak' | 'rush' | 'woodpecker' | 'daily';
export const MODES: TacticsMode[] = ['rated', 'review', 'storm', 'streak', 'rush', 'woodpecker', 'daily'];

export interface TacticsPrefs {
  mode: TacticsMode;
  filters: PickFilters;
  rush: '3' | '5' | 'survival';
  woodpecker: number | null;
  ratingSeries: 'standard' | 'blitz';
  days: number;
}

const DEFAULT_PREFS: TacticsPrefs = { mode: 'rated', filters: NO_FILTERS, rush: '3', woodpecker: null, ratingSeries: 'standard', days: 30 };

/** The preferences key for a page in `ui` (Tactics keeps `ui.tactics`). */
export const prefsKey = (section: Section = 'tactics'): string => (section === 'tactics' ? 'tactics' : section === 'endgame' ? 'tacticsEndgame' : 'tacticsStrategy');

/** Preferences for a page from `ui` (unknown values -> default). */
export function readTacticsPrefs(ui: Record<string, unknown> | undefined | null, section: Section = 'tactics'): TacticsPrefs {
  const raw = (ui?.[prefsKey(section)] ?? {}) as Partial<TacticsPrefs> & { filters?: Partial<PickFilters> };
  const f: Partial<PickFilters> = raw.filters ?? {};
  const color: '' | Color = f.color === 'white' || f.color === 'black' ? f.color : '';
  return {
    mode: MODES.includes(raw.mode as TacticsMode) ? (raw.mode as TacticsMode) : DEFAULT_PREFS.mode,
    filters: {
      difficulty: typeof f.difficulty === 'string' ? f.difficulty : NO_FILTERS.difficulty,
      themes: Array.isArray(f.themes) ? f.themes.filter((x): x is string => typeof x === 'string') : [],
      match: f.match === 'all' ? 'all' : 'any',
      opening: typeof f.opening === 'string' ? f.opening : '',
      color,
      source: typeof f.source === 'string' && /^[a-z0-9-]{1,40}$/.test(f.source) && f.source !== 'lichess' ? f.source : '',
    },
    rush: raw.rush === '5' || raw.rush === 'survival' ? raw.rush : '3',
    woodpecker: typeof raw.woodpecker === 'number' ? raw.woodpecker : null,
    ratingSeries: raw.ratingSeries === 'blitz' ? 'blitz' : 'standard',
    days: typeof raw.days === 'number' ? raw.days : 30,
  };
}

/** Number of active filters (for the button badge). */
export function activeFilters(f: PickFilters): number {
  return (f.difficulty !== 'normal' && f.difficulty !== 'standard' ? 1 : 0) + (f.themes.length ? 1 : 0) + (f.opening ? 1 : 0) + (f.color ? 1 : 0) + (f.source ? 1 : 0);
}

/**
 * Rated difficulty levels (matching `difficulty` in `src/data/puzzle-themes.json`): offset from
 * your rating. "Standard" comes first: plain tactics like the previous version (see `effectiveFilters`).
 */
export const DIFFICULTY_LEVELS: Array<{ key: string; delta: number; el: string; en: string }> = [
  { key: 'standard', delta: 0, el: 'Στάνταρ', en: 'Standard' },
  { key: 'easiest', delta: -600, el: 'Πολύ εύκολο', en: 'Easiest' },
  { key: 'easier', delta: -300, el: 'Εύκολο', en: 'Easier' },
  { key: 'normal', delta: 0, el: 'Κανονικό', en: 'Normal' },
  { key: 'harder', delta: 300, el: 'Δύσκολο', en: 'Harder' },
  { key: 'hardest', delta: 600, el: 'Πολύ δύσκολο', en: 'Hardest' },
];

/** Difficulty scale (excluding "Standard", which is not a tier). */
export const DIFFICULTY_SCALE = DIFFICULTY_LEVELS.filter((d) => d.key !== 'standard');

/**
 * Filters sent for rated / practice mode on a page. In "Standard": plain tactics like the
 * previous version, around your rating, from the main collection (otherwise from the page's collection),
 * without themes, opening, or color. In Endgames, only endgames from the main collection.
 */
export function effectiveFilters(f: PickFilters, o: { section: Section; usesMain: boolean; chosen: string; fallback: string }): PickFilters {
  const base: PickFilters = f.difficulty === 'standard' ? { ...NO_FILTERS, difficulty: 'standard', source: o.usesMain ? '' : o.chosen || o.fallback } : { ...f, source: o.chosen || o.fallback };
  if (o.section !== 'endgame' || base.source) return base;
  return { ...base, themes: base.themes.includes('endgame') ? base.themes : ['endgame', ...base.themes], match: 'all' };
}
