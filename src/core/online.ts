/**
 * Friend game over a link: room rules (moves, clock, draw, resignation, rematch) and
 * messages between players and server. The server (relay/, Cloudflare Durable Object) owns the
 * state and decides outcomes; the boards (Ruru and the friend's page) only render it.
 * No dependencies beyond `chess.ts`, so it runs identically on the server and in browsers.
 */
import { Position, START_FEN } from './chess.ts';
import type { OwlEmoteId } from './emotes.ts';

export type Color = 'w' | 'b';
export type OnlineEnd = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty' | 'resign' | 'agreement' | 'flag' | 'abort';

export interface OnlineChatMsg {
  by: 'host' | 'guest';
  name: string;
  text: string;
  at: number;
}

export const ONLINE_MAX_CHAT = 300;
export const ONLINE_CHAT_KEEP = 80;

export interface OnlineClock {
  /** milliseconds remaining for each side (for the active side: as of `since`) */
  w: number;
  b: number;
  inc: number;
  /** which side's clock is running */
  side: Color;
  /** server timestamp when `side` started ticking */
  since: number;
  /** clock starts once both players have made their first move */
  running: boolean;
}

/** Public state visible to everyone (without player keys). */
export interface RoomState {
  id: string;
  /** sequential game number in the room (rematch = new game) */
  game: number;
  /** time control in seconds (null: untimed) */
  tc: { base: number; inc: number } | null;
  /** color assigned to the host in this game */
  hostColor: Color;
  names: { host: string; guest: string };
  /** has the friend joined yet (has a key)? */
  guestJoined: boolean;
  moves: string[];
  sans: string[];
  /** milliseconds remaining after each move for the player who played it (for PGN [%clk]) */
  clk: number[];
  fen: string;
  clock: OnlineClock | null;
  result: string | null;
  reason: OnlineEnd | null;
  drawOffer: Color | null;
  takebackOffer?: Color | null;
  chat?: OnlineChatMsg[];
  analysisId?: string | null;
  rematch: { host: boolean; guest: boolean };
}

/** Messages from a player to the server. */
export type ClientMsg =
  | { t: 'move'; uci: string; ply: number }
  | { t: 'resign' }
  | { t: 'draw' }
  | { t: 'decline' }
  | { t: 'takeback' }
  | { t: 'declineTakeback' }
  | { t: 'abort' }
  | { t: 'flag' }
  | { t: 'rematch' }
  | { t: 'chat'; text: string }
  | { t: 'share'; analysisId: string }
  | { t: 'emote'; id: OwlEmoteId }
  | { t: 'name'; name: string }
  | { t: 'ping' };

/** Messages from the server to a player. */
export type ServerMsg =
  | { t: 'welcome'; role: 'host' | 'guest' | 'spectator'; token?: string }
  | { t: 'state'; state: RoomState; online: { host: boolean; guest: boolean }; now: number }
  | { t: 'emote'; by: 'host' | 'guest'; name: string; id: OwlEmoteId; at: number }
  | { t: 'error'; msg: string }
  | { t: 'pong'; now: number };

export const MAX_NAME = 24;
export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const guestColor = (s: RoomState): Color => opposite(s.hostColor);
export const colorOf = (s: RoomState, role: 'host' | 'guest'): Color => (role === 'host' ? s.hostColor : guestColor(s));
export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');

export function cleanName(name: unknown, fallback: string): string {
  const s = typeof name === 'string' ? name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME) : '';
  return s || fallback;
}

/** Time remaining for a side at `now` (server time). */
export function timeLeft(c: OnlineClock, side: Color, now: number): number {
  return c[side] - (c.running && c.side === side ? now - c.since : 0);
}

export interface NewRoom {
  id: string;
  /** minutes + increment seconds, or null */
  tc: { base: number; inc: number } | null;
  hostColor: Color;
  hostName: string;
}

export function newRoom(o: NewRoom, now: number): RoomState {
  return startGame(
    {
      id: o.id,
      game: 0,
      tc: o.tc,
      hostColor: o.hostColor,
      names: { host: cleanName(o.hostName, 'Host'), guest: '' },
      guestJoined: false,
      moves: [],
      sans: [],
      clk: [],
      fen: START_FEN,
      clock: null,
      result: null,
      reason: null,
      drawOffer: null,
      takebackOffer: null,
      chat: [],
      analysisId: null,
      rematch: { host: false, guest: false },
    },
    now,
  );
}

