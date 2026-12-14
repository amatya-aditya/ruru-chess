/**
 * Εκπαιδευτής «Μνήμη»: μια τυχαία θέση με `n` κομμάτια (πάντα οι δύο βασιλιάδες, πιόνια όχι στην 1η / 8η γραμμή),
 * που την απομνημονεύεις και μετά την ξαναστήνεις. Σκακιέρα ως 128 θέσεις (0x88), κομμάτια όπως στο core/chess.ts.
 */
import { BISHOP, BLACK_BIT, KING, KNIGHT, PAWN, QUEEN, ROOK } from './chess.ts';

export type Squares = Map<number, number>;

/** πιόνια πιο συχνά, βασίλισσα σπάνια */
const ROLES = [PAWN, PAWN, PAWN, PAWN, KNIGHT, KNIGHT, BISHOP, BISHOP, ROOK, ROOK, QUEEN];

export function memoryPosition(n: number, rand = Math.random): Squares {
  const out: Squares = new Map();
  const place = (piece: number) => {
    const pawn = (piece & 7) === PAWN;
    const free: number[] = [];
    for (let r = pawn ? 1 : 0; r < (pawn ? 7 : 8); r++) for (let f = 0; f < 8; f++) if (!out.has(r * 16 + f)) free.push(r * 16 + f);
    if (free.length) out.set(free[Math.floor(rand() * free.length)], piece);
  };
  if (n >= 1) place(KING);
  if (n >= 2) place(KING | BLACK_BIT);
  for (let i = 2; i < n; i++) place(ROLES[Math.floor(rand() * ROLES.length)] | (rand() < 0.5 ? 0 : BLACK_BIT));
  return out;
}

/** Πλήρες FEN μόνο για εμφάνιση (σειρά / ροκέ δεν έχουν σημασία). */
export function squaresFen(sq: Squares): string {
  let s = '';
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = sq.get(r * 16 + f);
      if (!p) {
        empty++;
        continue;
      }
      if (empty) s += empty;
      empty = 0;
      s += ' PNBRQK  pnbrqk'[p];
    }
    if (empty) s += empty;
    if (r) s += '/';
  }
  return `${s} w - - 0 1`;
}

/** Σωστά: τα κομμάτια του στόχου στη θέση τους. Λάθος: ό,τι λείπει, είναι άλλο ή περισσεύει. */
export function scoreRecall(target: Squares, placed: Squares): { correct: number; right: number[]; wrong: number[] } {
  const right: number[] = [];
  const wrong = new Set<number>();
  for (const [sq, p] of target) {
    if (placed.get(sq) === p) right.push(sq);
    else wrong.add(sq);
  }
  for (const [sq, p] of placed) if (target.get(sq) !== p) wrong.add(sq);
  return { correct: right.length, right, wrong: [...wrong] };
}
