/**
 * Descriptive notation (English chess books up to the 1970s): "P-K4", "Kt-KB3", "PxP", "BxKt", "Q-R5ch",
 * "R(Q1)-K1", "KR-Q1", "P-K8(Q)", "Castles". Files are named after the starting-position piece (QR = a, QKt = b,
 * QB = c, Q = d, K = e, KB = f, KKt = g, KR = h) and ranks count from the side to move's perspective (K4 = e4
 * for White, e5 for Black). Matches against legal moves by piece, destination square (for "-"), or captured
 * piece (for "x"); disambiguators ("KR", "QBP", "(Q1)") resolve ties.
 */
import { BISHOP, F_CAPTURE, F_CASTLE, F_EP, KING, KNIGHT, PAWN, Position, QUEEN, ROOK, WHITE, moveFrom, movePromo, moveTo, parseSquare, pieceType } from './chess.ts';

const SIDE = String.raw`(?:K|Q)`;
const KIND = String.raw`(?:R|Kt|N|B)`;
/** piece with disambiguator: K, Q, R, Kt, B, P, KR, QKt, KBP, QRP, BP... */
const PIECE = String.raw`(?:${SIDE}?${KIND}?P|${SIDE}${KIND}|${KIND}|K|Q)`;
/** square: K4, KB3, QKt5, B3 (QB3 or KB3) */
const SQUARE = String.raw`(?:${SIDE}${KIND}?|${KIND})[1-8]`;

/** A move in descriptive notation (for text search). */
export const DESC_SRC = String.raw`(?:${PIECE}(?:\(${SQUARE}\)|\/${SQUARE})?(?:-${SQUARE}|x${PIECE}(?:\(${SQUARE}\)|\/${SQUARE})?)(?:\s?e\.?p\.?)?(?:=?\((?:Q|R|B|Kt|N)\)|=(?:Q|R|B|Kt|N))?|Castles(?:\s?\(?(?:K|Q)R?\)?)?)`;

const FILE_OF: Record<string, number[]> = { QR: [0], QN: [1], QB: [2], Q: [3], K: [4], KB: [5], KN: [6], KR: [7], R: [0, 7], N: [1, 6], B: [2, 5] };
const TYPE: Record<string, number> = { K: KING, Q: QUEEN, R: ROOK, N: KNIGHT, B: BISHOP, P: PAWN };

/** "KB3" -> candidate files and rank (from the side to move's perspective). */
function square(s: string): { files: number[]; rank: number } | null {
  const m = /^([KQ]?[RNB]?)([1-8])$/.exec(s);
  if (!m || !m[1]) return null;
  const files = FILE_OF[m[1]];
  return files ? { files, rank: Number(m[2]) } : null;
}

/** "QBP" -> piece type and files (empty: any); "KR" -> kingside rook. */
function piece(s: string): { type: number; files: number[] } | null {
  if (s === 'K' || s === 'Q') return { type: TYPE[s], files: [] };
  if (s.endsWith('P')) {
    const q = s.slice(0, -1);
    return { type: PAWN, files: q ? (FILE_OF[q] ?? []) : [] };
  }
  const m = /^([KQ]?)([RNB])$/.exec(s);
  if (!m) return null;
  return { type: TYPE[m[2]], files: m[1] === 'K' ? [4, 5, 6, 7] : m[1] === 'Q' ? [0, 1, 2, 3] : [] };
}

/** Resolves the move in position `pos`; returns 0 if none matches or it is ambiguous. */
export function descriptiveMove(pos: Position, text: string): number {
  const t = text.replace(/\s+/g, '').replace(/Kt/g, 'N').replace(/[—–−]/g, '-').replace(/×/g, 'x').replace(/(?:ch|\+|†)+$/i, '').replace(/e\.?p\.?$/, '');
  const legal = pos.legalMoves();
  const castle = /^Castles(?:\(?([KQ])R?\)?)?$/i.exec(t);
  if (castle) {
    const cs = legal.filter((m) => m & F_CASTLE);
    const side = castle[1] ? cs.filter((m) => (moveTo(m) & 7) === (castle[1] === 'K' ? 6 : 2) || (castle[1] === 'K' ? (moveTo(m) & 7) > 4 : (moveTo(m) & 7) < 4)) : cs;
    return side.length === 1 ? side[0] : 0;
  }
  const m = /^([KQRNBP]+)(?:\(([KQRNB]*[1-8])\)|\/([KQRNB]*[1-8]))?([-x])([KQRNBP]*[1-8]?)(?:\(([KQRNB]*[1-8])\)|\/([KQRNB]*[1-8]))?(?:=?\(?([QRNB])\)?)?$/.exec(t);
  if (!m) return 0;
  const who = piece(m[1]);
  if (!who) return 0;
  const absRank = (r: number) => (pos.turn === WHITE ? r : 9 - r) - 1;
  const origin = m[2] ?? m[3];
  const capture = m[4] === 'x';
  const promo = m[8] ? TYPE[m[8]] : 0;
  const info = legal.map((mv) => {
    const from = moveFrom(mv);
    const to = moveTo(mv);
    const captured = mv & F_EP ? PAWN : pieceType(pos.board[to]);
    return { mv, from, to, type: pieceType(pos.board[from]), captured, promo: movePromo(mv) };
  });
  let cand = info.filter((x) => x.type === who.type && !(x.mv & F_CASTLE));
  if (origin) {
    // "R(Q1)", "N(5)", "R/Q1": origin square (or rank only)
    const o = square(origin) ?? (/^[1-8]$/.test(origin) ? { files: [0, 1, 2, 3, 4, 5, 6, 7], rank: Number(origin) } : null);
    if (o) cand = cand.filter((x) => o.files.includes(x.from & 7) && x.from >> 4 === absRank(o.rank));
  }
  if (capture) {
    const target = m[5] ? piece(m[5].replace(/\d$/, '')) : null;
    const at = m[6] ?? m[7];
    cand = cand.filter((x) => x.captured !== 0 && (!target || x.captured === target.type));
    if (at) {
      const sq = square(at);
      if (sq) cand = cand.filter((x) => sq.files.includes(x.to & 7) && x.to >> 4 === absRank(sq.rank));
    }
    // target disambiguator ("QBP", "KB"): only if any candidates remain
    if (target?.files.length) {
      const narrowed = cand.filter((x) => target.files.includes(x.to & 7));
      if (narrowed.length) cand = narrowed;
    }
  } else {
    const sq = square(m[5]);
    if (!sq) return 0;
    cand = cand.filter((x) => sq.files.includes(x.to & 7) && x.to >> 4 === absRank(sq.rank));
    // "-" indicates a quiet move; also accept a capture in case OCR misread "x"
    const quiet = cand.filter((x) => x.captured === 0);
    if (quiet.length) cand = quiet;
  }
  // piece disambiguator ("KR", "QBP", "BP"): only if any candidates remain
  if (who.files.length && cand.length > 1) {
    const narrowed = cand.filter((x) => who.files.includes(x.from & 7));
    if (narrowed.length) cand = narrowed;
  }
  if (promo) cand = cand.filter((x) => x.promo === promo);
  else if (cand.some((x) => x.promo)) cand = cand.filter((x) => !x.promo || x.promo === QUEEN);
  return cand.length === 1 ? cand[0].mv : 0;
}

