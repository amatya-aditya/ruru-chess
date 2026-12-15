/**
 * Analysis sessions (the "engine window": one or more engines running
 * concurrently) and full-game analysis (mistake check).
 */
import crypto from 'node:crypto';
import { UciEngine, type AnalysisUpdate, type EngineIdentity } from './engine.ts';
import { Position, START_FEN } from '../core/chess.ts';
import os from 'node:os';
import type { EngineConfig, Library } from './library.ts';
import { HttpError } from './library.ts';
import { ANALYSIS_PRESETS, DEEP_CHECKS, analysisWorkers, criticalPlies, parallelEngine, type AnalysisPreset, type GameEval, type SearchLimits, type Sides } from '../core/review.ts';

interface Session {
  id: string;
  engineId: string;
  engine: UciEngine;
  starting: Promise<EngineIdentity> | null;
  /** request sequence number: stale analyses are ignored */
  ticket: number;
}

export type { GameEval };

export interface GameAnalysisJob {
  id: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  /** completed searches / total (increases when pass 2 begins) */
  done: number;
  total: number;
  /** 1: full-game scan, 2: deeper check of critical moments */
  pass: 1 | 2;
  /** evals[i]: position after i plies (null: not analyzed yet) */
  evals: Array<GameEval | null>;
  error?: string;
  cancelled: boolean;
}

export interface GameAnalysisRequest {
  startFen: string;
  /** the main line in UCI */
  moves: string[];
  /** search limits per pass (depth / nodes, or time for Lc0 / Maia) */
  preset: AnalysisPreset;
  sides: Sides;
  /** initial opening theory plies (positions before the end of theory are skipped) */
  bookPlies: number;
  /** pass 2 (deeper check of critical moments) */
  deep: boolean;
  /** parallel engines (default: `analysisWorkers` of CPU cores); only for alpha-beta engines */
  workers?: number;
}

/** Multiplier for extra time spent re-checking critical moves in Lc0 / Maia (see DEEP_CHECKS). */
export const DEEP_FACTOR = 2.5;

export interface GameAnalysisPlan {
  fens: string[];
  /** the sole legal move (UCI and SAN), where only one exists (excluding the final position) */
  forced: Array<{ uci: string; san: string } | null>;
  /** end of game: checkmate or stalemate */
  terminal: Array<'mate' | 'stalemate' | null>;
  /** positions to search, in reverse order from end to start (to warm up the engine's transposition table) */
  order: number[];
  /** lines per position: 2 for the analyzed side (for ! / !!), otherwise 1 */
  multipv: number[];
  bookPlies: number;
}

/**
 * Full-game analysis plan: positions from the starting position and moves (which must be legal),
 * which ones are skipped (theory before its end, forced single move, game end), and the search order.
 */
export function planGameAnalysis(startFen: string, moves: string[], sides: Sides, bookPlies: number): GameAnalysisPlan {
  if (!moves.length) throw new HttpError(400, 'Η παρτίδα δεν έχει κινήσεις');
  if (moves.length > 1000) throw new HttpError(400, 'Πολύ μεγάλη παρτίδα');
  let p: Position;
  try {
    p = Position.fromFen(startFen);
  } catch {
    throw new HttpError(400, 'Άκυρη αρχική θέση (FEN)');
  }
  const n = moves.length;
  const fens: string[] = [];
  const forced: GameAnalysisPlan['forced'] = [];
  const terminal: GameAnalysisPlan['terminal'] = [];
  const multipv: number[] = [];
  for (let i = 0; i <= n; i++) {
    fens.push(p.fen());
    const legal = p.legalMoves();
    terminal.push(legal.length ? null : p.inCheck() ? 'mate' : 'stalemate');
    forced.push(legal.length === 1 && i < n ? { uci: p.moveToUci(legal[0]), san: p.san(legal[0]) } : null);
    multipv.push(sides === 'both' || (sides === 'white') === (p.turn === 0) ? 2 : 1);
    if (i === n) break;
    const m = typeof moves[i] === 'string' ? p.parseUci(moves[i]) : 0;
    if (!m) throw new HttpError(400, `Μη νόμιμη κίνηση στην ημικίνηση ${i + 1}`);
    if (terminal[i]) throw new HttpError(400, 'Κινήσεις μετά το τέλος της παρτίδας');
    p.makeMove(m);
  }
  const book = Math.max(0, Math.min(n, Math.floor(bookPlies)));
  const order: number[] = [];
  for (let i = n; i >= 0; i--) if (i >= book && !forced[i] && !terminal[i]) order.push(i);
  return { fens, forced, terminal, order, multipv, bookPlies: book };
}

