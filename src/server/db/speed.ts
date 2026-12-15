/**
 * Time control category per tournament: classical, rapid, blitz (including bullet/armageddon), or correspondence.
 * Large databases (e.g. Lumbra's Gigabase) rarely have TimeControl (≈3%), so the primary signal is
 * the tournament name; when present, the game tag (Mode / TimeControl) takes precedence.
 * TimeControl thresholds follow FIDE: time for 60 moves ≤ 10′ blitz, < 60′ rapid, otherwise classical.
 */
import { searchKey } from '../text.ts';

export const SPEED_CLASSICAL = 1;
export const SPEED_RAPID = 2;
export const SPEED_BLITZ = 4;
export const SPEED_CORR = 8;
export const SPEED_ALL = SPEED_CLASSICAL | SPEED_RAPID | SPEED_BLITZ | SPEED_CORR;

const CORR_RE = /\bcorr|iccf|ficgs|fernschach|\bfern\b|e-?mail|\blss\b|correspond|iecg|iecc|webchess|\bcc[- ]?ch|postal|\bkorr|αλληλογραφ|ταχυδρομ/;
const BLITZ_RE = /blitz|bullet|lightning|armageddon|speed ?chess|titled tue|titled arena|блиц|μπλιτ/;
const RAPID_RE = /rapid|quick ?play|\bquick\b|\bactive\b|aktiv|schnell|snabb|быстр|ραπιντ|ταχυ/;

/** Speed inferred from tournament name (bitmask; 0 = unknown). "Rapid & Blitz" -> both. */
export function eventNameSpeed(name: string): number {
  const s = searchKey(name);
  if (!s) return 0;
  if (CORR_RE.test(s)) return SPEED_CORR;
  return (BLITZ_RE.test(s) ? SPEED_BLITZ : 0) | (RAPID_RE.test(s) ? SPEED_RAPID : 0);
}

/**
 * Speed from TimeControl tag: "90+30" (minutes), "5400+30" / "180+2" (seconds; base > 120 =
 * seconds), "40/5400+30:1800+30" (first period counts), "3 mins +2 secs increment". 0 = unknown.
 */
export function timeControlSpeed(tc: string): number {
  const t = tc.trim().toLowerCase();
  if (!t || t === '-' || t === '?') return 0;
  let base: number;
  let inc = 0;
  const words = /(\d+(?:\.\d+)?)\s*min/.exec(t);
  if (words) {
    base = Number(words[1]) * 60;
    const s = /(\d+)\s*sec/.exec(t);
    inc = s ? Number(s[1]) : 0;
  } else {
    const first = t.split(':')[0].replace(/^\d+\//, '');
    const m = /^(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/.exec(first);
    if (!m) return 0;
    const b = Number(m[1]);
    base = b <= 120 ? b * 60 : b;
    inc = m[2] ? Number(m[2]) : 0;
  }
  if (!base && !inc) return 0;
  const total = base + 60 * inc;
  return total <= 600 ? SPEED_BLITZ : total < 3600 ? SPEED_RAPID : SPEED_CLASSICAL;
}

/** Name alone is decisive (correspondence or blitz/bullet): tags are not needed. */
export function nameDecides(byName: number): boolean {
  return byName === SPEED_CORR || (byName & SPEED_BLITZ) !== 0;
}

/**
 * Tournament speed: name matching correspondence or blitz/bullet (there is no correspondence bullet: online
 * "Daily Bullet Arena" events have an erroneous Mode Correspondence), then a game's tags (Mode,
 * TimeControl), then the remaining name (rapid), otherwise classical.
 */
export function eventSpeed(name: string, tags: Record<string, string> | null): number {
  const byName = eventNameSpeed(name);
  if (nameDecides(byName)) return byName;
  if (tags && /corr/i.test(tags.Mode ?? '')) return SPEED_CORR;
  const byTc = tags?.TimeControl ? timeControlSpeed(tags.TimeControl) : 0;
  return byTc || byName || SPEED_CLASSICAL;
}
