// Optional diagram position recognizer package (diagramnet.ts): discovery, process handling, and its fixed positions.
// The real package is not needed: a mock `recognize.js` in a temp folder responds with the mean brightness.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findDiagramNet, readDiagrams } from '../src/server/books/diagramnet.ts';
import { netPlacement, pickNetBoard } from '../src/server/books/netorient.ts';
import { placements, type BookBoards } from '../src/server/books/pieces.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-cdn-'));
fs.mkdirSync(path.join(dir, 'diagram'));
fs.writeFileSync(
  path.join(dir, 'diagram', 'recognize.js'),
  `export function recognize(img) {
    let s = 0;
    for (const v of img.d) s += v;
    return s / img.d.length > 0.5 ? { ok: true, placement: '4k3/8/8/8/8/8/8/4K3', confidence: 0.9 } : { ok: false };
  }`,
);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('πακέτο θέσεων διαγραμμάτων', () => {
  it('βρίσκεται μόνο όταν υπάρχει το recognize.js', () => {
    const was = process.env.KNIGHTBASE_CDN_DIR;
    process.env.KNIGHTBASE_CDN_DIR = dir;
    expect(findDiagramNet()).toBe(path.join(dir, 'diagram', 'recognize.js'));
    process.env.KNIGHTBASE_CDN_DIR = path.join(dir, 'missing');
    expect(findDiagramNet()).toBeNull();
    if (was === undefined) delete process.env.KNIGHTBASE_CDN_DIR;
    else process.env.KNIGHTBASE_CDN_DIR = was;
  });

  it('διαβάζει τα αποκόμματα σε δική του διεργασία· null όπου δεν βρέθηκε ή δεν υπάρχει απόκομμα', async () => {
    const light = { w: 4, h: 4, px: new Uint8Array(16).fill(255) };
    const dark = { w: 4, h: 4, px: new Uint8Array(16) };
    const out = await readDiagrams(path.join(dir, 'diagram', 'recognize.js'), [light, null, dark, light]);
    expect(out.map((r) => r?.placement ?? null)).toEqual(['4k3/8/8/8/8/8/8/4K3', null, null, '4k3/8/8/8/8/8/8/4K3']);
  }, 30000);

  it('οι θέσεις του πακέτου περνούν πάνω από τις ομάδες σχήματος', () => {
    const r: BookBoards = { boards: [[], []], cluster: [Array(64).fill(-1), Array(64).fill(-1)], clusters: [], fixed: new Map([[1, '8/8/8/8/8/8/8/K6k']]) };
    expect(placements(r)).toEqual(['8/8/8/8/8/8/8/8', '8/8/8/8/8/8/8/K6k']);
  });

  it('δύο βασίλισσες ενός χρώματος και καμία του άλλου σε θέση μέσης παρτίδας: αλλάζει αυτή που είναι πιο βαθιά στο άλλο στρατόπεδο', () => {
    // (the black queen on e7 was read as white)
    const pl = 'r4rk1/1b2Qppp/ppnppb2/2n5/2P1P3/N1N1B3/PPQ1BPPP/2RR2K1';
    const r: BookBoards = { boards: [[]], cluster: [Array(64).fill(-1)], clusters: [], fixed: new Map([[0, pl]]) };
    expect(placements(r)).toEqual(['r4rk1/1b2qppp/ppnppb2/2n5/2P1P3/N1N1B3/PPQ1BPPP/2RR2K1']);
    // (low-piece endgame: two promoted queens are valid, the position is kept)
    const end: BookBoards = { boards: [[]], cluster: [Array(64).fill(-1)], clusters: [], fixed: new Map([[0, '2n5/2n5/p1R2p1p/2q5/1kP5/pRB3N1/2P5/K1q5']]) };
    expect(placements(end)).toEqual(['2n5/2n5/p1R2p1p/2q5/1kP5/pRB3N1/2P5/K1q5']);
  });
});

describe('προσανατολισμός των θέσεων του πακέτου', () => {
  // White: Kb3, a4, Rf1; Black: Ke3, f2, Rf6 (matching the image, White at bottom)
  const endgame = ['........', '........', '.....r..', '........', 'P.......', '.K..k...', '.....p..', '.....R..'];
  const flipped = '2R5/2p5/3k2K1/7P/8/2r5/8/8';

  it('φινάλε χωρίς συντεταγμένες με μαύρο πιόνι στο f2: δεν γυρίζει 180°', () => {
    expect(netPlacement({ grid: endgame, orientation: 'black', orientationSource: 'pawns', placement: flipped })).toBe('8/8/5r2/8/P7/1K2k3/5p2/5R2');
  });

  it('με συντεταγμένες ή κείμενο το γύρισμα του πακέτου μένει', () => {
    for (const src of ['coordinates', 'text']) expect(netPlacement({ grid: endgame, orientation: 'black', orientationSource: src, placement: flipped })).toBe(flipped);
  });

  it('άνοιγμα/μέσο παιχνίδι από την πλευρά των Μαύρων (≥ 4 πιόνια ανά πλευρά, μαύρα κάτω): γυρίζει', () => {
    // 1.e4 e5 from Black's perspective
    const grid = ['RNBKQBNR', 'PPP.PPPP', '........', '...P....', '...p....', '........', 'ppp.pppp', 'rnbkqbnr'];
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR';
    expect(netPlacement({ grid, orientation: 'black', orientationSource: 'pawns', placement: fen })).toBe(fen);
  });
});