/**
 * Options for neutral evaluation. Stockfish's contempt (24 in SF 11) gives
 * a bonus to the side to move, causing positions with Black to move to score
 * ~0.5 lower. Engines without these options ignore them; user settings are
 * applied afterward and take precedence.
 */
const ANALYSIS_OPTIONS: Record<string, string | boolean> = { UCI_AnalyseMode: true, 'Analysis Contempt': 'Off' };

/**
 * Game history up to this point for the engine (for threefold repetition): only used if moves
 * are legal from the starting position and reach the requested position.
 */
export function validHistory(startFen: unknown, moves: unknown, fen: string): { startFen: string; moves: string[] } | undefined {
  if (typeof startFen !== 'string' || !Array.isArray(moves) || !moves.length || moves.length > 1000) return undefined;
  try {
    const p = Position.fromFen(startFen);
    for (const u of moves) {
      const m = typeof u === 'string' ? p.parseUci(u) : 0;
      if (!m) return undefined;
      p.makeMove(m);
    }
    const key = (f: string) => f.split(' ').slice(0, 3).join(' ');
    return key(p.fen()) === key(fen) ? { startFen, moves: moves as string[] } : undefined;
  } catch {
    return undefined;
  }
}

/** A candidate move from a human-like engine (Maia): probability from the network policy. */
export interface HumanMove {
  uci: string;
  san: string;
  /** probability 0..1 */
  p: number;
}

/**
 * Lc0 VerboseMoveStats lines ("e2e4  (322 ) N: 0 (+ 0) (P: 12.34%) …") as moves with probabilities,
 * most likely first. Castling may be written as "king captures rook" (e1h1); the root line and any
 * illegal moves are ignored.
 */
export function parseVerboseStats(lines: string[], fen: string): HumanMove[] {
  const pos = Position.fromFen(fen);
  const seen = new Set<string>();
  const out: HumanMove[] = [];
  for (const line of lines) {
    const m = /^([a-h][1-8][a-h][1-8][qrbn]?)\s.*?\(P:\s*([\d.]+)\s*%\)/.exec(line.trim());
    if (!m) continue;
    const mv = pos.parseUci(m[1]);
    if (!mv) continue;
    const uci = pos.moveToUci(mv);
    if (seen.has(uci)) continue;
    seen.add(uci);
    out.push({ uci, san: pos.san(mv), p: Math.max(0, Math.min(1, Math.round(Number(m[2]) * 100) / 10000)) });
  }
  return out.sort((a, b) => b.p - a.p);
}

export class AnalysisManager {
  private sessions = new Map<string, Session>();
  /** per-session start/stop sequence: a start waiting for engine startup will not overtake a newer stop/start */
  private seq = new Map<string, number>();
  private bump(sessionId: string): number {
    const n = (this.seq.get(sessionId) ?? 0) + 1;
    this.seq.set(sessionId, n);
    return n;
  }
  readonly jobs = new Map<string, GameAnalysisJob>();
  /** running full-game analyses: their engine instance and immediate abort callback */
  private running = new Map<string, () => void>();
  onUpdate: (sessionId: string, update: AnalysisUpdate & { engine: string }) => void = () => {};
  /** full-game analysis progress; `updated`: positions changed since the previous update (for live chart updates) */
  onJob: (job: GameAnalysisJob, updated: GameEval[]) => void = () => {};
  private configs: () => EngineConfig[];

  constructor(configs: () => EngineConfig[]) {
    this.configs = configs;
  }

  private config(engineId: string): EngineConfig {
    const c = this.configs().find((e) => e.id === engineId);
    if (!c) throw new HttpError(404, 'Δεν βρέθηκε η μηχανή — πρόσθεσε μία από τις Ρυθμίσεις → Μηχανές');
    return c;
  }

