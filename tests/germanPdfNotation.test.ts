/** German piece notation in PDFs (contributed by R. L.): K, D, T, L, S -> K, Q, R, B, N before the parser. */
import { expect, it } from 'vitest';
import { germanPieceLetters, hasGermanPieceNotation } from '../src/core/booknotation.ts';
import { parseBook } from '../src/core/bookparse.ts';
import { normalizePdfNotation, type Paragraph } from '../src/server/books/pdf.ts';

const para = (text: string): Paragraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [{ text, main: true }], text });
const source = '1.e2-e4 e7-e5 2.Sg1-f3 Sb8-c6 3.Dd1-e2 Sg8-f6';

it('maps German queen and knight deterministically in PDF text', () => {
  const p = normalizePdfNotation([para(source)]);
  expect(p[0].text).toBe('1.e2-e4 e7-e5 2.Ng1-f3 Nb8-c6 3.Qd1-e2 Ng8-f6');
  // (the parser reads short algebraic notation; long notation "e2-e4" is not part of this change)
  const short = normalizePdfNotation([para('1.e4 e5 2.Sf3 Sc6 3.De2 Sf6')]);
  expect(short[0].text).toBe('1.e4 e5 2.Nf3 Nc6 3.Qe2 Nf6');
  const result = parseBook(short, { title: 'Synthetic', author: '' });
  expect(result.stats.moves).toBe(6);
  expect(result.stats.unplaced).toBe(0);
  expect(result.pgn).toContain('Qe2');
});

it('preserves styling and offsets when a piece letter is split across runs', () => {
  const p = para(source);
  const d = source.indexOf('D') + 1;
  p.runs = [
    { text: source.slice(0, d), main: true },
    { text: source.slice(d), main: false },
  ];
  p.lineStarts = [12, 25];
  const out = normalizePdfNotation([p])[0];
  expect(out.runs[0].text.endsWith('Q')).toBe(true);
  expect(out.runs[1].main).toBe(false);
  expect(out.runs.map((r) => r.text).join('')).toBe(out.text);
  expect(out.lineStarts).toEqual([12, 25]);
});

it('does not select German notation from isolated ambiguous letters or prose', () => {
  for (const text of ['Dame und Springer sind Figuren.', 'A reference to Dd4.', '1.Sf3 d5']) {
    expect(hasGermanPieceNotation(text)).toBe(false);
    expect(normalizePdfNotation([para(text)])[0].text).toBe(text);
  }
});

it('retains English book notation and rejects competing mixed conventions', () => {
  const text = '1.Nf3 Nf6 2.e4 e5 3.Bb5 Nc6 4.Qe2 Qe7 Rd1 Re8 Qd3 Qd7 Sf3 Dd4';
  expect(hasGermanPieceNotation(text)).toBe(false);
  expect(normalizePdfNotation([para(text)])[0].text).toBe(text);
});

it('keeps German prose intact and converts promotions only at move boundaries', () => {
  expect(germanPieceLetters('Die Dame und das System. 1.Sf3 Td8 Lb5 Dd4 e8=D')).toBe('Die Dame und das System. 1.Nf3 Rd8 Bb5 Qd4 e8=Q');
});
