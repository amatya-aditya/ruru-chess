import { describe, expect, it } from 'vitest';
import { Position, START_FEN } from '../src/core/chess.ts';
import { EcoBook } from '../src/core/eco.ts';
import { NAG_TEXT, bookPlies, criticalPlies, materialLoss, moveAccuracy, practiceItems, reviewGame, sacrifice, type GameEval } from '../src/core/review.ts';

type Spec = { cp?: number; mate?: number; best?: string[]; second?: { cp?: number; mate?: number }; src?: GameEval['src'] };

/** Evaluations for each position in the line (0 = initial); missing entries default to cp 0 with played move as best. */
function evals(startFen: string, moves: string[], spec: Record<number, Spec>): GameEval[] {
  const p = Position.fromFen(startFen);
  const out: GameEval[] = [];
  for (let i = 0; i <= moves.length; i++) {
    const s = spec[i] ?? {};
    const best = s.best ?? (moves[i] ? [moves[i]] : []);
    out.push({
      ply: i,
      fen: p.fen(),
      cp: s.mate !== undefined ? null : (s.cp ?? 0),
      mate: s.mate ?? null,
      depth: 20,
      best: [],
      bestUci: best,
      second: s.second ? { cp: s.second.mate !== undefined ? null : (s.second.cp ?? 0), mate: s.second.mate ?? null, uci: [], san: [] } : null,
      src: s.src,
    });
    if (moves[i]) p.makeMove(p.parseUci(moves[i]));
  }
  return out;
}

const scholar = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];

