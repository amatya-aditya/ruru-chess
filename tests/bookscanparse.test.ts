// Parser rules needed for scanned books (synthetic data): pawn captures without "x",
// numbered full games inside a theory chapter, missing piece symbol in image-extracted text, and
// "W" / "B" to the left of the board.
import { describe, expect, it } from 'vitest';
import { canFollow, numberedGameHead, parseBook, swapColors, type BookParagraph } from '../src/core/bookparse.ts';
import { annotateDiagrams } from '../src/server/books/diagrams.ts';
import { dropStrayLabels } from '../src/server/books/pdf.ts';

const para = (text: string, main = false, page = 1): BookParagraph => ({ page, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
const heading = (text: string): BookParagraph => ({ ...para(text), heading: true });
const games = (pgn: string) => pgn.split(/\n(?=\[Event )/);
const moves = (game: string) =>
  game
    .replace(/\[[^\]]*\]\s*/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();

describe('αιχμαλωσίες πιονιών χωρίς «x»', () => {
  // 20 such captures in the book, none with "x"
  const filler = para(Array.from({ length: 10 }, (_, k) => `${20 + k}.cd5 ed5`).join(' '));

  it('«3.d4 cd4 4.Nd4» = 3.d4 cxd4 4.Nxd4', () => {
    const res = parseBook([heading('Chapter 1'), para('1.e4 c5 2.Nf3 e6 3.d4 cd4 4.Nd4 Nc6 5.Nb5 d6 6.c4 Nf6', true), filler], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/3\. d4 cxd4 4\. Nxd4 Nc6 5\. Nb5 d6 6\. c4 Nf6/);
  });

  it('και τα κομμάτια παίρνουν χωρίς «x»: «16...Ra8» = Rxa8 στην κύρια γραμμή, όχι στη βαριάντα όπου το a8 είναι άδειο', () => {
    const line = '1.e4 c5 2.Nf3 e6 3.d4 cd4 4.Nd4 Nc6 5.Nb5 d6 6.Bf4 e5 7.Be3 a6 8.N5c3 Nf6 9.Bc4 Be6 10.Nd5 Ne4 11.Bb6 Qg5 12.Nc7 Kd7 13.Be6 fe6 14.Na8 Qg2 15.Rf1 Be7 16.Nd2 ';
    const p: BookParagraph = {
      ...para(''),
      runs: [
        { text: line, main: true },
        { text: 'White can try to repeat moves by 16.Nc7 Bd8 17.Na8, but it does not work. ', main: false },
        { text: '16...Ra8 17.c3 Nd2 18.Qd2 Qh2', main: true },
      ],
    };
    p.text = p.runs.map((r) => r.text).join('');
    const res = parseBook([heading('Chapter 1'), p, filler], { title: 'T', author: '' });
    let main = moves(games(res.pgn)[0]);
    for (let prev = ''; prev !== main; ) {
      prev = main;
      main = main.replace(/\([^()]*\)/g, '');
    }
    expect(main.replace(/\d+\.\.\. /g, '').replace(/\s+/g, ' ')).toMatch(/16\. Nd2 Rxa8 17\. c3 Nxd2 18\. Qxd2 Qxh2/);
  });
});

describe('αριθμημένες ολόκληρες παρτίδες μέσα σε κεφάλαιο', () => {
  const head = '1. Enklaar - Andersson ';
  const site = 'Amsterdam 1973 ';
  const game: BookParagraph = { ...para(`${head}${site}1.e4 e5 2.Nf3 Nc6 3.Bb5 a6`, true), lineStarts: [head.length, head.length + site.length] };

  it('η κεφαλίδα σε γραμμές: παίκτες, τόπος, χρονιά και πού αρχίζουν οι κινήσεις', () => {
    expect(numberedGameHead(game)).toEqual({ white: 'Enklaar', black: 'Andersson', site: 'Amsterdam', year: '1973', end: head.length + site.length, skip: 0 });
    // in three paragraphs
    expect(numberedGameHead(para('2. Ivanchuk - Granda Zuniga', true), para('Biel 1993', true), para('1.e4 c5 2.Nf3', true))).toMatchObject({ white: 'Ivanchuk', black: 'Granda Zuniga', site: 'Biel', year: '1993', skip: 1 });
    // not: numbered move, or no moves from the start afterward
    expect(numberedGameHead(para('12. Nf3 - an idea', true), para('Biel 1993'), para('1.e4'))).toBeNull();
    expect(numberedGameHead(para('2. Ivanchuk - Granda Zuniga', true), para('Biel 1993', true), para('White is better here.'))).toBeNull();
  });

  it('νέα παρτίδα με τους παίκτες της· το κείμενο που ξαναρχίζει από την πρώτη κίνηση γυρίζει στη θεωρία', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 c5 2.Nf3 e6 3.d4 cxd4 4.Nxd4 Nc6', true), game, para('1.e4 c5 2.Nf3 e6 3.d4 cxd4 4.Nxd4 Nc6 5.Nb5 d6', true)],
      { title: 'T', author: '' },
    );
    const all = games(res.pgn);
    const played = all.find((g) => /\[White "Enklaar"\]/.test(g))!;
    expect(played).toMatch(/\[Black "Andersson"\]/);
    expect(played).toMatch(/\[Site "Amsterdam"\]/);
    expect(played).toMatch(/\[Date "1973\.\?\?\.\?\?"\]/);
    expect(moves(played)).toMatch(/1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6/);
    expect(moves(played)).not.toMatch(/Nb5/);
    const theory = all.find((g) => !/Enklaar/.test(g))!;
    expect(moves(theory)).toMatch(/4\. Nxd4 Nc6 5\. Nb5 d6/);
  });
});

describe('κείμενο από τον αναγνώστη εικόνας', () => {
  const line = '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0 Be7 6.e1 b5 7.Bb3';

  it('σύμβολο κομματιού που χάθηκε εντελώς («6.e1»): κάποιο κομμάτι που μπορεί να πάει εκεί, και η γραμμή συνεχίζει', () => {
    // (character U+E005 indicates the book was read from images)
    const res = parseBook([heading('Chapter 1'), para(line, true), para('The bishop  is strong.')], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/6\. [NRQ]e1 b5 7\. Bb3/);
  });

  it('με καμία ή μία επόμενη κίνηση όχι: η κίνηση πιονιού δεν γίνεται κίνηση κομματιού', () => {
    for (const short of ['1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0 Be7 6.e1', '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0 Be7 6.e1 b5']) {
      const res = parseBook([heading('Chapter 1'), para(short, true), para('The bishop  is strong.')], { title: 'T', author: '' });
      expect(moves(games(res.pgn)[0])).not.toMatch(/[NRQ]e1/);
    }
  });

  it('σε ψηφιακό βιβλίο όχι', () => {
    const res = parseBook([heading('Chapter 1'), para(line, true)], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).not.toMatch(/[NRQ]e1/);
  });

  // ο μαύρος αξιωματικός του f8 φτάνει στο b4 με σαχ (το d2 είναι άδειο), και το πιόνι b5 μπορεί επίσης να πάει εκεί
  const checked = '1.d4 b5 2.e4 e6 3.Nf3 Nf6 4.e5 Nd5 5.c4 b4+';

  it('κίνηση πιονιού που δεν δίνει το σαχ του κειμένου, ενώ το δίνει ένα κομμάτι στο ίδιο τετράγωνο («5...b4+» = 5...♗b4+)', () => {
    const res = parseBook([heading('Chapter 1'), para(`${checked} 6.Bd2 Bxd2+ 7.Qxd2 Nb6 8.Bd3`, true), para('The bishop  is strong.')], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/5\. c4 Bb4\+ 6\. Bd2 Bxd2\+ 7\. Qxd2 Nb6 8\. Bd3/);
  });

  it('με λιγότερες από δύο επόμενες κινήσεις, ή σε ψηφιακό βιβλίο, μένει η κίνηση πιονιού', () => {
    for (const short of [checked, `${checked} 6.Bd2`]) {
      const res = parseBook([heading('Chapter 1'), para(short, true), para('The bishop  is strong.')], { title: 'T', author: '' });
      expect(moves(games(res.pgn)[0])).toMatch(/5\. c4 b4/);
    }
    const res = parseBook([heading('Chapter 1'), para(`${checked} 6.Bd2 Bxd2+ 7.Qxd2`, true)], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/5\. c4 b4/);
  });

  // προαγωγή από τη θέση ενός διαγράμματος
  const promote = (placement: string, turn: 'w' | 'b', line: string) => {
    const board: BookParagraph = { ...para(''), diagram: { placement, turn, label: null, caption: '', id: 0 } };
    const res = parseBook([heading('Chapter 1'), board, para(line, true), para('The bishop \ue005 is strong.')], {
      title: 'T',
      author: '',
      trusted: () => true,
      fixed: () => true,
    });
    return moves(games(res.pgn).find((g) => g.includes(`[FEN "${placement} ${turn}`)) ?? '');
  };

  it('προαγωγή που έχασε το κομμάτι της, και με βασίλισσα δεν δίνει το σαχ του κειμένου: ίππος («1...g1+» = 1...g1=♘+)', () => {
    // μαύρο πιόνι g2 και λευκός βασιλιάς h3: η βασίλισσα στο g1 δεν του δίνει σαχ (και θα έκανε παράνομο το 2.Kg4)
    expect(promote('7k/8/8/8/8/7K/6p1/8', 'b', '1...g1+ 2.Kg4 Ne2 3.Kf3 Nc3')).toMatch(/^1\.\.\. g1=N\+ 2\. Kg4 Ne2 3\. Kf3 Nc3/);
  });

  it('και σε αιχμαλωσία («1.axb8+» = 1.axb8=♘+): ο ίππος πιάνει δίκρανο τον βασιλιά του a6 και τη βασίλισσα του d7', () => {
    // με βασίλισσα στο b8 δεν υπάρχει σαχ, και το 1...Kb7 γίνεται παράνομο
    expect(promote('1r6/P2q4/k7/8/8/8/8/K7', 'w', '1.axb8+ Kb7 2.Nxd7 Kc7 3.Ne5')).toMatch(/^1\. axb8=N\+ Kb7 2\. Nxd7 Kc7 3\. Ne5/);
  });

  it('όταν το σαχ το δίνει η βασίλισσα, μένει βασίλισσα', () => {
    // λευκός βασιλιάς b1: η βασίλισσα στο g1 του δίνει σαχ στην πρώτη γραμμή
    expect(promote('7k/8/8/8/8/8/6p1/1K6', 'b', '1...g1+ 2.Kc2 Qf2+')).toMatch(/^1\.\.\. g1=Q\+ 2\. Kc2 Qf2\+/);
  });
});

describe('«W» / «B» αριστερά από τη σκακιέρα', () => {
  const board = () => ({ str: '\u0001', x: 100, y: 500, w: 160, size: 20, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: null as 'w' | 'b' | null, label: null, caption: '', x: 100, y: 500, id: 0 } });
  const text = (str: string, x: number, y: number) => ({ str, x, y, w: 8, size: 10, font: 'ocr' });

  it('ορίζει ποιος παίζει και φεύγει από το κείμενο', () => {
    for (const [mark, turn] of [['B', 'b'], ['W', 'w']] as const) {
      const d = board();
      const items = [text(mark, 82, 420), text('Black', 50, 300)];
      const rest = annotateDiagrams([d] as never, items as never);
      expect(d.diagram.turn).toBe(turn);
      expect(rest.map((it) => it.str)).toEqual(['Black']);
    }
  });

  it('όχι μακριά από τη σκακιέρα, ούτε άλλο γράμμα', () => {
    const d = board();
    const items = [text('B', 20, 420), text('A', 82, 420), text('W', 82, 250)];
    expect(annotateDiagrams([d] as never, items as never)).toHaveLength(3);
    expect(d.diagram.turn).toBeNull();
  });
});

