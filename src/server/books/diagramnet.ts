// Optional diagram position recognition package (chess-diagram-net, AGPL-3.0): separate unmodified program, with
// its own license, running in its own process (`diagramnet-worker.ts`). Our own reader (vision.ts + pieces.ts)
// locates boards accurately, but in scanned diagrams it confuses piece types; when the package is present,
// image diagram positions come from it.
// Package: folder containing `diagram/recognize.js` (and `LICENSE`), at `%LOCALAPPDATA%\Ruru\diagram\cdn` or
// `KNIGHTBASE_CDN_DIR` (tests). Without the package, nothing changes.
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Gray } from './vision.ts';
import { appLocalDir } from '../rename.ts';

/** Path to `recognize.js` if the package is installed. */
export function findDiagramNet(): string | null {
  const dir = process.env.KNIGHTBASE_CDN_DIR || path.join(appLocalDir(), 'diagram', 'cdn');
  const entry = path.join(dir, 'diagram', 'recognize.js');
  return fs.existsSync(entry) ? entry : null;
}

/**
 * Snip for the package; `grid`: the 9 vertical and 9 horizontal grid lines in snip pixel coordinates.
 * `occ`: (optional) which of the 64 squares are occupied in image order; when provided with `grid`,
 * the given grid is also tried and the more faithful position is chosen.
 */
export type NetCrop = Gray & { grid?: { xs: number[]; ys: number[] }; occ?: boolean[] };

export interface NetBoard {
  /** first field of the FEN, from White's perspective */
  placement: string;
  confidence: number;
}

type Reply = { id: number; ok?: boolean; error?: string; placement?: string; confidence?: number };

export class DiagramNet {
  private p: ChildProcess;
  private next = 1;
  private waiting = new Map<number, (r: Reply) => void>();
  private dead = false;

  constructor(entry: string) {
    this.p = fork(fileURLToPath(new URL('./diagramnet-worker.ts', import.meta.url)), [entry], { serialization: 'advanced', execArgv: [], stdio: ['ignore', 'ignore', process.env.KNIGHTBASE_CDN_STDERR ? 'inherit' : 'ignore', 'ipc'], windowsHide: true });
    const fail = () => {
      this.dead = true;
      for (const w of this.waiting.values()) w({ id: 0, error: 'stopped' });
      this.waiting.clear();
    };
    this.p.on('message', (r: Reply) => {
      const w = this.waiting.get(r.id);
      this.waiting.delete(r.id);
      w?.(r);
    });
    this.p.on('error', fail);
    this.p.on('exit', fail);
  }

  /**
   * Position from a board snip (with a bit of surrounding margin); null if not found. `grid`: grid lines
   * in the snip, used as a fallback when the package fails to detect the board on its own.
   */
  read(img: NetCrop): Promise<NetBoard | null> {
    if (this.dead) return Promise.resolve(null);
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, (r) => resolve(r.ok && r.placement ? { placement: r.placement, confidence: r.confidence ?? 0 } : null));
      this.p.send({ id, w: img.w, h: img.h, px: img.px, grid: img.grid, occ: img.occ }, (e) => {
        if (!e) return;
        this.waiting.delete(id);
        resolve(null);
      });
    });
  }

  /** worker process stopped (or exited): a new one is needed */
  get closed(): boolean {
    return this.dead;
  }

  close(): void {
    this.dead = true;
    if (this.p.exitCode === null) this.p.kill();
  }
}

/**
 * Positions for all snips, across up to 3 worker processes (~1s per diagram each). `null` for a snip entry:
 * not found or no snip provided.
 */
export async function readDiagrams(entry: string, crops: Array<Gray | null>, signal?: AbortSignal): Promise<Array<NetBoard | null>> {
  const todo = crops.filter(Boolean).length;
  if (!todo) return crops.map(() => null);
  const nets = Array.from({ length: netLanes(todo) }, () => new DiagramNet(entry));
  const abort = () => nets.forEach((n) => n.close());
  signal?.addEventListener('abort', abort);
  try {
    return await readWith(nets, crops, signal);
  } finally {
    signal?.removeEventListener('abort', abort);
    abort();
  }
}

/** How many worker processes to spawn for `n` snips (up to 3, depending on CPU cores). */
export function netLanes(n: number): number {
  return Math.max(1, Math.min(3, Math.floor(os.cpus().length / 4), n));
}

/** Snip positions using already-running worker processes (does not shut them down). */
export async function readWith(nets: DiagramNet[], crops: Array<NetCrop | null>, signal?: AbortSignal): Promise<Array<NetBoard | null>> {
  const out: Array<NetBoard | null> = crops.map(() => null);
  const todo = crops.flatMap((c, i) => (c ? [i] : []));
  let next = 0;
  await Promise.all(
    nets.map(async (net) => {
      for (let k = next++; k < todo.length; k = next++) {
        if (signal?.aborted) return;
        out[todo[k]] = await net.read(crops[todo[k]]!);
      }
    }),
  );
  return out;
}