describe('review: ταξινόμηση κινήσεων', () => {
  it('?? που επιτρέπει ματ, και η κίνηση του ματ ως «καλύτερη»', () => {
    const ev = evals(START_FEN, scholar, { 5: { cp: 0, best: ['g7g6'] }, 6: { mate: 1, best: ['h5f7'], second: { cp: 50 } }, 7: { src: 'mate' } });
    const r = reviewGame({ startFen: START_FEN, moves: scholar, evals: ev });
    const nf6 = r.moves[5];
    expect(nf6.label).toBe('3... Nf6');
    expect(nf6.cls).toBe('blunder');
    expect(nf6.nag).toBe(4);
    expect(nf6.reason?.el).toBe('Επιτρέπει ματ σε 1');
    expect(nf6.reason?.en).toBe('Allows mate in 1');
    expect(nf6.best?.uci[0]).toBe('g7g6');
    // threat after the mistake: the engine's top move in the resulting position
    expect(nf6.reply).toEqual({ uci: 'h5f7', san: 'Qxf7#' });
    const mate = r.moves[6];
    expect(mate.cls).toBe('best');
    expect(mate.reply).toBeNull();
    expect(mate.nag).toBe(0);
    expect(r.black.counts.blunder).toBe(1);
    expect(r.keyMoments).toEqual([6]);
    // "tactical blow" because there is an actual checkmate
    expect(r.summary.el).toContain('Ισορροπημένη παρτίδα ως την 3η κίνηση· την έκρινε τακτικό χτύπημα: το 3... Nf6?? επέτρεψε ματ, και τα Λευκά δεν άφησαν την ευκαιρία.');
    expect(r.summary.en).toContain('White played more accurately');
    expect(r.white.accuracy).toBeGreaterThan(r.black.accuracy!);
  });

  it('□ μοναδική κίνηση (NAG 7): 3 επίπεδα (κρατάει τη θέση / κρατάει το πλεονέκτημα / κερδίζει)', () => {
    expect(NAG_TEXT[7]).toBe('□');
    const m = ['e2e4', 'e7e5', 'g1f3'];
    // povA < 0.25 -> holds
    const evHold = evals(START_FEN, m, { 2: { cp: 20, second: { cp: -200 } }, 3: { cp: 20 } });
    const rHold = reviewGame({ startFen: START_FEN, moves: m, evals: evHold });
    expect(rHold.moves[2].cls).toBe('great');
    expect(rHold.moves[2].nag).toBe(7);
    expect(rHold.moves[2].reason).toEqual({ el: 'Μοναδική κίνηση που κρατάει τη θέση', en: 'The only move that holds' });
    // 0.25 <= povA < 0.5 (e.g. +2.78 -> winningChances = 0.47) -> keeps the advantage
    const evAdv = evals(START_FEN, m, { 2: { cp: 278, second: { cp: 0 } }, 3: { cp: 278 } });
    const rAdv = reviewGame({ startFen: START_FEN, moves: m, evals: evAdv });
    expect(rAdv.moves[2].cls).toBe('great');
    expect(rAdv.moves[2].nag).toBe(7);
    expect(rAdv.moves[2].reason).toEqual({ el: 'Η μόνη κίνηση που κρατάει το πλεονέκτημα', en: 'The only move that keeps the advantage' });
    // povA >= 0.5 -> winning
    const evWin = evals(START_FEN, m, { 2: { cp: 350, second: { cp: 0 } }, 3: { cp: 350 } });
    const rWin = reviewGame({ startFen: START_FEN, moves: m, evals: evWin });
    expect(rWin.moves[2].cls).toBe('great');
    expect(rWin.moves[2].nag).toBe(7);
    expect(rWin.moves[2].reason).toEqual({ el: 'Η μόνη κίνηση που κερδίζει', en: 'The only winning move' });
    // no 2nd line or small eval gap: simply "best"
    const ev2 = evals(START_FEN, m, { 2: { cp: 150, second: { cp: 120 } }, 3: { cp: 150 } });
    expect(reviewGame({ startFen: START_FEN, moves: m, evals: ev2 }).moves[2].cls).toBe('best');
  });

  it('!! θυσία που κρατάει τη θέση (Bxh7+)', () => {
    const fen = 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/RNBQK2R w KQ - 0 8';
    const before = Position.fromFen(fen);
    expect(sacrifice(before, 'd3h7', ['g8h7', 'f3g5', 'h7g8'])).toBe(2);
    // simple trade: not a sacrifice
    expect(sacrifice(Position.fromFen(START_FEN), 'e2e4', ['e7e5'])).toBe(0);
    // the lost knight was already hanging before the move: not a sacrifice
    expect(sacrifice(Position.fromFen('4k3/8/3p4/4N3/8/8/8/4KB2 w - - 0 1'), 'f1e2', ['d6e5', 'e1d2', 'e8e7'])).toBe(0);
    expect(sacrifice(Position.fromFen('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1'), 'f3e5', ['d6e5', 'e1d2', 'e8e7'])).toBe(3);
    // in check, no "pass" check is performed: lost defense counts normally
    expect(sacrifice(Position.fromFen('4r1k1/8/8/1b6/8/8/8/R3K1N1 w - - 0 1'), 'g1e2', ['b5e2', 'a1a2', 'g8f7'])).toBe(3);
    // short line: if the piece is recaptured, it is not a sacrifice
    expect(sacrifice(Position.fromFen('4k3/8/5b2/8/3P4/5N2/8/4K3 w - - 0 1'), 'f3e5', ['f6e5'])).toBe(0);
    expect(sacrifice(Position.fromFen('4k3/8/5b2/8/8/5N2/8/4K3 w - - 0 1'), 'f3e5', ['f6e5'])).toBe(3);
    const m = ['d3h7'];
    const ev = evals(fen, m, { 0: { cp: 100, second: { cp: -50 } }, 1: { cp: 150, best: ['g8h7', 'f3g5', 'h7g8'] } });
    const r = reviewGame({ startFen: fen, moves: m, evals: ev });
    expect(r.moves[0].cls).toBe('brilliant');
    expect(r.moves[0].nag).toBe(3);
    expect(r.moves[0].reason?.el).toBe('Θυσία (−2) που κρατάει τη θέση');
    expect(r.summary.el).toContain('Ξεχώρισε η θυσία 8. Bxh7+!!');
  });

  it('χαμένη νίκη και χαμένο υλικό', () => {
    const m = ['e2e4', 'd7d5', 'd1g4', 'c8g4'];
    expect(materialLoss(Position.fromFen('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'), 'd1g4', ['c8g4'])?.el).toBe('Χάνει τη βασίλισσα');
    const ev = evals(START_FEN, m, { 2: { cp: 500, best: ['e4d5'] }, 3: { cp: -800, best: ['c8g4'] }, 4: { cp: -850 } });
    const r = reviewGame({ startFen: START_FEN, moves: m, evals: ev });
    const qg4 = r.moves[2];
    expect(qg4.cls).toBe('missed');
    expect(qg4.nag).toBe(4);
    expect(qg4.reason?.el).toBe('Χαμένη νίκη: χάνει τη βασίλισσα');
    expect(qg4.reason?.en).toBe('Missed win: loses the queen');
    expect(r.white.counts.missed).toBe(1);
    expect(r.summary.el).toMatch(/^Τα Μαύρα έπαιξαν πιο ακριβώς/);
    expect(r.summary.el).toContain('Μεγάλη ανατροπή');
    // missed win that only "drops" a pawn in the line: mention the position, not the pawn
    const m2 = ['e2e4', 'd7d5', 'a2a3'];
    const r2 = reviewGame({ startFen: START_FEN, moves: m2, evals: evals(START_FEN, m2, { 2: { cp: 500, best: ['e4d5'] }, 3: { cp: 0, best: ['d5e4'] } }) });
    expect(r2.moves[2].cls).toBe('missed');
    expect(r2.moves[2].reason?.el).toBe('Χαμένη νίκη: από κερδισμένη σε ίση');
    expect(r2.moves[2].reason?.en).toBe('Missed win: from winning to equal');
  });

  it('θεωρία από το βιβλίο ανοιγμάτων (και τα κενά του)', () => {
    const tsv = 'eco\tname\tpgn\nC20\tKing’s Pawn Game\t1. e4 e5\nC50\tItalian Game\t1. e4 e5 2. Nf3 Nc6 3. Bc4\n';
    const book = new EcoBook(tsv);
    const m = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3'];
    const b = bookPlies(START_FEN, m, book);
    expect(b.plies).toBe(5);
    expect(b.opening?.name).toBe('Italian Game');
    expect(bookPlies('8/8/8/8/8/8/4k3/4K3 w - - 0 1', [], book).plies).toBe(0);
    const ev = evals(START_FEN, m, { 7: { cp: 10 } });
    const r = reviewGame({ startFen: START_FEN, moves: m, evals: ev, bookPlies: b.plies, opening: b.opening });
    expect(r.moves.slice(0, 5).every((x) => x.cls === 'book' && x.accuracy === null)).toBe(true);
    // no misleading "End of theory" on the move after ECO book name ends
    expect(r.moves[5].reason).toBeNull();
    expect(r.moves[4].coach?.el).toContain('Άνοιγμα: C50 Italian Game.');
    expect(r.white.counts.book).toBe(3);
    expect(r.black.counts.book).toBe(2);
    expect(r.white.moves).toBe(1);
  });

  it('μόνο μία πλευρά: η άλλη χωρίς ταξινόμηση', () => {
    const ev = evals(START_FEN, scholar, { 5: { cp: 0, best: ['g7g6'] }, 6: { mate: 1, best: ['h5f7'] }, 7: { src: 'mate' } });
    const r = reviewGame({ startFen: START_FEN, moves: scholar, evals: ev, sides: 'white' });
    expect(r.moves[5].cls).toBeNull();
    expect(r.moves[5].nag).toBe(0);
    expect(r.moves[5].reply).toBeNull();
    expect(r.moves[4].reply?.san).toBe('g6');
    expect(r.black.analysed).toBe(false);
    expect(r.black.counts.blunder).toBe(0);
    expect(r.white.analysed).toBe(true);
    expect(r.summary.el).toMatch(/^Τα Λευκά έπαιξαν με ακρίβεια 100%/);
    expect(r.summary.el).toContain('Κανένα σοβαρό λάθος');
  });

  it('φάσεις: φινάλε με λίγα κομμάτια', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 40';
    const r = reviewGame({ startFen: fen, moves: ['d1d8'], evals: evals(fen, ['d1d8'], { 1: { src: 'mate' } }) });
    expect(r.moves[0].phase).toBe('endgame');
    expect(r.white.phases.endgame).toBe(100);
    expect(r.white.phases.opening).toBeNull();
  });
});