  private async session(sessionId: string, engineId: string): Promise<Session> {
    let s = this.sessions.get(sessionId);
    if (s && (s.engineId !== engineId || s.engine.exited)) {
      s.engine.quit();
      this.sessions.delete(sessionId);
      s = undefined;
    }
    if (!s) {
      const cfg = this.config(engineId);
      const engine = new UciEngine(cfg.path, cfg.args);
      s = { id: sessionId, engineId, engine, starting: null, ticket: 0 };
      this.sessions.set(sessionId, s);
      s.starting = engine.start().then((idn) => {
        for (const [k, v] of Object.entries({ ...ANALYSIS_OPTIONS, ...(cfg.options ?? {}) })) engine.setOption(k, v);
        return idn;
      });
    }
    if (s.starting) await s.starting;
    return s;
  }

  /** Starts (or updates the position for) an infinite analysis. */
  async start(sessionId: string, engineId: string, fen: string, multipv: number): Promise<{ engine: string }> {
    const my = this.bump(sessionId);
    const s = await this.session(sessionId, engineId);
    const name = s.engine.identity.name;
    if (this.seq.get(sessionId) !== my) return { engine: name };
    const ticket = ++s.ticket;
    void s.engine
      .analyse(fen, { infinite: true }, Math.max(1, Math.min(10, multipv)), (u) => {
        if (ticket === s.ticket) this.onUpdate(sessionId, { ...u, engine: name });
      })
      .catch(() => {});
    return { engine: name };
  }

  async stop(sessionId: string): Promise<void> {
    this.bump(sessionId);
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.ticket++;
    await s.engine.stop();
  }

  close(sessionId: string): void {
    this.seq.delete(sessionId);
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.engine.quit();
    this.sessions.delete(sessionId);
  }

  closeAll(): void {
    for (const id of [...this.sessions.keys()]) this.close(id);
    for (const p of this.pool.values()) {
      clearTimeout(p.idle);
      p.engine.quit();
    }
    this.pool.clear();
  }

  /**
   * Persistent engines for short searches (play, puzzle check): avoids
   * restarting (~0.2 s) on every move. One per engine and purpose, one search
   * at a time; closed after one minute of idle time.
   */
  private pool = new Map<string, { engine: UciEngine; ready: Promise<void>; queue: Promise<unknown>; idle?: NodeJS.Timeout }>();

  /** A short search (e.g. for position evaluation); with `play` (playing against engine) omits analysis options; `multipv` lines; limited by time (ms) or nodes / depth. */
  async evaluate(
    engineId: string,
    fen: string,
    limits: number | { movetime?: number; depth?: number; nodes?: number },
    extra: Record<string, string | number> = {},
    play = false,
    multipv = 1,
    history?: { startFen: string; moves: string[] },
    /** each line emitted by the engine while searching (e.g. Lc0 move stats) */
    onLine?: (line: string) => void,
  ): Promise<AnalysisUpdate> {
    const search = typeof limits === 'number' ? { movetime: limits } : limits;
    const cfg = this.config(engineId);
    const key = `${engineId}:${play ? 'play' : 'eval'}`;
    let p = this.pool.get(key);
    if (p?.engine.exited) {
      this.pool.delete(key);
      p = undefined;
    }
    if (!p) {
      const engine = new UciEngine(cfg.path, cfg.args);
      const ready = engine.start().then(() => {
        for (const [k, v] of Object.entries({ ...(play ? {} : ANALYSIS_OPTIONS), ...(cfg.options ?? {}) })) engine.setOption(k, v);
      });
      p = { engine, ready, queue: Promise.resolve() };
      this.pool.set(key, p);
      ready.catch(() => {
        if (this.pool.get(key)?.engine === engine) this.pool.delete(key);
      });
    }
    const entry = p;
    clearTimeout(entry.idle);
    const run = async () => {
      await entry.ready;
      // the engine retains options: playing strength is reset on each move
      const strength = play ? { 'Skill Level': 20, UCI_LimitStrength: 'false', ...extra } : extra;
      for (const [k, v] of Object.entries(strength)) entry.engine.setOption(k, v);
      const off = onLine ? entry.engine.onLine(onLine) : null;
      try {
        return await entry.engine.analyse(fen, search, multipv, () => {}, 150, history);
      } finally {
        off?.();
      }
    };
    const result = entry.queue.then(run, run);
    entry.queue = result.catch(() => {});
    try {
      return await result;
    } finally {
      clearTimeout(entry.idle);
      entry.idle = setTimeout(() => {
        entry.engine.quit();
        if (this.pool.get(key) === entry) this.pool.delete(key);
      }, 60_000);
      entry.idle.unref();
    }
  }

