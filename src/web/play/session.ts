/**
 * Play vs bot: settings, bot move selection (opening book from reference database or personality engine),
 * hints, and result.
 */
import { Position, START_FEN } from '../../core/chess.ts';
import { api, type PvLine, type TreeMoveInfo } from '../api.ts';
import { L } from '../i18n.ts';
import { deadLine } from '../../core/pressure.ts';
import { avoidRepetition, chooseBotMove, keepAlive, lineScore, pickBookMove, repetitionKey, sampleHuman, thinkMs, thinkStyle, type BotSpec, type GameOutcome, type ThinkContext } from './bots.ts';

export interface PlayHints {
  /** best-move arrow */
  best: boolean;
  /** opponent-threat arrow */
  threat: boolean;
  /** evaluation bar */
  evalBar: boolean;
}

export const NO_HINTS: PlayHints = { best: false, threat: false, evalBar: false };

export interface PlaySettings {
  color: 'white' | 'black';
  bot: BotSpec;
  /** engine ('' = default) */
  engineId: string;
  /** clock in seconds (base + increment); without a clock, the bot uses its own think time */
  clock: { base: number; inc: number } | null;
  hints: PlayHints;
  /**
   * "Motivated" (Play the position): the full-strength engine picks from equal moves the one that puts
   * the most pressure on the opponent (`/api/engine/pressure`), and no bot simplifies into a dead draw.
   */
  pressure?: boolean;
}

export type EndReason = 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty' | 'resign' | 'agreement' | 'flag';

export interface PlayResult {
  /** «1-0», «0-1», «1/2-1/2» */
  result: string;
  reason: EndReason;
  outcome: GameOutcome;
  /** plies played */
  plies: number;
  takebacks: number;
  /** user moves made with hints enabled */
  hinted: number;
  /** achieved the position goal (null: game without a goal) */
  success: boolean | null;
  /** moves that missed the goal (from per-move verification) */
  mistakes: number;
}

/** Result text ("Checkmate", "Resignation"...). */
export function reasonText(r: EndReason, loserIsUser: boolean): string {
  switch (r) {
    case 'checkmate':
      return L('Ματ', 'Checkmate');
    case 'stalemate':
      return L('Πατ', 'Stalemate');
    case 'insufficient':
      return L('Ανεπαρκές υλικό', 'Insufficient material');
    case 'repetition':
      return L('Τριπλή επανάληψη', 'Threefold repetition');
    case 'fifty':
      return L('Κανόνας των 50 κινήσεων', 'Fifty-move rule');
    case 'resign':
      return loserIsUser ? L('Εγκατέλειψες', 'You resigned') : L('Το bot εγκατέλειψε', 'The bot resigned');
    case 'agreement':
      return L('Ισοπαλία με συμφωνία', 'Draw by agreement');
    case 'flag':
      return loserIsUser ? L('Έπεσε η σημαία σου', 'Your flag fell') : L('Έπεσε η σημαία του bot', 'The bot’s flag fell');
  }
}

export interface BotMoveContext {
  fen: string;
  /** starting position of the game and moves (UCI) so far, for the tree */
  startFen: string;
  moves: string[];
  /** database for the bot's "book" */
  refDb: string | null;
  /** think time (ms), from the clock or the bot */
  movetime: number;
  /** all positions in the game so far (FEN), to avoid repetition */
  fens?: string[];
  /** evaluation of the bot's previous move (for think time) */
  prevScore?: number | null;
  /** with clock: bot's remaining time and increment (ms) */
  clock?: { left: number; inc: number };
}

