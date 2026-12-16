/**
 * Opening training: repertoire tree built from a database's games (including
 * variations), spaced repetition per position (Leitner system), and opponent move
 * selection. The server builds the tree; the browser runs the training.
 */
import { F_NULL, Position, START_FEN } from './chess.ts';
import { TK_COMMENT, TK_NAG, TK_VEND, TK_VSTART, tokenToMove } from './codec.ts';
import type { Shape } from './game.ts';
import { NAG_SYMBOLS } from './nag.ts';
import { parseComment } from './pgn.ts';

/** A move edge in the training tree. */
export interface TrainMove {
  uci: string;
  san: string;
  /** occurrences (games and variations) */
  n: number;
  /** how many times this was the main line (not a variation) */
  main: number;
  /** how many times annotated with ?, ??, or ?! */
  q: number;
  /** position key after the move */
  to: string;
  /** comment after the move (first one found) */
  c?: string;
  /** annotation symbols (NAGs such as !, !?, +=, N) */
  nags?: number[];
  /** board arrows / highlighted squares from [%cal] and [%csl] */
  shapes?: Shape[];
  /** outside opening theory where theory has moves (withTheory) */
  off?: boolean;
}

/**
 * Opening theory as the judge (the explorer's named lines, `book`: moves per position). Where theory has moves for a
 * position of the tree: on the user's turn its moves are the answers (those the user played first, then the rest, most
 * named lines first) and the user's other moves count as wrong (`off`, marked bad); on the opponent's turn every move
 * stays playable, those outside theory marked `off`. Positions past theory keep the moves of the games.
 */
export function withTheory(tree: TrainTree, book: ReadonlyMap<string, ReadonlyArray<{ uci: string; san: string; to: string }>>, userFirst: boolean): TrainTree {
  const nodes: Record<string, TrainMove[]> = {};
  // positions of the named lines: a move into one is theory, even by another move order
  const known = new Set<string>();
  for (const [k, list] of book) {
    known.add(k);
    for (const b of list) known.add(b.to);
  }
  // side to move per position, from the root (a hash includes the side to move, so transpositions agree)
  const userTurn = new Map([[tree.root, userFirst]]);
  const queue = [tree.root];
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i];
    const mine = userTurn.get(key)!;
    const own = tree.nodes[key];
    if (!own?.length) continue;
    for (const m of own) {
      if (userTurn.has(m.to)) continue;
      userTurn.set(m.to, !mine);
      queue.push(m.to);
    }
    const theory = book.get(key);
    if (!theory?.length) {
      nodes[key] = own;
      continue;
    }
    const inBook = (m: TrainMove) => known.has(m.to);
    if (!mine) {
      nodes[key] = own.map((m) => (inBook(m) ? m : { ...m, off: true }));
      continue;
    }
    const off = own.filter((m) => !inBook(m)).map((m) => ({ ...m, q: m.n, off: true }));
    const unplayed = theory.filter((b) => !own.some((m) => m.uci === b.uci)).map((b): TrainMove => ({ uci: b.uci, san: b.san, n: 0, main: 0, q: 0, to: b.to }));
    nodes[key] = [...own.filter(inBook), ...unplayed, ...off];
  }
  return { ...tree, nodes };
}

export interface TrainTree {
  /** hashKey and FEN of the starting position */
  root: string;
  rootFen: string;
  /** position -> moves, main line first (only positions with continuations) */
  nodes: Record<string, TrainMove[]>;
  /** built from games (with variations) or from the position index (large databases) */
  source: 'games' | 'index';
  games: number;
  /** truncated at the node limit */
  truncated: boolean;
  /** kept only lines with probability >= MIN_P */
  pruned?: boolean;
  /** My Games: only the games where the user played the trained colour */
  mine?: boolean;
}

const BAD_NAGS = new Set([2, 4, 6]);
const byMain = (a: TrainMove, b: TrainMove) => b.main - a.main || b.n - a.n;

