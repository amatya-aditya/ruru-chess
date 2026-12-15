/** Book to database: tokens, symbols, plan arrows, and the move tree built from book paragraphs. */
import { describe, expect, it } from 'vitest';
import { commentShapes, nagsOf, parseBook, tokenize, type BookParagraph } from '../src/core/bookparse.ts';
import { squareName } from '../src/core/chess.ts';
import { writeGame } from '../src/core/pgn.ts';

const shapes = (text: string, fen: string) => commentShapes(text, fen).map((s) => s.color + squareName(s.from) + (s.from === s.to ? '' : squareName(s.to)));

const para = (text: string, main = false, page = 1): BookParagraph => ({ page, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
const heading = (text: string): BookParagraph => ({ ...para(text), heading: true });

describe('Βιβλίο σε βάση', () => {
  it('προαγωγή σε παρένθεση («5.bxa8(♕) gxh1(♕)», «(Q)», «(N)»): δεν ανοίγει βαριάντα', () => {
    const line = (w: string, b: string) =>
      parseBook([heading('Chapter 1'), para(`1.a4 h5 2.a5 h4 3.a6 h3 4.axb7 hxg2 5.bxa8${w} gxh1${b} 6.Nf3`, true)], { title: 'T', author: '' }).pgn.replace(/\s+/g, ' ');
    expect(line('(♕)', '(♕)')).toContain('5. bxa8=Q gxh1=Q 6. Nf3');
    expect(line('(Q)', '(Q)')).toContain('5. bxa8=Q gxh1=Q 6. Nf3');
    expect(line('(N)', '(R)')).toContain('5. bxa8=N gxh1=R 6. Nf3');
  });

  it('οι κινήσεις με αριθμούς, αποσιωπητικά και σύμβολα γίνονται λεκτικές μονάδες', () => {
    const moves = tokenize([{ text: '15.Nxe4 [15.h3N 15...Ne2+ 16.Kh2] 0-0 e8=Q', main: false }]).filter((t) => t.k === 'move');
    expect(moves.map((t) => (t.k === 'move' ? `${t.num ?? ''}${t.black ? 'b' : ''}:${t.san}` : ''))).toEqual(['15:Nxe4', '15:h3', '15b:Ne2', '16:Kh2', ':0-0', ':e8=Q']);
    // "h3N" is h3 with novelty annotation, not a promotion
    const h3 = moves[1];
    expect(h3.k === 'move' && nagsOf(h3.nags, true)).toEqual([146]);
  });

  it('τα σύμβολα αξιολόγησης γίνονται NAG ανάλογα με το χρώμα', () => {
    expect(nagsOf('!?', true)).toEqual([5]);
    expect(nagsOf('²', true)).toEqual([14]);
    expect(nagsOf('+–', false)).toEqual([18]);
    expect(nagsOf('?!μ', false)).toEqual([6, 17]);
    // development, time, compensation: belongs to the mover; zugzwang: belongs to the opponent (side to move)
    expect(nagsOf('⟳', true)).toEqual([32]);
    expect(nagsOf('↻', false)).toEqual([33]);
    expect(nagsOf('⊕', false)).toEqual([139]);
    expect(nagsOf('⨁', true)).toEqual([138]);
    expect(nagsOf('⨀', true)).toEqual([23]);
    expect(nagsOf('⊙', false)).toEqual([22]);
    expect(nagsOf('=/∞', true)).toEqual([44]);
    expect(nagsOf('⯹', false)).toEqual([45]);
    expect(nagsOf('!=∞', false)).toEqual([1, 45]);
    // ASCII and ChessBase fonts
    expect(nagsOf('+=', true)).toEqual([14]);
    expect(nagsOf('=+', false)).toEqual([15]);
    expect(nagsOf('~', true)).toEqual([13]);
    expect(nagsOf('÷', true)).toEqual([13]);
    expect(nagsOf('=', true)).toEqual([10]);
  });

  it('σύμβολα χωρισμένα με κενό από την κίνηση και σύμβολα πριν από την κίνηση', () => {
    const moves = (text: string) => tokenize([{ text, main: false }]).flatMap((t) => (t.k === 'move' ? [`${t.pre ?? ''}${t.san}:${t.nags}`] : []));
    expect(moves('22.Bxf8 ⟳ Kxf8 23.Qd2 =/∞')).toEqual(['Bxf8:⟳', 'Kxf8:', 'Qd2:=/∞']);
    expect(moves('22.Bxf8 +/= Kxf8 23.Qd2 ⊕;')).toEqual(['Bxf8:+/=', 'Kxf8:', 'Qd2:⊕']);
    // standalone "=": at the end of a sentence or variation, not inline in prose
    expect(moves('15.Nf3 =.')).toEqual(['Nf3:=']);
    expect(moves('(15.Nf3 =)')).toEqual(['Nf3:=']);
    expect(moves('1.e4 = 1.d4')).toEqual(['e4:', 'd4:']);
    // "⌓" (better is) before the move, including with no space
    expect(moves('15.Nd2? ⌓ 15.Nf3')).toEqual(['Nd2:?', '⌓Nf3:']);
    expect(moves('15.Nd2? (⌓15.Nf3!)')).toEqual(['Nd2:?', '⌓Nf3:!']);
    expect(moves('15.Nd2? ≤ 15.Nf3')).toEqual(['Nd2:?', '≤Nf3:']);
    // attached to the end of the previous move is not a prefix (text extraction emits "≤" on ⇄)
    expect(moves('2.Bd2 d5≤ 3.Nc3')).toEqual(['Bd2:', 'd5:', 'Nc3:']);
    expect(moves('4.e4≤ d5')).toEqual(['e4:', 'd5:']);
    // "∆ Bc5": "with the idea" stays text; Greek "Δ" inside prose or a header tag is unchanged
    expect(moves('2.Nf3 ∆ Bc5 2...Nc6')).toEqual(['Nf3:', 'Nc6:']);
    expect(moves('2.Nf3 ∆Bc5')).toEqual(['Nf3:']);
    expect(moves('Δ) 12.Nf3 Δεν 12...Nc6')).toEqual(['Nf3:', 'Nc6:']);
    // prose word matching an Object.prototype property name: not a prefix
    expect(moves('the constructor 12.Nf3 toString 12...Nc6')).toEqual(['Nf3:', 'Nc6:']);
  });

  it('«+—», «—+»: το μείον με μεγάλη παύλα, όχι η παύλα που ανοίγει φράση μετά από σαχ', () => {
    const moves = (text: string) => tokenize([{ text, main: false }]).flatMap((t) => (t.k === 'move' ? [`${t.san}:${t.nags}`] : []));
    expect(moves('17.h3+— Nf6 18.Rd1!—+')).toEqual(['h3:+−', 'Nf6:', 'Rd1:!−+']);
    expect(moves('22.Bxf8 +— Kxf8 23.Qd2 —/+')).toEqual(['Bxf8:+−', 'Kxf8:', 'Qd2:−/+']);
    expect(nagsOf('!−+', false)).toEqual([1, 19]);
    // check followed by a phrase: not an evaluation
    expect(moves('25.Rxh7+—a typical sacrifice. 25...Kxh7')).toEqual(['Rxh7:', 'Kxh7:']);
  });

  it('«+=» κολλητά: σαχ και «=» αν η κίνηση δίνει σαχ, αλλιώς ⩲· το πρόθεμα «⌓» γίνεται NAG της κίνησης', () => {
    const pgn = (...ps: Array<string | BookParagraph>) =>
      parseBook([heading('Chapter 1 – Test'), ...ps.map((p) => (typeof p === 'string' ? para(p, true) : p))], { title: 'Test', author: '', shapes: false }).pgn.replace(/\s+/g, ' ');
    expect(pgn('1.e4 f6 2.Qh5+= g6')).toContain('2. Qh5+ $10 g6');
    expect(pgn('1.e4 e5 2.Nf3+= Nc6')).toContain('2. Nf3 $14 Nc6');
    expect(pgn('1.e4 f6 2.Qh5+ += g6')).toContain('2. Qh5+ $14 g6');
    expect(pgn('1.e4 e5 2.Nf3 Nc6 3.Bc4?!', para('⌓3.Bb5 a6 is the Spanish.'), '3...Bc5')).toContain('3. Bc4 $6 (3. Bb5 $142 a6 {is the Spanish.}) 3... Bc5');
    expect(pgn('1.e4 e5 2.Nf3 ∆ Bc5 2...Nc6 3.Bb5 =/∞')).toContain('2. Nf3 {∆ Bc5} 2... Nc6 3. Bb5 $44');
    // "≤" attached to the end of a move: neither a NAG for the next move nor a comment breaking the turn ("Nc6" without move number)
    expect(pgn('1.e4 e5 2.Nf3≤ Nc6 3.Bb5')).toContain('2. Nf3 Nc6 3. Bb5');
    expect(pgn('1.e4 e5 2.Nf3 Nc6 with ⯹ for the pawn.')).toContain('{with =/∞ for the pawn.}');
  });

  it('↑ → ⇄ για όποιον έπαιξε την κίνηση, και σε παρτίδα από διάγραμμα με τα μαύρα να παίζουν', () => {
    const diagram = (turn: 'w' | 'b'): BookParagraph => ({ ...para(''), diagram: { placement: '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1', turn, label: null, caption: '' } });
    const pgn = (d: BookParagraph, text: string) => parseBook([heading('Chapter 1 – Test'), d, para(text, true)], { title: 'Test', author: '', shapes: false }).pgn.replace(/\s+/g, ' ');
    expect(pgn(diagram('b'), '25...Kf8↑ 26.Kf1→ Ke7 27.Ke2⇄')).toContain('25... Kf8 $37 26. Kf1 $40 Ke7 27. Ke2 $132');
    expect(pgn(diagram('w'), '25.Kf1→ Kf8↑ 26.Ke2')).toContain('25. Kf1 $40 Kf8 $37 26. Ke2');
  });

  it('κωδικοί των γραμματοσειρών SemFig: «‚» →, «ƒ» ↑, «„» ⇄, «‰» ⟳, όπως τους σχεδιάζει η γραμματοσειρά', () => {
    expect([nagsOf('ƒ', true), nagsOf('ƒ', false)]).toEqual([[36], [37]]);
    expect([nagsOf('„', true), nagsOf('„', false)]).toEqual([[132], [133]]);
    expect([nagsOf('‚', true), nagsOf('‰', true), nagsOf('‰', false)]).toEqual([[40], [32], [33]]);
    const pgn = (text: string) => parseBook([heading('Chapter 1 – Test'), para(text, true)], { title: 'Test', author: '', shapes: false }).pgn.replace(/\s+/g, ' ');
    expect(pgn('1.e4 e5 2.Nf3ƒ Nc6„ 3.Bb5‰ a6‚')).toContain('2. Nf3 $36 Nc6 $133 3. Bb5 $32 a6 $41');
  });

  it('σύμβολο σε άλλη γραμματοσειρά, κολλητά στην κίνηση: της κίνησης, όχι σχόλιο', () => {
    const moves = (runs: Array<[string, boolean]>) => tokenize(runs.map(([text, main]) => ({ text, main }))).flatMap((t) => (t.k === 'move' ? [`${t.san}:${t.nags}`] : []));
    // "7.Kf7" bold, "ʘ" in the symbol font, " 7...Kh7" bold
    expect(moves([['6.Kf8! Kh6 7.Kf7', true], ['ʘ', false], [' 7...Kh7 8.Ke6', true]])).toEqual(['Kf8:!', 'Kh6:', 'Kf7:ʘ', 'Kh7:', 'Ke6:']);
    expect(moves([['2.Kf5!', true], ['ʘ', false], [' 2...f6', true]])).toEqual(['Kf5:!ʘ', 'f6:']);
    // "+-" split in two pieces: evaluation, not check plus text; also before text from the other column
    expect(moves([['3.a5+', true], ['–, as Black cannot play 3...Kd5.', false]])).toEqual(['a5:+–', 'Kd5:']);
    expect(moves([['8.Kc3', true], ['= the side of the new square', false]])).toEqual(['Kc3:=']);
    // not part of a word or a prose move sequence
    expect(moves([['12.Nb1', true], ['→d2 is the idea', false]])).toEqual(['Nb1:']);
    expect(moves([['12.Nb1', true], ['→', false], ['d2', true]])[0]).toBe('Nb1:');
    const runs = [
      { text: '1.e4 e5 2.Nf3', main: true },
      { text: '±', main: false },
      { text: ' Nc6', main: true },
    ];
    const p: BookParagraph = { page: 1, indent: 0, heading: false, caption: false, runs, text: runs.map((r) => r.text).join('') };
    expect(parseBook([heading('Chapter 1 – Test'), p], { title: 'Test', author: '', shapes: false }).pgn.replace(/\s+/g, ' ')).toContain('2. Nf3 $16 Nc6');
  });

  it('«0-0, a4 και Rc1»: βέλη για το ροκέ, το πιόνι και τον πύργο', () => {
    const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R b KQkq - 0 5';
    expect(shapes('The plan is 0-0, a4 and Rc1.', fen)).toEqual(['Ge1g1', 'Ga2a4', 'Ga1c1']);
    expect(shapes('The knight goes Nb1-d2-f1-g3 and the d6-pawn is weak.', fen)).toEqual(['Gb1d2', 'Gd2f1', 'Gf1g3', 'Rd6']);
    // threat: red arrow; move without ellipsis that is only legal for Black
    expect(shapes('Black threatens Ng4 and the weakness of f2 is obvious.', fen)).toEqual(['Rf6g4', 'Rf2']);
    // "take on c3" is not a pawn move; pawn moves only one or two squares (c7-c6, not c2-c6)
    expect(shapes('Black can take on c3, with the idea of c6.', fen)).toEqual(['Gc7c6']);
    // plain move references inside prose do not produce arrows
    expect(shapes('Black can take on c3 and follow up with c6.', fen)).toEqual([]);
  });

  it('ετικέτες, αγκύλες και αναφορές γίνονται δέντρο με βαριάντες και σχόλια', () => {
    const r = parseBook(
      [
        heading('Chapter 1 – Open Games'),
        para('1.e4 e5 2.Nf3 Nc6 3.Bb5', true),
        para('A) 3.Bc4 Bc5 [3...Nf6 4.Ng5 d5] 4.c3 Nf6 This is the Italian. The plan is 0-0, a4 and Rc1.'),
        para('A1) 5.d4 exd4 6.cxd4 Bb4+'),
        para('A2) 5.d3 d6 transposes to 5.d4.'),
        para('B) 3.Nc3 Nf6 is the Four Knights.'),
        para('3...a6', true),
      ],
      { title: 'Test', author: 'Author', year: 2020, shapes: true },
    );
    expect(r.stats.unplaced).toBe(0);
    expect(r.games).toHaveLength(1);
    expect(r.games[0].headers.White).toBe('1. Open Games');
    expect(r.games[0].headers.Black).toBe('Όλο το κεφάλαιο');
    const pgn = r.pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain(
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5 (3... Nf6 4. Ng5 d5) 4. c3 Nf6 {[%cal Ge1g1,Ga2a4,Ga1c1] This is the Italian. The plan is 0-0, a4 and Rc1.} 5. d4 (5. d3 d6 {transposes to 5.d4.}) 5... exd4 6. cxd4 Bb4+) (3. Nc3 Nf6 {is the Four Knights.}) 3... a6',
    );
  });

  it('ενότητα που ξεκινά από διάγραμμα (θέση-εικόνα) δεν γίνεται άδεια σκακιέρα', () => {
    const r = parseBook(
      [heading('Chapter 3 – Middlegames'), para('1.e4 e5 2.Nf3', true), heading('Test position'), para('White wins with 23.Qxh7+ Kxh7 24.Rh3+ Kg8 25.Rh8#.')],
      { title: 'Test', author: '', shapes: true },
    );
    expect(r.games).toHaveLength(1);
    expect(r.warnings.at(-1)?.text).toMatch(/διάγραμμα/);
  });

  it('το κείμενο πριν από νέα βαριάντα: οι πλήρεις προτάσεις στη γραμμή, η τελευταία πριν από τη βαριάντα', () => {
    const r = parseBook(
      [
        heading('Chapter 2 – Scotch'),
        para('1.e4 e5 2.Nf3 Nc6 3.d4 exd4 4.Nxd4 Bc5 5.Nxc6', true),
        para('I feel this is the most common move. White is trying to reach an endgame if Black plays 5...Qf6 6.Qf3 Qxf3 7.gxf3'),
        para('5...bxc6', true),
      ],
      { title: 'Test', author: '', shapes: false },
    );
    expect(r.pgn.replace(/\s+/g, ' ')).toContain(
      '5. Nxc6 {I feel this is the most common move.} 5... bxc6 ({White is trying to reach an endgame if Black plays} 5... Qf6 6. Qf3 Qxf3 7. gxf3)',
    );
  });
  it('αριθμοί χωρίς τελεία, «Chapter Two», ενότητες, ετικέτες «(b)» και συνέχεια μετά από «:»', () => {
    const main = (text: string) => para(text, true);
    const big = (text: string) => ({ ...para(text, true), heading: true });
    const r = parseBook(
      [
        heading('Chapter Two'),
        big('Ruy Lopez: Introduction and'),
        big('Closed Lines'),
        main('1 e4 e5 2 Nf3 Nc6 3 Bb5'),
        para('The Spanish has been a favourite of strong players for a very long time.'),
        big('3 ... a6'),
        main('2.1 4 Ba4 2.2 4 Bxc6'),
        big('Others:'),
        para('(a) 4 Bc4 Nf6 5 d3 Bc5 is a quiet Italian. (b) 4 Be2 Nf6 5 d3 d5 6 Nbd2 is also seen.'),
        main('2.1 4 Ba4'),
        { page: 1, indent: 0, heading: false, caption: false, runs: [{ text: '4 ... Nf6 5 0-0 Be7', main: true }, { text: ' A solid choice; instead 5 ... Nxe4 is the Open Spanish:', main: false }], text: '' },
        para('6 d4 b5 7 Bb3 d5 with lively play.'),
        main('2.2 4 Bxc6 dxc6 5 0-0'),
        para('5 ... f6 6 d4 exd4 7 Nxd4 c5 8 Nb3 Qxd1 9 Rxd1 Bg4 10 f3 Be6 11 Nc3+/= is the old main line.'),
      ].map((p) => ({ ...p, text: p.text || p.runs.map((x) => x.text).join('') })),
      { title: 'Test', author: '', shapes: false },
    );
    expect(r.stats.unplaced).toBe(0);
    // two-line title; chapter intro and one game per section ("2.1 4 Ba4"), with its number as Round
    expect(r.games.map((g) => `${g.headers.Round} ${g.headers.White} | ${g.headers.Black}`)).toEqual([
      '2 2. Ruy Lopez: Introduction and Closed Lines | Εισαγωγή',
      '2.1 2. Ruy Lopez: Introduction and Closed Lines | 2.1 4 Ba4',
      '2.2 2. Ruy Lopez: Introduction and Closed Lines | 2.2 4 Bxc6',
    ]);
    const [intro, ba4, bxc6] = r.games.map((g) => writeGame(g).replace(/\s+/g, ' ').replace(/^(\[[^\]]*\] )+/, '').trim());
    // large move "3 ... a6" is the main line; after the section list, "Others:" applies to move 4;
    // "(a)" at the start and "(b)" mid-paragraph: alternatives for move 4, not nested inside each other
    expect(intro).toBe(
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 {The Spanish has been a favourite of strong players for a very long time.} 3... a6 {Others:} 4. Bc4 (4. Be2 Nf6 5. d3 d5 6. Nbd2 {is also seen.}) 4... Nf6 5. d3 Bc5 {is a quiet Italian.} *',
    );
    // note ending with ":" continues into the next paragraph
    expect(ba4).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 {A solid choice;} ({instead} 5... Nxe4 {is the Open Spanish:} 6. d4 b5 7. Bb3 d5 {with lively play.}) *');
    // «+/=» = ⩲
    expect(bxc6).toContain('11. Nc3 $14 {is the old main line.}');
  });
});

