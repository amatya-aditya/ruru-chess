/**
 * Local profile (Elo, title, female player) and OTB tab favorites: localStorage only, 0 network.
 * Favorites store the catalog `id`, which remains stable across updates.
 */
import { parseOtbTitle, type OtbProfile } from '../../core/otb.ts';

const PROFILE_KEY = 'kb.otb.profile';
const FAVORITES_KEY = 'kb.otb.favorites';

export function loadOtbProfile(): OtbProfile & { myAge: number | null } {
  try {
    const r = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Record<string, unknown> | null;
    const elo = r?.myElo;
    const age = r?.myAge;
    return {
      myElo: typeof elo === 'number' && Number.isFinite(elo) && elo >= 0 ? elo : null,
      myTitle: parseOtbTitle(r?.myTitle),
      isWoman: r?.isWoman === true,
      myAge: typeof age === 'number' && Number.isFinite(age) && age >= 4 && age <= 120 ? Math.floor(age) : null,
    };
  } catch {
    return { myElo: null, myTitle: null, isWoman: false, myAge: null };
  }
}

export function saveOtbProfile(p: OtbProfile): void {
  try {
    const myAge = typeof p.myAge === 'number' && Number.isFinite(p.myAge) && p.myAge >= 4 && p.myAge <= 120 ? Math.floor(p.myAge) : null;
    if (p.myElo === null && myAge === null && !p.myTitle && !p.isWoman) localStorage.removeItem(PROFILE_KEY);
    else localStorage.setItem(PROFILE_KEY, JSON.stringify({ myElo: p.myElo, myTitle: p.myTitle, isWoman: p.isWoman, myAge }));
  } catch {
    // full or disabled storage: profile lasts only until close
  }
}

export function loadOtbFavorites(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);
  } catch {
    return new Set();
  }
}

export function saveOtbFavorites(ids: ReadonlySet<string>): void {
  try {
    if (ids.size) localStorage.setItem(FAVORITES_KEY, JSON.stringify([...ids]));
    else localStorage.removeItem(FAVORITES_KEY);
  } catch {
    // same as above
  }
}