/** Collects moves from all games in a database per position (transpositions merged by hash). */
export class TrainTreeBuilder {
  readonly nodes = new Map<string, Map<string, TrainMove>>();
  games = 0;
  private pos = new Position();

  /** Adds one game: main line and variations, up to `maxPly` half-moves from the start. */
  addGame(tokens: Uint16Array, comments: string[] | null, startFen: string | null, maxPly: number): void {
    const pos = this.pos;
    pos.setFen(startFen ?? START_FEN);
    this.games++;
    // moves of the current line (and their edges), variations pushed onto a stack
    const moves: number[] = [];
    const edges: Array<TrainMove | null> = [];
    const vars: Array<{ base: number; move: number; edge: TrainMove | null }> = [];
    let alt = false;
    let last: TrainMove | null = null;
    let lastMarked = false;
    for (let k = 0; k < tokens.length; k++) {
      const tk = tokens[k];
      if (tk < 0x8000) {
        const m = tokenToMove(pos, tk);
        if (!(m & F_NULL) && (pos.board[m & 0x7f] === 0 || !pos.isLegalPseudo(m))) break;
        const edge = !(m & F_NULL) && moves.length < maxPly ? this.record(m, !alt) : null;
        pos.makeMove(m);
        moves.push(m);
        edges.push(edge);
        last = edge;
        lastMarked = false;
        alt = false;
      } else if (tk === TK_VSTART) {
        // the variation is an alternative to the last move
        if (!moves.length) break;
        const move = moves.pop()!;
        const edge = edges.pop()!;
        pos.unmakeMove();
        vars.push({ base: moves.length, move, edge });
        alt = true;
        last = null;
      } else if (tk === TK_VEND) {
        const v = vars.pop();
        if (!v) break;
        while (moves.length > v.base) {
          pos.unmakeMove();
          moves.pop();
          edges.pop();
        }
        pos.makeMove(v.move);
        moves.push(v.move);
        edges.push(v.edge);
        last = v.edge;
        lastMarked = true;
        alt = false;
      } else if ((tk & 0xff00) === TK_NAG) {
        const nag = tk & 0xff;
        if (last && !lastMarked && BAD_NAGS.has(nag)) {
          last.q++;
          lastMarked = true;
        }
        if (last && NAG_SYMBOLS[nag]) {
          if (!last.nags) last.nags = [nag];
          else if (!last.nags.includes(nag) && last.nags.length < 3) last.nags.push(nag);
        }
      } else if (tk >= TK_COMMENT) {
        const raw = last ? comments?.[tk & 0x3fff] : undefined;
        if (raw) {
          const parsed = parseComment(raw);
          const text = parsed.text.trim();
          if (text && !last!.c) last!.c = text.length > 800 ? `${text.slice(0, 800)}…` : text;
          if (parsed.shapes.length && !last!.shapes) last!.shapes = parsed.shapes;
        }
      }
    }
  }

  private record(m: number, main: boolean): TrainMove {
    const pos = this.pos;
    const key = pos.hashKey();
    let node = this.nodes.get(key);
    if (!node) this.nodes.set(key, (node = new Map()));
    const uci = pos.moveToUci(m);
    let e = node.get(uci);
    if (!e) {
      const san = pos.san(m);
      pos.makeMove(m);
      const to = pos.hashKey();
      pos.unmakeMove();
      node.set(uci, (e = { uci, san, n: 0, main: 0, q: 0, to }));
    }
    e.n++;
    if (main) e.main++;
    return e;
  }

  /**
   * Extracts the subtree from `rootFen` up to `depth` plies (breadth-first, up to
   * `maxNodes` positions). If it overflows (e.g. a full-game database), keeps only
   * lines with probability >= MIN_P.
   */
  extract(rootFen: string, depth: number, maxNodes: number, white = true): TrainTree {
    const tree = this.bfs(rootFen, depth, maxNodes, 0, white);
    return tree.truncated ? this.bfs(rootFen, depth, maxNodes, MIN_P, white) : tree;
  }

