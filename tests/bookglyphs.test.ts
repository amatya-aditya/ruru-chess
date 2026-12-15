/**
 * Test: two-column books with piece glyphs that the PDF does not map to letters. Synthetic
 * data (no actual book pages): columns are read separately, garbled glyphs resolve to pieces via legality,
 * and "Game 1" starts a game with its players.
 */
import { describe, expect, it } from 'vitest';
import { fontRoles, pageLines, toParagraphs } from '../src/server/books/pdf.ts';
import { DIGITAL_FIG_BASE, normalizeBookText, parseBook, type BookParagraph } from '../src/core/bookparse.ts';

const item = (str: string, x: number, y: number, w = 110) => ({ str, x, y, w, size: 9, font: 'f1' });

describe('βιβλία σε δύο στήλες', () => {
  it('πρώτα όλη η αριστερή στήλη, μετά η δεξιά· ο τίτλος σε όλο το πλάτος πρώτος', () => {
    const items = [item('Game Title Across The Page', 20, 600, 300)];
    for (let k = 0; k < 12; k++) {
      items.push(item(`left ${k}`, 20, 580 - k * 12));
      items.push(item(`right ${k}`, 180, 580 - k * 12));
    }
    const text = pageLines(items as never, 1).map((l) => l.segs.map((s) => s.text).join(' '));
    expect(text[0]).toBe('Game Title Across The Page');
    expect(text.slice(1, 13)).toEqual(Array.from({ length: 12 }, (_, k) => `left ${k}`));
    expect(text.slice(13)).toEqual(Array.from({ length: 12 }, (_, k) => `right ${k}`));
  });

  it('λέξη μέσα στο κενό των στηλών, ένα κενό λέξης μετά από την αριστερή στήλη: το τέλος της γραμμής της', () => {
    // αριστερή στήλη ως x = 130 (διαγράμματα και σύντομες γραμμές), δεξιά από x = 300· μία γραμμή κινήσεων μπαίνει στο κενό
    const items = [];
    for (let k = 0; k < 12; k++) {
      items.push(item(`left ${k}`, 20, 580 - k * 12));
      items.push(item(`right ${k}`, 300, 580 - k * 12));
    }
    items.push(item('25.Rg1 Qf6', 20, 436, 110), item('26.Rxg6', 160, 436, 50), item('Qxf3', 214, 436, 26));
    const text = pageLines(items as never, 1).map((l) => l.segs.map((s) => s.text).join(' '));
    expect(text).toContain('25.Rg1 Qf6 26.Rxg6 Qxf3');
    expect(text.indexOf('25.Rg1 Qf6 26.Rxg6 Qxf3')).toBeLessThan(text.indexOf('right 0'));
    // (μακριά από την αριστερή, περισσότερο από ένα κενό λέξης: μένει στη δεξιά, όπως πριν)
    const far = [...items.slice(0, 24), item('25.Rg1 Qf6', 20, 436, 110), item('26.Rxg6', 160, 436, 50), item('Qxf3', 230, 436, 26)];
    const t2 = pageLines(far as never, 1).map((l) => l.segs.map((s) => s.text).join(' '));
    expect(t2).toContain('Qxf3');
  });

  it('μία στήλη: όπως πριν', () => {
    const items = Array.from({ length: 24 }, (_, k) => item(`line ${k} with words across the whole width`, 20, 600 - k * 12, 300));
    expect(pageLines(items as never, 1).map((l) => l.segs[0].text)).toEqual(items.map((i) => i.str));
  });

  it('μία στήλη σε πολλά μικρά κομμάτια (σύμβολα κομματιών χωριστά) με κοντές γραμμές: όχι στήλες', () => {
    const items = [];
    for (let k = 0; k < 30; k++) {
      // words of 12-40 units with gap 3; every third line ends early (paragraph end)
      const end = k % 3 === 2 ? 200 : 440;
      for (let x = 50, j = 0; x < end; j++) {
        const w = 12 + ((k * 7 + j * 13) % 29);
        items.push(item(`r${k}w${j}`, x, 600 - k * 12, w));
        x += w + 3;
      }
    }
    const lines = pageLines(items as never, 1);
    expect(lines.map((l) => l.segs[0].text)).toEqual(Array.from({ length: 30 }, (_, k) => `r${k}w0`));
  });

  it('κεφαλίδα με τον αριθμό της σελίδας, και σε λίγες σελίδες («Solutions to Exercises 11»): φεύγει', () => {
    const line = (page: number, y: number, text: string) => ({ page, x: 50, y, size: 10, segs: [{ text, font: 'f1', x: 50, end: 50 + text.length * 5 }] });
    const lines = [];
    for (let p = 1; p <= 3; p++) lines.push(line(p, 700, `Solutions to Exercises ${p + 10}`), line(p, 680, `Text of page ${p} goes on`), line(p, 100, `and ends here.`));
    const text = toParagraphs(lines as never, {}).map((q) => q.text).join(' ');
    expect(text).not.toContain('Solutions');
    expect(text).toContain('Text of page 1 goes on');
  });
});