describe('κείμενο από τον αναγνώστη εικόνας: κολλημένες κινήσεις, ξένοι χαρακτήρες, έντονα που χάθηκαν', () => {
  // piece symbols as output by the image reader (shape clusters): knight, bishop
  const N = '';
  const B = '';
  const run = (text: string, main: boolean) => ({ text, main });
  const paraOf = (...runs: Array<{ text: string; main: boolean }>): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs, text: runs.map((r) => r.text).join('') });
  /** main line: no comments and no variations */
  const mainLine = (game: string) => {
    let t = moves(game);
    for (let prev = ''; prev !== t; ) {
      prev = t;
      t = t.replace(/\([^()]*\)/g, '');
    }
    return t.replace(/\d+\.\.\. /g, '').replace(/\s+/g, ' ').trim();
  };
  const parse = (...paras: BookParagraph[]) => games(parseBook([heading('Chapter 1'), ...paras], { title: 'T', author: '' }).pgn)[0];

  it('αριθμός με τελείες στο τέλος ενός κομματιού και η κίνηση στο επόμενο («[[14...]][[Rc8 15 h4!]]»)', () => {
    const g = parse(
      para('1.e4 e5 2.Nf3 Nc6 3.Bb5', true),
      para('Instead 3.Bc4 Bc5 is the Italian.'),
      paraOf(run('3...', true), run('a6 4.Ba4 Nf6', true)),
    );
    expect(mainLine(g)).toMatch(/3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('αιχμαλωσία όπου χάθηκε όλο το σύμβολο του κομματιού («4.xc6»): το κομμάτι από τη νομιμότητα', () => {
    expect(mainLine(parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 4.xc6 dxc6 5.0-0`, true)))).toMatch(/4\. Bxc6 dxc6 5\. O-O/);
  });

  it('κίνηση που έχασε το σύμβολο, κολλημένη με την προηγούμενη ή την επόμενη («4.xc6dxc6», «4.cxd5xd5 5.e4xc3»)', () => {
    expect(mainLine(parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 4.xc6dxc6 5.0-0`, true)))).toMatch(/4\. Bxc6 dxc6 5\. O-O/);
    expect(mainLine(parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 4.xc6dxc65.0-0 ${B}g4`, true)))).toMatch(/4\. Bxc6 dxc6 5\. O-O Bg4/);
    expect(mainLine(parse(para(`1.c4 e6 2.${N}c3 d5 3.d4 ${N}f6 4.cxd5xd5 5.e4xc3 6.bxc3 ${B}e7`, true)))).toMatch(/4\. cxd5 Nxd5 5\. e4 Nxc3 6\. bxc3 Be7/);
  });

  it('αποτέλεσμα κολλημένο στην τελευταία κίνηση («7.Be2 Nf3#0-1»)', () => {
    const g = parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}c4 ${N}d4 4.${N}xe5 Qg5 5.${N}xf7 Qxg2 6.Rf1 Qxe4+ 7.${B}e2 ${N}f3#0-1`, true));
    expect(mainLine(g)).toMatch(/7\. Be2 Nf3# 0-1/);
    expect(g).toContain('[Result "0-1"]');
  });

  it('αιχμαλωσία χωρίς γράμμα («10...xd5») που κανένα κομμάτι δεν κάνει: πιόνι από τη διπλανή στήλη', () => {
    const line = `1.d4 d5 2.c4 e6 3.${N}c3 ${N}f6 4.${B}g5 ${B}e7 5.e3 h6 6.${B}h4 0-0 7.${N}f3 b6 8.cxd5 ${N}xd5 9.${B}xe7 Qxe7 10.${N}xd5 xd5 11.${B}d3`;
    expect(mainLine(parse(para(line, true)))).toMatch(/10\. Nxd5 exd5 11\. Bd3/);
  });

  it('«Game 2 A.Vargas ■ B.Novak» σε μία γραμμή ξεκινά νέα παρτίδα· «1 e4e5» είναι δύο κινήσεις', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('Game 1'), para(`1 e4 e5 2 ${N}f3 ${N}c6 3 ${B}b5 a6`, true), para('Game 2 A.Vargas ■ B.Novak'), para('Prague 2005'), para(`1 e4e5 2 ${N}f3 d5 3 exd5`, true), para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', '))],
      { title: 'T', author: '' },
    );
    expect(games(res.pgn).map(moves).join(' | ')).toMatch(/1\. e4 e5 2\. Nf3 d5 3\. exd5/);
  });

  it('τετράγωνο κολλημένο στον επόμενο αριθμό χωρίς τελεία («♘c63 ♗b5 a64 ♗a4»)', () => {
    // (book with dotless move numbers: ≥ 20 occurrences)
    const fill = para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', '));
    expect(mainLine(parse(para(`1 e4 e5 2 ${N}f3 ${N}c63 ${B}b5 a64 ${B}a4 ${N}f6`, true), fill))).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('κινήσεις κολλημένες χωρίς κενό («1.e4e52.♘f3♘c63.♗b5a6»)', () => {
    expect(mainLine(parse(para(`1.e4e52.${N}f3${N}c63.${B}b5a6 4.${B}a4${N}f6`, true)))).toMatch(/1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('προαγωγή κολλημένη στην απάντηση ή στον αριθμό της επόμενης κίνησης («17.h8=♕b1=♕ 18.♕a8+», «a1=♕4.♔c2#»)', () => {
    const Q = '';
    // (the reader omitted the space after the promotion symbol and the line stopped at the promotion)
    expect(mainLine(parse(para(`1.e4 d5 2.exd5 c6 3.dxc6 ${N}f6 4.cxb7 ${N}bd7 5.bxa8=${Q}e5 6.${Q}xa7 ${B}b4`, true)))).toMatch(/5\. bxa8=Q e5 6\. Qxa7 Bb4/);
    expect(mainLine(parse(para(`1.e4 d5 2.Nc3 dxe4 3.d3 exd3 4.Be3 dxc2 5.Qd2 c1=${Q}+6.Qxc1 e5`, true)))).toMatch(/5\. Qd2 c1=Q\+ 6\. Qxc1 e5/);
  });

  it('ιδεόγραμμα πριν από τετράγωνο είναι σύμβολο κομματιού, μετά από κίνηση σύμβολο αξιολόγησης', () => {
    const g = parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.盒c4 ${N}f6 4.d3 d5!干`, true));
    expect(mainLine(g)).toMatch(/3\. Bc4 Nf6 4\. d3 d5/);
    expect(g).not.toMatch(/[㐀-鿿]/);
    // ∓
    expect(g).toMatch(/d5 \$1 \$17/);
  });

  it('κινήσεις χωρίς έντονα που γεμίζουν ακριβώς το κενό της κύριας γραμμής είναι κι αυτές κύρια γραμμή', () => {
    // ("1...c5" pulls parsing into another variation: without the rule, "2.♘f3 ♘c6 3.♗b5" went there)
    const g = parse(paraOf(run('1.e4 e5 ', true), run(`A move like 1...c5 leads elsewhere. 2.${N}f3 ${N}c6 3.${B}b5 (3.${B}c4 ${B}c5) `, false), run(`3...a6 4.${B}a4 ${N}f6`, true)));
    expect(mainLine(g)).toMatch(/1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('«3.♘d2» με δύο ίππους που πάνε εκεί: αυτός που αφήνει να παιχτεί η συνέχεια της κύριας γραμμής', () => {
    const line = (next: string) => mainLine(parse(paraOf(run(`1.${N}f3 d5 2.d3 ${N}f6 3.${N}d2 `, true), run('A flexible move. ', false), run(`3...e6 4.${next}`, true))));
    // (the f3 knight must still be there for ♘e5; the b1 knight for ♘c3)
    expect(line(`${N}e5`)).toMatch(/3\. Nbd2 e6 4\. Ne5/);
    expect(line(`${N}c3`)).toMatch(/3\. Nfd2 e6 4\. Nc3/);
  });

  it('η απάντηση της κύριας γραμμής χωρίς αριθμό μετά από βαριάντα σε παρένθεση', () => {
    const g = parse(paraOf(run(`1.e4 e5 2.${N}f3 `, true), run('(2.f4 exf4) ', false), run(`${N}c6 3.${B}b5 a6`, true)));
    expect(mainLine(g)).toMatch(/1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6/);
    expect(moves(g)).toMatch(/\(2\. f4 exf4\)/);
  });

  it('ψηφίο κολλημένο μετά την κίνηση αντί για σύμβολο αξιολόγησης («3...a67 White is better»)', () => {
    const g = parse(paraOf(run(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a67 `, true), run('White is still better. ', false), run(`4.${B}a4 ${N}f63 5.0-0`, true)));
    expect(mainLine(g)).toMatch(/3\. Bb5 a6 4\. Ba4 Nf6 5\. O-O/);
  });

  it('«0» κολλημένο μετά την κίνηση αντί για το σύμβολο του τσούγκτσβανγκ («9.♔h4ʘ 9...e4» → «9.♔h40 9...e4»)', () => {
    const g = parse(paraOf(run(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 4.${B}a40 4...${N}f6 5.0-0 ${B}e70 6.d4 exd4`, true)));
    expect(mainLine(g)).toMatch(/3\. Bb5 a6 4\. Ba4 \$23 Nf6 5\. O-O Be7 \$22 6\. d4 exd4/);
    // (castling glued to a square remains castling)
    const castle = parse(paraOf(run(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 ${N}f6 4.d3 ${B}c5 5.${B}xc60-0 6.0-0 d6`, true)));
    expect(mainLine(castle)).toMatch(/5\. Bxc6 O-O 6\. O-O d6/);
  });

  it('ροκέ με μηδενικά και γράμματα ανακατεμένα («24.0-O», «17...0-O-0»)', () => {
    const g = parse(paraOf(run(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}c4 ${B}c5 4.0-O ${N}f6 5.d3 d6 6.${N}c3 ${B}e6 7.a3 ${N}d4 8.h3 Qd7 9.b4 O-0-0 10.bxc5`, true)));
    expect(mainLine(g)).toMatch(/4\. O-O Nf6 5\. d3 d6 6\. Nc3 Be6 7\. a3 Nd4 8\. h3 Qd7 9\. b4 O-O-O 10\. bxc5/);
    // also in native OCR without figurines (macOS Vision / Windows OCR: "5.0-O" -> "5.O-O")
    const g2 = parse(para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-O Be7 6.Re1 b5', true));
    expect(mainLine(g2)).toMatch(/5\. O-O Be7 6\. Re1 b5/);
  });

  it('«3..♘f6»: η τελεία που χάθηκε· «3♗b5»: ο αριθμός που κόλλησε στην κίνηση (βιβλίο με αριθμούς χωρίς τελεία)', () => {
    const g = parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6`, true), para(`Or 3..${N}f6 4.0-0 with a good game.`));
    expect(moves(g)).toMatch(/\(.*3\.\.\. Nf6 4\. O-O/);
    const bare = parse(para(`1 e4 e5 2 ${N}f3 ${N}c6 3${B}b5 a6 4 ${B}a4 ${N}f6 5 0-0 ${B}e7 6 ${B}b3 b5 7d3 d6`, true), para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', ')));
    expect(mainLine(bare)).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6 5\. O-O Be7 6\. Bb3 b5 7\. d3 d6/);
  });

  it('αριθμοί χωρίς τελεία: ο αριθμός στο τέλος ενός κομματιού και η κίνησή του στο επόμενο («…a6 4» + « ♗a4»)', () => {
    const p = paraOf(run(`1 e4 e5 2 ${N}f3 ${N}c6 3 ${B}b5 a6 4`, true), run(` ${B}a4 ${N}f6 5 0-0 ${B}e7`, true));
    p.runs[1] = { ...p.runs[1], top: true };
    const g = parse(p, para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', ')));
    expect(mainLine(g)).toMatch(/3\. Bb5 a6 4\. Ba4 Nf6 5\. O-O Be7/);
  });

  it('οι κουκκίδες του Μαύρου διαβάστηκαν ως ψηφία («3 022 ♗g7»): η κίνηση μπαίνει εκεί όπου τελειώνει η κύρια γραμμή', () => {
    const g = parse(
      para(`1 d4 ${N}f6 2 ${N}f3 g6 3 g3 022 ${B}g7 4 ${B}g2 0-0 5 0-0 d6`, true),
      para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', ')),
    );
    expect(mainLine(g)).toMatch(/3\. g3 Bg7 4\. Bg2 O-O 5\. O-O d6/);
  });

  it('έντονη εναλλακτική μέσα στο σχόλιο («… than the alternative 3.♗c4 which allows 3...♘f6») είναι βαριάντα', () => {
    const g = parse(
      paraOf(run(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 `, true), run('This is more flexible than the alternative ', false), run(`3.${B}c4`, true), run(' which allows ', false), run(`3...${N}f6`, true), run('. ', false)),
      para(`3...a6 4.${B}a4 ${N}f6`, true),
    );
    expect(mainLine(g)).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
    expect(moves(g)).toMatch(/\(.*3\. Bc4 .*Nf6.*\)/);
  });

  it('ετικέτες με τελεία («A. 3...a6», «B. 3...♘f6»): η δεύτερη ξεκινά δίπλα στην πρώτη', () => {
    const g = parse(para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5`, true), para(`A. 3...a6 4.${B}a4`, true), para(`B. 3...${N}f6 4.0-0`, true));
    expect(moves(g)).toMatch(/3\. Bb5 a6 \(3\.\.\. Nf6 4\. O-O\) 4\. Ba4/);
  });
});

describe('αριθμός άσκησης δίπλα σε διάγραμμα-εικόνα', () => {
  // 160×160 board with top edge at y 500 (square size 20), font size 10
  const board = (x: number) => ({ str: '\u0001', x, y: 500, w: 160, size: 20, font: '#diagram', diagram: { placement: '8/8/8/8/8/8/8/8', turn: null as 'w' | 'b' | null, label: null as string | null, caption: '', x, y: 500, id: 0 } });
  const text = (str: string, x: number, y: number, size = 10) => ({ str, x, y, w: str.length * size * 0.6, size, font: 'ocr' });
  const body = Array.from({ length: 12 }, (_, k) => text('some words of the page', 300, 700 - k * 12));

  it('μεγάλος σκέτος αριθμός στο περιθώριο, αριστερά ή δεξιά, δίπλα στην πάνω άκρη· η γραμμή από πάνω γίνεται λεζάντα', () => {
    const left = board(100);
    annotateDiagrams([left], [...body, text('25', 60, 478, 20), text('Oleksienko – Gupta, New Delhi 2011', 110, 515)]);
    expect(left.diagram.label).toBe('25');
    expect(left.diagram.caption).toBe('Oleksienko – Gupta, New Delhi 2011');
    const right = board(100);
    annotateDiagrams([right], [...body, text('28', 270, 478, 20)]);
    expect(right.diagram.label).toBe('28');
  });

  it('και αριθμός με βαριά γραφή σε μέγεθος κειμένου (το μέγεθος δύο ψηφίων από τον αναγνώστη είναι αναξιόπιστο)', () => {
    const d = board(100);
    annotateDiagrams([d], [...body, { ...text('21', 264, 485), font: 'ocr-h' }]);
    expect(d.diagram.label).toBe('21');
  });

  it('όχι μικρός αριθμός (κίνηση ή συντεταγμένη)', () => {
    const d = board(100);
    annotateDiagrams([d], [...body, text('25', 75, 478)]);
    expect(d.diagram.label).toBeNull();
  });

  it('όχι παραπομπή του κειμένου «(Diagram 7)» ακριβώς πάνω από τη σκακιέρα· η λεζάντα «Diagram 7 (B)» δίνει τη σειρά', () => {
    const d = board(100);
    annotateDiagrams([d], [...body, text('3 exd5 (Diagram', 100, 524), text('7)', 100, 512), text('Diagram 7 (B)', 120, 325)]);
    expect(d.diagram.label).toBeNull();
    expect(d.diagram.turn).toBe('b');
  });

  it('η αρίθμηση που ξαναρχίζει σε κάθε κεφάλαιο μένει (διαγράμματα-εικόνες)· σκόρπιοι αριθμοί φεύγουν', () => {
    const ds = (labels: string[], id: number | undefined) => labels.map((label) => ({ placement: '8/8/8/8/8/8/8/8', turn: null, label, caption: '', ...(id === undefined ? {} : { id }) }));
    const chapters = ds(['1', '2', '3', '4', '5', '1', '2', '3', '4', '5'], 0);
    dropStrayLabels(chapters as never, true);
    expect(chapters.every((d) => d.label)).toBe(true);
    // (on digital pages the old rule applies: no repetitions)
    const digital = ds(['1', '2', '3', '4', '5', '1', '2', '3', '4', '5'], 0);
    dropStrayLabels(digital as never);
    expect(digital.every((d) => d.label === null)).toBe(true);
    const stray = ds(['12', '40', '7', '33', '21'], 0);
    dropStrayLabels(stray as never, true);
    expect(stray.every((d) => d.label === null)).toBe(true);
  });
});