describe('review: ακρίβεια και κρίσιμες στιγμές', () => {
  it('ακρίβεια κίνησης όπως στο lila', () => {
    expect(moveAccuracy(50, 60)).toBe(100);
    expect(moveAccuracy(50, 50)).toBe(100);
    // 103,1668·e^(−0,043544·20) − 3,1669 + 1
    expect(moveAccuracy(60, 40)).toBeCloseTo(41.02, 1);
    // worst move: only the +1 uncertainty margin
    expect(moveAccuracy(90, 10)).toBeCloseTo(1, 2);
  });

  it('το πέρασμα 2 ξαναελέγχει τα ?? / ! πρώτα', () => {
    const ev = evals(START_FEN, scholar, { 5: { cp: 0, best: ['g7g6'] }, 6: { mate: 1, best: ['h5f7'] }, 7: { src: 'mate' } });
    expect(criticalPlies({ startFen: START_FEN, moves: scholar, evals: ev })).toEqual([6]);
    expect(criticalPlies({ startFen: START_FEN, moves: scholar, evals: evals(START_FEN, scholar, {}) })).toEqual([]);
  });
});

describe('review: εξάσκηση στα λάθη', () => {
  it('τα λάθη με γνωστή καλύτερη κίνηση, της πλευράς μου ή και των δύο', () => {
    const ev = evals(START_FEN, scholar, { 5: { cp: 0, best: ['g7g6'] }, 6: { mate: 1, best: ['h5f7'] }, 7: { src: 'mate' } });
    const r = reviewGame({ startFen: START_FEN, moves: scholar, evals: ev });
    expect(practiceItems(r, 'black').map((m) => m.label)).toEqual(['3... Nf6']);
    expect(practiceItems(r, null).map((m) => m.ply)).toEqual([6]);
    expect(practiceItems(r, 'white')).toEqual([]);
  });
});

