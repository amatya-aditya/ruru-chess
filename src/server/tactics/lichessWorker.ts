/** Lichess import worker: reads and decompresses a zstd frame, parses, filters, validates, and packs its puzzles. */
import { parentPort, workerData } from 'node:worker_threads';
import zlib from 'node:zlib';
import type { ColumnMap, QualityFilter } from './csv.ts';
import { batchTransfer, type FrameResult, processText } from './lichessRows.ts';
import { readFrame } from './zstd.ts';

interface Init {
  /** the .csv.zst file (the frame is read here, not on the main thread) */
  file: string;
  cols: ColumnMap;
  quality: QualityFilter;
  bits: Record<string, number>;
}

const init = workerData as Init;
const decoder = new TextDecoder('utf-8');

parentPort!.on('message', (msg: { index: number; offset: number; length: number }) => {
  try {
    const t0 = performance.now();
    // open and close per frame: terminating the worker does not close file handles (on Windows it would keep the file locked)
    const raw = zlib.zstdDecompressSync(readFrame(init.file, { offset: msg.offset, length: msg.length }));
    const t1 = performance.now();
    const text = decoder.decode(raw);
    const r = processText(text, init.cols, init.quality, init.bits);
    const t2 = performance.now();
    parentPort!.postMessage(
      { index: msg.index, head: r.head, tail: r.tail, newline: r.newline, batch: r.batch, stats: r.stats, bytes: raw.length, msDecompress: t1 - t0, msProcess: t2 - t1 } satisfies FrameResult,
      batchTransfer(r.batch),
    );
  } catch (e) {
    parentPort!.postMessage({ index: msg.index, error: (e as Error).message } satisfies FrameResult);
  }
});
