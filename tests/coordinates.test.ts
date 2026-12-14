import { describe, expect, it } from 'vitest';
import { randomSquare } from '../src/core/chess.ts';

describe('Συντεταγμένες: τυχαίο τετράγωνο', () => {
  it('όλα τα 64 τετράγωνα (0x88), από a1 ως h8', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 64; i++) seen.add(randomSquare(-1, () => i / 64));
    expect(seen.size).toBe(64);
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBe(0x77);
    for (const sq of seen) expect(sq & 0x88).toBe(0);
  });
  it('ποτέ το ίδιο με το προηγούμενο', () => {
    const seq = [0, 0, 0.5];
    let k = 0;
    expect(randomSquare(0, () => seq[k++])).toBe(randomSquare(-1, () => 0.5));
  });
});
