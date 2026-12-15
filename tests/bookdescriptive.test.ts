import { describe, expect, it } from 'vitest';
import { Position } from '../src/core/chess.ts';
import { descriptiveMove, longMove, squeezeDescriptive } from '../src/core/descriptive.ts';
import { normalizeBookText, parseBook, type BookParagraph } from '../src/core/bookparse.ts';
import { WinOcr } from '../src/server/books/ocr.ts';

const san = (fen: string, text: string) => {
  const pos = Position.fromFen(fen);
  const m = descriptiveMove(pos, text);
  return m ? pos.san(m) : null;
};
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('περιγραφική σημειογραφία', () => {
  it('οι γραμμές μετρούν από τη μεριά αυτού που παίζει', () => {
    expect(san(START, 'P-K4')).toBe('e4');
    expect(san('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'P-K4')).toBe('e5');
    expect(san(START, 'Kt-KB3')).toBe('Nf3');
    expect(san(START, 'N-QB3')).toBe('Nc3');
  });

  it('στήλη χωρίς πλευρά (B3 = QB3 ή KB3): αποφασίζει η νομιμότητα', () => {
    // only the g1 knight can reach f3, only the f1 bishop can reach c4
    expect(san(START, 'Kt-B3')).toBeNull(); // Nc3 and Nf3: ambiguous
    expect(san('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'B-B4')).toBe('Bc4');
  });

  it('αιχμαλωσίες με το κομμάτι-στόχο, και διευκρινίσεις', () => {
    const fen = 'rnbqkbnr/ppp1pppp/8/3p4/2P1P3/8/PP1P1PPP/RNBQKBNR w KQkq - 0 3';
    expect(san(fen, 'PxP')).toBeNull(); // cxd5 or exd5
    expect(san(fen, 'BPxP')).toBe('cxd5');
    expect(san(fen, 'KPxP')).toBe('exd5');
    expect(san('rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'KtxP')).toBe('Nxe5');
  });

  it('ροκέ, προαγωγή, πύργοι με διευκρίνιση', () => {
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'Castles')).toBeNull(); // both legal
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'Castles(K)')).toBe('O-O');
    expect(san('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'P-Kt8(Q)')).toBe('b8=Q+');
    expect(san('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'P-Kt8=Kt')).toBe('b8=N');
    expect(san('4k3/8/8/8/8/8/8/R3K2R w - - 0 1', 'KR-Q1')).toBe('Rd1'); // disambiguation only applies when an ambiguity remains
    expect(san('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1', 'KR-K1')).toBe('Rfe1+');
    expect(san('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1', 'QR-K1')).toBe('Rae1+');
    expect(san('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1', 'R(Q1)-K1')).toBeNull(); // no rook on d1
    expect(san('4k3/8/8/8/8/8/8/R4RK1 w - - 0 1', 'R(R1)-K1')).toBe('Rae1+');
  });

  it('τα λάθη του OCR: κενά, παύλες, «X», «I» αντί για 1', () => {
    expect(squeezeDescriptive('1. P—K 4 Kt — K B 3 2. Q x P P XP K—BI')).toBe('1. P-K4 Kt-KB3 2. QxP PxP K-B1');
    expect(normalizeBookText('I.Qa4+ wins')).toBe('1.Qa4+ wins');
  });

  it('παρτίδα σε περιγραφική γίνεται αλγεβρική', () => {
    const p = (text: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [{ text, main: false }], text });
    const res = parseBook([p('1. P-K4 P-K4 2. Kt-KB3 Kt-QB3 3. B-Kt5 P-QR3 4. BxKt QPxB 5. Castles B-KKt5 6. P-KR3 P-KR4 7. PxB PxP 8. Kt-K1 Q-R5 9. P-KB3 P-Kt6 10. Q-K2 Q-R7 ch')], { title: 'T', author: '' });
    expect(res.stats.moves).toBe(20);
    expect(res.pgn.replace(/\s+/g, ' ')).toContain('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. O-O Bg4 6. h3 h5 7. hxg4 hxg4 8. Ne1 Qh4 9. f3 g3 10. Qe2 Qh2#');
    expect(res.pgn).not.toContain('{ch}');
  });

  it('κίνηση του Μαύρου που έχασε τις τελείες («4. B—R 4», σχόλιο, «4. Kt—B 3»): απάντηση όταν ακολουθεί η επόμενη του Λευκού', () => {
    const p = (text: string, main = false): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [{ text, main }], text });
    const game = (main: boolean, alt: string, next: string) =>
      parseBook(
        [p('1. P—K 4 P—K 4 2. Kt—K B 3 Kt—Q B 3 3. B—Kt 5 P—Q R 3', main), p('4. B—R 4', main), p('The usual retreat, keeping the pin.'), p(alt, main), p('A natural developing move.'), p(next, main)],
        { title: 'T', author: '' },
      )
        .pgn.replace(/\[[^\]]*\]\s*/g, '')
        .replace(/\s+/g, ' ');
    // without bold (OCR) and with bold
    for (const main of [false, true]) expect(game(main, '4. Kt—B 3', '5. Castles B—K 2 6. R—K 1 P—Q Kt 4')).toContain('4... Nf6 {A natural developing move.} 5. O-O Be7 6. Re1 b5');
    // an alternative for White followed by Black's reply (also legal for Black) stays a variation
    expect(game(true, '4. Kt—B 3 Kt—B 3', '4. ... Kt—B 3 5. Castles B—K 2')).toContain('4. Ba4 {The usual retreat, keeping the pin.} (4. Nc3 Nf6');
  });

  it('OCR στην περιγραφική: σκόρπιες τελείες στον αριθμό του Μαύρου, παύλα που χάθηκε ή ανακατεμένη («4. ....Kt—B 3», «KtK B 3», «Kt-—K B 3», «！»)', () => {
    const p = (text: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [{ text, main: false }], text });
    for (const v of ['4. ....Kt—B 3', '4. . Kt—B 3', '4.. ..Kt—B 3', '4. . .. .Kt—B 3', '4. ...KtK B 3', '4. ... Kt-—K B 3', '4. ... Kt—B 3！']) {
      const res = parseBook([p('1. P—K 4 P—K 4 2. Kt—K B 3 Kt—Q B 3 3. B—Kt 5 P—Q R 3 4. B—R 4'), p(`Instead ${v}; 5. Castles, B—K 2 is a quiet line.`)], { title: 'T', author: '' });
      expect(res.pgn.replace(/\s+/g, ' ')).toMatch(/4\.\.\. Nf6 (?:\$1 )?5\. O-O Be7/);
    }
  });
});

describe('πλήρης αλγεβρική σημειογραφία', () => {
  const long = (fen: string, text: string) => {
    const pos = Position.fromFen(fen);
    const m = longMove(pos, text);
    return m ? pos.san(m) : null;
  };
  const p = (text: string): BookParagraph => ({ page: 1, indent: 0, heading: false, caption: false, runs: [{ text, main: false }], text });
  const moves = (pgn: string) => pgn.replace(/\[[^\]]*\]\s*/g, '').replace(/\s+/g, ' ').trim();

  it('η αφετηρία λέει το κομμάτι (το γράμμα αγνοείται), με προαγωγή και ροκέ', () => {
    expect(long(START, 'g1-f3')).toBe('Nf3');
    expect(long(START, 'Bg1-f3')).toBe('Nf3');
    expect(long(START, 'e2-e4')).toBe('e4');
    expect(long(START, 'e2-e5')).toBeNull();
    expect(long('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'b7-b8')).toBe('b8=Q+');
    expect(long('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'b7-b8N')).toBe('b8=N');
    expect(long('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1-g1')).toBe('O-O');
    // (αφετηρία διαβασμένη λάθος: η μόνη νόμιμη κίνηση προς τον προορισμό από την ίδια στήλη ή γραμμή)
    expect(long('rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3', 'b2-c3')).toBe('Nc3');
  });

  it('παρτίδα σε πλήρη αλγεβρική γίνεται σύντομη (figurines, «x» και «:» για την αιχμαλωσία, μηδενικά στο ροκέ)', () => {
    const r = parseBook(
      [p('1. d2–d4 d7–d5 2. c2–c4 e7–e6 3. ♘b1–c3 ♘g8–f6 4. ♗c1–g5 ♘b8–d7 5. e2–e3 ♗f8–e7 6. ♘g1–f3 0–0 7. ♕d1–c2 b7–b6 8. c4xd5 e6:d5 9. ♗f1–d3 ♗c8–b7 10. 0–0–0 c7–c5 11. h2–h4 c5–c4')],
      { title: 'T', author: '' },
    );
    expect(moves(r.pgn)).toBe('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Nbd7 5. e3 Be7 6. Nf3 O-O 7. Qc2 b6 8. cxd5 exd5 9. Bd3 Bb7 10. O-O-O c5 11. h4 c4 *');
  });

  it('το OCR: σύμβολα χαμένα ή μπερδεμένα, «l» για 1, «=» για παύλα, και κενό αντί για παύλα όταν το κείμενο είναι πλήρης αλγεβρική', () => {
    const r = parseBook([p('1. d2 d4 d7-d5 2.c2 c4 e7—e6 3. öb1—c3 Qg8—f6 4. Acl—g5 Qb8-d7 5. e2—e3 Af8-e7 6. hg1—f3 0-0 7. W/dI—c2 b7=b6')], { title: 'T', author: '' });
    expect(moves(r.pgn)).toBe('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Nbd7 5. e3 Be7 6. Nf3 O-O 7. Qc2 b6 *');
  });

  it('χωρίς έντονα: οι παράγραφοι που αρχίζουν με κινήσεις σε πλήρη αλγεβρική είναι η παρτίδα, οι σύντομες του σχολίου βαριάντες', () => {
    const r = parseBook(
      [
        p('1. d2–d4 d7-d5 2. c2-c4 e7-e6 3.b1-c3 g8-f6 4.c1-g5 b8-d7 5. e2-e3 f8-e7 6.g1-f3 0-0 7.d1-c2 b7-b6'),
        p('The opponents continue their principled opening debate. As we have already mentioned, modern theory prefers 7...c5.'),
        p('8. c4xd5 e6xd5 9.f1–d3 c8-b7'),
      ],
      { title: 'T', author: '' },
    );
    const t = moves(r.pgn);
    expect(t).toContain('7. Qc2 b6');
    expect(t).toContain('7... c5)');
    expect(t).toContain('8. cxd5 exd5 9. Bd3 Bb7');
  });

  it('και όταν το OCR βρήκε έντονο μόνο ένα κομμάτι της γραμμής («1. d2-d4»)', () => {
    const first = '1. d2-d4 d7-d5 2. c2-c4 e7-e6 3.b1-c3 g8-f6';
    const r = parseBook(
      [
        { ...p(first), runs: [{ text: '1. d2-d4', main: true }, { text: first.slice(8), main: false }] },
        p('As we have already mentioned, modern theory prefers 3...c5.'),
        p('4.c1-g5 b8-d7'),
      ],
      { title: 'T', author: '' },
    );
    expect(moves(r.pgn)).toBe('1. d4 d5 2. c4 e6 3. Nc3 Nf6 ({As we have already mentioned, modern theory prefers} 3... c5) 4. Bg5 Nbd7 *');
  });

  it('σε βιβλίο με σύντομη σημειογραφία η διαδρομή μέσα στο κείμενο μένει σχόλιο, με το κομμάτι της', () => {
    const r = parseBook([p('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 White plans Nf3-h4-f5 and Bb5-a4, with the bishop on the a1-h8 diagonal.')], { title: 'T', author: '' });
    expect(r.stats.moves).toBe(6);
    expect(r.pgn).toContain('Nf3-h4-f5 and Bb5-a4');
    expect(r.pgn).toContain('a1-h8 diagonal');
  });
});

describe.runIf(process.platform === 'win32')('OCR των Windows', () => {
  it('το script ξεκινά και βρίσκει γλώσσα', async () => {
    const ocr = new WinOcr(null);
    try {
      const r = await ocr.ready;
      expect(r.pages).toBe(0);
      expect(typeof r.lang).toBe('string');
    } finally {
      ocr.close();
    }
  }, 30000);
});

describe('πλήρης αλγεβρική: ολόκληρο βιβλίο από OCR', () => {
  const long = (fen: string, text: string) => {
    const pos = Position.fromFen(fen);
    const m = longMove(pos, text);
    return m ? pos.san(m) : null;
  };
  const p = (text: string, heading = false): BookParagraph => ({ page: 1, indent: 0, heading, caption: false, runs: [{ text, main: false }], text });
  /** παράγραφος σε γραμμές, όπως τη δίνει το OCR (`lineStarts`) */
  const lines = (...ls: string[]): BookParagraph => {
    const text = ls.join(' ');
    const lineStarts = ls.slice(0, -1).map((_, i) => ls.slice(0, i + 1).join(' ').length + 1);
    return { ...p(text), lineStarts };
  };
  /** η κύρια γραμμή μιας παρτίδας του PGN, χωρίς σχόλια, βαριάντες, NAG και «7...» μετά από σχόλιο */
  const mainLine = (pgn: string) => {
    let b = pgn.replace(/\[[^\]]*\]\s*/g, '').replace(/\{[^}]*\}/g, ' ');
    for (let k = 0; k < 10; k++) b = b.replace(/\([^()]*\)/g, ' ');
    return b.replace(/\d+\.\.\.|\$\d+/g, ' ').replace(/\s+/g, ' ').trim();
  };

  it('η αφετηρία που διάβασε λάθος το OCR: ίδια στήλη, ή ίδια γραμμή με γράμμα που μοιάζει, και αιχμαλωσία μόνο με «x»', () => {
    // («c8-c4» = c5–c4, «a5-h5» = ♕d5–h5)
    expect(long('4k3/8/8/2p5/8/8/8/4K3 b - - 0 1', 'c8-c4')).toBe('c4');
    expect(long('4k3/8/8/3q4/8/8/8/4K3 b - - 0 1', 'a5-h5')).toBe('Qh5');
    // (όχι ♕e7–f6 για «f7-f6», όχι e4–e5 για «f4xe5»)
    expect(long('4k3/4q3/8/8/8/8/8/4K3 b - - 0 1', 'f7-f6')).toBeNull();
    expect(long('4k3/8/8/8/4P3/8/8/4K3 w - - 0 1', 'f4xe5')).toBeNull();
  });

  it('η γραμμή των κινήσεων κολλημένη στο σχόλιο, και επικεφαλίδα του OCR που είναι κινήσεις', () => {
    const r = parseBook(
      [
        p('1. e2–e4 e7-e5 2.g1-f3 b8-c6 3.b1-c3 g8-f6 4.f1-b5 f8-c5'),
        p("A rare guest in Rubinstein's repertoire. At the beginning of his career, he usually played 4...b4; then he switched to his brainchild 4...d4 and only returned to 4...b4 in later tournaments. 5.f3xe5 c6-d4"),
        p('Black plays in gambit style. 5...xf2+ or 5...xe5 is inferior, whereas now Black has an initiative for the pawn. As would be established later, 6.e2 is the only way White can fight for an advantage. 6.b5–a4?! 0-0 7. d2-d3'),
        p('According to modern theory, neither does 7.d3 ensure White equality.'),
        p('7.... d7-d5! 8.c1-g5 c7-c6'),
        p('9.d1-d2 f8-e8'),
        p('10. f2–f4 b7-b5 11.a4–b3 h7-h6 12.g5-h4', true),
        p('The only move. After 12.xf6 gxf6! 13.f3 dxe4 14.dxe4 b4!, Black would have obtained a crushing attack.'),
      ],
      { title: 'T', author: '' },
    );
    expect(r.games).toHaveLength(1);
    expect(mainLine(r.pgn)).toBe('1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 4. Bb5 Bc5 5. Nxe5 Nd4 6. Ba4 O-O 7. d3 d5 8. Bg5 c6 9. Qd2 Re8 10. f4 b5 11. Bb3 h6 12. Bh4 *');
  });

  it('η κίνηση του βιβλίου μετά από βαριάντα του σχολίου: αιχμαλωσία στην κύρια γραμμή, όχι στη βαριάντα', () => {
    const r = parseBook(
      [
        p('1. e2-e4 e7-e5 2. f2-f4 f8-c5 3.g1-f3 d7-d6 4.b1-c3 g8-f6 5.f1-c4 b8-c6 6. d2-d3 c8-g4 7. h2-h3 g4xf3 8.d1xf3 c6-d4 9.f3-g3 d8-e7'),
        p('However, opening manuals recommend 9...0–0 or else 9...exf4 and then 10.xg7 f8 11.d1 e7 12.f1 g8 13.h6 xg2 14.xf4 with complicated play.'),
        p('10. f4xe5 d6xe5 11.e1–d1!'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toMatch(/9\. Qg3 Qe7 10\. fxe5 dxe5 11\. Kd1 \*$/);
  });

  it('τα έντονα του OCR στο σχόλιο δεν είναι η κίνηση της παρτίδας· γραμμή μόνο με ροκέ', () => {
    const b = (text: string): BookParagraph => ({ ...p(text), runs: [{ text, main: true }] });
    const r = parseBook(
      [
        p('1. d2-d4 d7-d5'),
        p('2.c1-f4'),
        p('Today, this opening appears prehistoric.'),
        p('2.... g8-f6'),
        p('3.g1-f3 e7-e6'),
        p('4. e2-e3 c7-c5'),
        p('5. c2–c3 b8-c6'),
        p('6.f1–d3 d8-b6'),
        p('7.d1-cl'),
        p('There is no other defence, since 7.e2 would have been met by'),
        b('7... c4!'),
        p('7... c8-d7'),
        p('8.0-0 a8-c8'),
        p('9.b1-d2 f8-e7'),
        p('10.a1-b1'),
        p('Up to this point, the opponents were making natural moves. In our opinion, 10.b1 or 10.h3 should be preferred.'),
        p('10.... 0-0'),
        p('11.c1-d1 f8-d8'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toBe('1. d4 d5 2. Bf4 Nf6 3. Nf3 e6 4. e3 c5 5. c3 Nc6 6. Bd3 Qb6 7. Qc1 Bd7 8. O-O Rc8 9. Nbd2 Be7 10. Rb1 O-O 11. Qd1 Rfd8 *');
  });

  it('το OCR: εκθέτης για ψηφίο, υποσημείωση κολλημένη στην κίνηση, αριθμός που έχασε το πρώτο ψηφίο', () => {
    const r = parseBook(
      [p('1. d2-d4 d7-d5 2.g1-f3 c7-c5 3. c2–c4 e7-e6 4. c4xd5 e6xd5 5.b1-c3 b8-c6 6. g2-g3 g8-f6 7.f1-g² c5xd4 8.f3xd4 f8-c5 9.d4xc628 b7xc6')],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toBe('1. d4 d5 2. Nf3 c5 3. c4 e6 4. cxd5 exd5 5. Nc3 Nc6 6. g3 Nf6 7. Bg2 cxd4 8. Nxd4 Bc5 9. Nxc6 bxc6 *');
    const s = parseBook(
      [
        p('1. d2-d4 g8-f6 2. c2–c4 e7-e6 3.b1-c3 f8-b4 4.d1-b3'),
        p('Later in his career, Rubinstein often played 4.e3 followed by g1-e2. 4.... c7-c5 5. d4xc5 b4xc5'),
        p('6.g1-f3 0-0 7. e2-e3 d7-d5'),
        p('A decent reply, but 7...b6 was worthy of serious consideration.'),
        p('8. c4xd5 e6xd5 9.f1-e2 c5-b6'),
        p('Before developing the c8-bishop, Black has to protect his b7-pawn. 9...c6 10.0–0 b8 would have solved the problem more naturally.'),
        p('0.0-0 c8-e6 11.f1-d1 d8-e7'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(s.pgn)).toBe('1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. Qb3 c5 5. dxc5 Bxc5 6. Nf3 O-O 7. e3 d5 8. cxd5 exd5 9. Be2 Bb6 10. O-O Be6 11. Rd1 Qe7 *');
  });

  it('αριθμημένη παρτίδα με το άνοιγμα στον τίτλο («No 1. Queen\'s Gambit Declined»): νέα παρτίδα με τους παίκτες της', () => {
    const r = parseBook(
      [
        lines("No 1. Queen's Gambit Declined", 'Rubinstein - Nikolaev', "3rd All-Russian Masters' Tournament", 'Kiev 1903'),
        p('1.d2-d4 d7-d5 2.c2-c4 e7-e6 3.b1-c3 g8-f6'),
        p("No 2. Queen's Gambit Declined"),
        p('Rubinstein - Teichmann'),
        p('Karlsbad 1907'),
        p('1. d2-d4 d7-d5 2.g1-f3 e7-e6 3. c2-c4 g8-f6'),
        lines("Nº 12. Queen's Gambit Declined", 'Schlechter-Rubinstein', 'St. Petersburg 1909'),
        p('This game was played in Round 3 and had a strong influence on the tournament.'),
        p('1. d2-d4 d7-d5 2.g1-f3 g8-f6 3. c2-c4 e7-e6'),
      ],
      { title: 'T', author: '' },
    );
    expect(r.games).toHaveLength(3);
    const h = r.games.map((g) => g.headers);
    expect(h.map((x) => [x.White, x.Black, x.Site, x.Date])).toEqual([
      ['Rubinstein', 'Nikolaev', 'Kiev', '1903.??.??'],
      ['Rubinstein', 'Teichmann', 'Karlsbad', '1907.??.??'],
      ['Schlechter', 'Rubinstein', 'St. Petersburg', '1909.??.??'],
    ]);
    expect(h[0].Event).toBe("3rd All-Russian Masters' Tournament");
    expect(r.games[2].root.comment).toMatch(/played in Round 3/);
    expect(mainLine(r.pgn.split(/\n(?=\[Event )/)[1])).toBe('1. d4 d5 2. Nf3 e6 3. c4 Nf6 *');
  });

  it('η ανάλυση μετά την εγκατάλειψη δεν συνεχίζει την παρτίδα', () => {
    const r = parseBook(
      [
        p('1. e2-e4 e7-e5 2.g1-f3 b8-c6 3.f1-b5 a7-a6 4.b5-a4 Black resigned.'),
        p('There is no hope. For instance: 4...Nf6 5.O-O Be7, with an easy game for White.'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 *');
  });

  it('κίνηση χωρίς αριθμό μόνη της σε παράγραφο μετά από σχόλιο, και πίνακας κινήσεων κατά στήλες', () => {
    const r = parseBook(
      [
        p('1. e2-e4 e7-e5 2.g1-f3'),
        p('2.. 3.f1-b5 4.b5-a4 b8-c6 a7-a6 g8-f6'),
        p('5.b1-c3 6.d2-d3 f8-e7 b7-b5'),
        p('7.a4-b3'),
        p('7....'),
        p('A brilliant solution!'),
        p('d7-d6!!'),
        p('8.c1-g5 e8-g8'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. Nc3 Be7 6. d3 b5 7. Bb3 d6 8. Bg5 O-O *');
  });

  it('λάθη του OCR στην πλήρη αλγεβρική: τελείες με κενά, «！», βέλος αντί για παύλα, τετράγωνα κολλητά, υποσημείωση μετά από «!»', () => {
    const r = parseBook(
      [
        p('1. e2-e4 e7-e5 2.g1-f3 b8-c6 3.f1-b5 a7-a6 4.b5-a4 g8-f6'),
        p('5. e1-g1 f8-e7'),
        p('6. f1-e1！ b7-b5'),
        p('7.a4-b3 d7-d6 8. c2-c3 e8-g8'),
        p('9. h2-h3 c6-a5!79'),
        p('10.b3c2 c7-c5 11.d2-d4 d8-c7 12.b1-d2 c5xd4'),
        p('13.c3xd4'),
        p('13. . . . a5←c6'),
      ],
      { title: 'T', author: '' },
    );
    expect(mainLine(r.pgn)).toBe(
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 11. d4 Qc7 12. Nbd2 cxd4 13. cxd4 Nc6 *',
    );
  });

  it('κεφαλίδα σε χωριστές παραγράφους με εισαγωγή, και η κίνηση της παρτίδας μετά από υποσημείωση στο σχόλιο', () => {
    const r = parseBook(
      [
        p("Nº 12. Queen's Gambit Declined"),
        p('Rubinstein - Em. Lasker'),
        p('St. Petersburg 1909'),
        p('This game was played in Round 3 and had a strong influence on the overall course of the tournament.'),
        p('1. d2-d4 d7-d5 2.g1-f3 g8-f6 3. c2-c4 e7-e6 4.c1-g5 c7-c5'),
        p('5. c4xd5 e6xd5 6.b1-c3 c5xd4'),
        p('7.f3xd4 b8-c6'),
        p('Now 8.Bxf6 Qxf6 9.Nxd5 Qxd4 10.Nc7+ Kd8 11.Nxa8 Bb4+ wins for Black, with an advantage to Black (Tarrasch).35 8. e2–e3 f8-e7'),
        p('9.f1–b5!'),
      ],
      { title: 'T', author: '' },
    );
    expect(r.games).toHaveLength(1);
    const h = r.games[0].headers;
    expect([h.White, h.Black, h.Site, h.Date]).toEqual(['Rubinstein', 'Lasker, Em.', 'St. Petersburg', '1909.??.??']);
    expect(mainLine(r.pgn)).toBe('1. d4 d5 2. Nf3 Nf6 3. c4 e6 4. Bg5 c5 5. cxd5 exd5 6. Nc3 cxd4 7. Nxd4 Nc6 8. e3 Be7 9. Bb5 *');
  });
});
