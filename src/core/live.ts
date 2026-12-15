/**
 * Watch Live: shared helpers for the server and UI.
 * - A Lichess game stream (ndjson: description, positions with "lm", wc/bc) is converted to PGN with [%clk].
 * - A broadcast round PGN stream is split into individual games.
 * - Incoming moves are merged into a game's main line without losing user variations.
 * - Clocks are extracted from the main line's [%clk] tags.
 */
import { Position, START_FEN } from './chess.ts';
import type { Game, GameNode } from './game.ts';
import { writeHeaders } from './pgn.ts';

/** Format PGN clock ("h:mm:ss") from seconds. */
export function fmtClk(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Parse "1:02:03", "2:03", or "0:00:05.3" into ms (null if unparseable). */
export function parseClk(s: string | undefined | null): number | null {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)\s*$/.exec(s ?? '');
  if (!m) return null;
  return Math.round(((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000);
}

/** Initial time from TimeControl ("180+2", "5400+30", "40/7200:1800") in ms. */
function baseOf(tc: string | undefined): number | null {
  const m = /^(?:\d+\/)?(\d+)(?:\+\d+)?/.exec(tc ?? '');
  return m ? Number(m[1]) * 1000 : null;
}

export interface LiveMove {
  san: string;
  /** clock (seconds) of the side that moved, after the move */
  clock?: number;
}

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/** Build PGN from headers and moves (with [%clk]). */
export function livePgn(headers: Record<string, string>, startFen: string, moves: LiveMove[], result = '*'): string {
  const h: Record<string, string> = { ...headers, Result: RESULTS.has(result) ? result : '*' };
  if (startFen !== START_FEN) {
    h.SetUp = '1';
    h.FEN = startFen;
  }
  const parts = startFen.split(' ');
  const black = parts[1] === 'b';
  const first = Number(parts[5]) || 1;
  const out: string[] = [];
  moves.forEach((m, i) => {
    const ply = i + (black ? 1 : 0);
    const no = first + Math.floor(ply / 2);
    if (ply % 2 === 0) out.push(`${no}.`);
    else if (i === 0 || moves[i - 1].clock !== undefined) out.push(`${no}...`);
    out.push(m.san);
    if (m.clock !== undefined) out.push(`{ [%clk ${fmtClk(m.clock)}] }`);
  });
  out.push(h.Result);
  return `${writeHeaders(h)}\n\n${out.join(' ')}\n`;
}

/** Winning side / result from Lichess game metadata (status.name, winner). */
function resultOf(status: string, winner: unknown): string {
  if (winner === 'white') return '1-0';
  if (winner === 'black') return '0-1';
  if (['draw', 'stalemate', 'outoftime', 'timeout', 'insufficientMaterialClaim'].includes(status)) return '1/2-1/2';
  return '*';
}

const board = (fen: string) => fen.split(' ').slice(0, 2).join(' ');

/**
 * Lichess `GET /api/stream/game/{id}` stream: first the game description, then all positions
 * from the start (with "lm" = last move in UCI and wc/bc = clocks in seconds), and finally the
 * description again with status. Ongoing games are delayed by 3 moves (Lichess rule).
 */
export class LichessGameFeed {
  headers: Record<string, string>;
  startFen = START_FEN;
  moves: LiveMove[] = [];
  result = '*';
  ended = false;
  private pos = Position.fromFen(START_FEN);

  constructor(headers: Record<string, string> = {}) {
    this.headers = { ...headers };
    delete this.headers.Result;
    delete this.headers.SetUp;
    delete this.headers.FEN;
    // exporting an ongoing game sets "Unterminated"
    if (this.headers.Termination === 'Unterminated') delete this.headers.Termination;
  }

  /** Process one ndjson message: true if changed, 'resync' if out of sync (e.g. missing move). */
  push(msg: Record<string, any>): boolean | 'resync' {
    if (msg && typeof msg === 'object' && msg.players) {
      const h = this.headers;
      for (const side of ['white', 'black'] as const) {
        const p = msg.players[side] ?? {};
        const key = side === 'white' ? 'White' : 'Black';
        const name = p.user?.name ?? (p.aiLevel ? `Stockfish ${p.aiLevel}` : undefined);
        if (name && (!h[key] || h[key] === '?')) h[key] = name;
        if (p.rating && !h[`${key}Elo`]) h[`${key}Elo`] = String(p.rating);
        if (p.user?.title && !h[`${key}Title`]) h[`${key}Title`] = p.user.title;
      }
      if (typeof msg.initialFen === 'string' && msg.initialFen !== 'startpos' && !this.moves.length) this.setStart(msg.initialFen);
      const status = String(msg.status?.name ?? msg.status ?? '');
      if (status && status !== 'created' && status !== 'started') {
        this.ended = true;
        this.result = resultOf(status, msg.winner);
      }
      return true;
    }
    if (typeof msg?.fen !== 'string') return false;
    if (!msg.lm) {
      // initial position (or the starting position for a game from a custom FEN)
      if (!this.moves.length && board(msg.fen) !== board(this.startFen)) this.setStart(msg.fen);
      return false;
    }
    const m = this.pos.parseUci(String(msg.lm));
    if (!m) return 'resync';
    const mover = this.pos.turn;
    const san = this.pos.san(m);
    this.pos.makeMove(m);
    // Lichess position does not always include a full FEN: compare piece placement and side to move
    if (board(this.pos.fen()) !== board(msg.fen)) return 'resync';
    const clock = mover === 0 ? msg.wc : msg.bc;
    this.moves.push({ san, ...(typeof clock === 'number' ? { clock } : {}) });
    return true;
  }

  /** Reset from the start (e.g. after "resync"): moves in SAN and clocks in centiseconds (like Lichess export). */
  reset(startFen: string, sans: string[], centis: number[] = []): void {
    this.setStart(startFen);
    for (let i = 0; i < sans.length; i++) {
      const m = this.pos.parseSan(sans[i]);
      if (!m) break;
      this.moves.push({ san: this.pos.san(m), ...(centis[i] !== undefined ? { clock: centis[i] / 100 } : {}) });
      this.pos.makeMove(m);
    }
  }

  pgn(): string {
    return livePgn(this.headers, this.startFen, this.moves, this.result);
  }

  private setStart(fen: string): void {
    const full = fen.split(' ').length >= 4 ? fen : `${fen} w - - 0 1`;
    this.startFen = full;
    this.pos = Position.fromFen(full);
    this.moves = [];
  }
}

/**
 * Broadcast round PGN stream: each time a game updates, its full PGN is sent.
 * Returns complete games and the trailing remainder (partial game awaiting more data).
 */
export function splitPgnStream(buf: string): { games: string[]; rest: string } {
  const starts: number[] = [];
  const re = /(^|\n)\[Event /g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(buf))) starts.push(m.index + m[1].length);
  if (!starts.length) return { games: [], rest: buf.length > 1_000_000 ? '' : buf };
  const games: string[] = [];
  for (let i = 0; i < starts.length - 1; i++) games.push(buf.slice(starts[i], starts[i + 1]).trim());
  const last = buf.slice(starts[starts.length - 1]);
  // complete: has moves after headers and ends with a result (not inside a header, e.g. '[Result "*')
  if (/\n\s*\n[^[]/.test(last) && /(^|\s)(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(last)) return { games: [...games, last.trim()], rest: '' };
  return { games, rest: last };
}

/** Broadcast game id extracted from [GameURL ".../{roundId}/{gameId}"]. */
export function broadcastGameId(pgn: string): string | null {
  return /\[GameURL "[^"]*\/([A-Za-z0-9]{8})"\]/.exec(pgn)?.[1] ?? null;
}

/**
 * Merge `src` main line into `target` main line: matching moves are kept (with their
 * variations), new moves are appended and promoted to main line (any existing user variation
 * at that point becomes secondary). Returns whether anything changed and the last node of the live line.
 */
export function mergeLive(target: Game, src: Game): { changed: boolean; end: GameNode } {
  let changed = false;
  for (const [k, v] of Object.entries(src.headers)) {
    if (target.headers[k] !== v) {
      target.headers[k] = v;
      changed = true;
    }
  }
  let t = target.root;
  let s = src.root;
  while (s.children.length) {
    const sc = s.children[0];
    let i = t.children.findIndex((c) => c.move === sc.move);
    let tc: GameNode;
    if (i < 0) {
      tc = target.addMove(t, sc.move);
      i = t.children.indexOf(tc);
      changed = true;
    } else tc = t.children[i];
    if (i > 0) {
      t.children.splice(i, 1);
      t.children.unshift(tc);
      changed = true;
    }
    if (sc.clock && tc.clock !== sc.clock) {
      tc.clock = sc.clock;
      changed = true;
    }
    t = tc;
    s = sc;
  }
  return { changed, end: t };
}

/**
 * Nodes from `from` (exclusive) to `to` in order; empty array when they are the same node,
 * null when `from` is not an ancestor of `to` (different variation, or `to` is earlier).
 */
export function pathBetween(from: GameNode, to: GameNode): GameNode[] | null {
  const path: GameNode[] = [];
  for (let n: GameNode | null = to; n; n = n.parent) {
    if (n === from) return path.reverse();
    path.push(n);
  }
  return null;
}

export interface LiveClocks {
  w: number | null;
  b: number | null;
  turn: 'w' | 'b';
}

/** Clocks at the end of the live line: last [%clk] per side, otherwise WhiteClock/BlackClock or initial time. */
export function liveClocks(end: GameNode, headers: Record<string, string>): LiveClocks {
  let w: number | null = null;
  let b: number | null = null;
  for (let n: GameNode | null = end; n?.parent && (w === null || b === null); n = n.parent) {
    // the node's move was played by the side NOT to move in its resulting position
    const mover = n.fen.split(' ')[1] === 'b' ? 'w' : 'b';
    const ms = parseClk(n.clock);
    if (ms === null) continue;
    if (mover === 'w' && w === null) w = ms;
    if (mover === 'b' && b === null) b = ms;
  }
  const base = baseOf(headers.TimeControl);
  w ??= parseClk(headers.WhiteClock) ?? base;
  b ??= parseClk(headers.BlackClock) ?? base;
  return { w, b, turn: end.fen.split(' ')[1] === 'b' ? 'b' : 'w' };
}