/** Starts a new game in the same room (initially and on each rematch). */
function startGame(s: RoomState, now: number): RoomState {
  const ms = s.tc ? s.tc.base * 1000 : 0;
  return {
    ...s,
    game: s.game + 1,
    moves: [],
    sans: [],
    clk: [],
    fen: START_FEN,
    clock: s.tc ? { w: ms, b: ms, inc: s.tc.inc * 1000, side: 'w', since: now, running: false } : null,
    result: null,
    reason: null,
    drawOffer: null,
    takebackOffer: null,
    analysisId: null,
    rematch: { host: false, guest: false },
  };
}

/** Ends the game: stops the clock at the current time. */
function end(s: RoomState, result: string, reason: OnlineEnd, now: number): RoomState {
  const c = s.clock;
  const clock = c ? { ...c, [c.side]: Math.max(0, timeLeft(c, c.side, now)), since: now, running: false } : null;
  return { ...s, result, reason, clock, drawOffer: null, takebackOffer: null };
}

const winFor = (c: Color) => (c === 'w' ? '1-0' : '0-1');

/** Lone king: a side that can no longer deliver checkmate cannot win on time either. */
function bareKing(fen: string, side: Color): boolean {
  const board = fen.split(' ')[0];
  for (const ch of board) {
    if (!/[a-z]/i.test(ch)) continue;
    const isWhite = ch === ch.toUpperCase();
    if ((side === 'w') === isWhite && ch.toLowerCase() !== 'k') return false;
  }
  return true;
}

export type Outcome = { ok: true; state: RoomState } | { ok: false; error: string };
const fail = (error: string): Outcome => ({ ok: false, error });

/** Did the ticking side run out of time? If so, ends the game (checked by the server on every message). */
export function checkFlag(s: RoomState, now: number): RoomState {
  const c = s.clock;
  if (s.result || !c || !c.running || timeLeft(c, c.side, now) > 0) return s;
  const other = opposite(c.side);
  return bareKing(s.fen, other) ? end(s, '1/2-1/2', 'flag', now) : end(s, winFor(other), 'flag', now);
}

function repetitions(s: RoomState, fen: string): number {
  const key = (f: string) => f.split(' ').slice(0, 4).join(' ');
  const last = key(fen);
  const p = Position.fromFen(START_FEN);
  let n = key(p.fen()) === last ? 1 : 0;
  for (const uci of s.moves) {
    p.makeMove(p.parseUci(uci));
    if (key(p.fen()) === last) n++;
  }
  return n;
}

export function applyMove(s0: RoomState, by: Color, uci: string, ply: number, now: number): Outcome {
  const s = checkFlag(s0, now);
  if (s.result) return s === s0 ? fail('over') : { ok: true, state: s };
  if (ply !== s.moves.length) return fail('stale');
  if (turnOf(s.fen) !== by) return fail('turn');
  const p = Position.fromFen(s.fen);
  const m = typeof uci === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) ? p.parseUci(uci) : 0;
  if (!m) return fail('illegal');
  const san = p.san(m);
  const canon = p.moveToUci(m);
  p.makeMove(m);
  const fen = p.fen();
  const moves = [...s.moves, canon];

  let clock = s.clock;
  let left = 0;
  if (clock) {
    left = clock.running ? timeLeft(clock, by, now) + clock.inc : clock[by];
    // clock starts once both players have made their first move
    clock = { ...clock, [by]: left, side: opposite(by), since: now, running: moves.length >= 2 };
  }
  let next: RoomState = { ...s, moves, sans: [...s.sans, san], clk: clock ? [...s.clk, left] : s.clk, fen, clock, drawOffer: null, takebackOffer: null };

  const st = p.status();
  if (st === 'checkmate') next = end(next, winFor(by), 'checkmate', now);
  else if (st === 'stalemate') next = end(next, '1/2-1/2', 'stalemate', now);
  else if (st === 'insufficient') next = end(next, '1/2-1/2', 'insufficient', now);
  else if (st === 'fifty') next = end(next, '1/2-1/2', 'fifty', now);
  else if (repetitions(next, fen) >= 3) next = end(next, '1/2-1/2', 'repetition', now);
  return { ok: true, state: next };
}

export function resign(s0: RoomState, by: Color, now: number): Outcome {
  const s = checkFlag(s0, now);
  if (s.result) return fail('over');
  // before both players have moved: abort without result
  if (s.moves.length < 2) return { ok: true, state: end(s, '*', 'abort', now) };
  return { ok: true, state: end(s, winFor(opposite(by)), 'resign', now) };
}

