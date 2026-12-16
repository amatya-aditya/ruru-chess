/** Opening training: repertoire tree from a database and progress persistence. */
import fs from 'node:fs';
import path from 'node:path';
import { Position, START_FEN } from '../core/chess.ts';
import { TK_NULL, replayMainline, tokenToMove } from '../core/codec.ts';
import { EcoBook, type OpeningInfo } from '../core/eco.ts';
import { sanMoves } from '../core/openingTree.ts';
import { MIN_P, TrainTreeBuilder, pruneByChance, type CardStats, type TrainMove, type TrainTree } from '../core/training.ts';
import type { PositionIndex } from './db/posindex.ts';
import { GF_DELETED, type GameDatabase } from './db/store.ts';
import type { Router } from './http.ts';
import { HttpError, type Library } from './library.ts';
import { APP_DIR } from './paths.ts';

/** Up to this many games, the tree is built directly from the games (with variations, comments, symbols). */
const SMALL_DB = 20_000;
const MAX_NODES = 20_000;
const STATS_DIR = path.join(APP_DIR, 'training');

const fenPly = (fen: string) => {
  const f = fen.trim().split(/\s+/);
  return (Math.max(1, Number(f[5]) || 1) - 1) * 2 + (f[1] === 'b' ? 1 : 0);
};

/**
 * Large databases: tree built from precomputed index stats (positions with
 * ≥24 games). Valid user replies: moves with ≥5% of games; lines with
 * probability ≥ MIN_P (main lines go deep, rare ones are pruned early).
 */
function indexTree(index: PositionIndex, rootFen: string, white: boolean, depth: number, maxNodes: number, games: number): TrainTree {
  const rootKey = Position.fromFen(rootFen).hashKey();
  const nodes: Record<string, TrainMove[]> = {};
  const queue = [{ fen: rootFen, key: rootKey, d: 0 }];
  const prob = new Map([[rootKey, 1]]);
  let truncated = false;
  for (let qi = 0; qi < queue.length; qi++) {
    const { fen, key, d } = queue[qi];
    if (d >= depth) continue;
    const pos = Position.fromFen(fen);
    const t = index.tree(pos.hashHi, pos.hashLo);
    if (!t) continue;
    const user = (pos.turn === 0) === white;
    const total = t.moves.reduce((s, m) => s + m.games, 0);
    const fens = new Map<string, string>();
    const list: TrainMove[] = [];
    for (const tm of t.moves) {
      if (tm.token === TK_NULL || (user && tm.games < 0.05 * total)) continue;
      const mv = tokenToMove(pos, tm.token);
      if (pos.board[mv & 0x7f] === 0 || !pos.isLegalPseudo(mv)) continue;
      const uci = pos.moveToUci(mv);
      const san = pos.san(mv);
      pos.makeMove(mv);
      const to = pos.hashKey();
      fens.set(to, pos.fen());
      pos.unmakeMove();
      list.push({ uci, san, n: tm.games, main: tm.games, q: 0, to });
    }
    list.sort((a, b) => b.n - a.n);
    const kept = pruneByChance(list, prob.get(key)!, user, MIN_P);
    const shown = user ? list : kept.map((k) => k.e);
    if (!shown.length) continue;
    nodes[key] = shown;
    for (const { e, p } of kept) {
      const old = prob.get(e.to);
      if (old !== undefined) {
        if (p > old) prob.set(e.to, p);
        continue;
      }
      if (prob.size >= maxNodes) {
        truncated = true;
        continue;
      }
      prob.set(e.to, p);
      queue.push({ fen: fens.get(e.to)!, key: e.to, d: d + 1 });
    }
  }
  return { root: rootKey, rootFen, nodes, source: 'index', games, truncated, pruned: true };
}

let eco: EcoBook | null = null;
const ecoBook = () => (eco ??= new EcoBook(fs.readFileSync(new URL('../data/openings.tsv', import.meta.url), 'utf8')));

/** The user's usernames from the My Games setting (lowercase; several per site, comma-separated). */
const myNames = (lib: Library): string[] =>
  [lib.settings.myGames?.lichess, lib.settings.myGames?.chesscom]
    .flatMap((s) => (s ?? '').split(','))
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean);

/** My Games: id → result (1 White won, 2 draw, 3 Black won) of the games where the user played `color`; null for other databases. */
function myGames(lib: Library, dbId: string, gdb: GameDatabase, color: 'white' | 'black'): Map<number, number> | null {
  const names = myNames(lib);
  if (lib.find(dbId).kind !== 'mygames' || !names.length) return null;
  const rows = gdb.db
    .prepare(`SELECT g.id AS id, g.result AS result FROM games g JOIN players p ON p.id = g.${color} WHERE (g.flags & ${GF_DELETED}) = 0 AND lower(p.name) IN (${names.map(() => '?').join(',')})`)
    .all(...names) as Array<{ id: number; result: number }>;
  return new Map(rows.map((r) => [r.id, r.result]));
}

export interface PlayedOpening {
  eco: string;
  name: string;
  /** SAN moves from the start to the opening's position */
  moves: string[];
  games: number;
  win: number;
  draw: number;
  loss: number;
}

/**
 * Most played openings, most games first: by deepest name ("Sicilian Defense: Najdorf Variation") and by family
 * ("Sicilian Defense", at its own book line, else at the moves all its games share). `score`: 1, 0.5, 0 or null (unknown).
 */
