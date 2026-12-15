/**
 * Full-game analysis "coach brain": 1-2 natural sentences per move (Greek and English), derived strictly from
 * facts verified on the board (attacks, alignments, material, pawns) and the engine lines.
 * No LLM and no guesswork: every tactical claim (fork, skewer, hanging piece, material gain)
 * is verified both statically and by the material that actually changes hands in the engine line.
 *
 * Concise by design: "routine" motifs (development, file, recapture...) cool down for `COOLDOWN` moves by the same
 * player before being mentioned again (with varied phrasing), and a quiet good move with nothing new gets no comment
 * (its classification is already shown in the header).
 *
 * Moves inside the text are written as ⟨SAN⟩ (e.g. "the ⟨Bc4⟩"): the UI renders them in the user's
 * notation via `coachSegments`, while `coachPlain` strips them to plain text.
 */
import { BISHOP, F_CAPTURE, F_CASTLE, F_EP, KING, KNIGHT, NULL_MOVE, PAWN, Position, QUEEN, ROOK, movePromo, moveFrom, moveTo, squareName } from './chess.ts';
import type { OpeningInfo } from './eco.ts';
import type { MoveClass, Phase, Text } from './review.ts';

export interface CoachEval {
  cp: number | null;
  mate: number | null;
}

export interface CoachInput {
  /** position before the move */
  fen: string;
  /** played move (UCI) */
  uci: string;
  cls: MoveClass;
  /** best line from the position before the move (UCI; empty if unknown) */
  best: string[];
  /** opponent's best line after the move (UCI) */
  reply: string[];
  /** evaluations before and after the move, from White's perspective */
  before: CoachEval;
  after: CoachEval;
  /** previous game move (opponent's): UCI, whether it was a capture, analysis NAG (2 ?, 4 ??) */
  prev?: { uci: string; capture: boolean; nag: number } | null;
  /** position before the previous move (for "the threat ... just set up") */
  prevFen?: string | null;
  /**
   * game "thread": evaluations (from White's perspective, centipawns in [-1000, 1000]) after the
   * same player's previous moves, oldest first
   */
  trend?: number[];
  phase: Phase;
  /** 1 = 1st ply */
  ply: number;
  /** theory opening, and whether this is the last book move / first move out of book */
  opening?: OpeningInfo | null;
  lastBook?: boolean;
  firstOutOfBook?: boolean;
  /** "Winning sacrifice (-3)", "Only winning move" (from move classification) */
  reason?: Text | null;
  /**
   * η πλευρά του χρήστη (0 λευκά, 1 μαύρα) όταν η παρτίδα είναι δική του: οι κινήσεις του αντιπάλου σχολιάζονται σε
   * τρίτο πρόσωπο («ο αντίπαλός σου») και οι δικές του σε δεύτερο. Χωρίς αυτήν όλα σε δεύτερο πρόσωπο, όπως πριν.
   */
  me?: number | null;
}

/** Ποιος έπαιξε την κίνηση για τον χρήστη: δικιά του, του αντιπάλου του ή άγνωστο (όχι δική του παρτίδα). */
type Who = 'mine' | 'theirs' | null;

// ---------------------------------------------------------------------------
// names

type Gender = 'm' | 'f' | 'n';
interface PieceName {
  nom: string;
  /** accusative with article */
  acc: string;
  /** without article ("free knight") */
  bare: string;
  /** genitive without article ("knight sacrifice") */
  gen: string;
  /** "to/on" + accusative ("on the knight") */
  sto: string;
  g: Gender;
  en: string;
}
const NAMES: PieceName[] = [
  { nom: '', acc: '', bare: '', gen: '', sto: '', g: 'n', en: '' },
  { nom: 'το πιόνι', acc: 'το πιόνι', bare: 'πιόνι', gen: 'πιονιού', sto: 'στο πιόνι', g: 'n', en: 'pawn' },
  { nom: 'ο ίππος', acc: 'τον ίππο', bare: 'ίππο', gen: 'ίππου', sto: 'στον ίππο', g: 'm', en: 'knight' },
  { nom: 'ο αξιωματικός', acc: 'τον αξιωματικό', bare: 'αξιωματικό', gen: 'αξιωματικού', sto: 'στον αξιωματικό', g: 'm', en: 'bishop' },
  { nom: 'ο πύργος', acc: 'τον πύργο', bare: 'πύργο', gen: 'πύργου', sto: 'στον πύργο', g: 'm', en: 'rook' },
  { nom: 'η βασίλισσα', acc: 'τη βασίλισσα', bare: 'βασίλισσα', gen: 'βασίλισσας', sto: 'στη βασίλισσα', g: 'f', en: 'queen' },
  { nom: 'ο βασιλιάς', acc: 'τον βασιλιά', bare: 'βασιλιά', gen: 'βασιλιά', sto: 'στον βασιλιά', g: 'm', en: 'king' },
];
/** pronouns: accusative ("wins him / her / it"), genitive ("behind him / her"), accusative adjective ending */
const PRON: Record<Gender, string> = { m: 'τον', f: 'την', n: 'το' };
const GEN: Record<Gender, string> = { m: 'του', f: 'της', n: 'του' };
const ADJ: Record<Gender, string> = { m: 'ο', f: 'η', n: 'ο' };

const VAL = [0, 1, 3, 3, 5, 9, 100];
const DIAG = [15, 17, -15, -17];
const ORTH = [1, -1, 16, -16];
const FILES = 'abcdefgh';

const san = (s: string) => `⟨${s}⟩`;
const lcFirst = (s: string) => s.charAt(0).toLocaleLowerCase() + s.slice(1);
const ucFirst = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
const file = (sq: number) => sq & 7;
const rank = (sq: number) => sq >> 4;

/** Splits text into segments: plain text and moves (SAN), for rendering in the user's notation. */
export function coachSegments(s: string): Array<{ text: string } | { san: string }> {
  const out: Array<{ text: string } | { san: string }> = [];
  s.split(/⟨([^⟩]+)⟩/).forEach((p, i) => {
    if (i % 2) out.push({ san: p });
    else if (p) out.push({ text: p });
  });
  return out;
}

/** Text without move markers (with optional SAN formatting). */
export function coachPlain(s: string, fmt: (san: string) => string = (x) => x): string {
  return s.replace(/⟨([^⟩]+)⟩/g, (_, x: string) => fmt(x));
}

/**
 * Describes the position evaluation for the player (`pov`: 1 White, -1 Black) in words: "equal", "clearly better", "lost"...
 * Instead of raw numbers (a winning position might read "+59.47").
 */
export function evalBand(e: CoachEval, pov: number): Text {
  const v = e.mate !== null ? (e.mate === 0 ? 0 : Math.sign(pov * e.mate) * 10_000) : pov * (e.cp ?? 0);
  if (v >= 250) return { el: 'κερδισμένη', en: 'winning' };
  if (v >= 120) return { el: 'καθαρά καλύτερη', en: 'clearly better' };
  if (v >= 40) return { el: 'λίγο καλύτερη', en: 'slightly better' };
  if (v > -40) return { el: 'ίση', en: 'equal' };
  if (v > -120) return { el: 'λίγο χειρότερη', en: 'slightly worse' };
  if (v > -250) return { el: 'καθαρά χειρότερη', en: 'clearly worse' };
  return { el: 'χαμένη', en: 'lost' };
}

// ---------------------------------------------------------------------------
// board position

const typeAt = (pos: Position, sq: number) => pos.board[sq] & 7;
const colorAt = (pos: Position, sq: number) => pos.board[sq] >> 3;

function forEachPiece(pos: Position, color: number, fn: (sq: number, type: number) => void): void {
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const p = pos.board[sq];
    if (p && p >> 3 === color) fn(sq, p & 7);
  }
}

/** Pieces of `by` attacking `sq` (ignoring pins). */
function attackers(pos: Position, sq: number, by: number): number[] {
  const out: number[] = [];
  forEachPiece(pos, by, (s) => {
    if (s !== sq && pos.pieceAttacks(s, sq)) out.push(s);
  });
  return out;
}

/** Direction (0x88) from `a` to `b` along a rank, file, or diagonal; 0 if not aligned. */
function direction(a: number, b: number): number {
  const df = file(b) - file(a);
  const dr = rank(b) - rank(a);
  if (!df && !dr) return 0;
  if (!df) return Math.sign(dr) * 16;
  if (!dr) return Math.sign(df);
  return Math.abs(df) === Math.abs(dr) ? Math.sign(dr) * 16 + Math.sign(df) : 0;
}

/** Piece pinned to its king: direction from king to the piece (0: not pinned). */
function pinDir(pos: Position, s: number): number {
  const c = colorAt(pos, s);
  const k = pos.kingSq[c];
  const d = direction(k, s);
  if (!d || typeAt(pos, s) === KING) return 0;
  for (let x = k + d; x !== s; x += d) if (pos.board[x]) return 0;
  const diag = DIAG.includes(d);
  for (let x = s + d; !(x & 0x88); x += d) {
    const p = pos.board[x];
    if (!p) continue;
    if (p >> 3 === c) return 0;
    const t = p & 7;
    return t === QUEEN || t === (diag ? BISHOP : ROOK) ? d : 0;
  }
  return 0;
}

/**
 * Pieces of `c` that can actually recapture on `sq`: excludes pinned pieces moving off the pin line,
 * and allows the king only when the square is attacked by a single opponent piece.
 */
function defenders(pos: Position, sq: number, c: number): number[] {
  const enemy = attackers(pos, sq, c ^ 1).length;
  return attackers(pos, sq, c).filter((s) => {
    if (typeAt(pos, s) === KING) return enemy <= 1;
    const d = pinDir(pos, s);
    return !d || direction(pos.kingSq[c], sq) === d;
  });
}

/**
 * Piece in danger: attacked by the opponent and either has no real defenders (`free`) or is
 * attacked by a cheaper piece (`cheaper`).
 */
function danger(pos: Position, sq: number): 'free' | 'cheaper' | null {
  const c = colorAt(pos, sq);
  const att = attackers(pos, sq, c ^ 1);
  if (!att.length) return null;
  if (!defenders(pos, sq, c).length) return 'free';
  return att.some((s) => VAL[typeAt(pos, s)] < VAL[typeAt(pos, sq)]) ? 'cheaper' : null;
}

/** Material of `color` minus opponent's (pawn = 1, excluding kings). */
function material(pos: Position, color: number): number {
  let s = 0;
  for (let c = 0; c < 2; c++) forEachPiece(pos, c, (_, t) => (s += t === KING ? 0 : (c === color ? 1 : -1) * VAL[t]));
  return s;
}

/** Plays moves on a copy as long as they are legal: returns the positions and move codes. */
function play(pos: Position, uci: string[], max: number): { pos: Position[]; moves: number[] } {
  const p = pos.clone();
  const out: Position[] = [];
  const moves: number[] = [];
  for (const u of uci.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    p.makeMove(m);
    out.push(p.clone());
    moves.push(m);
  }
  return { pos: out, moves };
}

/** Position with the turn given back to the same player ("what if they moved again"); null if the opponent is in check. */
function passTurn(pos: Position): Position | null {
  if (pos.inCheck()) return null;
  const p = pos.clone();
  p.makeMove(NULL_MOVE);
  return p;
}