describe('σύμβολα κομματιών χωρίς γράμματα', () => {
  it('ψηφιακό PDF: φιγουρίνι σε τονισμένο γράμμα της γραμματοσειράς του κειμένου («2.g3 ëf6 3.ëc3»), όχι όταν είναι και μέσα σε λέξη', () => {
    const line = (y: number, text: string, font: string) => ({ page: 1, x: 50, y, size: 10, segs: [{ text, font, x: 50, end: 50 + text.length * 5 }] });
    const lines = [
      line(700, 'Game 1', 'F1'),
      line(680, '1.c4 e5 2.g3 ëf6 3.ëc3 d5 4.cxd5 ëxd5 5.Bg2 ëb6 6.ëf3 ëc6 7.0-0 Be7', 'F2'),
      line(660, 'He drove a Citroën to the club and later won with ëf3 and ëc3.', 'F1'),
    ];
    const paras = toParagraphs(lines as never, { F1: 'prose', F2: 'main' });
    const text = paras.map((p) => p.text).join('\n');
    const f = String.fromCharCode(DIGITAL_FIG_BASE);
    expect(text).toContain(`2.g3 ${f}f6 3.${f}c3`);
    // (in the prose font "ë" is also a letter of a word: it stays a letter everywhere there)
    expect(text).toContain('Citroën');
    expect(text).toContain('won with ëf3 and ëc3.');
    const res = parseBook(paras, { title: 'T', author: '' });
    expect(res.pgn.replace(/\s+/g, ' ')).toContain('1. c4 e5 2. g3 Nf6 3. Nc3 d5 4. cxd5 Nxd5 5. Bg2 Nb6 6. Nf3 Nc6 7. O-O Be7');
  });

  it('ροκέ με χαρακτήρα ελέγχου ή κενό στη θέση της παύλας («7.0\\x100», «7.0 0»), όχι «0 0» σε πίνακα αποτελεσμάτων', () => {
    const c = String.fromCharCode(16);
    expect(normalizeBookText(`7.0${c}0 d6`)).toBe('7.0-0 d6');
    expect(normalizeBookText(`4.Bg2 0${c}0 5.e4`)).toBe('4.Bg2 0-0 5.e4');
    expect(normalizeBookText(`9...0${String.fromCharCode(14)}0${String.fromCharCode(14)}0 10.a3`)).toBe('9...0-0-0 10.a3');
    expect(normalizeBookText('7.0 0 d6')).toBe('7.0-0 d6');
    expect(normalizeBookText('Player 2750 ½ 0 0 1 3.5')).toBe('Player 2750 ½ 0 0 1 3.5');
  });

  it('κανονικοποίηση: «•••», αριθμοί σπασμένοι στο «1», κείμενο χωρίς αλλαγές', () => {
    expect(normalizeBookText('9 ••• dxe4')).toBe('9 ... dxe4');
    expect(normalizeBookText('1 1 ... d5')).toBe('11 ... d5');
    expect(normalizeBookText('1.e4 e5, the real deal')).toBe('1.e4 e5, the real deal');
  });

  it('η παρτίδα διαβάζεται, με τα κομμάτια από τη νομιμότητα και τους παίκτες από τον τίτλο', () => {
    const para = (text: string, heading = false): BookParagraph => ({ page: 1, indent: 0, heading, caption: false, runs: [{ text, main: false }], text });
    const res = parseBook(
      [
        para('Game 1'),
        para('Alpha - Beta', true),
        para("1.e4 e5 2.liJf3 tLlc6 3.i..b5 a6 4.'ii'e2 liJf6 5.0-0 J.e7 6.1:.e1 b6 7.'itth1 d6 1-0"),
      ],
      { title: 'x', author: '' },
    );
    expect(res.games).toHaveLength(1);
    const g = res.games[0];
    expect([g.headers.White, g.headers.Black]).toEqual(['Alpha', 'Beta']);
    const sans: string[] = [];
    for (let n = g.root; n.children.length; n = n.children[0]) sans.push(n.children[0].san);
    expect(sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Qe2', 'Nf6', 'O-O', 'Be7', 'Re1', 'b6', 'Kh1', 'd6']);
  });

  it('ψηφιακό PDF με piece font (Latin-1 ©, ® και PUA): χαρτογράφηση σε DIGITAL_FIG_BASE, ενώ © 2024 στην πρόζα μένει ανέπαφο', () => {
    // Lines in digital PDF: F1=prose, F2=main line (moves), F3=legacy figurine font (©=N, ®=B, \uF051=Q)
    type Spec = [string, string, number?];
    const mkLine = (y: number, parts: Spec[], size = 10) => {
      let x = 50;
      const segs = parts.map(([text, font, gap]) => {
        if (gap !== undefined) x += gap;
        const w = Math.max(6, text.length * 5);
        const seg = { text, font, x, end: x + w };
        x += w;
        return seg;
      });
      return { page: 1, x: 50, y, size, segs };
    };
    const N = '\u00A9'; // ©
    const B = '\u00AE'; // ®
    const Q = '\uF051'; // PUA
    const lines = [
      mkLine(720, [['Game 1', 'F1']], 13),
      mkLine(696, [['© 2024 Synthetic Chess Notes. All rights reserved for study tests.', 'F1']]),
      mkLine(672, [
        ['1.e4 e5 2.', 'F2'],
        [N, 'F3', 3],
        ['f3', 'F2', 3],
        [N, 'F3', 4],
        ['c6 3.', 'F2', 3],
        [B, 'F3', 3],
        ['b5 a6 4.', 'F2', 3],
        [B, 'F3', 3],
        ['a4', 'F2', 3],
        [N, 'F3', 4],
        ['f6 5.O-O', 'F2', 3],
        [B, 'F3', 4],
        ['e7 6.d3 b5', 'F2', 3],
      ]),
      mkLine(658, [
        ['7.', 'F2'],
        [B, 'F3', 3],
        ['b3 d6 8.c3', 'F2', 3],
        ['8 ...', 'F2', 4],
        [N, 'F3', 4],
        ['a5 9.', 'F2', 3],
        [B, 'F3', 3],
        ['c2 c5 10.d4', 'F2', 3],
        [Q, 'F3', 4],
        ['c7 11.', 'F2', 3],
        [N, 'F3', 3],
        ['bd2', 'F2', 3],
        [N, 'F3', 4],
        ['c6 12.', 'F2', 3],
        [Q, 'F3', 3],
        ['e2', 'F2', 3],
        ['²', 'F3', 1],
        ['O-O', 'F2', 5],
      ]),
      mkLine(634, [
        ['The knight on ', 'F1'],
        [N, 'F3', 2],
        ['c6 is active, and the copyright mark © 2024 stays untouched in normal prose.', 'F1', 3],
      ]),
    ];

    const roles = fontRoles(lines as never);
    expect(roles.F1).toBe('prose');
    expect(roles.F2).toBe('main');
    expect(roles.F3).toBe('piece');

    const paras = toParagraphs(lines as never, roles);
    const allText = paras.map((p) => p.text).join('\n');
    // Prose with "© 2024" remains intact
    expect(allText).toContain('© 2024 Synthetic Chess Notes.');
    expect(allText).toContain('copyright mark © 2024 stays untouched');
    // Piece font glyphs mapped to DIGITAL_FIG_BASE (U+F100..U+F1FF) adjacent to the square
    const f0 = String.fromCharCode(DIGITAL_FIG_BASE);
    const f1 = String.fromCharCode(DIGITAL_FIG_BASE + 1);
    const f2 = String.fromCharCode(DIGITAL_FIG_BASE + 2);
    expect(allText).toContain(`2. ${f0}f3 ${f0}c6`);
    expect(allText).toContain(`3. ${f1}b5 a6`);
    expect(allText).toContain(`8 ... ${f0}a5`);
    expect(allText).toContain(`10.d4 ${f2}c7`);
    expect(allText).toContain(`12. ${f2}e2² O-O`);
    expect(allText).toContain(`The knight on ${f0}c6 is active`);

    // The parser learns all pieces from legality and places all moves
    const res = parseBook(paras, { title: 'Figurine Test', author: '' });
    expect(res.games).toHaveLength(1);
    expect(res.stats.unplaced).toBe(0);
    const sans: string[] = [];
    for (let n = res.games[0].root; n.children.length; n = n.children[0]) sans.push(n.children[0].san);
    expect(sans).toEqual([
      'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'd3', 'b5',
      'Bb3', 'd6', 'c3', 'Na5', 'Bc2', 'c5', 'd4', 'Qc7', 'Nbd2', 'Nc6', 'Qe2', 'O-O',
    ]);
    const pgn = res.pgn.replace(/\s+/g, ' ');
    expect(pgn).toContain('12. Qe2 $14 O-O');
    expect(pgn).toContain('The knight on Nc6 is active');
    expect(pgn).toContain('© 2024 stays untouched');
  });
});