  private bfs(rootFen: string, depth: number, maxNodes: number, minP: number, white: boolean): TrainTree {
    const start = Position.fromFen(rootFen);
    const root = start.hashKey();
    const nodes: Record<string, TrainMove[]> = {};
    const prob = new Map([[root, 1]]);
    let frontier = [root];
    let user = (start.turn === 0) === white;
    let count = 0;
    let truncated = false;
    for (let d = 0; d < depth && frontier.length && !truncated; d++) {
      const next: string[] = [];
      for (const key of frontier) {
        const node = this.nodes.get(key);
        if (!node) continue;
        if (count >= maxNodes) {
          truncated = true;
          break;
        }
        const list = [...node.values()].sort(byMain);
        const kept = minP ? pruneByChance(list, prob.get(key)!, user, minP) : list.map((e) => ({ e, p: 1 }));
        if (!kept.length) continue;
        nodes[key] = user ? list : kept.map((k) => k.e);
        count++;
        for (const { e, p } of kept) {
          const old = prob.get(e.to);
          if (old === undefined) {
            prob.set(e.to, p);
            next.push(e.to);
          } else if (p > old) prob.set(e.to, p);
        }
      }
      frontier = next;
      user = !user;
    }
    return { root, rootFen, nodes, source: 'games', games: this.games, truncated, pruned: minP > 0 };
  }
}

/** Minimum line probability for large trees. */
export const MIN_P = 0.005;

/**
 * Probability of each continuation: opponent moves are weighted by frequency; for the user,
 * the main reply keeps the position's probability and alternatives share weight by frequency.
 * Returns moves meeting `minP`.
 */
export function pruneByChance(list: TrainMove[], p: number, user: boolean, minP: number): Array<{ e: TrainMove; p: number }> {
  const total = list.reduce((s, e) => s + e.n, 0) || 1;
  const main = user ? list.find((e) => !isBadMove(e)) : undefined;
  return list.map((e) => ({ e, p: e === main ? p : (p * e.n) / total })).filter((k) => k.p >= minP);
}

/** Move annotated as a mistake (?, ??, ?!) in most of its occurrences. */
export const isBadMove = (m: TrainMove): boolean => m.q * 2 > m.n;

/** Valid replies in a position (excluding those marked as mistakes), main line first. */
export function answers(tree: TrainTree, key: string): TrainMove[] {
  return (tree.nodes[key] ?? []).filter((m) => !isBadMove(m));
}

// ---------------------------------------------------------------------------
// Spaced repetition

export interface CardStat {
  /** Leitner box (0 = again soon) */
  box: number;
  /** when it is next quizzed (ms) */
  due: number;
  ok: number;
  bad: number;
  last: number;
}

export type CardStats = Record<string, CardStat>;

const DAY = 86_400_000;
/** Interval per box, in days. */
export const BOX_DAYS = [0, 1, 3, 7, 16, 35, 80, 180];

/** New state of a position after an answer. A correct answer before due does not advance the box. */
export function review(s: CardStat | undefined, correct: boolean, now: number): CardStat {
  if (correct && s && s.due > now) return { ...s, ok: s.ok + 1, last: now };
  const box = correct ? Math.min(BOX_DAYS.length - 1, (s?.box ?? 0) + 1) : 0;
  return { box, due: now + BOX_DAYS[box] * DAY, ok: (s?.ok ?? 0) + (correct ? 1 : 0), bad: (s?.bad ?? 0) + (correct ? 0 : 1), last: now };
}

export type CardState = 'new' | 'due' | 'learning' | 'learned';

export function cardState(s: CardStat | undefined, now: number): CardState {
  if (!s) return 'new';
  if (s.due <= now) return 'due';
  return s.box >= 3 ? 'learned' : 'learning';
}

/**
 * Breadth-first traversal up to `depth` plies. On user turns, only the main
 * reply is followed; on opponent turns, all moves are followed.
 */
