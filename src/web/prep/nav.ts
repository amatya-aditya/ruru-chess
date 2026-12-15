/**
 * Repertoire explorer navigation state: keeps the full played/selected line so stepping back
 * preserves the continuation until a different move branches off.
 */
export interface PrepNav {
  line: string[];
  ply: number;
}

export const EMPTY_NAV: PrepNav = { line: [], ply: 0 };

/** Replace the current line and jump to its end (e.g. tab switch or picking a common/weak line). */
export function setNavLine(line: string[]): PrepNav {
  return { line: [...line], ply: line.length };
}

/** Play a SAN move from `nav.ply`: step forward if it matches `line[ply]`, otherwise branch from `ply`. */
export function playNavMove(nav: PrepNav, san: string): PrepNav {
  if (nav.line[nav.ply] === san) return { line: nav.line, ply: nav.ply + 1 };
  const line = [...nav.line.slice(0, nav.ply), san];
  return { line, ply: line.length };
}

/** Move `ply` to a specific index within `[0, line.length]`. */
export function seekNav(nav: PrepNav, ply: number): PrepNav {
  const next = Math.max(0, Math.min(nav.line.length, ply));
  return next === nav.ply ? nav : { line: nav.line, ply: next };
}

/** Step forward (`delta > 0`) or backward (`delta < 0`) within the current line. */
export function stepNav(nav: PrepNav, delta: number): PrepNav {
  return seekNav(nav, nav.ply + delta);
}
