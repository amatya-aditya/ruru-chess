// Worker process for the diagram package (see diagramnet.ts): loads the package's `recognize.js` (arg) and
// replies to { id, w, h, px } messages with the position. Terminated only by kill.
import { pathToFileURL } from 'node:url';
import { netPlacement, pickNetBoard, type NetPickCandidate, type NetResult } from './netorient.ts';

type Grid = { xs: number[]; ys: number[] };
type RawResult = NetResult & { ok: boolean; confidence?: number };
type Recognize = (img: { w: number; h: number; d: Float32Array }, opts?: { grid?: Grid }) => RawResult;
let recognize: Recognize | null = null;
let failed = '';
try {
  recognize = ((await import(pathToFileURL(process.argv[2]).href)) as { recognize: Recognize }).recognize;
} catch (e) {
  failed = String((e as Error)?.message ?? e);
}

const toCandidate = (r: RawResult): NetPickCandidate | null => {
  const placement = r.ok && r.placement ? netPlacement(r) : undefined;
  return placement ? { placement, confidence: r.confidence ?? 0, grid: r.grid, orientation: r.orientation } : null;
};

process.on('message', (m: { id: number; w: number; h: number; px: Uint8Array; grid?: Grid; occ?: boolean[] }) => {
  if (!recognize) {
    process.send!({ id: m.id, error: failed || 'no recognize' });
    return;
  }
  try {
    const d = new Float32Array(m.w * m.h);
    for (let i = 0; i < d.length; i++) d[i] = m.px[i] / 255;
    const rA = recognize({ w: m.w, h: m.h, d });
    if (m.grid && m.occ) {
      // with known square occupancy (e.g. page diagrams): both grids are tried and the better match is kept
      const rG = recognize({ w: m.w, h: m.h, d }, { grid: m.grid });
      const picked = pickNetBoard(toCandidate(rA), toCandidate(rG), m.occ);
      process.send!({ id: m.id, ok: Boolean(picked), placement: picked?.placement, confidence: picked?.confidence ?? 0 });
      return;
    }
    let r = rA;
    // the package did not find the board on its own: retry using our detected grid lines (when provided)
    if (!(r.ok && r.placement) && m.grid) r = recognize({ w: m.w, h: m.h, d }, { grid: m.grid });
    // (without coordinates, 180° flip inferred from pawns only in clear opening/middlegame: see netorient.ts)
    process.send!({ id: m.id, ok: r.ok && Boolean(r.placement), placement: netPlacement(r), confidence: r.confidence ?? 0 });
  } catch (e) {
    process.send!({ id: m.id, error: String((e as Error)?.message ?? e) });
  }
});