/**
 * Normalizes OCR spaces and dashes in descriptive moves ("P - K 4", "Kt - K B 3", "Q x P", "P XP", "P--Q 4",
 * "K-BI") into compact "-" and "x" forms.
 */
export function squeezeDescriptive(s: string): string {
  const piece = String.raw`(?:[KQ]\s?(?:R|Kt|N|B)\s?P|[KQ]\s?(?:R|Kt|N|B)|(?:R|Kt|N|B)\s?P|K|Q|R|B|Kt|N|P)`;
  const sq = String.raw`(?:[KQ]\s?(?:R|Kt|N|B)?|R|Kt|N|B)\s?[1-8Il](?![A-Za-z0-9])`;
  const re = new RegExp(String.raw`(^|[\s(\[.…,;:])(${piece})\s?([-—–]{1,2}|x|X|×)\s?(${sq}|${piece}(?![a-z]))`, 'g');
  return s.replace(re, (_m, pre: string, a: string, op: string, b: string) => {
    const capture = /^[xX×]$/.test(op);
    const target = b.replace(/\s/g, '').replace(/[Il]$/, '1');
    return `${pre}${a.replace(/\s/g, '')}${capture ? 'x' : '-'}${target}`;
  });
}

/** files that OCR confuses in the start square of a move in long algebraic */
const FILE_LOOKS = ['ad', 'ac', 'ce', 'bh'];
const FILES = 'abcdefgh';

/**
 * Long algebraic notation ("1.d2–d4", "♘g1–f3", "c4xd5", "e4:d5", "e7–e8♕"): the start square tells which piece
 * moves, so the piece symbol is not needed (and OCR often loses or confuses it). `text`
 * is "g1-f3" (or "Ng1-f3": the letter is ignored), "c4xd5", "e7-e8Q". When no legal move leaves the start square for the target
 * (OCR misread a digit or a letter of the start square), the only legal move to the target from the
 * same file is accepted ("c8-c4" = c5–c4), or from the same rank with a similar-looking letter (`FILE_LOOKS`: "a5-h5" = ♕d5–h5), a capture
 * when it writes "x" and not when it writes a dash (not "f4xe5" = e4–e5). Not ♕e7–f6 for "f7-f6": in the variation where the pawn
 * left f7, the game's move does not play, and otherwise the variation pulled away the continuation of the game.
 */
export function longMove(pos: Position, text: string): number {
  const m = /^[KQRBN]?([a-h][1-8])([-x])([a-h][1-8])([QRBN])?$/.exec(text);
  if (!m) return 0;
  const from = parseSquare(m[1]);
  const to = parseSquare(m[3]);
  const promo = m[4] ? TYPE[m[4]] : 0;
  const pick = (c: number[]): number => {
    const p = promo ? c.filter((x) => movePromo(x) === promo) : c.some((x) => movePromo(x)) ? c.filter((x) => !movePromo(x) || movePromo(x) === QUEEN) : c;
    return p.length === 1 ? p[0] : 0;
  };
  const legal = pos.legalMoves().filter((x) => moveTo(x) === to);
  const exact = pick(legal.filter((x) => moveFrom(x) === from));
  if (exact) return exact;
  const takes = m[2] === 'x';
  const near = (sq: number) => (sq & 7) === (from & 7) || (sq >> 4 === from >> 4 && FILE_LOOKS.includes([FILES[sq & 7], FILES[from & 7]].sort().join('')));
  return pick(legal.filter((x) => near(moveFrom(x)) && Boolean(x & F_CAPTURE) === takes));
}