describe('η κύρια γραμμή συνεχίζει μετά από βαριάντες με ετικέτες', () => {
  const mixed = (...runs: Array<[string, boolean]>): BookParagraph => {
    const p = para('');
    p.runs = runs.map(([text, main]) => ({ text, main }));
    p.text = p.runs.map((r) => r.text).join('');
    return p;
  };
  const moves = (pgn: string) =>
    pgn
      .replace(/\[[^\]]*\]\s*/g, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const book = [
    heading('Game 1'),
    mixed(['1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d4 exd4 6.cxd4 Bb6 ', false], ['7.d5 Ne7 ', true], ['The other knight moves are worse:', false]),
    mixed(
      ['a) 7...Nxe4? 8.dxc6 Bxf2+ 9.Kf1 b) 7...Na5? 8.Bd3 c6 9.b4 Ng4 c) 7...Ba5+ 8.Bd2 ', false],
      ['8.e5! Ne4?! ', true],
      ['The knight is a target on that square. Better is 8...Ng4! 9.0-0 d6. ', false],
      ['9.0-0 0-0 10.Qe2', true],
    ),
  ];

  it('κίνηση του κειμένου στην ημικίνηση της τελευταίας κίνησης της κύριας γραμμής: εναλλακτική της, όχι συνέχεια της βαριάντας c)', () => {
    const g = moves(parseBook(book, { title: 'T', author: '' }).pgn);
    expect(g).toContain('(7... Ba5+ 8. Bd2)');
    expect(g).toMatch(/8\. e5 \$1 Ne4 \$6 \( ?8\.\.\. Ng4 \$1 9\. O-O d6\) 9\. O-O O-O 10\. Qe2/);
  });
});
