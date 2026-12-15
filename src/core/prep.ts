/**
 * "Opponent Prep": shared helpers for server and UI (zero dependencies).
 * - time control category (bullet / blitz / rapid / classical / daily) and source (Lichess / Chess.com / OTB) of a game
 * - unified opponent name across games (Lichess / Chess.com username is normalized to their name)
 * - repertoire tree: moves from their games, with score from their perspective
 */

export const PREP_SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const;
export type PrepSpeed = (typeof PREP_SPEEDS)[number];
export type PrepSource = 'lichess' | 'chesscom' | 'otb';

/** Lichess thresholds: estimated duration = base + 40 × increment (seconds). */
export function speedOfTimeControl(tc: string | undefined): PrepSpeed | null {
  const t = (tc ?? '').trim();
  if (!t || t === '?') return null;
  if (t === '-' || /^\d+\/\d+$/.test(t)) return 'daily';
  const m = /^(\d+)(?:\+(\d+))?/.exec(t.split(':')[0].replace(/^\d+\//, ''));
  if (!m) return null;
  const est = Number(m[1]) + 40 * Number(m[2] ?? 0);
  if (est < 180) return 'bullet';
  if (est < 480) return 'blitz';
  if (est < 1500) return 'rapid';
  return 'classical';
}

/** Game time control category: inferred from TimeControl, otherwise from tournament name (OTB: classical, unless marked rapid / blitz). */
export function prepSpeed(h: Record<string, string | undefined>): PrepSpeed {
  const byTc = speedOfTimeControl(h.TimeControl);
  if (byTc) return byTc;
  const ev = (h.Event ?? '').toLowerCase();
  if (/corr|daily|iccf/.test(ev)) return 'daily';
  if (/bullet/.test(ev)) return 'bullet';
  if (/blitz|armageddon/.test(ev)) return 'blitz';
  if (/rapid|active|quick/.test(ev)) return 'rapid';
  return 'classical';
}

/** Game source from Site / Event tags. */
export function prepSource(h: Record<string, string | undefined>): PrepSource {
  const site = `${h.Site ?? ''} ${h.Link ?? ''}`.toLowerCase();
  if (site.includes('lichess.org')) return 'lichess';
  if (site.includes('chess.com') || /^live chess|^let's play/i.test(h.Event ?? '')) return 'chesscom';
  return 'otb';
}

/** Name safe for a PGN tag (strips quotes and \). */
export function cleanPlayerName(s: string): string {
  return s.replace(/["\\\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * Unified name: in each PGN game, the White / Black tag matching `user` (case-insensitive) is replaced with
 * `name`. The account username is preserved in WhiteAccount / BlackAccount tags to show its origin.
 */
export function renameInPgn(pgn: string, user: string, name: string): string {
  const u = user.toLowerCase();
  const clean = cleanPlayerName(name);
  if (!clean) return pgn;
  return pgn.replace(/^\[(White|Black) "([^"]*)"\][ \t]*$/gm, (line, side: string, value: string) =>
    value.toLowerCase() === u ? `[${side} "${clean}"]\n[${side}Account "${value}"]` : line,
  );
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ');
const words = (s: string) => fold(s).split(/[\s,.\-'’()]+/).filter(Boolean);

/**
 * Matches a name against the query just like the database: every query word is a prefix of a name word, in
 * any order ("Magnus Carlsen" = "Carlsen, Magnus", "Carlsen M").
 */
export function nameMatches(query: string, name: string): boolean {
  const q = words(query);
  const n = words(name);
  return q.length > 0 && q.every((w) => n.some((x) => x.startsWith(w)));
}

/** Same name (ignoring accents, case, and whitespace). */
export function sameName(a: string | undefined, b: string): boolean {
  return Boolean(a) && words(a!).join(' ') === words(b).join(' ');
}

// ---------------------------------------------------------------------------
// repertoire tree

/** Tree node: move (SAN), game count, opponent wins / draws / losses, most recent date (yyyymmdd). */
export interface PrepNode {
  m: string;
  n: number;
  w: number;
  d: number;
  l: number;
  last: number;
  c?: PrepNode[];
}

export const newRoot = (): PrepNode => ({ m: '', n: 0, w: 0, d: 0, l: 0, last: 0 });

/** Adds a game: `score` 1 / 0.5 / 0 from the opponent's perspective (null: no result). */
export function addLine(root: PrepNode, sans: string[], score: number | null, date: number): void {
  const bump = (x: PrepNode) => {
    x.n++;
    if (score === 1) x.w++;
    else if (score === 0.5) x.d++;
    else if (score === 0) x.l++;
    if (date > x.last) x.last = date;
  };
  bump(root);
  let node = root;
  for (const m of sans) {
    node.c ??= [];
    let next = node.c.find((x) => x.m === m);
    if (!next) {
      next = { m, n: 0, w: 0, d: 0, l: 0, last: 0 };
      node.c.push(next);
    }
    bump(next);
    node = next;
  }
}

/**
 * Keeps the tree compact for the UI: keeps all moves up to `keepAll` plies, deeper only those played ≥ 2 times;
 * caps continuations per node at `maxChildren`, most frequent first.
 */
export function pruneTree(node: PrepNode, keepAll = 4, maxChildren = 12, depth = 0): PrepNode {
  if (!node.c) return node;
  node.c = node.c
    .filter((x) => depth < keepAll || x.n >= 2)
    .sort((a, b) => b.n - a.n || b.last - a.last)
    .slice(0, maxChildren);
  for (const x of node.c) pruneTree(x, keepAll, maxChildren, depth + 1);
  if (!node.c.length) delete node.c;
  return node;
}

/** Opponent's percentage score (null if no decided games). */
export function scorePct(x: Pick<PrepNode, 'w' | 'd' | 'l'>): number | null {
  const t = x.w + x.d + x.l;
  return t ? Math.round(((x.w + x.d / 2) / t) * 100) : null;
}

/** Tree line entry, for the "Most frequent lines" and "Weaknesses" lists. */
export interface PrepLine {
  sans: string[];
  node: PrepNode;
}

/**
 * Weaknesses: positions where the opponent has played ≥ `min` games and scores ≤ `maxPct`%, worst first
 * (preferring the deepest line that is not merely a continuation of an already worse one).
 */
export function weakLines(root: PrepNode, min = 3, maxPct = 40, limit = 8): PrepLine[] {
  const out: PrepLine[] = [];
  const walk = (node: PrepNode, path: string[]) => {
    for (const x of node.c ?? []) {
      const p = [...path, x.m];
      const pct = scorePct(x);
      if (p.length >= 2 && x.n >= min && pct !== null && pct <= maxPct) out.push({ sans: p, node: x });
      walk(x, p);
    }
  };
  walk(root, []);
  const under = (a: PrepLine, b: PrepLine) => b.sans.length < a.sans.length && a.sans.slice(0, b.sans.length).join(' ') === b.sans.join(' ');
  // a line that merely extends another with the same games adds nothing new; and a line with a more
  // specific continuation that is equally weak or weaker beneath it is shown via that continuation
  const kept = out.filter(
    (a) => !out.some((b) => b !== a && ((under(a, b) && b.node.n === a.node.n) || (under(b, a) && (scorePct(b.node) ?? 100) <= (scorePct(a.node) ?? 0)))),
  );
  return kept.sort((a, b) => (scorePct(a.node) ?? 0) - (scorePct(b.node) ?? 0) || b.node.n - a.node.n).slice(0, limit);
}

/** Main line: the most frequent continuation at each node, while it has ≥ `min` games. */
export function mainLine(root: PrepNode, min = 2, maxPlies = 12): string[] {
  const out: string[] = [];
  let node = root;
  while (node.c?.length && out.length < maxPlies) {
    const best = node.c[0];
    if (best.n < min) break;
    out.push(best.m);
    node = best;
  }
  return out;
}

/** Formatted line text: "1.e4 c5 2.♘f3" from plies starting at the initial position. */
export function lineText(sans: string[], fig: (san: string) => string = (s) => s): string {
  return sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.${fig(s)}` : fig(s))).join(' ');
}

// ---------------------------------------------------------------------------
// prep state shared between server and UI

/** Form time control options (daily is kept for legacy preps and the report). */
export const PREP_PICK_SPEEDS = ['classical', 'rapid', 'blitz', 'bullet'] as const satisfies readonly PrepSpeed[];
/** The three sources, matching the row order in the form. */
export const PREP_SOURCES = ['otb', 'lichess', 'chesscom'] as const satisfies readonly PrepSource[];
export type PrepColor = 'both' | 'white' | 'black';

/** Common filters applied across all sources. */
export interface PrepOpts {
  speeds: PrepSpeed[];
  /** only games from the last N months (0: all) */
  months: number;
  /** "After..." YYYY-MM-DD, instead of months */
  after?: string;
  /** total across all sources, not per source (0: all) */
  max: number;
  rated: boolean;
  color: PrepColor;
}

export const PREP_DEFAULTS: PrepOpts = { speeds: ['classical', 'rapid', 'blitz'], months: 0, max: 250, rated: true, color: 'both' };

export interface FidePlayer {
  id: number;
  name: string;
  federation: string;
  year?: number | null;
  title?: string | null;
  standard?: number;
  rapid?: number;
  blitz?: number;
}

/** Opponent in local databases: matching player names are re-resolved on each run. */
export interface PrepOtb {
  name: string;
  fideId?: number;
  /** names added by the user from "Maybe also" */
  extra?: string[];
}

/** Suggestion in the FIDE / OTB field. */
export interface OtbSuggestion {
  name: string;
  fideId?: number;
  /** max game count in a single database (exact total is computed after selection) */
  games: number;
  maxElo: number;
  first: number;
  last: number;
  /** only set when searching by FIDE ID */
  fide?: FidePlayer;
}

/** Everything found across databases for the player selected by the user. */
export interface OtbMatch {
  fideId?: number;
  games: number;
  last: number;
  dbs: string[];
  names: string[];
  /** similar names not auto-selected */
  maybe: Array<{ name: string; games: number }>;
  /** namesakes: multiple FIDE IDs sharing the same name */
  namesakes: Array<{ id: number; games: number }>;
}

export interface PrepInfo {
  id: string;
  /** the opponent's name, as written across all games in their prep database */
  name: string;
  dbId: string;
  lichess?: string;
  chesscom?: string;
  otb?: PrepOtb;
  /** FIDE player profile (from Lichess), with ratings as of the last update */
  fide?: FidePlayer;
  /** legacy preps: the databases and exact names previously chosen by the user */
  locals?: Array<{ dbId: string; players: string[] }>;
  opts: PrepOpts;
  counts: { lichess: number; chesscom: number; local: number };
  at: number;
  error?: string | null;
}

export interface PrepSourceProgress {
  state: 'running' | 'done' | 'error' | 'cancelled';
  /** games matching the filters */
  found: number;
  /** Chess.com: month currently being fetched */
  month?: string;
  /** rate, auth, notfound, net */
  error?: string;
}

export interface PrepProgress {
  id: string;
  phase: 'running' | 'done' | 'error' | 'cancelled';
  /** games imported during this run */
  added: number;
  sources: Partial<Record<PrepSource, PrepSourceProgress>>;
}

/** Period start cutoff: YYYYMMDD for databases and ms for sites (0: all). */
export function periodStart(o: Pick<PrepOpts, 'months' | 'after'>, now = new Date()): { day: number; ms: number } {
  let y: number;
  let m: number;
  let d: number;
  if (o.after) [y, m, d] = o.after.split('-').map(Number);
  else if (o.months) {
    const at = new Date(now.getFullYear(), now.getMonth() - o.months, now.getDate());
    [y, m, d] = [at.getFullYear(), at.getMonth() + 1, at.getDate()];
  } else return { day: 0, ms: 0 };
  return { day: y * 10000 + m * 100 + d, ms: Date.UTC(y, m - 1, d) };
}

/** Within the date range? Partial dates (2026.??.??) pass if they could overlap; missing year only passes for "All". */
export function inPeriod(date: number, startDay: number): boolean {
  if (!startDay) return true;
  if (date < 10000) return false;
  const month = Math.floor(date / 100) % 100;
  return Math.floor(date / 10000) * 10000 + (month || 12) * 100 + (date % 100 || 31) >= startDay;
}

/**
 * Total limit distribution: equal shares, reallocating unused quota from one source to the others (single source gets all).
 * Prevents sparse OTB games from being drowned out by more recent online games.
 */
export function shareLimit(avail: number[], max: number): number[] {
  const out = avail.map(() => 0);
  let left = max;
  while (left > 0) {
    const open = avail.map((_, i) => i).filter((i) => out[i] < avail[i]);
    if (!open.length) break;
    const each = Math.max(1, Math.floor(left / open.length));
    for (const i of open) {
      const n = Math.min(each, avail[i] - out[i], left);
      out[i] += n;
      left -= n;
    }
  }
  return out;
}

/** Words of a name, lowercased and stripped of accents. */
export const nameParts = words;
/** Same key for "Carlsen, Magnus", "Carlsen Magnus", and "Magnus Carlsen". */
export const personKey = (name: string): string => words(name).sort().join(' ');

// ---------------------------------------------------------------------------
// duplicate games

/** Summary of an opponent's game with the fields needed for deduplication. */
export interface GameId {
  color: 'white' | 'black';
  /** opponent faced */
  opp: string;
  date: number;
  result: number;
  /** main line, stripped of comments and variations */
  moves: number[];
  /** site game ID (Lichess / Chess.com), when present */
  key?: string | null;
}

/** Lichess or Chess.com game ID extracted from Site / Link tags. */
export function siteGameKey(h: Record<string, string | undefined>): string | null {
  for (const v of [h.Link, h.Site]) {
    if (!v) continue;
    // both Lichess URL formats: /<id> (legacy) and /game/<id> (current)
    const li = /lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/.exec(v);
    if (li) return `li:${li[1]}`;
    const cc = /chess\.com\/(?:analysis\/)?(?:game\/)?(live|daily)\/(?:game\/)?(\d+)/.exec(v);
    if (cc) return `cc:${cc[1]}:${cc[2]}`;
  }
  return null;
}

const yearOf = (d: number) => Math.floor(d / 10000);
const monthOf = (d: number) => Math.floor(d / 100) % 100;
const dayOf = (d: number) => d % 100;

/**
 * Matches the same game across two sources. Avoids "ECO + date + moves": ECO and date often differ across databases,
 * the final move is frequently missing, and short draws with identical moves can be distinct games.
 */
export function sameGame(a: GameId, b: GameId): boolean {
  if (a.key && b.key) return a.key === b.key;
  if (a.color !== b.color) return false;
  const n = Math.min(a.moves.length, b.moves.length);
  if (!n) return false;
  let common = 0;
  while (common < n && a.moves[common] === b.moves[common]) common++;
  if (common < n - 2) return false;
  const identical = common === a.moves.length && common === b.moves.length;
  const nearYear = !yearOf(a.date) || !yearOf(b.date) || Math.abs(yearOf(a.date) - yearOf(b.date)) <= 1;
  const sameDate = [yearOf, monthOf, dayOf].every((part) => !part(a.date) || !part(b.date) || part(a.date) === part(b.date));
  // full game move by move: opponent's name may vary (Gkoumas / Goumas, married name)
  if (identical && nearYear && (n >= 80 || (n >= 40 && sameDate && a.result === b.result))) return true;
  const wa = words(a.opp);
  const wb = words(b.opp);
  // one player's surname matches within the other's name ("Arnaudov, Petar G" = "Arnaudov, G. Petar")
  if (wa.length && wb.length && !wb.includes(wa[0]) && !wa.includes(wb[0])) return false;
  if (n >= 40) return nearYear;
  if (identical && n >= 16 && dayOf(a.date) && dayOf(b.date) && Math.abs(a.date - b.date) <= 1) return true;
  return sameDate && (identical || (n >= 12 && a.result === b.result));
}

/** Deduplicated game set (fast: only compares games sharing the same opening moves). */
export class GameSet<T extends GameId> {
  private byKey = new Map<string, T>();
  private byStart = new Map<string, T[]>();

  /** Returns the matching game if already present; otherwise inserts it and returns null. */
  add(g: T): T | null {
    const byId = g.key ? this.byKey.get(g.key) : undefined;
    if (byId) return byId;
    const start = `${g.color}:${g.moves.slice(0, 8).join('.')}`;
    let list = this.byStart.get(start);
    const hit = list?.find((x) => sameGame(x, g));
    if (hit) return hit;
    if (!list) this.byStart.set(start, (list = []));
    list.push(g);
    if (g.key) this.byKey.set(g.key, g);
    return null;
  }
}