function walk(
  tree: TrainTree,
  start: string,
  userTurn: boolean,
  depth: number,
  visit: (key: string, userTurn: boolean) => void,
  reach?: (from: string, m: TrainMove) => void,
): void {
  let frontier = [start];
  const seen = new Set(frontier);
  let turn = userTurn;
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: string[] = [];
    for (const key of frontier) {
      visit(key, turn);
      const moves = turn ? answers(tree, key).slice(0, 1) : (tree.nodes[key] ?? []);
      for (const m of moves) {
        if (seen.has(m.to)) continue;
        seen.add(m.to);
        reach?.(key, m);
        next.push(m.to);
      }
    }
    frontier = next;
    turn = !turn;
  }
}

export interface TrainSummary {
  /** positions where the user is to move */
  total: number;
  fresh: number;
  due: number;
  learning: number;
  learned: number;
}

export function summarize(tree: TrainTree, userFirst: boolean, depth: number, stats: CardStats, now: number): TrainSummary {
  const out: TrainSummary = { total: 0, fresh: 0, due: 0, learning: 0, learned: 0 };
  walk(tree, tree.root, userFirst, depth, (key, userTurn) => {
    if (!userTurn || !answers(tree, key).length) return;
    out.total++;
    const st = cardState(stats[key], now);
    if (st === 'new') out.fresh++;
    else if (st === 'due') out.due++;
    else if (st === 'learning') out.learning++;
    else out.learned++;
  });
  return out;
}

/** The user positions `summarize` counts, in the same order, each with the moves that first reach it from the root. */
export function userPositions(tree: TrainTree, userFirst: boolean, depth: number): Array<{ key: string; path: TrainMove[] }> {
  const via = new Map<string, { from: string; m: TrainMove }>();
  const keys: string[] = [];
  walk(
    tree,
    tree.root,
    userFirst,
    depth,
    (key, userTurn) => {
      if (userTurn && answers(tree, key).length) keys.push(key);
    },
    (from, m) => via.set(m.to, { from, m }),
  );
  return keys.map((key) => {
    const path: TrainMove[] = [];
    for (let e = via.get(key); e; e = via.get(e.from)) path.unshift(e.m);
    return { key, path };
  });
}

/** Number of user positions (new or due for review) within `depth` plies of `key`. */
export function needIn(tree: TrainTree, key: string, userTurn: boolean, depth: number, stats: CardStats, now: number): number {
  let n = 0;
  walk(tree, key, userTurn, depth, (k, turn) => {
    if (!turn || !answers(tree, k).length) return;
    const st = cardState(stats[k], now);
    if (st === 'new' || st === 'due') n++;
  });
  return n;
}

type EngineScore = { cp: number | null; mate: number | null } | null | undefined;

/** Centipawns the side to move (`white` or not) gives away by reaching `after` instead of the engine's `best` line (both from White's view). */
export function evalLoss(best: EngineScore, after: EngineScore, white: boolean): number {
  const v = (l: EngineScore) => (l?.mate != null ? (l.mate > 0 ? 10000 - l.mate : -10000 - l.mate) : (l?.cp ?? 0));
  return (white ? 1 : -1) * (v(best) - v(after));
}

export type TrainMode = 'learn' | 'review' | 'random';

/**
 * Opponent move weighted by frequency. In "review" mode, lines with new or due
 * positions are preferred; mastered lines appear rarely. In "learn" mode, branches
 * with unlearned or due positions are strongly preferred, prioritizing main lines.
 */
export function pickOpponentMove(
  tree: TrainTree,
  key: string,
  opts: { stats: CardStats; now: number; depth: number; mode: TrainMode; rand?: () => number },
): TrainMove | null {
  const moves = tree.nodes[key];
  if (!moves?.length) return null;
  const weights = moves.map((m) => {
    if (opts.mode === 'random') return m.n;
    const need = needIn(tree, m.to, true, opts.depth - 1, opts.stats, opts.now);
    if (opts.mode === 'learn') {
      const mainBoost = m.main > 0 ? 1 + m.main : 1;
      return need > 0 ? mainBoost * (1 + Math.log2(1 + need)) : m.n * 0.05;
    }
    return m.n * (need > 0 ? 1 + Math.log2(1 + need) : 0.1);
  });
  let r = (opts.rand ?? Math.random)() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < moves.length; i++) {
    r -= weights[i];
    if (r < 0) return moves[i];
  }
  return moves[moves.length - 1];
}