  /**
   * "What would a human play?" (Maia): single node (`go nodes 1`) with Lc0 move stats,
   * returning moves with their probabilities from the network policy.
   */
  async humanMoves(engineId: string, fen: string, history?: { startFen: string; moves: string[] }): Promise<{ moves: HumanMove[]; bestmove?: string }> {
    const stats: string[] = [];
    const u = await this.evaluate(engineId, fen, { nodes: 1 }, { VerboseMoveStats: 'true' }, true, 1, history, (l) => {
      if (l.startsWith('info string ')) stats.push(l.slice(12));
    });
    const moves = parseVerboseStats(stats, fen);
    // without stats (another engine): at least the move it picked
    if (!moves.length && u.bestmove) {
      const pos = Position.fromFen(fen);
      const m = pos.parseUci(u.bestmove);
      if (m) moves.push({ uci: pos.moveToUci(m), san: pos.san(m), p: 1 });
    }
    return { moves, bestmove: u.bestmove };
  }

  /**
   * Two-pass full analysis of the main line. 1: each position from end to start, with the game up to
   * that point (for repetitions) and 2 lines for the side being analyzed; theory, only-move, and
   * game-over positions skip search. 2: re-search critical moves (candidate ??, ?, missed wins, !!, !) with
   * more time so engine horizon "mistakes" do not remain.
   */
  analyzeGame(engineId: string, req: GameAnalysisRequest): GameAnalysisJob {
    const cfg = this.config(engineId);
    const plan = planGameAnalysis(req.startFen, req.moves, req.sides, req.bookPlies);
    const n = plan.fens.length - 1;
    const job: GameAnalysisJob = { id: crypto.randomUUID(), status: 'running', done: 0, total: plan.order.length, pass: 1, evals: Array(n + 1).fill(null), cancelled: false };
    this.jobs.set(job.id, job);
    // keeps only the 20 most recent
    for (const [id, j] of this.jobs) {
      if (this.jobs.size <= 20) break;
      if (j.status !== 'running') this.jobs.delete(id);
    }
    const spec = ANALYSIS_PRESETS[req.preset] ?? ANALYSIS_PRESETS.fast;
    const parallel = parallelEngine(cfg);
    const count = parallel ? Math.max(1, Math.min(8, req.workers ?? analysisWorkers(os.cpus().length), plan.order.length)) : 1;
    const engines = Array.from({ length: count }, () => new UciEngine(cfg.path, cfg.args));
    const limits = (deep: boolean): Partial<SearchLimits> =>
      parallel ? (deep ? spec.deep : spec.scan) : { movetime: deep ? Math.round(spec.movetime * DEEP_FACTOR) : spec.movetime };
    let stop!: (v: null) => void;
    const stopped = new Promise<null>((r) => (stop = r));
    this.running.set(job.id, () => {
      stop(null);
      for (const e of engines) void e.stop().finally(() => e.quit());
    });
    let changed: GameEval[] = [];
    const set = (i: number, e: GameEval) => {
      job.evals[i] = e;
      changed.push(e);
    };
    let timer: NodeJS.Timeout | null = null;
    const emit = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const u = changed;
      changed = [];
      this.onJob(job, u);
    };
    // with multiple engines, searches finish every few ms: at most 10 updates per second
    const emitSoon = () => {
      if (!timer) timer = setTimeout(emit, 100);
    };
    /** unsearched positions: from the next one (only move) or from the end of theory, only when their source changed */
    const from = new Map<number, GameEval>();
    const fill = () => {
      for (let i = n; i >= 0; i--) {
        const fen = plan.fens[i];
        const t = plan.terminal[i];
        const f = plan.forced[i];
        if (t) {
          if (!job.evals[i]) set(i, { ply: i, fen, cp: null, mate: null, depth: 0, best: [], bestUci: [], src: t });
          continue;
        }
        const src = i < plan.bookPlies ? job.evals[plan.bookPlies] : f ? job.evals[i + 1] : null;
        if (!src || from.get(i) === src) continue;
        from.set(i, src);
        if (i < plan.bookPlies) set(i, { ply: i, fen, cp: src.cp, mate: src.mate, depth: 0, best: [], bestUci: [], src: 'book' });
        else if (f) set(i, { ply: i, fen, cp: src.cp, mate: src.mate, depth: src.depth, best: [f.san, ...src.best], bestUci: [f.uci, ...src.bestUci], src: 'forced', ...(src.deep ? { deep: true } : {}) });
      }
    };
    /** single search; false: aborted */
    const search = async (engine: UciEngine, i: number, deep: boolean): Promise<boolean> => {
      const history = i ? { startFen: req.startFen, moves: req.moves.slice(0, i) } : undefined;
      const u = await Promise.race([engine.analyse(plan.fens[i], limits(deep), plan.multipv[i], () => {}, 1000, history), stopped]);
      if (!u || job.cancelled) return false;
      const [top, sec] = u.lines;
      set(i, {
        ply: i,
        fen: plan.fens[i],
        cp: top?.cp ?? null,
        mate: top?.mate ?? null,
        depth: top?.depth ?? 0,
        best: top?.san ?? [],
        bestUci: top?.uci ?? [],
        second: sec ? { cp: sec.cp, mate: sec.mate, uci: sec.uci, san: sec.san } : null,
        ...(deep ? { deep: true } : {}),
      });
      job.done++;
      return true;
    };
    /**
     * Positions (from end to start) are split into contiguous chunks, one per engine, so each engine
     * warms its transposition table with the game continuation; whichever finishes early steals from the
     * end of the largest remaining chunk. false: aborted.
     */
    const runAll = async (todo: number[], deep: boolean): Promise<boolean> => {
      const size = Math.ceil(todo.length / engines.length);
      const chunks = engines.map((_, k) => todo.slice(k * size, (k + 1) * size));
      const next = (k: number): number | undefined => {
        if (chunks[k].length) return chunks[k].shift();
        let big = chunks[k];
        for (const c of chunks) if (c.length > big.length) big = c;
        return big.pop();
      };
      let ok = true;
      await Promise.all(
        engines.map(async (engine, k) => {
          for (let i = next(k); i !== undefined && ok; i = next(k)) {
            if (!(await search(engine, i, deep))) {
              ok = false;
              return;
            }
            fill();
            emitSoon();
          }
        }),
      );
      return ok && !job.cancelled;
    };
    const run = async () => {
      try {
        await Promise.race([Promise.all(engines.map((e) => e.start())), stopped]);
        if (job.cancelled) return;
        // in parallel: 1 thread and small Hash per engine (overriding user settings)
        const options = { ...ANALYSIS_OPTIONS, ...(cfg.options ?? {}), ...(parallel ? { Threads: 1, Hash: 64 } : {}) };
        for (const e of engines) for (const [k, v] of Object.entries(options)) e.setOption(k, v);
        fill();
        emit();
        if (!(await runAll(plan.order, false))) return;
        if (req.deep) {
          const evals = job.evals.map((e, i) => e ?? { ply: i, fen: plan.fens[i], cp: null, mate: null, depth: 0, best: [], bestUci: [] });
          const plies = criticalPlies({ startFen: req.startFen, moves: req.moves, evals, sides: req.sides, bookPlies: plan.bookPlies }, DEEP_CHECKS);
          const again = new Set(plan.order);
          const todo = [...new Set(plies.flatMap((k) => [k, k - 1]))].filter((i) => again.has(i)).sort((a, b) => b - a);
          if (todo.length) {
            job.pass = 2;
            job.total += todo.length;
            emit();
            if (!(await runAll(todo, true))) return;
          }
        }
        job.status = 'done';
      } catch (e) {
        if (!job.cancelled) {
          job.status = 'error';
          job.error = (e as Error).message;
        }
      } finally {
        this.running.delete(job.id);
        for (const e of engines) e.quit();
        emit();
      }
    };
    void run();
    return job;
  }

  /** Abort full analysis: immediately, via "stop" and closing the engine. */
  cancelJob(id: string): void {
    const j = this.jobs.get(id);
    if (!j || j.status !== 'running') return;
    j.cancelled = true;
    j.status = 'cancelled';
    this.running.get(id)?.();
    this.onJob(j, []);
  }
}

