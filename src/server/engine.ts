/**
 * UCI engines (e.g. Stockfish): startup, options, multi-line analysis
 * (MultiPV), converting lines to SAN, and full-game analysis.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Position } from '../core/chess.ts';

export interface UciOption {
  name: string;
  type: string;
  default?: string;
  min?: number;
  max?: number;
  vars?: string[];
}

export interface EngineIdentity {
  name: string;
  author: string;
  options: UciOption[];
  /** Stockfish build ("compiler" command), e.g. "BMI2 / AVX2" */
  build?: string;
}

export interface PvLine {
  multipv: number;
  depth: number;
  seldepth: number;
  /** evaluation from White's perspective, in centipawns */
  cp: number | null;
  /** checkmate in n (positive: White is winning) */
  mate: number | null;
  bound: '' | 'lower' | 'upper';
  nodes: number;
  nps: number;
  time: number;
  tbhits: number;
  uci: string[];
  san: string[];
}

export interface AnalysisUpdate {
  fen: string;
  lines: PvLine[];
  depth: number;
  nodes: number;
  nps: number;
  hashfull: number;
  done: boolean;
  bestmove?: string;
}

function parseOption(line: string): UciOption | null {
  const m = /^option name (.+?) type (\w+)(.*)$/.exec(line);
  if (!m) return null;
  const opt: UciOption = { name: m[1], type: m[2] };
  const rest = m[3];
  const def = /\bdefault ?(.*?)(?= min | max | var |$)/.exec(rest);
  if (def) opt.default = def[1].trim();
  const min = /\bmin (-?\d+)/.exec(rest);
  if (min) opt.min = Number(min[1]);
  const max = /\bmax (-?\d+)/.exec(rest);
  if (max) opt.max = Number(max[1]);
  const vars = [...rest.matchAll(/\bvar (.+?)(?= var |$)/g)].map((v) => v[1].trim());
  if (vars.length) opt.vars = vars;
  return opt;
}

/**
 * Short label from Stockfish's "compiler" response ("Compilation settings" line, e.g.
 * "64bit BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT" -> "BMI2 / AVX2"); undefined if not provided by the engine.
 */
export function buildLabel(lines: string[]): string | undefined {
  const value = (key: string) => lines.find((l) => l.startsWith(key))?.slice(key.length).replace(/^\s*:/, '').trim();
  const t = new Set((value('Compilation settings') ?? '').toUpperCase().split(/\s+/));
  if (t.has('AVX512') || t.has('AVX512ICL')) return t.has('VNNI') ? 'AVX-512 VNNI' : 'AVX-512';
  if (t.has('AVX2')) return t.has('VNNI') ? 'AVX-VNNI' : t.has('BMI2') ? 'BMI2 / AVX2' : 'AVX2';
  const named: Array<[string, string]> = [
    ['SSE41', 'SSE4.1'],
    ['SSSE3', 'SSSE3'],
    ['NEON_DOTPROD', 'NEON DotProd'],
    ['NEON', 'NEON'],
    ['LASX', 'LASX'],
    ['LSX', 'LSX'],
    ['SSE2', 'SSE2'],
  ];
  for (const [token, label] of named) if (t.has(token)) return label;
  const arch = value('Compilation architecture');
  return arch && !arch.startsWith('(') ? arch : undefined;
}

/** A single UCI engine process. */
export class UciEngine {
  readonly exe: string;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private listeners = new Set<(line: string) => void>();
  identity: EngineIdentity = { name: '', author: '', options: [] };
  private searching = false;
  private stopWaiters: Array<() => void> = [];
  /** pending operations awaiting a response (request, analyse): rejected immediately if the engine stops */
  private waiting = new Set<(err: Error) => void>();
  /** callers waiting for the process to exit (quit) */
  private exitWaiters: Array<() => void> = [];
  /** reason the engine stopped; from this point on, every request / analyse is rejected immediately */
  private failure: Error | null = null;
  private exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  private quitting = false;
  private killTimer: NodeJS.Timeout | null = null;
  /** last line from stderr (for the error message) */
  private lastErr = '';
  /** incremented on every stop() and analyse(): a still-pending analyse skips sending "go" after these */
  private gen = 0;
  exited = false;
  /** command-line arguments (e.g. Lc0: --weights=..., so weights are loaded before isready) */
  readonly args: string[];

