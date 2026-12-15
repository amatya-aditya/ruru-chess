// Page layout read from page images (word by word) using synthetic data: columns with a narrow gap,
// zoned pages (full-width text between two-column zones), page headers with varying text,
// and one-move-per-line books ("3 ... f5"), where the main line is saved by move position.
import { describe, expect, it } from 'vitest';
import { bookColumnHints, dropStrayLabels, fontRoles, labelsFromImage, lineBase, pageLines, ppBodyPt, ppBoldThreshold, ppItems, ppSizes, ppWeight, scanPitch, toParagraphs, type PpHeld } from '../src/server/books/pdf.ts';
import { gameHeadOf } from '../src/core/bookparse.ts';

const word = (str: string, x: number, y: number, w = 47, font = 'ocr') => ({ str, x, y, w, size: 10, font });
/** four words of a column line, starting at `x0` (word 47, gap 3) */
const colRow = (tag: string, x0: number, y: number) => [0, 1, 2, 3].map((k) => word(`${tag}${k}`, x0 + k * 50, y));
/** full-width line: eight words, with the fifth spanning the column gap */
const fullRow = (tag: string, y: number) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => word(`${tag}${k}`, 50 + k * 50.6, y));
const first = (lines: Array<{ segs: Array<{ text: string }> }>) => lines.map((l) => l.segs[0].text);

describe('στήλες σε σελίδες από εικόνα', () => {
  // left column 50-247, right 257-454: gap 10 at font size 10... and narrow, 7, further down
  it('σελίδα με ζώνες: δύο στήλες, κείμενο σε όλο το πλάτος, πάλι δύο στήλες', () => {
    const items = [];
    let y = 700;
    for (let r = 0; r < 14; r++, y -= 12) items.push(...colRow(`a${r}L`, 50, y), ...colRow(`a${r}R`, 257, y));
    for (let r = 0; r < 6; r++, y -= 12) items.push(...fullRow(`f${r}w`, y));
    for (let r = 0; r < 14; r++, y -= 12) items.push(...colRow(`b${r}L`, 50, y), ...colRow(`b${r}R`, 257, y));
    const order = first(pageLines(items as never, 1));
    const col = (z: string, side: string) => Array.from({ length: 14 }, (_, r) => `${z}${r}${side}0`);
    expect(order).toEqual([...col('a', 'L'), ...col('a', 'R'), ...Array.from({ length: 6 }, (_, r) => `f${r}w0`), ...col('b', 'L'), ...col('b', 'R')]);
  });

  it('στενό κενό (0,7 του μεγέθους των γραμμάτων): στήλες όταν η δεξιά αρχίζει πάντα στο ίδιο x', () => {
    const items = [];
    let y = 700;
    // (gap 9 at font size 13)
    for (let r = 0; r < 20; r++, y -= 15) items.push(...colRow(`${r}L`, 51, y), ...colRow(`${r}R`, 257, y));
    const order = first(pageLines(items.map((it) => ({ ...it, size: 13 })) as never, 1));
    expect(order.slice(0, 3)).toEqual(['0L0', '1L0', '2L0']);
    expect(order.slice(20, 22)).toEqual(['0R0', '1R0']);
  });

  it('κεφαλίδα σε χωριστές λέξεις, μία πάνω στο κενό: μία γραμμή σε όλο το πλάτος', () => {
    const items = [word('GAME', 150, 730, 24), word('2:', 178, 730, 10), word('KHALIFMAN', 222, 730, 56), word('SVESHNIKOV', 300, 730, 60), word('17', 440, 730, 12)];
    let y = 700;
    for (let r = 0; r < 20; r++, y -= 12) items.push(...colRow(`${r}L`, 50, y), ...colRow(`${r}R`, 260, y));
    const lines = pageLines(items as never, 1);
    expect(lines[0].segs.map((s) => s.text).join(' ')).toBe('GAME 2: KHALIFMAN SVESHNIKOV 17');
    expect(first(lines).slice(1, 3)).toEqual(['0L0', '1L0']);
  });

  it('το κενό των στηλών του βιβλίου σε σελίδα όπου δεν βρίσκεται μόνο του (λίγες γραμμές σε στήλες στο τέλος)', () => {
    const items = [];
    let y = 700;
    for (let r = 0; r < 20; r++, y -= 12) items.push(...fullRow(`f${r}w`, y));
    for (let r = 0; r < 5; r++, y -= 12) items.push(...colRow(`${r}L`, 50, y), ...colRow(`${r}R`, 257, y));
    // on its own: columns merge
    expect(first(pageLines(items as never, 1)).slice(20)).toEqual(['0L0', '1L0', '2L0', '3L0', '4L0']);
    const order = first(pageLines(items as never, 1, 0, { left: 247, right: 257 }));
    expect(order.slice(20)).toEqual(['0L0', '1L0', '2L0', '3L0', '4L0', '0R0', '1R0', '2R0', '3R0', '4R0']);
    // single-column page: the hint changes nothing
    const plain = [];
    for (let r = 0, yy = 700; r < 20; r++, yy -= 12) plain.push(...fullRow(`f${r}w`, yy));
    expect(pageLines(plain as never, 1, 0, { left: 247, right: 257 }).every((l) => l.segs.length === 8)).toBe(true);
  });

  it('το κενό του βιβλίου και όταν μεγάλες γραμμές της αριστερής στήλης μπαίνουν σε αυτό, αν η δεξιά αρχίζει στη θέση της', () => {
    // left column up to 280, while the book gap (page median) is 240-300; right column from 300 with
    // few words (next to diagrams), so the page on its own does not detect the columns
    const leftRow = (tag: string, y: number, end: number) => [0, 1, 2, 3].map((k) => word(`${tag}${k}`, 50 + k * 50, y, k < 3 ? 47 : end - 200));
    const rightRow = (tag: string, y: number, x0: number) => [0, 1].map((k) => word(`${tag}${k}`, x0 + k * 50, y));
    const page = (end: number, x0 = 300) => {
      const items = [];
      let y = 700;
      for (let r = 0; r < 20; r++, y -= 12) items.push(...leftRow(`a${r}L`, y, end));
      for (let r = 0; r < 4; r++, y -= 12) items.push(...leftRow(`b${r}L`, y, end), ...rightRow(`b${r}R`, y, x0));
      return items;
    };
    const hint = { left: 240, right: 300 };
    // on its own, the page merges lines from both columns at the same height
    expect(pageLines(page(280) as never, 1)).toHaveLength(24);
    const order = first(pageLines(page(280) as never, 1, 0, hint));
    expect(order).toHaveLength(28);
    expect(order.slice(20)).toEqual(['b0L0', 'b1L0', 'b2L0', 'b3L0', 'b0R0', 'b1R0', 'b2R0', 'b3R0']);
    // less than one font size before the right column is not a column gap
    expect(pageLines(page(292) as never, 1, 0, hint)).toHaveLength(24);
    // nor when the right text starts further right than the right column (table cells on a single-column page)
    expect(pageLines(page(280, 330) as never, 1, 0, hint)).toHaveLength(24);
  });
});

const seg = (text: string, x: number, font = 'ocr') => ({ text, font, x, end: x + text.length * 5 });
const row = (page: number, y: number, segs: Array<ReturnType<typeof seg>>) => ({ page, x: segs[0].x, y, size: 10, segs });

describe('κεφαλίδες σελίδας', () => {
  it('κεφαλίδα με κείμενο που αλλάζει φεύγει όταν ο αριθμός της απέχει πάντα το ίδιο από τη σελίδα· και η μισή της', () => {
    const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Foxtrot', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet', 'Kilo', 'Lima'];
    const lines: ReturnType<typeof row>[] = [];
    names.forEach((n, i) => {
      const page = i + 1;
      // (page 6: the reader found only the first half of the header)
      lines.push(row(page, 730, [seg(page === 6 ? `GAME ${page}: ${n}` : `GAME ${page}: ${n} – Other${n} ${page + 5}`, 120, 'f1')]));
      lines.push(row(page, 700, [seg(`Body text of page ${page} goes here and continues`, 50, 'f1')]));
      lines.push(row(page, 688, [seg('with a second line that ends the paragraph.', 50, 'f1')]));
    });
    const text = toParagraphs(lines as never, {}).map((p) => p.text).join('\n');
    expect(text).not.toMatch(/GAME/);
    expect(text).toMatch(/Body text of page 6/);
  });
});

describe('λέξεις του αναγνώστη εικόνας με το ίδιο κουτί', () => {
  it('κρατούν το κενό του αναγνώστη ανάμεσά τους («V.Babula - M.Kaminski»): η απόσταση δεν μετριέται· όχι το ψηφιακό κείμενο', () => {
    // (όλα τα γράμματα της γραμμής έγιναν ένα κομμάτι μελάνης, π.χ. λευκά γράμματα σε μαύρη ταινία: κάθε λέξη έχει το κουτί
    // όλης της γραμμής)
    const box = (text: string, font: string) => ({ text, font, x: 260, end: 373 });
    const words = (font: string) => toParagraphs([row(1, 700, [box('V.Babula', font), box('-', font), box('M.Kaminski', font)])] as never, {})[0].text;
    expect(words('ocr-h')).toBe('V.Babula - M.Kaminski');
    expect(words('f1')).toBe('V.Babula-M.Kaminski');
  });
});