describe('διάγραμμα-εικόνα με θέση από το πακέτο διαγραμμάτων', () => {
  // example inside a chapter: "players, diagram, 32.h6!"; position: white king e1, pawn e2, black king e8
  const img: BookParagraph = { page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: '4k3/8/8/8/8/8/4P3/4K3', turn: 'w', label: null, caption: '', id: 0 } };
  const paras = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), img, para('40.e4 Kd7 41.Kd2', true)];

  it('ξεκινά απόσπασμα από τη θέση του, όπως ένα ψηφιακό διάγραμμα', () => {
    const res = parseBook(paras, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "4k3\/8\/8\/8\/8\/8\/4P3\/4K3 w/);
    expect(res.pgn).toMatch(/40\. e4 Kd7 41\. Kd2/);
  });

  it('όχι όταν το κείμενο μετά το διάγραμμα συνεχίζει την παρτίδα (θέση βαριάντας ή κομμάτι που διαβάστηκε λάθος)', () => {
    const goesOn = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), img, para('3.Bb5 a6 4.Ba4 Nf6', true)];
    const res = parseBook(goesOn, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).not.toMatch(/\[FEN /);
    expect(res.pgn).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('και με λεζάντα «Position after» κάτω από το διάγραμμα: η κίνησή της οδηγεί στη θέση, δεν ακολουθεί', () => {
    // position after 3...Nf6 with a nonexistent pawn on h5 (one misread square)
    const misread: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqkb1r/pppp1ppp/2n2n2/1B2p2p/4P3/5N2/PPPP1PPP/RNBQK2R', turn: null } };
    const paras2 = [
      heading('Chapter 1'),
      para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6', true),
      para('A) 3...Nf6'),
      misread,
      para('Position after: 3...Nf6'),
      para('A1) 4.O-O Nxe4 5.d4 with the main line.'),
      para('A2) 4.d3 Bc5 5.c3 is quieter.'),
    ];
    const res = parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).not.toMatch(/\[FEN /);
    const all = moves(res.pgn);
    expect(all).toMatch(/3\. Bb5 a6 \(3\.\.\. Nf6 4\. O-O/);
    expect(all).toMatch(/4\.\.\. Nxe4 5\. d4/);
    expect(all).toMatch(/4\. d3 Bc5 5\. c3/);
  });

  it('ετικέτα «Diagram 4-3» κολλημένη στην πρώτη γραμμή του κειμένου: δεν είναι λεζάντα, οι κινήσεις παίζονται από τη θέση του διαγράμματος', () => {
    // λευκός βασιλιάς d4 και πιόνι d2, μαύρος βασιλιάς d6· η σειρά δεν διαβάστηκε
    const kp: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/3k4/8/3K4/8/3P4/8', turn: null } };
    const text: BookParagraph = {
      ...para(''),
      runs: [
        { text: 'Diagram 4-3 1.d3! ', main: true },
        { text: 'White has a tempo in reserve. ', main: false },
        { text: '1...Ke6 2.Kc5! ', main: true },
        { text: 'Flanking. ', main: false },
        { text: '2...Kd7 3.Kd5 Kc7 4.Ke6!', main: true },
      ],
    };
    text.text = text.runs.map((r) => r.text).join('');
    const paras2 = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), kp, para('In order to seize the key square you often have to push the opposing king away.'), text];
    const res = parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "8\/8\/3k4\/8\/3K4\/8\/3P4\/8 w/);
    expect(moves(res.pgn)).toMatch(/1\. d3 \$1 (?:1\.\.\. )?Ke6 2\. Kc5 \$1 (?:2\.\.\. )?Kd7 3\. Kd5 Kc7 4\. Ke6 \$1/);
  });

  it('και μένει λεζάντα όταν η κίνησή της είναι ήδη στη γραμμή («Diagram 4-3 3...Nf6») ή όταν δεν έχει κίνηση', () => {
    // όπως η «Position after: 3...Nf6» πιο πάνω: η κίνηση οδηγεί στη θέση, και το διάγραμμα με το λάθος τετράγωνο δεν ξεκινά απόσπασμα
    const misread: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqkb1r/pppp1ppp/2n2n2/1B2p2p/4P3/5N2/PPPP1PPP/RNBQK2R', turn: null } };
    const paras2 = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6', true), para('A) 3...Nf6'), misread, para('Diagram 4-3 3...Nf6'), para('A1) 4.O-O Nxe4 5.d4 with the main line.')];
    const res = parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).not.toMatch(/\[FEN /);
    expect(moves(res.pgn)).toMatch(/3\. Bb5 a6 \(3\.\.\. Nf6 4\. O-O Nxe4 5\. d4/);
    // (σκέτη ετικέτα: λεζάντα, ούτε σχόλιο ούτε κινήσεις)
    const kp: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/3k4/8/3K4/8/3P4/8', turn: null } };
    const res2 = parseBook([heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), kp, para('Diagram 4-3'), para('1.d3! Ke6 2.Kc5! Kd7', true)], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res2.pgn).toMatch(/\[FEN "8\/8\/3k4\/8\/3K4\/8\/3P4\/8 w/);
    expect(res2.pgn).not.toMatch(/Diagram 4-3/);
    expect(moves(res2.pgn)).toMatch(/1\. d3 \$1 Ke6 2\. Kc5 \$1 Kd7/);
  });

  it('κείμενο με ετικέτα διαγράμματος που διαβάστηκε πριν από τον πίνακά του («Diagram 4-7 … 1.Ka6!», μετά ο πίνακας): πρώτα το διάγραμμα, και το κείμενο του επόμενου («Diagram 4-8 1.Kb4!?») στον δικό του πίνακα', () => {
    // (ένα σύμβολο κομματιού ως εικόνα κάπου στο βιβλίο: κείμενο από εικόνα)
    const image = para('');
    const text = (...runs: Array<[string, boolean]>): BookParagraph => {
      const p: BookParagraph = { ...para(''), runs: runs.map(([t, main]) => ({ text: t, main })) };
      p.text = p.runs.map((r) => r.text).join('');
      return p;
    };
    // η προηγούμενη παρτίδα: λευκός βασιλιάς d4 και πιόνι d2, μαύρος βασιλιάς d6
    const kp: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/3k4/8/3K4/8/3P4/8', turn: null, id: 1 } };
    // 4-7: λευκός βασιλιάς b5 και πιόνι d5, μαύρος βασιλιάς c7 και πιόνι d6· 4-8: λευκός βασιλιάς b3 και πιόνι d4, μαύρος βασιλιάς f4 και πιόνι d5
    const d47: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/2k5/3p4/1K1P4/8/8/8/8', turn: null, id: 2 } };
    const d48: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/8/3p4/3P1k2/1K6/8/8', turn: null, id: 3 } };
    const paras2 = [
      heading('Chapter 1'),
      kp,
      para('1.d3! Ke6 2.Kc5! Kd7', true),
      text(['Diagram 4-7 Evaluate this position quickly. ', false], ['1.Ka6! Kd7 2.Kb7 Ke7 3.Kc7 ', true], ['White takes the d-pawn. ', false], ['3...Ke8 4.Kxd6 Kd8', true]),
      d47,
      para('5.Ke6 Ke8 6.d6 Kd8 7.d7+-', true),
      text(['Diagram 4-8 1.Kb4!? ', true], ['Other king moves also draw: 1.Kb2= 1.Kc2= 1.Kc3= ', false], ['1...Ke3! ', true], ['Black avoids the trap. ', false], ['2.Kc3! Ke4 3.Kc2! Kxd4 4.Kd2=', true]),
      d48,
      image,
    ];
    const gs = games(parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true }).pgn);
    const g47 = gs.find((g) => g.includes('[FEN "8/2k5/3p4/1K1P4/8/8/8/8 w')) ?? '';
    const g48 = gs.find((g) => g.includes('[FEN "8/8/8/3p4/3P1k2/1K6/8/8 w')) ?? '';
    expect(moves(g47)).toMatch(/^1\. Ka6 \$1 Kd7 2\. Kb7 Ke7 3\. Kc7 (?:3\.\.\. )?Ke8 4\. Kxd6 Kd8 5\. Ke6 Ke8 6\. d6 Kd8 7\. d7/);
    expect(moves(g48)).toMatch(/^1\. Kb4 \$5 .*1\.\.\. Ke3 \$1 2\. Kc3 \$1 Ke4 3\. Kc2 \$1 Kxd4 4\. Kd2/);
  });

  it('όχι όταν οι κινήσεις του συνεχίζουν την προηγούμενη παρτίδα και δεν παίζονται στη θέση του διαγράμματος («Diagram 4-4 4.d4?? Kd7»)', () => {
    const image = para('');
    const kp: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/3k4/8/3K4/8/3P4/8', turn: null, id: 1 } };
    // λευκός βασιλιάς f1, μαύρος βασιλιάς h2 και πιόνι h3
    const rook: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/8/8/8/7p/7k/5K2', turn: null, id: 2 } };
    const label: BookParagraph = { ...para(''), runs: [{ text: 'Diagram 4-4 4.d4?? Kd7 ', main: true }, { text: 'Opposition!', main: false }] };
    label.text = label.runs.map((r) => r.text).join('');
    const paras2 = [heading('Chapter 1'), kp, para('1.d3! Ke6 2.Kc5! Kd7 3.Kd5 Kc7 4.Ke6!', true), label, rook, para('1.Kf2 Kh1 2.Kf1 h2 3.Kf2 stalemate.', true), image];
    const gs = games(parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true }).pgn);
    const g1 = gs.find((g) => g.includes('[FEN "8/8/3k4/8/3K4/8/3P4/8 w')) ?? '';
    const g2 = gs.find((g) => g.includes('[FEN "8/8/8/8/8/7p/7k/5K2 w')) ?? '';
    expect(moves(g1)).toMatch(/4\. Ke6 \$1 \( ?4\. d4 \$4 Kd7 ?\)/);
    expect(moves(g2)).toMatch(/^1\. Kf2 Kh1 2\. Kf1 h2 3\. Kf2/);
  });

  it('κίνηση που χάθηκε πριν από διάγραμμα με λεζάντα: συμπληρώνεται από τη θέση του, με την επόμενη κίνηση μετά τη λεζάντα', () => {
    // "4...Nf6" was read as "4...6"; the diagram shows the position after 4...Nf6 and the caption states it
    const afterNf6: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R', turn: null } };
    const paras2 = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4', true), para('4...6'), afterNf6, para('Position after: 4...Nf6'), para('5.O-O Be7 6.Re1', true)];
    const res = parseBook(paras2, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).not.toMatch(/\[FEN /);
    expect(res.pgn).not.toMatch(/--/);
    expect(moves(res.pgn)).toMatch(/4\. Ba4 (?:4\.\.\. )?Nf6 5\. O-O Be7 6\. Re1/);
  });

  it('η θέση ορίζεται από την πρώτη κίνηση με αριθμό, όχι από κίνηση της πρόζας πριν από αυτήν («Black threatens ...Kc5»)', () => {
    const study: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/8/1N1k4/1p6/8/7K/8', turn: null } };
    const text: BookParagraph = { ...para(''), runs: [{ text: 'Black threatens ...Kc5, so the first move is forced: ', main: false }, { text: '1.Nc7+! Kc4 2.Ne8', main: true }] };
    text.text = text.runs.map((r) => r.text).join('');
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), study, text], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "8\/8\/8\/1N1k4\/1p6\/8\/7K\/8 w/);
    expect(res.pgn).toMatch(/1\. Nc7\+ \$1 Kc4 2\. Ne8/);
  });

  it('και σε ψηφιακό κείμενο: κίνηση της πρόζας πριν από τη λύση της επόμενης παραγράφου μένει κείμενο («The threat is e5.», «1.Bb5!»)', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.f3', true)];
    const threat: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1b1r1k1/ppp3pp/2n1pq2/3p4/3P4/2PB1N2/PP2QPPP/R3K2R' } };
    const res = parseBook([...lead, threat, para('White to move'), para('The threat is e5. White must stop it.'), para('1.Bb5! The right way.'), para('1.Ne5!? also stops e5.')], opts);
    expect(res.pgn).toMatch(/\[FEN "r1b1r1k1\/ppp3pp\/2n1pq2\/3p4\/3P4\/2PB1N2\/PP2QPPP\/R3K2R w[^\]]*\][^[]*1\. Bb5 \$1/);
    expect(res.pgn).not.toMatch(/1\.\.\. e5/);
    // (otherwise the first move of the solution was lost: "1...Nef4" from the position, and "1.Rb5!" became a comment)
    const plan: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '4r1k1/pp1q1rpp/4n1n1/4p2N/P1RpP1Q1/B2P3P/5PP1/1R4K1' } };
    const res2 = parseBook([...lead, plan, para('White to move'), para('Black would like to play Nef4 or Rc8.'), para('1.Rb5! Aiming at Rd5.'), para('1...Nef4 2.Nxf4 Qxg4 3.hxg4 Nxf4 4.Rxe5!')], opts);
    expect(res2.pgn).toMatch(/1\. Rb5 \$1 \{[^}]*\}\s+1\.\.\. Nef4\s+2\. Nxf4\s+Qxg4\s+3\. hxg4\s+Nxf4\s+4\. Rxe5 \$1/);
  });

  it('η ματιά μπροστά σταματά στην επόμενη παρτίδα («♖ GAME TWO ♜», «2. Enklaar - Andersson»): το «1.e4» της δεν αποφασίζει', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.f3', true)];
    const pos: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR', turn: null } };
    const after = [pos, para('White to move'), para('White can now play c4.')];
    for (const next of [[para('♖ GAME TWO ♜')], [para('2. Enklaar - Andersson'), para('Amsterdam 1973')]]) {
      const res = parseBook([...lead, ...after, ...next, para('1.e4 c5 2.Nf3 d6', true)], opts);
      // (otherwise "1.e4" of the next game, legal in the position, turned "c4" into prose and left the diagram with no moves)
      expect(res.pgn).toMatch(/\[FEN "rnbqkbnr\/ppp1pppp\/8\/3p4\/3P4\/8\/PPP1PPPP\/RNBQKBNR w[^\]]*\][^[]*1\. c4/);
    }
  });

  it('κεφαλίδα παρτίδας σε τρεις γραμμές κάτω από το διάγραμμα («V. Babula» / «M. Kaminski» / «Lazne Bohdanec 1996»): οι κινήσεις από τη θέση του μένουν στην παρτίδα του', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const head = [para('V. Babula'), para('M. Kaminski'), para('Lazne Bohdanec 1996')];
    const gameOf = (res: ReturnType<typeof parseBook>) => res.games.find((g) => g.headers.Site === 'Lazne Bohdanec')!;
    // (λευκός αξιωματικός στο d2: το «1.Bc3» δεν παίζεται από την αρχική θέση)
    const bishop: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/3B1PPP/6K1' } };
    let res = parseBook([...lead, bishop, ...head, para('1.Bc3 f6 2.Kf1 Kf7', true)], opts);
    expect(gameOf(res).root.fen).toMatch(/^6k1\/5ppp\/8\/8\/8\/8\/3B1PPP\/6K1 w /);
    expect(gameOf(res).headers.Date).toBe('1996.??.??');
    expect(res.pgn).toMatch(/1\. Bc3 f6 2\. Kf1 Kf7/);
    // (στην ισοπαλία το διάγραμμα: το «1.Nc3 f6» παίζεται και από τις δύο θέσεις)
    const knight: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/5PPP/1N4K1' } };
    res = parseBook([...lead, knight, ...head, para('1.Nc3 f6', true)], opts);
    expect(gameOf(res).root.fen).toMatch(/^6k1\/5ppp\/8\/8\/8\/8\/5PPP\/1N4K1 w /);
    // (όχι όταν οι κινήσεις παίζονται περισσότερο από την αρχική θέση: νέα παρτίδα από εκεί, όπως πριν)
    res = parseBook([...lead, bishop, ...head, para('1.e4 e5 2.Nf3 Nc6 3.Bb5', true)], opts);
    expect(gameOf(res).root.fen.split(' ')[0]).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
  });

  it('λέξη από θόρυβο της εικόνας πάνω από γραμμή με τους δύο παίκτες («SAOIAN» / «V.Babula - M.Kaminski» / «Lazne Bohdanec 1996»): οι παίκτες από τη γραμμή τους, η λέξη μένει κείμενο', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const bishop: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/3B1PPP/6K1' } };
    const moves = para('1.Bc3 f6 2.Kf1 Kf7', true);
    // (σε μία παράγραφο, οι τρεις τελευταίες γραμμές της)
    const text = 'SAOIAN V.Babula - M.Kaminski Lazne Bohdanec 1996';
    const lines: BookParagraph = { ...para(text), lineStarts: [text.indexOf('V.'), text.indexOf('Lazne')] };
    let res = parseBook([...lead, bishop, lines, moves], opts);
    let g = res.games.find((x) => x.headers.Site === 'Lazne Bohdanec')!;
    expect([g.headers.White, g.headers.Black, g.headers.Date]).toEqual(['V.Babula', 'M.Kaminski', '1996.??.??']);
    expect(g.root.fen).toMatch(/^6k1\/5ppp\/8\/8\/8\/8\/3B1PPP\/6K1 w /);
    expect(res.pgn).toMatch(/\{SAOIAN\} 1\. Bc3 f6 2\. Kf1 Kf7/);
    // (σε τρεις παραγράφους)
    res = parseBook([...lead, bishop, para('HTEELT'), para('A.Cramer - P.Zilverberg'), para('Leeuwarden 1992'), moves], opts);
    g = res.games.find((x) => x.headers.Site === 'Leeuwarden')!;
    expect([g.headers.White, g.headers.Black]).toEqual(['A.Cramer', 'P.Zilverberg']);
    expect(res.pgn).not.toMatch(/HTEELT"/);
    expect(res.pgn).toMatch(/1\. Bc3 f6 2\. Kf1 Kf7/);
  });

  it('θόρυβος χωρίς σχήμα ονόματος πάνω από τη γραμμή των παικτών, με την παύλα κολλημένη στον μαύρο («QWTRE ZXA 微面» / «A.Smith -B.Jones» / «Paris 1900»)', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const text = 'QWTRE ZXA 微面 A.Smith -B.Jones Paris 1900';
    const lines: BookParagraph = { ...para(text), lineStarts: [text.indexOf('A.'), text.indexOf('Paris')] };
    const res = parseBook([...lead, lines, para('1.d4 d5 2.c4 e6', true)], opts);
    const g = res.games.find((x) => x.headers.Site === 'Paris')!;
    expect([g.headers.White, g.headers.Black, g.headers.Date]).toEqual(['A.Smith', 'B.Jones', '1900.??.??']);
    expect(res.pgn).toMatch(/1\. d4 d5 2\. c4 e6/);
  });

  it('γραμμή παικτών κάτω από το διάγραμμα που ξεκίνησε την παρτίδα («P.Keres - R.Fischer» / «Curacao 1962»): οι κινήσεις από τη θέση του διαγράμματος', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const bishop: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/3B1PPP/6K1' } };
    const head = [para('P.Keres - R.Fischer'), para('Curacao 1962')];
    const gameOf = (res: ReturnType<typeof parseBook>) => res.games.find((x) => x.headers.Site === 'Curacao')!;
    let res = parseBook([...lead, bishop, ...head, para('1.Bc3 f6 2.Kf1 Kf7', true)], opts);
    expect([gameOf(res).headers.White, gameOf(res).headers.Black]).toEqual(['P.Keres', 'R.Fischer']);
    expect(gameOf(res).root.fen).toMatch(/^6k1\/5ppp\/8\/8\/8\/8\/3B1PPP\/6K1 w /);
    expect(res.pgn).toMatch(/1\. Bc3 f6 2\. Kf1 Kf7/);
    // (όχι όταν οι κινήσεις παίζονται περισσότερο από την αρχική θέση: νέα παρτίδα από εκεί, όπως πριν)
    res = parseBook([...lead, bishop, ...head, para('1.e4 e5 2.Nf3 Nc6 3.Bb5', true)], opts);
    expect(gameOf(res).root.fen.split(' ')[0]).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR');
  });

  it('γραμμή παικτών κάτω από διάγραμμα, με κείμενο πριν από την πρώτη κίνηση («Variation from the game» / «P.Keres - R.Fischer Curacao 1962» / «White wins. 1.Bc3»): οι παίκτες, ο τόπος και η χρονιά στην παρτίδα του διαγράμματος', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('A.Old - B.Timer Rome 1800'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const bishop: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/3B1PPP/6K1' } };
    const res = parseBook([...lead, bishop, para('Variation from the game'), para('P.Keres - R.Fischer Curacao 1962'), para('White wins easily. 1.Bc3 f6 2.Kf1 Kf7')], opts);
    const g = res.games.find((x) => x.root.fen.startsWith('6k1/5ppp/8/8/8/8/3B1PPP/6K1 w '))!;
    expect([g.headers.White, g.headers.Black, g.headers.Site, g.headers.Date]).toEqual(['P.Keres', 'R.Fischer', 'Curacao', '1962.??.??']);
    expect(res.pgn).toMatch(/1\. Bc3 f6 2\. Kf1 Kf7/);
  });

  it('θόρυβος με πεζά και ψηφία πάνω από τους παίκτες κάτω από διάγραμμα, και κείμενο πριν από την πρώτη κίνηση («tmoane me.mw.w RA2» / «P.Keres - R.Fischer» / «Curacao 1962» / «White wins. 1.Bc3»)', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('A.Old - B.Timer Rome 1800'), para('1.e4 e5 2.Nf3 Nc6', true)];
    const bishop: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/3B1PPP/6K1' } };
    const text = 'tmoane me.mw.w RA2 P.Keres - R.Fischer Curacao 1962';
    const lines: BookParagraph = { ...para(text), lineStarts: [text.indexOf('P.'), text.indexOf('Curacao')] };
    const res = parseBook([...lead, bishop, lines, para('White wins easily. 1.Bc3 f6 2.Kf1 Kf7')], opts);
    const g = res.games.find((x) => x.root.fen.startsWith('6k1/5ppp/8/8/8/8/3B1PPP/6K1 w '))!;
    expect([g.headers.White, g.headers.Black, g.headers.Site, g.headers.Date]).toEqual(['P.Keres', 'R.Fischer', 'Curacao', '1962.??.??']);
    expect(res.pgn).toMatch(/1\. Bc3 f6 2\. Kf1 Kf7/);
  });

  it('η πρώτη κίνηση με αριθμό ορίζει τη θέση και όταν είναι στην επόμενη παράγραφο («weakness on b3…», «19...d4!»)', () => {
    const ex: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '5rk1/pb2q1pp/1r1bpn2/2ppNp2/2P5/PP2P1P1/1BQ2PBP/2R2RK1', turn: null } };
    // (piece symbol from an image somewhere in the book: text from the image reader)
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 e5 2.f3', true), para('12. Razuvaev – Klinger', true), ex, para('White has a weakness on b3 and Black in the centre.'), para('19...d4! 20.exd4 Bxg2', true)],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    expect(res.pgn).toMatch(/19\.\.\. d4 \$1 20\. exd4 Bxg2/);
  });

  it("κίνηση της πρόζας χωρίς αριθμό δεν κρατά το διάγραμμα στην προηγούμενη παρτίδα όταν ακολουθεί η λύση με αριθμό («White's next move is ♕f4»)", () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const lead = [heading('Chapter 1'), para('1.e4 e5 2.Nf3', true)];
    // (η άσκηση: παίζει ο μαύρος, που δεν έχει ίππο· το «Nc6» της πρόζας παίζεται μόνο στο τέλος της προηγούμενης παρτίδας)
    const ex: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '6k1/5ppp/8/8/8/8/5PPP/3R2K1', turn: 'b' } };
    const prose = para('His best move would be Nc6 and he will be fine.');
    const res = parseBook([...lead, ex, para('Black to move'), prose, para('1...h6 2.Rd8+ Kh7', true)], opts);
    expect(res.pgn).toMatch(/\[FEN "6k1\/5ppp\/8\/8\/8\/8\/5PPP\/3R2K1 b[^\]]*\][^[]*1\.\.\. h6\s+2\. Rd8\+\s+Kh7/);
    // (χωρίς λύση με αριθμό μετά, όπως πριν: το «Nc6» μετρά και το διάγραμμα μένει στην παρτίδα)
    expect(parseBook([...lead, ex, para('Black to move'), prose], opts).pgn).not.toMatch(/\[FEN /);
  });

  it('όχι παράκαμψη όταν η κύρια γραμμή παίζεται περισσότερο από τη θέση του διαγράμματος («7.g3!! … 7...Ka4!? 8.Kc3!»)', () => {
    // diagram A, start of the study, and below it only a 7th-move variation (interleaved columns); diagram B,
    // position after 6...Ka3, and its main line: 7.g3 is legal in A too, 7...Ka4 only in B
    const start: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '2K5/k7/7p/8/8/8/6P1/8', turn: null, id: 1 } };
    const after: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: '8/8/7p/8/8/k7/2K3P1/8', turn: null, id: 2 } };
    const runs = [
      { text: 'The straightforward 1.Kd7? fails. ', main: false },
      { text: '7.g3!! ', main: true },
      { text: 'Rather than a hasty 7.g4? Kb4. ', main: false },
      { text: '7...Ka4!? 8.Kc3!', main: true },
    ];
    const text: BookParagraph = { ...para(''), runs, text: runs.map((r) => r.text).join('') };
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5', true), start, para('Now, if 6...Ka1, then 7.g4? Ka2 8.Kd3 wins.'), after, text], {
      title: 'T',
      author: '',
      trusted: () => true,
      fixed: () => true,
    });
    expect(res.pgn).toMatch(/\[FEN "8\/8\/7p\/8\/8\/k7\/2K3P1\/8 w[^\]]*\][^[]*7\. g3 \$3[^[]*7\.\.\. Ka4 \$5 8\. Kc3 \$1/);
  });

  it('παράκαμψη: η βαριάντα ενός διαγράμματος σε απόσπασμα, και μετά η κύρια γραμμή συνεχίζει την παρτίδα', () => {
    // diagram: position after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 (unwritten variation), main line is 3.Bb5
    const side: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R', turn: null } };
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bb5', true), side, para('4.c3 Nf6 5.d4 exd4 6.cxd4 Bb4+'), para('3...a6 4.Ba4 Nf6', true)],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    expect(res.pgn).toMatch(/3\. Bb5 a6 4\. Ba4 Nf6/);
    expect(res.pgn).toMatch(/\[FEN "r1bqk1nr\/pppp1ppp\/2n5\/2b1p3\/2B1P3\/5N2\/PPPP1PPP\/RNBQK2R w[^\]]*\]\s+4\. c3 Nf6 5\. d4 exd4 6\. cxd4 Bb4\+/);
  });

  it('παράκαμψη που δεν τελείωσε ως την επόμενη επικεφαλίδα ενότητας τελειώνει εκεί: το διάγραμμα της νέας ενότητας ανοίγει τη δική του', () => {
    // first diagram's variation goes into a snip, and "6.Re1 b5" is legal there too: section a)'s game
    // is not resumed before heading b). Section b) restarts from 1.e4, and after its own diagram's variation
    // its main line continues with "7.c3 O-O 8.Nbd2"
    const diag = (placement: string, id: number): BookParagraph => ({ ...img, diagram: { ...img.diagram!, placement, turn: null, id } });
    const res = parseBook(
      [
        heading('Chapter 1'),
        heading('a) 5.O-O'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7', true),
        diag('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1', 1), // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.O-O Nf6
        para('The Italian set-up 3.Bc4 Bc5 4.O-O Nf6 is different.'),
        para('6.Re1 b5', true),
        heading('b) 5.d3'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.d3 b5 6.Bb3 Be7', true),
        diag('rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR', 2), // 1.d4 d5 2.c4 e6
        para('3.Nc3 Nf6 4.Bg5 Be7 is a different opening.'),
        para('7.c3 O-O 8.Nbd2', true),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const b = games(res.pgn).find((g) => g.includes('[Black "b) 5.d3"]') && !g.includes('[FEN '));
    expect(moves(b ?? '')).toMatch(/6\. Bb3 Be7 7\. c3 O-O 8\. Nbd2/);
  });

  it('θέση «W/B»: η γραμμή «If Black is to move… 1...» γίνεται δεύτερη παρτίδα από την ίδια θέση', () => {
    const wb: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'n7/P7/2K5/8/3k4/8/8/8', turn: null } };
    const text = para('With White to move, Black is too late: 1.Kb7! Kc5 2.Kxa8! Kc6 3.Kb8. If Black is to move, he draws: 1...Ke5! 2.Kb7 Kd6! 3.Kxa8 Kc7! stalemate.');
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), wb, text], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "n7\/P7\/2K5\/8\/3k4\/8\/8\/8 w[^\]]*\]\s+(?:\{[^}]*\}\s*)?1\. Kb7 \$1 Kc5 2\. Kxa8 \$1 Kc6 3\. Kb8/);
    expect(res.pgn).toMatch(/\[FEN "n7\/P7\/2K5\/8\/3k4\/8\/8\/8 b[^\]]*\]\s+(?:\{[^}]*\}\s*)?1\.\.\. Ke5 \$1 2\. Kb7 Kd6 \$1 3\. Kxa8 Kc7/);
  });

  it('όχι σε βιβλίο με διαγράμματα που «αιωρούνται» (το κείμενο τα καλεί «(Diagram 7)»)', () => {
    // position after 2...♘c6 without pawns h2, g2, h7 (3 squares): "3.Bb5 a6 4.Ba4 Nf6" is playable from both
    const off: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqkbnr/pppp1pp1/2n5/4p3/4P3/5N2/PPPP1P2/RNBQKB1R', turn: null } };
    const flow = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), off, para('3.Bb5 a6 4.Ba4 Nf6', true)];
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    expect(parseBook(flow, opts).pgn).toMatch(/\[FEN "r1bqkbnr\/pppp1pp1/);
    const refs = [1, 2, 3].map((k) => para(`An idea (Diagram ${k}) for later.`));
    const res = parseBook([...refs, ...flow], opts);
    expect(res.pgn).not.toMatch(/\[FEN /);
    expect(res.pgn).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
  });

  it('και με λεζάντες περιθωρίου «3b: after 10...Nf6» / «6.a3? (3a)»· όχι απλή λίστα πρόζας «(1a)»', () => {
    const off: BookParagraph = { ...img, diagram: { ...img.diagram!, placement: 'r1bqkbnr/pppp1pp1/2n5/4p3/4P3/5N2/PPPP1P2/RNBQKB1R', turn: null } };
    const flow = [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6', true), off, para('3.Bb5 a6 4.Ba4 Nf6', true)];
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const captions = [para('1a: after 5...Nc6'), para('2b: after 8.Be3'), para('3c: after 10...Nf6')];
    const resCap = parseBook([...captions, ...flow], opts);
    expect(resCap.pgn).not.toMatch(/\[FEN /);
    expect(resCap.pgn).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6/);
    const moveRefs = [para('5.d4 (1a)'), para('8.Be3? (2b)'), para('10...Nf6! (3c)')];
    const resRef = parseBook([...moveRefs, ...flow], opts);
    expect(resRef.pgn).not.toMatch(/\[FEN /);
    // negative: plain prose list "(1a) …" or caption "(diagram 1)" under an inline diagram does not trigger floating
    const proseList = [para('(1a) First point.'), para('(2b) Second point.'), para('(3c) Third point.')];
    expect(parseBook([...proseList, ...flow], opts).pgn).toMatch(/\[FEN "r1bqkbnr\/pppp1pp1/);
    const inlineCaps = [para('(diagram 1)'), para('(diagram 2)'), para('(diagram 3)')];
    expect(parseBook([...inlineCaps, ...flow], opts).pgn).toMatch(/\[FEN "r1bqkbnr\/pppp1pp1/);
  });

  it('χωρίς το πακέτο (θέση μόνο από το σχήμα) όχι', () => {
    const res = parseBook(paras, { title: 'T', author: '', trusted: () => true });
    expect(res.pgn).not.toMatch(/40\. e4 Kd7/);
  });
});

describe('παρτίδες «Game N» μέσα στα κεφάλαια (αριθμοί χωρίς τελεία, από εικόνα)', () => {
  const mixed = (...runs: Array<[string, boolean]>): BookParagraph => {
    const p = para('');
    p.runs = runs.map(([text, main]) => ({ text, main }));
    p.text = p.runs.map((r) => r.text).join('');
    return p;
  };
  const book = [
    para('Chapter One', true),
    heading('1 e4 e5'),
    // (chapter contents list on its first page)
    para('Introduction Latvian Gambit Elephant Gambit Petroff Defence', true),
    heading('Introduction'),
    mixed(['You have played', false], [' 1 e4', true], [' and your opponent has replied', false], [' 1...e5', true], ['. Now', false], [' 2 Nf3', true], [' is best.', false]),
    para('Game 1'),
    para('A.Miller ■ B.Kovac', true),
    para('Westport 2006'),
    para('1 e4 e5 2 Nf3 f5 3 Nxe5 Qf6 4 d4 d6 5 Nc4 fxe4 6 Be2 Nc6 7 d5 Nd4 8 Nc3 Bf5 9 Ne3 Nxe2 10 Qxe2 0-0-0 11 Qc4 a6 12 b4 1-0', true),
    heading('The Elephant Gambit'),
    mixed(['Next we examine another direct reply after 2 Nf3, namely', false], [' 2...d5.', true], [' White captures the central pawn with', false], [' 3 exd5', true]),
    mixed(['After 3...Qxd5? 4 Nc3 Qa5 White leads in development (1 e4 d5 2 exd5 Qxd5 3 Nc3 Qa5 4 Nf3 e5?).', false]),
    mixed(['Instead Black may play the sharp move', false], [' 3...Bd6!?', true], [' – the Elephant Gambit.', false]),
    para('Game 2'),
    para('G.Greco anonymous', true),
    para('Europe 1620'),
    para('1 e4 e5 2 Nf3 d6 3 Bc4 Bg4 4 h3 Bxf3 5 Qxf3 Qf6 6 Qb3 b6 7 Nc3 c6 8 Nd5 1-0', true),
    heading('Petroff Defence'),
    para('The Petroff, 1 e4 e5 3 Nf3 Nf6, is a solid classical opening line.'),
    para('Game 3'),
    mixed(['C.Alvarez D.Keller ', true], ['Lucerne 2005', false]),
    para('1 e4 e5 2 Nf3 Nf6 3 Nxe5 d6 4 Nf3 Nxe4 5 Nc3 Nxc3 6 dxc3 Be7 1-0', true),
  ];
  const res = parseBook(book, { title: 'T', author: '' });
  const all = games(res.pgn);
  const byBlack = (b: string) => all.find((g) => g.includes(`[Black "${b}"]`)) ?? '';

  it('οι παίκτες από «A.Miller ■ B.Kovac» και χωρίς τετράγωνα («G.Greco anonymous»), με τόπο και χρονιά', () => {
    expect(byBlack('Kovac, B.')).toContain('[White "Miller, A."]');
    expect(byBlack('Kovac, B.')).toContain('[Site "Westport"]');
    expect(byBlack('Kovac, B.')).toContain('[Date "2006.??.??"]');
    expect(byBlack('anonymous')).toContain('[White "Greco, G."]');
    expect(byBlack('anonymous')).toContain('[Site "Europe"]');
    expect(byBlack('Keller, D.')).toContain('[Site "Lucerne"]');
  });

  it('«Chapter One» σε έντονα είναι κεφάλαιο, και η εισαγωγή του δεν λέγεται «Όλο το κεφάλαιο»', () => {
    const intro = byBlack('Εισαγωγή');
    expect(intro).toContain('[White "1. 1 e4 e5"]');
    expect(moves(intro)).toMatch(/^1\. e4 (?:1\.\.\. )?e5 2\. Nf3/);
    expect(res.pgn).not.toContain('Όλο το κεφάλαιο');
  });

  it('η ενότητα μετά από παρτίδα είναι δική της παρτίδα, και αρχίζει από τη γραμμή της προηγούμενης («2...d5»)', () => {
    const elephant = byBlack('The Elephant Gambit');
    expect(elephant).toContain('[White "1. 1 e4 e5"]');
    expect(moves(elephant)).toMatch(/^1\. e4 e5 .*2\. Nf3 (?:2\.\.\. )?d5 3\. exd5 (?:3\.\.\. )?Bd6/);
    // (the parenthetical "(1 e4 d5 …)" does not become a main line)
    expect(moves(elephant)).not.toMatch(/^1\. e4 d5/);
    expect(moves(byBlack('Kovac, B.'))).not.toContain('Bd6');
  });

  it('λάθος αριθμός μέσα σε σειρά κινήσεων: «1 e4 e5 3 Nf3 Nf6» = 1.e4 e5 2.Nf3 Nf6', () => {
    expect(moves(byBlack('Petroff Defence'))).toBe('1. e4 e5 2. Nf3 Nf6 *');
  });
});

describe('διάγραμμα-εικόνα μετά από παρτίδα, με τη λύση του μετά από ετικέτα και εισαγωγή', () => {
  const diag = (id: number, placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: 'w', label: null, caption: '', id } });
  const first = 'k7/2K5/3P4/8/b7/8/8/1N6';
  const second = '8/4KP1k/8/8/5N2/2b5/8/8';
  it('η κίνηση της πρόζας που χωρά στην προηγούμενη παρτίδα («♘e7») δεν κρατά εκεί το νέο διάγραμμα', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        diag(0, first),
        para('1.Nc3 Bb5 2.Nd5 Ka7 3.Nb4 Be8 4.Nc6+ Ka6', true),
        diag(1, second),
        para('Exercise 7-12 W?'),
        para('A.Composer 1974'),
        para('The bishop watches the pawn, so the knight heads for e7 (Ne7) before the king comes back.'),
        para('Only one route works.'),
        para('1.Ng2!! Bb4+ 2.Ke8 Ba3 3.Nf4 Kg7 4.Nd5', true),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const g = games(res.pgn).find((x) => x.includes(`[FEN "${second} w`)) ?? '';
    expect(moves(g)).toMatch(/^1\. Ng2 \$3 Bb4\+ 2\. Ke8 Ba3 3\. Nf4 Kg7 4\. Nd5/);
    expect(moves(games(res.pgn).find((x) => x.includes(`[FEN "${first} w`)) ?? '')).not.toMatch(/Ng2/);
  });
});

describe('διαγράμματα-εικόνες με επεξήγηση, χωρίς κινήσεις', () => {
  const diag = (id: number, placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: null, label: null, caption: '', id } });
  const ruy = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R';
  const sicilian = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR';
  const paras = [
    heading('Chapter 1'),
    para('Alternatively, White may choose to develop their bishop to b5 instead of c4:'),
    diag(0, ruy),
    para('This is called the Ruy López or the Spanish Opening.'),
    diag(1, sicilian),
    para('Here Black has pushed their c pawn to c5. This is another way of preventing White from pushing the d pawn to d4.'),
  ];
  const res = parseBook(paras, { title: 'T', author: '', trusted: () => true, fixed: () => true });
  const all = games(res.pgn);

  it('το κείμενο μένει στο δικό του διάγραμμα, όχι στο επόμενο', () => {
    const r = all.find((g) => g.includes(ruy)) ?? '';
    const s = all.find((g) => g.includes(sicilian)) ?? '';
    expect(r).toContain('Ruy López');
    expect(s).not.toContain('Ruy López');
    expect(s).toContain('pushed their c pawn');
  });

  it('«to b5», «to d4» στην πρόζα είναι τετράγωνα, όχι κινήσεις', () => {
    for (const g of all) expect(moves(g)).not.toMatch(/\b(?:b5|d4|c5)\b/);
  });
});

describe('θέσεις διαγραμμάτων που δεν γίνονται, και ροκέ με μεγάλη παύλα', () => {
  const diagram = (placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: null, label: null, caption: '', id: 0 } });

  it('βασίλισσες με ανάποδα χρώματα, σε σαχ αυτός που δεν παίζει: αλλάζουν χρώμα', () => {
    // after 7...♘b6 8.♗d3 in the Alekhine, with the white queen on d8 and the black queen on d1
    const res = parseBook([heading('Chapter 1'), diagram('rnbQkb1r/pp3ppp/1n1pp3/4P3/3P4/3B1N2/PP3PPP/RNBqK2R'), para('8...Nc6 9.O-O dxe5 10.dxe5', true)], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "rnbqkb1r\/pp3ppp\/1n1pp3\/4P3\/3P4\/3B1N2\/PP3PPP\/RNBQK2R b/);
    expect(res.pgn).toMatch(/8\.\.\. Nc6 9\. O-O dxe5 10\. dxe5/);
    expect(swapColors('rnbQkb1r/pp3ppp/1n1pp3/4P3/3P4/3B1N2/PP3PPP/RNBqK2R')).toBe('rnbqkb1r/pp3ppp/1n1pp3/4P3/3P4/3B1N2/PP3PPP/RNBQK2R');
    // (position with side to move in check: kept)
    expect(swapColors('4k3/8/8/8/8/8/8/R3K2q', 'w')).toBe('4k3/8/8/8/8/8/8/R3K2q');
  });

  it('«0–0–0» και «0–0» με μεγάλη παύλα είναι ροκέ', () => {
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0–0 Nf6 5.d3 0–0', true)], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/4\. O-O Nf6 5\. d3 O-O/);
  });
});

describe('λάθη του OCR που έσπαγαν ολόκληρες παρτίδες', () => {
  // (a piece symbol as an image somewhere in the book: image-extracted text)
  const image = para('');
  // (book with dotless move numbers: ≥ 20 occurrences)
  const fill = para(Array.from({ length: 22 }, (_, k) => `${30 + k} h3`).join(', '));
  const played = (pgn: string) => games(pgn).map(moves).find((m) => /\d\./.test(m)) ?? pgn;

  it('«5 N b5», «19 Of4», «80-0»: κενό στο κομμάτι, O για Q, αριθμός κολλημένος στο ροκέ', () => {
    const res = parseBook([heading('Chapter 1'), para('Game 1'), para('1 e4 c5 2 Nf3 Nc6 3 d4 cxd4 4 Nxd4 e5 5 N b5 d6 6 N1c3 a6 7 Na3 b5 8 Nd5 Nf6 9 Bd3 Be7 100-0 0-0 11 Oe2 Oc7', true), fill], { title: 'T', author: '' });
    expect(played(res.pgn)).toMatch(/5\. Nb5 d6 6\. N1c3 a6 7\. Na3 b5 8\. Nd5 Nf6 9\. Bd3 Be7 10\. O-O O-O 11\. Qe2 Qc7/);
  });

  it('αριθμός στο τέλος ενός έντονου κομματιού και η κίνηση στο επόμενο («9 » + «Nd5», «9...» + « Bd7»)', () => {
    const p: BookParagraph = { ...para(''), runs: [{ text: '1 e4 c5 2 Nf3 d6 3 d4 cxd4 4 Nxd4 Nf6 5 Nc3 a6 6 ', main: true }, { text: 'Be2 e5 7 Nb3', main: true }, { text: ' A quiet move. ', main: false }, { text: '7...', main: true }, { text: ' Be7 8 O-O', main: true }] };
    p.text = p.runs.map((r) => r.text).join('');
    const res = parseBook([heading('Chapter 1'), para('Game 1'), p, fill], { title: 'T', author: '' });
    expect(played(res.pgn)).toMatch(/6\. Be2 e5 7\. Nb3 .*7\.\.\. Be7 8\. O-O/);
  });

  it('κίνηση του Μαύρου χωρίς τα αποσιωπητικά μετά από σχόλιο («2 Nf3 For comments… 2 e6»)', () => {
    const p: BookParagraph = { ...para(''), runs: [{ text: '1 e4 c5 2 Nf3 ', main: true }, { text: 'For comments see Game 8. ', main: false }, { text: '2 e6 ', main: true }, { text: 'In earlier games we have seen 2...d6. ', main: false }, { text: '3 d4 ', main: true }, { text: 'The most active. ', main: false }, { text: '3 … cxd4 4 Nxd4', main: true }] };
    p.text = p.runs.map((r) => r.text).join('');
    const res = parseBook([heading('Chapter 1'), para('Game 1'), p, image, fill], { title: 'T', author: '' });
    expect(played(res.pgn)).toMatch(/^1\. e4 c5 2\. Nf3 2\.\.\. e6 .*3\. d4 .*3\.\.\. cxd4 4\. Nxd4/);
  });

  it('αποσιωπητικά ως ιδεογράμματα σε δικό τους κομμάτι («16» + « 电电申» + « Qf8»)', () => {
    const p: BookParagraph = { ...para(''), runs: [{ text: '1 e4 e5 2 Nf3 Nc6 3 Bb5 a6 4 Ba4 Nf6 5 O-O Be7 6 Re1 b5 7 Bb3 d6 8 c3 O-O 9 h3 Nb8 10 d4 Nbd7 11 Nbd2 Bb7 12 Bc2 Re8 13 Nf1 Bf8 14 Ng3 g6 15 a4 c5 16 d5 ', main: true }, { text: 'Natural. ', main: false }, { text: '16', main: true }, { text: ' 电电申', main: false }, { text: ' Nb6 17 Qe2', main: true }] };
    p.text = p.runs.map((r) => r.text).join('');
    const res = parseBook([heading('Chapter 1'), para('Game 1'), p, image, fill], { title: 'T', author: '' });
    expect(played(res.pgn)).toMatch(/16\. d5 .*16\.\.\. Nb6 17\. Qe2/);
  });

  it('«W» κάτω από το διάγραμμα: η σειρά του διαγράμματος, όχι σχόλιο', () => {
    const d: BookParagraph = { page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: '6k1/5ppp/8/8/8/8/5PPP/R5K1', turn: 'b', label: null, caption: '', id: 0 } };
    const res = parseBook([heading('Chapter 1'), d, para('W'), para('1.Ra8#', true)], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(res.pgn).toMatch(/\[FEN "6k1\/5ppp\/8\/8\/8\/8\/5PPP\/R5K1 w/);
    expect(res.pgn).toMatch(/1\. Ra8#/);
    expect(res.pgn).not.toMatch(/\{W\}/);
  });

  it('η πρώτη κίνηση χωρίς το «1» στην αρχή της παρτίδας («d4 Nf6 2 Nf3 g6»)', () => {
    const res = parseBook([heading('Chapter 1'), para('Game 1'), para('d4 Nf6 2 Nf3 g6 3 c4 Bg7 4 Nc3 O-O 5 e4 d6', true), image, fill], { title: 'T', author: '' });
    expect(played(res.pgn)).toMatch(/^1\. d4 Nf6 2\. Nf3 g6 3\. c4 Bg7/);
  });

  it('σαχ «†» διαβασμένο ως «t» μετά από τετράγωνο («6.Bxf7t Ke7»), χωρίς να πειράζει πρόζα', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('1.e4 e5 2.Qh5 Nc6 3.Bc4 g6 4.Qf3 Nf6 5.Qb3 Nd4 6.Bxf7t Ke7 7.Qc4', true), para('Note that on the 1st or e4th rank, a1-threat stays intact.'), image],
      { title: 'T', author: '' },
    );
    expect(played(res.pgn)).toMatch(/6\. Bxf7\+ Ke7 7\. Qc4/);
    expect(res.pgn).toContain('that on the 1st or e4th rank, a1-threat stays intact.');
  });

  it('«l»/«I» ως «1» σε κινήσεις με γράμματα («6.Rel», «7.Kfl», «8...dxcl»), ποτέ σε «Tal»/«Cal»/«al»/«el»', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Rel b5 7.Bb3 d6 8.c3 O-O 9.h3 Na5 10.Bc2 c5 11.d4 Qc7 12.Kfl', true),
        para('In Tal and Cal, al and el are ordinary words.'),
      ],
      { title: 'T', author: '' },
    );
    expect(played(res.pgn)).toMatch(/6\. Re1 b5 7\. Bb3 .* 12\. Kf1/);
    expect(res.pgn).toContain('In Tal and Cal, al and el are ordinary words.');
    // capture with "x" ("dxcl" / "xcl") and move number ("1...al=Q")
    const cap = parseBook(
      [
        heading('Chapter 1'),
        { page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: '4k3/8/8/8/8/8/1p6/2R1K3', turn: 'b', label: null, caption: '' } },
        para('1...bxcl=Q 2.Ke2', true),
      ],
      { title: 'T', author: '' },
    );
    expect(played(cap.pgn)).toMatch(/1\.\.\. bxc1=Q\+ 2\. Ke2/);
  });

  it('κολλημένα «)42...», «†» πριν από αριθμό και «0-080-0» σε βιβλίο χωρίς τελείες', () => {
    const res1 = parseBook(
      [heading('Chapter 1'), para('1.e4 e5 2.Nf3 Nc6 3.Bb5 (3.Bc4 Bc5)3...a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5', true), image],
      { title: 'T', author: '' },
    );
    expect(played(res1.pgn)).toMatch(/3\. Bb5 \(3\. Bc4 Bc5\) 3\.\.\. a6 4\. Ba4 Nf6/);
    const res2 = parseBook(
      [heading('Chapter 1'), para('1 d4 g6 2 c4 Bg7 3 e4 d6 4 Nc3 e5 5 Nf3 exd4 6 Nxd4 Ne7 7 Be2 0-080-0 Nbc6 9 Be3', true), image, fill],
      { title: 'T', author: '' },
    );
    expect(played(res2.pgn)).toMatch(/7\. Be2 O-O 8\. O-O Nbc6 9\. Be3/);
    const res3 = parseBook(
      [heading('Chapter 1'), para('1.e4 e5 2.d4 exd4 3.c3 dxc3 4.Bc4 cxb2 5.Bxb2 Bb4†6.Nc3 Nf6', true), image],
      { title: 'T', author: '' },
    );
    expect(played(res3.pgn)).toMatch(/5\. Bxb2 Bb4\+ 6\. Nc3 Nf6/);
  });

  it('σύμβολο κομματιού που ακούμπησε το τετράγωνο και διαβάστηκε «E» («7.Ec1»): γίνεται άγνωστο σύμβολο κομματιού, όχι «E5)»', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5 Be7 5.e3 O-O 6.Nf3 Nbd7 7.Ec1 c6 8.Bd3', true), para('E5) Every move counts.'), image],
      { title: 'T', author: '' },
    );
    expect(played(res.pgn)).toMatch(/7\. Rc1 c6 8\. Bd3/);
    expect(res.pgn).toContain('Every move counts.');
  });

  it('settle(): ≥2 αναρίθμητες κινήσεις πρόζας πριν την πρώτη αριθμημένη δεν κλειδώνουν λάθος FEN ούτε ενεργοποιούν seq· αλλά ακριβώς διπλανή («...Kc5 2.Kb7») ναι', () => {
    // position after 1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nf6 5.Nxf6+ exf6 6.c3 (6.Bd3 would also be legal for White!)
    const pos: BookParagraph = {
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement: 'rnbqkb1r/pp3ppp/2p2p2/8/3P4/2P5/PP3PPP/R1BQKBNR', turn: null, label: null, caption: '', id: 0 },
    };
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    // in a separate prose paragraph ("Planning Bd3 and Qc2." -> "6...Bd6 7.Bd3 O-O 8.Qc2")
    const res1 = parseBook(
      [heading('Chapter 1'), pos, para('Planning Bd3 and Qc2. A quiet ...g6 is slow.'), para('6...Bd6 7.Bd3 O-O 8.Qc2', true), image],
      opts,
    );
    expect(res1.pgn).toMatch(/\[FEN "rnbqkb1r\/pp3ppp\/2p2p2\/8\/3P4\/2P5\/PP3PPP\/R1BQKBNR b /);
    expect(played(res1.pgn)).toMatch(/^6\.\.\. Bd6 7\. Bd3 O-O 8\. Qc2/);
    expect(res1.stats.unplaced).toBe(0);
    // in the same paragraph: after Bd3's 'text', seq remains false, so Qc2 is not played as a move either
    const res2 = parseBook(
      [heading('Chapter 1'), pos, para('Plans like Bd3 and Qc2 meet 6...Bd6 7.Bd3 O-O 8.Qc2'), image],
      opts,
    );
    expect(res2.pgn).toMatch(/\[FEN "rnbqkb1r\/pp3ppp\/2p2p2\/8\/3P4\/2P5\/PP3PPP\/R1BQKBNR b /);
    expect(played(res2.pgn)).toMatch(/^6\.\.\. Bd6 7\. Bd3 O-O 8\. Qc2/);
    expect(res2.stats.unplaced).toBe(0);
    // negative (adjacent move with no prose in between): "...Ke5 2.Kb7" still plays both
    const adj: BookParagraph = { ...pos, diagram: { ...pos.diagram!, placement: 'n7/P7/2K5/8/3k4/8/8/8', turn: null, id: 1 } };
    const res3 = parseBook([heading('Chapter 1'), adj, para('...Ke5 2.Kb7 Kd6', true), image], opts);
    expect(res3.pgn).toMatch(/\[FEN "n7\/P7\/2K5\/8\/3k4\/8\/8\/8 b /);
    expect(played(res3.pgn)).toMatch(/^1\.\.\. Ke5 2\. Kb7 Kd6/);
  });

  it('παράκαμψη (detour): επαναφορά σε ετικετοποιημένο πρόγονο («A) 6.Bf4»), μέσα από 1 έντονη υποβαριάντα & επαναληπτικό διάγραμμα, χωρίς ψευδή σύμπτυξη σε νέα ενότητα/1.e4', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const diag = (placement: string, id: number): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement, turn: null, label: null, caption: '', id },
    });
    // 1) return to labeled ancestor "A) 6.Bf4" after subvariation diagram (6.Be3 Qb6 7.Qe2)
    const sub1 = diag('rnb1kb1r/pp3ppp/1qp2p2/8/3P4/4B3/PPP1QPPP/R3KBNR', 0);
    const res1 = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nf6 5.Nxf6+ exf6 6.g3 Bd6 7.Bg2 O-O 8.Ne2', true),
        sub1,
        para('7...Bd6 8.O-O-O Qa5'),
        para('A) 6.Bf4 Bd6 7.Bxd6 Qxd6', true),
        image,
      ],
      opts,
    );
    const g1 = games(res1.pgn);
    expect(g1[0]).not.toMatch(/\[FEN /);
    expect(g1[0]).toMatch(/6\.\s+Bf4\s+Bd6\s+7\.\s+Bxd6\s+Qxd6/);
    expect(g1[1]).toMatch(/7\.\.\.\s+Bd6\s+8\.\s+O-O-O\s+Qa5/);

    // 2) 1 bold subvariation paragraph + repeat diagram of the main line before returning
    const sub2 = diag('r1bqk2r/1ppp1ppp/p1n2n2/4p3/Bb2P3/2N2N2/PPPP1PPP/R1BQK2R', 1); // after 5.Nc3 Bb4
    const recap = diag('r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1', 2); // position after 5.O-O
    const res2 = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O', true),
        sub2,
        para('6.O-O O-O 7.d3', true),
        recap,
        para('5...Be7 6.Re1 b5', true),
        image,
      ],
      opts,
    );
    const g2 = games(res2.pgn);
    expect(g2[0]).not.toMatch(/\[FEN /);
    expect(g2[0]).toMatch(/5\.\s+O-O\s+Be7\s+6\.\s+Re1\s+b5/);
    expect(g2[1]).toMatch(/6\.\s+O-O\s+O-O\s+7\.\s+d3/);

    // 3) negative: new labeled section "C1)" that does not attach to the tree stops the bypass search
    const otherA = diag('r1b1k1nr/pppp1ppp/2n2q2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R', 3); // 4...Qf6
    const otherB = diag('r1bqk1nr/pppp1ppp/1bn5/4p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R', 4); // 4...Bb6
    const res3 = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 d6', true),
        otherA,
        para('C1) 5.d4 exd4 6.e5 Qg6', true),
        otherB,
        para('5.d4 exd4 6.cxd4 Nf6', true),
        image,
      ],
      opts,
    );
    const g3 = games(res3.pgn);
    // otherB's 5.d4 must stay in its own FEN snip, not revert to 4...d6
    expect(g3[0]).not.toMatch(/5\. d4 exd4 6\. cxd4 Nf6/);
    expect(g3.some((g) => /\[FEN "r1bqk1nr\/pppp1ppp\/1bn5/.test(g) && /5\. d4 exd4 6\. cxd4 Nf6/.test(g))).toBe(true);
  });

  it('reset από «1.» σε fromImage FEN με base >= 2: ξεκινά νέα παρτίδα μόνο σε ≥2 νόμιμες κινήσεις από την αρχή, ποτέ σε base === 0 με κινήσεις μόνο πιονιών ή σε πρόζα/παραπομπή', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const mid: BookParagraph = {
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement: 'rnbq1rk1/pp3ppp/2pb1p2/8/3P4/3B1N2/PPP2PPP/R1BQ1RK1', turn: null, label: null, caption: '', id: 0 },
    };
    // positive: base >= 2 (8...Bg4) followed by "1.e4 c6 2.d4 d5"
    const ok = parseBook(
      [heading('Chapter 1'), mid, para('8...Bg4 9.h3 Bh5', true), para('1.e4 c6 2.d4 d5 3.Nc3 dxe4', true), image],
      opts,
    );
    const okGames = games(ok.pgn);
    expect(okGames).toHaveLength(2);
    expect(okGames[0]).toMatch(/8\.\.\. Bg4 9\. h3 Bh5/);
    expect(okGames[1]).not.toMatch(/\[FEN /);
    expect(okGames[1]).toMatch(/1\. e4 c6 2\. d4 d5 3\. Nc3 dxe4/);
    expect(ok.stats.unplaced).toBe(0);

    // negative 1: plain prose reference ("1.e4"), cross-reference ("transposes to 1.e4 c6"), or parenthetical ("(1.e4 c6 2.d4)")
    const noProse = parseBook(
      [
        heading('Chapter 1'),
        mid,
        para('8...Bg4 9.h3 Bh5', true),
        para('Earlier White opened with 1.e4 and obtained a fine game.'),
        para('This transposes to 1.e4 c6 2.d4 d5 in many games.'),
        para('(1.e4 c6 2.d4 d5) 10.c3 Nd7', true),
        image,
      ],
      opts,
    );
    expect(games(noProse.pgn)).toHaveLength(1);
    expect(noProse.pgn).toMatch(/10\. c3 Nd7/);

    // αρνητικό 2: φινάλε με base === 0 (1.Kb7) δεν κάνει reset με κινήσεις μόνο πιονιών (σύμβολα βασιλιά που χάθηκαν)
    const end: BookParagraph = { ...mid, diagram: { ...mid.diagram!, placement: 'n7/P7/2K5/8/3k4/8/8/8', id: 1 } };
    const noEnd = parseBook([heading('Chapter 1'), end, para('1.Kb7 Kc5 2.Kxa8 Kc6', true), para('1.e4 c6 2.d4 d5', true), image], opts);
    expect(games(noEnd.pgn)).toHaveLength(1);
  });

  it('και σε παρτίδα από διάγραμμα που μετρά από το «1.» και έχει κινήσεις: παράγραφος που αρχίζει με άνοιγμα (≥6 ημικινήσεις, με κομμάτι) που δεν παίζεται στη θέση του', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const ex = (placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: 'w', label: null, caption: '', id: 0 } });
    // πύργοι και βασιλιάδες: το «1.d4» δεν παίζεται στη θέση του διαγράμματος
    const res = parseBook([heading('Chapter 1'), ex('4r2k/7p/8/8/8/8/6PP/R6K'), para('1.Ra7 h6 2.Ra8', true), para('The following game shows the idea.'), para('1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5 Be7', true), image], opts);
    const gs = games(res.pgn);
    expect(gs).toHaveLength(2);
    expect(gs[0]).toMatch(/\[FEN "4r2k\//);
    expect(moves(gs[0])).toMatch(/1\. Ra7 h6 2\. Ra8/);
    expect(gs[1]).not.toMatch(/\[FEN /);
    expect(moves(gs[1])).toMatch(/^1\. d4 d5 2\. c4 e6 3\. Nc3 Nf6 4\. Bg5 Be7/);
  });

  it('όχι όταν το «1.» παίζεται στη θέση του διαγράμματος, όταν πριν από αυτό υπάρχει κείμενο, ή σε λιγότερες από 6 ημικινήσεις', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const ex = (placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: 'w', label: null, caption: '', id: 0 } });
    // λευκό πιόνι στο c2: το «1.c4» μπορεί να είναι κίνηση του παραδείγματος
    const c2 = parseBook([heading('Chapter 1'), ex('4r2k/7p/8/8/8/8/2P3PP/R6K'), para('1.Ra7 h6 2.Ra8', true), para('1.c4 e5 2.Nc3 Nf6 3.g3 d5', true), image], opts);
    expect(games(c2.pgn)).toHaveLength(1);
    const prose = parseBook([heading('Chapter 1'), ex('4r2k/7p/8/8/8/8/6PP/R6K'), para('1.Ra7 h6 2.Ra8', true), para('The game had begun 1.d4 d5 2.c4 e6 3.Nc3 Nf6.'), image], opts);
    expect(games(prose.pgn)).toHaveLength(1);
    const short = parseBook([heading('Chapter 1'), ex('4r2k/7p/8/8/8/8/6PP/R6K'), para('1.Ra7 h6 2.Ra8', true), para('1.d4 Nf6 2.c4', true), image], opts);
    expect(games(short.pgn)).toHaveLength(1);
  });

  it('imageRepair χαμηλής ανάλυσης: «_» ως αποσιωπητικά, «S»/«$» ως «5» μόνο σε κίνηση (ποτέ σε πρόζα), και διπλό PUA+CJK', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 d5 2.exdS Nf6 3.d4 3_xdS 4.c4 Nf6 5.Nf3 5._.g6 6.Nc3 Bg7 7.Be2 O-O 8.O-O b$', true),
        para('As aS and bS or cS cost $50, the eS-square stays plain prose.'),
        image,
      ],
      { title: 'T', author: '' },
    );
    expect(played(res.pgn)).toMatch(/2\. exd5 Nf6 3\. d4 Nxd5 4\. c4 Nf6 5\. Nf3 g6 6\. Nc3 Bg7 7\. Be2 O-O 8\. O-O b5/);
    expect(res.pgn).toContain('As aS and bS or cS cost $50, the eS-square stays plain prose.');
    // double PUA+CJK before capture ("1 盒xg1") and CJK before "S" ("1.点fS!")
    const d: BookParagraph = {
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement: '6k1/5ppp/8/8/8/8/5PPP/4R1rK', turn: 'w', label: null, caption: '', id: 0 },
    };
    const res2 = parseBook([heading('Chapter 1'), d, para('1.盒xg1 Kf8', true), image], { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(played(res2.pgn)).toMatch(/^1\. Rxg1 Kf8/);
  });

  it('δομικός καθαρισμός ψεύτικων επικεφαλίδων σε εικόνα (επαναλαμβανόμενο stamp ≥3 σελ., σκουπίδια, πεζή μέση πρότασης) χωρίς να χαλάει 2-γραμμο τίτλο', () => {
    const h = (text: string, page: number): BookParagraph => ({ page, indent: 0, heading: true, caption: false, runs: [{ text, main: false }], text });
    const p = (text: string, page: number, main = false): BookParagraph => ({ page, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
    const res = parseBook(
      [
        h('Chapter 1', 1),
        h('The Main Plan', 1),
        h('for White', 1), // 2nd title line (lowercase, immediately after heading) -> stays title
        p('1.e4 e5 2.Nf3 Nc6', 1, true),
        h('StampMark', 1),
        h('△8', 2),
        h('S', 2),
        h('following position: StampMark', 2),
        p('3.Bb5 a6', 2, true),
        h('StampMark', 2),
        h('4.Ba4 StampMark', 3),
        p('4...Nf6 5.O-O Be7', 3, true),
        h('StampMark', 3),
        image,
      ],
      { title: 'T', author: '' },
    );
    const gs = games(res.pgn);
    expect(gs).toHaveLength(1);
    expect(gs[0]).toContain('[White "1. The Main Plan for White"]');
    expect(played(gs[0])).toMatch(/^1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4 Nf6 5\. O-O Be7/);
  });

  it('κεφαλίδες παραδειγμάτων «N.M White-Black» (σφιχτή παύλα, μόνο σε imageText): πιάνει παίκτες, ποτέ όρους όπως «Semi-Slav» / «King-side»', () => {
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const diag: BookParagraph = {
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement: '6k1/5ppp/8/8/8/8/5PPP/R5K1', turn: 'w', label: null, caption: '', id: 0 },
    };
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('6.1 Alpha-Beta City 1924'),
        diag,
        para('20.Ra8#', true),
        para('7.2 C.Gamma-Delta Town 1985'),
        para('1.d4 d5 2.c4 e6', true),
        para('1.1 Semi-Slav 1990'),
        para('2.3 King-side Attack 1995'),
        image,
      ],
      opts,
    );
    const gs = games(res.pgn);
    expect(gs).toHaveLength(2);
    expect(gs[0]).toContain('[White "Alpha"]');
    expect(gs[0]).toContain('[Black "Beta"]');
    expect(gs[0]).toContain('[Site "City"]');
    expect(gs[0]).toContain('[Date "1924.??.??"]');
    expect(gs[0]).toContain('[Round "6.1"]');
    expect(gs[1]).toContain('[White "C.Gamma"]');
    expect(gs[1]).toContain('[Black "Delta"]');
    expect(gs[1]).toContain('[Site "Town"]');
    expect(gs[1]).not.toMatch(/\[White "Semi"/);
    expect(gs[1]).not.toMatch(/\[White "King"/);
  });

  it('αιχμαλωσίες χωρίς «x» σε απόσπασμα λίγων διακριτών σελίδων (π.χ. σ.38–39): ενεργοποιεί shortCaptures και για κολλημένες κινήσεις', () => {
    const pAt = (text: string, page: number, main = false): BookParagraph => ({
      page,
      indent: 0,
      heading: false,
      caption: false,
      runs: [{ text, main }],
      text,
    });
    // 2 distinct pages (38, 39) with 3 pawn captures without "x" (cd4, ed5, cd5) and a piece capture without "x" (4.Nd4)
    const slice = parseBook(
      [
        { ...heading('Chapter 1'), page: 38 },
        pAt('1.e4 c5 2.Nf3 e6 3.d4 cd4 4.Nd4 Nc6 5.Nc3 d5 6.ed5 ed5', 38, true),
        pAt('7.Be2 Nf6 8.O-O Be7', 39, true),
      ],
      { title: 'T', author: '' },
    );
    expect(slice.warnings).toHaveLength(0);
    expect(played(slice.pgn)).toMatch(/^1\. e4 c5 2\. Nf3 e6 3\. d4 cxd4 4\. Nxd4 Nc6 5\. Nc3 d5 6\. exd5 exd5 7\. Be2 Nf6 8\. O-O Be7/);

    // glued moves in imageText (3.d4cd44.Nd4 + 5...ed5) are counted after being split by imageRepair
    const glued = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4c52.Nf3e63.d4cd44.Nd4 d5 5.ed5ed5 6.Bb5+ Bd7', true),
        image,
      ],
      { title: 'T', author: '' },
    );
    expect(glued.warnings).toHaveLength(0);
    expect(played(glued.pgn)).toMatch(/^1\. e4 c5 2\. Nf3 e6 3\. d4 cxd4 4\. Nxd4 d5 5\. exd5 exd5 6\. Bb5\+ Bd7/);
  });

  it('αιχμαλωσίες χωρίς «x»: αρνητικοί έλεγχοι (Rbc8→bc8 στην 1η/8η γραμμή και κανονικό βιβλίο με «x» δεν ενεργοποιούν shortCaptures)', () => {
    // bc8 / bc1 without promotion "=" is never a pawn capture
    const rank18 = parseBook(
      [
        heading('Chapter 1'),
        para('1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5 Be7 5.e3 O-O 6.Nf3 Nbd7 7.Rc1 c6 8.Bd3', true),
        para('Notes mentioning bc8 and bc1 and fg8 without promotion.'),
      ],
      { title: 'T', author: '' },
    );
    expect(rank18.pgn).not.toMatch(/bxc8|bxc1|fxg8/);

    // in a normal snip with explicit "x" (cxd4, exd5), 2 coincidental pairs do not trigger shortCaptures
    const normal = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 c5 2.Nf3 e6 3.d4 cxd4 4.Nxd4 Nc6 5.Nc3 d5 6.exd5 exd5', true),
        para('Stray tokens bc4 and cd5 in prose should not turn shortCaptures on.'),
      ],
      { title: 'T', author: '' },
    );
    expect(normal.pgn).toContain('Stray tokens bc4 and cd5');
    expect(normal.pgn).not.toContain('bxc4');
  });

  it('λευκή κίνηση που χάθηκε ολόκληρη ανάμεσα σε δύο κινήσεις της κύριας γραμμής: τη βρίσκει η συνέχειά της', () => {
    // (το «2.Ke2» χάθηκε· μετά το «1...Nc5» το «2...Nd3» το επιτρέπουν πολλές κινήσεις, μόνο η 2.Ke2 και το 9.Kd1)
    const board: BookParagraph = { page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement: '1r6/p1r1k1p1/4p2p/N2p1p2/nPp5/2P1PP2/P1R2KPP/4R3', turn: 'b', label: null, caption: '', id: 0 } };
    const paras = [heading('Chapter 1'), board, para('1...Nc5!', true), para('A tactical idea: the knight heads for the weak square.'), para('2...Nd3 3.Rb1 Kd6 4.a4 g5 5.Rd2 Rbc8 6.b5 Rb8 7.Nb3 e5 8.Nc1 e4 9.Kd1 f4', true), image];
    const res = parseBook(paras, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(moves(games(res.pgn).find((g) => g.includes('[FEN')) ?? '')).toMatch(/^1\.{3} Nc5 \$1 2\. Ke2 Nd3 3\. Rb1 Kd6 .* 9\. Kd1 f4/);
    // (όχι όταν από τη χαμένη κίνηση έμεινε κομμάτι, «c3» από το «Rc3»: τότε η μόνη που ταιριάζει είναι συνήθως άλλη)
    const piece = [heading('Chapter 1'), board, para('1...Nc5! c3 2...Nd3 3.Rb1 Kd6 4.a4 g5 5.Rd2 Rbc8 6.b5 Rb8 7.Nb3 e5 8.Nc1 e4 9.Kd1 f4', true), image];
    const res2 = parseBook(piece, { title: 'T', author: '', trusted: () => true, fixed: () => true });
    expect(moves(games(res2.pgn).find((g) => g.includes('[FEN')) ?? '')).not.toMatch(/2\. Ke2/);
  });

  it('κολλημένο σύμβολο αξιολόγησης πριν από αριθμό κίνησης («Nc6∞6.g3», «d5!=7.f4»): χωρίζει καθαρά στο imageRepair', () => {
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('1.e4 c5 2.Nf3 e6 3.d4 cd4 4.Nd4 Nc6∞5.Nc3d5!=6.ed5ed5 7.Be2 Nf6↑8.O-O Be7', true),
        image,
      ],
      { title: 'T', author: '' },
    );
    expect(res.warnings).toHaveLength(0);
    expect(played(res.pgn)).toMatch(/^1\. e4 c5 2\. Nf3 e6 3\. d4 cxd4 4\. Nxd4 Nc6 \$13 5\. Nc3 d5 \$1 \$10 6\. exd5 exd5 7\. Be2 Nf6 \$37 8\. O-O Be7/);
  });

  it('σπασμένη χρονιά σε κεφαλίδα από εικόνα («Sunny Bay 201 1») και κολλημένο επώνυμο σε λύση άσκησης', () => {
    const diag = (id: number, label: string | null, placement: string, caption = ''): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement, turn: null, label, caption, id },
    });
    const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
    const res = parseBook(
      [
        heading('Chapter 1'),
        diag(0, '6', '6k1/5ppp/8/8/8/8/5PPP/R5K1'),
        para('Alpha – Beta, Old Town 1989'),
        diag(1, null, '6k1/5ppp/8/8/8/8/5PPP/3R2K1'),
        diag(2, '8', '6k1/5ppp/8/8/8/8/5PPP/4R1K1'),
        heading('Solutions'),
        para('6. Player One – Player Two, Sunny Bay 201 1 White needs more pieces. 20.Ra8#'),
        para('7. First Alpha – SecondBeta, Old Town 1989 20.Rd8# Note after 201 1.d4 is prose.'),
        para('8. Player Three – Player Four, New Town 2012 20.Re8#'),
        image,
      ],
      opts,
    );
    const gs = games(res.pgn);
    expect(gs).toHaveLength(3);
    expect(gs[0]).toContain('[Site "Sunny Bay"]');
    expect(gs[0]).toContain('[Date "2011.??.??"]');
    expect(gs[0]).toContain('{White needs more pieces.}');
    expect(played(gs[0])).toMatch(/20\. Ra8#/);
    // glued "SecondBeta" matched the untitled diagram "Alpha - Beta" without breaking "201 1.d4"
    expect(gs[1]).toContain('[White "Alpha, First"]');
    expect(gs[1]).toContain('[Black "Beta, Second"]');
    expect(gs[1]).toContain('[Date "1989.??.??"]');
    expect(gs[1]).not.toContain('2011.d4');
    expect(played(gs[1])).toMatch(/20\. Rd8#/);
  });

  it('εφεδρικό en passant στην πρώτη κίνηση άσκησης (μόνο όταν το διπλό βήμα ήταν νόμιμο) και ελληνικό «διαγράμματος» χωρίς ∓', () => {
    const exDiag = (label: string, placement: string): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement, turn: null, label, caption: '' },
    });
    const solPara = (runs: Array<{ text: string; main: boolean }>): BookParagraph => ({
      page: 2,
      indent: 0,
      heading: false,
      caption: false,
      runs,
      text: runs.map((r) => r.text).join(''),
    });
    // 1) Legal en passant: white pawn on f4, black on g4, empty f3 & f2 -> 20...gxf3?! legal with ep=f3, and 20...Ke7! main line
    // 2) Illegal en passant (f2 occupied by white knight, f2-f4 never happened) -> rejected (loose) and Greek comment keeps "διαγράμματος"
    // 3) Invalid en passant (horizontal pin on h4 king by a4 rook) -> rejected
    const res = parseBook(
      [
        heading('Exercises'),
        exDiag('1', '4k3/8/8/8/5Pp1/8/6P1/4K3'),
        exDiag('2', '4k3/8/8/8/5Pp1/8/5NP1/4K3'),
        exDiag('3', '8/8/8/8/R4Ppk/8/6P1/4K3'),
        heading('Solutions'),
        solPara([
          { text: '1. White A – Black B, City 2012 In the game Black played 20...gxf3?! 21.Kf2 and lost. Better was ', main: false },
          { text: '20...Ke7! 21.Kf2', main: true },
          { text: ' with edge μ', main: false },
        ]),
        solPara([{ text: '2. White C – Black D, City 2012 20...gxf3?! 21.Kf2', main: false }]),
        solPara([{ text: '3. White E – Black F, City 2012 20...gxf3?! 21.Kf2', main: false }]),
      ],
      { title: 'T', author: '' },
    );
    const gs = games(res.pgn);
    expect(gs).toHaveLength(3);
    // Exercise 1: legal ep FEN with f3, no loose warning, and standalone "μ" converted to "∓"
    expect(gs[0]).toContain('[FEN "4k3/8/8/8/5Pp1/8/6P1/4K3 b - f3 0 20"]');
    expect(gs[0]).not.toContain('δεν ταιριάζει');
    expect(gs[0]).toContain('20... gxf3');
    expect(gs[0]).toContain('20... Ke7');
    expect(gs[0]).toContain('with edge ∓');
    // Exercises 2 & 3: illegal en passant is rejected, and "διαγράμματος" never turns into "διαγρά∓∓ατος"
    expect(gs[1]).toContain('διαγράμματος');
    expect(gs[1]).not.toContain('διαγρά∓∓ατος');
    expect(gs[1]).not.toContain(' f3 ');
    expect(gs[2]).toContain('διαγράμματος');
    expect(gs[2]).not.toContain(' f3 ');
  });
});