/** Draw offer; if the opponent already offered one, counts as acceptance. */
export function offerDraw(s0: RoomState, by: Color, now: number): Outcome {
  const s = checkFlag(s0, now);
  if (s.result) return fail('over');
  if (s.drawOffer === opposite(by)) return { ok: true, state: end(s, '1/2-1/2', 'agreement', now) };
  if (s.moves.length < 2) return fail('early');
  return { ok: true, state: { ...s, drawOffer: by } };
}

export function declineDraw(s: RoomState, by: Color): Outcome {
  if (s.result || s.drawOffer !== opposite(by)) return fail('none');
  return { ok: true, state: { ...s, drawOffer: null } };
}

/**
 * Takeback offer; if the opponent already offered one, counts as acceptance and rewinds
 * back to the proposer's turn (1 ply if opponent has not replied yet, 2 plies if they have).
 */
export function offerTakeback(s0: RoomState, by: Color, now: number): Outcome {
  const s = checkFlag(s0, now);
  if (s.result) return fail('over');
  if (s.takebackOffer === opposite(by)) {
    const proposer = opposite(by);
    const cut = turnOf(s.fen) === proposer ? 2 : 1;
    if (s.moves.length < cut) return fail('early');
    const keep = s.moves.length - cut;
    const moves = s.moves.slice(0, keep);
    const sans = s.sans.slice(0, keep);
    const clk = s.clk.slice(0, keep);
    const p = Position.fromFen(START_FEN);
    for (const uci of moves) {
      const m = p.parseUci(uci);
      if (!m) return fail('illegal');
      p.makeMove(m);
    }
    const fen = p.fen();
    let clock = s.clock;
    if (clock) {
      const active = clock.side;
      const other = opposite(active);
      clock = {
        ...clock,
        [active]: Math.max(0, timeLeft(clock, active, now)),
        [other]: clock[other],
        side: turnOf(fen),
        since: now,
        running: moves.length >= 2,
      };
    }
    return { ok: true, state: { ...s, moves, sans, clk, fen, clock, drawOffer: null, takebackOffer: null } };
  }
  if (by === 'w' ? s.moves.length < 1 : s.moves.length < 2) return fail('early');
  return { ok: true, state: { ...s, takebackOffer: by } };
}

/** Declines an opponent's takeback request or cancels your own pending request. */
export function declineTakeback(s: RoomState, _by: Color): Outcome {
  if (s.result || !s.takebackOffer) return fail('none');
  return { ok: true, state: { ...s, takebackOffer: null } };
}

/** Rematch: when both players request it, starts a new game with swapped colors. */
export function requestRematch(s: RoomState, role: 'host' | 'guest', now: number): Outcome {
  if (!s.result) return fail('playing');
  const rematch = { ...s.rematch, [role]: true };
  if (rematch.host && rematch.guest) return { ok: true, state: startGame({ ...s, hostColor: opposite(s.hostColor) }, now) };
  return { ok: true, state: { ...s, rematch } };
}

// ---------------------------------------------------------------------------
// Game PGN (for analysis in Ruru or download from the friend's page)

const pgnDate = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

function clkText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function roomPgn(s: RoomState, event: string, date = new Date()): string {
  const white = s.hostColor === 'w' ? s.names.host : s.names.guest || '?';
  const black = s.hostColor === 'b' ? s.names.host : s.names.guest || '?';
  const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const result = s.result ?? '*';
  const tags: Array<[string, string]> = [
    ['Event', event],
    ['Site', 'Ruru Chess'],
    ['Date', pgnDate(date)],
    ['Round', String(s.game)],
    ['White', white],
    ['Black', black],
    ['Result', result],
  ];
  if (s.tc) tags.push(['TimeControl', `${s.tc.base}+${s.tc.inc}`]);
  if (s.reason === 'flag') tags.push(['Termination', 'time forfeit']);
  const head = tags.map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n');
  const parts: string[] = [];
  s.sans.forEach((san, i) => {
    if (i % 2 === 0) parts.push(`${i / 2 + 1}.`);
    parts.push(san);
    if (s.clk[i] !== undefined) parts.push(`{[%clk ${clkText(s.clk[i])}]}`);
  });
  parts.push(result);
  // wrap lines at ~80 characters
  const lines: string[] = [];
  let line = '';
  for (const p of parts) {
    if (line && line.length + 1 + p.length > 80) {
      lines.push(line);
      line = p;
    } else line = line ? `${line} ${p}` : p;
  }
  if (line) lines.push(line);
  return `${head}\n\n${lines.join('\n')}\n`;
}

/** Random identifier (room, key) from a cryptographically secure generator. */
export function randomId(len: number): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}
