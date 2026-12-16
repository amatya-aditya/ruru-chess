import { describe, expect, it } from 'vitest';
import { Position, START_FEN } from '../src/core/chess.ts';
import { encodeGame } from '../src/core/codec.ts';
import { parseGame } from '../src/core/pgn.ts';
import { BOX_DAYS, TrainTreeBuilder, answers, branchEdgeKey, cardState, findBacktrackBranch, isBadMove, needIn, pickOpponentMove, pickSequentialOpponentMove, pruneByChance, evalLoss, review, summarize, userPositions, withTheory, type TrainMove, type TrainTree } from '../src/core/training.ts';
import { bookMoves } from '../src/core/openingTree.ts';
import { playedOpenings } from '../src/server/training.ts';

const DAY = 86_400_000;

function build(pgns: string[], maxPly = 40): TrainTreeBuilder {
  const b = new TrainTreeBuilder();
  for (const pgn of pgns) {
    const enc = encodeGame(parseGame(pgn).game);
    b.addGame(enc.tokens, enc.comments, null, maxPly);
  }
  return b;
}

const keyAfter = (sans: string[]) => {
  const p = Position.fromFen(START_FEN);
  for (const s of sans) p.makeMove(p.parseSan(s));
  return p.hashKey();
};

describe('δέντρο εκπαίδευσης', () => {
  const games = [
    '1. d4 d5 2. c4 (2. Nf3 Nf6 3. c4) 2... e6 (2... c6 {Σλαβική}) 3. Nc3 Nf6 4. Bg5? (4. cxd5!) *',
    '1. d4 d5 2. c4 Nf6 3. Nf3 *',
  ];
  const tree = build(games).extract(START_FEN, 40, 10_000);

  it('κύρια γραμμή και βαριάντες, πρώτη η κύρια', () => {
    expect(tree.games).toBe(2);
    expect(tree.nodes[tree.root].map((m) => [m.san, m.n, m.main])).toEqual([['d4', 2, 2]]);
    expect(tree.nodes[keyAfter(['d4', 'd5'])].map((m) => [m.san, m.n, m.main])).toEqual([
      ['c4', 2, 2],
      ['Nf3', 1, 0],
    ]);
    expect(tree.nodes[keyAfter(['d4', 'd5', 'c4'])].map((m) => m.san)).toEqual(['e6', 'Nf6', 'c6']);
  });

  it('μεταθέσεις: ίδια θέση από άλλη σειρά κινήσεων', () => {
    const viaNf3 = tree.nodes[keyAfter(['d4', 'd5', 'Nf3', 'Nf6'])].find((m) => m.san === 'c4')!;
    const viaC4 = tree.nodes[keyAfter(['d4', 'd5', 'c4', 'Nf6'])].find((m) => m.san === 'Nf3')!;
    expect(viaNf3.to).toBe(viaC4.to);
  });

  it('σχόλια, σύμβολα (NAGs), βελάκια PGN και κινήσεις με ?', () => {
    expect(tree.nodes[keyAfter(['d4', 'd5', 'c4'])].find((m) => m.san === 'c6')!.c).toBe('Σλαβική');
    const k = keyAfter(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6']);
    const bg5 = tree.nodes[k].find((m) => m.san === 'Bg5')!;
    expect(isBadMove(bg5)).toBe(true);
    expect(answers(tree, k).map((m) => m.san)).toEqual(['cxd5']);
    const cxd5 = tree.nodes[k].find((m) => m.san === 'cxd5')!;
    expect(cxd5.nags).toEqual([1]);

    // PGN shapes ([%cal], [%csl]) and evaluation NAGs ($14 +=) are preserved on TrainMove
    const rich = build(['1. e4! $14 { [%cal Ge2e4][%csl Gd5] Center control } e5 *']).extract(START_FEN, 20, 100);
    const e4 = rich.nodes[rich.root][0];
    expect(e4.c).toBe('Center control');
    expect(e4.nags).toEqual([1, 14]);
    expect(e4.shapes).toHaveLength(2);
    expect(e4.shapes![0].color).toBe('G');
  });

  it('όρια βάθους', () => {
    const shallow = build(games, 2).extract(START_FEN, 40, 10_000);
    expect(Object.keys(shallow.nodes).length).toBe(2);
    const cut = build(games).extract(START_FEN, 1, 10_000);
    expect(Object.keys(cut.nodes)).toEqual([cut.root]);
    const capped = build(games).extract(START_FEN, 40, 3);
    expect(Object.keys(capped.nodes).length).toBe(3);
    expect(capped.truncated).toBe(true);
  });

  it('μεγάλα δέντρα: γραμμές με πιθανότητα', () => {
    const mk = (san: string, n: number, q = 0): TrainMove => ({ uci: san, san, n, main: n, q, to: san });
    const pr = (list: TrainMove[], p: number, user: boolean) => pruneByChance(list, p, user, 0.005).map((k) => [k.e.san, +k.p.toFixed(4)]);
    const list = [mk('a', 90), mk('b', 9), mk('c', 1)];
    expect(pr(list, 1, false)).toEqual([['a', 0.9], ['b', 0.09], ['c', 0.01]]);
    expect(pr(list, 0.1, false)).toEqual([['a', 0.09], ['b', 0.009]]);
    // user's move: the main response (not the one marked with ?) keeps the position's probability
    expect(pr(list, 0.1, true)).toEqual([['a', 0.1], ['b', 0.009]]);
    expect(pr([mk('x', 50, 50), mk('y', 50)], 0.2, true)).toEqual([['x', 0.1], ['y', 0.2]]);
    // database with full games: the second attempt keeps only the candidate lines
    const many = Array.from({ length: 300 }, (_, i) => `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 ${['Nb8', 'Na5', 'Bb7', 'Re8', 'h6', 'Be6'][i % 6]} 10. d4 *`);
    many.push('1. a3 a6 2. b3 b6 *');
    const t = build(many).extract(START_FEN, 30, 25, true);
    expect(t.pruned).toBe(true);
    expect(t.nodes[t.root].map((m) => m.san)).toEqual(['e4', 'a3']);
    expect(t.nodes[keyAfter(['a3'])]).toBeUndefined();
    expect(t.nodes[keyAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O', 'h3', 'Nb8'])]![0].san).toBe('d4');
  });

  it('αρχή από άλλη θέση', () => {
    const p = Position.fromFen(START_FEN);
    for (const s of ['d4', 'd5']) p.makeMove(p.parseSan(s));
    const sub = build(games).extract(p.fen(), 40, 10_000);
    expect(sub.root).toBe(keyAfter(['d4', 'd5']));
    expect(sub.nodes[keyAfter([])]).toBeUndefined();
    expect(sub.nodes[sub.root][0].san).toBe('c4');
  });
});

describe('επανάληψη σε διαστήματα', () => {
  const now = 1_000 * DAY;

  it('κουτιά Leitner', () => {
    const a = review(undefined, true, now);
    expect(a).toMatchObject({ box: 1, due: now + DAY, ok: 1, bad: 0 });
    // correct before due: same box
    expect(review(a, true, now + 1000)).toMatchObject({ box: 1, due: now + DAY, ok: 2 });
    const b = review(a, true, now + 2 * DAY);
    expect(b).toMatchObject({ box: 2, due: now + 2 * DAY + BOX_DAYS[2] * DAY });
    const c = review(b, false, now + 3 * DAY);
    expect(c).toMatchObject({ box: 0, due: now + 3 * DAY, bad: 1 });
  });

  it('καταστάσεις', () => {
    expect(cardState(undefined, now)).toBe('new');
    expect(cardState({ box: 0, due: now, ok: 0, bad: 1, last: now }, now)).toBe('due');
    expect(cardState({ box: 2, due: now + DAY, ok: 2, bad: 0, last: now }, now)).toBe('learning');
    expect(cardState({ box: 4, due: now + DAY, ok: 4, bad: 0, last: now }, now)).toBe('learned');
  });
});

describe('επιλογή κίνησης αντιπάλου', () => {
  // user plays Black: opponent (White) plays d4 (9) or e4 (1)
  const games = [...Array(9).fill('1. d4 d5 2. c4 e6 *'), '1. e4 c6 2. d4 d5 *'];
  const tree: TrainTree = build(games).extract(START_FEN, 40, 10_000);
  const now = 1_000 * DAY;
  const learned = { box: 5, due: now + 30 * DAY, ok: 5, bad: 0, last: now };

  it('με βάρη συχνότητας', () => {
    const pick = (r: number) => pickOpponentMove(tree, tree.root, { stats: {}, now, depth: 10, mode: 'random', rand: () => r })!.san;
    expect(pick(0.5)).toBe('d4');
    expect(pick(0.95)).toBe('e4');
  });

  it('η επανάληψη προτιμά τις γραμμές που δεν έχουν μάθει', () => {
    const stats = { [keyAfter(['d4'])]: learned, [keyAfter(['d4', 'd5', 'c4'])]: learned };
    expect(needIn(tree, keyAfter(['d4']), true, 10, stats, now)).toBe(0);
    expect(needIn(tree, keyAfter(['e4']), true, 10, stats, now)).toBe(2);
    // weights: d4 9·0.1 = 0.9 ; e4 1·(1 + log2 3) ≈ 2.58
    const pick = (r: number) => pickOpponentMove(tree, tree.root, { stats, now, depth: 10, mode: 'review', rand: () => r })!.san;
    expect(pick(0.2)).toBe('d4');
    expect(pick(0.5)).toBe('e4');
  });

  it('η μάθηση (learn) προτιμά νέες γραμμές με προτεραιότητα στην κύρια γραμμή', () => {
    // When both branches are new, the main line (d4, main=9) is strongly preferred over e4 (main=1)
    const pickFresh = (r: number) => pickOpponentMove(tree, tree.root, { stats: {}, now, depth: 10, mode: 'learn', rand: () => r })!.san;
    expect(pickFresh(0.5)).toBe('d4');
    // Once d4 is mastered, learn shifts strongly to the unlearned e4 branch
    const stats = { [keyAfter(['d4'])]: learned, [keyAfter(['d4', 'd5', 'c4'])]: learned };
    const pickNext = (r: number) => pickOpponentMove(tree, tree.root, { stats, now, depth: 10, mode: 'learn', rand: () => r })!.san;
    expect(pickNext(0.2)).toBe('e4');
  });

  it('σύνοψη', () => {
    const stats = { [keyAfter(['d4'])]: learned };
    expect(summarize(tree, false, 10, stats, now)).toEqual({ total: 4, fresh: 3, due: 0, learning: 0, learned: 1 });
    // the same positions, each with the moves leading to it
    expect(userPositions(tree, false, 10).map((p) => p.path.map((m) => m.san).join(' '))).toEqual(['d4', 'e4', 'd4 d5 c4', 'e4 c6 d4']);
    expect(pickOpponentMove(tree, keyAfter(['d4', 'd5', 'c4', 'e6']), { stats, now, depth: 10, mode: 'review' })).toBeNull();
  });

  it('συστηματική μάθηση και backtrack στην πλησιέστερη διακλάδωση υποβαριάντας', () => {
    // White repertoire with nested opponent subvariations:
    // 1. e4 e5 (1... c5 2. Nf3 d6 3. d4) 2. Nf3 Nc6 (2... Nf6 3. Nxe5) 3. Bb5 a6 (3... Nf6 4. O-O) 4. Ba4
    const rep = build([
      '1. e4 e5 (1... c5 2. Nf3 d6 3. d4) 2. Nf3 Nc6 (2... Nf6 3. Nxe5) 3. Bb5 a6 (3... Nf6 4. O-O) 4. Ba4 *',
    ]).extract(START_FEN, 20, 1000, true);

    const visited = new Set<string>();
    const k0 = rep.root;
    const kE4 = keyAfter(['e4']);
    const kNf3 = keyAfter(['e4', 'e5', 'Nf3']);
    const kBb5 = keyAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);

    // Main line picks e5 -> Nc6 -> a6 first
    const m1 = pickSequentialOpponentMove(rep, kE4, { stats: {}, now, depth: 19, visited })!;
    expect(m1.san).toBe('e5');
    visited.add(branchEdgeKey(kE4, m1.uci));

    const m2 = pickSequentialOpponentMove(rep, kNf3, { stats: {}, now, depth: 17, visited })!;
    expect(m2.san).toBe('Nc6');
    visited.add(branchEdgeKey(kNf3, m2.uci));

    const m3 = pickSequentialOpponentMove(rep, kBb5, { stats: {}, now, depth: 15, visited })!;
    expect(m3.san).toBe('a6');
    visited.add(branchEdgeKey(kBb5, m3.uci));

    // Completed main line steps: 1.e4, 1...e5, 2.Nf3, 2...Nc6, 3.Bb5, 3...a6, 4.Ba4
    const line1 = [
      { fromKey: k0, user: true },
      { fromKey: kE4, user: false },
      { fromKey: keyAfter(['e4', 'e5']), user: true },
      { fromKey: kNf3, user: false },
      { fromKey: keyAfter(['e4', 'e5', 'Nf3', 'Nc6']), user: true },
      { fromKey: kBb5, user: false },
      { fromKey: keyAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']), user: true },
    ];

    // 1st backtrack: returns to 3. Bb5 (prefixLen 5) and picks 3... Nf6
    const bt1 = findBacktrackBranch(rep, line1, { depth: 20, stats: {}, now, visited });
    expect(bt1?.prefixLen).toBe(5);
    expect(bt1?.oppMove.san).toBe('Nf6');
    visited.add(branchEdgeKey(bt1!.key, bt1!.oppMove.uci));

    // After finishing 3... Nf6 4. O-O, 2nd backtrack skips exhausted 3.Bb5 and returns to 2.Nf3 (prefixLen 3) -> 2... Nf6
    const line2 = [...line1.slice(0, 5), { fromKey: kBb5, user: false }, { fromKey: keyAfter(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6']), user: true }];
    const bt2 = findBacktrackBranch(rep, line2, { depth: 20, stats: {}, now, visited });
    expect(bt2?.prefixLen).toBe(3);
    expect(bt2?.oppMove.san).toBe('Nf6');
    visited.add(branchEdgeKey(bt2!.key, bt2!.oppMove.uci));

    // After finishing 2... Nf6 3. Nxe5, 3rd backtrack returns to 1. e4 (prefixLen 1) -> 1... c5
    const line3 = [...line1.slice(0, 3), { fromKey: kNf3, user: false }, { fromKey: keyAfter(['e4', 'e5', 'Nf3', 'Nf6']), user: true }];
    const bt3 = findBacktrackBranch(rep, line3, { depth: 20, stats: {}, now, visited });
    expect(bt3?.prefixLen).toBe(1);
    expect(bt3?.oppMove.san).toBe('c5');
    visited.add(branchEdgeKey(bt3!.key, bt3!.oppMove.uci));

    // After finishing 1... c5, all subvariations are exhausted -> returns null
    const line4 = [line1[0], { fromKey: kE4, user: false }, { fromKey: keyAfter(['e4', 'c5']), user: true }];
    expect(findBacktrackBranch(rep, line4, { depth: 20, stats: {}, now, visited })).toBeNull();
  });
});

describe('ανοίγματα που έπαιξε ο χρήστης και έλεγχος μηχανής', () => {
  const o = (eco: string, name: string, pgn: string) => ({ eco, name, pgn });
  const najdorf = o('B90', 'Sicilian Defense: Najdorf Variation', '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6');
  const alapin = o('B22', 'Sicilian Defense: Alapin Variation', '1. e4 c5 2. c3');
  const berlin = o('C65', 'Ruy Lopez: Berlin Defense', '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6');
  const morphy = o('C70', 'Ruy Lopez: Morphy Defense', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  const book = [o('B20', 'Sicilian Defense', '1. e4 c5'), najdorf, alapin, berlin, morphy];

  it('ανά παραλλαγή και ανά οικογένεια, με σκορ', () => {
    const r = playedOpenings(
      [
        { o: najdorf, score: 1 },
        { o: najdorf, score: 0.5 },
        { o: alapin, score: 0 },
        { o: berlin, score: null },
        { o: morphy, score: 1 },
      ],
      book,
    );
    expect(r.variations.map((v) => [v.name, v.games, v.win, v.draw, v.loss])).toEqual([
      ['Sicilian Defense: Najdorf Variation', 2, 1, 1, 0],
      ['Ruy Lopez: Berlin Defense', 1, 0, 0, 0],
      ['Ruy Lopez: Morphy Defense', 1, 1, 0, 0],
      ['Sicilian Defense: Alapin Variation', 1, 0, 0, 1],
    ]);
    // family with its own book line: trained from there; without one: from the moves its games share
    expect(r.openings.map((f) => [f.name, f.eco, f.games, f.moves.join(' ')])).toEqual([
      ['Sicilian Defense', 'B20', 3, 'e4 c5'],
      ['Ruy Lopez', 'C65', 2, 'e4 e5 Nf3 Nc6 Bb5'],
    ]);
  });

  it('απώλεια σε εκατοστά πιονιού από την πλευρά που παίζει', () => {
    expect(evalLoss({ cp: 30, mate: null }, { cp: -50, mate: null }, true)).toBe(80);
    expect(evalLoss({ cp: 30, mate: null }, { cp: 90, mate: null }, false)).toBe(60);
    expect(evalLoss({ cp: null, mate: 3 }, { cp: 500, mate: null }, true)).toBeGreaterThan(9000);
  });
});

describe('η θεωρία (ονομασμένες γραμμές) κρίνει τις κινήσεις', () => {
  const entries = [
    { eco: 'B20', name: 'Sicilian Defense', pgn: '1. e4 c5' },
    { eco: 'C20', name: "King's Pawn Game", pgn: '1. e4 e5' },
    { eco: 'D00', name: "Queen's Pawn Game", pgn: '1. d4' },
    { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', pgn: '1. e4 c5 2. c3' },
  ];
  const book = bookMoves(entries);

  it('κινήσεις ανά θέση, οι πιο πολλές γραμμές πρώτα', () => {
    expect(book.get(keyAfter([]))!.map((b) => [b.san, b.lines])).toEqual([
      ['e4', 3],
      ['d4', 1],
    ]);
    expect(book.get(keyAfter(['e4']))!.map((b) => b.san)).toEqual(['c5', 'e5']);
    expect(book.get(keyAfter(['e4', 'c5']))![0].to).toBe(keyAfter(['e4', 'c5', 'c3']));
  });

  it('εκτός θεωρίας: λάθος για τον χρήστη, σημειωμένη για τον αντίπαλο', () => {
    // the user (White) mostly plays 1. f4; opponents answer 1. e4 with c5 or with the off-book h5
    const tree = withTheory(build(['1. f4 e5 *', '1. f4 d5 *', '1. e4 c5 2. Nf3 *', '1. e4 h5 2. d4 *']).extract(START_FEN, 40, 10_000), book, true);
    expect(answers(tree, tree.root).map((m) => [m.san, m.n])).toEqual([
      ['e4', 2],
      ['d4', 0],
    ]);
    expect(tree.nodes[tree.root].find((m) => m.san === 'f4')).toMatchObject({ off: true });
    expect(tree.nodes[keyAfter(['e4'])].map((m) => [m.san, Boolean(m.off)])).toEqual([
      ['c5', false],
      ['h5', true],
    ]);
    // past theory the games decide: after 1. e4 c5 the book has only 2. c3, so 2. Nf3 is off-book
    expect(answers(tree, keyAfter(['e4', 'c5'])).map((m) => m.san)).toEqual(['c3']);
    expect(answers(tree, keyAfter(['e4', 'h5'])).map((m) => m.san)).toEqual(['d4']);
  });

  it('μετάθεση σε θέση της θεωρίας μετράει ως θεωρία', () => {
    // the book reaches 1. e4 c5 2. Nf3 only as 1. Nf3 c5 2. e4
    const tb = bookMoves([
      { eco: 'A04', name: 'Zukertort Opening: Sicilian Invitation', pgn: '1. Nf3 c5 2. e4' },
      { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', pgn: '1. e4 c5 2. c3' },
    ]);
    const tree = withTheory(build(['1. e4 c5 2. Nf3 *']).extract(START_FEN, 40, 10_000), tb, true);
    expect(answers(tree, keyAfter(['e4', 'c5'])).map((m) => m.san)).toEqual(['Nf3', 'c3']);
  });
});