/** Static exchange evaluation on `sq` for the side to move (legal captures only). */
function seeOn(pos: Position, sq: number, depth = 0): number {
  if (depth > 10 || !pos.board[sq] || colorAt(pos, sq) === pos.turn) return 0;
  let best = 0;
  const v = VAL[typeAt(pos, sq)];
  for (const mv of pos.legalMoves()) {
    if (moveTo(mv) !== sq || !(mv & F_CAPTURE) || mv & F_EP) continue;
    const p = pos.clone();
    p.makeMove(mv);
    const g = v - seeOn(p, sq, depth + 1);
    if (g > best) best = g;
  }
  return best;
}

/**
 * Settled material delta for the side to move in `pos` after up to `max` plies of `line`,
 * resolving any trailing capture on the last square via static exchange evaluation.
 */
function settled(pos: Position, line: string[], max = 10): number {
  const me = pos.turn;
  const r = play(pos, line, max);
  if (r.pos.length < 2) return 0;
  const end = r.pos[r.pos.length - 1];
  const last = r.moves[r.moves.length - 1];
  let net = material(end, me) - material(pos, me);
  if (last & F_CAPTURE) {
    const g = seeOn(end, moveTo(last));
    net += end.turn === me ? g : -g;
  }
  return net;
}

/** Whether the side to move in `pos` has a checkmate in 1. */
function hasMateIn1(pos: Position): boolean {
  for (const mv of pos.legalMoves()) {
    const p = pos.clone();
    p.makeMove(mv);
    if (p.isCheckmate()) return true;
  }
  return false;
}

/** Whether the side to move in `pos` has at least one legal reply that prevents mate in 1. */
function canStopMate(pos: Position): boolean {
  for (const mv of pos.legalMoves()) {
    const p = pos.clone();
    p.makeMove(mv);
    if (!hasMateIn1(p)) return true;
  }
  return false;
}

/**
 * Fork: the piece on `sq` (itself safe) attacks ≥2 opponent non-pawn pieces: the king,
 * higher-value pieces, or undefended pieces.
 */
function forkTargets(pos: Position, sq: number): number[] {
  // the forking piece must be safe: if it can simply be captured, it is not a fork
  if (danger(pos, sq)) return [];
  const me = colorAt(pos, sq);
  const v = VAL[typeAt(pos, sq)];
  const out: number[] = [];
  forEachPiece(pos, me ^ 1, (s, t) => {
    if (t === PAWN || !pos.pieceAttacks(sq, s)) return;
    if (t === KING || VAL[t] > v || !defenders(pos, s, me ^ 1).length) out.push(s);
  });
  out.sort((a, b) => VAL[typeAt(pos, b)] - VAL[typeAt(pos, a)]);
  return out.length >= 2 ? out : [];
}

interface LineMotif {
  kind: 'pin' | 'skewer';
  front: number;
  back: number;
}

/**
 * Pin / skewer from the sliding piece on `sq`: two aligned opponent pieces along the same ray.
 * Pin: king behind, or queen behind (when pinned by rook / bishop), and a non-pawn piece in front that
 * cannot capture the pinning piece. Skewer: king or higher-value piece in front, non-pawn piece behind.
 */
function lineMotif(pos: Position, sq: number): LineMotif | null {
  const t = typeAt(pos, sq);
  if (t !== BISHOP && t !== ROOK && t !== QUEEN) return null;
  const me = colorAt(pos, sq);
  const dirs = t === BISHOP ? DIAG : t === ROOK ? ORTH : [...DIAG, ...ORTH];
  const worth = (m: LineMotif) => VAL[typeAt(pos, m.front)] + VAL[typeAt(pos, m.back)];
  let found: LineMotif | null = null;
  for (const d of dirs) {
    let front = -1;
    for (let s = sq + d; !(s & 0x88); s += d) {
      if (!pos.board[s]) continue;
      if (colorAt(pos, s) === me) break;
      if (front < 0) {
        front = s;
        continue;
      }
      const tf = typeAt(pos, front);
      const tb = typeAt(pos, s);
      let m: LineMotif | null = null;
      if ((tb === KING || (tb === QUEEN && t !== QUEEN)) && tf !== PAWN && tf !== KING && !pos.pieceAttacks(front, sq)) m = { kind: 'pin', front, back: s };
      else if (tb !== PAWN && (tf === KING || VAL[tf] > VAL[tb])) m = { kind: 'skewer', front, back: s };
      if (m && (!found || worth(m) > worth(found))) found = m;
      break;
    }
  }
  return found;
}

/** A pawn of `by` can attack `sq` after a single push (or double push from its starting rank). */
function pawnCanHit(pos: Position, sq: number, by: number): boolean {
  const dir = by === 0 ? 16 : -16;
  const pawn = PAWN | (by << 3);
  for (const side of [-1, 1]) {
    const t = sq - dir + side;
    if (t & 0x88 || pos.board[t]) continue;
    const p1 = t - dir;
    if (p1 & 0x88) continue;
    if (pos.board[p1] === pawn) return true;
    const p2 = p1 - dir;
    if (!pos.board[p1] && !(p2 & 0x88) && pos.board[p2] === pawn && rank(p2) === (by === 0 ? 1 : 6)) return true;
  }
  return false;
}

/**
 * Meaningful pin: wins material in the engine line, or the pinned piece is in danger (attacked by a cheaper
 * piece or more attackers than defenders) or can be attacked by a pawn on the next move.
 */
function pinBites(pos: Position, front: number, gain: number): boolean {
  if (gain >= 1) return true;
  const c = colorAt(pos, front);
  const att = attackers(pos, front, c ^ 1);
  if (att.some((s) => VAL[typeAt(pos, s)] < VAL[typeAt(pos, front)])) return true;
  if (att.length > defenders(pos, front, c).length) return true;
  return pawnCanHit(pos, front, c ^ 1);
}

/** How many squares the piece on `sq` "sees" (empty or opponent-occupied): measures piece activity. */
function mobility(pos: Position, sq: number): number {
  const me = colorAt(pos, sq);
  let n = 0;
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) {
      s += 7;
      continue;
    }
    if (s !== sq && (!pos.board[s] || colorAt(pos, s) !== me) && pos.pieceAttacks(sq, s)) n++;
  }
  return n;
}

/** Number of `color` pawns on each file. */
function pawnFiles(pos: Position, color: number): number[] {
  const f = Array<number>(8).fill(0);
  forEachPiece(pos, color, (s, t) => {
    if (t === PAWN) f[file(s)]++;
  });
  return f;
}

/** Passed pawn: no opponent pawns ahead of it on the same or adjacent files. */
function passed(pos: Position, sq: number): boolean {
  const me = colorAt(pos, sq);
  const dir = me === 0 ? 1 : -1;
  for (let r = rank(sq) + dir; r >= 0 && r < 8; r += dir) {
    for (let f = Math.max(0, file(sq) - 1); f <= Math.min(7, file(sq) + 1); f++) {
      const p = pos.board[(r << 4) | f];
      if (p && (p & 7) === PAWN && p >> 3 !== me) return false;
    }
  }
  return true;
}

const queens = (pos: Position, color?: number) => {
  let n = 0;
  for (let c = 0; c < 2; c++) if (color === undefined || c === color) forEachPiece(pos, c, (_, t) => (n += t === QUEEN ? 1 : 0));
  return n;
};

/**
 * Discovered attack: the move cleared the line of another friendly sliding piece, which now attacks the king
 * (discovered check) or a higher-value / undefended piece. `before` / `after`: positions before and after the move.
 */
function discovered(before: Position, move: number, after: Position): { from: number; target: number } | null {
  if (move & F_CASTLE) return null;
  const me = before.turn;
  const vacated = moveFrom(move);
  const to = moveTo(move);
  let found: { from: number; target: number } | null = null;
  forEachPiece(after, me, (s, t) => {
    if (s === to || (t !== BISHOP && t !== ROOK && t !== QUEEN)) return;
    const d = direction(s, vacated);
    if (!d) return;
    forEachPiece(after, me ^ 1, (x, tx) => {
      if (direction(s, x) !== d || before.pieceAttacks(s, x) || !after.pieceAttacks(s, x)) return;
      if (tx !== KING && VAL[tx] <= VAL[t] && defenders(after, x, me ^ 1).length) return;
      if (!found || tx === KING || VAL[tx] > VAL[typeAt(after, found.target)]) found = { from: s, target: x };
    });
  });
  return found;
}

/**
 * Discovered defense: vacating `from` opens a friendly slider's ray to defend a friendly piece or pawn `x`
 * that was under pressure before the move (more attackers than defenders, or >=2 attackers with defenders <= attackers).
 */
function discoveredDefense(before: Position, move: number, after: Position): { from: number; target: number; diag: boolean } | null {
  if (move & F_CASTLE) return null;
  const me = before.turn;
  const vacated = moveFrom(move);
  const to = moveTo(move);
  let found: { from: number; target: number; diag: boolean } | null = null;
  forEachPiece(after, me, (s, t) => {
    if (s === to || (t !== BISHOP && t !== ROOK && t !== QUEEN)) return;
    const d = direction(s, vacated);
    if (!d) return;
    const diag = DIAG.includes(d);
    if (t === BISHOP && !diag) return;
    if (t === ROOK && diag) return;
    forEachPiece(after, me, (x, tx) => {
      if (x === s || x === to || tx === KING) return;
      if (direction(s, x) !== d || before.pieceAttacks(s, x) || !after.pieceAttacks(s, x)) return;
      const att = attackers(before, x, me ^ 1).length;
      const def = defenders(before, x, me).length;
      if (!(att > def || (att >= 2 && def <= att))) return;
      const defAfter = defenders(after, x, me);
      if (!defAfter.includes(s) || defAfter.length <= def) return;
      if (!found || VAL[tx] > VAL[typeAt(after, found.target)]) found = { from: s, target: x, diag };
    });
  });
  return found;
}

/** Whether a minor piece stands on its initial home square (so moving it is opening development, not freeing a walled-in piece). */
function isHomeMinor(color: number, type: number, sq: number): boolean {
  if (type === KNIGHT) return color === 0 ? sq === 0x01 || sq === 0x06 : sq === 0x71 || sq === 0x76;
  if (type === BISHOP) return color === 0 ? sq === 0x02 || sq === 0x05 : sq === 0x72 || sq === 0x75;
  return false;
}

/** X-ray alignment of a square with an enemy slider (ignoring intervening pieces). */
function sliderAlign(sq: number, enemySq: number, enemyType: number): 'diag' | 'orth' | null {
  const d = direction(sq, enemySq);
  if (!d) return null;
  const diag = DIAG.includes(d);
  if (enemyType === BISHOP) return diag ? 'diag' : null;
  if (enemyType === ROOK) return diag ? null : 'orth';
  if (enemyType === QUEEN) return diag ? 'diag' : 'orth';
  return null;
}

/** Whether the move avoids losing material along its engine continuation. */
function keepsMaterial(m: Move): boolean {
  const r = play(m.pos, m.line, 6);
  if (r.pos.length < 2) return danger(m.after, moveTo(m.move)) === null;
  return settled(m.pos, m.line, 6) >= 0 && settled(m.pos, m.line, 10) >= 0;
}