describe('μάθηση συμβόλων εικόνας, αναμονές βαριάντας και επανένωση σπασμένης παρτίδας', () => {
  const diag = (id: number, placement: string, turn: 'w' | 'b' | null = null, page = 1): BookParagraph => ({
    page,
    indent: 0,
    heading: false,
    caption: false,
    runs: [],
    text: '',
    diagram: { placement, turn, label: null, caption: '', id },
  });

  it('σαχ («†») ξεχωρίζει αμφίσημο σύμβολο εικόνας (♗h2† vs ♘h2) και το 2ο πέρασμα μαθαίνει τα υπόλοιπα κομμάτια χωρίς «?»', () => {
    // =N, =B, =K, =Q, =R (visual image clusters U+E000..U+E004)
    // In the starting position (w), after 14.h3: both 14...♘h2 and 14...♗h2† are legal, but only ♗h2† gives check.
    // After 15.♔h1 (1 vote for =K) 15...♕h4, the 2nd pass reaches the rook moves 16...fd8, 17.e1 and learns =R.
    const start = '2rq1rk1/pb1n1ppN/3bp3/1pp5/3P2n1/P1NBP3/1PQ2PPP/R1B2RK1';
    const res = parseBook(
      [
        diag(0, start, 'w'),
        para('14.h3 h2†! 15.h1 h4 16.d5 fd8 17.e2 de5 18.e4!'),
        para('16.e4 xe4 17.xe4 f5 18.xe6† xh7 19.xd7 cxd4 20.exd4'),
        para('Note: 21.fe1 is also playable.'),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const g = games(res.pgn)[0];
    expect(moves(g)).toMatch(/14\. h3 Bh2\+ \$1 15\. Kh1 Qh4 16\. d5/);
    expect(moves(g)).toMatch(/16\.\.\. Rfd8 17\. Be2 Nde5 18\. e4 \$1/);
    expect(moves(g)).toMatch(/16\. Be4 Bxe4 17\. Qxe4 f5 18\. Qxe6\+ Kxh7 19\. Qxd7 cxd4 20\. exd4/);
    // the rook was learned on the 2nd pass, so no "?" appears in the comment
    expect(g).toContain('21.Rfe1');
    expect(g.replace(/\[[^\]]*\]/g, '')).not.toContain('?');
    // negative check: a spurious "+" on a non-check move does not block legality
    const resFakeCheck = parseBook(
      [diag(0, start, 'w'), para('14.h3 df6+ 15.xf6† xf6')],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    expect(moves(games(resFakeCheck.pgn)[0])).toMatch(/14\. h3 Ndf6 15\. Nxf6\+ Nxf6/);
  });

  it('το μεμονωμένο σύμβολο FIG_LONE (U+E0FF) δεν κλειδώνει από 1 μόνο ψήφο', () => {
    // 1.e4 e5 2.f3 (only N) 2...c6 3.b5 (only B): if it locked to N on the 1st vote, it would require only N
    const res = parseBook([heading('Chapter 1'), para('1.e4 e5 2.f3 c6 3.b5 a6 4.a4', true)], { title: 'T', author: '' });
    expect(moves(games(res.pgn)[0])).toMatch(/2\. Nf3 Nc6 3\. Bb5 a6 4\. Ba4/);
  });

  it('αδελφός κόμβος σε αναμονή (0 παιδιά) κερδίζει όταν η ανάλυση επιστρέφει μετά από παρέκβαση πολλών παραγράφων', () => {
    const N = '\uE000';
    const B = '\uE001';
    const res = parseBook(
      [
        heading('Chapter 1'),
        para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6`, true),
        // inside a variation (not mainTip!): 5.0-0 stays pending (0 children), while 5.d3 is analyzed in 2 paragraphs
        para(`4.${B}a4 ${N}f6 5.0-0 5.d3 ${B}c5 6.c3 d6 7.0-0 is a quiet alternative.`),
        para(`After 7...0-0 8.${N}bd2 b5 9.${B}b3 (5...b5 6.${B}b3 d6) White has a small edge.`),
        // 5...Be7 outside parentheses returns to 5.0-0 (which was waiting with 0 children), while (5...b5) inside parentheses stayed on 5.d3
        para(`5...${B}e7 6.Re1 b5 7.${B}b3`),
      ],
      { title: 'T', author: '' },
    );
    const g = moves(games(res.pgn)[0]);
    expect(g).toMatch(/5\. O-O \(5\. d3 Bc5 \(5\.\.\. b5 6\. Bb3 d6\) 6\. c3 d6/);
    expect(g).toMatch(/5\.\.\. Be7 6\. Re1 b5 7\. Bb3/);
    // negative check: does not jump over an intermediate analyzed variation back to an old 0-child reference
    const resNoLeap = parseBook(
      [
        heading('Chapter 1'),
        para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6`, true),
        para(`4.${B}a4 ${N}f6 5.c3 is covered later. 5.d3 ${B}c5 6.c3 d6 7.0-0`),
        para(`5.Qe2 b5 6.${B}b3 d6 7.c3`),
        para(`5...${B}e7 6.0-0 0-0`),
      ],
      { title: 'T', author: '' },
    );
    const g2 = moves(games(resNoLeap.pgn)[0]);
    expect(g2).toMatch(/\(5\. c3\s*\) \(5\. d3/);
    expect(g2).toMatch(/5\.\.\. b5 \(5\.\.\. Be7 6\. O-O O-O\)/);
  });

  it('κείμενο εικόνας: λέξη κολλημένη στον αριθμό της κίνησης («instead of3.♗c4») δεν κρύβει τη βαριάντα', () => {
    const N = '\uE000';
    const B = '\uE001';
    const res = parseBook([heading('Chapter 1'), para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 Instead of3.${B}c4 ${B}c5 White pins. 4.${B}a4 ${N}f6`, true)], { title: 'T', author: '' });
    const g = moves(games(res.pgn)[0]);
    expect(g).toMatch(/3\. Bb5 \( 3\. Bc4 Bc5 \) 3\.\.\. a6 4\. Ba4 Nf6/);
    // (και λέξη με κεφαλαίο, «If4.♗a4»)
    const cap1 = parseBook([heading('Chapter 1'), para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 If4.${B}xc6 dxc6 White wins a pawn? 4.${B}a4 ${N}f6`, true)], { title: 'T', author: '' });
    expect(moves(games(cap1.pgn)[0])).toMatch(/4\. Bxc6\b/);
    // (όχι η αιχμαλωσία πιονιού «exf4.»: είναι κίνηση)
    const cap = parseBook([heading('Chapter 1'), para(`1.e4 e5 2.f4 exf4 3.${N}f3 g5`, true)], { title: 'T', author: '' });
    expect(moves(games(cap.pgn)[0])).toMatch(/2\. f4 exf4 3\. Nf3 g5/);
  });

  it('κείμενο εικόνας: κίνηση χωρίς αριθμό στην αρχή νέας παραγράφου συνεχίζει βαριάντα που κόπηκε σε αλλαγή γραμμής', () => {
    const N = '\uE000';
    const Q = '\uE002';
    const res = parseBook(
      [
        heading('Chapter 1'),
        para(`1.e4 e5 2.${Q}h5 ${N}c6 3.${Q}xf7#`, true),
        para(`Instead 1.d4 d5 2.c4 e6 3.${N}a3`),
        para(`Bxa3 4.bxa3`),
      ],
      { title: 'T', author: '' },
    );
    expect(moves(games(res.pgn)[0])).toMatch(/3\. Na3 Bxa3 4\. bxa3/);
  });

  it('παρτίδα εικόνας με παίκτες που έσπασε από διάγραμμα (startPart + reset) επανενώνεται και κρατά το αποτέλεσμα', () => {
    const N = '\uE000';
    // Position after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0-0 Nf6 5.d4 (3 plies, squaresApart=8 > 6 -> forced startPart + reset -> joinGameParts!)
    const after5d4 = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2BPP3/5N2/PPP2PPP/RNBQ1RK1';
    // Unrelated position that cannot be bridged in 1..3 plies -> stays separate
    const unrelated = '6k1/5ppp/8/8/8/8/5PPP/3R2K1';
    const res = parseBook(
      [
        heading('Chapter 1'),
        para('Alpha One – Beta Two', true),
        para('North Town 2010'),
        para(`1.e4 e5 2.${N}f3 ${N}c6 3.Bc4 Bc5`, true),
        diag(0, after5d4, null),
        para(`5...exd4 6.e5 d5 0-1`, true),
        diag(1, unrelated, 'w'),
        para(`40.Rd8#`, true),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const gs = games(res.pgn);
    expect(gs).toHaveLength(2);
    expect(gs[0]).toContain('[White "One, Alpha"]');
    expect(gs[0]).toContain('[Black "Two, Beta"]');
    expect(gs[0]).toContain('[Result "0-1"]');
    expect(moves(gs[0])).toMatch(/3\. Bc4 Bc5 (?:4\. O-O Nf6 5\. d4|4\. d4 Nf6 5\. O-O) exd4 6\. e5 d5/);
    expect(moves(gs[1])).toMatch(/40\. Rd8#/);
  });

  it('αμφίσημο σύμβολο στο τέλος έντονης παραγράφου (c8) βλέπει μπροστά σε μη-έντονες συνέχειες και διαλέγει ♖c8 αντί ♗c8', () => {
    const N = '\uE000';
    const B = '\uE001';
    const Q = '\uE002';
    const K = '\uE003';
    const res = parseBook(
      [
        para(`1.d4 d5 2.c4 c6 3.${N}f3 ${N}f6 4.${N}c3 e6 5.e3 ${N}bd7 6.${B}d3 dxc4 7.${B}xc4 b5 8.${B}d3 ${B}d6 9.0-0 0-0 10.${Q}c2 ${B}b7 11.a3 \uE0FFc8`, true),
        para('This line was once considered dubious because of:'),
        para(`12.b4 c5!! 13.bxc5 ${B}xf3 14.cxd6 ${N}d5 15.gxf3 ${Q}g5† 16.${K}h1 ${Q}h5`),
      ],
      { title: 'T', author: '' },
    );
    const g = games(res.pgn)[0];
    expect(res.warnings).toHaveLength(0);
    expect(moves(g)).toMatch(/10\. Qc2 Bb7 11\. a3 Rc8 12\. b4 c5 \$3 13\. bxc5 Bxf3 14\. cxd6 Nd5 15\. gxf3 Qg5\+ 16\. Kh1 Qh5/);
    expect(g.replace(/\[[^\]]*\]/g, '')).not.toContain('?');
  });

  it('διάγραμμα που ταιριάζει κόμβο βαριάντας επιβιώνει καθαρής πρόζας και ψευδών έντονων, και καθαρίζει το hint μετά την 1η κίνηση', () => {
    const N = '\uE000';
    const B = '\uE001';
    // Position after 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0
    const after5OO = 'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1';
    const res = parseBook(
      [
        heading('Chapter 1'),
        para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6`, true),
        {
          page: 1,
          indent: 0,
          heading: false,
          caption: false,
          runs: [
            { text: `4.${B}a4 ${N}f6 5.0-0 `, main: false },
            // falsely bold variation 5.d3 that takes 1st place
            { text: `5.d3 ${B}c5 6.c3 d6`, main: true },
          ],
          text: `4.${B}a4 ${N}f6 5.0-0 5.d3 ${B}c5 6.c3 d6`,
        },
        // exact diagram of 5.0-0, followed by plain prose and falsely bold 5...Be7
        diag(0, after5OO, null),
        para('Black has a natural developing move here.'),
        para(`5...${B}e7 6.Re1 b5`, true),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const g = moves(games(res.pgn)[0]);
    expect(g).toMatch(/5\. O-O Be7 6\. Re1 b5|5\. d3 Bc5 6\. c3 d6\) 5\.\.\. Be7 6\. Re1 b5/);
    expect(g).not.toMatch(/5\. d3 Bc5 \(5\.\.\. Be7/);
  });

  it('ψευδώς έντονη εναλλακτική στην ίδια ημικίνηση δεν κλέβει το mainTip, και άδειο διάγραμμα εισαγωγής μηδενίζεται σε νέο «1.d4 Nf6» με κεφαλίδα παικτών', () => {
    const N = '\uE000';
    const B = '\uE001';
    // empty intro diagram (1.d4 is not legal here, whereas 1.Qa5 would be)
    const introBoard = '4k3/8/8/8/3P4/8/8/Q3K3';
    const res = parseBook(
      [
        heading('Chapter 1'),
        diag(0, introBoard, null),
        {
          page: 1,
          indent: 0,
          heading: false,
          caption: false,
          runs: [
            { text: 'Introductory remarks about dynamic play. ', main: false },
            { text: 'Alpha One – Beta Two', main: true },
          ],
          text: 'Introductory remarks about dynamic play. Alpha One – Beta Two',
        },
        para('South City 2011'),
        para(`1.d4 ${N}f6 2.c4 e6 3.${N}c3 ${B}b4 4.${B}g5`, true),
        // falsely bold 4.e3 at the same ply while 4.Bg5 is waiting (0 children) -> does not steal mainTip, so 4...h6 5.Bh4 continues 4.Bg5
        para(`4.e3 c5 5.${N}f3`, true),
        para(`4...h6 5.${B}h4`, true),
      ],
      { title: 'T', author: '', trusted: () => true, fixed: () => true },
    );
    const played = games(res.pgn).find((g) => g.includes('[White "One, Alpha"]'))!;
    expect(played).toBeDefined();
    expect(played).toContain('[Black "Two, Beta"]');
    expect(played).toContain('[Site "South City"]');
    expect(played).toContain('[Date "2011.??.??"]');
    expect(moves(played)).toMatch(/4\. Bg5 \(4\. e3 c5 5\. Nf3\) 4\.\.\. h6 5\. Bh4/);
  });

  it('reconcileMainline: προωθεί την αληθινή συνεχή bold κύρια γραμμή (12.Ng5) πάνω από ψευδώς έντονη 1-move βαριάντα (12.b4)', () => {
    const N = '\uE0A0';
    const B = '\uE0B0';
    const R = '\uE0C0';
    const Q = '\uE0D0';
    const mainMoves = (g: string) => {
      let s = moves(g);
      for (let prev = ''; prev !== s; ) (prev = s), (s = s.replace(/\([^()]*\)/g, ''));
      return s.replace(/\s+/g, ' ').trim();
    };
    const paraRuns = (...runs: Array<{ text: string; main: boolean }>): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs,
      text: runs.map((r) => r.text).join(''),
    });
    const res = parseBook(
      [
        heading('Game 1'),
        para(`1.d4 d5 2.c4 c6 3.${N}f3 ${N}f6 4.${N}c3 e6 5.e3 ${N}bd7 6.${B}d3 dxc4 7.${B}xc4 b5 8.${B}d3 ${B}d6 9.0-0 0-0 10.${Q}c2 ${B}b7 11.a3 ${R}c8`, true),
        para('This line was once thought insufficient because of:'),
        // fake bold only on 12.b4 with non-bold continuation
        paraRuns({ text: '12.b4 ', main: true }, { text: `c5 13.bxc5 ${B}xf3 14.cxd6`, main: false }),
        // the true bold main line (≥ 3 consecutive bold nodes)
        para(`12.${N}g5 c5!`, true),
        para(`13.${N}xh7`, true),
        para(`13...${N}g4!`, true),
        para(`14.f4`, true),
      ],
      { title: 'T', author: '' },
    );
    const g = games(res.pgn)[0];
    expect(mainMoves(g)).toMatch(/11\. a3 Rc8 12\. Ng5\b.*c5.*13\. Nxh7 Ng4.*14\. f4/);
    expect(moves(g)).toMatch(/\(12\. b4 c5 13\. bxc5 Bxf3 14\. cxd6\)/);
  });

  it('εισαγωγική φράση βαριάντας («Instead…») δεν κλέβει κύρια γραμμή από υπάρχουσα κίνηση και κρατά τη βαριάντα ενιαία', () => {
    const N = '\uE0A0';
    const B = '\uE0B0';
    const R = '\uE0C0';
    const paraRuns = (...runs: Array<{ text: string; main: boolean }>): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs,
      text: runs.map((r) => r.text).join(''),
    });
    const res = parseBook(
      [
        heading('Game 1'),
        para(`1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 a6 4.${B}a4 ${N}f6 5.0-0 ${B}e7`, true),
        paraRuns(
          { text: `6.${R}e1? Weak. Instead White could play `, main: false },
          { text: `6.d4 `, main: true },
          { text: `exd4 7.e5 ${N}e4`, main: false },
          { text: `. 6...b5 7.${B}b3`, main: false },
        ),
      ],
      { title: 'T', author: '' },
    );
    const g = games(res.pgn)[0];
    expect(moves(g)).toMatch(/6\. Re1 \$2.*\(.*6\. d4 exd4 7\. e5 Ne4\).*6\.\.\. b5 7\. Bb3/);
  });

  it('multi-candidate scoring: 14...cxd4 15.exd4?! μπαίνει κάτω από το waiting mainTip (14.f4) με diagram/probe lookahead, όχι κάτω από 14.h3', () => {
    const N = '\uE0A0';
    const B = '\uE0B0';
    const R = '\uE0C0';
    const Q = '\uE0D0';
    const K = '\uE0E0';
    const res = parseBook(
      [
        heading('Game 1'),
        para(`1.d4 d5 2.c4 c6 3.${N}f3 ${N}f6 4.${N}c3 e6 5.e3 ${N}bd7 6.${B}d3 dxc4 7.${B}xc4 b5 8.${B}d3 ${B}d6 9.0-0 0-0 10.${Q}c2 ${B}b7 11.a3 ${R}c8 12.${N}g5 c5! 13.${N}xh7 ${N}g4! 14.f4`, true),
        // variation 14.h3 with reply 14...Bh2+!
        para(`14.h3 ${B}h2+! 15.${K}h1 ${Q}h4 16.${B}e4 ${B}xe4 17.${Q}xe4 f5`),
        // return to 14...cxd4 15.exd4?! (playable after both 14.h3 and 14.f4; 14.f4 is waiting and matches b) 16.h3!)
        para(`14...cxd4 15.exd4?! After this natural move White could also play 15.${N}xf8 ${B}xf8.`),
        para(`a) 16.exd4? ${N}df6`),
        para(`b) 16.h3 dxc3 17.hxg4 ${N}f6`),
      ],
      { title: 'T', author: '' },
    );
    const g = games(res.pgn)[0];
    expect(moves(g)).not.toMatch(/14\. h3 cxd4/);
    expect(moves(g)).toMatch(/14\. f4.*14\.\.\. cxd4.*15\. exd4/);
    expect(moves(g)).toMatch(/16\. h3 dxc3 17\. hxg4 Nf6/);
    expect(res.stats.unplaced).toBe(0);
  });

  it('OCR SAN recovery: γυμνό xd4+, αδύνατο πιόνι στην 1η γραμμή (f1 -> Kf1), σαχ «t» (Qh5t=) και χαμένο 1ο ψηφίο (6...Kh8 -> 16...Kh8)', () => {
    const B = '\uE0B0';
    const Q = '\uE0D0';
    const K = '\uE0E0';
    const diag = (placement: string, turn: 'w' | 'b'): BookParagraph => ({
      page: 1,
      indent: 0,
      heading: false,
      caption: false,
      runs: [],
      text: '',
      diagram: { placement, turn, label: null, caption: '' },
    });
    // 1) 1st line "16.f1" -> 16.Kf1 (only legal piece) + "Qh5t=" -> Qh5+
    const r2 = parseBook(
      [
        diag('r3k3/6pp/8/8/3p4/8/5PPP/3QK3', 'w'),
        para(`15.${Q}h5t= ${K}f8 16.f1`, true),
      ],
      { title: 'R2', author: '' },
    );
    expect(r2.pgn).toContain('15. Qh5+');
    expect(r2.pgn).toContain('16. Kf1');

    // 2) bare capture "xd4+" + missing 1st digit of move number ("6...Kh8 17.Qd2" -> 16...Kh8 17.Qd2)
    const r3 = parseBook(
      [
        diag('6k1/5ppp/8/2b5/3P2b1/8/4B1PP/3Q2K1', 'w'),
        para(`15.${B}xg4 xd4+ 16.${K}h1 6...${K}h8 17.${Q}d2`, true),
      ],
      { title: 'R3', author: '' },
    );
    expect(r3.pgn).toContain('15. Bxg4 Bxd4+ 16. Kh1 Kh8 17. Qd2');
    expect(r3.stats.unplaced).toBe(0);
  });

  it('scoreImageCands: το οπτικό hint κομματιού σπάει ισοπαλία γονέα (20.Bxc3 20...Nxf3 αντί 19...f5 20.Bxc3 20...Qxf3+)', () => {
    const N = '\uE0A0';
    const B = '\uE0B0';
    const R = '\uE0C0';
    const Q = '\uE0D0';
    const K = '\uE0E0';
    const res = parseBook(
      [
        heading('Game 1'),
        para(`1.d4 d5 2.c4 c6 3.${N}f3 ${N}f6 4.${N}c3 e6 5.e3 ${N}bd7 6.${B}d3 dxc4 7.${B}xc4 b5 8.${B}d3 ${B}d6 9.0-0 0-0 10.${Q}c2 ${B}b7 11.a3 ${R}c8`, true),
        para(`12.b4 12...c5!! 13.bxc5 ${B}xf3 14.cxd6 14...${N}d5 15.gxf3 ${Q}g5+ 16.${K}h1 ${Q}h5 17.${B}xh7+ 17...${K}h8 18.${B}e4 ${N}xc3 19.${B}d2 Note: Black could play 19...f5 quietly. Better is 19...${N}e5!! 20.dxe5 Sharp. Probably 20.${B}xc3, accepting that 20...${N}xf3 draws, is safer. 20...${N}xe4 21.${Q}xe4 ${R}c4`),
      ],
      { title: 'T', author: '' },
    );
    const m = moves(games(res.pgn)[0]);
    expect(res.stats.unplaced).toBe(0);
    expect(m).toMatch(/19\.\.\. Ne5 \$3 \(\s*19\.\.\. f5\s*\)/);
    expect(m).toMatch(/20\. dxe5 \(\s*20\. Bxc3 Nxf3\s*\) 20\.\.\. Nxe4/);
    expect(m).not.toContain('Qxf3');
  });
});

describe('οι παίκτες μιας παρτίδας μένουν στη δική της παρτίδα (βιβλίο από εικόνα)', () => {
  const N = '\uE000';
  const B = '\uE001';
  const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
  const diag = (id: number, placement: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn: 'w', label: null, caption: '', id } });
  // ένα τέλος (πύργος και τρία πιόνια ο καθένας) και μια θέση ανοίγματος, μετά το 1.e4 e5 2.Nf3 Nc6
  const end = '6k1/5ppp/8/8/8/8/5PPP/3R2K1';
  const opening = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R';
  const header = (g: string) => g.split(/\n(?!\[)/)[0];
  // (η επικεφαλίδα αμέσως μετά το «Chapter 1» είναι ο τίτλος του κεφαλαίου· το κείμενο με τα σύμβολα το κάνει βιβλίο από εικόνα)
  const chapter = [heading('Chapter 1'), heading('Simple endings'), para(`Compare 1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 in the opening.`)];

  it('canFollow: τα πιόνια δεν γυρίζουν πίσω και τα κομμάτια δεν πληθαίνουν χωρίς προαγωγή', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
    const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
    expect(canFollow(start, e4)).toBe(true);
    expect(canFollow(e4, start)).toBe(false);
    expect(canFollow(opening, end)).toBe(true);
    expect(canFollow(end, opening)).toBe(false);
    // δεύτερη βασίλισσα: με ένα πιόνι λιγότερο (προαγωγή), όχι χωρίς
    expect(canFollow('4k3/P7/8/8/8/8/8/4K3', 'Q3k3/8/8/8/8/8/8/4K3')).toBe(true);
    expect(canFollow('4k3/8/8/8/8/8/8/3QK3', 'Q3k3/8/8/8/8/8/8/3QK3')).toBe(false);
    // το πιόνι του e4 στο d5 (αιχμαλωσία), όχι στο d3· του μαύρου από το e7 στο e5, όχι πίσω
    expect(canFollow('4k3/8/8/8/4P3/8/8/4K3', '4k3/8/8/3P4/8/8/8/4K3')).toBe(true);
    expect(canFollow('4k3/8/8/8/4P3/8/8/4K3', '4k3/8/8/8/8/3P4/8/4K3')).toBe(false);
    expect(canFollow('4k3/4p3/8/8/8/8/8/4K3', '4k3/8/8/4p3/8/8/8/4K3')).toBe(true);
    expect(canFollow('4k3/8/8/4p3/8/8/8/4K3', '4k3/4p3/8/8/8/8/8/4K3')).toBe(false);
  });

  it('διάγραμμα που δεν μπορεί να είναι θέση της ίδιας παρτίδας: άλλο παράδειγμα, χωρίς τους παίκτες, τον τόπο και τη χρονιά', () => {
    const res = parseBook(
      [heading('Chapter 1'), para('Alpha One – Beta Two', true), para('North Town 2010'), diag(0, end), para('1.Rd8#', true), diag(1, opening), para(`3.${N}c3 ${N}f6 4.${N}xe5`, true)],
      opts,
    );
    const gs = games(res.pgn);
    const first = gs.find((g) => g.includes(`[FEN "${end} w`))!;
    const next = gs.find((g) => g.includes(`[FEN "${opening} w`))!;
    expect(header(first)).toContain('[White "One, Alpha"]');
    expect(header(first)).toContain('[Site "North Town"]');
    expect(moves(first)).toMatch(/1\. Rd8#/);
    expect(moves(next)).toMatch(/3\. Nc3 Nf6 4\. Nxe5/);
    expect(header(next)).not.toMatch(/Alpha|Beta|North Town|2010/);
  });

  it('επικεφαλίδα που είναι γραμμή παικτών: παρτίδα με παίκτες, τόπο και χρονιά, όχι ενότητα για τα επόμενα παραδείγματα', () => {
    for (const [line, white, black] of [
      ['A.Alpha–B.Beta', 'A.Alpha', 'B.Beta'],
      ['A.Alpha-B.Beta', 'A.Alpha', 'B.Beta'],
      // (δύο επώνυμα μόνο με τον τόπο και τη χρονιά στην επόμενη γραμμή)
      ['Alpha-Beta', 'Alpha', 'Beta'],
    ]) {
      const res = parseBook([...chapter, heading(line), para('North Town 2010'), diag(0, end), para('1.Rd8#', true), diag(1, opening), para(`3.${N}c3 ${N}f6 4.${N}xe5`, true)], opts);
      const gs = games(res.pgn);
      const first = gs.find((g) => g.includes(`[FEN "${end} w`))!;
      const next = gs.find((g) => g.includes(`[FEN "${opening} w`))!;
      expect(header(first)).toContain(`[White "${white}"]`);
      expect(header(first)).toContain(`[Black "${black}"]`);
      expect(header(first)).toContain('[Site "North Town"]');
      expect(header(first)).toContain('[Date "2010.??.??"]');
      expect(moves(first)).toMatch(/1\. Rd8#/);
      expect(header(next)).not.toMatch(/Alpha|Beta|North Town|2010/);
    }
    // χωρίς τον τόπο και τη χρονιά, δύο επώνυμα μένουν επικεφαλίδα
    const plain = parseBook([...chapter, heading('Alpha-Beta'), diag(0, end), para('1.Rd8#', true)], opts);
    expect(games(plain.pgn).find((g) => g.includes(`[FEN "${end} w`))).toContain('[Black "Alpha-Beta"]');
  });

  it('όνομα συνθέτη τυπωμένο μεγαλύτερο: κείμενο της θέσης του, και η λύση διαβάζεται σε αυτήν', () => {
    // ματ σε δύο: 1.Qg5 Kh7 2.Qg7#
    const mate2 = '7k/8/5K2/8/8/8/8/6Q1';
    const res = parseBook([...chapter, diag(0, mate2), heading('T.Author'), para('1.Qg5 Kh7 2.Qg7#', true)], opts);
    const g = games(res.pgn).find((x) => x.includes(`[FEN "${mate2} w`))!;
    expect(g).toContain('T.Author');
    expect(moves(g)).toMatch(/1\. Qg5 Kh7 2\. Qg7#/);
    expect(res.pgn).not.toContain('[Black "T.Author"]');
  });

  it('τίτλος παραδείγματος («Example 1») κάτω από το διάγραμμα και την ετικέτα του: η λύση διαβάζεται στη θέση του', () => {
    const mate2 = '7k/8/5K2/8/8/8/8/6Q1';
    const other = '6k1/5ppp/8/8/8/8/5PPP/3R2K1';
    // (και σκουπίδια της μαύρης λωρίδας, «CGEE», όταν η λύση από κάτω παίζεται στη θέση· όχι όταν δεν παίζεται)
    for (const title of ['Example 1', 'Example1', 'CGEE']) {
      const res = parseBook([...chapter, diag(0, mate2), para('Diagram 3-4'), heading(title), para('1.Qg5 Kh7 2.Qg7#', true), diag(1, other), para('1.Rd8#', true)], opts);
      const g = games(res.pgn).find((x) => x.includes(`[FEN "${mate2} w`))!;
      expect(moves(g)).toMatch(/1\. Qg5 Kh7 2\. Qg7#/);
    }
  });

  it('σύντομη επικεφαλίδα κάτω από διάγραμμα που η λύση από κάτω δεν παίζεται σε αυτό: μένει ενότητα', () => {
    const mate2 = '7k/8/5K2/8/8/8/8/6Q1';
    const res = parseBook([...chapter, diag(0, mate2), heading('Other Section'), para('1.e4 e5 2.Nf3 Nc6', true)], opts);
    expect(res.pgn).toContain('[Black "Other Section"]');
  });
});

describe('το αποτέλεσμα μιας παρτίδας που τελειώνει σε ματ (βιβλίο από εικόνα)', () => {
  const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
  const diag = (placement: string, turn: 'w' | 'b'): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn, label: null, caption: '', id: 0 } });
  // (το κείμενο με τα σύμβολα κάνει το βιβλίο βιβλίο από εικόνα)
  const chapter = [heading('Chapter 1'), heading('Simple endings'), para('Compare 1.e4 e5 2.f3 c6 3.b5 in the opening.')];
  const result = (placement: string, turn: 'w' | 'b', line: string) => {
    const res = parseBook([...chapter, para('Alpha One – Beta Two', true), para('North Town 2010'), diag(placement, turn), para(line, true)], opts);
    return /\[Result "([^"]+)"\]/.exec(games(res.pgn).find((g) => g.includes(`[FEN "${placement} ${turn}`))!)?.[1];
  };

  it('από τη σειρά στη θέση του ματ, και όταν η παρτίδα αρχίζει με τον Μαύρο', () => {
    // ο Μαύρος παίζει και κάνει ματ: 1...Ra1#· ο Λευκός: 1.Rd8#
    expect(result('r5k1/5ppp/8/8/8/8/5PPP/6K1', 'b', '1...Ra1#')).toBe('0-1');
    expect(result('6k1/5ppp/8/8/8/8/5PPP/3R2K1', 'w', '1.Rd8#')).toBe('1-0');
  });
});

describe('η πηγή μιας θέσης σε δική της γραμμή κάτω από το διάγραμμα (βιβλίο από εικόνα)', () => {
  const N = '';
  const B = '';
  const opts = { title: 'T', author: '', trusted: () => true, fixed: () => true };
  const diag = (id: number, placement: string, turn: 'w' | 'b' = 'w'): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [], text: '', diagram: { placement, turn, label: null, caption: '', id } });
  const end = '6k1/5ppp/8/8/8/8/5PPP/3R2K1';
  // ο Μαύρος παίζει και κάνει ματ: 1...Ra1#
  const mate = 'r5k1/5ppp/8/8/8/8/5PPP/6K1';
  const header = (g: string) => g.split(/\n(?!\[)/)[0];
  const chapter = [heading('Chapter 1'), heading('Simple endings'), para(`Compare 1.e4 e5 2.${N}f3 ${N}c6 3.${B}b5 in the opening.`)];
  const game = [para('Alpha One – Beta Two', true), para('North Town 2010'), diag(0, end), para('1.Rd8#', true)];

  for (const line of ['Gamma 1998', 'Gamma1998', 'C.Gamma 1998']) {
    it(`«${line}» ανάμεσα στο διάγραμμα και στην πρώτη κίνηση: ο Λευκός και η χρονιά, όχι σχόλιο`, () => {
      const res = parseBook([...chapter, ...game, diag(1, mate, 'b'), para(''), para(line), para('1...Ra1#', true)], opts);
      const g = games(res.pgn).find((x) => x.includes(`[FEN "${mate} b`))!;
      expect(header(g)).toContain(`[White "${line.replace(/\s?1998$/, '')}"]`);
      expect(header(g)).toContain('[Black "?"]');
      expect(header(g)).toContain('[Date "1998.??.??"]');
      expect(header(g)).not.toMatch(/Alpha|Beta|North Town/);
      expect(moves(g)).toMatch(/1\.\.\. Ra1#/);
      expect(moves(g)).not.toContain('Gamma');
    });
  }

  it('όχι μετά από κείμενο, ούτε πριν από κείμενο χωρίς κινήσεις', () => {
    for (const body of [
      [diag(1, mate, 'b'), para('Black to move wins.'), para('Gamma 1998'), para('1...Ra1#', true)],
      [diag(1, mate, 'b'), para('Gamma 1998'), para('Black to move wins.'), para('1...Ra1#', true)],
    ]) {
      const g = games(parseBook([...chapter, ...game, ...body], opts).pgn).find((x) => x.includes(`[FEN "${mate} b`))!;
      expect(header(g)).not.toContain('[White "Gamma"]');
      expect(g).toContain('Gamma');
    }
  });
});