describe('βιβλία με μία κίνηση ανά γραμμή, από εικόνα', () => {
  const ROLES = { ocr: 'prose', 'ocr-b': 'main' } as const;
  /** pages with eight "N move" / "N ... move" pairs between text lines; move number at x 95 */
  function book(extra: (page: number, y: number) => ReturnType<typeof row>[]) {
    const lines: ReturnType<typeof row>[] = [];
    for (let page = 1; page <= 3; page++) {
      let y = 720;
      for (let k = 1; k <= 8; k++) {
        const n = String((page - 1) * 8 + k);
        const end = 95 + n.length * 5;
        lines.push(row(page, y, [seg(n, 95, 'ocr-b'), seg('e4', end + 16, 'ocr-b')]));
        lines.push(row(page, (y -= 12), [seg('White plays a natural developing move here,', 50)]));
        lines.push(row(page, (y -= 12), [seg('and the comment goes on for a second line.', 50)]));
        lines.push(row(page, (y -= 12), [seg(n, 95, 'ocr-b'), seg('…', end + 22), seg('e5', end + 70, 'ocr-b')]));
        lines.push(row(page, (y -= 12), [seg('Black answers in the centre, as expected.', 50)]));
        y -= 12;
      }
      lines.push(...extra(page, y));
    }
    return toParagraphs(lines as never, ROLES as never);
  }
  const mainText = (paras: ReturnType<typeof toParagraphs>) => paras.flatMap((p) => p.runs.filter((r) => r.main).map((r) => r.text.trim()));

  it('κίνηση του Μαύρου που έμεινε μόνη της παίρνει αριθμό και κουκκίδες', () => {
    const paras = book((page, y) =>
      page === 3 ? [row(3, y, [seg('25', 95, 'ocr-b'), seg('d4', 121, 'ocr-b')]), row(3, y - 12, [seg('See the notes to this move in the last game.', 50)]), row(3, y - 24, [seg('c5', 175, 'ocr-b')])] : [],
    );
    expect(mainText(paras)).toContain('25 … c5');
  });

  it('«σημάδι, κίνηση» και «αριθμός, σκουπίδι, κίνηση»: οι κουκκίδες που διαβάστηκαν λάθος', () => {
    const paras = book((page, y) =>
      page === 3
        ? [
            row(3, y, [seg('25', 95, 'ocr-b'), seg('d4', 121, 'ocr-b')]),
            row(3, y - 12, [seg('A comment about the move just played by White.', 50)]),
            row(3, y - 24, [seg('*', 127), seg('exd4', 175, 'ocr-b')]),
            row(3, y - 36, [seg('Another comment follows the capture on d4.', 50)]),
            row(3, y - 48, [seg('26', 95, 'ocr-b'), seg('●1', 127), seg('Nxd4', 175, 'ocr-b')]),
          ]
        : [],
    );
    const main = mainText(paras);
    expect(main).toContain('25 … exd4');
    expect(main).toContain('26 … Nxd4');
  });

  it('γραμμή-κίνηση που δεν βγήκε έντονη αλλά έχει την εσοχή των κινήσεων είναι κύρια γραμμή· στο περιθώριο όχι', () => {
    const paras = book((page, y) =>
      page === 3
        ? [row(3, y, [seg('25', 95), seg('Re1', 121)]), row(3, y - 12, [seg('White defends the pawn. The alternative is', 50)]), row(3, y - 24, [seg('26', 50), seg('Nc3', 66)])]
        : [],
    );
    const main = mainText(paras);
    expect(main).toContain('25 Re1');
    expect(main.join(' ')).not.toMatch(/26/);
  });

  it('ο αριθμός κίνησης που δεν βγήκε έντονος μένει με την κίνησή του', () => {
    const paras = book((page, y) => (page === 3 ? [row(3, y, [seg('25', 95), seg('Nd4', 121, 'ocr-b'), seg('d5', 175, 'ocr-b')])] : []));
    expect(mainText(paras)).toContain('25 Nd4 d5');
  });
});