/**
 * Threads / Hash scaled to the machine (including low-end laptops): half the cores, and Hash up to 1/16 of RAM
 * (4 GB -> 256 MB), so analysis does not bog down the window or server.
 */
export function engineLoad(maxThreads = 64, maxHash = 512): { Threads: number; Hash: number } {
  return {
    Threads: Math.max(1, Math.min(maxThreads, Math.floor(os.cpus().length / 2))),
    Hash: Math.max(16, Math.min(maxHash, 512, Math.floor(os.totalmem() / 16 / 2 ** 20))),
  };
}

/**
 * Add an engine to settings with sensible Threads / Hash. With a fixed `id` (e.g., the Stockfish
 * downloaded by the app), it replaces the previous version instead of adding a duplicate.
 */
export async function addEngine(
  lib: Library,
  exe: string,
  /** `identity`: engine was already probed (e.g., in the temporary download folder), skip second check */
  opts: { id?: string; makeDefault?: boolean; identity?: EngineIdentity } = {},
): Promise<{ engine: EngineConfig; identity: EngineIdentity }> {
  // probe first (starts and returns a move): if it fails, settings remain unchanged
  const identity = opts.identity ?? (await probeEngine(exe, [], { search: true }));
  const threads = identity.options.find((o) => o.name === 'Threads');
  const hash = identity.options.find((o) => o.name === 'Hash');
  const options: Record<string, number> = {};
  const load = engineLoad(threads?.max ?? 1, hash?.max ?? 256);
  if (threads) options.Threads = load.Threads;
  if (hash) options.Hash = load.Hash;
  const engine: EngineConfig = { id: opts.id ?? crypto.randomUUID().slice(0, 8), name: identity.name, path: exe, options, ...(identity.build ? { build: identity.build } : {}) };
  const engines = [...lib.settings.engines.filter((e) => e.id !== engine.id), engine];
  lib.saveSettings({ engines, defaultEngine: opts.makeDefault ? engine.id : (lib.settings.defaultEngine ?? engine.id) });
  return { engine, identity };
}