/**
 * Temporary tactical sacrifice / 2-3 move combination (up to 10 plies):
 * after move + opponent reply the player is temporarily down >=2 material without simply recapturing on the same square,
 * then either comes out ahead in settled material (netGain >= 1) or delivers a follow-up fork on a short 3-ply line (povA >= 200).
 */
function tacticalSacrifice(m: Move, povA: number): { pieceType: number; s3: string | null } | null {
  if (povA < 0) return null;
  const me = m.pos.turn;
  const to = moveTo(m.move);
  const r = play(m.pos, m.line, 8);
  if (r.pos.length < 3) return null;
  const m1 = r.moves[1];
  const m3 = r.moves[2];
  // simply recapturing on the same square is a normal capture/exchange, not a tactical sacrifice
  if (moveTo(m3) === moveTo(m1)) return null;
  const capturedMoved = Boolean(m1 & F_CAPTURE && moveTo(m1) === to);
  if (!capturedMoved && danger(m.after, to) === null) return null;
  const mat0 = material(m.pos, me);
  const dropAt2 = mat0 - material(r.pos[1], me);
  if (dropAt2 < 2) return null;
  const finalNet = settled(m.pos, m.line, 10);
  let hasFork = false;
  for (let i = 2; i < r.pos.length; i += 2) {
    if (forkTargets(r.pos[i], moveTo(r.moves[i])).length >= 2) {
      hasFork = true;
      break;
    }
  }
  const shortLineFork = r.pos.length === 3 && hasFork && povA >= 200;
  if (finalNet < 1 && !shortLineFork) return null;
  const sacSq = m1 & F_CAPTURE && colorAt(m.after, moveTo(m1)) === me ? moveTo(m1) : to;
  const pieceType = typeAt(m.after, sacSq);
  if (pieceType < PAWN || pieceType === KING) return null;
  const p3 = r.pos[2];
  const s3 = p3.inCheck() || forkTargets(p3, moveTo(m3)).length >= 2 ? r.pos[1].san(m3) : null;
  return { pieceType, s3 };
}

/**
 * Trapped piece (belonging to the side to move in `pos`): attacked where it stands, and every square it can
 * move to is also attacked (unless it escapes by capturing something of equal or greater value).
 */
function trapped(pos: Position, sq: number): boolean {
  const t = typeAt(pos, sq);
  const v = VAL[t];
  if (v < 3 || t === KING || colorAt(pos, sq) !== pos.turn || danger(pos, sq) === null) return false;
  for (const mv of pos.legalMoves()) {
    if (moveFrom(mv) !== sq) continue;
    if (mv & F_CAPTURE && VAL[typeAt(pos, moveTo(mv))] >= v) return false;
    const p = pos.clone();
    p.makeMove(mv);
    if (danger(p, moveTo(mv)) === null) return false;
  }
  return true;
}

/** Threat by the side to move in `pos`: checkmate in 1, fork on a safe square, or winning a piece. */
interface Threat {
  kind: 'mate' | 'fork' | 'win';
  uci: string;
  san: string;
  /** fork: the two pieces; win: the piece */
  targets: number[];
}

function findThreat(pos: Position): Threat | null {
  const me = pos.turn;
  let fork: Threat | null = null;
  let win: Threat | null = null;
  for (const mv of pos.legalMoves()) {
    const p = pos.clone();
    p.makeMove(mv);
    const to = moveTo(mv);
    const t = { uci: pos.moveToUci(mv), san: '' };
    if (p.inCheck() && p.isCheckmate()) return { kind: 'mate', ...t, san: pos.san(mv), targets: [] };
    if (!fork && typeAt(pos, moveFrom(mv)) !== KING && !p.isAttacked(to, me ^ 1)) {
      const ft = forkTargets(p, to);
      if (ft.length) fork = { kind: 'fork', ...t, san: pos.san(mv), targets: ft.slice(0, 2) };
    }
    if (!win && mv & F_CAPTURE && !(mv & F_EP)) {
      const ct = typeAt(pos, to);
      if (ct >= KNIGHT && ct !== KING && danger(pos, to)) win = { kind: 'win', ...t, san: pos.san(mv), targets: [to] };
    }
  }
  return fork ?? win;
}

/** The threat already existed in `pos` (with the same side to move): the same move already gave checkmate / forked / won the piece. */
function threatHolds(pos: Position, t: Threat): boolean {
  const mv = pos.parseUci(t.uci);
  if (!mv) return false;
  const p = pos.clone();
  p.makeMove(mv);
  const to = moveTo(mv);
  if (t.kind === 'mate') return p.isCheckmate();
  if (t.kind === 'fork') return !p.isAttacked(to, pos.turn ^ 1) && forkTargets(p, to).length > 0;
  return Boolean(mv & F_CAPTURE) && danger(pos, to) !== null;
}

/**
 * Battery aimed at the king: the moved piece and the queen (or the bishop / rook aligned with it) on the same
 * line, adjacent, with the line reaching the opponent's king square or next to it.
 */
function battery(pos: Position, to: number): 'bishop' | 'rook' | null {
  const me = colorAt(pos, to);
  const t = typeAt(pos, to);
  if (t !== QUEEN && t !== BISHOP && t !== ROOK) return null;
  const k = pos.kingSq[me ^ 1];
  const zone = (s: number) => Math.abs(file(s) - file(k)) <= 1 && Math.abs(rank(s) - rank(k)) <= 1;
  const first = (from: number, d: number) => {
    for (let s = from + d; !(s & 0x88); s += d) if (pos.board[s]) return s;
    return -1;
  };
  for (const d of t === BISHOP ? DIAG : t === ROOK ? ORTH : [...DIAG, ...ORTH]) {
    const partner = (s: number) => s >= 0 && colorAt(pos, s) === me && (t === QUEEN ? typeAt(pos, s) === (DIAG.includes(d) ? BISHOP : ROOK) : typeAt(pos, s) === QUEEN);
    const ahead = first(to, d);
    const front = partner(first(to, -d)) ? to : partner(ahead) ? ahead : -1;
    if (front < 0) continue;
    for (let s = front + d; !(s & 0x88); s += d) {
      if (zone(s)) return DIAG.includes(d) ? 'bishop' : 'rook';
      if (pos.board[s]) break;
    }
  }
  return null;
}

/** The `color` king is exposed: at most one pawn in front of it (across the 3 adjacent files, up to 2 ranks ahead). */
function exposedKing(pos: Position, color: number): boolean {
  const k = pos.kingSq[color];
  const dir = color === 0 ? 16 : -16;
  let shield = 0;
  for (const df of [-1, 0, 1]) {
    for (const step of [1, 2]) {
      const s = k + step * dir + df;
      if (!(s & 0x88) && pos.board[s] === (PAWN | (color << 3))) {
        shield++;
        break;
      }
    }
  }
  return shield <= 1;
}

/** How many `by` pieces (excluding pawns / king) attack the squares around the opponent's king. */
function kingZoneAttackers(pos: Position, by: number): number {
  const k = pos.kingSq[by ^ 1];
  let n = 0;
  forEachPiece(pos, by, (s, t) => {
    if (t === PAWN || t === KING) return;
    for (let dr = -1; dr <= 1; dr++) {
      for (let df = -1; df <= 1; df++) {
        const z = k + dr * 16 + df;
        if (!(z & 0x88) && pos.pieceAttacks(s, z)) {
          n++;
          return;
        }
      }
    }
  });
  return n;
}

// ---------------------------------------------------------------------------
// what Ruru has already said

/** What Ruru has told a player: on which of their moves each topic was last mentioned and how many times. */
export interface CoachMemory {
  /** how many of the player's moves were commented on */
  n: number;
  last: Map<string, number>;
  times: Map<string, number>;
}

export const coachMemory = (): CoachMemory => ({ n: 0, last: new Map(), times: new Map() });

/** How many of the player's own moves a common topic rests before being mentioned again. */
export const COOLDOWN = 6;

/**
 * Common topics (with a cooldown, plus "wins material" / "unstoppable pawn", which would otherwise trigger on every
 * move in a sequence); the rest (checkmate, fork, hanging piece...) are concrete events and are always mentioned.
 */
const ROUTINE = new Set([
  'develop',
  'centre',
  'recapture',
  'file',
  'seventh',
  'passed',
  'simplify',
  'doubled',
  'forcesMate',
  'threatFork',
  'threatWin',
  'battery',
  'kingAttack',
  'trendBuild',
  'trendPress',
  'trendLost',
  'drop',
  'ownDoubled',
  'betterSquare',
  'promoRun',
  'gain',
]);
const routine = (key: string) => ROUTINE.has(key.replace(/^b-/, ''));

// ---------------------------------------------------------------------------
// events of a move

interface Fact {
  /** kind (used for priorities, cooldowns, and tests) */
  key: string;
  el: string;
  en: string;
}

interface Move {
  pos: Position;
  move: number;
  san: string;
  after: Position;
  /** the move and the engine continuation (UCI) */
  line: string[];
}

function makeMove(pos: Position, uci: string, rest: string[]): Move | null {
  const move = pos.parseUci(uci);
  if (!move) return null;
  const after = pos.clone();
  const s = pos.san(move);
  after.makeMove(move);
  return { pos, move, san: s, after, line: [uci, ...rest] };
}

/** One of the phrasings, in order: each time a topic is repeated, the wording rotates. */
type Vary = (key: string, n: number) => number;

/**
 * What a move does (`played`: the game move, present tense; `best`: the unplayed best move, "would ..."),
 * in priority order: checkmate, fork, discovered attack, pin / skewer, free piece, trapping,
 * winning material, castling, promotion / passed pawn, rook on open file / 7th rank, simplification, doubled opponent pawns,
 * development, center, recapture.
 * `recapture`: the square where the opponent just captured (capturing there is a recapture, not a gain).
 */