  constructor(exe: string, args: string[] = []) {
    this.exe = exe;
    this.args = args;
  }

  /** Each line output by the engine (e.g. Lc0's "info string"); returns an unsubscribe function. */
  onLine(fn: (line: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async start(): Promise<EngineIdentity> {
    if (!fs.existsSync(this.exe)) throw new Error(`Δεν βρέθηκε η μηχανή: ${this.exe}`);
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(this.exe, this.args, { cwd: path.dirname(this.exe), windowsHide: true });
    } catch (err) {
      // on Windows, a non-executable file throws here ("spawn UNKNOWN") rather than emitting an "error" event
      this.fail(this.spawnError(err as NodeJS.ErrnoException));
      throw this.failure;
    }
    this.proc = proc;
    // failed to start (ENOENT, EACCES, not executable): reject all pending waiters immediately
    proc.on('error', (err: NodeJS.ErrnoException) => this.fail(this.spawnError(err)));
    proc.on('exit', (code, signal) => {
      this.exitInfo = { code, signal };
      this.markExited();
      // final lines (e.g. bestmove) are read until "close"; if that delays, reject after 200 ms
      setTimeout(() => this.fail(), 200).unref();
    });
    proc.on('close', () => this.fail());
    proc.stdin.on('error', () => {});
    proc.stderr.on('data', (d: Buffer) => {
      const l = String(d).trim().split(/\r?\n/).pop();
      if (l) this.lastErr = l.slice(0, 200);
    });
    const rl = readline.createInterface({ input: proc.stdout });
    this.rl = rl;
    rl.on('line', (line) => {
      if (line.startsWith('bestmove')) {
        this.searching = false;
        for (const w of this.stopWaiters.splice(0)) w();
      }
      for (const l of this.listeners) l(line);
    });
    const id: EngineIdentity = { name: path.basename(this.exe, '.exe'), author: '', options: [] };
    await this.request('uci', (line) => {
      if (line.startsWith('id name ')) id.name = line.slice(8).trim();
      else if (line.startsWith('id author ')) id.author = line.slice(10).trim();
      else if (line.startsWith('option ')) {
        const o = parseOption(line);
        if (o) id.options.push(o);
      }
      return line === 'uciok';
    }, 10000);
    this.identity = id;
    await this.ready();
    return id;
  }

  private send(cmd: string): void {
    if (this.proc && !this.exited) this.proc.stdin.write(cmd + '\n');
  }

  private get label(): string {
    return this.identity.name || path.basename(this.exe);
  }

  private spawnError(err: NodeJS.ErrnoException): Error {
    const why =
      err.code === 'ENOENT'
        ? 'το αρχείο λείπει'
        : err.code === 'EACCES' || err.code === 'EPERM'
          ? 'δεν επιτρέπεται η εκτέλεσή του'
          : err.code === 'ENOEXEC' || err.code === 'UNKNOWN' || err.code === 'EFTYPE'
            ? 'δεν είναι εκτελέσιμο πρόγραμμα γι’ αυτό το σύστημα'
            : err.message;
    return new Error(`Η μηχανή ${this.label} δεν ξεκίνησε: ${why}${err.code ? ` (${err.code})` : ''}`);
  }

  private exitError(): Error {
    if (this.quitting) return new Error(`Η μηχανή ${this.label} έκλεισε`);
    const code = this.exitInfo?.code ?? null;
    const signal = this.exitInfo?.signal ?? null;
    // SIGILL on Linux / macOS, STATUS_ILLEGAL_INSTRUCTION (0xC000001D) on Windows
    const illegal = signal === 'SIGILL' || (code !== null && code >>> 0 === 0xc000001d);
    const why = illegal ? 'ο επεξεργαστής δεν υποστηρίζει τις εντολές της (illegal instruction)' : signal ? `σήμα ${signal}` : `κωδικός ${code}`;
    return new Error(`Η μηχανή ${this.label} σταμάτησε απρόσμενα (${why})${this.lastErr ? `: ${this.lastErr}` : ''}`);
  }

  private markExited(): void {
    this.exited = true;
    this.searching = false;
    for (const w of this.stopWaiters.splice(0)) w();
  }

  /** Process exited (or failed to start): rejects all pending waiters and cleans up listeners, readline, and timers. */
  private fail(err?: Error): void {
    if (this.failure) return;
    this.markExited();
    this.failure = err ?? this.exitError();
    for (const reject of [...this.waiting]) reject(this.failure);
    this.waiting.clear();
    this.listeners.clear();
    this.rl?.close();
    this.rl = null;
    if (this.killTimer) clearTimeout(this.killTimer);
    this.killTimer = null;
    for (const w of this.exitWaiters.splice(0)) w();
  }

  private request(cmd: string, until: (line: string) => boolean, timeout: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      const done = (err?: Error) => {
        clearTimeout(timer);
        this.listeners.delete(l);
        this.waiting.delete(done);
        if (err) reject(err);
        else resolve();
      };
      const timer = setTimeout(() => done(new Error(`Η μηχανή δεν απάντησε στο «${cmd}»`)), timeout);
      const l = (line: string) => {
        if (until(line)) done();
      };
      this.listeners.add(l);
      this.waiting.add(done);
      this.send(cmd);
    });
  }

  ready(): Promise<void> {
    return this.request('isready', (l) => l === 'readyok', 30000);
  }

  /**
   * Stockfish build ("compiler" -> e.g. "BMI2 / AVX2"). Immediately followed by "isready", collecting lines until
   * "readyok": an engine that ignores "compiler" won't block anything. Returns undefined if unavailable.
   */
  async buildInfo(): Promise<string | undefined> {
    const lines: string[] = [];
    const off = this.onLine((l) => lines.push(l));
    try {
      this.send('compiler');
      await this.request('isready', (l) => l === 'readyok', 3000);
      return buildLabel(lines);
    } catch {
      return undefined;
    } finally {
      off();
    }
  }

  setOption(name: string, value: string | number | boolean): void {
    const opt = this.identity.options.find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (!opt) return;
    if (opt.type === 'button') this.send(`setoption name ${opt.name}`);
    else this.send(`setoption name ${opt.name} value ${value}`);
  }

  async stop(): Promise<void> {
    this.gen++;
    await this.halt();
  }

  private async halt(): Promise<void> {
    if (!this.searching) return;
    const done = new Promise<void>((r) => this.stopWaiters.push(r));
    this.send('stop');
    await Promise.race([done, new Promise((r) => setTimeout(r, 3000))]);
    this.searching = false;
  }

  /**
   * Analyze a position. Calls onUpdate (throttled) with all lines;
   * resolves when the search finishes.
   */
  async analyse(
    fen: string,
    limits: { infinite?: boolean; movetime?: number; depth?: number; nodes?: number },
    multipv: number,
    onUpdate: (u: AnalysisUpdate) => void,
    throttleMs = 150,
    /** game history so far (initial position and UCI moves) so the engine sees repetitions */
    history?: { startFen: string; moves: string[] },
  ): Promise<AnalysisUpdate> {
    if (this.failure) throw this.failure;
    const gen = ++this.gen;
    await this.halt();
    const pos = Position.fromFen(fen);
    const whiteToMove = pos.turn === 0;
    const lines = new Map<number, PvLine>();
    let hashfull = 0;
    let last = 0;
    let pending: NodeJS.Timeout | null = null;
    const snapshot = (done: boolean, bestmove?: string): AnalysisUpdate => {
      const ls = [...lines.values()].sort((a, b) => a.multipv - b.multipv);
      const top = ls[0];
      return { fen, lines: ls, depth: top?.depth ?? 0, nodes: top?.nodes ?? 0, nps: top?.nps ?? 0, hashfull, done, bestmove };
    };
    const emit = () => {
      pending = null;
      last = Date.now();
      onUpdate(snapshot(false));
    };
    this.setOption('MultiPV', multipv);
    await this.ready();
    // stop() or a newer analyse arrived in between (e.g. "Stop" while changing position): skip "go" so the engine doesn't run invisibly
    if (gen !== this.gen) return snapshot(true);
    if (this.failure) throw this.failure;
    // Chess960: the engine expects X-FEN and outputs castling as king-takes-rook
    this.setOption('UCI_Chess960', pos.chess960);
    this.send(history?.moves.length ? `position fen ${history.startFen} moves ${history.moves.join(' ')}` : `position fen ${fen}`);
    let resolveDone!: (u: AnalysisUpdate) => void;
    let rejectDone!: (err: Error) => void;
    const done = new Promise<AnalysisUpdate>((res, rej) => {
      resolveDone = res;
      rejectDone = rej;
    });
    // engine stopped before bestmove (crash, quit): reject immediately instead of leaving a hanging Promise
    const abort = (err: Error) => {
      if (pending) clearTimeout(pending);
      this.listeners.delete(listener);
      rejectDone(err);
    };
    const listener = (line: string) => {
      if (line.startsWith('info ') && line.includes(' pv ')) {
        const pv = parseInfo(line, pos, whiteToMove);
        if (!pv) return;
        if (pv.bound && lines.has(pv.multipv)) return;
        lines.set(pv.multipv, pv);
        // when depth changes, lines with a higher multipv are stale; keep them as is
        if (Date.now() - last > throttleMs) emit();
        else if (!pending) pending = setTimeout(emit, throttleMs);
      } else if (line.startsWith('info ')) {
        const h = /\bhashfull (\d+)/.exec(line);
        if (h) hashfull = Number(h[1]);
      } else if (line.startsWith('bestmove')) {
        if (pending) clearTimeout(pending);
        this.listeners.delete(listener);
        this.waiting.delete(abort);
        const u = snapshot(true, line.split(/\s+/)[1]);
        onUpdate(u);
        resolveDone(u);
      }
    };
    this.listeners.add(listener);
    this.waiting.add(abort);
    let go = 'go';
    if (limits.infinite) go += ' infinite';
    else {
      if (limits.movetime) go += ` movetime ${limits.movetime}`;
      if (limits.depth) go += ` depth ${limits.depth}`;
      if (limits.nodes) go += ` nodes ${limits.nodes}`;
      if (go === 'go') go += ' infinite';
    }
    this.searching = true;
    this.send(go);
    return done;
  }

  /** Sends "quit" and force-kills if the engine does not exit within 1.5s; resolves when the process closes. */
  quit(): Promise<void> {
    if (!this.proc || this.failure) return Promise.resolve();
    const closed = new Promise<void>((r) => this.exitWaiters.push(r));
    // already exited (or closing): just wait so the original reason stays in the error message
    if (this.quitting || this.exited) return closed;
    this.quitting = true;
    this.send('quit');
    const p = this.proc;
    // ignored "quit" for 1.5s: force-kill with no second chance (timer does not keep the server alive)
    this.killTimer = setTimeout(() => {
      if (!this.exited) p.kill('SIGKILL');
    }, 1500);
    this.killTimer.unref();
    return closed;
  }
}

