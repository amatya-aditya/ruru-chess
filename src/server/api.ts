/** All Ruru API routes. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { once } from 'node:events';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Position, START_FEN } from '../core/chess.ts';
import { GF_COMMENTS, GF_NAGS, GF_SHAPES, GF_VARIATIONS, decodeGame, encodeGame, replayMainline, tokenToMove } from '../core/codec.ts';
import type { Game, GameNode } from '../core/game.ts';
import { normalizeIndexMaxPly } from '../core/indexDepth.ts';
import { MAX_MERGE, mergeGames } from '../core/merge.ts';
import { parseGames, writeGame } from '../core/pgn.ts';
import { myGamesOf } from './mygames.ts';
import { checkPgnFile, pgnForSending } from '../core/pgnFile.ts';
import { FILE_MAX_GAMES } from '../core/social.ts';
import { GF_DELETED, type DictName, type GameDatabase, type GameRow, type SearchCriteria } from './db/store.ts';
import { HANDLED, type Req, type Router } from './http.ts';
import { HttpError, Library, type EngineConfig } from './library.ts';
import { AnalysisManager, addEngine, probeEngine, validHistory } from './analysis.ts';
import { pressureMove } from './pressure.ts';
import { discoverEngines } from './engine.ts';
import { bookMoves, polyglotKey, polyglotMove, writeBook } from './book.ts';
import { quickFolders } from './paths.ts';
import { RESULT_TEXT, parsePgnDate, searchKey } from './text.ts';
import { ArrayIds, RangeIds, type IdList } from './idlist.ts';
import { scanGames, type ScanOptions, type ScanSpec } from './db/scan.ts';
import { parseManeuver } from '../core/maneuver.ts';
import { parseMaterial } from '../core/material.ts';
import { parsePawns, type PawnMode } from '../core/pawns.ts';
import { tiebreakOrder, tiebreaks } from '../core/tiebreak.ts';
import { computeFills, planRenames, type Fills, type ImproveOptions, type RenamePlan } from './improve.ts';
import { HOST_CAPS, askHostScreenSnip, hasHostCap, normalizeZoomFactor, openAppWindow, resolveHostReply, resolveHostSnipReply, setHostZoom, setWindowDelegate, showItem, type HostCap } from './window.ts';
import { fileDialog, listFolder, revealCommand } from './fileDialog.ts';
import { matchNames, namesStatus, splitPairs } from './names.ts';
import { spawnDetached } from './desktop.ts';
import { VERSION } from './about.ts';
import { browserStatus, markAsked, maximizeOnOpen } from './browser.ts';
import { lichessStudyPath, lichessStudyPgn } from './watch.ts';

const OPENINGS_TSV = new URL('../data/openings.tsv', import.meta.url);

interface ViewSpec {
  filter?: SearchCriteria;
  fen?: string;
  sort?: { col: string; desc: boolean };
  /** position beyond index depth: parallel scan of all games (only when requested) */
  deep?: boolean;
}

interface CachedView {
  spec: ViewSpec;
  ids: IdList;
  at: number;
  posTotal?: number;
  limited?: boolean;
  /** database being imported: its game count when the list was built (rebuilt after new games arrive) */
  gen?: number;
}

// Worker for heavy lists
let qWorker: Worker | null = null;
let qSeq = 1;
const qPending = new Map<number, { resolve: (ids: Int32Array) => void; reject: (e: Error) => void; progress?: (done: number, total: number) => void }>();

function queryInWorker(gdb: GameDatabase, filter: SearchCriteria | null, baseIds: Int32Array | null, sort: { col: string; desc: boolean } | null, signal?: AbortSignal): Promise<Int32Array> {
  // database being imported: worker opens a read-only connection (otherwise it would block or slow down the import)
  return workerRequest({ file: gdb.file, filter, baseIds, sort, growing: gdb.growing }, signal);
}

/**
 * Request to the list worker. Cancellation: the worker is terminated (an SQLite query cannot
 * otherwise be interrupted) and pending requests are rejected; the next request spawns a new worker.
 */
function workerRequest(
  msg: { file: string; op?: 'doubles'; filter?: SearchCriteria | null; baseIds?: Int32Array | null; sort?: { col: string; desc: boolean } | null; growing?: GameDatabase['growing'] },
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<Int32Array> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (!qWorker) {
    qWorker = new Worker(new URL('./db/queryWorker.ts', import.meta.url));
    qWorker.on('message', (m: { id: number; ids?: Int32Array; error?: string; progress?: { done: number; total: number } }) => {
      const p = qPending.get(m.id);
      if (!p) return;
      if (m.progress) {
        p.progress?.(m.progress.done, m.progress.total);
        return;
      }
      qPending.delete(m.id);
      if (m.error) p.reject(new HttpError(500, m.error));
      else p.resolve(m.ids!);
    });
    qWorker.on('error', (e) => {
      for (const p of qPending.values()) p.reject(e as Error);
      qPending.clear();
      qWorker = null;
    });
    qWorker.unref();
  }
  const id = qSeq++;
  const worker = qWorker;
  return new Promise<Int32Array>((resolve, reject) => {
    const onAbort = () => {
      if (qWorker !== worker || !qPending.has(id)) return;
      for (const p of qPending.values()) p.reject(signal!.reason);
      qPending.clear();
      qWorker = null;
      void worker.terminate();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    qPending.set(id, {
      resolve: (ids) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(ids);
      },
      reject: (e) => {
        signal?.removeEventListener('abort', onAbort);
        reject(e);
      },
      progress: onProgress,
    });
    worker.postMessage({ ...msg, id });
  });
}

/** Closes the worker's connection to a database (e.g., before deletion or import). */
export function releaseQueryDb(file: string): void {
  qWorker?.postMessage({ type: 'close', file });
}

/** PGN games as written to the database (Board Save / Ctrl+S, paste): includes positions without moves. */
export function gameFromPgn(pgn: string) {
  const parsed = parseGames(pgn);
  if (!parsed.length) throw new HttpError(400, 'Δεν βρέθηκε παρτίδα στο PGN');
  return parsed.map(({ game, error }) => {
    const enc = encodeGame(game);
    return {
      headers: game.headers,
      tokens: enc.tokens,
      comments: enc.comments.length ? enc.comments : null,
      fen: game.isStandardStart ? null : game.startFen,
      flags: enc.flags | (error ? 32 : 0),
      plies: game.plyCount(),
    };
  });
}

/**
 * "Merge games" (POST /api/db/:id/merge): merges the database's `ids` games in order (deduplicated, up to
 * MAX_MERGE) into one new game (core/merge.ts); `event` overrides Event. Original games remain untouched.
 */