function moveFacts(m: Move, ctx: 'played' | 'best', o: { early: boolean; recapture: number; povB: number; povA: number; phase: Phase; who?: Who }, vary: Vary): Fact[] {
  const out: Fact[] = [];
  const me = m.pos.turn;
  const from = moveFrom(m.move);
  const to = moveTo(m.move);
  const t = typeAt(m.pos, from);
  const S = san(m.san);
  const key = (k: string) => (ctx === 'played' ? k : `b-${k}`);
  const say = (k: string, el: string, en: string, elBest: string, enBest: string) => out.push(ctx === 'played' ? { key: key(k), el, en } : { key: key(k), el: elBest, en: enBest });
  /** [el, en] phrasings for the played move, ordered by repetition */
  const pick = (k: string, forms: Array<[string, string]>) => forms[vary(key(k), forms.length)];
  const movePov = ctx === 'played' ? o.povA : o.povB;

  if (m.after.isCheckmate()) {
    say('mate', 'Ματ!', 'Checkmate!', `Το ${S} θα έκανε ματ.`, `${S} would have been checkmate.`);
    return out;
  }
  const repCheck = play(m.pos, m.line, 2);
  if (repCheck.pos.length >= 2 && repCheck.pos[1].isCheckmate()) return out;
  const gain = settled(m.pos, m.line, 10);
  const isRecapture = Boolean(m.move & F_CAPTURE) && to === o.recapture;
  const rep1 = m.line[1] ? m.after.parseUci(m.line[1]) : 0;

  const fork = forkTargets(m.after, to);
  if (fork.length && gain >= 1) {
    const rf = play(m.pos, m.line, 8);
    const wonTarget = rf.moves.some((m2, j) => j % 2 === 0 && j > 0 && Boolean(m2 & F_CAPTURE) && fork.includes(moveTo(m2)));
    if (wonTarget) {
      const [a, b] = fork.map((s) => NAMES[typeAt(m.after, s)]);
      const who = NAMES[t];
      say('fork', `Πιρούνι: ${who.nom} χτυπά ${a.acc} και ${b.acc}.`, `A fork: the ${who.en} hits the ${a.en} and the ${b.en}.`, `Το ${S} θα έκανε πιρούνι ${a.sto} και ${b.sto}.`, `${S} would have forked the ${a.en} and the ${b.en}.`);
    }
  }
  // discovered attack - not when the "target" simply recaptures the moved piece (and leaves the line)
  const disc0 = discovered(m.pos, m.move, m.after);
  const disc = disc0 && !(rep1 && rep1 & F_CAPTURE && moveFrom(rep1) === disc0.target && moveTo(rep1) === to) ? disc0 : null;
  if (disc) {
    const n = NAMES[typeAt(m.after, disc.from)];
    const at = squareName(disc.from);
    if (typeAt(m.after, disc.target) === KING) {
      const double = m.after.checkers().length >= 2;
      if (double || gain >= 1)
        say(
          'discovered',
          double ? `Διπλό σαχ: ${n.nom} στο ${at} και ${NAMES[t].nom} μαζί!` : `Ανακαλυπτικό σαχ από ${n.acc} στο ${at}.`,
          double ? `Double check: the ${n.en} on ${at} and the ${NAMES[t].en} together!` : `A discovered check from the ${n.en} on ${at}.`,
          `Το ${S} θα έκανε ${double ? 'διπλό' : 'ανακαλυπτικό'} σαχ.`,
          `${S} would have given a ${double ? 'double' : 'discovered'} check.`,
        );
    } else if (gain >= 1) {
      const x = NAMES[typeAt(m.after, disc.target)];
      const xt = squareName(disc.target);
      say('discovered', `Ανακαλυπτική επίθεση: ${n.nom} στο ${at} χτυπά τώρα ${x.acc} στο ${xt}.`, `A discovered attack: the ${n.en} on ${at} now hits the ${x.en} on ${xt}.`, `Το ${S} θα έκανε ανακαλυπτική επίθεση ${x.sto} στο ${xt}.`, `${S} would have been a discovered attack on the ${x.en} on ${xt}.`);
    }
  }
  const lm = lineMotif(m.after, to);
  const skeweredCaptured = Boolean(rep1 && rep1 & F_CAPTURE && moveTo(rep1) === to);
  if (lm && (lm.kind === 'pin' ? pinBites(m.after, lm.front, gain) : gain >= 1 && !skeweredCaptured)) {
    const f = NAMES[typeAt(m.after, lm.front)];
    const b = NAMES[typeAt(m.after, lm.back)];
    if (lm.kind === 'pin') {
      const tgt = typeAt(m.after, lm.back) === KING ? { el: 'στον βασιλιά', en: 'to the king' } : { el: 'στη βασίλισσα', en: 'to the queen' };
      const at = squareName(lm.front);
      say('pin', `Καρφώνει ${f.acc} στο ${at} ${tgt.el}.`, `Pins the ${f.en} on ${at} ${tgt.en}.`, `Το ${S} θα κάρφωνε ${f.acc} στο ${at} ${tgt.el}.`, `${S} would have pinned the ${f.en} on ${at} ${tgt.en}.`);
    } else {
      say('skewer', `Σούβλα: χτυπά ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, `A skewer: it hits the ${f.en} with the ${b.en} behind it.`, `Το ${S} θα έκανε σούβλα: ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, `${S} would have skewered the ${f.en} and the ${b.en} behind it.`);
    }
  }
  if (m.move & F_CAPTURE && !(m.move & F_EP) && !isRecapture) {
    const ct = typeAt(m.pos, to);
    if (danger(m.pos, to) === 'free' && gain >= VAL[ct]) {
      const n = NAMES[ct];
      const at = squareName(to);
      let contestedPawn = false;
      if (ct === PAWN) {
        const rep = play(m.after, m.line.slice(1), 1);
        const counterAttacked =
          rep.pos.length === 1 &&
          moveTo(rep.moves[0]) !== to &&
          (rep.pos[0].pieceAttacks(moveTo(rep.moves[0]), to) || attackers(rep.pos[0], to, me ^ 1).length > attackers(m.after, to, me ^ 1).length);
        contestedPawn = counterAttacked || (ctx === 'best' && o.povB < 80);
      }
      if (contestedPawn) {
        if (ctx === 'best') {
          say('capturePawn', '', '', `Καλύτερο ήταν το ${S}, παίρνοντας το πιόνι στο ${at}.`, `${S} was better, capturing the pawn on ${at}.`);
        }
      } else {
        say('free', `Παίρνει δωρεάν ${n.acc} στο ${at}.`, `Wins the ${n.en} on ${at} for free.`, `${o.who === 'theirs' ? 'Ο αντίπαλός σου έχασε' : 'Έχασες'} ${ct === PAWN ? 'ένα δωρεάν πιόνι' : `δωρεάν ${n.bare}`} στο ${at}: το ${S} θα ${PRON[n.g]} κέρδιζε.`, `${o.who === 'theirs' ? 'Your opponent' : 'You'} missed a free ${n.en} on ${at}: ${S} would have won it.`);
      }
    }
  }
  // trapping: a piece attacked by the move has nowhere to go, and the line wins it
  forEachPiece(m.after, me ^ 1, (s, ts) => {
    if (out.some((f) => f.key === key('trapped')) || !m.after.pieceAttacks(to, s) || !trapped(m.after, s) || gain < VAL[ts] - 1) return;
    const n = NAMES[ts];
    const at = squareName(s);
    say('trapped', `Παγιδεύει ${n.acc} στο ${at}: δεν έχει ασφαλές τετράγωνο.`, `Traps the ${n.en} on ${at}: it has no safe square.`, `Το ${S} θα παγίδευε ${n.acc} στο ${at}.`, `${S} would have trapped the ${n.en} on ${at}.`);
  });
  // temporary tactical sacrifice / 2-3 move combination
  if (!isRecapture) {
    const sac = tacticalSacrifice(m, movePov);
    if (sac) {
      const who = NAMES[sac.pieceType];
      if (sac.s3) {
        say(
          'tacticalSac',
          `Τακτική θυσία ${who.gen} που οδηγεί στο ${san(sac.s3)} και κερδίζει υλικό.`,
          `A tactical ${who.en} sacrifice leading to ${san(sac.s3)} and winning material.`,
          `Το ${S} ήταν τακτική θυσία ${who.gen} που οδηγεί στο ${san(sac.s3)} και κερδίζει υλικό.`,
          `${S} was a tactical ${who.en} sacrifice leading to ${san(sac.s3)} and winning material.`,
        );
      } else {
        say(
          'tacticalSac',
          `Τακτικός συνδυασμός με θυσία ${who.gen} που αποδίδει υλικό.`,
          `A tactical sacrifice of the ${who.en} that pays off in material.`,
          `Το ${S} ήταν τακτικός συνδυασμός με θυσία ${who.gen} που αποδίδει υλικό.`,
          `${S} was a tactical sacrifice of the ${who.en} that pays off in material.`,
        );
      }
    }
  }
  // discovered defense: clearing `from` opens a friendly slider to protect an under-pressure piece or pawn
  const ddef = discoveredDefense(m.pos, m.move, m.after);
  if (ddef) {
    const slider = NAMES[typeAt(m.after, ddef.from)];
    const sliderSq = squareName(ddef.from);
    const tgt = NAMES[typeAt(m.after, ddef.target)];
    const tgtSq = squareName(ddef.target);
    const ray = ddef.diag ? { el: 'τη διαγώνιο', en: 'diagonal' } : { el: 'τη γραμμή', en: 'line' };
    say(
      'discoveredDef',
      `Ανοίγει ${ray.el} για ${slider.acc} στο ${sliderSq}, που προστατεύει ${tgt.acc} στο ${tgtSq}.`,
      `Opens the ${ray.en} for the ${slider.en} on ${sliderSq} to defend the ${tgt.en} on ${tgtSq}.`,
      `Καλύτερο ήταν το ${S}, που ανοίγει ${ray.el} για ${slider.acc} στο ${sliderSq} να προστατεύσει ${tgt.acc} στο ${tgtSq}.`,
      `${S} was better, opening the ${ray.en} for the ${slider.en} on ${sliderSq} to defend the ${tgt.en} on ${tgtSq}.`,
    );
  }
  if (!out.length && gain >= 2 && !isRecapture) {
    // the gain comes from a promotion in the line: say so, not "+8"
    const r = play(m.pos, m.line, 10);
    if (r.moves.some((mv, i) => i % 2 === 0 && movePromo(mv))) say('promoRun', 'Το πιόνι προχωράει για προαγωγή.', 'The pawn is running through to promote.', `Το ${S} θα έστελνε το πιόνι για προαγωγή.`, `${S} would have sent the pawn through to promote.`);
    else say('gain', `Κερδίζει υλικό (+${gain}).`, `Wins material (+${gain}).`, `Το ${S} θα κέρδιζε υλικό (+${gain}).`, `${S} would have won material (+${gain}).`);
  }

  if (m.move & F_CASTLE && o.phase !== 'endgame') say('castle', 'Ροκέ: ο βασιλιάς σε ασφάλεια και ο πύργος μπαίνει στο παιχνίδι.', 'Castles: the king is safe and the rook joins the game.', `Καλύτερο ήταν το ροκέ ${S}, για την ασφάλεια του βασιλιά.`, `Castling with ${S} was better, for king safety.`);

  // activating a passive / walled-in minor piece (mobility <= 2) outside the opening and not when retreating from an attack
  if (!o.early && o.phase !== 'opening' && (t === BISHOP || t === KNIGHT) && !isRecapture && !isHomeMinor(me, t, from) && danger(m.pos, from) === null && danger(m.after, to) === null && keepsMaterial(m)) {
    const mobBefore = mobility(m.pos, from);
    if (mobBefore <= 2) {
      const mobAfter = mobility(m.after, to);
      let challengeSq = -1;
      forEachPiece(m.after, me ^ 1, (s, ts) => {
        if (challengeSq < 0 && ts === t && m.after.pieceAttacks(to, s) && !m.pos.pieceAttacks(from, s)) challengeSq = s;
      });
      if (challengeSq >= 0 || mobAfter >= mobBefore + 2) {
        const n = NAMES[t];
        const fromSq = squareName(from);
        if (challengeSq >= 0) {
          const targetSq = squareName(challengeSq);
          say(
            'activate',
            `Ενεργοποιεί τον κλεισμένο ${n.bare} από το ${fromSq} και προκαλεί ανταλλαγή με ${n.acc} στο ${targetSq}.`,
            `Activates the passive ${n.en} from ${fromSq} and challenges the ${n.en} on ${targetSq}.`,
            `Καλύτερο ήταν το ${S}, βγάζοντας τον κλεισμένο ${n.bare} από το ${fromSq} για να προκαλέσει ${n.acc} στο ${targetSq}.`,
            `${S} was better, activating the walled-in ${n.en} on ${fromSq} to challenge the ${n.en} on ${targetSq}.`,
          );
        } else {
          say(
            'activate',
            `Ενεργοποιεί τον κλεισμένο ${n.bare} από το ${fromSq}.`,
            `Activates the passive ${n.en} from ${fromSq}.`,
            `Καλύτερο ήταν το ${S}, για να βγει ${n.nom} από το ${fromSq} όπου ήταν κλεισμένος.`,
            `${S} was better, freeing the walled-in ${n.en} on ${fromSq}.`,
          );
        }
      }
    }
  }

  // dynamic central pawn break (non-capture push to c5/d5/e5/f5 or c4/d4/e4/f4)
  if (
    t === PAWN &&
    !(m.move & F_CAPTURE) &&
    !movePromo(m.move) &&
    rank(to) === (me === 0 ? 4 : 3) &&
    file(to) >= 2 &&
    file(to) <= 5 &&
    !(passed(m.pos, from) && o.phase === 'endgame') &&
    keepsMaterial(m)
  ) {
    let hitPieceSq = -1;
    let hitCentralPawn = false;
    forEachPiece(m.after, me ^ 1, (s, ts) => {
      if (!m.after.pieceAttacks(to, s)) return;
      if (ts >= KNIGHT && ts !== KING) {
        if (hitPieceSq < 0 || VAL[ts] > VAL[typeAt(m.after, hitPieceSq)]) hitPieceSq = s;
      } else if (ts === PAWN && file(s) >= 2 && file(s) <= 5) {
        hitCentralPawn = true;
      }
    });
    if (hitPieceSq >= 0) {
      const n = NAMES[typeAt(m.after, hitPieceSq)];
      const sq = squareName(hitPieceSq);
      say(
        'centreBreak',
        `Χτυπάει δυναμικά στο κέντρο, πιέζοντας ${n.acc} στο ${sq}.`,
        `Strikes dynamically in the centre, attacking the ${n.en} on ${sq}.`,
        `Καλύτερο ήταν το ${S}, χτυπώντας δυναμικά στο κέντρο και πιέζοντας ${n.acc} στο ${sq}.`,
        `${S} was better, striking dynamically in the centre and attacking the ${n.en} on ${sq}.`,
      );
    } else if (hitCentralPawn) {
      say(
        'centreBreak',
        'Χτυπάει δυναμικά στο κέντρο και ανοίγει τη θέση.',
        'Strikes dynamically in the centre, challenging the pawn structure.',
        `Καλύτερο ήταν το ${S}, για να χτυπήσει δυναμικά στο κέντρο και να ανοίξει τη θέση.`,
        `${S} was better, striking dynamically in the centre to open the position.`,
      );
    }
  }

  // king sidestepping off the same x-ray diagonal or line as an enemy queen, rook, or bishop (middlegame/opening prophylaxis only)
  if (o.phase !== 'endgame' && t === KING && !(m.move & F_CASTLE) && !(m.move & F_CAPTURE) && !m.pos.inCheck()) {
    let bestSlider: { sq: number; type: number; isDiag: boolean } | null = null;
    forEachPiece(m.after, me ^ 1, (s, ts) => {
      if (ts !== QUEEN && ts !== ROOK && ts !== BISHOP) return;
      const was = sliderAlign(from, s, ts);
      if (!was || sliderAlign(to, s, ts)) return;
      if (!bestSlider || VAL[ts] > VAL[bestSlider.type]) bestSlider = { sq: s, type: ts, isDiag: was === 'diag' };
    });
    if (bestSlider) {
      const hit = bestSlider as { sq: number; type: number; isDiag: boolean };
      // avoid praising a sidestep that walks onto an equally or more dangerous enemy slider alignment
      let worseAfter = false;
      forEachPiece(m.after, me ^ 1, (s, ts) => {
        if ((ts === QUEEN || ts === ROOK || ts === BISHOP) && VAL[ts] >= VAL[hit.type] && sliderAlign(to, s, ts) && !sliderAlign(from, s, ts)) worseAfter = true;
      });
      if (!worseAfter) {
        const enPiece = NAMES[hit.type];
        const enSq = squareName(hit.sq);
        const lineWord = hit.isDiag ? { el: 'διαγώνιο', en: 'diagonal' } : { el: 'γραμμή', en: 'line' };
        say(
          'kingSidestep',
          `Βγάζει τον βασιλιά από την ίδια ${lineWord.el} με ${enPiece.acc} στο ${enSq}.`,
          `Steps the king off the same ${lineWord.en} as the ${enPiece.en} on ${enSq}.`,
          `Καλύτερο ήταν το ${S}, για να φύγει ο βασιλιάς από την ίδια ${lineWord.el} με ${enPiece.acc} στο ${enSq}.`,
          `${S} was better, stepping the king off the same ${lineWord.en} as the ${enPiece.en} on ${enSq}.`,
        );
      }
    }
  }

  const promo = movePromo(m.move);
  if (t === PAWN && promo) {
    const n = NAMES[promo];
    say('promote', `Προάγεται σε ${n.bare}!`, `Promotes to a ${n.en}!`, `Το ${S} θα προήγαγε το πιόνι σε ${n.bare}.`, `${S} would have promoted the pawn to a ${n.en}.`);
  } else if (t === PAWN && passed(m.after, to)) {
    // only if the pawn survives the engine reply (otherwise it is a lost pawn, not a "passed pawn")
    const r = play(m.pos, m.line, 2);
    const survives = r.pos.length >= 2 ? r.pos[1].board[to] === m.after.board[to] : danger(m.after, to) === null;
    const rel = me === 0 ? rank(to) : 7 - rank(to);
    const at = squareName(to);
    if (survives && !(passed(m.pos, from) && !(m.move & F_CAPTURE))) say('passed', `Δημιουργεί ελεύθερο πιόνι στο ${at}.`, `Creates a passed pawn on ${at}.`, `Το ${S} θα δημιουργούσε ελεύθερο πιόνι στο ${at}.`, `${S} would have created a passed pawn on ${at}.`);
    else if (survives && rel >= 4) {
      const [el, en] = pick('passed', [
        [`Προωθεί το ελεύθερο πιόνι στο ${at}.`, `Pushes the passed pawn to ${at}.`],
        [`Το ελεύθερο πιόνι προχωρά στο ${at}.`, `The passed pawn advances to ${at}.`],
      ]);
      say('passed', el, en, `Το ${S} θα προωθούσε το ελεύθερο πιόνι στο ${at}.`, `${S} would have pushed the passed pawn to ${at}.`);
    }
  }

  if (t === ROOK && !(m.move & F_CASTLE)) {
    const own = pawnFiles(m.after, me)[file(to)];
    const all = own + pawnFiles(m.after, me ^ 1)[file(to)];
    const f = FILES[file(to)];
    const rel = me === 0 ? rank(to) : 7 - rank(to);
    if (file(to) !== file(from) && own === 0) {
      const k = all === 0 ? { el: 'ανοιχτή', en: 'open' } : { el: 'ημιανοιχτή', en: 'half-open' };
      const [el, en] = pick('file', [
        [`Φέρνει τον πύργο στην ${k.el} στήλη ${f}.`, `Brings the rook to the ${k.en} ${f}-file.`],
        [`Ο πύργος πιάνει την ${k.el} στήλη ${f}.`, `The rook takes the ${k.en} ${f}-file.`],
      ]);
      say('file', el, en, `Η καλύτερη κίνηση ήταν το ${S}, φέρνοντας τον πύργο στην ${k.el} στήλη ${f}.`, `The best move was ${S}, bringing the rook to the ${k.en} ${f}-file.`);
    } else if (rel === 6 && rank(from) !== rank(to)) {
      const el = me === 0 ? '7η' : '2η';
      const en = me === 0 ? '7th' : '2nd';
      say('seventh', `Ο πύργος μπαίνει στην ${el} γραμμή.`, `The rook reaches the ${en} rank.`, `Το ${S} θα έφερνε τον πύργο στην ${el} γραμμή.`, `${S} would have brought the rook to the ${en} rank.`);
    }
  }

  // simplification: equal piece trade (move + reply) when the player is ahead in material - not a recapture,
  // not when in check, not a pawn trade
  if (m.move & F_CAPTURE && !isRecapture && !m.pos.inCheck() && VAL[typeAt(m.pos, to)] >= 3 && material(m.pos, me) >= 2) {
    const r = play(m.pos, m.line, 2);
    if (r.pos.length === 2 && r.moves[1] & F_CAPTURE && material(r.pos[1], me) === material(m.pos, me)) {
      if (queens(m.pos) === 2 && queens(r.pos[1]) === 0) say('simplify', 'Ανταλλάσσει τις βασίλισσες με υλικό πλεονέκτημα: πιο απλό φινάλε.', 'Trades queens while ahead in material: a simpler ending.', `Το ${S} θα οδηγούσε σε ανταλλαγή βασιλισσών με υλικό πλεονέκτημα.`, `${S} would have led to a queen trade while ahead in material.`);
      else say('simplify', 'Απλοποιεί με ανταλλαγή, έχοντας υλικό πλεονέκτημα.', 'Simplifies with a trade while ahead in material.', `Το ${S} θα απλοποιούσε με ανταλλαγή.`, `${S} would have simplified with a trade.`);
    }
  }

  // the opponent recaptures with a pawn and is left with doubled pawns
  if (ctx === 'played' && m.move & F_CAPTURE) {
    const r = play(m.after, m.line.slice(1), 1);
    const rm = r.moves[0];
    if (rm && rm & F_CAPTURE && moveTo(rm) === to && typeAt(m.after, moveFrom(rm)) === PAWN) {
      const now = pawnFiles(r.pos[0], me ^ 1)[file(to)];
      if (now >= 2 && now > pawnFiles(m.after, me ^ 1)[file(to)]) {
        const f = FILES[file(to)];
        if (o.who === 'theirs') say('doubled', `Μένεις με διπλωμένα πιόνια στη στήλη ${f}.`, `You are left with doubled pawns on the ${f}-file.`, '', '');
        else say('doubled', `Ο αντίπαλος${o.who ? ' σου' : ''} μένει με διπλωμένα πιόνια στη στήλη ${f}.`, `${o.who ? 'Your' : 'The'} opponent is left with doubled pawns on the ${f}-file.`, '', '');
      }
    }
  }

  if (o.early && (t === KNIGHT || t === BISHOP) && rank(from) === (me === 0 ? 0 : 7)) {
    const n = NAMES[t];
    const at = squareName(to);
    const [el, en] = pick('develop', [
      [`Αναπτύσσει ${n.acc} στο ${at}.`, `Develops the ${n.en} to ${at}.`],
      [`${ucFirst(n.nom)} βγαίνει στο ${at}.`, `The ${n.en} comes out to ${at}.`],
      [`Φέρνει ${n.acc} στο παιχνίδι (${at}).`, `Brings the ${n.en} into play (${at}).`],
    ]);
    say('develop', el, en, `Καλύτερο ήταν να αναπτύξεις ${n.acc} με το ${S}.`, `Developing the ${n.en} with ${S} was better.`);
  }
  if (o.early && t === PAWN && (me === 0 ? [0x33, 0x34] : [0x43, 0x44]).includes(to)) {
    const at = squareName(to);
    const [el, en] = pick('centre', [
      [`Πιάνει το κέντρο με το πιόνι στο ${at}.`, `Takes the centre with the pawn on ${at}.`],
      [`Το πιόνι στο ${at} κερδίζει χώρο στο κέντρο.`, `The pawn on ${at} claims space in the centre.`],
    ]);
    say('centre', el, en, `Καλύτερο ήταν το ${S}, για να ${o.who === 'theirs' ? 'πιάσει' : 'πιάσεις'} το κέντρο.`, `${S} was better, taking the centre.`);
  }
  if (isRecapture) {
    const at = squareName(to);
    const [el, en] = pick('recapture', [
      [`Ξαναπαίρνει στο ${at}.`, `Recaptures on ${at}.`],
      [`Παίρνει πίσω το υλικό στο ${at}.`, `Wins the material back on ${at}.`],
    ]);
    say('recapture', el, en, `Καλύτερο ήταν να ξαναπάρεις με το ${S}.`, `Recapturing with ${S} was better.`);
  }
  return out.filter((f) => f.el);
}

