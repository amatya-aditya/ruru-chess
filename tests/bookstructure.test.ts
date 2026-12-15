/**
 * Test: structure of an opening book using synthetic data (no real book pages): superscripts,
 * line-end hyphens, multi-line game headers, two-line titles, sections without moves, move
 * numbers split by font changes, variations after ":".
 */
import { describe, expect, it } from 'vitest';
import { annotateDiagrams, type Item } from '../src/server/books/diagrams.ts';
import { pageLines, toParagraphs } from '../src/server/books/pdf.ts';
import { gameHeadOf, parseBook, tokenize, type BookParagraph } from '../src/core/bookparse.ts';

const item = (str: string, x: number, y: number, w: number, size = 10) => ({ str, x, y, w, size, font: 'f1' });
const para = (text: string, main = false, page = 1): BookParagraph => ({ page, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
const heading = (text: string): BookParagraph => ({ ...para(text), heading: true });
const line = (y: number, text: string, x = 50, page = 1) => ({ page, x, y, size: 10, segs: [{ text, font: 'f1', x, end: x + text.length * 5 }] });

describe('γραμμές και παράγραφοι', () => {
  it('εκθέτες («2nd») μένουν στη γραμμή τους', () => {
    const items = [item('on the 2', 50, 500, 60, 16), item('nd', 111, 506, 8, 8), item(', 3', 120, 500, 14, 16), item('rd', 135, 506, 8, 8), item(' move', 144, 500, 40, 16)];
    const lines = pageLines(items as never, 1);
    expect(lines.length).toBe(1);
    expect(lines[0].segs.map((s) => s.text).join('')).toBe('on the 2nd, 3rd move');
  });

  it('παύλα στο τέλος γραμμής: συλλαβισμός, όνομα, ροκέ, τετράγωνο', () => {
    const text = (a: string, b: string) => toParagraphs([line(600, a), line(588, b)] as never, {})[0].text;
    expect(text('a very inter-', 'esting move')).toBe('a very interesting move');
    expect(text('the game Vasiukov-', 'Gheorghiu was')).toBe('the game Vasiukov-Gheorghiu was');
    expect(text('and 10.0-', '0+– wins')).toBe('and 10.0-0+– wins');
    expect(text('the d-', 'pawn is weak')).toBe('the d-pawn is weak');
    expect(text('the f1-', 'bishop')).toBe('the f1-bishop');
  });

  it('κίνηση κομμένη στην αλλαγή γραμμής: χωρίς κενό, μόνο όταν είναι κίνηση', () => {
    const text = (a: string, b: string) => toParagraphs([line(600, a), line(588, b)] as never, {})[0].text;
    expect(text('27.g4 Rd3 28.R', 'e4 Rd5 29.a4')).toBe('27.g4 Rd3 28.Re4 Rd5 29.a4');
    expect(text('11.Kh3 Rh8 12.Kg', '2 Rh7')).toBe('11.Kh3 Rh8 12.Kg2 Rh7');
    expect(text('18.Kb1 dxe3 19.Rxd7 B', 'e4+ 20.Ka1')).toBe('18.Kb1 dxe3 19.Rxd7 Be4+ 20.Ka1');
    expect(text('23.Ne4 Qxc6 24.Qx', 'c6 bxc6')).toBe('23.Ne4 Qxc6 24.Qxc6 bxc6');
    expect(text('23.Rxf4 Qxf4 24.gxf', '4 Nf5-+')).toBe('23.Rxf4 Qxf4 24.gxf4 Nf5-+');
    expect(text('27.g4 Bd3+ 28.Kc1 a', '6-+ White is')).toBe('27.g4 Bd3+ 28.Kc1 a6-+ White is');
    expect(text('27...Rxc4+ 28.Kd1 f', 'xg6 29.Rxg5')).toBe('27...Rxc4+ 28.Kd1 fxg6 29.Rxg5');
    // piece symbols from image: even without a preceding number or move
    expect(text('27.g4 \uE0C1d3 28.\uE0C1', 'e4 \uE0C1d5')).toBe('27.g4 \uE0C1d3 28.\uE0C1e4 \uE0C1d5');
    expect(text('the knight goes \uE0A0', 'f3 and wins')).toBe('the knight goes \uE0A0f3 and wins');
    // prose and full moves: space
    expect(text('this is plan B', 'e4 is the move')).toBe('this is plan B e4 is the move');
    expect(text('a b c d e f g h', '1-37 White to move')).toBe('a b c d e f g h 1-37 White to move');
    expect(text('the only way to draw a', '1.Kg5 Kg7')).toBe('the only way to draw a 1.Kg5 Kg7');
    expect(text('11.Kh3 Rh8 12.Kg2', 'Rh7 13.Ng6')).toBe('11.Kh3 Rh8 12.Kg2 Rh7 13.Ng6');
    expect(text('and then 12.', 'Kg2 Rh7')).toBe('and then 12. Kg2 Rh7');
  });

  it('κίνηση κομμένη στην αλλαγή γραμμής σε στήλη με αραιωμένες γραμμές: η παράγραφος συνεχίζει', () => {
    // (step 21 with size 10: above the paragraph threshold, 15.5)
    const texts = (a: string, b: string, gap = 21) => toParagraphs([line(600, a), line(600 - gap, b)] as never, {}).map((p) => p.text);
    expect(texts('17...Rab8 18.Na4 Qb4 19.gxf5 Qxa4 20.hxg', '6 Qxa2 This happened')).toEqual(['17...Rab8 18.Na4 Qb4 19.gxf5 Qxa4 20.hxg6 Qxa2 This happened']);
    expect(texts('27.g4 Rd3 28.R', 'e4 Rd5 29.a4')).toEqual(['27.g4 Rd3 28.Re4 Rd5 29.a4']);
    // full move or prose at line end, or gap too large: two paragraphs
    expect(texts('19.gxf5 Qxa4 20.hxg6', 'Qxa2 This happened')).toEqual(['19.gxf5 Qxa4 20.hxg6', 'Qxa2 This happened']);
    expect(texts('this is plan B', 'e4 is the move')).toEqual(['this is plan B', 'e4 is the move']);
    expect(texts('19.gxf5 Qxa4 20.hxg', '6 Qxa2 This happened', 40)).toEqual(['19.gxf5 Qxa4 20.hxg', '6 Qxa2 This happened']);
  });

  it('κίνηση κομμένη στην αλλαγή γραμμής εκεί όπου αλλάζει το πάχος: όλη με τη συνέχειά της', () => {
    const fontLine = (y: number, text: string, font: string) => ({ page: 1, x: 50, y, size: 10, segs: [{ text, font, x: 50, end: 50 + text.length * 5 }] });
    const [p] = toParagraphs([fontLine(600, '14.Bf1 Bxf1 15.R', 'f1'), fontLine(588, 'xf1 c4 and wins', 'f2')] as never, { f1: 'prose', f2: 'main' });
    expect(p.text).toBe('14.Bf1 Bxf1 15.Rxf1 c4 and wins');
    expect(p.runs.map((r) => [r.text, r.main])).toEqual([
      ['14.Bf1 Bxf1 ', false],
      ['15.Rxf1 c4 and wins', true],
    ]);
    const moves = tokenize(p.runs).flatMap((t) => (t.k === 'move' ? [`${t.num ?? ''}${t.san}`] : []));
    expect(moves).toEqual(['14Bf1', 'Bxf1', '15Rxf1', 'c4']);
  });

  it('συνέχεια παραγράφου στην επόμενη σελίδα: με την εσοχή της τελευταίας γραμμής', () => {
    const lines = [line(600, 'B) 11.cxd4 with an', 64), line(588, 'edge for White in the game', 50), { ...line(700, 'Zelcic-Krnic and more', 50), page: 2 }];
    const paras = toParagraphs(lines as never, {});
    expect(paras.length).toBe(1);
    expect(paras[0].lineStarts?.length).toBe(2);
  });
});

describe('δομή του βιβλίου', () => {
  it('αριθμός κίνησης χωρισμένος στα δύο: «19.Nc3 Nf6 2 0.Nc2» = 20.Nc2', () => {
    const moves = (text: string) => tokenize([{ text, main: true }]).flatMap((t) => (t.k === 'move' ? [`${t.num ?? ''}${t.black ? '...' : ''}${t.san}`] : []));
    expect(moves('19.Nc3 Nf6 2 0.Nc2 b4 21.Nb1')).toEqual(['19Nc3', 'Nf6', '20Nc2', 'b4', '21Nb1']);
    expect(moves('20.Nc2 2 0...b4 21.Nb1')).toEqual(['20Nc2', '20...b4', '21Nb1']);
    // όχι ο αριθμός που περιμένουμε, ή όχι αμέσως μετά από κίνηση: τα ψηφία μένουν κείμενο
    expect(moves('19.Nc3 Nf6 1 0.Nc2')).toEqual(['19Nc3', 'Nf6', '0Nc2']);
    expect(moves('see page 2 0.Nc2')).toEqual(['0Nc2']);
    expect(moves('Nf6 2 0.Nc2')).toEqual(['Nf6', '0Nc2']);
  });


  it('αριθμός κίνησης κομμένος από αλλαγή γραμματοσειράς: «reaction 1» + «2.d4!» = 12.d4', () => {
    const moves = tokenize([
      { text: 'the typical reaction 1', main: false },
      { text: '2.d4! e5', main: true },
    ]).filter((t) => t.k === 'move');
    expect(moves.map((t) => (t.k === 'move' ? `${t.num}:${t.san}` : ''))).toEqual(['12:d4', 'null:e5']);
  });

  it('κεφαλίδα παρτίδας σε γραμμές: παίκτες, Elo, τόπος, χρονιά', () => {
    const text = 'Martin Dupont 1580 Lucas Bernard 1878 Saint-Lô jr 2006 1.e4 c5';
    const p: BookParagraph = { ...para(text), lineStarts: [19, 38, 55] };
    expect(gameHeadOf(p)).toEqual({ white: 'Martin Dupont', black: 'Lucas Bernard', whiteElo: '1580', blackElo: '1878', site: 'Saint-Lô jr', year: '2006', end: 55 });
    // prose on the first line: not a header
    expect(gameHeadOf({ ...para('This is a game that was played in 2006 1.e4'), lineStarts: [10, 30] })).toBeNull();
    const res = parseBook([heading('Game 4'), { ...para(text, true), lineStarts: [19, 38, 55] }], { title: 'T', author: '' });
    const h = res.games[0].headers;
    expect([h.White, h.Black, h.Site, h.Date, h.WhiteElo]).toEqual(['Dupont, Martin', 'Bernard, Lucas', 'Saint-Lô jr', '2006.??.??', '1580']);
  });

  it('τίτλος σε δύο γραμμές και ενότητες χωρίς κινήσεις: όχι κενές παρτίδες', () => {
    const res = parseBook(
      [
        heading('Chapter 4'),
        heading('Opening study:'),
        heading('The Closed Sicilian'),
        para('1.e4 c5 2.Nc3', true),
        para('The Sicilian is popular.'),
        heading('II. Black develops the dark-squared bishop and builds'),
        heading('a flexible central pawn chain'),
        para('In this system the bishop goes to c4.'),
        heading('A. Black plays Nf6'),
        para('1.e4 c5 2.Nc3 Nc6 3.f4', true),
      ],
      { title: 'T', author: '' },
    );
    expect(res.games.map((g) => g.headers.White)).toEqual(['4. Opening study: The Closed Sicilian', '4. Opening study: The Closed Sicilian']);
    expect(res.games[1].headers.Black).toBe('A. Black plays Nf6');
    // section II (text only) right after the chapter introduction: the end of the introduction, with its title on
    // one line (not inside section A.'s game)
    let end = res.games[0].root;
    while (end.children[0]) end = end.children[0];
    expect(end.comment).toBe('The Sicilian is popular. II. Black develops the dark-squared bishop and builds a flexible central pawn chain: In this system the bishop goes to c4.');
    expect(res.games[1].root.comment).toBe('');
  });

  it('κίνηση που παρουσιάζεται μετά από «:» είναι βαριάντα, και ας είναι μακριά από τη γραμμή', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5', true),
        para('Also possible is 3...Nf6 4.Ng5 d5 5.exd5 Na5 6.Bb5+ c6. But White had a better try in the main line: 3.Bb5!.'),
      ],
      { title: 'T', author: '' },
    );
    const pgn = res.pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('3. Bb5 $1)');
  });

  it('«♗xe6» δεν μπαίνει ως «♗e6» όταν στο e6 δεν υπάρχει κομμάτι', () => {
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bc4', true), para('3...Bxe6 4.d4')], { title: 'T', author: '' });
    expect(res.pgn).not.toContain('Be6');
  });
});