describe('επιλογή ανάμεσα σε αυτόματο πλέγμα και δοσμένο πλέγμα βάσει πληρότητας', () => {
  const occOf = (pl: string): boolean[] =>
    pl
      .replace(/\//g, '')
      .replace(/[1-8]/g, (d) => '.'.repeat(Number(d)))
      .split('')
      .map((c) => c !== '.');

  const full = 'r1bqkbnr/pp3ppp/2np4/1N2p3/4PB2/8/PPP2PPP/RN1QKB1R';
  const drop5 = 'r1bqkbn1/1p3p1p/2n5/1N6/4PB2/8/PPP2PPP/RN1QKB1R';
  const extra3 = 'r1bqkbnr/pp3ppp/2np4/1N2p3/4PB2/1P1P1P2/PPP2PPP/RN1QKB1R';
  const noBlackKing = 'r1bq1bnr/pp3ppp/2np4/1N2p3/4PB2/8/PPP2PPP/RN1QKB1R';
  const occFull = occOf(full);

  it('προτιμά το δοσμένο πλέγμα όταν το αυτόματο χάνει κατειλημμένα τετράγωνα, ακόμα και με ελαφρώς υψηλότερη βεβαιότητα', () => {
    const picked = pickNetBoard({ placement: drop5, confidence: 0.65 }, { placement: full, confidence: 0.64 }, occFull);
    expect(picked?.placement).toBe(full);
  });

  it('κρατά το αυτόματο όταν το δοσμένο πλέγμα χάνει κομμάτια', () => {
    const picked = pickNetBoard({ placement: full, confidence: 0.61 }, { placement: drop5, confidence: 0.85 }, occFull);
    expect(picked?.placement).toBe(full);
  });

  it('τιμωρεί και τα επιπλέον ψευδή κομμάτια σε άδεια τετράγωνα', () => {
    // the grid places 3 phantom pieces on empty squares (err=3) vs. 0 for auto
    const picked = pickNetBoard({ placement: full, confidence: 0.55 }, { placement: extra3, confidence: 0.95 }, occFull);
    expect(picked?.placement).toBe(full);
  });

  it('προηγείται η έγκυρη θέση (validPlacement) έναντι άκυρης με καλύτερη πληρότητα', () => {
    const occMissingKing = occOf(noBlackKing);
    const picked = pickNetBoard({ placement: noBlackKing, confidence: 0.95 }, { placement: full, confidence: 0.6 }, occMissingKing);
    expect(picked?.placement).toBe(full);
  });

  it('σε ίσο σφάλμα πληρότητας αποφασίζει η βεβαιότητα, με προεπιλογή το αυτόματο σε απόλυτη ισοπαλία', () => {
    const alt = 'r1bQkbnr/pp3ppp/2np4/1N2p3/4PB2/8/PPP2PPP/RN1qKB1R';
    expect(pickNetBoard({ placement: alt, confidence: 0.52 }, { placement: full, confidence: 0.55 }, occFull)?.placement).toBe(full);
    expect(pickNetBoard({ placement: full, confidence: 0.83 }, { placement: alt, confidence: 0.63 }, occFull)?.placement).toBe(full);
    expect(pickNetBoard({ placement: alt, confidence: 0.7 }, { placement: full, confidence: 0.7 }, occFull)?.placement).toBe(alt);
  });

  it('διάγραμμα από την πλευρά των Μαύρων (180°): συγκρίνει στη σειρά της εικόνας', () => {
    const occFlipped = [...occFull].reverse();
    const picked = pickNetBoard(
      { placement: drop5, confidence: 0.8, orientation: 'black' },
      { placement: full, confidence: 0.7, orientation: 'black' },
      occFlipped,
    );
    expect(picked?.placement).toBe(full);
  });

  it('όταν λείπει ο ένας υποψήφιος επιστρέφει τον άλλον (ή null αν λείπουν και οι δύο)', () => {
    expect(pickNetBoard(null, { placement: full, confidence: 0.5 }, occFull)?.placement).toBe(full);
    expect(pickNetBoard({ placement: full, confidence: 0.5 }, null, occFull)?.placement).toBe(full);
    expect(pickNetBoard(null, null, occFull)).toBeNull();
  });
});