/**
 * What a good move sets up: a new threat (what it would do if it moved again immediately - only when not in check), a battery aimed at the
 * king, or extra pressure on an exposed king (when confirmed by the evaluation).
 */
function setupFact(m: Move, povAfter: number, vary: Vary): Fact | null {
  const me = m.pos.turn;
  const to = moveTo(m.move);
  // the opponent replies by capturing the moved piece: the battery / attack is lost, and the "threat" does not count
  // when the threatened piece itself captures it (simple trade)
  const rm = m.line[1] ? m.after.parseUci(m.line[1]) : 0;
  const taker = rm && rm & F_CAPTURE && moveTo(rm) === to ? moveFrom(rm) : -1;
  const np = passTurn(m.after);
  const t = np ? findThreat(np) : null;
  const threatFrom = t ? parseSq(t.uci.slice(0, 2)) : -1;
  if (np && t && !t.targets.includes(taker) && !(taker >= 0 && threatFrom === to)) {
    if (!threatHolds(m.pos, t)) {
      const S = san(t.san);
      if (t.kind === 'mate') return { key: 'threatMate', el: `Απειλεί ματ με το ${S}.`, en: `Threatens mate with ${S}.` };
      if (t.kind === 'fork') {
        const [a, b] = t.targets.map((s) => NAMES[typeAt(np, s)]);
        return { key: 'threatFork', el: `Στήνει πιρούνι: το ${S} θα χτυπούσε ${a.acc} και ${b.acc}.`, en: `Sets up a fork: ${S} would hit the ${a.en} and the ${b.en}.` };
      }
      const n = NAMES[typeAt(np, t.targets[0])];
      const at = squareName(t.targets[0]);
      const forms: Array<[string, string]> = [
        [`Απειλεί ${n.acc} στο ${at}.`, `Threatens the ${n.en} on ${at}.`],
        [`Βάζει στο στόχαστρο ${n.acc} στο ${at}.`, `Takes aim at the ${n.en} on ${at}.`],
      ];
      const [el, en] = forms[vary('threatWin', forms.length)];
      return { key: 'threatWin', el, en };
    }
  }
  if (taker >= 0) return null;
  const bat = battery(m.after, to);
  if (bat && !battery(m.pos, moveFrom(m.move))) {
    return bat === 'bishop'
      ? { key: 'battery', el: 'Στήνει μπαταρία βασίλισσας και αξιωματικού προς τον βασιλιά.', en: 'Lines up a queen-bishop battery against the king.' }
      : { key: 'battery', el: 'Στήνει μπαταρία βασίλισσας και πύργου προς τον βασιλιά.', en: 'Lines up a queen-rook battery against the king.' };
  }
  if (povAfter >= 150 && queens(m.after, me) && exposedKing(m.after, me ^ 1)) {
    const a1 = kingZoneAttackers(m.after, me);
    if (a1 >= 3 && a1 > kingZoneAttackers(m.pos, me)) {
      const forms: Array<[string, string]> = [
        ['Ανεβάζει την πίεση στον εκτεθειμένο βασιλιά.', 'Steps up the pressure on the exposed king.'],
        ['Ακόμη ένα κομμάτι στην επίθεση κατά του εκτεθειμένου βασιλιά.', 'One more piece joins the attack on the exposed king.'],
      ];
      const [el, en] = forms[vary('kingAttack', forms.length)];
      return { key: 'kingAttack', el, en };
    }
  }
  return null;
}

