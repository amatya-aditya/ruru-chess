import { describe, expect, it } from 'vitest';
import { choicesFor, pickSquare, recordAnswer, squarePool, strength } from '../src/core/coords.ts';

describe('Συντεταγμένες', () => {
  it('εύρος: γραμμές × στήλες', () => {
    expect(squarePool('abcdefgh', '12345678')).toHaveLength(64);
    expect(squarePool('ae', '18')).toEqual(['a1', 'a8', 'e1', 'e8']);
  });
  it('τυχαίο τετράγωνο: ποτέ το ίδιο με το προηγούμενο, εκτός αν είναι το μόνο', () => {
    const pool = squarePool('ab', '1');
    for (let i = 0; i < 20; i++) expect(pickSquare(pool, 'a1', null)).toBe('b1');
    expect(pickSquare(['c3'], 'c3', null)).toBe('c3');
  });
  it('«αδύναμα»: το άγνωστο τετράγωνο έρχεται πολύ πιο συχνά από το σίγουρο', () => {
    let stats = {};
    for (let i = 0; i < 20; i++) stats = recordAnswer(stats, 'a1', true, 500);
    expect(strength(stats['a1' as keyof typeof stats])).toBeGreaterThan(0.9);
    let weak = 0;
    for (let i = 0; i < 1000; i++) if (pickSquare(['a1', 'h8'], null, stats) === 'h8') weak++;
    expect(weak).toBeGreaterThan(800);
  });
  it('λάθος απάντηση: προσπάθεια χωρίς σωστή ή χρόνο', () => {
    expect(recordAnswer({}, 'e4', false, 900)).toEqual({ e4: { a: 1, c: 0, ms: 0 } });
    expect(strength({ a: 3, c: 0, ms: 0 })).toBe(0);
  });
  it('επιλογές: η σωστή μέσα, διαφορετικές, όχι περισσότερες από το εύρος', () => {
    const pool = squarePool('abcdefgh', '12345678');
    const c = choicesFor('e4', pool, 4);
    expect(c).toHaveLength(4);
    expect(new Set(c).size).toBe(4);
    expect(c).toContain('e4');
    expect(choicesFor('a1', ['a1', 'a2'], 6).sort()).toEqual(['a1', 'a2']);
  });
});