/** Synthetic game with quiet moves: `cps[i]` is the eval after ply i; where it drops, a different move was best. */
function storyGame(cps: number[], result: string, endgame = false) {
  const start = endgame ? '4k3/7p/8/8/8/8/P7/4K3 w - - 0 1' : START_FEN;
  const cycle = endgame ? ['e1d1', 'e8d8', 'd1e1', 'd8e8'] : ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const moves = cps.slice(1).map((_, i) => cycle[i % 4]);
  const spec: Record<number, Spec> = {};
  cps.forEach((cp, i) => (spec[i] = { cp }));
  for (let i = 1; i < cps.length; i++) {
    const white = i % 2 === 1;
    if ((white ? cps[i - 1] - cps[i] : cps[i] - cps[i - 1]) >= 30) spec[i - 1].best = endgame ? [white ? 'a2a3' : 'h7h6'] : [white ? 'b1c3' : 'b8c6'];
  }
  return reviewGame({ startFen: start, moves, evals: evals(start, moves, spec), result }).summary;
}
/** pads with the last value up to `n` + 1 positions */
const fill = (a: number[], n: number) => [...a, ...Array<number>(n + 1 - a.length).fill(a[a.length - 1])];

describe('review: «Ιστορία της παρτίδας»', () => {
  it('(α) μεγάλη ανατροπή, με την κορυφή του αρχικού πλεονεκτήματος', () => {
    const s = storyGame(fill([0, 0, 0, 0, 350, 350, 350, 350, 350, -400], 16), '0-1');
    expect(s.el).toContain('Μεγάλη ανατροπή: τα Λευκά είχαν κερδισμένη θέση (έως +3,5 στην 2η κίνηση), αλλά με το 5. Nf3?? η παρτίδα γύρισε υπέρ των Μαύρων, που τελικά κέρδισαν.');
    expect(s.en).toContain("A big turnaround: White had a winning position (up to +3.5 on move 2), but with 5. Nf3?? the game turned in Black's favour, and Black went on to win.");
  });

  it('(β) χτισμένο πλεονέκτημα που χάθηκε — και οι ανατροπές που ακολούθησαν', () => {
    const built = [0, 0, 50, 50, 120, 120, 160, 160, 200, 200, 200, 200, 200, 0];
    const s = storyGame(fill(built, 20), '1/2-1/2');
    expect(s.el).toContain('Τα Λευκά έχτισαν καθαρό πλεονέκτημα (έως +2,0 στην 4η κίνηση), αλλά δεν το αξιοποίησαν: με το 7. Nf3?? η θέση ισορρόπησε ξανά· η παρτίδα έληξε ισόπαλη.');
    expect(s.el).not.toContain('ανατροπές');
    const more = storyGame(fill([...built, 400, 400, 400, 0, 400, 400, 400, 0], 26), '1/2-1/2');
    expect(more.el).toContain('Στη συνέχεια η παρτίδα είχε κι άλλες ανατροπές· το πιο ακριβό λάθος: ');
    expect(more.en).toContain('More swings followed; the costliest mistake: ');
  });

  it('(γ) κρίθηκε από ένα λάθος: «τακτικό» μόνο με πραγματικό τακτικό, ματ ή υλικό', () => {
    const s = storyGame(fill([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 400], 16), '1-0');
    expect(s.el).toContain('Ισορροπημένη παρτίδα ως την 5η κίνηση· την έκρινε το λάθος 5... Nf6??, και τα Λευκά δεν άφησαν την ευκαιρία.');
    expect(s.el).not.toContain('τακτικ');
    expect(s.en).toContain('Level until move 5; the mistake 5... Nf6?? decided it, and White took the chance.');
  });

  it('(γ) με χαμένο κομμάτι: «τακτικό χτύπημα» και τι χάθηκε', () => {
    const cyc = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const moves = ['e2e4', 'e7e5', 'f1a6', 'b7a6', ...Array.from({ length: 12 }, (_, i) => cyc[i % 4])];
    const spec: Record<number, Spec> = { 2: { cp: 0, best: ['g1f3'] } };
    for (let i = 3; i <= moves.length; i++) spec[i] = { cp: -350 };
    const s = reviewGame({ startFen: START_FEN, moves, evals: evals(START_FEN, moves, spec), result: '0-1' }).summary;
    expect(s.el).toContain('Ισορροπημένη παρτίδα ως την 2η κίνηση· την έκρινε τακτικό χτύπημα: το 2. Ba6?? έχασε τον αξιωματικό, και τα Μαύρα δεν άφησαν την ευκαιρία.');
    expect(s.en).toContain('2. Ba6?? lost the bishop');
  });

  it('(δ) κρίθηκε στο φινάλε', () => {
    const s = storyGame(fill([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 400], 16), '1-0', true);
    expect(s.el).toContain('Ίση παρτίδα ως το φινάλε, όπου το 5... Kd8?? έκρινε το αποτέλεσμα υπέρ των Λευκών.');
  });

  it('(ε) σταδιακό χτίσιμο και καθαρή μετατροπή', () => {
    const s = storyGame(fill([0, 0, 40, 40, 80, 80, 120, 120, 160, 160, 200, 200, 240, 240, 280, 280, 320, 320, 400], 22), '1-0');
    expect(s.el).toContain('Τα Λευκά κέρδισαν με σταδιακό χτίσιμο: χωρίς ξαφνικό λάθος του αντιπάλου και με ίσο υλικό, το πλεονέκτημα έγινε καθαρό ως την 4η κίνηση και μετατράπηκε καθαρά σε νίκη.');
  });

  it('(στ) ισορροπία από την αρχή ως το τέλος', () => {
    const s = storyGame(fill([0, 0, 10, 0, -10, 0], 16), '1/2-1/2');
    expect(s.el).toContain('Ισορροπημένη παρτίδα από την αρχή ως το τέλος: καμία πλευρά δεν πήρε καθαρό πλεονέκτημα.');
    expect(s.en).toContain('A balanced game from start to finish: neither side ever got a clear advantage.');
  });
});