/** What the move allowed via the opponent's best reply: checkmate, mate threat, fork, discovered attack, pin / skewer, trapping, hanging piece, or tactical material loss. */
function allowedFact(m: Move, mateIn: number | null, povB: number, povA: number): Fact | null {
  const me = m.pos.turn;
  const reply = m.line.slice(1);
  if (mateIn !== null) {
    const r = play(m.after, reply, 2 * mateIn - 1);
    const end = r.pos.at(-1);
    const last = r.moves.at(-1);
    let backRank = false;
    if (mateIn <= 3 && end && last && end.isCheckmate()) {
      const back = me === 0 ? 0 : 7;
      const k = end.kingSq[me];
      if (rank(m.after.kingSq[me]) === back && rank(k) === back && rank(moveTo(last)) === back && [ROOK, QUEEN].includes(typeAt(end, moveTo(last)))) {
        const dir = me === 0 ? 16 : -16;
        let shield = 0;
        for (const df of [-1, 0, 1]) {
          const sq = k + dir + df;
          if (!(sq & 0x88) && end.board[sq] === (PAWN | (me << 3))) shield++;
        }
        backRank = shield >= 2 || mateIn <= 2;
      }
    }
    return backRank
      ? { key: 'allowsMate', el: `Επιτρέπει ματ σε ${mateIn}: η τελευταία γραμμή είναι αδύναμη.`, en: `Allows mate in ${mateIn}: the back rank is weak.` }
      : { key: 'allowsMate', el: `Επιτρέπει ματ σε ${mateIn}.`, en: `Allows mate in ${mateIn}.` };
  }
  const loss = settled(m.pos, m.line, 10);
  const r2 = play(m.after, reply, 2);
  const rm = r2.moves[0];
  if (!rm) return null;
  const pos3 = r2.pos[0];
  const rto = moveTo(rm);
  const R = san(m.after.san(rm));
  const replyRecaptured = Boolean(r2.moves[1] && r2.moves[1] & F_CAPTURE && moveTo(r2.moves[1]) === rto);
  // mate-in-1 threat set up by the reply (e.g. 16...g5?? -> 17. Qe4 threatening Qh7#)
  if (!replyRecaptured && (povA <= -400 || ((povA <= -300 || loss <= -3) && loss <= -1))) {
    const np = passTurn(pos3);
    const th = np ? findThreat(np) : null;
    if (th?.kind === 'mate') {
      if (!canStopMate(pos3)) {
        return {
          key: 'allowsMateThreat',
          el: `Επιτρέπει το ${R}, που απειλεί ασταμάτητο ματ με ${san(th.san)}.`,
          en: `Allows ${R}, threatening unstoppable mate with ${san(th.san)}.`,
        };
      }
      if (povA <= -400 && (povB - povA >= 200 || loss <= -2)) {
        return {
          key: 'allowsMateAttack',
          el: `Επιτρέπει το ${R}, που απειλεί ματ με ${san(th.san)}.`,
          en: `Allows ${R}, threatening mate with ${san(th.san)}.`,
        };
      }
    }
  }
  // all of the following only apply if the player actually loses material in the settled engine line
  if (loss > -1) return null;
  const fork = forkTargets(pos3, rto);
  if (fork.length) {
    const rf = play(m.after, reply, 8);
    const wonTarget = rf.moves.some((m2, j) => j % 2 === 0 && j > 0 && Boolean(m2 & F_CAPTURE) && fork.includes(moveTo(m2)));
    if (wonTarget) {
      const [a, b] = fork.map((s) => NAMES[typeAt(pos3, s)]);
      return { key: 'allowsFork', el: `Επιτρέπει πιρούνι: το ${R} χτυπά ${a.acc} και ${b.acc}.`, en: `Allows a fork: ${R} hits the ${a.en} and the ${b.en}.` };
    }
  }
  // discovered attack - unless the reply itself captures something at least as valuable as its target
  // (then the key point is the piece being lost, e.g. the bishop, not a pawn that gets "attacked")
  const disc0 = discovered(m.after, rm, pos3);
  const taken = rm & F_CAPTURE && colorAt(m.after, rto) === me ? VAL[typeAt(m.after, rto)] : 0;
  const disc = disc0 && (typeAt(pos3, disc0.target) === KING || VAL[typeAt(pos3, disc0.target)] > taken) ? disc0 : null;
  if (disc) {
    const x = NAMES[typeAt(pos3, disc.target)];
    return typeAt(pos3, disc.target) === KING
      ? { key: 'allowsDiscovered', el: `Επιτρέπει ανακαλυπτικό σαχ με το ${R}.`, en: `Allows a discovered check with ${R}.` }
      : { key: 'allowsDiscovered', el: `Επιτρέπει ανακαλυπτική επίθεση: με το ${R} χτυπιέται ${x.nom} στο ${squareName(disc.target)}.`, en: `Allows a discovered attack: ${R} uncovers an attack on the ${x.en} on ${squareName(disc.target)}.` };
  }
  const lm = lineMotif(pos3, rto);
  if (lm && (lm.kind === 'pin' || !replyRecaptured)) {
    const f = NAMES[typeAt(pos3, lm.front)];
    const b = NAMES[typeAt(pos3, lm.back)];
    return lm.kind === 'pin'
      ? { key: 'allowsPin', el: `Επιτρέπει κάρφωμα: το ${R} καρφώνει ${f.acc} ${typeAt(pos3, lm.back) === KING ? 'στον βασιλιά' : 'στη βασίλισσα'}.`, en: `Allows a pin: ${R} pins the ${f.en} to the ${b.en}.` }
      : { key: 'allowsSkewer', el: `Επιτρέπει σούβλα: το ${R} χτυπά ${f.acc} και πίσω ${GEN[f.g]} ${b.acc}.`, en: `Allows a skewer: ${R} hits the ${f.en} with the ${b.en} behind it.` };
  }
  let trap: number | null = null;
  forEachPiece(pos3, me, (s) => {
    if (trap === null && pos3.pieceAttacks(rto, s) && trapped(pos3, s)) trap = s;
  });
  if (trap !== null) {
    const n = NAMES[typeAt(pos3, trap)];
    return { key: 'allowsTrap', el: `Επιτρέπει το ${R}, που παγιδεύει ${n.acc} στο ${squareName(trap)}.`, en: `Allows ${R}, trapping the ${n.en} on ${squareName(trap)}.` };
  }
  // hanging / underdefended piece - not when something just captured is simply recaptured (an equal or favorable trade)
  const exchange = Boolean(m.move & F_CAPTURE) && rto === moveTo(m.move) && VAL[typeAt(m.pos, rto)] >= VAL[typeAt(m.after, rto)];
  if (rm & F_CAPTURE && !(rm & F_EP) && colorAt(m.after, rto) === me && !exchange) {
    const ct = typeAt(m.after, rto);
    const n = NAMES[ct];
    const at = squareName(rto);
    const d = danger(m.after, rto);
    if (d === 'free') return { key: 'hanging', el: `Αφήνει ${n.acc} στο ${at} ανυπεράσπιστ${ADJ[n.g]}: το ${R} ${PRON[n.g]} κερδίζει.`, en: `Leaves the ${n.en} on ${at} undefended: ${R} wins it.` };
    if (d === 'cheaper') return { key: 'hanging', el: `Χάνει ${n.acc} στο ${at} από το ${R}.`, en: `Loses the ${n.en} on ${at} to ${R}.` };
    if (attackers(m.after, rto, me ^ 1).length > defenders(m.after, rto, me).length) {
      return { key: 'hanging', el: `Στήνει ${n.acc} στο ${at}: δεν αρκούν οι υπερασπιστές και το ${R} ${PRON[n.g]} κερδίζει.`, en: `Leaves the ${n.en} on ${at} underdefended: ${R} wins it.` };
    }
    if (!replyRecaptured && loss <= -VAL[ct]) {
      return { key: 'hanging', el: `Χάνει ${n.acc} στο ${at} από το ${R}.`, en: `Loses the ${n.en} on ${at} to ${R}.` };
    }
  }
  // opponent pawn promotes along the reply line
  const r10 = play(m.after, reply, 10);
  if (loss <= -2 && r10.moves.some((mv, i) => i % 2 === 0 && movePromo(mv))) {
    return movePromo(rm)
      ? {
          key: 'allowsPromo',
          el: `Επιτρέπει την προαγωγή με το ${R}.`,
          en: `Allows pawn promotion with ${R}.`,
        }
      : {
          key: 'allowsPromo',
          el: `Επιτρέπει στο αντίπαλο πιόνι να προαχθεί μετά το ${R}.`,
          en: `Allows the opponent's pawn to promote after ${R}.`,
        };
  }
  // 2-3 move tactical loss along the reply line (up to 5 plies)
  if (r10.moves.length >= 3) {
    const m1 = r10.moves[0];
    const m2 = r10.moves[1];
    const m3 = r10.moves[2];
    const p1 = r10.pos[0];
    const p2 = r10.pos[1];
    const R1 = san(m.after.san(m1));
    const lostSq = moveTo(m3);
    if (m3 & F_CAPTURE && !(m3 & F_EP) && colorAt(p2, lostSq) === me) {
      const lostType = typeAt(p2, lostSq);
      const lostPiece = NAMES[lostType];
      const lostAt = squareName(lostSq);
      const stoodBefore = colorAt(m.after, lostSq) === me && typeAt(m.after, lostSq) === lostType;
      // Case A: driving away a defender (e.g. 30. g3 Ne6 31. exd5)
      const defSq = moveFrom(m2);
      const defType = typeAt(p1, defSq);
      const chased = p1.pieceAttacks(moveTo(m1), defSq) || attackers(p1, defSq, me ^ 1).length > attackers(m.after, defSq, me ^ 1).length;
      if (stoodBefore && defType >= KNIGHT && defType !== KING && chased && lostSq !== defSq && lostSq !== moveTo(m2) && p1.pieceAttacks(defSq, lostSq) && !p2.pieceAttacks(moveTo(m2), lostSq)) {
        const defPiece = NAMES[defType];
        const defAt = squareName(defSq);
        return {
          key: 'allowsDeflect',
          el: `Μετά το ${R1}, ${defPiece.nom} στο ${defAt} διώχνεται και πέφτει ${lostPiece.nom} στο ${lostAt}.`,
          en: `After ${R1}, the ${defPiece.en} on ${defAt} is driven away and the ${lostPiece.en} on ${lostAt} falls.`,
        };
      }
      // Case B: 2-move tactical sequence winning a piece or >=2 material (e.g. 19. Bxb6 cxb6 20. Qxe7)
      if (loss <= -2 && stoodBefore) {
        const R3 = san(p2.san(m3));
        return {
          key: 'allowsTactic',
          el: `Επιτρέπει το τακτικό ${R1} και μετά το ${R3} πέφτει ${lostPiece.nom} στο ${lostAt}.`,
          en: `Allows the tactical ${R1}, after which ${R3} wins the ${lostPiece.en} on ${lostAt}.`,
        };
      }
      // Case C: 2-move pawn loss where the pawn already stood on lostSq
      if (loss === -1 && stoodBefore && lostType === PAWN && moveTo(m2) !== lostSq) {
        const R3 = san(p2.san(m3));
        return {
          key: 'allowsPawnLoss',
          el: `Μετά το ${R1}, πέφτει το πιόνι στο ${lostAt} (${R3}).`,
          en: `After ${R1}, the pawn on ${lostAt} falls (${R3}).`,
        };
      }
    }
  }
  if (loss <= -2) {
    return {
      key: 'allowsLoss',
      el: `Επιτρέπει το ${R}, που κοστίζει υλικό (-${-loss}).`,
      en: `Allows ${R}, losing material (-${-loss}).`,
    };
  }
  return null;
}

