/** Test: arrow keys in a solution or annotated game tree (← → ↓ ↑) and the start of a variation. */
import { describe, expect, it } from 'vitest';
import type { GameNode } from '../src/core/game.ts';
import { parseGames } from '../src/core/pgn.ts';
import { pgnStep, variationRoot } from '../src/web/components/PgnLine.tsx';

const root = parseGames('[Event "?"]\n\n1. e4 e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6) (1... e6 2. d4) 2. Nf3 Nc6 *\n')[0].game.root;
const e4 = root.children[0];
const [e5, c5, e6] = e4.children;
const nf3c5 = c5.children[0];
const c3 = c5.children[1];
const d5 = c3.children[0];
const san = (n: GameNode) => n.san;

describe('βελάκια σε δέντρο PGN', () => {
  it('→ η επόμενη κίνηση της γραμμής, ← η προηγούμενη, στα άκρα μένει εκεί', () => {
    expect(pgnStep(root, 'ArrowRight')).toBe(e4);
    expect(pgnStep(e4, 'ArrowRight')).toBe(e5);
    expect(pgnStep(c5, 'ArrowRight')).toBe(nf3c5);
    expect(pgnStep(d5, 'ArrowLeft')).toBe(c3);
    expect(pgnStep(root, 'ArrowLeft')).toBe(root);
    expect(pgnStep(d5, 'ArrowRight')).toBe(d5);
    expect(pgnStep(e5, 'Enter')).toBe(e5);
  });

  it('↓ οι εναλλακτικές της ίδιας κίνησης κυκλικά, μαζί με την κύρια', () => {
    expect(san(pgnStep(e5, 'ArrowDown'))).toBe('c5');
    expect(san(pgnStep(c5, 'ArrowDown'))).toBe('e6');
    expect(pgnStep(e6, 'ArrowDown')).toBe(e5);
    expect(pgnStep(nf3c5, 'ArrowDown')).toBe(c3);
    // no alternatives: stays put
    expect(pgnStep(e4, 'ArrowDown')).toBe(e4);
  });

  it('↑ πίσω στη γραμμή από την οποία ξεκίνησε η βαριάντα, ένα επίπεδο τη φορά', () => {
    expect(pgnStep(d5, 'ArrowUp')).toBe(nf3c5);
    expect(pgnStep(nf3c5, 'ArrowUp')).toBe(e5);
    expect(pgnStep(c5, 'ArrowUp')).toBe(e5);
    // on the main line (and at the root) there is nothing higher
    expect(pgnStep(e5, 'ArrowUp')).toBe(e5);
    expect(pgnStep(root, 'ArrowUp')).toBe(root);
  });

  it('↑ σε βαθιά και διπλά φωλιασμένη βαριάντα: ανεβαίνει διαδοχικά στον κόμβο διακλάδωσης κάθε επιπέδου', () => {
    const g = parseGames('[Event "?"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 (4... Nc6 5. e3 h6 (5... Ne4 6. Nxe4 dxe4) 6. Bh4 g5) 5. e3 O-O *\n')[0].game;
    const mainBe7 = g.mainline()[7]; // 4... Be7
    const nc6 = mainBe7.parent!.children[1]; // 4... Nc6
    const e3 = nc6.children[0]; // 5. e3
    const h6 = e3.children[0]; // 5... h6
    const bh4 = h6.children[0]; // 6. Bh4
    const g5 = bh4.children[0]; // 6... g5
    const ne4 = e3.children[1]; // 5... Ne4 (2nd level nested variation)
    const dxe4 = ne4.children[0].children[0]; // 6... dxe4

    // from a simple variation (end & middle) → 4... Be7 on the main line
    expect(pgnStep(g5, 'ArrowUp')).toBe(mainBe7);
    expect(pgnStep(h6, 'ArrowUp')).toBe(mainBe7);
    // from a nested variation → 1st ↑ to parent variation (5... h6), 2nd ↑ to main line (4... Be7), 3rd ↑ stays (main line)
    const up1 = pgnStep(dxe4, 'ArrowUp');
    expect(up1).toBe(h6);
    const up2 = pgnStep(up1, 'ArrowUp');
    expect(up2).toBe(mainBe7);
    expect(pgnStep(up2, 'ArrowUp')).toBe(mainBe7);
  });

  it('η αρχή της πιο εξωτερικής βαριάντας', () => {
    expect(variationRoot(d5)).toBe(c5);
    expect(variationRoot(nf3c5)).toBe(c5);
    expect(variationRoot(e6.children[0])).toBe(e6);
    expect(variationRoot(e5)).toBeNull();
    expect(variationRoot(e5.children[0])).toBeNull();
  });
});