function parseInfo(line: string, pos: Position, whiteToMove: boolean): PvLine | null {
  const t = line.split(/\s+/);
  const pv: PvLine = { multipv: 1, depth: 0, seldepth: 0, cp: null, mate: null, bound: '', nodes: 0, nps: 0, time: 0, tbhits: 0, uci: [], san: [] };
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        pv.depth = Number(t[++i]);
        break;
      case 'seldepth':
        pv.seldepth = Number(t[++i]);
        break;
      case 'multipv':
        pv.multipv = Number(t[++i]);
        break;
      case 'nodes':
        pv.nodes = Number(t[++i]);
        break;
      case 'nps':
        pv.nps = Number(t[++i]);
        break;
      case 'time':
        pv.time = Number(t[++i]);
        break;
      case 'tbhits':
        pv.tbhits = Number(t[++i]);
        break;
      case 'score': {
        const kind = t[++i];
        const v = Number(t[++i]);
        if (kind === 'cp') pv.cp = whiteToMove ? v : -v;
        else if (kind === 'mate') pv.mate = whiteToMove ? v : -v;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') {
          pv.bound = t[++i] === 'lowerbound' ? 'lower' : 'upper';
        }
        break;
      }
      case 'pv':
        pv.uci = t.slice(i + 1);
        i = t.length;
        break;
      default:
        break;
    }
  }
  if (!pv.uci.length) return null;
  // convert to SAN
  let k = 0;
  for (const u of pv.uci) {
    const m = pos.parseUci(u);
    if (!m) break;
    pv.san.push(pos.san(m));
    pos.makeMove(m);
    k++;
  }
  for (let j = 0; j < k; j++) pos.unmakeMove();
  return pv;
}