describe('σελίδες από εικόνα: κεφαλίδα μέρους χωρίς αριθμό σελίδας και τίτλος ενότητας με κεφαλαία', () => {
  const ROLES = { ocr: 'prose', 'ocr-h': 'main' } as const;
  const body = (page: number) => [row(page, 700, [seg(`Body text of page ${page} goes here and continues`, 50)]), row(page, 688, [seg('with a second line that ends the paragraph.', 50)])];

  it('η ίδια πάνω γραμμή σε τρεις σελίδες φεύγει (όποια ομάδα σχήματος κι αν έχει το σύμβολο)· πιο χαμηλά μένει', () => {
    const lines: ReturnType<typeof row>[] = [];
    for (let page = 1; page <= 6; page++) {
      // (the knight symbol belongs to a different group on each page)
      if (page !== 4) lines.push(row(page, 730, [seg(`1.e4 c5 2.${String.fromCharCode(0xe000 + page)}f3 e6`, 50)]));
      // (page 4, section start: the same line lower down is book body text)
      else lines.push(row(page, 712, [seg('1.e4 c5 2.f3 e6', 50, 'ocr-h')]));
      lines.push(...body(page));
    }
    const paras = toParagraphs(lines as never, ROLES as never);
    expect(paras.filter((p) => /1\.e4 c5/.test(p.text)).map((p) => p.page)).toEqual([4]);
    expect(paras.filter((p) => /Body text/.test(p.text))).toHaveLength(6);
  });

  it('ο τίτλος της ενότητας (κινήσεις και από κάτω κεφαλαία) πάει στην αρχή της σελίδας, τα κεφαλαία πρώτα', () => {
    const lines = [
      ...body(1),
      // right column starts with the title
      row(1, 730, [seg('1.e4 c5 2.Nf3 e6 3.d4 cd4', 50, 'ocr-h')]),
      row(1, 718, [seg('4.Nd4 Nc6 5.Nb5 d6', 50, 'ocr-h')]),
      row(1, 694, [seg('QUICK REPERTOIRE', 50, 'ocr-h')]),
      row(1, 660, [seg('The right column goes on with its own text.', 50)]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    expect(paras.map((p) => `${p.heading ? 'H ' : ''}${p.text.trim().slice(0, 16)}`)).toEqual(['H QUICK REPERTOIRE', '1.e4 c5 2.Nf3 e6', 'Body text of pag', 'The right column']);
    expect(paras[1].text.replace(/\s+/g, ' ').trim()).toBe('1.e4 c5 2.Nf3 e6 3.d4 cd4 4.Nd4 Nc6 5.Nb5 d6');
    expect(paras[1].runs.every((r) => r.main)).toBe(true);
  });

  it('συνέχεια σε 2η σελίδα με λίγες γραμμές: το τέλος της παρτίδας («… 0-1») μένει πριν από την παραπομπή με κεφαλαία', () => {
    const lines = [
      ...body(1),
      row(1, 676, [seg('60.Kb4 Kd4 61.Kb5 Kd5 62.Kb6 Kd6 63.a6', 50, 'ocr-h')]),
      row(1, 664, [seg('A version of diagram [A] has been reached again.', 50)]),
      // (three-line snip: all "at the top" of its page)
      row(2, 40, [seg('63...Rb1+!-+ 64.Ka7 Kc6 65.Ka8', 5, 'ocr-h')]),
      row(2, 28, [seg('Kb6 66.a7 Rg1 0-1', 5, 'ocr-h')]),
      row(2, 16, [seg('ENDING 22', 5, 'ocr-h')]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never).filter((p) => p.page === 2);
    expect(paras.map((p) => `${p.heading ? 'H ' : ''}${p.text.replace(/\s+/g, ' ').trim()}`)).toEqual(['63...Rb1+!-+ 64.Ka7 Kc6 65.Ka8 Kb6 66.a7 Rg1 0-1', 'H ENDING 22']);
  });
});

describe('σελίδα με ζώνες όπου οι γραμμές σε όλο το πλάτος είναι πάνω από το 30% (μεικτή διάταξη)', () => {
  it('οι στήλες βρίσκονται από το κοινό κενό τους, και η μεγάλη επικεφαλίδα στο αριστερό μισό είναι σε όλο το πλάτος', () => {
    const items = [];
    let y = 700;
    for (let r = 0; r < 5; r++, y -= 12) items.push(...colRow(`a${r}L`, 50, y), ...colRow(`a${r}R`, 257, y));
    items.push({ str: 'Heading', x: 50, y: (y -= 6), w: 120, size: 15, font: 'ocr' });
    y -= 18;
    for (let r = 0; r < 10; r++, y -= 12) items.push(...fullRow(`f${r}w`, y));
    for (let r = 0; r < 5; r++, y -= 12) items.push(...colRow(`b${r}L`, 50, y), ...colRow(`b${r}R`, 257, y));
    const order = first(pageLines(items as never, 1));
    const col = (z: string, side: string) => Array.from({ length: 5 }, (_, r) => `${z}${r}${side}0`);
    expect(order).toEqual([...col('a', 'L'), ...col('a', 'R'), 'Heading', ...Array.from({ length: 10 }, (_, r) => `f${r}w0`), ...col('b', 'L'), ...col('b', 'R')]);
  });
});

describe('κεφαλίδα «Game N» σε σελίδες από εικόνα', () => {
  const ROLES = { ocr: 'prose', 'ocr-b': 'main', 'ocr-h': 'prose' } as const;

  it('χωρίζει πριν και μετά τη γραμμή «Game N» (και σε χωριστά word-segments) κρατώντας τους παίκτες/τόπο/κινήσεις μαζί με lineStarts για το gameHeadOf', () => {
    const lines = [
      row(1, 700, [seg('Intro text ending right above the game.', 50)]),
      // as output by PP-OCR: each word in a separate segment with no space between them
      row(1, 686, [seg('Game', 80, 'ocr-h'), seg('1', 108, 'ocr-h')]),
      row(1, 672, [seg('Alice', 75, 'ocr-b'), seg('Alpha', 105, 'ocr-b')]),
      row(1, 658, [seg('Bob', 75, 'ocr-b'), seg('Beta', 96, 'ocr-b')]),
      row(1, 644, [seg('Athens', 78), seg('1995', 114)]),
      row(1, 630, [seg('1.e4', 72, 'ocr-b'), seg('e5', 96, 'ocr-b'), seg('2.Nf3', 112, 'ocr-b'), seg('Nc6', 142, 'ocr-b')]),
      row(1, 600, [seg('Game', 80, 'ocr-h'), seg('2', 108, 'ocr-h'), seg('–', 118, 'ocr-h'), seg('Carol', 128, 'ocr-h'), seg('Gamma', 160, 'ocr-h')]),
      row(1, 586, [seg('1.d4', 72, 'ocr-b'), seg('d5', 96, 'ocr-b')]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    expect(paras.map((p) => p.text)).toEqual([
      'Intro text ending right above the game.',
      'Game 1',
      'Alice Alpha Bob Beta Athens 1995 1.e4 e5 2.Nf3 Nc6',
      'Game 2 – Carol Gamma',
      '1.d4 d5',
    ]);
    expect(gameHeadOf(paras[2])).toMatchObject({ white: 'Alice Alpha', black: 'Bob Beta', site: 'Athens', year: '1995' });
  });

  it('δεν επηρεάζει ψηφιακές γραμματοσειρές ούτε αναφορές πρόζας σε «Game N»', () => {
    // digital fonts: no change
    const dig = [
      row(1, 700, [seg('Game 1', 80, 'f1')]),
      row(1, 686, [seg('Alice Alpha', 75, 'f1')]),
    ];
    expect(toParagraphs(dig as never, { f1: 'prose' })).toHaveLength(1);
    // references inside image-based prose: do not break the paragraph
    const prose = [
      row(1, 700, [seg('As already shown in the opening notes,', 50)]),
      row(1, 686, [seg('Game 1 shows how White develops fast.', 50)]),
      row(1, 672, [seg('Game 1 (Alpha – Beta) illustrates this.', 50)]),
      row(1, 658, [seg('(See Game 1, Alpha-Beta)', 50)]),
      row(1, 644, [seg('Game 1.', 50)]),
    ];
    expect(toParagraphs(prose as never, ROLES as never)).toHaveLength(1);
  });
});

describe('ppBodyPt / ppSizes: σταθερό μέγεθος σε αραιές σελίδες και με διαφορετική κλίμακα DPI', () => {
  const mkWord = (text: string, x0: number, y0: number, sw: number, em: number) => ({ text, x0, y0, x1: x0 + 60, y1: y0 + em, sw });
  const heldPage = (page: number, ih: number, lines: Array<{ em: number; text: string; sw?: number; x0?: number; y0?: number }>, areas: Array<[number, number, number, number]> = []): PpHeld => ({
    job: { page, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
    fr: { x0: 0, y0: 0, w: 600, h: 800 },
    iw: Math.round(ih * 0.75),
    ih,
    boards: { items: [], areas },
    words: lines.map((l, i) => [mkWord(l.text, l.x0 ?? 50, l.y0 ?? 50 + i * 60, l.sw ?? l.em * 0.09, l.em)]),
    ems: lines.map((l) => l.em),
    pending: [],
  });

  it('αγνοεί γραμμές μέσα σε σκακιέρα και μετατρέπει τη διάμεσο του βιβλίου από PDF points στα pixel αραιής σελίδας με άλλο DPI', () => {
    // page 1 (dense, 2000px height -> sy = 0.4): 10 lines of 50px (= 20pt)
    const dense = heldPage(
      1,
      2000,
      Array.from({ length: 10 }, (_, i) => ({ em: 50, text: `Normal body line ${i}` })),
    );
    // page 2 (sparse, half DPI 1000px height -> sy = 0.8): 3 normal lines (~25px = 20pt) + 8 huge ones inside the board (60px)
    const sparse = heldPage(
      2,
      1000,
      [
        { em: 29, text: 'Solution 2', y0: 40 },
        ...Array.from({ length: 8 }, (_, i) => ({ em: 60, text: 'Piece', x0: 200, y0: 200 + i * 20 })),
        { em: 19, text: '8.Qd2!', y0: 700 },
        { em: 25, text: 'Much stronger move.', y0: 750 },
      ],
      [[100, 120, 460, 480]],
    );
    const bodyPt = ppBodyPt([dense, sparse]);
    expect(bodyPt).toBeCloseTo(20, 5);
    // sparse page: 20pt / sy(0.8) = 25px (not 50px raw pixels, nor 60px from the board)
    const sz = ppSizes(sparse, bodyPt);
    expect(sz.body).toBeCloseTo(25, 5);
    expect(sz.em[9]).toBeCloseTo(25, 5);
  });

  it('η εφεδρεία των αραιών σελίδων είναι το σώμα των γεμάτων σελίδων: λίγες γραμμές σκουπίδια δεν τη μετακινούν', () => {
    // five full pages (sy = 0.4) with 5 lines of 50px (20pt) and 4 of 40px (16pt) each: body 50px = 20pt.
    // The median of all lines (25 at 20pt, 20 at 16pt) is also 20pt, but close to the threshold: seven lines
    // 30px garbage on one page (pieces from an undetected board) pulled it down to 16pt
    const full = (p: number, junk = 0) =>
      heldPage(p, 2000, [
        ...Array.from({ length: 5 }, (_, i) => ({ em: 50, text: `Main line ${i}` })),
        ...Array.from({ length: 4 }, (_, i) => ({ em: 40, text: `Note line ${i}` })),
        ...Array.from({ length: junk }, () => ({ em: 30, text: '皇' })),
      ]);
    const clean = [1, 2, 3, 4, 5].map((p) => full(p));
    const lost = [1, 2, 3, 4].map((p) => full(p)).concat(full(5, 7));
    expect(ppBodyPt(clean)).toBeCloseTo(20, 5);
    expect(ppBodyPt(lost)).toBeCloseTo(20, 5);
    // sparse page: takes the body size from full pages (20pt / 0.4 = 50px)
    const sparse = heldPage(6, 2000, [
      { em: 47, text: 'White to play' },
      { em: 41, text: '1.e4 e5' },
    ]);
    expect(ppSizes(sparse, ppBodyPt([...lost, sparse])).body).toBeCloseTo(50, 5);
  });

  it('πυκνή σελίδα κρατά τη δική της διάμεσο ακόμη και αν διαφέρει από την εφεδρεία του βιβλίου', () => {
    const denseOther = heldPage(
      1,
      2000,
      Array.from({ length: 10 }, (_, i) => ({ em: 64, text: `Larger scan line ${i}` })),
    );
    expect(ppSizes(denseOther, 20).body).toBe(64);
  });

  it('σε γεμάτη σελίδα με διάγραμμα, γραμμή κειμένου κοντά στη διάμεσο του κειμένου παίρνει το σώμα: όχι έντονη', () => {
    // 10 text lines of 48px (one, with fewer tall letters, measures 45px) and 15 "lines" of 59px inside the
    // board (coordinates, pieces): the overall median, the body size, is 59px. The 45px line fell below the body
    // range, and its glyphs, identical to the others, came out thick for its size: bold, like a main line.
    // A line that is genuinely bold at the same height stays bold
    const sw = 48 * 0.09;
    const page = heldPage(
      1,
      2000,
      [
        ...Array.from({ length: 15 }, (_, i) => ({ em: 59, text: String(8 - (i % 8)), x0: 200, y0: 100 + i * 20 })),
        ...Array.from({ length: 9 }, (_, i) => ({ em: 48, text: `Normal body line ${i}`, sw, y0: 600 + i * 60 })),
        { em: 45, text: 'Another line of the body', sw, y0: 1200 },
        { em: 44, text: '12.Nc3 Bb7 13.Rd1', sw: sw * 1.3, y0: 1260 },
      ],
      [[60, 30, 140, 200]],
    );
    const sz = ppSizes(page);
    expect(sz.em[24]).toBe(sz.body);
    const items = ppItems(page, ppWeight([page]));
    expect(items.find((it) => it.str === 'Another line of the body')?.font).toBe('ocr');
    expect(items.find((it) => it.str === '12.Nc3 Bb7 13.Rd1')?.font).toBe('ocr-b');
  });

  it('αυτόνομος μεγάλος αριθμός άσκησης (≥ 1,15·body) δεν κατεβαίνει στο body, ενώ κανονικός αριθμός/πρόζα συνεχίζουν να εξομαλύνονται', () => {
    // sparse page (sy = 0.5 -> fallbackPt 10.8pt = 21.6px): puzzle number 27px (= 13.5pt = 1.25*body) keeps its height,
    // while normal page number 23.5px (1.09*body) and normal prose line 26px (1.20*body) snap to body
    const sparse = heldPage(2, 1600, [
      { em: 27, text: '3', sw: 3.6, y0: 60 },
      { em: 23.5, text: '24', sw: 2.0, y0: 120 },
      { em: 26, text: 'White to play', sw: 2.3, y0: 180 },
      { em: 19.2, text: 'Alpha – Beta, City 2012', sw: 1.8, y0: 240 },
    ]);
    const sz = ppSizes(sparse, 10.8);
    expect(sz.body).toBeCloseTo(21.6, 5);
    expect(sz.em[0]).toBeCloseTo(27, 5); // large puzzle number preserves its actual size
    expect(sz.em[1]).toBeCloseTo(21.6, 5); // normal number (≤ 1.14*body) snaps
    expect(sz.em[2]).toBeCloseTo(21.6, 5); // text line (≤ 1.28*body) snaps
    expect(sz.em[3]).toBeCloseTo(21.6, 5); // caption (≥ 0.78*body) snaps
  });

  it('γραμμή που μεγαλώνει μόνο από τις παρενθέσεις (μέγεθος χωρίς αυτές στο `baseEms`) γίνεται snap στο body· επικεφαλίδα όχι', () => {
    // 10 lines of 50px; "1.♔f2?? h4! 2.♔f3 (2.♔g2 g4) 2...h3" 65px (1.3*body) with parentheses, 60px without them;
    // 65px heading without parentheses
    const lines = [
      ...Array.from({ length: 10 }, (_, i) => ({ em: 50, text: `Normal body line ${i}` })),
      { em: 65, text: '1.Kf2?? h4! 2.Kf3 (2.Kg2 g4) 2...h3' },
      { em: 65, text: 'Queen versus Pawns' },
    ];
    const sz = ppSizes({ ...heldPage(1, 2000, lines), baseEms: [...lines.slice(0, 10).map((l) => l.em), 60, 65] }, 20);
    expect(sz.body).toBe(50);
    expect(sz.em[10]).toBe(50);
    expect(sz.em[11]).toBe(65);
    // (without `baseEms`, as before)
    expect(ppSizes(heldPage(1, 2000, lines), 20).em[10]).toBe(65);
  });

  it('γραμμή που μεγαλώνει μόνο από τα σύμβολα κομματιών (μέγεθος χωρίς αυτά στο `figEms`) γίνεται snap στο body· επικεφαλίδα όχι', () => {
    // 10 γραμμές των 50px· «1.e4 c5 2.♘f3 d6 3.♗b5† ♗d7 4.♗xd7† ♕xd7» 65px (1,3·body) με τα σύμβολα, 56px χωρίς αυτά·
    // επικεφαλίδα 65px χωρίς σύμβολα
    const lines = [
      ...Array.from({ length: 10 }, (_, i) => ({ em: 50, text: `Normal body line ${i}` })),
      { em: 65, text: '1.e4 c5 2.Nf3 d6 3.Bb5+ Bd7 4.Bxd7+ Qxd7' },
      { em: 65, text: 'Queen versus Pawns' },
    ];
    const sz = ppSizes({ ...heldPage(1, 2000, lines), figEms: [...lines.slice(0, 10).map((l) => l.em), 56, 65] }, 20);
    expect(sz.body).toBe(50);
    expect(sz.em[10]).toBe(50);
    expect(sz.em[11]).toBe(65);
    // (χωρίς `figEms`, όπως πριν)
    expect(ppSizes(heldPage(1, 2000, lines), 20).em[10]).toBe(65);
  });

  it('labelsFromImage: σελίδα OCR όπου όλες οι λέξεις καταναλώθηκαν από annotateDiagrams μένει scanned (δεν σβήνονται οι ετικέτες), ενώ ψηφιακή σελίδα όχι', () => {
    const diagLine = (page: number, id: number, label: string) => ({
      page,
      x: 50,
      y: 600 - id * 10,
      size: 10,
      segs: [],
      diagram: { placement: '8/8/8/8/8/8/8/8', turn: null, label, caption: '', x: 50, y: 600, id },
    });
    // p. 26: diagrams only (0 leftover ocr segs); p. 27: normal ocr text + diagrams (per-chapter numbering)
    const lines = [
      diagLine(26, 0, '3'),
      diagLine(26, 1, '4'),
      diagLine(26, 2, '5'),
      diagLine(26, 3, '6'),
      row(27, 740, [seg('Chapter 1', 50, 'ocr')]),
      diagLine(27, 4, '1'),
      diagLine(27, 5, '2'),
      diagLine(27, 6, '3'),
      diagLine(27, 7, '4'),
    ];
    // without ocrPageSet, p. 26 is missing from fromImage -> false
    expect(labelsFromImage(lines as never)).toBe(false);
    // with ocrPageSet = {26, 27} -> true and dropStrayLabels keeps all repeated chapter labels
    expect(labelsFromImage(lines as never, new Set([26, 27]))).toBe(true);
    const diags = lines.filter((l): l is ReturnType<typeof diagLine> => 'diagram' in l).map((l) => l.diagram);
    dropStrayLabels(diags as never, labelsFromImage(lines as never, new Set([26, 27])));
    expect(diags.map((d) => d.label)).toEqual(['3', '4', '5', '6', '1', '2', '3', '4']);
    // negative: page 30 is digital (not in ocrPageSet and has a digital font) -> false
    const mixed = [...lines, row(30, 740, [seg('Digital text', 50, 'f1')]), diagLine(30, 8, '5')];
    expect(labelsFromImage(mixed as never, new Set([26, 27]))).toBe(false);
  });

  it('καθαρή γραμμή συντεταγμένων («a C e g») ακριβώς κάτω από τη σκακιέρα κόβεται, ενώ γραμμή κινήσεων μένει', () => {
    // board at y 100-350 (box height 250): coordinates at y = 356 (~2.4% below y1) are clipped, moves at y = 356 stay
    const h: PpHeld = {
      job: { page: 1, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
      fr: { x0: 0, y0: 0, w: 600, h: 800 },
      iw: 600,
      ih: 800,
      boards: { items: [], areas: [[150, 100, 400, 350]] },
      words: [
        [
          { text: 'a', x0: 170, y0: 350, x1: 180, y1: 362, sw: 3 },
          { text: 'C', x0: 220, y0: 350, x1: 230, y1: 362, sw: 3 },
          { text: 'e', x0: 270, y0: 350, x1: 280, y1: 362, sw: 3 },
          { text: 'g', x0: 320, y0: 350, x1: 330, y1: 362, sw: 3 },
        ],
        [
          { text: '16.Nf3', x0: 170, y0: 350, x1: 220, y1: 362, sw: 3 },
          { text: 'Ne3', x0: 230, y0: 350, x1: 270, y1: 362, sw: 3 },
        ],
      ],
      ems: [18, 12],
      pending: [],
    };
    const items = ppItems(h, 0.09, 12);
    expect(items.map((it) => it.str)).toEqual(['16.Nf3', 'Ne3']);
  });

  it('κίνηση πιονιού δύο γραμμάτων σε γραμμή κινήσεων στο περιθώριο της σκακιέρας μένει· στο εσωτερικό της, ή χωρίς κίνηση με αριθμό, φεύγει', () => {
    // σκακιέρα σε y 100–350 (περιθώριο 6,5%: ~16 px)· η γραμμή στο πάνω άκρο, κέντρο στο y = 104
    const h = (line: Array<[string, number, number]>): PpHeld => ({
      job: { page: 1, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
      fr: { x0: 0, y0: 0, w: 600, h: 800 },
      iw: 600,
      ih: 800,
      boards: { items: [], areas: [[150, 100, 400, 350]] },
      words: [line.map(([text, x0, y0]) => ({ text, x0, y0, x1: x0 + 10 * text.length, y1: y0 + 12, sw: 3 }))],
      ems: [12],
      pending: [],
    });
    expect(ppItems(h([['18.Bf4!', 60, 98], ['e4', 160, 98], ['19.Na3', 190, 98]]), 0.09, 12).map((it) => it.str)).toEqual(['18.Bf4!', 'e4', '19.Na3']);
    // (χωρίς κίνηση με αριθμό έξω από τη σκακιέρα: συντεταγμένες ή σκουπίδια της)
    expect(ppItems(h([['e4', 160, 98], ['d5', 190, 98]]), 0.09, 12).map((it) => it.str)).toEqual([]);
    // (στο εσωτερικό της σκακιέρας φεύγει και σε γραμμή κινήσεων)
    expect(ppItems(h([['18.Bf4!', 60, 200], ['e4', 200, 200]]), 0.09, 12).map((it) => it.str)).toEqual(['18.Bf4!']);
  });
});

describe('ppWeight & fontRoles: bold-heavy απόκομμα vs πρόζα με χοντρό μελάνι vs πλήρες βιβλίο', () => {
  const mkHeld = (page: number, words: Array<{ text: string; ratio: number }>): PpHeld => {
    const em = 40;
    return {
      job: { page, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
      fr: { x0: 0, y0: 0, w: 600, h: 800 },
      iw: 1200,
      ih: 1600,
      boards: { items: [], areas: [] },
      words: words.map((w, i) => [{ text: w.text, x0: 50, y0: 50 + i * 45, x1: 200, y1: 50 + i * 45 + em, sw: w.ratio * em }]),
      ems: words.map(() => em),
      pending: [],
    };
  };

  it('σε bold-heavy απόκομμα 1 σελίδας ξεχωρίζουν τα έντονα (main) και το fontRoles κρατά την πρόζα σε ocr', () => {
    const moves = ['1.e4', '2.Nf3', '3.Bc4', '4.d3', '5.Nc3', '6.Bg5', '7.Qd2', '8.O-O', '9.h3', '10.Re1', '11.Nd5', '12.Bb3', '13.c3', '14.d4'];
    const prose = ['Here', 'starts', 'the', 'main', 'plan', 'for'];
    const h = mkHeld(1, [...moves.map((t) => ({ text: t, ratio: 0.148 })), ...prose.map((t) => ({ text: t, ratio: 0.09 }))]);
    const w = ppWeight([h]);
    expect(w).toBeCloseTo(0.09, 3);
    const items = ppItems(h, w, ppBodyPt([h]));
    expect(items.filter((it) => it.font === 'ocr-b')).toHaveLength(moves.length);
    expect(items.filter((it) => it.font === 'ocr')).toHaveLength(prose.length);
    const roles = fontRoles(pageLines(items, 1));
    expect(roles['ocr-b']).toBe('main');
    expect(roles.ocr).toBe('prose');
  });

  it('καθαρή πρόζα με χοντρό μελάνι (διάμεσος > 0,11) δεν γίνεται έντονη', () => {
    const ratios = [0.108, 0.11, 0.111, 0.112, 0.114, 0.115, 0.116, 0.118, 0.119, 0.121, 0.122];
    const h = mkHeld(1, ratios.map((ratio, i) => ({ text: `word${i}`, ratio })));
    const w = ppWeight([h]);
    const items = ppItems(h, w, ppBodyPt([h]));
    expect(items.every((it) => it.font === 'ocr')).toBe(true);
  });

  it('σε πλήρες βιβλίο (≥ 3 σελίδες και ≥ 120 λέξεις) επιστρέφει αμετάβλητη τη διάμεσο', () => {
    const pageWords = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ text: `word${i}`, ratio: i < 15 ? 0.088 : 0.125 }));
    const pages = [1, 2, 3].map((p) => mkHeld(p, pageWords(45)));
    expect(ppWeight(pages)).toBeCloseTo(0.125, 5);
  });
});

describe('4-στηλα δισέλιδα spreads (depth=1 hints) και εσοχή δεξιάς στήλης σε OCR', () => {
  const mkCol = (tag: string, x0: number, y: number, font = 'ocr') => [0, 1, 2, 3].map((k) => word(`${tag}${k}`, x0 + k * 45, y, 42, font));
  const mkSpread = (page: number, rightWideRows = 0) => {
    const items = [];
    let y = 700;
    // left page: col 1 (x=50..227) & col 2 (x=250..427), gap 227..250
    // center fold: 427..560
    // right page: col 3 (x=560..737) & col 4 (x=760..937), gap 737..760
    for (let r = 0; r < 18; r++, y -= 14) {
      items.push(...mkCol(`p${page}c1r${r}_`, 50, y), ...mkCol(`p${page}c2r${r}_`, 250, y));
      if (r < rightWideRows) {
        // full-width line across the right page (bridges the 737..760 gap)
        for (let k = 0; k < 8; k++) items.push(word(`p${page}w${r}_${k}`, 560 + k * 47, y, 44));
      } else {
        items.push(...mkCol(`p${page}c3r${r}_`, 560, y), ...mkCol(`p${page}c4r${r}_`, 760, y));
      }
    }
    return { page, items };
  };

  it('δεξιά στήλη OCR με εσοχή (+22pt, near ≥ 80%) χωρίζεται, ενώ σε ψηφιακή γραμματοσειρά ή διάσπαρτη μονόστηλη όχι', () => {
    const build = (font: string, scattered = false) => {
      const items = [];
      let y = 700;
      for (let r = 0; r < 16; r++, y -= 14) {
        items.push(...mkCol(`L${r}_`, 50, y, font));
        const rx = scattered ? 255 + (r % 6) * 24 : r < 3 ? 255 : 277; // 3 lines at the margin (> limit=2) + 13 indented by +22pt
        items.push(...mkCol(`R${r}_`, rx, y, font));
      }
      return items;
    };
    // positive: scanned words (ocr) with indent -> splits into 2 columns (16 left + 16 right)
    const ocrOrder = first(pageLines(build('ocr') as never, 1));
    expect(ocrOrder.slice(0, 3)).toEqual(['L0_0', 'L1_0', 'L2_0']);
    expect(ocrOrder.slice(16, 19)).toEqual(['R0_0', 'R1_0', 'R2_0']);
    // negative 1: same geometry with digital font -> does not relax modeAlign
    const digLines = pageLines(build('f1') as never, 1);
    expect(digLines).toHaveLength(16);
    // negative 2: scattered right-column starts (near < 80%) -> does not split
    const scatLines = pageLines(build('ocr', true) as never, 1);
    expect(scatLines).toHaveLength(16);
  });

  it('4-στηλο spread με αδιάσπαστο δεξί μισό σώζεται από το book-wide depth=1 hint σε ωμά x· σε κανονικό 2-στηλο το sub μένει undefined', () => {
    const spreads = [mkSpread(1), mkSpread(2), mkSpread(3), mkSpread(4, 13)]; // p. 4: only 5 two-column lines on the right page
    const hints = bookColumnHints(spreads as never);
    const hEven = hints[0]!;
    expect(hEven).not.toBeNull();
    expect(hEven.sub?.[0]).not.toBeNull();
    expect(hEven.sub?.[1]).not.toBeNull();
    // raw x coordinates of the right half (~737..760, before shifting)
    expect(hEven.sub![1]!.left).toBeGreaterThan(700);
    expect(hEven.sub![1]!.right).toBeLessThan(780);
    // without hint, spread 4's right page does not split on the last 5 lines; with hint, Col 3 and Col 4 separate cleanly
    const withoutHint = first(pageLines(spreads[3].items as never, 4));
    expect(withoutHint.filter((s) => s.startsWith('p4c4r'))).toHaveLength(0);
    const withHint = first(pageLines(spreads[3].items as never, 4, 0, hEven));
    expect(withHint.filter((s) => s.startsWith('p4c1r'))).toHaveLength(18);
    expect(withHint.filter((s) => s.startsWith('p4c2r'))).toHaveLength(18);
    expect(withHint.filter((s) => s.startsWith('p4c3r'))).toHaveLength(5);
    expect(withHint.filter((s) => s.startsWith('p4c4r'))).toHaveLength(5);
    // Col 3 precedes Col 4
    expect(withHint.indexOf('p4c3r13_0')).toBeLessThan(withHint.indexOf('p4c4r13_0'));

    // negative: normal 2-column book (6 pages) -> depth=0 hint exists, but sub is undefined
    const twoCol = [1, 2, 3, 4, 5, 6].map((page) => {
      const items = [];
      for (let r = 0, y = 700; r < 18; r++, y -= 14) items.push(...colRow(`a${r}L`, 50, y), ...colRow(`a${r}R`, 257, y));
      return { page, items };
    });
    const twoHints = bookColumnHints(twoCol as never);
    expect(twoHints[0]).not.toBeNull();
    expect(twoHints[0]!.sub).toBeUndefined();
    expect(twoHints[1]!.sub).toBeUndefined();
  });
});

describe('ppItems & joinSegs: σταθερότητα έντονων σε μικρότερη bold γραμματοσειρά, άκρα γραμμής, 2-γράμματες κινήσεις και ocr-h', () => {
  const mkLine = (words: Array<{ text: string; sw: number; swMove?: number }>, y = 200) =>
    words.map((w, i) => ({ text: w.text, x0: 50 + i * 90, y0: y, x1: 120 + i * 90, y1: y + 40, sw: w.sw, swMove: w.swMove }));
  const mkHeld = (lines: Array<{ em: number; words: Array<{ text: string; sw: number; swMove?: number }> }>): PpHeld => ({
    job: { page: 1, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
    fr: { x0: 0, y0: 0, w: 600, h: 800 },
    iw: 1200,
    ih: 1600,
    boards: { items: [], areas: [] },
    words: lines.map((l, i) => mkLine(l.words, 60 + i * 55)),
    ems: lines.map((l) => l.em),
    pending: [],
  });
  const bodyLines = (n: number, em = 50, sw = 4.4) =>
    Array.from({ length: n }, (_, i) => ({
      em,
      words: [
        { text: `Body${i}`, sw },
        { text: 'regular', sw },
        { text: 'prose', sw },
        { text: 'line', sw },
      ],
    }));

  it('τοπικό rhoEm: σύντομη bold γραμμή μικρότερης γραμματοσειράς βγαίνει ocr-b χωρίς να αλλάζει size/scale· κανονική πρόζα μένει ocr', () => {
    // weight = 0.088, body = 50 -> normal sw = 4.4; smaller bold font: em = 37..39.1, sw = 4.95..5.8
    const h = mkHeld([
      ...bodyLines(10, 50, 4.4),
      { em: 37, words: [{ text: '11...f5!!', sw: 5.0 }] }, // ≤ 0.78*body, ≥ 3 tall chars, sw/body/w = 1.14 ≥ 1.08 -> ocr-b
      { em: 39.1, words: [{ text: '10...Qxg2', sw: 5.8 }, { text: '11.Rf1', sw: 4.95 }] }, // 0,782*body, sw/body/w ≥ 1,12 ≥ 1,08 -> ocr-b
      { em: 37, words: [{ text: '8.0-0-0', sw: 4.4 }] }, // ≤ 0.78*body but normal stroke width (sw/body/w = 1.00 < 1.08) -> ocr
      { em: 30, words: [{ text: 'a', sw: 4.4 }, { text: 'c', sw: 4.4 }, { text: 'e', sw: 4.4 }] }, // < 3 tall chars -> stays body -> ocr
      { em: 39.1, words: [{ text: 'Regular', sw: 4.4 }, { text: 'Line', sw: 4.4 }] }, // 0.782*body but sw/body/w = 1.00 < 1.08 -> ocr
    ]);
    const items = ppItems(h, 0.088);
    const byStr = (s: string) => items.find((it) => it.str === s)!;
    expect(byStr('11...f5!!').font).toBe('ocr-b');
    expect(byStr('11...f5!!').size).toBeCloseTo(25, 5); // 50 * sy(0.5) unchanged
    expect(byStr('10...Qxg2').font).toBe('ocr-b');
    expect(byStr('11.Rf1').font).toBe('ocr-b');
    expect(byStr('8.0-0-0').font).toBe('ocr');
    expect(byStr('a').font).toBe('ocr');
    expect(byStr('Regular').font).toBe('ocr');
  });

  it('2-γράμματη κίνηση πιονιού («c5»), bold κίνηση σε άκρο γραμμής («5.d4!:») και sandwiched dropout σε γραμμή κινήσεων', () => {
    // weight = 0.080, body = 60 -> normal sw = 4.80
    const h = mkHeld([
      ...bodyLines(10, 60, 4.8),
      // 2-letter pawn move "c5" (rho = 1.46, sure) keeps ocr-b, while "If" (rho = 1.46) stays ocr
      { em: 60, words: [{ text: 'c5', sw: 7.0 }, { text: '12...Nxc3', sw: 4.8 }, { text: '13.bxc3', sw: 4.8 }] },
      { em: 60, words: [{ text: 'If', sw: 7.0 }, { text: 'White', sw: 4.8 }, { text: 'plays', sw: 4.8 }] },
      // line edge: bold move "5.d4!:" (rho = 1.34, sw ≥ 1.25*4.8) is rescued; normal "5.d3" (rho = 1.15) & prose "better" (rho = 1.32) stay ocr
      { em: 60, words: [{ text: 'does', sw: 4.8 }, { text: 'not', sw: 4.8 }, { text: 'prevent', sw: 4.6 }, { text: '5.d4!:', sw: 6.45 }] },
      { em: 60, words: [{ text: 'does', sw: 4.8 }, { text: 'not', sw: 4.8 }, { text: 'prevent', sw: 4.6 }, { text: '5.d3', sw: 5.52 }] },
      { em: 60, words: [{ text: 'White', sw: 4.8 }, { text: 'stands', sw: 4.8 }, { text: 'clearly', sw: 4.6 }, { text: 'better', sw: 6.35 }] },
      // sandwiched dropout on a pure move line (≥ 3 words) vs sub-variation parenthesis & prose
      { em: 60, words: [{ text: '44.Bc8', sw: 7.0 }, { text: 'Bc7', sw: 5.1 }, { text: '45.e6', sw: 7.0 }] },
      { em: 60, words: [{ text: '44.Bd7', sw: 7.0 }, { text: '(44.Bf5)', sw: 5.1 }, { text: '45.f6', sw: 7.0 }] },
      { em: 60, words: [{ text: '44.Be6', sw: 7.0 }, { text: 'then', sw: 5.1 }, { text: '45.g6', sw: 7.0 }] },
    ]);
    const items = ppItems(h, 0.08);
    const byStr = (s: string) => items.find((it) => it.str === s)!;
    expect(byStr('c5').font).toBe('ocr-b');
    expect(byStr('If').font).toBe('ocr');
    expect(byStr('5.d4!:').font).toBe('ocr-b');
    expect(byStr('5.d3').font).toBe('ocr');
    expect(byStr('better').font).toBe('ocr');
    expect(byStr('Bc7').font).toBe('ocr-b');
    expect(byStr('(44.Bf5)').font).toBe('ocr');
    expect(byStr('then').font).toBe('ocr');
  });

  it('κίνηση με αριθμό που μετρήθηκε κανονική αλλά χωρίς τον αριθμό («swMove») είναι έντονη, σε γραμμή χωρίς άλλη σίγουρη λέξη: έντονη, ποτέ βαριά', () => {
    // weight = 0,08, body = 60 -> κανονικό sw = 4,8· «7...Ne7» μόνη της: rho = 1,07 (σίγουρα κανονική), χωρίς το 7: 1,34
    const h = mkHeld([
      ...bodyLines(10, 60, 4.8),
      { em: 60, words: [{ text: '7...Ne7', sw: 5.13, swMove: 6.44 }] },
      { em: 60, words: [{ text: '7.Nf6#', sw: 5.55, swMove: 7.68 }] }, // στο όριο (1,16), χωρίς το 7: 1,6
      { em: 60, words: [{ text: '8...Nd5', sw: 5.13 }] }, // χωρίς swMove: μένει κανονική
      { em: 60, words: [{ text: '9...Nf5', sw: 5.13, swMove: 5.6 }] }, // χωρίς τον αριθμό 1,17 < 1,22: μένει κανονική
      { em: 60, words: [{ text: 'After', sw: 4.8 }, { text: '10...Ng5', sw: 5.13, swMove: 6.44 }] }, // άλλη σίγουρη λέξη
      { em: 60, words: [{ text: '11...Nh5', sw: 5.13, swMove: 10 }] }, // χωρίς τον αριθμό 2,08: έντονη, όχι βαριά
    ]);
    const items = ppItems(h, 0.08);
    const byStr = (s: string) => items.find((it) => it.str === s)!;
    expect(byStr('7...Ne7').font).toBe('ocr-b');
    expect(byStr('7.Nf6#').font).toBe('ocr-b');
    expect(byStr('8...Nd5').font).toBe('ocr');
    expect(byStr('9...Nf5').font).toBe('ocr');
    expect(byStr('After').font).toBe('ocr');
    expect(byStr('10...Ng5').font).toBe('ocr');
    expect(byStr('11...Nh5').font).toBe('ocr-b');
  });

  it('joinSegs: ocr-h κινήσεις μένουν main όταν ocr-b είναι main και ocr-h έπεσε prose· επικεφαλίδες και top δεν επηρεάζονται', () => {
    const ROLES = { ocr: 'prose', 'ocr-b': 'main', 'ocr-h': 'prose' } as const;
    const lines = [
      row(1, 740, [seg('Section', 50, 'ocr-h'), seg('Title', 90, 'ocr-h')]),
      row(1, 720, [seg('1.e4', 50, 'ocr-h'), seg('c6', 80, 'ocr-h'), seg('2.d4', 100, 'ocr-h')]),
      row(1, 700, [seg('Game', 80, 'ocr-h'), seg('1', 108, 'ocr-h')]),
      row(1, 672, [seg('4.Nc3', 50, 'ocr-b'), seg('Nf6', 85, 'ocr-h'), seg('5.d3', 110, 'ocr-b')]),
      row(1, 658, [seg('16.Qc3', 50, 'ocr-b'), seg('Kb8', 90, 'ocr-h'), seg('17.Kd2', 115, 'ocr-h')]),
      row(1, 644, [seg('2', 50, 'ocr'), seg('Nf3', 65, 'ocr-h'), seg('Nd7', 90, 'ocr-b')]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    // standalone ocr-h lines (headings or index line without ocr-b) stay non-main (prose)
    expect(paras[0].runs.every((r) => !r.main)).toBe(true);
    expect(paras[1].runs.every((r) => !r.main)).toBe(true);
    expect(paras[2].runs.every((r) => !r.main)).toBe(true);
    // move lines with ocr-b (and the "2" before ocr-h "Nf3") become main line throughout
    const movePara = paras[3];
    expect(movePara.text).toContain('4.Nc3 Nf6 5.d3');
    expect(movePara.text).toContain('16.Qc3 Kb8 17.Kd2');
    expect(movePara.text).toContain('2 Nf3 Nd7');
    expect(movePara.runs.every((r) => r.main)).toBe(true);

    // 2 levels (ocr-b = main, ocr-h = top): top stays untouched
    const topParas = toParagraphs([row(1, 700, [seg('7.Nbd2', 50, 'ocr-h'), seg('a6', 90, 'ocr-h')])] as never, { ocr: 'prose', 'ocr-b': 'main', 'ocr-h': 'top' });
    expect(topParas[0].runs[0].main).toBe(true);
    expect(topParas[0].runs[0].top).toBe(true);
  });

  it('επικεφαλίδες από OCR: σκουπίδια χωρίς γράμματα και γραμμές κινήσεων στη μέση παρτίδας δεν γίνονται heading, ενώ κανονικοί έντονοι τίτλοι μένουν', () => {
    const ROLES = { ocr: 'prose', 'ocr-b': 'main', 'ocr-l': 'main' } as const;
    const sized = (y: number, size: number, segs: Array<ReturnType<typeof seg>>) => ({ page: 1, x: segs[0].x, y, size, segs });
    const lines = [
      // 8 body lines (size = 10 -> base = 10)
      ...Array.from({ length: 8 }, (_, k) => sized(760 - k * 14, 10, [seg(`Regular body text line number ${k} in the paragraph.`, 50, 'ocr')])),
      // normal bold heading at 1.18x -> stays heading (keep the 1.12 threshold for headings)
      sized(620, 11.8, [seg('1. Main Plan for Attack', 50, 'ocr-b')]),
      // huge 1-move section heading at 1.45x -> stays heading
      sized(590, 14.5, [seg('6.Bc4', 50, 'ocr-b')]),
      // OCR garbage from a board without letters (digits + CJK only) at 1.6x -> NOT heading
      sized(560, 16, [seg('2 鼻 8', 50, 'ocr-b')]),
      sized(540, 15, [seg('7 名', 50, 'ocr')]),
      // mid-game move lines (multiple moves at 1.30-1.38x and single move at 1.22x) -> NOT heading
      sized(510, 13.0, [seg('20.Ng6', 50, 'ocr-b'), seg('Qf6', 90, 'ocr-b'), seg('21.h3', 115, 'ocr-b')]),
      sized(490, 13.8, [seg('14...Nd5', 50, 'ocr-l'), seg('15.gxf3', 95, 'ocr-l'), seg('Qg5+', 135, 'ocr-l')]),
      sized(470, 12.2, [seg('15...Bc5!!', 50, 'ocr-b')]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    const isHead = (sub: string) => paras.find((p) => p.text.includes(sub))?.heading;
    expect(isHead('1. Main Plan for Attack')).toBe(true);
    expect(isHead('6.Bc4')).toBe(true);
    expect(isHead('2 鼻 8')).toBe(false);
    expect(isHead('7 名')).toBe(false);
    expect(isHead('20.Ng6')).toBe(false);
    expect(isHead('14...Nd5')).toBe(false);
    expect(isHead('15...Bc5!!')).toBe(false);
  });

  it('γραμμή κινήσεων σε βάρος επικεφαλίδας στο ≥ 1,15·body κρατά το μέγεθός της (τίτλος ενότητας)· όχι χωρίς κίνηση, σε κανονικό πάχος ή κάτω από 1,15', () => {
    // weight = 0.088, body = 50 -> heading weight (ρ ≥ 1.8) from sw ≈ 7.9; sy = 0.5
    const heavy = (texts: string[]) => texts.map((text) => ({ text, sw: 8.6 }));
    const h = mkHeld([
      ...bodyLines(10, 50, 4.4),
      { em: 60, words: heavy(['a)', '9...Be7', '–', 'Early', 'Deviations']) }, // 1.20*body: section heading -> 60
      { em: 60, words: heavy(['P.Keres', '–', 'R.Fischer']) }, // same height and stroke width, no move -> body
      { em: 60, words: [{ text: '12.Nc3', sw: 4.4 }, { text: 'Bb7', sw: 4.4 }] }, // normal stroke width -> body
      { em: 56, words: heavy(['9.Be3']) }, // 1.12*body -> body
    ]);
    const items = ppItems(h, 0.088);
    const byStr = (s: string) => items.find((it) => it.str === s)!;
    expect(byStr('Deviations').font).toBe('ocr-h');
    expect(byStr('a)').size).toBeCloseTo(30, 5);
    expect(byStr('Deviations').size).toBeCloseTo(30, 5);
    expect(byStr('R.Fischer').font).toBe('ocr-h');
    expect(byStr('R.Fischer').size).toBeCloseTo(25, 5);
    expect(byStr('12.Nc3').size).toBeCloseTo(25, 5);
    expect(byStr('9.Be3').size).toBeCloseTo(25, 5);
  });

  it('ppBoldThreshold (δικορυφικό κατώφλι) και 3ο πέρασμα prose smoothing εξαλείφουν ψεύτικα bold σε πρόζα χωρίς να πειράζουν κινήσεις', () => {
    // 1) ppBoldThreshold: bimodal distribution with clear valley -> raises threshold (1.25)
    const bimodalWords = [
      ...Array.from({ length: 240 }, (_, i) => ({ text: `reg${i}`, sw: 4.0 + (i % 3) * 0.1 })), // rho ~ 0.98..1.05
      ...Array.from({ length: 24 }, (_, i) => ({ text: `shl${i}`, sw: 4.8 })), // rho = 1.20 (regular shoulder!)
      ...Array.from({ length: 48 }, (_, i) => ({ text: `bld${i}`, sw: 5.9 + (i % 3) * 0.15 })), // rho ~ 1.48..1.55 (bold peak)
    ];
    const linesBi = [];
    for (let i = 0; i < bimodalWords.length; i += 6) linesBi.push({ em: 40, words: bimodalWords.slice(i, i + 6) });
    const hBi = mkHeld(linesBi);
    const wBi = ppWeight([hBi]);
    const thrBi = ppBoldThreshold([hBi], wBi);
    expect(thrBi).toBeGreaterThanOrEqual(1.24);
    expect(thrBi).toBeLessThanOrEqual(1.26);

    // 2) Unimodal / small page -> safe fallback 1.22
    const hSmall = mkHeld(bodyLines(4, 40, 4.0));
    expect(ppBoldThreshold([hSmall], 0.1)).toBe(1.22);

    // 3) 3rd pass prose smoothing: isolated borderline pseudo-bold prose word is smoothed out (but not a chess move!)
    const hProse = mkHeld([
      ...bodyLines(8, 40, 4.0),
      { em: 40, words: [{ text: '12.Ng5', sw: 5.6 }, { text: 'c5!', sw: 5.6 }] },
      {
        em: 40,
        words: [
          { text: 'Instead', sw: 4.0 },
          { text: 'White', sw: 4.0 },
          { text: 'could', sw: 5.6 }, // isolated marginal prose word -> ocr
          { text: 'draw', sw: 4.0 },
          { text: '26.Rg3', sw: 5.6 }, // real bold chess move in prose -> stays ocr-b
          { text: 'easily', sw: 4.0 },
        ],
      },
    ]);
    const items = ppItems(hProse, 0.1, 0, 1.25);
    const byStr = (s: string) => items.find((it) => it.str === s)!;
    expect(byStr('12.Ng5').font).toBe('ocr-b');
    expect(byStr('c5!').font).toBe('ocr-b');
    expect(byStr('could').font).toBe('ocr');
    expect(byStr('26.Rg3').font).toBe('ocr-b');
  });
});

describe('σελίδες από εικόνα: το ύψος κάθε γραμμής είναι η γραμμή βάσης των γλύφων της', () => {
  /** glyph in the line snip (only its bottom edge matters here) */
  const glyph = (x0: number, y1: number, h = 30) => ({ x0, y0: y1 - h, x1: x0 + 20, y1, n: 100, sw: 4, chars: [] });

  it('`lineBase`: η διάμεσος του κάτω άκρου των γλύφων της γραμμής, όσες παρενθέσεις και g, p, y κι αν έχει', () => {
    // "2.b5 g4+ 3.♔e2 (3.♔e3 ♔g5 4.f3 g3": 21 glyphs on the baseline (39), 6 below it (47), and the cross (32)
    const glyphs = [
      ...Array.from({ length: 21 }, (_, i) => glyph(i * 25, 39)),
      ...Array.from({ length: 6 }, (_, i) => glyph(600 + i * 25, 47, 40)),
      glyph(800, 32, 12),
    ];
    const l = { box: { x0: 10, y0: 100, x1: 900, y1: 160 }, em: 40, chars: [], cx: new Float32Array(0), glyphs, assign: new Int32Array(0) };
    expect(lineBase(l)).toBe(140);
    expect(lineBase({ ...l, glyphs: [] })).toBeNaN();
  });

  it('γραμμή όπου οι περισσότερες λέξεις κατεβαίνουν κάτω από τη γραμμή βάσης: το κενό από τις διπλανές μένει το κανονικό', () => {
    // prose with baseline 200, moves at 238 (four of the seven words end at 246), prose at 276
    const w = (text: string, i: number, y1: number) => ({ text, x0: 50 + i * 80, y0: y1 - 40, x1: 120 + i * 80, y1, sw: 4.4 });
    const words = [
      ['He', 'would', 'also', 'have', 'lost'].map((t, i) => w(t, i, 200)),
      ['2.b5', 'g4+', '3.Ke2', '(3.Ke3', 'Kg5', '4.f3', 'g3'].map((t, i) => w(t, i, /^\(|g/.test(t) ? 246 : 238)),
      ['Black', 'king', 'would', 'be', 'tied'].map((t, i) => w(t, i, t === 'king' ? 284 : 276)),
    ];
    const held = (bases?: number[]): PpHeld => ({
      job: { page: 1, pw: 600, ph: 800, view: [1, 0, 0, 1, 0, 0], scanned: true },
      fr: { x0: 0, y0: 0, w: 600, h: 800 },
      iw: 1200,
      ih: 1600,
      boards: { items: [], areas: [] },
      words,
      ems: [40, 40, 40],
      ...(bases ? { bases } : {}),
      pending: [],
    });
    const ys = (h: PpHeld) => [...new Set(ppItems(h, 0.11).map((it) => it.y))];
    // (in page points, sy = 0.5: gaps 19 and 19)
    expect(ys(held([200, 238, 276]))).toEqual([700, 681, 662]);
    // without the baseline, median of word bottom edges: the move line dropped 4 points (gaps 23 and 15)
    expect(ys(held())).toEqual([700, 677, 662]);
  });
});

describe('σελίδες από εικόνα: το κενό της παραγράφου μετριέται και από το βήμα των γραμμών του βιβλίου', () => {
  const ROLES = { ocr: 'prose', f1: 'prose' } as const;
  /** three 16-line pages: alternating `pitch` ± `jitter` step, `para` gap after the 8th line (two paragraphs per page) */
  const book = (pitch: number, jitter: number, para: number, size: number, font = 'ocr') => {
    const out: Array<ReturnType<typeof row>> = [];
    for (let p = 1; p <= 3; p++) {
      let y = 700;
      for (let i = 0; i < 16; i++) {
        out.push({ ...row(p, y, [seg(`Line ${p}.${i} of the text${i === 7 || i === 15 ? '.' : ''}`, 50, font)]), size });
        y -= i === 7 ? para : pitch + (i % 2 ? jitter : -jitter);
      }
    }
    return out;
  };
  const texts = (lines: Array<ReturnType<typeof row>>) => toParagraphs(lines as never, ROLES as never).map((p) => p.text);

  it('`scanPitch`: η πιο συχνή απόσταση δύο διαδοχικών γραμμών της σελίδας· 0 με λιγότερες από 40 ή σε ψηφιακές σελίδες', () => {
    expect(scanPitch(book(15.9, 0.1, 23.8, 10) as never, 10)).toBeCloseTo(15.8, 5);
    expect(scanPitch(book(15.9, 0.1, 23.8, 10).slice(0, 32) as never, 10)).toBe(0);
    expect(scanPitch(book(15.9, 0.1, 23.8, 10, 'f1') as never, 10)).toBe(0);
  });

  it('αραιές γραμμές (βήμα 1,59 φορές το μέγεθος, όριο 1,55): οι γραμμές μιας παραγράφου δεν χωρίζουν', () => {
    const out = texts(book(15.9, 0.1, 23.8, 10));
    expect(out).toHaveLength(6);
    expect(out[0]).toBe(Array.from({ length: 8 }, (_, i) => `Line 1.${i} of the text${i === 7 ? '.' : ''}`).join(' '));
    // (on digital pages as before: each line on its own)
    expect(texts(book(15.9, 0.1, 23.8, 10, 'f1'))).toHaveLength(48);
  });

  it('πυκνές γραμμές (βήμα 1,19 φορές το μέγεθος): παράγραφος με κενό λίγο κάτω από 1,55 φορές το μέγεθος χωρίζει', () => {
    expect(texts(book(17.8, 0.3, 23.2, 15))).toHaveLength(6);
    expect(texts(book(17.8, 0.3, 23.2, 15, 'f1'))).toHaveLength(3);
  });
});

describe('two-column move tables in scanned pages and snips', () => {
  it('`lineBase`: αγνοεί τις μικροσκοπικές κουκκίδες του στέμματος (♕/♘) ώστε η μαύρη κίνηση να μένει στην ίδια γραμμή', () => {
    const qe8 = {
      box: { x0: 872, y0: 206, x1: 968, y1: 257 },
      em: 34,
      chars: [],
      cx: {},
      assign: {},
      glyphs: [
        { x0: 0, y0: 17, x1: 4, y1: 21, n: 10, sw: 2, chars: [] },
        { x0: 5, y0: 24, x1: 6, y1: 25, n: 2, sw: 1, chars: [] },
        { x0: 7, y0: 26, x1: 9, y1: 28, n: 4, sw: 1, chars: [] },
        { x0: 10, y0: 12, x1: 30, y1: 39, n: 120, sw: 4, chars: [] },
        { x0: 32, y0: 17, x1: 36, y1: 21, n: 10, sw: 2, chars: [] },
        { x0: 38, y0: 21, x1: 55, y1: 39, n: 80, sw: 3, chars: [] },
        { x0: 58, y0: 13, x1: 75, y1: 39, n: 90, sw: 3, chars: [] },
      ],
    };
    // without small-dot filtering it gave 235 (11px tall); with filtering it gives 246 (same as "8" / "0-0")
    expect(lineBase(qe8 as never)).toBe(246);
  });

  it('`pageLines`: δεν κόβει σε δύο στήλες έναν πίνακα κινήσεων («1 d4   e6» … «6 e3   b6») κάτω από εισαγωγική πρόζα', () => {
    const items: Array<{ str: string; x: number; y: number; w: number; size: number; font: string }> = [];
    // full-width prose (with random word gaps in the middle)
    const prose = [
      'Capablanca plays a clearcut methodical plan in this instructive game.',
      'Four of these pawns fall victims in half a dozen moves after which',
      'resistance is of course hopeless and easy to understand for everyone.',
    ];
    prose.forEach((line, idx) => {
      let x = 50;
      const y = 500 - idx * 18;
      for (const word of line.split(' ')) {
        const w = word.length * 7;
        items.push({ str: word, x, y, w, size: 14, font: 'ocr' });
        x += w + 8;
      }
    });
    // 6 move-table lines with a wide gap between White and Black
    const moves: Array<[string, string, string]> = [
      ['1', 'd4', 'e6'],
      ['2', 'Nf3', 'f5'],
      ['3', 'c4', 'Nf6'],
      ['4', 'Bg5', 'Be7'],
      ['5', 'Nc3', '0-0'],
      ['6', 'e3', 'b6'],
    ];
    moves.forEach(([num, wMove, bMove], idx) => {
      const y = 380 - idx * 36;
      items.push(
        { str: num, x: 116, y, w: 10, size: 14, font: 'ocr-b' },
        { str: wMove, x: 192, y, w: 28, size: 14, font: 'ocr-b' },
        { str: bMove, x: 352, y, w: 28, size: 14, font: 'ocr-b' },
      );
    });
    const out = pageLines(items, 1);
    const moveRows = out.slice(-6).map((l) => l.segs.map((s) => s.text).join(' '));
    expect(moveRows).toEqual(['1 d4 e6', '2 Nf3 f5', '3 c4 Nf6', '4 Bg5 Be7', '5 Nc3 0-0', '6 e3 b6']);
  });

  it('`pageLines`: πίνακας σε πλήρη αλγεβρική με τον αριθμό κολλημένο στην κίνηση («3.b1-c3», PP-OCR) δεν γίνεται δύο στήλες', () => {
    // (οι θέσεις μιας πραγματικής σαρωμένης σελίδας: τίτλος, πίνακας, πρόζα σε όλο το πλάτος, πίνακας)
    const w = (str: string, x: number, y: number, wd: number) => ({ str, x, y, w: wd, size: 14, font: 'ocr' });
    const items = [
      w('Nº', 156, 769, 14), w('5.', 174, 769, 13), w("Queen's", 196, 769, 54), w('Gambit', 256, 769, 56), w('Declined', 317, 769, 64),
      w('Rubinstein', 168, 750, 89), w('-', 263, 750, 10), w('Teichmann', 277, 750, 88),
      w('1.', 163, 673, 12), w('d2–d4', 182, 673, 52), w('d7-d5', 303, 672, 49),
      w('2.', 161, 653, 14), w('c2-c4', 182, 653, 47), w('e7-e6', 304, 653, 45),
      w('3.b1-c3', 161, 632, 90), w('g8-f6', 304, 632, 63),
      w('4.c1-g5', 161, 612, 89), w('b8-d7', 304, 612, 69),
      w('5.', 161, 592, 14), w('e2-e3', 182, 592, 47), w('f8-e7', 304, 592, 63),
      w('6.g1-f3', 161, 572, 87), w('0-0', 304, 572, 29),
      w('7.d1-c2', 160, 551, 91), w('b7-b6', 304, 551, 50),
      ...[
        [511, 'The', 26, 27, 'opponents', 58, 80, 'continue', 144, 68, 'their', 221, 36, 'principled', 263, 74, 'opening', 347, 62, 'debate', 414, 47, 'start-', 468, 37],
        [490, 'ed', 27, 15, 'a', 47, 7, 'year', 60, 30, 'earlier', 96, 49, '(see', 152, 28, 'Game', 187, 48, '2).', 242, 18, 'As', 273, 15, 'we', 299, 16, 'have', 323, 34, 'already', 364, 51, 'mentioned,', 423, 83],
        [470, 'modern', 27, 54, 'theory', 88, 46, 'prefers', 143, 54, '7...c5.', 204, 48],
      ].flatMap(([y, ...rest]) => Array.from({ length: rest.length / 3 }, (_, k) => w(rest[3 * k] as string, rest[3 * k + 1] as number, y as number, rest[3 * k + 2] as number))),
      w('8.', 161, 430, 14), w('c4xd5', 182, 430, 48), w('e6xd5', 304, 430, 47),
      w('9.f1–d3', 161, 410, 88), w('c8-b7', 305, 409, 67),
      w('10.', 161, 390, 20), w('0-0-0', 186, 390, 60), w('c7-c5', 304, 390, 50),
      w('11.h2-h4', 161, 370, 90), w('c5-c4', 304, 370, 50),
    ];
    const lines = pageLines(items as never, 1).map((l) => l.segs.map((s) => s.text).join(' '));
    expect(lines).toContain('3.b1-c3 g8-f6');
    expect(lines).toContain('7.d1-c2 b7-b6');
    expect(lines).toContain('11.h2-h4 c5-c4');
  });

  it('`toParagraphs`: κίνηση του Μαύρου στη δεξιά στήλη πίνακα χωρίς κουκκίδες («9          Ne4») παίρνει «…»', () => {
    const ROLES = { ocr: 'prose', 'ocr-b': 'main' } as const;
    const lines = [
      { ...row(1, 300, [seg('9', 116, 'ocr-b'), seg('Qe2!', 194, 'ocr-b')]), size: 14 },
      { ...row(1, 260, [seg('9', 116, 'ocr-b'), seg('Ne4', 353, 'ocr-b')]), size: 14 },
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    expect(paras.map((p) => p.text)).toEqual(['9 Qe2!', '9 … Ne4']);
  });
});

describe('σελίδες από εικόνα: διάγραμμα σε άλλη στήλη από το κείμενό του', () => {
  const ROLES = { ocr: 'prose', 'ocr-b': 'main' } as const;
  const board = (page: number, x: number, y: number) => ({ page, x, y, size: 17, segs: [], diagram: { placement: 'K7/2k5/1p6/8/P1P5/8/8/8', turn: 'w', label: '', caption: '', x, y, id: 0 } });

  it('ο πίνακας μπαίνει εκεί όπου το κείμενο επαναλαμβάνει την ετικέτα του («Diagram 3-2»), όχι στο ύψος της κορυφής του', () => {
    const lines = [
      row(1, 560, [seg('The opposition is the most important idea of pawn endings.', 220)]),
      row(1, 548, [seg('It decides many positions with kings and pawns.', 220)]),
      row(1, 512, [seg('1...Kc7!', 220, 'ocr-b')]),
      row(1, 500, [seg('Diagram', 40, 'ocr-b'), seg('3-2', 80, 'ocr-b')]),
      row(1, 497, [seg('2.Ka6', 220, 'ocr-b')]),
      board(1, 38, 494),
      row(1, 485, [seg('White goes around with the king.', 228)]),
      row(1, 473, [seg('2...Kc6 3.Ka7 Kc7!', 220, 'ocr-b')]),
      row(1, 460, [seg('Diagram', 290, 'ocr-b'), seg('3-2', 330, 'ocr-b')]),
      row(1, 448, [seg('Black keeps the kings facing each other.', 228)]),
      row(1, 436, [seg('4.Ka8 Kc8!=', 220, 'ocr-b')]),
      row(1, 424, [seg('But not the other king move, which loses.', 228)]),
    ];
    const paras = toParagraphs(lines as never, ROLES as never);
    const shape = paras.map((p) => (p.diagram ? 'D' : p.text.replace(/\s+/g, ' ').trim()));
    const at = shape.indexOf('D');
    expect(shape.slice(0, at).join(' ')).toMatch(/2\.\.\.Kc6 3\.Ka7 Kc7!$/);
    expect(shape.slice(0, at).join(' ')).not.toMatch(/Diagram/);
    expect(shape[at + 1]).toMatch(/^Diagram 3-2/);
    expect(shape.slice(at + 1).join(' ')).toMatch(/4\.Ka8 Kc8!=/);
  });

  it('χωρίς την ετικέτα στο κείμενο ο πίνακας μένει στο ύψος του', () => {
    const lines = [
      row(1, 560, [seg('The opposition is the most important idea of pawn endings.', 220)]),
      row(1, 548, [seg('It decides many positions with kings and pawns.', 220)]),
      row(1, 500, [seg('Diagram', 40, 'ocr-b'), seg('3-2', 80, 'ocr-b')]),
      row(1, 497, [seg('2.Ka6', 220, 'ocr-b')]),
      board(1, 38, 494),
      row(1, 485, [seg('White goes around with the king.', 228)]),
      row(1, 473, [seg('2...Kc6 3.Ka7 Kc7!', 220, 'ocr-b')]),
    ];
    const shape = toParagraphs(lines as never, ROLES as never).map((p) => (p.diagram ? 'D' : p.text.replace(/\s+/g, ' ').trim()));
    expect(shape.slice(shape.indexOf('D') + 1).join(' ')).toMatch(/2\.\.\.Kc6/);
  });
});