/**
 * "Ignores the threat": the opponent threatened something specific (checkmate, fork, winning a piece) before the move,
 * and the engine executes it immediately afterward - with confirmed checkmate or material loss.
 */
function ignoredThreat(m: Move, inp: CoachInput, matedIn: number | null): Fact | null {
  const reply = m.line[1];
  const np = reply ? passTurn(m.pos) : null;
  const t = np ? findThreat(np) : null;
  if (!np || !t || t.uci !== reply) return null;
  if (t.kind === 'mate' ? matedIn === null : settled(m.pos, m.line, 10) > -1) return null;
  const rm = m.after.parseUci(reply);
  if (!rm) return null;
  const R = san(m.after.san(rm));
  let desc: Text;
  if (t.kind === 'mate') desc = matedIn === 1 ? { el: `το ${R} κάνει ματ.`, en: `${R} is mate.` } : { el: `το ${R} οδηγεί σε ματ.`, en: `${R} leads to mate.` };
  else if (t.kind === 'fork') {
    const [a, b] = t.targets.map((s) => NAMES[typeAt(np, s)]);
    desc = { el: `το ${R} κάνει πιρούνι ${a.sto} και ${b.sto}.`, en: `${R} forks the ${a.en} and the ${b.en}.` };
  } else {
    const n = NAMES[typeAt(np, t.targets[0])];
    desc = { el: `το ${R} κερδίζει ${n.acc} στο ${squareName(t.targets[0])}.`, en: `${R} wins the ${n.en} on ${squareName(t.targets[0])}.` };
  }
  // the threat was created by the opponent's previous move: it did not exist before it
  let by = '';
  if (inp.prevFen && inp.prev) {
    const pp = Position.fromFen(inp.prevFen);
    const pm = pp.parseUci(inp.prev.uci);
    if (pm && !threatHolds(pp, t)) by = pp.san(pm);
  }
  return by
    ? { key: 'ignoresThreat', el: `Αγνοεί την απειλή που έστησε το ${san(by)}: ${desc.el}`, en: `Ignores the threat set up by ${san(by)}: ${desc.en}` }
    : { key: 'ignoresThreat', el: `Αγνοεί την απειλή: ${desc.el}`, en: `Ignores the threat: ${desc.en}` };
}

// ---------------------------------------------------------------------------
// the comment

export interface CoachText extends Text {
  /** kind of the main event (`fork`, `hanging`, `develop`...); for a quiet move without a comment, its category */
  key: string;
}

/** "Missed win: ...", "Leaves theory (...): ..." - or two sentences if either language already contains a colon */
const prefixed = (f: Fact, el: string, en: string): Fact =>
  f.el.includes(':') || f.en.includes(':') ? { key: f.key, el: `${el}. ${f.el}`, en: `${en}. ${f.en}` } : { key: f.key, el: `${el}: ${lcFirst(f.el)}`, en: `${en}: ${lcFirst(f.en)}` };

/** Concrete tactical best-move motifs that serve as the primary explanation when the played move did not directly blunder material. */
const MISSED_TACTIC = new Set(['b-free', 'b-fork', 'b-discovered', 'b-skewer', 'b-trapped', 'b-tacticalSac', 'b-promoRun', 'b-gain']);

/** Evaluation from the player's perspective, in centipawns in [-1000, 1000] (checkmate: ±1000). */
const povCp = (e: CoachEval, pov: number) => (e.mate !== null ? (e.mate === 0 ? 0 : Math.sign(pov * e.mate) * 1000) : Math.max(-1000, Math.min(1000, pov * (e.cp ?? 0))));

/**
 * Ruru's comment for a single move (0-2 sentences). `mem`: what Ruru has already told the same player (one memory per
 * side for the whole game), so common topics are not repeated.
 */
