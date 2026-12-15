/**
 * Quick board play, without an engine: which piece a click on the destination square means ("one-click
 * move") and where a piece can go as a premove while the opponent is still thinking.
 */
import { BISHOP, BLACK_BIT, F_CAPTURE, KING, KNIGHT, PAWN, ROOK, moveFrom, type Position } from '../../core/chess.ts';

/** The queued premove waiting for our turn (promotion always to queen). */
export interface Premove {
  from: number;
  to: number;
}

/** Piece value rank by type: pawn, knight = bishop, rook, queen, king. */
const TIER = [9, 0, 1, 1, 2, 3, 4];

/**
 * One-click move: where the move to the clicked square starts from. For captures it picks the cheapest
 * piece (e.g. exd5 before Nxd5); for quiet moves it does not guess (f3 could be f2-f3 or Nf3). One
 * square = played; multiple = tie (Nbd2 / Nfd2, knight / bishop) and the user chooses.
 */
export function oneClickFroms(cands: number[], board: ArrayLike<number>): number[] {
  const froms = [...new Set(cands.map(moveFrom))];
  if (froms.length < 2 || !cands.some((m) => m & F_CAPTURE)) return froms;
  const tier = (sq: number) => TIER[board[sq] & 7];
  const best = Math.min(...froms.map(tier));
  return froms.filter((sq) => tier(sq) === best);
}

const KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
const KING_D = [1, -1, 16, -16, 17, 15, -17, -15];
const BISHOP_D = [17, 15, -17, -15];
const ROOK_D = [1, -1, 16, -16];

/**
 * Where the piece on `from` can go as a premove. The opponent moves first, so their pieces may
 * leave (rays pass through them) and ours may be captured (recapture on a square currently occupied
 * by our piece); nothing passes behind our own piece, though. Legality is checked against the position
 * once our turn arrives.
 */
export function premoveTargets(pos: Position, from: number): Set<number> {
  const b = pos.board;
  const p = b[from];
  const out = new Set<number>();
  if (!p) return out;
  const black = (p & BLACK_BIT) !== 0;
  const own = (sq: number) => b[sq] !== 0 && ((b[sq] & BLACK_BIT) !== 0) === black;
  const add = (sq: number) => {
    if (!(sq & 0x88)) out.add(sq);
  };
  const type = p & 7;
  if (type === PAWN) {
    const up = black ? -16 : 16;
    const one = from + up;
    if (!(one & 0x88) && !own(one)) {
      out.add(one);
      if (from >> 4 === (black ? 6 : 1) && !own(one + up)) out.add(one + up);
    }
    add(one - 1);
    add(one + 1);
  } else if (type === KNIGHT || type === KING) {
    for (const d of type === KNIGHT ? KNIGHT_D : KING_D) add(from + d);
    if (type === KING) {
      // castling while the right exists: standard on g1/c1, Chess960 "onto the rook"
      for (const right of black ? [2, 3] : [0, 1]) {
        if (pos.castling & (1 << right)) out.add(pos.chess960 ? pos.castleRook[right] : from + (right % 2 === 0 ? 2 : -2));
      }
    }
  } else {
    for (const d of type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : KING_D) {
      for (let sq = from + d; !(sq & 0x88); sq += d) {
        out.add(sq);
        if (own(sq)) break;
      }
    }
  }
  return out;
}