export function playedOpenings(games: ReadonlyArray<{ o: OpeningInfo; score: number | null }>, entries: readonly OpeningInfo[]): { variations: PlayedOpening[]; openings: PlayedOpening[] } {
  const book = new Map<string, OpeningInfo>();
  for (const e of entries) if (!book.has(e.name)) book.set(e.name, e);
  const variations = new Map<string, PlayedOpening>();
  const families = new Map<string, PlayedOpening>();
  const tally = (m: Map<string, PlayedOpening>, eco: string, name: string, moves: string[], score: number | null) => {
    const t = m.get(name) ?? { eco, name, moves, games: 0, win: 0, draw: 0, loss: 0 };
    t.games++;
    if (score === 1) t.win++;
    else if (score === 0.5) t.draw++;
    else if (score === 0) t.loss++;
    m.set(name, t);
    return t;
  };
  for (const { o, score } of games) {
    const moves = sanMoves(o.pgn);
    tally(variations, o.eco, o.name, moves, score);
    const name = o.name.split(':')[0].trim();
    const base = book.get(name);
    const f = tally(families, base?.eco ?? o.eco, name, base ? sanMoves(base.pgn) : moves, score);
    const differ = base ? -1 : f.moves.findIndex((m, i) => m !== moves[i]);
    if (differ >= 0) f.moves = f.moves.slice(0, differ);
  }
  const sorted = (m: Map<string, PlayedOpening>) => [...m.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
  return { variations: sorted(variations), openings: sorted(families) };
}

export function registerTraining(r: Router, lib: Library): void {
  /** Training tree {db, fen, color, depth}. */
  r.post('/api/training/tree', (req) => {
    const h = lib.handle(String(req.body?.db ?? ''));
    const fen = String(req.body?.fen || START_FEN);
    try {
      Position.fromFen(fen);
    } catch {
      throw new HttpError(400, 'Άκυρη θέση (FEN)');
    }
    const depth = Math.max(2, Math.min(80, Math.round(Number(req.body?.depth) || 20)));
    const mine = myGames(lib, String(req.body?.db ?? ''), h.db, req.body?.color === 'black' ? 'black' : 'white');
    // shortcut: over SMALL_DB of the user's own games the index tree is not filtered by player; filter it if that ever happens
    const count = mine?.size ?? h.db.count();
    if (count > SMALL_DB) {
      if (!h.index) throw new HttpError(409, 'Η βάση είναι μεγάλη και δεν έχει ευρετήριο θέσεων');
      return indexTree(h.index, fen, req.body?.color !== 'black', depth, 5000, count);
    }
    // a few extra plies for transpositions with a longer move order
    const maxPly = fenPly(fen) + depth + 4;
    const b = new TrainTreeBuilder();
    for (const g of h.db.iterateWithComments()) {
      if (mine && !mine.has(g.id)) continue;
      const limit = maxPly - (g.fen ? fenPly(g.fen) : 0);
      if (limit > 0) b.addGame(g.tokens, g.comments, g.fen, limit);
    }
    const tree = b.extract(fen, depth, MAX_NODES, req.body?.color !== 'black');
    return mine ? { ...tree, mine: true } : tree;
  });

  /** My Games: the openings the user played with each colour (deepest named position within 40 plies). */
  r.get('/api/training/openings', (req) => {
    const dbId = req.query.get('db') ?? '';
    const h = lib.handle(dbId);
    const white = myGames(lib, dbId, h.db, 'white');
    const black = myGames(lib, dbId, h.db, 'black');
    if (!white || !black) return { white: null, black: null };
    const sides = { white, black };
    const book = ecoBook();
    const played = { white: [] as Array<{ o: OpeningInfo; score: number | null }>, black: [] as Array<{ o: OpeningInfo; score: number | null }> };
    const pos = new Position();
    for (const g of h.db.iterateWithComments()) {
      const color = sides.white.has(g.id) ? 'white' : sides.black.has(g.id) ? 'black' : null;
      if (!color || g.fen) continue;
      let o: OpeningInfo | null = null;
      replayMainline(g.tokens, pos, null, (p, ply) => {
        o = book.lookup(p.hashHi, p.hashLo) ?? o;
        return ply >= 40;
      });
      const res = sides[color].get(g.id);
      const score = res === 2 ? 0.5 : res === 1 ? (color === 'white' ? 1 : 0) : res === 3 ? (color === 'white' ? 0 : 1) : null;
      if (o) played[color].push({ o, score });
    }
    return { white: playedOpenings(played.white, book.entries), black: playedOpenings(played.black, book.entries) };
  });

  // progress per database and color: Documents\Ruru\.knightbase\training\<id>-w.json
  const statsFile = (dbId: string, color: unknown) => {
    lib.find(dbId);
    return path.join(STATS_DIR, `${dbId}-${color === 'black' ? 'b' : 'w'}.json`);
  };

  r.get('/api/training/stats', (req) => {
    const file = statsFile(req.query.get('db') ?? '', req.query.get('color'));
    try {
      return { stats: JSON.parse(fs.readFileSync(file, 'utf8')) as CardStats };
    } catch {
      return { stats: {} };
    }
  });

  r.put('/api/training/stats', (req) => {
    const file = statsFile(String(req.body?.db ?? ''), req.body?.color);
    const stats = req.body?.stats as CardStats | undefined;
    if (!stats || typeof stats !== 'object') throw new HttpError(400, 'Λείπουν τα στατιστικά');
    fs.mkdirSync(STATS_DIR, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(stats));
    fs.renameSync(`${file}.tmp`, file);
    return { ok: true, positions: Object.keys(stats).length };
  });
}