export interface BotMove {
  uci: string | null;
  /** evaluation from the bot's perspective (centipawns), if available */
  score: number | null;
  source: 'book' | 'engine' | 'blunder';
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A random legal move (the "blunder" of weak bots). */
function randomMove(fen: string, rng: () => number = Math.random): string | null {
  const p = Position.fromFen(fen);
  const moves = p.legalMoves();
  if (!moves.length) return null;
  return p.moveToUci(moves[Math.floor(rng() * moves.length)]);
}

/**
 * Bot move selection: in early plies from the reference database tree (if present and the game starts
 * from the initial position), otherwise multi-PV engine with the bot's style; weak bots occasionally
 * play a random move. Plays at a human pace: waits as long as its character would think in this
 * position (`thinkMs`).
 */
export async function requestBotMove(s: PlaySettings, ctx: BotMoveContext): Promise<BotMove> {
  const bot = s.bot;
  const pos = Position.fromFen(ctx.fen);
  const whiteToMove = pos.turn === 0;
  const started = Date.now();
  const pieces = (f: string) => f.split(' ')[0].replace(/[^a-zA-Z]/g, '').length;
  const prevFen = ctx.fens && ctx.fens.length >= 2 ? ctx.fens[ctx.fens.length - 2] : null;
  const lastTo = ctx.moves.length ? ctx.moves[ctx.moves.length - 1].slice(2, 4) : '';
  const captured = Boolean(prevFen && pieces(prevFen) > pieces(ctx.fen));
  // human pace: the move is played once the character's think time has elapsed (including engine time)
  const pace = async (uci: string | null, extra: Partial<ThinkContext> = {}) => {
    const ms = thinkMs(thinkStyle(bot), {
      legal: pos.legalMoves().length,
      ply: ctx.moves.length,
      inCheck: pos.inCheck(),
      recapture: captured && Boolean(uci) && uci!.slice(2, 4) === lastTo,
      prevScore: ctx.prevScore ?? null,
      clock: ctx.clock,
      ...extra,
    });
    await wait(Math.max(0, ms - (Date.now() - started)));
  };
  const history = ctx.moves.length ? { startFen: ctx.startFen, moves: ctx.moves } : {};
  // Maia: network policy probabilities (single node) and a "human" pick among them
  if (bot.kind === 'maia') {
    const r = await api.post<{ moves: Array<{ uci: string; p: number }>; bestmove?: string }>('/api/engine/human', { elo: bot.maiaElo, fen: ctx.fen, ...history });
    const uci = sampleHuman(r.moves) ?? r.bestmove ?? null;
    await pace(uci);
    return { uci, score: null, source: 'engine' };
  }
  if (bot.book > 0 && ctx.refDb && ctx.startFen === START_FEN && ctx.moves.length < bot.book) {
    try {
      const tree = await api.post<{ indexed: boolean; moves: TreeMoveInfo[] }>(`/api/db/${encodeURIComponent(ctx.refDb)}/tree`, { fen: ctx.fen });
      const uci = tree.indexed ? pickBookMove(tree.moves, bot.style) : null;
      if (uci && pos.parseUci(uci)) {
        await pace(uci, { book: true });
        return { uci, score: null, source: 'book' };
      }
    } catch {
      // no book: engine plays
    }
  }
  if (bot.blunder > 0 && Math.random() < bot.blunder) {
    const uci = randomMove(ctx.fen);
    if (uci) {
      await pace(uci);
      return { uci, score: null, source: 'blunder' };
    }
  }
  const strength = bot.strength.elo ? { elo: bot.strength.elo } : bot.strength.skill !== undefined ? { skill: bot.strength.skill } : {};
  // motivated: full-strength engine presses the opponent instead of playing the first of many equal moves
  if (s.pressure && (bot.kind ?? 'engine') === 'engine' && !Object.keys(strength).length && !bot.nodes) {
    const r = await api.post<{ bestmove: string | null; score: number | null; ranked: Array<{ score: number }> }>('/api/engine/pressure', {
      engineId: s.engineId || undefined,
      fen: ctx.fen,
      movetime: Math.max(ctx.movetime, 2000),
      ...history,
    });
    await pace(r.bestmove, { scores: r.ranked.map((x) => x.score).sort((a, b) => b - a) });
    return { uci: r.bestmove, score: r.score, source: 'engine' };
  }
  const limits = bot.nodes ? { nodes: bot.nodes } : { movetime: ctx.movetime };
  // with history: at least 4 lines, so alternatives exist when the top move repeats a position
  const varied = (ctx.fens?.length ?? 0) > 1;
  const multipv = varied ? Math.max(bot.multipv, 4) : bot.multipv;
  const r = await api.post<{ bestmove?: string; line: PvLine | null; lines?: PvLine[] }>('/api/engine/move', {
    engineId: s.engineId || undefined,
    fen: ctx.fen,
    multipv,
    ...limits,
    ...strength,
    // the engine sees the game history, and therefore repetitions
    ...history,
    // Leela plays with game options (contempt), not analysis options
    ...(bot.kind === 'leela' ? { play: true } : {}),
  });
  let lines = r.lines ?? (r.line ? [r.line] : []);
  // motivated: avoid lines leading immediately to a dead draw while the bot still has something to play
  if (s.pressure) lines = keepAlive(ctx.fen, lines, whiteToMove);
  const picked = bot.multipv > 1 ? chooseBotMove(lines, bot, whiteToMove) : null;
  let uci = picked ?? r.bestmove ?? null;
  if (varied && lines.length > 1 && ctx.fens) {
    const seen = new Map<string, number>();
    for (const f of ctx.fens) seen.set(repetitionKey(f), (seen.get(repetitionKey(f)) ?? 0) + 1);
    const after = (u: string) => {
      const p = Position.fromFen(ctx.fen);
      const m = p.parseUci(u);
      if (!m) return -1;
      p.makeMove(m);
      return seen.get(repetitionKey(p.fen())) ?? 0;
    };
    const cands = lines
      .filter((l) => l.uci.length)
      .map((l) => ({ uci: l.uci[0], score: lineScore(l, whiteToMove), seen: after(l.uci[0]), dead: deadLine(ctx.fen, l.uci) }))
      .filter((c) => c.seen >= 0);
    // tolerance: strong bots stick nearly to equal moves, weaker bots play slightly wider
    const alt = avoidRepetition(cands, Math.max(12, Math.min(40, bot.window / 2)));
    const pickedSeen = uci ? (cands.find((c) => c.uci === uci)?.seen ?? 0) : 0;
    // the style choice holds, unless it repeats a position or the position is "flat" for the full engine
    if (alt && (pickedSeen > 0 || bot.multipv === 1)) uci = alt;
  }
  const line = lines.find((l) => l.uci[0] === uci) ?? lines[0];
  // the engine often replies immediately (node limit): the character "thinks" as long as a human would
  await pace(uci, { scores: lines.map((l) => lineScore(l, whiteToMove)).sort((a, b) => b - a) });
  return { uci, score: line ? lineScore(line, whiteToMove) : null, source: 'engine' };
}

/** Position with the opponent moving again (for the "threat"); null if the side to move is in check. */
export function threatFen(fen: string): string | null {
  try {
    const p = Position.fromFen(fen);
    if (p.inCheck()) return null;
    const parts = p.fen().split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const out = parts.join(' ');
    Position.fromFen(out);
    return out;
  } catch {
    return null;
  }
}

/** Bot think time with clock: a fraction of its remaining time, plus the increment. */
export function clockMovetime(leftMs: number, incMs: number, own: number): number {
  return Math.round(Math.max(100, Math.min(own * 1.5, leftMs * 0.3, leftMs / 30 + incMs * 0.8)));
}
