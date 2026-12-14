import { describe, expect, it } from 'vitest';
import { BLACK_BIT, KING, PAWN, QUEEN } from '../src/core/chess.ts';
import { memoryPosition, scoreRecall, squaresFen } from '../src/core/memory.ts';

describe('memory trainer', () => {
  it('θέση: δύο βασιλιάδες, n κομμάτια, πιόνια όχι στην 1η / 8η', () => {
    for (let i = 0; i < 200; i++) {
      const n = 2 + (i % 15);
      const pos = memoryPosition(n);
      expect(pos.size).toBe(n);
      const pieces = [...pos.values()];
      expect(pieces.filter((p) => p === KING)).toHaveLength(1);
      expect(pieces.filter((p) => p === (KING | BLACK_BIT))).toHaveLength(1);
      for (const [sq, p] of pos) if ((p & 7) === PAWN) expect(sq >> 4).not.toBeOneOf([0, 7]);
    }
  });

  it('FEN της θέσης', () => {
    expect(squaresFen(new Map([[0x04, KING], [0x74, KING | BLACK_BIT], [0x33, QUEEN]]))).toBe('4k3/8/8/8/3Q4/8/8/4K3 w - - 0 1');
  });

  it('σκορ: σωστά στη θέση τους, λάθος ό,τι λείπει, διαφέρει ή περισσεύει', () => {
    const target = new Map([[0x04, KING], [0x74, KING | BLACK_BIT], [0x33, QUEEN]]);
    const placed = new Map([[0x04, KING], [0x74, KING], [0x00, PAWN]]);
    const r = scoreRecall(target, placed);
    expect(r.correct).toBe(1);
    expect(r.right).toEqual([0x04]);
    expect(r.wrong.sort((a, b) => a - b)).toEqual([0x00, 0x33, 0x74]);
  });
});