export function mergeStored(gdb: GameDatabase, ids: unknown, event?: unknown): Game {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (list.length < 2) throw new HttpError(400, 'Διάλεξε τουλάχιστον 2 παρτίδες για συγχώνευση.');
  if (list.length > MAX_MERGE) throw new HttpError(400, `Ως ${MAX_MERGE} παρτίδες σε μία συγχώνευση (επιλέχθηκαν ${list.length}).`);
  const games = list.map((id) => {
    const g = gdb.getGame(id);
    if (!g) throw new HttpError(404, `Δεν βρέθηκε η παρτίδα #${id}`);
    const game = decodeGame(g.tokens, g.comments, g.fen ?? START_FEN);
    game.headers = { ...game.headers, ...g.headers };
    return game;
  });
  try {
    return mergeGames(games, typeof event === 'string' ? event : undefined);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

/**
 * Electron host connecting to an already-running server (ownsServer = false): receives requests (new window, link,
 * file dialog, "Show in folder") from the /api/window/host stream and replies to dialogs at
 * /api/window/host/reply. Additional capabilities are advertised via `X-Ruru-Host-Caps` (older Electron sends none).
 */
export function registerWindowHost(r: Router, onConnect?: (caps: HostCap[]) => void): void {
  r.get('/api/window/host', (req) => {
    if (req.raw.headers['x-knightbase'] !== 'electron') throw new HttpError(403, 'Μη αποδεκτό αίτημα');
    const declared = String(req.raw.headers['x-ruru-host-caps'] ?? '').split(',').map((s) => s.trim());
    const caps = HOST_CAPS.filter((c) => declared.includes(c));
    const res = req.res;
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    res.flushHeaders();
    const detach = setWindowDelegate((w) => {
      if (res.writableEnded || res.destroyed) return false;
      res.write(JSON.stringify(w) + '\n');
      return true;
    }, caps);
    onConnect?.(caps);
    res.on('close', detach);
    return HANDLED;
  });
  r.post('/api/window/host/reply', (req) => {
    if (req.raw.headers['x-knightbase'] !== 'electron') throw new HttpError(403, 'Μη αποδεκτό αίτημα');
    const ok = req.body && 'snip' in req.body ? resolveHostSnipReply(req.body.id, req.body.snip) : resolveHostReply(req.body?.id, req.body?.paths);
    if (!ok) throw new HttpError(400, 'Άγνωστο ή άκυρο αίτημα');
    return { ok: true };
  });
  r.get('/api/window/caps', () => ({ caps: HOST_CAPS.filter((c) => hasHostCap(c)) }));
  r.post('/api/window/screen-snip', async (req) => {
    const lang = req.body?.lang === 'el' ? 'el' : 'en';
    const waitFirst = req.body?.waitFirst === true;
    const existingCount = Number.isFinite(Number(req.body?.existingCount))
      ? Math.max(0, Math.min(8, Math.round(Number(req.body.existingCount))))
      : 0;
    const maxSnips = Number.isFinite(Number(req.body?.maxSnips))
      ? Math.max(1, Math.min(8, Math.round(Number(req.body.maxSnips))))
      : 8;
    const opts = waitFirst || existingCount > 0 || maxSnips !== 8 ? { waitFirst, existingCount, maxSnips } : undefined;
    const pending = askHostScreenSnip(lang, opts);
    if (!pending) throw new HttpError(501, 'Το απόκομμα οθόνης είναι διαθέσιμο μόνο στην εφαρμογή υπολογιστή.');
    return await pending;
  });
}

export function registerApi(
  r: Router,
  lib: Library,
  analysis: AnalysisManager,
  opts?: { onSettingsSaved?: () => void },
): void {
  const views = new Map<string, CachedView>();

  const db = (req: Req): GameDatabase => lib.handle(req.params.id).db;
  /**
   * read-only: works even while the database is importing (list, lines, game). Not for players, tournaments,
   * or stats: on a new database, `games_*` indexes are missing until the end and would full-scan the table
   */
  const rdb = (req: Req): GameDatabase => lib.read(req.params.id).db;
  const num = (v: unknown, def = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  };

  // -------------------------------------------------------------------------
  // Positions: index or scan

  async function positionIds(req: Req, fen: string, opts: ScanOptions = {}): Promise<{ ids: Int32Array; total: number; limited: boolean }> {
    const h = lib.handle(req.params.id);
    const pos = Position.fromFen(fen);
    if (h.index && h.db.getMeta('indexStale') !== '1') {
      const res = h.index.gameIds(pos.hashHi, pos.hashLo, 2_000_000);
      // positions deeper than the index: supplement with scan on small databases
      const ply = (pos.fullmove - 1) * 2 + pos.turn;
      if (res.total > 0 || ply < h.index.maxPly || h.db.count() > 300_000) {
        return { ids: res.ids, total: res.ids.length, limited: ply >= h.index.maxPly && res.total === 0 };
      }
    }
    // without a (valid) index or beyond its depth: parallel scan with workers
    const ids = await scanGames(h.db.file, { kind: 'position', fen }, { minId: h.db.minId(), maxId: h.db.maxId() }, opts);
    return { ids, total: ids.length, limited: false };
  }

  async function computeView(req: Req, spec: ViewSpec, scan: (label: string) => ScanOptions = () => ({})): Promise<CachedView> {
    const gdb = rdb(req);
    let base: Int32Array | null = null;
    let posTotal: number | undefined;
    let limited = false;
    // material, maneuvers, and pawn structure are not SQL criteria: scan moves with workers over candidates
    const { material, materialAnyColor, maneuver, maneuverSide, pawns, pawnsMode, ...filter } = spec.filter ?? {};
    const scans: ScanSpec[] = [];
    if (material) {
      const m = parseMaterial(material);
      if (!m) throw new HttpError(400, 'Άκυρο υλικό — π.χ. KRP-KR ή R*-R*');
      scans.push({ kind: 'material', material: m, anyColor: Boolean(materialAnyColor) });
    }
    if (maneuver) {
      const m = parseManeuver(maneuver, maneuverSide === 0 || maneuverSide === 1 ? maneuverSide : -1);
      if (!m) throw new HttpError(400, 'Άκυρος ελιγμός — π.χ. «Nd2 Nf1 Ng3»');
      scans.push({ kind: 'maneuver', maneuver: m });
    }
    if (pawns) {
      const p = parsePawns(pawns, (pawnsMode ?? 'exact') as PawnMode);
      if (!p) throw new HttpError(400, 'Άκυρη δομή πιονιών — χρειάζεται FEN');
      scans.push({ kind: 'pawns', pawns: p });
    }
    const mat = scans.length > 0;
    // requires the position index or a full move scan: run after import
    if ((spec.fen || mat) && gdb.growing) throw new HttpError(409, 'Η αναζήτηση θέσης, υλικού, ελιγμού ή δομής πιονιών γίνεται μόλις τελειώσει η εισαγωγή της βάσης.');
    let hasFilter = Object.values(filter).some((v) => v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && !v.length));
    // unfiltered default list: if IDs are contiguous, no read is needed
    if (!spec.fen && !hasFilter && !mat && (!spec.sort || spec.sort.col === 'id')) {
      const n = gdb.count();
      const lo = gdb.minId();
      if (!n || gdb.maxId() - lo + 1 === n) return { spec, ids: new RangeIds(lo, n, Boolean(spec.sort?.desc)), at: Date.now() };
    }
    if (spec.fen) {
      const p = await positionIds(req, spec.fen, scan('Θέση'));
      base = p.ids;
      posTotal = p.total;
      limited = p.limited;
      if (limited && spec.deep) {
        base = await scanGames(gdb.file, { kind: 'position', fen: spec.fen }, { minId: gdb.minId(), maxId: gdb.maxId() }, scan('Θέση'));
        posTotal = base.length;
        limited = false;
      }
    }
    if (mat) {
      let cand = base;
      if (hasFilter && gdb.count() <= 200_000) {
        cand = gdb.search(filter);
        if (base) {
          const allowed = new Set(base);
          cand = cand.filter((x) => allowed.has(x));
        }
      } else if (hasFilter) cand = await queryInWorker(gdb, filter, base, null, scan('Φίλτρο').signal);
      let found = cand;
      for (const sc of scans) found = await scanGames(gdb.file, sc, found ?? { minId: gdb.minId(), maxId: gdb.maxId() }, scan(sc.kind === 'material' ? 'Υλικό' : sc.kind === 'pawns' ? 'Δομή πιονιών' : 'Ελιγμός'));
      base = found;
      hasFilter = false;
    }
    // small lists here, large ones in a worker (keeps server responsive); during import, all in a worker,
    // because without database indexes they full-scan the table while the main thread is writing games
    const small = !gdb.growing && (gdb.count() <= 200_000 || (base !== null && base.length <= 50_000 && !hasFilter));
    let ids: Int32Array;
    if (small) {
      if (hasFilter) {
        ids = gdb.search(filter);
        if (base) {
          const allowed = new Set(base);
          ids = ids.filter((x) => allowed.has(x));
        }
      } else ids = base ?? gdb.allIds();
      if (spec.sort && spec.sort.col !== 'id') ids = gdb.sortIds(ids, spec.sort.col, spec.sort.desc);
      else if (spec.sort?.desc) ids = ids.slice().reverse();
    } else {
      ids = await queryInWorker(gdb, hasFilter ? filter : null, base, spec.sort ?? null, scan('Ταξινόμηση').signal);
    }
    return { spec, ids: new ArrayIds(ids), at: Date.now(), posTotal, limited };
  }

  function viewKey(dbId: string, spec: ViewSpec): string {
    return dbId + ':' + crypto.createHash('sha1').update(JSON.stringify(spec)).digest('hex').slice(0, 16);
  }

  function getView(req: Req, key: string): CachedView {
    const v = views.get(key);
    if (!v) throw new HttpError(410, 'Η λίστα έληξε — ανανέωση');
    v.at = Date.now();
    return v;
  }

  function invalidateViews(dbId: string): void {
    // and in other windows: reload this database's list
    r.broadcast('db', { id: dbId });
    for (const k of [...views.keys()]) if (k.startsWith(dbId + ':')) views.delete(k);
  }

  function rememberView(key: string, v: CachedView): void {
    views.set(key, v);
    if (views.size > 40) {
      const oldest = [...views.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      views.delete(oldest[0]);
    }
  }

  // -------------------------------------------------------------------------
  // Library

  r.get('/api/library', () => ({ databases: lib.list(), jobs: [...lib.jobs.values()].map((j) => lib.publicJob(j)) }));

  r.post('/api/library/open', (req) => {
    const paths: string[] = Array.isArray(req.body?.paths) ? req.body.paths : [req.body?.path];
    const out = [];
    for (const p of paths.filter(Boolean)) {
      const { entry, job } = lib.openFile(p);
      out.push({ entry, job: job ? lib.publicJob(job) : null });
    }
    return { opened: out };
  });

  r.post('/api/library/new', (req) => ({ entry: lib.create(String(req.body?.name ?? 'Νέα βάση'), req.body?.file ? String(req.body.file) : undefined) }));
  r.post('/api/library/:id/rename', (req) => ({ entry: lib.rename(req.params.id, String(req.body?.name ?? '')) }));
  r.post('/api/library/:id/remove', async (req) => {
    releaseQueryDb(lib.find(req.params.id).file);
    await new Promise((res) => setTimeout(res, 50));
    lib.remove(req.params.id, Boolean(req.body?.deleteFiles));
    invalidateViews(req.params.id);
    r.broadcast('library', lib.list());
    return { ok: true };
  });
  r.post('/api/library/:id/import', (req) => {
    const job = lib.importInto(req.params.id, String(req.body?.path));
    invalidateViews(req.params.id);
    return { job: lib.publicJob(job) };
  });
  r.post('/api/library/:id/reindex', (req) => {
    const maxPly = normalizeIndexMaxPly(req.body?.maxPly);
    const job = lib.startIndexJob(req.params.id, maxPly);
    invalidateViews(req.params.id);
    return { job: lib.publicJob(job) };
  });
  // migrate to new format (tag dictionary): close the list worker's connection first
  r.post('/api/library/:id/convert', async (req) => {
    releaseQueryDb(lib.find(req.params.id).file);
    await new Promise((res) => setTimeout(res, 50));
    const job = lib.convertFormat(req.params.id);
    invalidateViews(req.params.id);
    return { job: lib.publicJob(job) };
  });
  r.get('/api/jobs',() => [...lib.jobs.values()].map((j) => lib.publicJob(j)));
  r.post('/api/jobs/:job/cancel', (req) => {
    lib.cancelJob(req.params.job);
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Database

  /** databases with legacy stats recalculated in this run (once per database) */
  const statsRefreshed = new Set<string>();

  r.get('/api/db/:id/info', (req) => {
    const entry = lib.find(req.params.id);
    const h = lib.handle(req.params.id);
    const stats = h.db.stats();
    // legacy database: return old value now, correct one next time (avoid main-thread scan)
    if (h.db.statsOutdated && !lib.busy(req.params.id) && !statsRefreshed.has(h.db.file)) {
      statsRefreshed.add(h.db.file);
      const w = new Worker(new URL('./db/statsWorker.ts', import.meta.url), { workerData: h.db.file });
      w.on('error', () => {});
      w.on('exit', () => h.db.forgetStats());
      w.unref();
    }
    return {
      entry,
      stats,
      index: h.index ? { entries: h.index.entries, maxPly: h.index.maxPly, stale: h.db.getMeta('indexStale') === '1' } : null,
    };
  });

  /** Active list scans (client scanId): progress via SSE "scan" and cancellation. */
  const scansRunning = new Map<string, AbortController>();

  r.post('/api/db/:id/view', async (req) => {
    const { scanId, ...spec } = (req.body ?? {}) as ViewSpec & { scanId?: string };
    const key = viewKey(req.params.id, spec);
    // database being imported: rebuild the list when new games have arrived
    const gen = lib.importing(req.params.id) ? rdb(req).count() : undefined;
    let v = views.get(key);
    if (v && v.gen !== gen) v = undefined;
    if (!v) {
      const id = scanId ? String(scanId) : '';
      const ac = new AbortController();
      if (id) scansRunning.set(id, ac);
      try {
        v = await computeView(req, spec, (label) => ({
          signal: ac.signal,
          onProgress: id ? (done, total) => r.broadcast('scan', { id, label, done, total }) : undefined,
        }));
      } catch (e) {
        if (ac.signal.aborted) throw new HttpError(499, 'Η αναζήτηση ακυρώθηκε');
        throw e;
      } finally {
        if (id) scansRunning.delete(id);
      }
      v.gen = gen;
      rememberView(key, v);
    }
    return { key, count: v.ids.length, posTotal: v.posTotal, limited: v.limited };
  });

  r.post('/api/scan/:id/cancel', (req) => {
    scansRunning.get(req.params.id)?.abort();
    return { ok: true };
  });

  r.get('/api/db/:id/rows', (req) => {
    const v = getView(req, req.query.get('key') ?? '');
    const offset = Math.max(0, num(req.query.get('offset')));
    const limit = Math.min(500, Math.max(1, num(req.query.get('limit'), 100)));
    const slice = v.ids.slice(offset, offset + limit);
    return { count: v.ids.length, offset, rows: rdb(req).rows(slice) };
  });

  /** Position of a game in the list (for "next / previous game"). */
  r.get('/api/db/:id/neighbors', (req) => {
    const v = getView(req, req.query.get('key') ?? '');
    const gid = num(req.query.get('game'));
    const i = v.ids.indexOf(gid);
    return { index: i, prev: i > 0 ? v.ids.at(i - 1) : null, next: i >= 0 && i + 1 < v.ids.length ? v.ids.at(i + 1) : null, count: v.ids.length };
  });

  r.get('/api/db/:id/game/:gid', (req) => {
    const g = rdb(req).getGame(num(req.params.gid));
    if (!g) throw new HttpError(404, 'Δεν βρέθηκε η παρτίδα');
    const game = decodeGame(g.tokens, g.comments, g.fen ?? START_FEN);
    game.headers = { ...game.headers, ...g.headers };
    return { id: g.row.id, row: g.row, pgn: writeGame(game, { maxLine: 0 }) };
  });

  r.put('/api/db/:id/game/:gid', (req) => {
    const [g] = gameFromPgn(String(req.body?.pgn ?? ''));
    db(req).replaceGame(num(req.params.gid), g);
    lib.markChanged(req.params.id);
    invalidateViews(req.params.id);
    return { ok: true };
  });

  const insertPgn = (id: string, pgn: string): number[] => {
    const games = gameFromPgn(pgn);
    const gdb = lib.handle(id).db;
    const ids: number[] = [];
    gdb.db.exec('BEGIN');
    try {
      for (const g of games) ids.push(gdb.insertGame(g));
      gdb.db.exec('COMMIT');
    } catch (e) {
      gdb.rollback();
      throw e;
    }
    lib.markChanged(id);
    invalidateViews(id);
    return ids;
  };
  // and for "My Games" (mygames.ts)
  lib.addPgn = (id, pgn) => insertPgn(id, pgn).length;

  r.post('/api/db/:id/games', (req) => ({ ids: insertPgn(req.params.id, String(req.body?.pgn ?? '')) }));

  // "Merge games": new game in the same database
  r.post('/api/db/:id/merge', (req) => ({ id: insertPgn(req.params.id, writeGame(mergeStored(rdb(req), req.body?.ids, req.body?.event)))[0] }));

  r.post('/api/db/:id/delete', (req) => {
    const ids: number[] = (req.body?.ids ?? []).map(Number);
    db(req).setDeleted(ids, req.body?.deleted !== false);
    invalidateViews(req.params.id);
    return { ok: true };
  });

  // permanently delete selected games (after UI confirmation), skipping the soft-delete flag
  r.post('/api/db/:id/erase', (req) => {
    const ids: number[] = (req.body?.ids ?? []).map(Number).filter(Number.isInteger);
    const n = db(req).deleteGames(ids);
    lib.markChanged(req.params.id);
    invalidateViews(req.params.id);
    return { removed: n };
  });

  r.post('/api/db/:id/purge', (req) => {
    const n = db(req).purgeDeleted();
    lib.markChanged(req.params.id);
    invalidateViews(req.params.id);
    return { removed: n };
  });

  function idsFromBody(req: Req): number[] {
    if (Array.isArray(req.body?.ids)) return req.body.ids.map(Number);
    if (req.body?.key) return Array.from(getView(req, String(req.body.key)).ids);
    throw new HttpError(400, 'Δεν δόθηκαν παρτίδες');
  }

  r.post('/api/db/:id/copy', (req) => {
    const ids = idsFromBody(req);
    const src = db(req);
    const targetId = String(req.body?.target);
    const dst = lib.handle(targetId).db;
    let n = 0;
    dst.db.exec('BEGIN');
    try {
      for (const id of ids) {
        const g = src.getGame(id);
        if (!g) continue;
        dst.insertGame({ headers: g.headers, tokens: g.tokens, comments: g.comments, fen: g.fen, flags: g.row.flags & 0xff, plies: g.row.plies });
        n++;
      }
      dst.db.exec('COMMIT');
    } catch (e) {
      dst.rollback();
      throw e;
    }
    lib.markChanged(targetId);
    invalidateViews(targetId);
    return { copied: n };
  });

  function writePgnTo(gdb: GameDatabase, ids: Iterable<number>, write: (s: string) => void, format = writeGame): number {
    let n = 0;
    for (const id of ids) {
      const g = gdb.getGame(id);
      if (!g) continue;
      const game = decodeGame(g.tokens, g.comments, g.fen ?? START_FEN);
      game.headers = { ...game.headers, ...g.headers };
      write(format(game) + '\n');
      n++;
    }
    return n;
  }

  r.post('/api/db/:id/export', (req) => {
    const ids = idsFromBody(req);
    const file = String(req.body?.path ?? '');
    if (!file) throw new HttpError(400, 'Δεν δόθηκε αρχείο');
    const fd = fs.openSync(file, 'w');
    try {
      const n = writePgnTo(db(req), ids, (s) => fs.writeSync(fd, s));
      return { exported: n, path: file };
    } finally {
      fs.closeSync(fd);
    }
  });

  r.get('/api/db/:id/export.pgn', (req) => {
    const v = getView(req, req.query.get('key') ?? '');
    const name = lib.find(req.params.id).name;
    req.res.writeHead(200, {
      'Content-Type': 'application/x-chess-pgn; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.pgn`,
    });
    writePgnTo(db(req), v.ids, (s) => req.res.write(s));
    req.res.end();
    return HANDLED;
  });

  // Friends: PGN of a database (all or selected `ids`) to send to a friend or team (pgnFile.ts)
  // (in chunks of 500 games: waits on backpressure and stops if the page aborts at 1 MB)
  r.post('/api/db/:id/pgn', async (req) => {
    const gdb = db(req);
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map(Number) : Array.from(gdb.search({ deleted: false }));
    const stripClocks = req.body?.stripClocks === true;
    if (ids.length > FILE_MAX_GAMES) throw new HttpError(413, 'Δεν χωρούν στο 1 MB της αποστολής: διάλεξε λιγότερες παρτίδες');
    const res = req.res;
    res.writeHead(200, { 'Content-Type': 'application/x-chess-pgn; charset=utf-8', 'Cache-Control': 'no-store' });
    let closed = false;
    res.on('close', () => (closed = true));
    const fmt = (g: Parameters<typeof pgnForSending>[0]) => pgnForSending(g, stripClocks ? { stripClocks: true } : undefined);
    try {
      for (let i = 0; i < ids.length && !closed; i += 500) {
        writePgnTo(gdb, ids.slice(i, i + 500), (s) => res.write(s), fmt);
        if (res.writableNeedDrain && !closed) await Promise.race([once(res, 'drain'), once(res, 'close')]).catch(() => (closed = true));
      }
    } finally {
      res.end();
    }
    return HANDLED;
  });

  // Friends: games sent by a friend (plain-text PGN only, up to 1 MB) -> import into new database
  r.post('/api/library/receive', async (req) => {
    if (typeof req.body?.pgn !== 'string') throw new HttpError(400, 'Δεν είναι PGN');
    const data = Buffer.from(req.body.pgn, 'utf8');
    const checked = checkPgnFile(data);
    if ('error' in checked) {
      if (checked.error === 'large') throw new HttpError(413, 'Το αρχείο ξεπερνά το 1 MB');
      throw new HttpError(400, 'Το αρχείο δεν είναι καθαρό PGN');
    }
    return newDbFromPgn(String(req.body?.name ?? ''), 'Βάση από φίλο', data);
  });

  // Lichess study (URL or 8-char ID) -> new database named after the study, one chapter per game
  r.post('/api/library/lichess-study', async (req) => {
    const p = lichessStudyPath(String(req.body?.url ?? ''));
    if (!p) throw new HttpError(400, 'notstudy');
    const pgn = await lichessStudyPgn(p);
    if (!pgn.trim()) throw new HttpError(404, 'notfound');
    const name = /^\[(?:StudyName|BroadcastName) "(.*)"\]$/m.exec(pgn)?.[1] ?? '';
    return newDbFromPgn(name, 'Lichess study', Buffer.from(pgn, 'utf8'));
  });

  /** Writes a temporary PGN and imports it into a new database (source file removed after import). */
  function newDbFromPgn(rawName: string, fallback: string, data: Buffer) {
    const name =
      rawName
        .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '')
        .replace(/\.pgn$/i, '')
        .trim()
        .slice(0, 60) || fallback;
    const dir = path.join(os.tmpdir(), 'knightbase-received', crypto.randomUUID().slice(0, 8));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.pgn`);
    fs.writeFileSync(file, data);
    const { entry, job } = lib.openFile(file, { removeSource: true });
    return { entry, job: job ? lib.publicJob(job) : null };
  }

  // Opening tree from database
  /**
   * Novelty (FindNovelty): first main-line position (fens: after each move)
   * absent from any earlier game in the database. Excludes the game itself (gameId)
   * and deleted games; undated games are treated as older.
   */
  r.post('/api/db/:id/novelty', async (req) => {
    const h = lib.handle(req.params.id);
    const fens: string[] = Array.isArray(req.body?.fens) ? req.body.fens.map(String) : [];
    const date = parsePgnDate(req.body?.date ? String(req.body.date) : undefined);
    const self = num(req.body?.gameId);
    const indexed = Boolean(h.index) && h.db.getMeta('indexStale') !== '1';
    const surname = (s: string) => searchKey(s.split(',')[0]);
    const sw = surname(String(req.body?.white ?? ''));
    const sb = surname(String(req.body?.black ?? ''));
    const row = h.db.db.prepare(
      `SELECT g.date AS date, pw.key AS wk, pb.key AS bk FROM games g JOIN players pw ON pw.id = g.white JOIN players pb ON pb.id = g.black
       WHERE g.id = ? AND (g.flags & ${GF_DELETED}) = 0`,
    );
    const earlier = (ids: Iterable<number>) =>
      [...new Set(ids)].filter((id) => {
        if (id === self) return false;
        const g = row.get(id) as { date: number; wk: string; bk: string } | undefined;
        if (!g) return false;
        // same game from another source: matching surnames, possibly different or unknown date
        if (sw && sb && surname(g.wk) === sw && surname(g.bk) === sb) return false;
        return !date || !g.date || g.date < date;
      });
    const positions = fens.map((f) => Position.fromFen(f));
    let before = h.db.count();
    let last: number[] | null = null; // earlier games from the previous position, when few
    for (let i = 0; i < fens.length; i++) {
      const pos = positions[i];
      // many games: definitely played before, index count suffices
      const c = indexed ? h.index!.count(pos.hashHi, pos.hashLo) : -1;
      if (c > 64) {
        before = c;
        last = null;
        continue;
      }
      const p = await positionIds(req, fens[i]);
      if (!p.limited) {
        const ids = earlier(p.ids);
        if (!ids.length) return { index: i, limited: false, before };
        before = ids.length;
        last = ids;
        continue;
      }
      // beyond index depth: continue using only games from its last indexed position
      // (without transpositions from other lines), unless there are too many
      if (!last && i > 0 && h.index) {
        const prev = h.index.gameIds(positions[i - 1].hashHi, positions[i - 1].hashLo, 5000);
        if (prev.total <= 5000) last = earlier(prev.ids);
      }
      if (!last) return { index: -1, limited: true, ply: i, before };
      const scratch = new Position();
      let alive = last.map((id) => {
        const seen = new Set<string>();
        const m = h.db.moveData(id);
        if (m) replayMainline(m.tokens, scratch, m.fen, (pp) => void seen.add(`${pp.hashHi}:${pp.hashLo}`));
        return seen;
      });
      for (let j = i; j < fens.length; j++) {
        const key = `${positions[j].hashHi}:${positions[j].hashLo}`;
        alive = alive.filter((s) => s.has(key));
        if (!alive.length) return { index: j, limited: false, before, beyondIndex: true };
        before = alive.length;
      }
      return { index: -1, limited: false, before, beyondIndex: true };
    }
    return { index: -1, limited: false, before };
  });

  /**
   * Polyglot book (.bin) from database: moves with >= minGames games up to maxPly, weight
   * 2*wins + draws (and unknown results) for the side to move. Small databases:
   * from all games; large ones: from the index tree (positions with >= 24 games).
   */
  r.post('/api/db/:id/book', async (req) => {
    const h = lib.handle(req.params.id);
    const file = String(req.body?.path ?? '');
    if (!file) throw new HttpError(400, 'Δεν δόθηκε αρχείο');
    const maxPly = Math.max(1, Math.min(60, num(req.body?.maxPly, 30)));
    const minGames = Math.max(1, num(req.body?.minGames, 3));
    const agg = new Map<string, { key: bigint; move: number; white: boolean; w: number; d: number; l: number; n: number }>();
    const add = (pos: Position, mv: number, w: number, d: number, l: number, n: number) => {
      const key = polyglotKey(pos);
      const move = polyglotMove(mv);
      const k = `${key}:${move}`;
      let a = agg.get(k);
      if (!a) agg.set(k, (a = { key, move, white: pos.turn === 0, w: 0, d: 0, l: 0, n: 0 }));
      a.w += w;
      a.d += d;
      a.l += l;
      a.n += n;
    };
    const fromTree = Boolean(h.index && h.index.tree(Position.start().hashHi, Position.start().hashLo)) && h.db.count() > 50_000;
    if (!fromTree) {
      const p = new Position();
      let k = 0;
      for (const g of h.db.iterateMoves()) {
        const r3 = [g.result === 1 ? 1 : 0, g.result === 2 ? 1 : 0, g.result === 3 ? 1 : 0];
        replayMainline(g.tokens, p, g.fen, (pp, ply, next) => {
          if (ply >= maxPly || next === 0xffff) return true;
          const mv = tokenToMove(pp, next);
          if (mv) add(pp, mv, r3[0], r3[1], r3[2], 1);
          return false;
        });
        if (++k % 2000 === 0) await new Promise((r) => setImmediate(r));
      }
    } else {
      // BFS from starting position; queue holds FENs (Position has a large undo stack)
      const seen = new Set<string>();
      const queue: Array<[string, number]> = [[START_FEN, 0]];
      for (let qi = 0; qi < queue.length; qi++) {
        const [fen, ply] = queue[qi];
        const pos = Position.fromFen(fen);
        const id = `${pos.hashHi}:${pos.hashLo}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const t = h.index!.tree(pos.hashHi, pos.hashLo);
        if (!t) continue;
        for (const m of t.moves) {
          if (m.games < minGames) continue;
          const mv = tokenToMove(pos, m.token);
          if (!mv || pos.board[mv & 0x7f] === 0 || !pos.isLegalPseudo(mv)) continue;
          add(pos, mv, m.w, m.d, m.l, m.games);
          if (ply + 1 < maxPly) {
            pos.makeMove(mv);
            queue.push([pos.fen(), ply + 1]);
            pos.unmakeMove();
          }
        }
        if (qi % 2000 === 0) await new Promise((r) => setImmediate(r));
      }
    }
    const entries = [...agg.values()]
      .filter((a) => a.n >= minGames)
      .map((a) => ({ key: a.key, move: a.move, weight: 2 * (a.white ? a.w : a.l) + a.d + (a.n - a.w - a.d - a.l) }));
    const n = writeBook(file, entries);
    return { path: file, entries: n, positions: new Set(entries.map((e) => e.key)).size, source: fromTree ? 'tree' : 'games' };
  });

  r.post('/api/db/:id/tree', (req) => {
    const fen = String(req.body?.fen ?? START_FEN);
    const h = lib.handle(req.params.id);
    const pos = Position.fromFen(fen);
    const stale = h.db.getMeta('indexStale') === '1';
    if (!h.index) return { indexed: false, total: 0, moves: [] };
    const pre = h.index.tree(pos.hashHi, pos.hashLo);
    let total = 0;
    let moves: Array<{ token: number; games: number; w: number; d: number; l: number; elo: number; oppElo: number; year: number }>;
    if (pre) {
      moves = pre.moves;
      total = h.index.count(pos.hashHi, pos.hashLo);
    } else {
      const { ids } = h.index.gameIds(pos.hashHi, pos.hashLo, 5000);
      total = ids.length;
      const agg = new Map<number, { token: number; games: number; w: number; d: number; l: number; eloSum: number; eloN: number; oppSum: number; oppN: number; year: number }>();
      const rows = new Map(h.db.rows(ids).map((row) => [row.id, row]));
      const p = new Position();
      for (const id of ids) {
        const md = h.db.moveData(id);
        const row = rows.get(id);
        if (!md || !row) continue;
        let next = -1;
        replayMainline(md.tokens, p, md.fen, (pp, _ply, nx) => {
          if (pp.hashHi === pos.hashHi && pp.hashLo === pos.hashLo) {
            next = nx;
            return true;
          }
          return false;
        });
        if (next < 0 || next === 0xffff) continue;
        let a = agg.get(next);
        if (!a) agg.set(next, (a = { token: next, games: 0, w: 0, d: 0, l: 0, eloSum: 0, eloN: 0, oppSum: 0, oppN: 0, year: 0 }));
        a.games++;
        if (row.result === 1) a.w++;
        else if (row.result === 2) a.d++;
        else if (row.result === 3) a.l++;
        const own = pos.turn === 0 ? row.welo : row.belo;
        const opp = pos.turn === 0 ? row.belo : row.welo;
        if (own) {
          a.eloSum += own;
          a.eloN++;
        }
        if (opp) {
          a.oppSum += opp;
          a.oppN++;
        }
        a.year = Math.max(a.year, Math.floor(row.date / 10000));
      }
      moves = [...agg.values()]
        .map((a) => ({ token: a.token, games: a.games, w: a.w, d: a.d, l: a.l, elo: a.eloN ? Math.round(a.eloSum / a.eloN) : 0, oppElo: a.oppN ? Math.round(a.oppSum / a.oppN) : 0, year: a.year }))
        .sort((x, y) => y.games - x.games);
    }
    const out = moves.map((m) => {
      const mv = tokenToMove(pos, m.token);
      const legal = pos.board[mv & 0x7f] !== 0 && pos.isLegalPseudo(mv);
      const score = m.games ? (pos.turn === 0 ? m.w + m.d / 2 : m.l + m.d / 2) / m.games : 0;
      return {
        san: legal ? pos.san(mv) : '?',
        uci: legal ? pos.moveToUci(mv) : '',
        games: m.games,
        w: m.w,
        d: m.d,
        l: m.l,
        score,
        elo: m.elo,
        perf: m.oppElo ? Math.round(m.oppElo + Math.max(-800, Math.min(800, 800 * (score - 0.5)))) : 0,
        year: m.year,
      };
    });
    return { indexed: true, stale, total, moves: out.filter((m) => m.uci), maxPly: h.index.maxPly };
  });

  // Catalogs
  r.get('/api/db/:id/players', (req) => db(req).players(req.query.get('prefix') ?? '', num(req.query.get('limit'), 200)));
  r.get('/api/db/:id/tournaments', (req) => db(req).tournaments(req.query.get('prefix') ?? '', num(req.query.get('limit'), 300)));

  const DICT_KINDS = new Set<DictName>(['players', 'events', 'sites', 'annotators']);
  const parseDictKind = (raw: unknown): DictName => {
    const k = String(raw ?? '') as DictName;
    if (!DICT_KINDS.has(k)) throw new HttpError(400, 'Μη έγκυρη κατηγορία ονομάτων');
    return k;
  };

  r.get('/api/db/:id/names', (req) => {
    const kind = parseDictKind(req.query.get('kind'));
    const q = req.query.get('q') ?? '';
    const limit = Math.max(1, Math.min(300, num(req.query.get('limit'), 50)));
    const withCounts = req.query.get('counts') === '1';
    const recent = req.query.get('recent') === '1';
    return rdb(req).listNames(kind, q, limit, { withCounts, recent });
  });

  r.post('/api/db/:id/names/rename', (req) => {
    const kind = parseDictKind(req.body?.kind);
    const from = String(req.body?.from ?? '');
    const to = String(req.body?.to ?? '');
    const toTrim = to.trim();
    if (!from.trim() || !toTrim || toTrim === '?' || toTrim === '-') {
      throw new HttpError(400, 'Μη έγκυρο όνομα');
    }
    const res = db(req).renameName(kind, from, to);
    if (res.games > 0 || res.merged || res.from !== res.to) {
      lib.markChanged(req.params.id);
      invalidateViews(req.params.id);
    }
    return { ok: true, ...res };
  });

  r.get('/api/db/:id/player', (req) => {
    const gdb = db(req);
    const name = req.query.get('name') ?? '';
    const pid = gdb.playerIdByName(name);
    if (pid === null) throw new HttpError(404, 'Δεν βρέθηκε ο παίκτης');
    const rows = gdb.db
      .prepare('SELECT id, white, black, welo, belo, date, result, eco, event FROM games WHERE white = ? OR black = ? ORDER BY date')
      .all(pid, pid) as Array<{ id: number; white: number; black: number; welo: number; belo: number; date: number; result: number; eco: string; event: number }>;
    const score = { white: [0, 0, 0], black: [0, 0, 0] };
    const ratings = new Map<number, number>();
    const openings = { white: new Map<string, number[]>(), black: new Map<string, number[]>() };
    const opponents = new Map<number, number[]>();
    for (const g of rows) {
      const asWhite = g.white === pid;
      const res = g.result;
      const idx = res === 2 ? 1 : (res === 1 && asWhite) || (res === 3 && !asWhite) ? 0 : res === 0 ? -1 : 2;
      const side = asWhite ? score.white : score.black;
      if (idx >= 0) side[idx]++;
      const elo = asWhite ? g.welo : g.belo;
      const y = Math.floor(g.date / 10000);
      if (elo && y) ratings.set(y, Math.max(ratings.get(y) ?? 0, elo));
      const eco = g.eco ? g.eco : '?';
      const om = asWhite ? openings.white : openings.black;
      const o = om.get(eco) ?? [0, 0, 0];
      if (idx >= 0) o[idx]++;
      om.set(eco, o);
      const opp = asWhite ? g.black : g.white;
      const op = opponents.get(opp) ?? [0, 0, 0];
      if (idx >= 0) op[idx]++;
      opponents.set(opp, op);
    }
    const top = (m: Map<string, number[]>) =>
      [...m.entries()]
        .map(([eco, [w, d, l]]) => ({ eco, games: w + d + l, w, d, l }))
        .sort((a, b) => b.games - a.games)
        .slice(0, 15);
    const topOpp = [...opponents.entries()]
      .map(([id, [w, d, l]]) => ({ name: gdb.playerName(id), games: w + d + l, w, d, l }))
      .sort((a, b) => b.games - a.games)
      .slice(0, 15);
    return {
      name,
      games: rows.length,
      score,
      ratings: [...ratings.entries()].sort((a, b) => a[0] - b[0]).map(([year, elo]) => ({ year, elo })),
      openings: { white: top(openings.white), black: top(openings.black) },
      opponents: topOpp,
      first: Math.floor((rows.find((g) => g.date > 0)?.date ?? 0) / 10000),
      last: rows.length ? Math.floor(rows[rows.length - 1].date / 10000) : 0,
      ids: rows.map((g) => g.id),
    };
  });

  r.get('/api/db/:id/crosstable', (req) => {
    const gdb = db(req);
    const ids = gdb.tournamentGames(num(req.query.get('event')), num(req.query.get('site')), num(req.query.get('year')));
    const rows = gdb.rows(ids);
    const players = new Map<string, { name: string; elo: number; points: number; games: number; results: Map<string, string[]> }>();
    const get = (name: string, elo: number) => {
      let p = players.get(name);
      if (!p) players.set(name, (p = { name, elo, points: 0, games: 0, results: new Map() }));
      if (elo > p.elo) p.elo = elo;
      return p;
    };
    for (const g of rows) {
      const w = get(g.white, g.welo);
      const b = get(g.black, g.belo);
      const [ws, bs] = g.result === 1 ? ['1', '0'] : g.result === 2 ? ['½', '½'] : g.result === 3 ? ['0', '1'] : ['*', '*'];
      if (g.result) {
        w.games++;
        b.games++;
        w.points += g.result === 1 ? 1 : g.result === 2 ? 0.5 : 0;
        b.points += g.result === 3 ? 1 : g.result === 2 ? 0.5 : 0;
      }
      (w.results.get(b.name) ?? w.results.set(b.name, []).get(b.name)!).push(ws);
      (b.results.get(w.name) ?? b.results.set(w.name, []).get(w.name)!).push(bs);
    }
    const score = (r: string) => (r === '1' ? 1 : r === '½' ? 0.5 : 0);
    const tb = tiebreaks(
      [...players.values()].map((p) => ({
        name: p.name,
        points: p.points,
        games: [...p.results].flatMap(([opp, rs]) => rs.filter((r) => r !== '*').map((r) => ({ opp, score: score(r) }))),
      })),
    );
    // round-robin: few players who (almost) all played each other, or no round numbers
    const n = players.size;
    const avgGames = [...players.values()].reduce((a, p) => a + p.games, 0) / Math.max(1, n);
    const hasRounds = rows.some((g) => parseInt(g.round, 10) > 0);
    const roundRobin = n <= 24 && (avgGames >= 0.75 * (n - 1) || !hasRounds);
    const order = tiebreakOrder(roundRobin);
    const list = [...players.values()].sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      const ta = tb.get(a.name)!;
      const tbb = tb.get(b.name)!;
      for (const k of order) if (tbb[k] !== ta[k]) return tbb[k] - ta[k];
      return b.elo - a.elo;
    });
    // Swiss system: results by round (opponent, color, result)
    const rank = new Map(list.map((p, i) => [p.name, i + 1]));
    const rounds = new Map<string, Array<{ round: number; opp: number; color: 'w' | 'b'; res: string }>>();
    let maxRound = 0;
    for (const g of rows) {
      const rd = parseInt(g.round, 10);
      if (!Number.isFinite(rd) || rd <= 0) continue;
      maxRound = Math.max(maxRound, rd);
      const [ws, bs] = g.result === 1 ? ['1', '0'] : g.result === 2 ? ['½', '½'] : g.result === 3 ? ['0', '1'] : ['*', '*'];
      (rounds.get(g.white) ?? rounds.set(g.white, []).get(g.white)!).push({ round: rd, opp: rank.get(g.black) ?? 0, color: 'w', res: ws });
      (rounds.get(g.black) ?? rounds.set(g.black, []).get(g.black)!).push({ round: rd, opp: rank.get(g.white) ?? 0, color: 'b', res: bs });
    }
    return {
      event: rows[0]?.event ?? '',
      site: rows[0]?.site ?? '',
      maxRound: Math.min(maxRound, 30),
      roundRobin,
      tiebreaks: order,
      players: list.map((p) => ({
        name: p.name,
        elo: p.elo,
        points: p.points,
        games: p.games,
        tb: tb.get(p.name)!,
        results: roundRobin ? list.map((o) => (o.name === p.name ? null : (p.results.get(o.name) ?? []).join(' '))) : [],
        rounds: (rounds.get(p.name) ?? []).sort((a, b) => a.round - b.round),
      })),
      ids: Array.from(ids),
    };
  });

  /**
   * Strip annotations from the entire database (UnAnnotateDB): variations, comments (including clocks /
   * evals), NAG symbols, graphics. Job with progress; only touches annotated games.
   */
  r.post('/api/db/:id/unannotate', (req) => {
    const opts = { variations: Boolean(req.body?.variations), comments: Boolean(req.body?.comments), nags: Boolean(req.body?.nags), shapes: Boolean(req.body?.shapes) };
    const mask = (opts.variations ? GF_VARIATIONS : 0) | (opts.comments ? GF_COMMENTS : 0) | (opts.nags ? GF_NAGS : 0) | (opts.shapes ? GF_SHAPES : 0);
    if (!mask) throw new HttpError(400, 'Δεν επιλέχθηκε τι θα αφαιρεθεί');
    const dbId = req.params.id;
    const job = lib.runJob(dbId, 'Αφαίρεση σχολιασμού', async (gdb, j, progress) => {
      const ids = gdb.idsWithFlags(mask);
      for (let i = 0; i < ids.length && !j.abort.signal.aborted; i += 2000) {
        gdb.stripGames(ids.subarray(i, i + 2000), opts);
        progress(Math.min(ids.length, i + 2000), ids.length);
        await new Promise((r) => setImmediate(r));
      }
      invalidateViews(dbId);
    });
    return { id: job.id };
  });

  /** Where a database's newest games reside: at low IDs (e.g., Lumbras, 2026 -> 1950) or high IDs. */
  const newestFirst = new WeakMap<GameDatabase, boolean>();
  const isNewestFirst = (gdb: GameDatabase): boolean => {
    let v = newestFirst.get(gdb);
    if (v === undefined) {
      const avg = (where: string, ...args: number[]) => (gdb.db.prepare(`SELECT avg(date) AS d FROM games WHERE ${where} AND date > 0`).get(...args) as { d: number | null }).d ?? 0;
      v = avg('id <= ?', gdb.minId() + 500) > avg('id >= ?', gdb.maxId() - 500);
      newestFirst.set(gdb, v);
    }
    return v;
  };

  /**
   * "Reference": games for a position. Out of the 6,000 most recent
   * for the position, strong-player games first (both >= 2400) sorted by date, then
   * the rest by average Elo; includes the game continuation from the position.
   */
  r.post('/api/db/:id/position-games', async (req) => {
    const h = lib.handle(req.params.id);
    const fen = String(req.body?.fen ?? START_FEN);
    const limit = Math.min(100, Math.max(1, num(req.body?.limit, 40)));
    const pos = Position.fromFen(fen);
    const ply = (pos.fullmove - 1) * 2 + pos.turn;
    const fromEnd = !isNewestFirst(h.db);
    let ids: Int32Array;
    let total: number;
    if (h.index && h.db.getMeta('indexStale') !== '1' && (ply < h.index.maxPly || h.index.count(pos.hashHi, pos.hashLo) > 0)) {
      ({ ids, total } = h.index.edgeGameIds(pos.hashHi, pos.hashLo, 6000, fromEnd));
    } else {
      const p = await positionIds(req, fen);
      total = p.total;
      ids = fromEnd ? p.ids.subarray(Math.max(0, p.ids.length - 6000)) : p.ids.subarray(0, 6000);
    }
    const strong = (g: GameRow) => Math.min(g.welo, g.belo) >= 2400;
    const rows = h.db.rows(ids).filter((g) => !(g.flags & GF_DELETED));
    rows.sort((a, b) => Number(strong(b)) - Number(strong(a)) || (strong(a) ? b.date - a.date : b.welo + b.belo - (a.welo + a.belo) || b.date - a.date));
    const scratch = new Position();
    const games = rows.slice(0, limit).map((g) => {
      // next moves of the game from this position
      const next: string[] = [];
      const md = h.db.moveData(g.id);
      let found = false;
      if (md) {
        replayMainline(md.tokens, scratch, md.fen, (pp, _ply, tk) => {
          if (!found && pp.hashHi === pos.hashHi && pp.hashLo === pos.hashLo) found = true;
          if (!found) return false;
          if (tk === 0xffff || next.length >= 4) return true;
          next.push(pp.san(tokenToMove(pp, tk)));
          return false;
        });
      }
      return { id: g.id, white: g.white, black: g.black, welo: g.welo, belo: g.belo, result: g.result, date: g.date, event: g.event, next };
    });
    return { total, games };
  });

  /** Find duplicate games (same players, result, and moves); they are marked as deleted. */
  r.post('/api/db/:id/doubles', async (req) => {
    const gdb = db(req);
    // in the worker: on huge databases the scan takes minutes (cancel via scanId, same as lists)
    const id = req.body?.scanId ? String(req.body.scanId) : '';
    const ac = new AbortController();
    if (id) scansRunning.set(id, ac);
    let dups: number[];
    try {
      // progress without a label: the window keeps its own ("Duplicate games…", also in English)
      dups = [...(await workerRequest({ file: gdb.file, op: 'doubles' }, ac.signal, id ? (done, total) => r.broadcast('scan', { id, done, total }) : undefined))];
    } catch (e) {
      if (ac.signal.aborted) throw new HttpError(499, 'Η αναζήτηση ακυρώθηκε');
      throw e;
    } finally {
      if (id) scansRunning.delete(id);
    }
    if (req.body?.mark !== false && dups.length) gdb.setDeleted(dups, true);
    invalidateViews(req.params.id);
    return { doubles: dups.length, ids: dups };
  });

  // -------------------------------------------------------------------------
  // Windows: each database / game in its own window. The window
  // descriptor stays here and the new window requests it by its key (#open=…).

  const windowTabs = new Map<string, unknown>();
  const localOrigin = (value: unknown): URL => {
    let origin: URL;
    try {
      origin = new URL(String(value ?? ''));
    } catch {
      throw new HttpError(400, 'Άκυρη διεύθυνση παραθύρου');
    }
    if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)) throw new HttpError(400, 'Μόνο τοπικά παράθυρα');
    return origin;
  };

  // Compatibility with 0.3.0 windows that are still open: they send the modified game
  // when closing, and the server opens a small "Save?" prompt window. (0.4.0 asks inside the same
  // window, see browser.ts.)
  const closing = new Map<string, { tab: unknown; timer: ReturnType<typeof setTimeout> }>();
  const prompts = new Map<string, unknown>();
  r.post('/api/window/closed', (req) => {
    const origin = localOrigin(req.body?.origin);
    const key = String(req.body?.key ?? '');
    const tab = req.body?.tab;
    if (!tab || tab.kind !== 'game' || typeof tab.pgn !== 'string') throw new HttpError(400, 'Άκυρη παρτίδα');
    const b = req.body?.bounds as { x: number; y: number; w: number; h: number } | undefined;
    // open: false → only the prompt key, without opening a window (for tests)
    if (req.body?.open === false) {
      const pk = crypto.randomUUID().slice(0, 12);
      prompts.set(pk, tab);
      return { ok: true, pk };
    }
    const timer = setTimeout(() => {
      closing.delete(key);
      const pk = crypto.randomUUID().slice(0, 12);
      prompts.set(pk, tab);
      const size = { w: 540, h: 330 };
      const pos = b && [b.x, b.y, b.w, b.h].every(Number.isFinite) ? { x: Math.round(b.x + (b.w - size.w) / 2), y: Math.round(b.y + (b.h - size.h) / 3) } : undefined;
      openAppWindow(`${origin.origin}/#closeprompt=${pk}`, size, pos);
    }, 1500);
    clearTimeout(closing.get(key)?.timer);
    closing.set(key, { tab, timer });
    return { ok: true };
  });
  r.get('/api/closeprompt/:pk', (req) => {
    if (!prompts.has(req.params.pk)) throw new HttpError(404, 'Η ερώτηση δεν βρέθηκε');
    return { tab: prompts.get(req.params.pk) };
  });
  r.post('/api/closeprompt/:pk/done', (req) => {
    prompts.delete(req.params.pk);
    return { ok: true };
  });

  // the page showed its own "Save?" prompt (see browser.ts)
  r.post('/api/window/asked', (req) => {
    markAsked(String(req.body?.key ?? 'main'));
    return { ok: true };
  });
  r.get('/api/browser-status', () => browserStatus());
  // numbering for new games: "New game 1", "New game 2", …
  let gameNumber = 0;
  r.post('/api/game-number', () => ({ n: ++gameNumber }));

  r.post('/api/window', (req) => {
    const origin = localOrigin(req.body?.origin);
    const key = crypto.randomUUID().slice(0, 12);
    windowTabs.set(key, req.body?.tab ?? null);
    if (windowTabs.size > 500) windowTabs.delete(windowTabs.keys().next().value!);
    const kind = String(req.body?.tab?.kind ?? '');
    const size = kind === 'settings' ? { w: 1120, h: 880 } : kind === 'db' || kind === 'library' ? { w: 1500, h: 950 } : { w: 1400, h: 920 };
    // open: false → only the key (the client opens the window itself, e.g. in tests)
    if (req.body?.open !== false) {
      // all windows open maximized to use the full screen (and Settings opens centered)
      maximizeOnOpen(key);
      openAppWindow(`${origin.origin}/#open=${key}`, size, undefined, { maximized: true });
    }
    return { ok: true, key };
  });
  let onHostConnect: (() => void) | null = null;
  registerWindowHost(r, () => onHostConnect?.());
  r.get('/api/window/:key', (req) => {
    const pending = closing.get(req.params.key);
    if (pending) {
      clearTimeout(pending.timer);
      closing.delete(req.params.key);
      windowTabs.set(req.params.key, pending.tab);
      return { tab: pending.tab };
    }
    if (!windowTabs.has(req.params.key)) throw new HttpError(404, 'Το παράθυρο δεν βρέθηκε');
    return { tab: windowTabs.get(req.params.key) };
  });

  // -------------------------------------------------------------------------
  // Database improvement (ImproveDB): analyze → preview → apply what the user kept

  const improvePlans = new Map<string, RenamePlan & { dbId: string; ref: string | null; opts: ImproveOptions; fills: Fills }>();
  const CANCELLED = new Error('cancelled');
  const ticker =
    (j: { abort: AbortController }, progress: (done: number, total: number, message?: string) => void) =>
    async (done: number, total: number, message: string) => {
      progress(done, total, message);
      await new Promise((r) => setImmediate(r));
      if (j.abort.signal.aborted) throw CANCELLED;
    };

  r.post('/api/db/:id/improve', (req) => {
    const dbId = req.params.id;
    const refId = req.body?.reference ? String(req.body.reference) : null;
    if (refId === dbId) throw new HttpError(400, 'Η βάση αναφοράς πρέπει να είναι άλλη');
    const opts: ImproveOptions = { names: req.body?.names !== false, elo: req.body?.elo !== false, fide: req.body?.fide !== false };
    if (db(req).count() > 1_000_000) throw new HttpError(413, 'Πολύ μεγάλη βάση για βελτίωση (όριο 1.000.000 παρτίδες)');
    const ref = refId ? lib.handle(refId).db : null;
    const job = lib.runJob(dbId, 'Βελτίωση βάσης: ανάλυση', async (gdb, j, progress) => {
      const tick = ticker(j, progress);
      try {
        const plan = await planRenames(gdb, ref, opts.names, tick);
        const fills = await computeFills(gdb, ref, new Map(plan.renames.map((x) => [x.from, x.to])), plan.refByFinal, opts, tick);
        for (const [k, v] of improvePlans) if (v.dbId === dbId) improvePlans.delete(k);
        improvePlans.set(j.id, { dbId, ref: refId, opts, ...plan, fills });
      } catch (e) {
        if (e !== CANCELLED) throw e;
      }
    });
    return { id: job.id };
  });

  r.get('/api/improve/:job', (req) => {
    const p = improvePlans.get(req.params.job);
    if (!p) throw new HttpError(404, 'Δεν βρέθηκε η ανάλυση');
    const fromRef = p.fills.elo.filter((e) => e.source === 'ref').length;
    return {
      renames: p.renames,
      ambiguous: p.ambiguous,
      elo: { sides: p.fills.elo.length, games: new Set(p.fills.elo.map((e) => e.id)).size, fromRef, sample: p.fills.elo.slice(0, 40) },
      fide: {
        players: p.fills.fide.length,
        games: p.fills.fide.reduce((s, f) => s + f.games.length, 0),
        sample: p.fills.fide.slice(0, 40).map((f) => ({ player: f.player, fideId: f.fideId, source: f.source, games: f.games.length })),
      },
    };
  });

  /** Apply: the renames kept by the user ({renames: [from…]}), then Elo / FIDE ID from scratch. */
  r.post('/api/improve/:job/apply', (req) => {
    const p = improvePlans.get(req.params.job);
    if (!p) throw new HttpError(404, 'Δεν βρέθηκε η ανάλυση');
    const accept = new Set<string>(Array.isArray(req.body?.renames) ? req.body.renames.map(String) : []);
    const ref = p.ref ? lib.handle(p.ref).db : null;
    const job = lib.runJob(p.dbId, 'Βελτίωση βάσης: εφαρμογή', async (gdb, j, progress) => {
      const tick = ticker(j, progress);
      try {
        const renames = p.renames.filter((x) => accept.has(x.from));
        for (let i = 0; i < renames.length; i++) {
          if (i % 200 === 0) await tick(i, renames.length, 'Μετονομασίες');
          gdb.renamePlayer(renames[i].from, renames[i].to);
        }
        // with the names as kept: a rejected merge does not assign Elo to someone else
        const fills = await computeFills(gdb, ref, new Map(), p.spelling, p.opts, tick);
        // in chunks: the server stays responsive (a large local database has ~300,000 FIDE ID tags)
        for (let i = 0; i < fills.elo.length; i += 5000) {
          await tick(i, fills.elo.length, 'Εγγραφή Elo');
          gdb.setElos(fills.elo.slice(i, i + 5000));
        }
        const tags = fills.fide.flatMap((f) => f.games.map((g) => ({ id: g.id, tags: { [g.side === 'w' ? 'WhiteFideId' : 'BlackFideId']: f.fideId } })));
        for (let i = 0; i < tags.length; i += 5000) {
          await tick(i, tags.length, 'Εγγραφή FIDE ID');
          gdb.addTags(tags.slice(i, i + 5000));
        }
        progress(1, 1, `Μετονομασίες ${renames.length} · Elo ${fills.elo.length} · FIDE ID ${tags.length}`);
      } catch (e) {
        if (e !== CANCELLED) throw e;
      } finally {
        invalidateViews(p.dbId);
      }
    });
    improvePlans.delete(req.params.job);
    return { id: job.id };
  });

  /**
   * Repertoire report: for each line end in the repertoire database, the games
   * in a reference database that reach it (total count and most recent ones).
   */
  r.post('/api/repertoire/report', (req) => {
    const rep = lib.handle(String(req.body?.repertoire)).db;
    const ref = lib.handle(String(req.body?.reference));
    if (!ref.index) throw new HttpError(409, 'Η βάση αναφοράς δεν έχει ευρετήριο θέσεων');
    const minPly = Math.max(1, num(req.body?.minPly, 6));
    const perLine = Math.min(20, Math.max(1, num(req.body?.perLine, 5)));
    const leaves = new Map<string, { fen: string; line: string; ply: number; hi: number; lo: number; repGame: number }>();
    for (const g of rep.iterateMoves()) {
      const game = decodeGame(g.tokens, null, g.fen ?? START_FEN);
      const walk = (n: GameNode, path: string[]) => {
        if (!n.children.length) {
          if (n.ply >= minPly) {
            const p = Position.fromFen(n.fen);
            const key = p.hashKey();
            if (!leaves.has(key) && leaves.size < 1000) leaves.set(key, { fen: n.fen, line: path.join(' '), ply: n.ply, hi: p.hashHi, lo: p.hashLo, repGame: g.id });
          }
          return;
        }
        for (const c of n.children) {
          const label = c.whiteMoved(game.startTurn) ? `${c.moveNumber(game.startFullmove, game.startTurn)}.${c.san}` : path.length ? c.san : `${c.moveNumber(game.startFullmove, game.startTurn)}...${c.san}`;
          walk(c, [...path, label]);
        }
      };
      walk(game.root, []);
    }
    const out = [];
    for (const leaf of leaves.values()) {
      const { ids, total } = ref.index.gameIds(leaf.hi, leaf.lo, 50000);
      let recent: Array<{ id: number; white: string; black: string; welo: number; belo: number; date: number; result: number; event: string }> = [];
      if (ids.length) {
        const top = ref.db.db
          .prepare(`SELECT id FROM games WHERE id IN (${Array.from(ids.subarray(0, 50000)).join(',')}) ORDER BY date DESC LIMIT ${perLine}`)
          .all() as Array<{ id: number }>;
        recent = ref.db.rows(top.map((t) => t.id));
      }
      out.push({ line: leaf.line, fen: leaf.fen, ply: leaf.ply, games: total, beyondIndex: leaf.ply > ref.index.maxPly, recent });
    }
    out.sort((a, b) => b.games - a.games || a.line.localeCompare(b.line));
    return { lines: out, truncated: leaves.size >= 1000, indexMaxPly: ref.index.maxPly };
  });

  // -------------------------------------------------------------------------
  // Engines

  r.get('/api/engines', () => {
    const known = new Set(lib.settings.engines.map((e) => path.resolve(e.path).toLowerCase()));
    return {
      engines: lib.settings.engines,
      defaultEngine: lib.settings.defaultEngine,
      discovered: discoverEngines().filter((p) => !known.has(path.resolve(p).toLowerCase())),
    };
  });

  r.post('/api/engines', async (req) => {
    const exe = String(req.body?.path ?? '');
    if (!fs.existsSync(exe)) throw new HttpError(400, 'Δεν βρέθηκε το εκτελέσιμο της μηχανής');
    return addEngine(lib, exe);
  });

  r.put('/api/engines/:eid', (req) => {
    const { makeDefault: _md, ...patch } = (req.body ?? {}) as Record<string, unknown>;
    void _md;
    const engines = lib.settings.engines.map((e) => (e.id === req.params.eid ? ({ ...e, ...patch, id: e.id } as EngineConfig) : e));
    lib.saveSettings({ engines, defaultEngine: req.body?.makeDefault ? req.params.eid : lib.settings.defaultEngine });
    return { engines };
  });

  r.del('/api/engines/:eid', (req) => {
    const engines = lib.settings.engines.filter((e) => e.id !== req.params.eid);
    lib.saveSettings({ engines, defaultEngine: lib.settings.defaultEngine === req.params.eid ? (engines[0]?.id ?? null) : lib.settings.defaultEngine });
    return { engines };
  });

  r.get('/api/engines/:eid/options', async (req) => {
    const cfg = lib.settings.engines.find((e) => e.id === req.params.eid);
    if (!cfg) throw new HttpError(404, 'Δεν βρέθηκε η μηχανή');
    return probeEngine(cfg.path);
  });

  r.post('/api/analysis/start', async (req) => {
    const engineId = String(req.body?.engineId ?? lib.settings.defaultEngine ?? '');
    return analysis.start(String(req.body?.session), engineId, String(req.body?.fen), num(req.body?.multipv, 3));
  });
  r.post('/api/analysis/stop', async (req) => {
    await analysis.stop(String(req.body?.session));
    return { ok: true };
  });
  r.post('/api/analysis/close', (req) => {
    analysis.close(String(req.body?.session));
    return { ok: true };
  });
  /**
   * Engine move (playing against engine or bot): `skill` / `elo` (strength), `movetime` or `nodes` / `depth`
   * (search limit), `multipv` (1-5: lines for personality bots, returned in `lines`).
   */
  r.post('/api/engine/move', async (req) => {
    const engineId = String(req.body?.engineId ?? lib.settings.defaultEngine ?? '');
    const extra: Record<string, number | string> = {};
    if (req.body?.skill !== undefined) extra['Skill Level'] = Math.max(0, Math.min(20, num(req.body.skill, 20)));
    if (req.body?.elo) {
      extra['UCI_LimitStrength'] = 'true';
      extra['UCI_Elo'] = num(req.body.elo, 1500);
    }
    // `play`: play options instead of analysis options (e.g. Leela with contempt)
    const play = Object.keys(extra).length > 0 || req.body?.play === true;
    const nodes = req.body?.nodes ? Math.max(100, Math.min(50_000_000, Math.round(num(req.body.nodes, 10_000)))) : 0;
    const depth = req.body?.depth ? Math.max(1, Math.min(60, Math.round(num(req.body.depth, 10)))) : 0;
    const limits = nodes ? { nodes } : depth ? { depth } : { movetime: Math.max(50, num(req.body?.movetime, 1000)) };
    const multipv = Math.max(1, Math.min(5, Math.round(num(req.body?.multipv, 1))));
    const u = await analysis.evaluate(engineId, String(req.body?.fen), limits, extra, play, multipv, validHistory(req.body?.startFen, req.body?.moves, String(req.body?.fen)));
    return { bestmove: u.bestmove, line: u.lines[0] ?? null, ...(multipv > 1 ? { lines: u.lines } : {}) };
  });
  /**
   * "Motivated" engine move ("Play the position"): among equal moves, picks the one that gives the opponent the
   * most chances to make a mistake, avoiding pointless simplifications (`pressure.ts`). `movetime`: total thinking time.
   */
  r.post('/api/engine/pressure', async (req) => {
    const engineId = String(req.body?.engineId ?? lib.settings.defaultEngine ?? '');
    const fen = String(req.body?.fen ?? '');
    try {
      Position.fromFen(fen);
    } catch {
      throw new HttpError(400, 'Άκυρη θέση (FEN)');
    }
    const movetime = Math.max(300, Math.min(10_000, num(req.body?.movetime, 2000)));
    return pressureMove(analysis, engineId, fen, validHistory(req.body?.startFen, req.body?.moves, fen), movetime);
  });

  // full game analysis: { startFen, moves (UCI), movetime (ms per position), sides, bookPlies, deep }
  r.post('/api/analysis/game', (req) => {
    const b = req.body ?? {};
    const engineId = String(b.engineId ?? lib.settings.defaultEngine ?? '');
    const job = analysis.analyzeGame(engineId, {
      startFen: typeof b.startFen === 'string' ? b.startFen : START_FEN,
      moves: Array.isArray(b.moves) ? b.moves.map(String) : [],
      preset: b.preset === 'normal' || b.preset === 'deep' ? b.preset : 'fast',
      sides: b.sides === 'white' || b.sides === 'black' ? b.sides : 'both',
      bookPlies: Math.max(0, Math.floor(num(b.bookPlies, 0))),
      deep: b.deep !== false,
    });
    return { id: job.id, total: job.total };
  });
  r.get('/api/analysis/game/:job', (req) => {
    const j = analysis.jobs.get(req.params.job);
    if (!j) throw new HttpError(404, 'Δεν βρέθηκε η εργασία');
    return j;
  });
  r.post('/api/analysis/game/:job/cancel', (req) => {
    analysis.cancelJob(req.params.job);
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Online (Lichess): opening book, cloud evaluation, tablebases

  const onlineCache = new Map<string, unknown>();
  async function cachedFetch(url: string): Promise<unknown> {
    if (!lib.settings.onlineLookups) throw new HttpError(403, 'Οι online αναζητήσεις είναι απενεργοποιημένες στις ρυθμίσεις');
    const hit = onlineCache.get(url);
    if (hit) return hit;
    const res = await fetch(url, { headers: { 'User-Agent': `RuruChess/${VERSION} (local chess app)` }, signal: AbortSignal.timeout(10000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new HttpError(502, `Η υπηρεσία απάντησε ${res.status}`);
    const data = await res.json();
    onlineCache.set(url, data);
    if (onlineCache.size > 2000) onlineCache.delete(onlineCache.keys().next().value!);
    return data;
  }

  r.get('/api/online/cloud', (req) => cachedFetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(req.query.get('fen') ?? START_FEN)}&multiPv=${num(req.query.get('multiPv'), 3)}`));
  // Wikibooks «Chess Opening Theory»: μόνο σελίδες αυτού του βιβλίου, για να μη γίνει η διαδρομή ανοιχτός proxy
  r.get('/api/online/wikibooks', (req) => {
    const title = req.query.get('title') ?? '';
    if (!/^Chess Opening Theory(\/[^?#|<>[\]{}]+)*$/.test(title) || title.length > 300) throw new HttpError(400, 'bad title');
    return cachedFetch(`https://en.wikibooks.org/w/api.php?action=parse&format=json&formatversion=2&prop=text&redirects=1&page=${encodeURIComponent(title)}`);
  });
  r.get('/api/online/tablebase', (req) => cachedFetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(req.query.get('fen') ?? '')}`));

  // -------------------------------------------------------------------------
  // Settings, files, dialogs

  r.get('/api/settings', () => lib.settings);
  const SETTINGS_KEYS = ['language', 'boardTheme', 'pieceSet', 'showCoordinates', 'animationMs', 'onlineLookups', 'watchLive', 'myGames', 'updateCheck', 'autoUpdate', 'defaultEngine', 'ui', 'bookPath', 'namesPath'];
  const settingsPatch = (body: Record<string, unknown> | null | undefined) => {
    const patch: Record<string, unknown> = {};
    for (const k of SETTINGS_KEYS) if (body && k in body) patch[k] = body[k];
    return patch;
  };
  // "Apply" without saving: all windows temporarily reflect changes from the settings
  // window (`owner`). They revert to saved settings on "Discard changes" or as soon as the settings
  // window closes (its connection drops); changes are persisted only on "Save".
  let preview: { owner: string; patch: Record<string, unknown> } | null = null;
  let revertTimer: ReturnType<typeof setTimeout> | null = null;
  const shown = () => {
    if (!preview) return lib.settings;
    const { ui, ...rest } = preview.patch as { ui?: Record<string, unknown> };
    return { ...lib.settings, ...rest, ui: { ...((lib.settings.ui as Record<string, unknown>) ?? {}), ...(ui ?? {}) }, preview: true };
  };
  const syncHostZoom = () => {
    const ui = shown().ui as Record<string, unknown> | undefined;
    setHostZoom(normalizeZoomFactor(ui?.uiZoom));
  };
  onHostConnect = () => {
    syncHostZoom();
    opts?.onSettingsSaved?.();
  };
  // every save is broadcast to all windows (SSE "settings"), along with any active "Apply" preview
  lib.onSettingsChange = () => {
    r.broadcast('settings', shown());
    syncHostZoom();
  };
  r.onClientClose = (win) => {
    if (!preview || preview.owner !== win) return;
    if (revertTimer) clearTimeout(revertTimer);
    // brief grace period: if it merely reconnects (e.g. F5), the "Apply" preview remains
    revertTimer = setTimeout(() => {
      revertTimer = null;
      if (preview?.owner !== win) return;
      preview = null;
      r.broadcast('settings', lib.settings);
      syncHostZoom();
    }, 1500);
  };
  r.onClientOpen = (win) => {
    if (revertTimer && preview?.owner === win) {
      clearTimeout(revertTimer);
      revertTimer = null;
    }
  };
  r.put('/api/settings', (req) => {
    preview = null;
    const patch = settingsPatch(req.body);
    let createdMyGames = false;
    if ('myGames' in patch && myGamesOf(patch.myGames)) {
      const existed = lib.entries.some((e) => e.kind === 'mygames');
      lib.ensureMyGames();
      createdMyGames = !existed;
      patch.myGamesDismissed = false;
    }
    const saved = lib.saveSettings(patch);
    if (createdMyGames) r.broadcast('library', lib.list());
    opts?.onSettingsSaved?.();
    return saved;
  });
  // single UI key (e.g. board layout): merge into saved settings rather than overwriting
  r.put('/api/settings/ui', (req) => lib.saveSettings({ ui: { ...((lib.settings.ui as Record<string, unknown>) ?? {}), ...((req.body ?? {}) as Record<string, unknown>) } }));
  r.post('/api/settings/preview', (req) => {
    preview = req.body?.settings ? { owner: String(req.body?.win ?? ''), patch: settingsPatch(req.body.settings as Record<string, unknown>) } : null;
    r.broadcast('settings', shown());
    syncHostZoom();
    return { ok: true };
  });
  syncHostZoom();

  // Polyglot opening book
  r.get('/api/book', (req) => {
    const file = String(lib.settings.bookPath ?? '');
    if (!file || !fs.existsSync(file)) return { configured: false, moves: [] };
    return { configured: true, name: path.basename(file), moves: bookMoves(file, req.query.get('fen') ?? START_FEN) };
  });

  // The player-name dictionary of the PDF "Header" (names.ts): its status (and loading) and the matches
  r.get('/api/names', () => namesStatus(String(lib.settings.namesPath ?? '')));
  r.post('/api/names/match', (req) => {
    const list: unknown = req.body?.names;
    if (!Array.isArray(list) || list.length > 12) throw new HttpError(400, 'Ως 12 ονόματα κάθε φορά');
    const names = list.map((n) => String(n ?? '').slice(0, 120));
    // (lines without the players separately: maybe two players without a separator)
    const more: unknown = req.body?.pairs ?? [];
    if (!Array.isArray(more) || more.length > 4) throw new HttpError(400, 'Ως 4 γραμμές κάθε φορά');
    const pairs = more.map((n) => String(n ?? '').slice(0, 120));
    try {
      const file = String(lib.settings.namesPath ?? '');
      return { matches: matchNames(file, names), pairs: splitPairs(file, pairs) };
    } catch (e) {
      throw new HttpError(400, `Το λεξικό ονομάτων δεν διαβάζεται: ${(e as Error).message}`);
    }
  });

  r.get('/api/openings.tsv', (req) => {
    req.res.writeHead(200, { 'Content-Type': 'text/tab-separated-values; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    req.res.end(fs.readFileSync(OPENINGS_TSV));
    return HANDLED;
  });

  r.get('/api/fs/quick', () => quickFolders());
  // without a folder: drive roots (Windows) or "/" (Linux / macOS)
  r.get('/api/fs/list', (req) => listFolder(req.query.get('dir') || ''));

  // Electron (also on Windows) if available, otherwise the OS native dialog (fileDialog.ts)
  r.post('/api/dialog/open', async (req) => ({ paths: await fileDialog('open', String(req.body?.initialDir ?? ''), '') }));
  r.post('/api/dialog/save', async (req) => ({ paths: await fileDialog('save', String(req.body?.initialDir ?? ''), String(req.body?.name ?? 'export.pgn')) }));
  r.post('/api/dialog/exe', async () => ({ paths: await fileDialog('exe', '', '') }));
  r.post('/api/dialog/book', async () => ({ paths: await fileDialog('book', '', '') }));
  r.post('/api/dialog/text', async () => ({ paths: await fileDialog('text', '', '') }));
  r.post('/api/dialog/savebook', async (req) => ({ paths: await fileDialog('savebook', '', String(req.body?.name ?? 'book.bin')) }));
  r.post('/api/dialog/savedb', async (req) => ({ paths: await fileDialog('savedb', String(req.body?.initialDir ?? ''), String(req.body?.name ?? 'Νέα βάση.kbdb')) }));

  // "Show in folder": Electron if available, otherwise explorer / open / xdg-open (never the file itself)
  r.post('/api/open-folder', (req) => {
    const p = String(req.body?.path ?? '');
    if (p && path.isAbsolute(p) && fs.existsSync(p) && !showItem(p)) {
      const open = revealCommand(p, fs.statSync(p).isDirectory());
      spawnDetached(open.cmd, open.args, { windowsHide: false });
    }
    return { ok: true };
  });

  void RESULT_TEXT;
}