/** Unique edge identifier for session branch tracking. */
export const branchEdgeKey = (fromKey: string, uci: string): string => `${fromKey}:${uci}`;

/** True if after opponent move `m` the user still has at least one valid repertoire move within `remDepth`. */
function hasUserReply(tree: TrainTree, m: TrainMove, remDepth: number): boolean {
  return remDepth > 0 && answers(tree, m.to).length > 0;
}

/**
 * Deterministic opponent move selection for systematic Learn mode (main lines first, then subvariations):
 * skips edges already explored in `visited` (and moves that revisit a position in `avoidKeys`),
 * preferring branches with unlearned/due user positions. Falls back to the main line if all were visited.
 */
export function pickSequentialOpponentMove(
  tree: TrainTree,
  key: string,
  opts: {
    stats: CardStats;
    now: number;
    depth: number;
    visited: ReadonlySet<string>;
    avoidKeys?: ReadonlySet<string>;
  },
): TrainMove | null {
  const moves = tree.nodes[key];
  if (!moves?.length) return null;
  const rem = opts.depth - 1;
  const fresh = moves.filter(
    (m) => !opts.visited.has(branchEdgeKey(key, m.uci)) && !opts.avoidKeys?.has(m.to),
  );
  const playableFresh = fresh.filter((m) => hasUserReply(tree, m, rem));
  const pool = playableFresh.length ? playableFresh : fresh;
  if (pool.length) {
    // Prefer the first unvisited branch (already sorted main line first) that has new/due user positions
    const needy = pool.find((m) => needIn(tree, m.to, true, rem, opts.stats, opts.now) > 0);
    return needy ?? pool[0];
  }
  // All outgoing moves were visited already: pick the first one with remaining due/new positions, else main line
  const nonCycle = moves.filter((m) => !opts.avoidKeys?.has(m.to));
  const fallbackPool = nonCycle.length ? nonCycle : moves;
  const needyAny = fallbackPool.find((m) => needIn(tree, m.to, true, rem, opts.stats, opts.now) > 0);
  return needyAny ?? fallbackPool[0];
}

export interface BacktrackTarget {
  /** Number of steps to keep from the start of the current line (the position right before `oppMove`). */
  prefixLen: number;
  /** The position key at `prefixLen` where the opponent branches. */
  key: string;
  /** Next unvisited opponent move at this branch point. */
  oppMove: TrainMove;
}

/**
 * Walks backward along the current line to find the nearest opponent branch point that still has an
 * unvisited playable subvariation (DFS branch backtracking). Returns null when every branch along
 * this path has been explored in `visited`.
 */
export function findBacktrackBranch(
  tree: TrainTree,
  steps: ReadonlyArray<{ fromKey: string; user: boolean }>,
  opts: {
    depth: number;
    stats: CardStats;
    now: number;
    visited: ReadonlySet<string>;
  },
): BacktrackTarget | null {
  for (let i = steps.length - 1; i >= 0; i--) {
    const st = steps[i];
    if (st.user) continue;
    const moves = tree.nodes[st.fromKey];
    if (!moves || moves.length < 2) continue;
    const rem = opts.depth - i - 1;
    const prefixKeys = new Set<string>(steps.slice(0, i + 1).map((s) => s.fromKey));
    const candidates = moves.filter(
      (m) =>
        !opts.visited.has(branchEdgeKey(st.fromKey, m.uci)) &&
        !prefixKeys.has(m.to) &&
        hasUserReply(tree, m, rem),
    );
    if (!candidates.length) continue;
    const needy = candidates.find((m) => needIn(tree, m.to, true, rem, opts.stats, opts.now) > 0);
    return { prefixLen: i, key: st.fromKey, oppMove: needy ?? candidates[0] };
  }
  return null;
}