describe('κεφάλαια με παρτίδες «GAME N» στη μέση', () => {
  const sans = (g: { root: { children: unknown[] } }): string[] => {
    const out: string[] = [];
    const walk = (n: { san?: string; children: unknown[] }) => {
      if (n.san) out.push(n.san);
      for (const c of n.children) walk(c as never);
    };
    walk(g.root as never);
    return out;
  };

  it('το «Conclusion» του κεφαλαίου τελειώνει στο «GAME 1»: η παρτίδα έχει κινήσεις, όχι μόνο σχόλιο', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 c5 2.Nf3 d6', true), para('Conclusion'), para('White has a pleasant game.'), para('GAME 1'), { ...para('Alpha Beta – Gamma Delta'), indent: 180 }, { ...para('Somewhere 2020'), indent: 200 }, para('1.d4 d5 2.c4 e6 3.Nc3 Nf6', true)],
      { title: 'T', author: '' },
    );
    const game = res.games.find((g) => /Beta/.test(g.headers.White ?? ''))!;
    expect(sans(game)).toContain('c4');
  });

  it('ευρετήριο βαριαντών με αριθμούς σελίδων: όχι κινήσεις', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 c6 2.d4 d5 3.exd5 cxd5 4.c4 Nf6 5.Nc3 Nc6', true), para('A) 6.Nf3 Bg4 12'), para('B) 6.Bg5 dxc4 21'), para('A) 6.Nf3 Bg4', true), para('7.cxd5 Nxd5', true)],
      { title: 'T', author: '' },
    );
    const all = res.games.flatMap((g) => sans(g));
    expect(all).toContain('cxd5');
    expect(all).not.toContain('Bg5');
  });

  it('η ενότητα «B)» μετά από την παρτίδα συνεχίζει το κεφάλαιο, όχι την παρτίδα (εκεί ο ♘ είναι ήδη στο f3)', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 c6 2.d4 d5 3.exd5 cxd5 4.c4 Nf6 5.Nc3 Nc6', true),
        para('A) 6.Nf3 Bg4', true),
        para('7.cxd5 Nxd5', true),
        para('GAME 1'),
        heading('Alpha Beta – Gamma Delta'),
        para('1.c4 c5 2.Nf3 Nc6 3.e3 Nf6 4.d4 cxd4 5.exd4 d5 6.Nc3', true),
        para('Here we are.'),
        para('6...Bg4 7.cxd5 Nxd5', true),
        para('B) 6.Bg5 dxc4', true),
        para('7.d5 Ne5', true),
        para('Just protecting the pawn with 7.Nf3 is possible too.'),
      ],
      { title: 'T', author: '' },
    );
    expect(res.warnings).toEqual([]);
    const chapter = res.games.findIndex((g) => sans(g).includes('Bg5'));
    const game = res.games.findIndex((g) => /Beta/.test(g.headers.White ?? ''));
    expect(chapter).toBeGreaterThanOrEqual(0);
    expect(chapter).toBeLessThan(game);
    expect(sans(res.games[game])).not.toContain('Bg5');
  });

  it('ξεχωρίζει παρτίδες «♖ GAME ONE ♜»..«♖ GAME SIXTY ♜» με αρχικά και σωματίδια (π.χ. J. R. Capablanca – T. von Scheve)', () => {
    const res = parseBook(
      [
        para('♖ GAME ONE ♜'),
        heading('Rook on the Seventh Rank'),
        para('J. R. Capablanca – S. Tartakover'),
        para('New York 1924, DUTCH DEFENSE'),
        para('Intro paragraph 1.'),
        para('Intro paragraph 2.'),
        para('Intro paragraph 3.'),
        para('Intro paragraph 4.'),
        para('Intro paragraph 5.'),
        para('1 d4 e6 2 Nf3 f5', true),
        para('♖ GAME FIFTEEN ♜'),
        heading('The King Side Attack'),
        para('S. Tarrasch – T. von Scheve'),
        para('Leipzig 1894, QUEEN’S GAMBIT DECLINED'),
        para('1 d4 d5 2 c4 e6', true),
        para('♖ GAME SIXTY ♜'),
        heading('Lured into Zugzwang'),
        para('F.J. Marshall – J.R. Capablanca'),
        para('New York 1918, QUEEN’S GAMBIT DECLINED'),
        para('1 d4 d5 2 c4 e6', true),
      ],
      { title: 'Classic Games', author: '' },
    );
    expect(res.games).toHaveLength(3);
    expect(res.games[0].headers).toMatchObject({ White: 'Capablanca, J. R.', Black: 'Tartakover, S.', Site: 'New York', Date: '1924.??.??', Event: '1. Rook on the Seventh Rank' });
    expect(res.games[1].headers).toMatchObject({ White: 'Tarrasch, S.', Black: 'von Scheve, T.', Site: 'Leipzig', Date: '1894.??.??', Event: '15. The King Side Attack' });
    expect(res.games[2].headers).toMatchObject({ White: 'Marshall, F.J.', Black: 'Capablanca, J.R.', Site: 'New York', Date: '1918.??.??', Event: '60. Lured into Zugzwang' });
  });

  it('splits annotated collection games («Game: ‘...’», «HISTORICAL PARALLEL», stacked players without dash)', () => {
    const res = parseBook(
      [
        heading('10. Attacking the king'),
        para('Game: ‘Kingside attack’'),
        para('Intro to the first game.'),
        para('Stockfish 8'),
        para('AlphaZero'),
        para('London 2018'),
        para('1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 1/2-1/2', true),
        para('Game: ‘Central breakthrough’'),
        para('Intro to the second game.'),
        { ...para('AlphaZero Stockfish 8 London 2018'), lineStarts: [10, 22], text: 'AlphaZero Stockfish 8 London 2018', runs: [{ text: 'AlphaZero Stockfish 8 London 2018', main: false }] },
        para('1. Nf3 Nf6 2. c4 e6 3. Nc3 d5 1-0', true),
        para('HISTORICAL PARALLEL'),
        para('In 1992 Shirov introduced 7.g4.'),
        para('Alexei Shirov'),
        para('Throstur Thorhallsson'),
        para('Reykjavik 1992 (5)'),
        para('1. d4 d5 2. c4 c6 3. Nc3 Nf6 1-0', true),
      ],
      { title: 'Annotated Collection', author: '' },
    );
    expect(res.games).toHaveLength(3);
    expect(res.games[0].headers).toMatchObject({ Event: 'Kingside attack', White: 'Stockfish 8', Black: 'AlphaZero', Site: 'London', Date: '2018.??.??' });
    expect(res.games[1].headers).toMatchObject({ Event: 'Central breakthrough', White: 'AlphaZero', Black: 'Stockfish 8', Site: 'London', Date: '2018.??.??' });
    expect(res.games[2].headers).toMatchObject({ White: 'Shirov, Alexei', Black: 'Thorhallsson, Throstur', Site: 'Reykjavik', Date: '1992.??.??', Round: '5' });
  });

  it('διαβάζει κεφαλίδες consultation/simultaneous με «vs.» σε ξεχωριστή γραμμή', () => {
    const res = parseBook(
      [
        para('♖ GAME TWENTY-SEVEN ♜'),
        heading('Prophetic Strategy'),
        para('S. Tarrasch, A. Schottlander, C. von Bardeleben, T.'),
        para('von Scheve'),
        para('vs.'),
        para('J. Mieses, W. Paulsen, F. Riemann, H. von'),
        para('Gottschall'),
        para('Leipzig 1888, SLAV DEFENSE'),
        para('Intro text.'),
        para('1 d4 d5 2 c4 c6', true),
        para('♖ GAME THIRTY-SEVEN ♜'),
        heading('The Power of Position Play'),
        para('J.R. Capablanca (Simultaneous)'),
        para('vs.'),
        para('T. Germann, D. Miller, W. Skillicorn'),
        para('London 1920, QUEEN’S GAMBIT DECLINED'),
        para('1 d4 d5 2 c4 e6', true),
      ],
      { title: 'Classic Games', author: '' },
    );
    expect(res.games).toHaveLength(2);
    expect(res.games[0].headers).toMatchObject({
      White: 'S. Tarrasch, A. Schottlander, C. von Bardeleben, T. von Scheve',
      Black: 'J. Mieses, W. Paulsen, F. Riemann, H. von Gottschall',
      Site: 'Leipzig',
      Date: '1888.??.??',
    });
    expect(res.games[1].headers).toMatchObject({
      White: 'J.R. Capablanca (Simultaneous)',
      Black: 'T. Germann, D. Miller, W. Skillicorn',
      Site: 'London',
      Date: '1920.??.??',
    });
  });

  it('`annotateDiagrams`: δεν κλέβει γραμμή κινήσεων ακριβώς πάνω από διάγραμμα ως ετικέτα ή λεζάντα', () => {
    const diag: Item = { str: '\u0001', x: 100, y: 400, w: 160, size: 20, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: null, label: null, caption: '', id: 0 } };
    const moves: Item[] = [
      { str: '25...cxd5', x: 95, y: 418, w: 45, size: 10, font: 'f1' },
      { str: '26.', x: 145, y: 418, w: 14, size: 10, font: 'f1' },
      { str: 'cxd5', x: 160, y: 418, w: 22, size: 10, font: 'f1' },
      { str: 'Bd7', x: 186, y: 418, w: 18, size: 10, font: 'f1' },
      { str: '27.f5', x: 208, y: 418, w: 24, size: 10, font: 'f1' },
      { str: 'exf5', x: 236, y: 418, w: 20, size: 10, font: 'f1' },
      { str: '28.e5', x: 260, y: 418, w: 24, size: 10, font: 'f1' },
    ];
    const rest = annotateDiagrams([diag], moves);
    expect(rest).toHaveLength(moves.length);
    expect(diag.diagram!.label).toBeNull();
    expect(diag.diagram!.caption).toBe('');
  });

  it('`annotateDiagrams`: κινήσεις της διπλανής στήλης στο ίδιο ύψος δεν κάνουν την ετικέτα αριθμό κίνησης', () => {
    const diag: Item = { str: '\u0001', x: 320, y: 400, w: 160, size: 20, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: null, label: null, caption: '', id: 0 } };
    const items: Item[] = [
      { str: '26.', x: 60, y: 418, w: 14, size: 10, font: 'f1' },
      { str: 'cxd5', x: 76, y: 418, w: 22, size: 10, font: 'f1' },
      { str: '12.', x: 300, y: 418, w: 14, size: 10, font: 'f1' },
    ];
    annotateDiagrams([diag], items);
    expect(diag.diagram!.label).toBe('12');
  });

  it('κεφαλίδα σε γραμμές πριν από διάγραμμα: μία παρτίδα, και οι κινήσεις της ίδιας παραγράφου μένουν («1.e4 … 4.d3»)', () => {
    const lines = ['Victor Knorre', 'Mikhail Chigorin', 'St Petersburg 1874', '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.d3 The Giuoco Pianissimo. 4...d6 5.0-0 Nf6'];
    const text = lines.join(' ');
    const lineStarts = lines.slice(0, -1).reduce<number[]>((acc, l) => [...acc, (acc[acc.length - 1] ?? 0) + l.length + 1], []);
    const diag: BookParagraph = { ...para(''), runs: [], diagram: { placement: 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1', turn: 'w', label: null, caption: '' } };
    // (otherwise the stacked header restarted the same game and split the paragraph again: no game)
    const res = parseBook([heading('Game 1'), { ...para(text), lineStarts }, diag, para('6.Bg5 h6 7.Bh4 g5', true)], { title: 'T', author: '' });
    expect(res.games).toHaveLength(1);
    expect(res.games[0].headers).toMatchObject({ White: 'Knorre, Victor', Black: 'Chigorin, Mikhail', Site: 'St Petersburg', Date: '1874.??.??' });
    expect(res.pgn).toMatch(/1\. e4 e5 2\. Nf3 Nc6 3\. Bc4 Bc5 4\. d3 \{The Giuoco Pianissimo\.\} 4\.\.\. d6 5\. O-O Nf6\s+6\. Bg5 h6 7\. Bh4 g5/);
  });
});
