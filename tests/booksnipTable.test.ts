import { describe, expect, it } from 'vitest';
import type { BookParagraph } from '../src/core/bookparse.ts';
import { writeGame } from '../src/core/pgn.ts';
import { normalizeMoveTable, resolveStartParse } from '../src/server/books/snip.ts';

const para = (text: string): BookParagraph => ({
  page: 1,
  indent: 0,
  heading: false,
  caption: false,
  text,
  runs: [{ text, main: true }],
});

describe('normalizeMoveTable & Lichess/Chess.com screen snip fallback', () => {
  it('parses a 2-column Lichess move list with figurines and missing move numbers', () => {
    const lines = [
      'e4 e6',
      '\uE001f3 a6',
      '3 d3 b5',
      '4 \uE000e2 \uE000b7',
      '0-0 \uE001f6',
      '6 a3 d5',
      '7 \uE001bd2 c5',
      '8 exd5 exd5',
      '9 b3 \uE000e7',
      '10 \uE000b2 \uE001bd7',
      'c4 d4',
      'cxb5 axb5',
      '13 a4 b4',
      '14 \uE001c4',
      '1-0',
      'Black left the game',
    ];
    const parsed = resolveStartParse(lines.map(para), null, { title: 'Lichess', author: '' });
    expect(parsed.score.plies).toBe(27);
    expect(parsed.res.games).toHaveLength(1);
    const pgn = writeGame(parsed.res.games[0]);
    expect(pgn).toContain('1. e4 e6 2. Nf3 a6 3. d3 b5 4. Be2 Bb7 5. O-O Nf6');
    expect(pgn).toContain('14. Nc4 1-0');
  });

  it('strips clock times and eval numbers from move-table rows', () => {
    const lines = ['1 e4 0:59 +0.3 e5 0:58', '2 Nf3 0:57 Nc6 0:55', '3 Bb5 0:54 a6 0:52'];
    const parsed = resolveStartParse(lines.map(para), null, { title: 'Clock', author: '' });
    expect(parsed.score.plies).toBe(6);
    expect(writeGame(parsed.res.games[0])).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  });

  it('parses mid-game move-table rows from the current board position', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const lines = ['3 Bb5 a6', '4 Ba4 Nf6'];
    const parsed = resolveStartParse(lines.map(para), null, {
      title: 'Midgame',
      author: '',
      startFen: fen,
      startMode: 'auto',
    });
    expect(parsed.usedBoard).toBe(true);
    expect(parsed.score.plies).toBe(4);
    expect(writeGame(parsed.res.games[0])).toContain('3. Bb5 a6 4. Ba4 Nf6');
  });

  it('handles OCR castling variants (O-0, 0-O, unicode dash, spaces around dash)', () => {
    const lines = ['1 e4 e6', '2 Nf3 a6', '3 d3 b5', '4 Be2 Bb7', '5 O-0 Nf6', '6 a3 d5'];
    const parsed = resolveStartParse(lines.map(para), null, { title: 'Castle', author: '' });
    expect(parsed.score.plies).toBe(12);
    expect(writeGame(parsed.res.games[0])).toContain('5. O-O Nf6 6. a3 d5');

    const lines2 = ['1 e4 e6', '2 Nf3 a6', '3 d3 b5', '4 Be2 Bb7', '5 0 - O Nf6', '6 a3 d5'];
    const parsed2 = resolveStartParse(lines2.map(para), null, { title: 'Castle2', author: '' });
    expect(parsed2.score.plies).toBe(12);
    expect(writeGame(parsed2.res.games[0])).toContain('5. O-O Nf6 6. a3 d5');
  });

  it('returns null for ordinary prose', () => {
    expect(normalizeMoveTable([para('White stands slightly better here.'), para('Black should castle soon.')])).toBeNull();
  });

  it('parses short dotless book snips with prose comments and Black ellipsis moves (two-column book layout)', () => {
    const comment = (text: string): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      text,
      runs: [{ text, main: false }],
    });
    const paras: BookParagraph[] = [
      para('1 d4 e6'),
      para('2 Nf3 f5'),
      para('3 c4 Nf6'),
      para('4 Bg5 Be7'),
      para('5 Nc3 0-0'),
      para('6 e3 b6 7 Bd3 Bb7'),
      para('8 0-0 Qe8'),
      comment('Black plans 9 ... Qh5 followed by 10 ... Ng4.'),
      para('9 Qe2!'),
      comment('The idea is to prevent 9 ... Qh5 because of 10 e4.'),
      para('9 … Ne4'),
      para('10 Bxe7 Nxc3'),
      para('11 bxc3 Qxe7'),
    ];
    const parsed = resolveStartParse(paras, null, { title: 'BookSnip', author: '' });
    expect(parsed.res.games).toHaveLength(1);
    const flat = writeGame(parsed.res.games[0]).replace(/\s+/g, ' ');
    expect(flat).toContain('1. d4 e6 2. Nf3 f5 3. c4 Nf6 4. Bg5 Be7 5. Nc3 O-O 6. e3 b6 7. Bd3 Bb7 8. O-O Qe8');
    expect(flat).toContain('9. Qe2 $1');
    expect(flat).toContain('9... Ne4 10. Bxe7 Nxc3 11. bxc3 Qxe7');
  });
});