/** Timeout for the search check in `probeEngine` (also covers slow neural engines, e.g. Lc0 / Maia). */
export const PROBE_SEARCH_MS = 5000;

/**
 * Detects an engine's name, options, and build (Stockfish). With `search`: also runs a brief search (`go nodes 1`, 1
 * thread, max 5s) that must return a valid move; a build with unsupported CPU instructions crashes
 * there rather than at "uci". On failure, the process is closed and a clean error is thrown.
 */
export async function probeEngine(exe: string, args: string[] = [], opts: { search?: boolean } = {}): Promise<EngineIdentity> {
  const e = new UciEngine(exe, args);
  try {
    const identity = await e.start();
    if (opts.search) await searchCheck(e);
    const build = await e.buildInfo();
    return build ? { ...identity, build } : identity;
  } finally {
    await e.quit();
  }
}

async function searchCheck(e: UciEngine): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Η μηχανή ${e.identity.name} δεν έδωσε κίνηση σε ${PROBE_SEARCH_MS / 1000}″`)), PROBE_SEARCH_MS);
  });
  try {
    e.setOption('Threads', 1);
    const u = await Promise.race([e.analyse(START_FEN, { nodes: 1 }, 1, () => {}), timeout]);
    if (!u.bestmove || !Position.fromFen(START_FEN).parseUci(u.bestmove)) throw new Error(`Η μηχανή ${e.identity.name} έδωσε άκυρη κίνηση («${u.bestmove ?? ''}»)`);
  } finally {
    clearTimeout(timer);
  }
}
