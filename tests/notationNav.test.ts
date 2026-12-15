/** Test: visual navigation directly to the move above / below in notation using ↑ / ↓. */
import { describe, expect, it } from 'vitest';
import type { GameNode } from '../src/core/game.ts';
import { parseGames } from '../src/core/pgn.ts';
import { pickNotationRowTarget, type MoveBox } from '../src/web/components/Notation.tsx';

/** Builds mock visual rows with exact coordinates for each move. */
function makeRows(rows: Array<{ indent?: number; nodes: GameNode[]; width?: number }>): MoveBox[] {
  const out: MoveBox[] = [];
  rows.forEach((row, r) => {
    const top = 10 + r * 26;
    const bottom = top + 19;
    const w = row.width ?? 44;
    let x = 10 + (row.indent ?? 0);
    for (const node of row.nodes) {
      out.push({ node, left: x, right: x + w, top, bottom });
      x += w + 6;
    }
  });
  return out;
}

describe('οπτική πλοήγηση σημειογραφίας (↑ / ↓)', () => {
  it('από βαριάντα πάει στην κίνηση ακριβώς από πάνω ή από κάτω στη στήλη της (π.χ. 9.Re1 -> 2.Nf3 / 10.b3)', () => {
    const g = parseGames(
      '[Event "?"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 h6 5. O-O Be7 6. h3 O-O 7. Nc3 a6 8. a4 b6 9. Be3 (9. Re1 d6 10. g3 d5 11. Be3 Bd6) 9... d6 10. b3 Bb7 11. Qd2 Bc8 *\n',
    )[0].game;
    const main = g.mainline();
    const be3 = main[16]; // 9. Be3
    const re1 = be3.parent!.children[1]; // 9. Re1
    const vNodes: GameNode[] = [];
    for (let x: GameNode | undefined = re1; x; x = x.children[0]) vNodes.push(x);

    // Row 0: 1.e4 (10..54), e5 (60..104), 2.Nf3 (110..154), ...
    // Row 1: indent 90 -> 9.Re1 (100..144, center 122 -> directly below 2.Nf3 [110..154]!)
    // Row 2: 9...d6 (10..54), 10.b3 (60..104), Bb7 (110..154), ...
    const boxes = makeRows([
      { nodes: main.slice(0, 17) },
      { indent: 90, nodes: vNodes },
      { nodes: main.slice(17) },
    ]);

    // 9.Re1 -> ↑ -> 2.Nf3 (directly above it!)
    const up = pickNotationRowTarget(boxes, re1, -1);
    expect(up?.node).toBe(main[2]); // 2.Nf3
    // 9.Re1 -> ↓ -> Bb7 (directly below it in column 110..154!)
    const down = pickNotationRowTarget(boxes, re1, 1);
    expect(down?.node).toBe(main[19]); // Bb7
    // Return ↑ from Bb7 -> back to 9.Re1!
    expect(pickNotationRowTarget(boxes, down!.node, -1, down!.goalX)?.node).toBe(re1);
    // At boundaries (top / bottom row and root) does not move
    expect(pickNotationRowTarget(boxes, main[2], -1)).toBeNull();
    expect(pickNotationRowTarget(boxes, main[19], 1)).toBeNull();
    expect(pickNotationRowTarget(boxes, g.root, 1)).toBeNull();
    expect(pickNotationRowTarget(boxes, g.root, -1)).toBeNull();
  });

  it('διαλέγει την κίνηση της οποίας το πλαίσιο καλύπτει το X, ακόμη κι αν γειτονική στενή κίνηση έχει πιο κοντινό κέντρο', () => {
    const g = parseGames('[Event "?"]\n\n1. e4 e5 2. Nf3 (2. f4) *\n')[0].game;
    const e4 = g.root.children[0];
    const e5 = e4.children[0];
    const nf3 = e5.children[0];
    const f4 = e5.children[1];

    const boxes: MoveBox[] = [
      { node: e4, left: 10, right: 48, top: 10, bottom: 29 },
      { node: e5, left: 54, right: 72, top: 10, bottom: 29 }, // center 63
      { node: nf3, left: 78, right: 124, top: 10, bottom: 29 }, // center 101
      // center 81: is INSIDE [78..124] (nf3), even though |81-63|=18 < |81-101|=20
      { node: f4, left: 58, right: 104, top: 36, bottom: 55 },
    ];

    expect(pickNotationRowTarget(boxes, f4, -1)?.node).toBe(nf3);
  });

  it('κρατά το goalX όταν περνάει από πιο κοντή μεσαία σειρά (βαριάντα ή τελευταία σειρά)', () => {
    const g = parseGames(
      '[Event "?"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 *\n',
    )[0].game;
    const m = g.mainline();
    // 3 rows: [0..4], [5..6] (very short!), [7..12]
    const boxes = makeRows([
      { nodes: m.slice(0, 5) },
      { nodes: m.slice(5, 7) },
      { nodes: m.slice(7, 13) },
    ]);

    // From 5th column (m[4] = 3.Bb5) -> ↓ to short row -> m[6] (4.Ba4) keeping goalX of 5th column
    const d1 = pickNotationRowTarget(boxes, m[4], 1);
    expect(d1?.node).toBe(m[6]);
    // Again ↓ with goalX -> finds 5th column again on row 2 (m[11] = 6...b5)!
    const d2 = pickNotationRowTarget(boxes, d1!.node, 1, d1!.goalX);
    expect(d2?.node).toBe(m[11]);
    // Return ↑ -> ↑ with goalX -> finds m[4] (3.Bb5) again!
    const u1 = pickNotationRowTarget(boxes, d2!.node, -1, d2!.goalX);
    expect(u1?.node).toBe(m[6]);
    const u2 = pickNotationRowTarget(boxes, u1!.node, -1, u1!.goalX);
    expect(u2?.node).toBe(m[4]);
  });
});