export function coachMove(inp: CoachInput, mem: CoachMemory = coachMemory()): CoachText {
  const pos = Position.fromFen(inp.fen);
  const me = pos.turn;
  const pov = me === 0 ? 1 : -1;
  const m = makeMove(pos, inp.uci, inp.reply);
  if (!m) return { key: 'none', el: '', en: '' };
  const k = mem.n++;
  const cooling = (key: string) => routine(key) && mem.last.has(key) && k - mem.last.get(key)! < COOLDOWN;
  const vary: Vary = (key, n) => (mem.times.get(key) ?? 0) % n;
  const fresh = (fs: Fact[]) => fs.find((f) => !cooling(f.key)) ?? null;
  /** final comment: whatever was said is recorded in memory */
  const done = (a: Fact | null, b: Fact | null = null): CoachText => {
    for (const f of [a, b]) {
      if (!f) continue;
      mem.last.set(f.key, k);
      mem.times.set(f.key, (mem.times.get(f.key) ?? 0) + 1);
    }
    return { key: a?.key ?? b?.key ?? inp.cls, el: [a?.el, b?.el].filter(Boolean).join(' '), en: [a?.en, b?.en].filter(Boolean).join(' ') };
  };
  const best = inp.best[0] && inp.best[0] !== inp.uci ? makeMove(pos, inp.best[0], inp.best.slice(1)) : null;
  const recapture = inp.prev?.capture ? parseSq(inp.prev.uci.slice(2, 4)) : -1;
  const mateOf = (e: CoachEval) => (e.mate !== null ? pov * e.mate : null);
  const mA = mateOf(inp.after);
  const mB = mateOf(inp.before);
  const povA = povCp(inp.after, pov);
  const povB = povCp(inp.before, pov);
  const who: Who = inp.me === undefined || inp.me === null ? null : inp.me === me ? 'mine' : 'theirs';
  const theirs = who === 'theirs';
  const o = { early: inp.phase === 'opening' || inp.ply <= 24, recapture, povB, povA, phase: inp.phase, who };

  // theory: the opening name on the last ECO book move and what the move does (the header already says "Theory")
  if (inp.cls === 'book') {
    const name = inp.opening ? `${inp.opening.eco} ${inp.opening.name.replace(/:\s*/g, ', ')}` : '';
    const head: Fact | null = inp.lastBook && name ? { key: 'book', el: `Άνοιγμα: ${name}.`, en: `Opening: ${name}.` } : null;
    return done(head, fresh(moveFacts(m, 'played', o, vary)));
  }

  /** evaluations after the player's recent moves (from their perspective), including this one */
  const series = [...(inp.trend ?? []).map((x) => pov * x), povA];

  if (inp.cls === 'inaccuracy' || inp.cls === 'mistake' || inp.cls === 'blunder' || inp.cls === 'missed') {
    // 1) what went wrong
    let problem: Fact | null = null;
    let better: Fact | null = null;
    if (mA !== null && mA < 0) problem = ignoredThreat(m, inp, -mA) ?? allowedFact(m, -mA, povB, povA);
    else if (mB !== null && mB > 0 && !(mA !== null && mA > 0)) {
      problem = best?.after.isCheckmate()
        ? { key: 'missedMate', el: `Υπήρχε ματ: ${san(best.san)}!`, en: `There was mate: ${san(best.san)}!` }
        : { key: 'missedMate', el: `Χάνει το ματ σε ${mB}${best ? `, που ξεκινούσε με ${san(best.san)}` : ''}.`, en: `Misses mate in ${mB}${best ? `, starting with ${san(best.san)}` : ''}.` };
    } else problem = ignoredThreat(m, inp, null) ?? allowedFact(m, null, povB, povA);
    if (!problem && inp.cls === 'inaccuracy' && typeAt(pos, moveFrom(m.move)) === PAWN && m.move & F_CAPTURE) {
      const f = file(moveTo(m.move));
      if (pawnFiles(m.after, me)[f] >= 2 && !cooling('ownDoubled')) problem = { key: 'ownDoubled', el: `${theirs ? 'Ο αντίπαλός σου μένει' : 'Μένεις'} με διπλωμένα πιόνια στη στήλη ${FILES[f]}.`, en: `It leaves ${theirs ? 'your opponent' : 'you'} with doubled pawns on the ${FILES[f]}-file.` };
    }
    // 2) what was better
    if (best && problem?.key !== 'missedMate') {
      const sameSquare = m.move & F_CAPTURE && best.move & F_CAPTURE && moveTo(m.move) === moveTo(best.move) && moveFrom(m.move) !== moveFrom(best.move);
      // "right idea" only for a mild inaccuracy: same piece, same move type, no material loss, and without leaving it exposed
      const rightIdea =
        inp.cls === 'inaccuracy' &&
        !problem &&
        moveFrom(m.move) === moveFrom(best.move) &&
        !(best.move & F_CASTLE) &&
        !(m.move & F_CASTLE) &&
        Boolean(m.move & F_CAPTURE) === Boolean(best.move & F_CAPTURE) &&
        settled(m.pos, m.line, 10) > -1 &&
        danger(m.after, moveTo(m.move)) === null &&
        !cooling('betterSquare');
      if (sameSquare) {
        const at = squareName(moveTo(m.move));
        better = { key: 'betterCapture', el: `${theirs ? 'Υπήρχε καλύτερος τρόπος να πάρει' : 'Είχες καλύτερο τρόπο να πάρεις'} στο ${at}: το ${san(best.san)} ήταν πιο δυνατό.`, en: `There was a better way to capture on ${at}: ${san(best.san)} was stronger.` };
      } else if (rightIdea) {
        const pt = typeAt(pos, moveFrom(m.move));
        const n = NAMES[pt];
        const active = pt !== PAWN && pt !== KING && mobility(best.after, moveTo(best.move)) > mobility(m.after, moveTo(m.move));
        const what = fresh(moveFacts(best, 'played', { ...o, povA: o.povB }, vary).filter((f) => f.key !== 'develop'));
        const adj = active ? { el: 'πιο ενεργό', en: 'more active' } : { el: 'καλύτερο', en: 'better' };
        const forms: Array<[string, string]> = [
          [`Σωστή ιδέα να ${theirs ? 'κινήσει' : 'κινήσεις'} ${n.acc}, αλλά το ${san(best.san)} ήταν ${adj.el}`, `Right idea to move the ${n.en}, but ${san(best.san)} was ${adj.en}`],
          [`${ucFirst(n.nom)} ήταν το σωστό κομμάτι, όμως το ${san(best.san)} ήταν ${adj.el}`, `The ${n.en} was the right piece, but ${san(best.san)} was ${adj.en}`],
        ];
        const [el, en] = forms[vary('betterSquare', forms.length)];
        const tail = what
          ? what.el.includes(':') || what.en.includes(':')
            ? { el: `. ${what.el}`, en: `. ${what.en}` }
            : { el: `: ${lcFirst(what.el)}`, en: `: ${lcFirst(what.en)}` }
          : { el: '.', en: '.' };
        better = { key: 'betterSquare', el: `${el}${tail.el}`, en: `${en}${tail.en}` };
      } else {
        const forms: Array<[string, string]> = [
          [`Καλύτερο ήταν το ${san(best.san)}.`, `${san(best.san)} was better.`],
          [`Προτιμότερο ήταν το ${san(best.san)}.`, `${san(best.san)} was preferable.`],
        ];
        const [el, en] = forms[vary('better', forms.length)];
        const bestFacts = moveFacts(best, 'best', o, vary);
        better = fresh(bestFacts) ?? bestFacts.find((f) => MISSED_TACTIC.has(f.key)) ?? { key: 'better', el, en };
      }
    }
    // if the error missed a concrete winning tactic or free piece without directly blundering material, lead with that missed tactic
    if (!problem && better && (MISSED_TACTIC.has(better.key) || (better.key === 'b-pin' && best && settled(best.pos, best.line, 10) >= 2))) {
      problem = { ...better, key: better.key === 'b-free' ? 'missedFree' : 'missedTactic' };
      better = null;
    }
    // without a specific reason: for an inaccuracy, whatever concrete point the best move makes is enough, otherwise how the position changed
    if (!problem && (inp.cls !== 'inaccuracy' || !better || (better.key === 'better' && !cooling('drop')))) {
      const a = evalBand(inp.before, pov);
      const b = evalBand(inp.after, pov);
      const little = inp.cls === 'inaccuracy';
      const forms: Array<[string, string]> =
        a.el === b.el
          ? theirs
            ? [[`Ο αντίπαλός σου χάνει ${little ? 'λίγο' : 'αρκετό'} έδαφος· η θέση του μένει ${b.el}.`, `Your opponent gives away ${little ? 'a little' : 'a lot of'} ground; their position stays ${b.en}.`]]
            : [[`Χάνεις ${little ? 'λίγο' : 'αρκετό'} έδαφος· η θέση μένει ${b.el}.`, `You give away ${little ? 'a little' : 'a lot of'} ground; the position stays ${b.en}.`]]
          : theirs
            ? [
                [`Η θέση του αντιπάλου σου πέφτει από ${a.el} σε ${b.el}.`, `Your opponent's position goes from ${a.en} to ${b.en}.`],
                [`Από ${a.el}, η θέση του αντιπάλου σου γίνεται ${b.el}.`, `From ${a.en}, your opponent's position becomes ${b.en}.`],
              ]
            : [
                [`Η θέση σου πέφτει από ${a.el} σε ${b.el}.`, `Your position goes from ${a.en} to ${b.en}.`],
                [`Από ${a.el}, η θέση σου γίνεται ${b.el}.`, `From ${a.en}, your position becomes ${b.en}.`],
              ];
      const [el, en] = forms[vary('drop', forms.length)];
      problem = { key: 'drop', el, en };
      // the thread: had built an advantage over the previous moves and now loses it
      const built = series.slice(0, -1).filter((v) => v >= 120).length >= 2 && povB >= 100 && povA <= 60;
      if (built && !cooling('trendLost')) problem = { ...prefixed(problem, 'Χάνει το πλεονέκτημα που είχε χτίσει', 'Throws away the advantage built up'), key: 'trendLost' };
    }
    if (inp.cls === 'missed') {
      const lead = problem ?? better!;
      return done(prefixed(lead, 'Χαμένη νίκη', 'Missed win'), problem ? better : null);
    }
    return done(problem, better);
  }

  // good / best / ! / !!
  const reason: Fact | null = inp.reason && (inp.cls === 'brilliant' || inp.cls === 'great') ? { key: inp.cls, el: `${inp.reason.el}.`, en: `${inp.reason.en}.` } : null;
  if (mA !== null && mA < 0) return done(reason);
  if (mA !== null && mA > 0 && !m.after.isCheckmate()) {
    // checkmate on the horizon: stated once, and Ruru stays quiet while the move sequence continues
    const mate: Fact = { key: 'forcesMate', el: `Οδηγεί σε ματ σε ${mA}.`, en: `Forces mate in ${mA}.` };
    if (cooling('forcesMate')) {
      mem.last.set('forcesMate', k);
      return done(reason);
    }
    return done(reason ?? mate, reason ? mate : null);
  }
  const facts = moveFacts(m, 'played', o, vary);
  const event = facts.find((f) => !routine(f.key)) ?? null;
  const setup = event ? null : setupFact(m, povA, vary);
  const top = event ?? (setup && !cooling(setup.key) ? setup : null) ?? fresh(facts);
  // punishing the opponent's previous mistake: with the best reply, when it wins something specific
  // (checkmate, tactics, material) or the position is now clearly better - not via a simple recapture or retreat
  const wins = Boolean(top && ['mate', 'fork', 'discovered', 'pin', 'skewer', 'free', 'trapped', 'tacticalSac', 'gain', 'promoRun'].includes(top.key));
  if (inp.prev && (inp.prev.nag === 2 || inp.prev.nag === 4) && inp.cls !== 'good' && top?.key !== 'recapture' && (wins || povB >= 150) && povA >= povB - 75) {
    const punish = theirs ? { el: 'Τιμωρεί το λάθος σου.', en: 'Punishes your mistake.' } : who ? { el: 'Τιμωρεί το λάθος του αντιπάλου σου.', en: "Punishes your opponent's mistake." } : { el: 'Τιμωρεί το λάθος του αντιπάλου.', en: "Punishes the opponent's mistake." };
    return done({ key: 'punish', ...punish }, top ?? reason);
  }
  if (reason) return done(reason, top && top.key !== 'free' && top.key !== 'gain' ? top : null);
  if (top) return done(top);
  // the thread of the game: steady rise in evaluation over the player's recent moves
  if (series.length >= 4) {
    const s = series.slice(-4);
    const steady = s.every((v, i) => !i || v >= s[i - 1] - 15);
    const rise = s[3] - s[0];
    if (steady && rise >= 70 && s[3] < 1000) {
      if (s[0] < 100 && s[3] >= 120 && !cooling('trendBuild')) {
        const forms: Array<[string, string]> = [
          ['Χτίζει σταδιακά πλεονέκτημα.', 'Builds up an advantage step by step.'],
          ['Το πλεονέκτημα μεγαλώνει κίνηση με κίνηση.', 'The advantage grows move by move.'],
        ];
        const [el, en] = forms[vary('trendBuild', forms.length)];
        return done({ key: 'trendBuild', el, en });
      }
      if (s[0] >= 150 && !cooling('trendPress')) {
        const forms: Array<[string, string]> = [
          ['Αυξάνει την πίεση.', 'Keeps increasing the pressure.'],
          ['Σφίγγει κι άλλο τη θέση.', 'Tightens the grip further.'],
        ];
        const [el, en] = forms[vary('trendPress', forms.length)];
        return done({ key: 'trendPress', el, en });
      }
    }
  }
  // quiet move with nothing new: no comment (the header already says "Best move" / "Good move")
  return done(null);
}

function parseSq(s: string): number {
  const f = s.charCodeAt(0) - 97;
  const r = s.charCodeAt(1) - 49;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? (r << 4) | f : -1;
}
