import { describe, expect, it } from 'vitest';
import { openingFamilies, openingOf, openingTree, sanMoves, linesFrom, openingGamePgn, sunburstArcs, wikibooksTitle, wikibooksUrl } from '../src/core/openingTree.ts';

const E = [
  { eco: 'B20', name: 'Sicilian Defense', pgn: '1. e4 c5' },
  { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation', pgn: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6' },
  { eco: 'C20', name: "King's Pawn Game", pgn: '1. e4 e5' },
  { eco: 'D00', name: "Queen's Pawn Game", pgn: '1. d4 d5' },
];

describe('Ανοίγματα: δέντρο, sunburst, οικογένειες', () => {
  it('SAN χωρίς αριθμούς κινήσεων', () => {
    expect(sanMoves('1. e4 c5 2. Nf3')).toEqual(['e4', 'c5', 'Nf3']);
  });
  it('κοινά προθέματα και πλήθος γραμμών', () => {
    const t = openingTree(E);
    expect(t.lines).toBe(4);
    expect(t.children.map((c) => [c.san, c.lines])).toEqual([['e4', 3], ['d4', 1]]);
    const c5 = t.children[0].children.find((c) => c.san === 'c5')!;
    expect(c5.lines).toBe(2);
    expect(c5.opening?.eco).toBe('B20');
    // κόμβος χωρίς δικό του όνομα: του προγόνου
    expect(openingOf(c5.children[0])?.name).toBe('Sicilian Defense');
    expect(openingOf(t.children[0])).toBeNull();
  });
  it('τα τόξα κάθε δακτυλίου γεμίζουν τον κύκλο, ανάλογα με τις γραμμές', () => {
    const arcs = sunburstArcs(openingTree(E), 2);
    const ring1 = arcs.filter((a) => a.depth === 1);
    expect(ring1.map((a) => a.node.san)).toEqual(['e4', 'd4']);
    expect(ring1[0].a1 - ring1[0].a0).toBeCloseTo((2 * Math.PI * 3) / 4);
    expect(ring1[1].a1).toBeCloseTo(2 * Math.PI);
    expect(Math.max(...arcs.map((a) => a.depth))).toBe(2);
  });
  it('οικογένειες: όνομα πριν από το «:», εύρος ECO, η κύρια γραμμή πρώτα', () => {
    const f = openingFamilies(E);
    expect(f[0].name).toBe('Sicilian Defense');
    expect(f[0].eco).toBe('B20–B90');
    expect(f[0].lines[0].eco).toBe('B20');
    expect(f.find((x) => x.name === "Queen's Pawn Game")?.eco).toBe('D00');
  });
});

describe('wikibooks', () => {
  it('builds the page title and url from the moves', () => {
    expect(wikibooksTitle([])).toBe('Chess Opening Theory');
    expect(wikibooksTitle(['e4', 'c5', 'Nf3'])).toBe('Chess Opening Theory/1. e4/1...c5/2. Nf3');
    expect(wikibooksUrl('Chess Opening Theory/1. e4/1...c5')).toBe('https://en.wikibooks.org/wiki/Chess_Opening_Theory/1._e4/1...c5');
  });
});

describe('whole opening', () => {
  it('merges the lines into one game with names as comments', () => {
    const pgn = openingGamePgn('Sicilian Defense', 'B20', E.filter((e) => e.name.startsWith('Sicilian')));
    expect(pgn).toContain('[Opening "Sicilian Defense"]');
    expect(pgn).toMatch(/1\. e4 c5 \{Sicilian Defense\}/);
    expect(openingGamePgn('1. e4', '', E.slice(0, 3))).toMatch(/\(1\.\.\. e5 \{King's Pawn Game\}\)/);
  });
  it('lists the named lines through a position', () => {
    const r = linesFrom(E, ['e4', 'c5']);
    expect(r[0].rest).toEqual([]);
    expect(r.every((x) => x.info.pgn.startsWith('1. e4 c5'))).toBe(true);
  });
});