/** Non-executable filenames (text, source, data, archives, manpages) for Linux / macOS. */
export const NOT_PROGRAM = /\.(txt|md|rst|1|c|cc|cpp|h|hpp|nnue|pb|onnx|bin|json|ya?ml|toml|ini|cfg|pdf|html?|xml|csv|log|sh|py|bat|cmd|ps1|zip|7z|rar|tar|gz|tgz|xz|bz2|zst|exe|dll|so|dylib|png|jpe?g|svg|ico)$/i;

const ENGINE_NAME = /^(stockfish|lc0|komodo|berserk|dragon|obsidian|torch)/i;

/** Directories searched by `discoverEngines` on each OS. */
function engineRoots(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    const home = process.env.USERPROFILE || os.homedir();
    return [
      'C:/Program Files (x86)/Common Files/ChessBase/Engines.uci',
      'C:/Program Files/Common Files/ChessBase/Engines.uci',
      'C:/ProgramData/ChessBase/Engines.uci',
      path.join(home, 'Downloads'),
      path.join(home, 'Documents', 'ChessBase', 'Engines.uci'),
    ];
  }
  const home = os.homedir();
  return ['/usr/games', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', path.join(home, '.local', 'bin'), path.join(home, 'Downloads')];
}

/**
 * Discover existing UCI engines on the system. Windows: `.exe` with a known name. Linux / macOS: executables
 * (X_OK) with a known name, excluding text / source / archives, following symlinks (Homebrew); deduplicated
 * by realpath (e.g. /bin <-> /usr/bin). `roots`: extra directories (for tests).
 */
export function discoverEngines(platform: NodeJS.Platform = process.platform, roots: string[] = engineRoots(platform)): string[] {
  const win = platform === 'win32';
  const isEngine = (name: string) => ENGINE_NAME.test(name) && (win ? /\.exe$/i.test(name) : !NOT_PROGRAM.test(name));
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (dir: string, depth: number) => {
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      const p = path.join(dir, it.name);
      if (it.isDirectory() && depth > 0) walk(p, depth - 1);
      else if ((it.isFile() || it.isSymbolicLink()) && isEngine(it.name)) {
        try {
          // symlink must point to a regular file (not broken, not a directory)
          if (!fs.statSync(p).isFile()) continue;
          if (!win) fs.accessSync(p, fs.constants.X_OK);
          const real = fs.realpathSync(p);
          const key = win ? real.toLowerCase() : real;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(p);
        } catch {
          // broken symlink or not executable
        }
      }
    }
  };
  for (const r of roots) walk(r, 2);
  return out;
}
