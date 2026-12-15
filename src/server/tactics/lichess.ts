/** Import the Lichess puzzle database: resumable download, per-frame decompression in workers, validation, upsert in writer worker, indexes. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Histogram, monitorEventLoopDelay } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import { dbTask, refreshCountsAsync, saveSource } from './catalog.ts';
import type { Tactics } from './context.ts';
import { type ColumnMap, type QualityFilter, parseHeader, qualityFrom, QUALITY_PRESETS } from './csv.ts';
import { downloadResumable, ensureDisk, type JobContext, remoteInfo } from './jobs.ts';
import { batchTransfer, emptyStats, type FrameResult, IMPORT_STATE_KEY, type ImportState, sumRejected } from './lichessRows.ts';
import type { WriterInit, WriterReply, WriterRequest } from './lichessWriter.ts';
import { F_INACTIVE, F_STALE } from './store.ts';
import { SOURCE_BY_KEY } from './sources.ts';
import { themeBits } from './themes.ts';
import { type FrameInfo, fileFrames, readFrame } from './zstd.ts';

export const LICHESS_PUZZLE_URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const WORKER_URL = new URL('./lichessWorker.ts', import.meta.url);
const WRITER_URL = new URL('./lichessWriter.ts', import.meta.url);
const zstdDecompress = promisify(zlib.zstdDecompress);

/** Main-thread handle for the writer worker: one request at a time, response as a promise. */
class WriterClient {
  private w: Worker;
  private waiting: { resolve: (r: WriterReply) => void; reject: (e: Error) => void } | null = null;
  private failure: Error | null = null;
  private closed = false;

  constructor(init: WriterInit) {
    this.w = new Worker(WRITER_URL, { workerData: init });
    this.w.on('message', (m: WriterReply) => {
      const x = this.waiting;
      this.waiting = null;
      if (m.type === 'error') x?.reject(new Error(m.error));
      else x?.resolve(m);
    });
    this.w.on('error', (e: Error) => this.fail(e));
    this.w.on('exit', (code) => this.fail(new Error(`Ο worker εγγραφής τερμάτισε (${code})`)));
  }

  private fail(e: Error): void {
    this.failure ??= e;
    const x = this.waiting;
    this.waiting = null;
    x?.reject(e);
  }

  request(msg: WriterRequest, transfer?: ArrayBuffer[]): Promise<WriterReply> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.w.postMessage(msg, transfer);
    });
  }

  /** Closes the worker connection (no transaction left open) and terminates it. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (!this.failure) await this.request({ type: 'close' }).catch(() => undefined);
    await this.w.terminate();
  }
}

export interface LichessImportOptions {
  quality?: unknown;
  /** re-import even if the version has not changed */
  force?: boolean;
  /** local .csv.zst file (no download; for testing) */
  file?: string;
  /** do not delete the file after import */
  keepArchive?: boolean;
  /** number of workers (default: cores - 2, up to 8) */
  workers?: number;
}

const STATE_KEY = IMPORT_STATE_KEY;
const DROP_INDEXES = 'DROP INDEX IF EXISTS ix_puzzle_rating; DROP INDEX IF EXISTS ix_puzzle_opening; DROP INDEX IF EXISTS ix_puzzle_source;';

/** How many Lichess puzzles are already in the database. */
function hasLichess(t: Tactics): boolean {
  return !!t.puzzles.prep('SELECT 1 FROM puzzle WHERE source_id = 1 LIMIT 1').get();
}

export async function importLichess(t: Tactics, ctx: JobContext, opts: LichessImportOptions = {}): Promise<Record<string, unknown>> {
  const db = t.puzzles;
  const { key: qKey, filter } = qualityFrom(opts.quality ?? 'default');
  const t0 = Date.now();
  let state = db.getJson<ImportState>(STATE_KEY);
  let archive = opts.file ?? path.join(t.downloadsDir, 'lichess_db_puzzle.csv.zst');
  let version = opts.file ? `file:${fs.statSync(opts.file).size}:${Math.round(fs.statSync(opts.file).mtimeMs)}` : '';
  let downloadMs = 0;
  if (!opts.file) {
    ctx.progress({ phase: 'download', message: 'Έλεγχος για νέα έκδοση' });
    const remote = await remoteInfo(LICHESS_PUZZLE_URL, ctx.signal);
    version = remote.lastModified ?? remote.etag ?? '';
    const current = db.prep('SELECT version, info FROM source WHERE id = 1').get() as { version: string | null; info: string | null } | undefined;
    const sameQuality = current?.info ? (JSON.parse(current.info) as { quality?: string }).quality === qKey : false;
    if (!state && !opts.force && current?.version === version && sameQuality && hasLichess(t)) {
      return { upToDate: true, version, quality: qKey };
    }
    const haveArchive = fs.existsSync(archive) && fs.statSync(archive).size === remote.size;
    if (!haveArchive) {
      ensureDisk(t.dir, remote.size + (QUALITY_PRESETS[qKey]?.mb ?? 600) * 1024 * 1024 * 2.5);
      const td = Date.now();
      ctx.progress({ phase: 'download', message: 'Λήψη των puzzles', bytes: 0, totalBytes: remote.size });
      const r = await downloadResumable(LICHESS_PUZZLE_URL, archive, {
        signal: ctx.signal,
        onProgress: (bytes, total) => ctx.progress({ phase: 'download', bytes, totalBytes: total }),
      });
      archive = r.file;
      downloadMs = Date.now() - td;
    }
  }
  if (state && (state.version !== version || state.quality !== qKey)) {
    // different version (or different local file) or different filter: partial import restarts from scratch (existing puzzles remain and will be updated)
    state = null;
    db.setJson(STATE_KEY, null);
  }
  const archiveSize = fs.statSync(archive).size;
  // the database and its WAL (grows up to the database size until the final checkpoint)
  ensureDisk(t.dir, (QUALITY_PRESETS[qKey]?.mb ?? 600) * 1024 * 1024 * 2.5);

  // No auto-checkpoint while writing: otherwise each COMMIT copies the WAL to the
  // database with fsync (1-2 s server freezes). Checkpointing runs in a worker (indexes, end).
  db.db.exec('PRAGMA wal_autocheckpoint=0');
  // how long the main thread (and thus the server) stalls while the import is running
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  try {
    return await importArchive(t, ctx, { archive, archiveSize, version, qKey, filter, state, downloadMs, t0, keepArchive: !!opts.file || !!opts.keepArchive, workers: opts.workers, lag });
  } finally {
    lag.disable();
    await dbTask(db.file, 'checkpoint').catch(() => undefined);
    db.db.exec('PRAGMA wal_autocheckpoint=1000');
  }
}

interface ArchiveImport {
  archive: string;
  archiveSize: number;
  version: string;
  qKey: string;
  filter: QualityFilter;
  state: ImportState | null;
  downloadMs: number;
  t0: number;
  keepArchive: boolean;
  workers?: number;
  lag: Histogram;
}

/** Import of the (already local) file: frames in workers, writing, cleanup, indexes, metrics. */
async function importArchive(t: Tactics, ctx: JobContext, a: ArchiveImport): Promise<Record<string, unknown>> {
  const db = t.puzzles;
  const { archive } = a;

  // CSV header from the first frame (decompressed off the main thread)
  const firstFrame = fileFrames(archive).next().value as FrameInfo | undefined;
  if (!firstFrame) throw new Error('Κενό αρχείο puzzles');
  const firstText = (await zstdDecompress(readFrame(archive, firstFrame))).toString('utf8', 0, 4096);
  const cols = parseHeader(firstText.slice(0, firstText.indexOf('\n')));

  // From here on, indexes are dropped (faster writes). On cancel or error, they are rebuilt
  // before the job finishes; otherwise every puzzle selection would scan the whole table (~0.6 s) until resumed.
  const done = { indexed: false };
  try {
    return await writeArchive(t, ctx, a, cols, done);
  } catch (e) {
    if (!done.indexed) {
      ctx.progress({ phase: 'index', message: 'Επαναφορά ευρετηρίων (η εισαγωγή συνεχίζει αργότερα από το ίδιο σημείο)' });
      await dbTask(db.file, 'indexes').catch((err: unknown) => console.error('Τακτική: επαναφορά ευρετηρίων', err));
      t.puzzlesChanged();
    }
    throw e;
  }
}

/**
 * Setup, frames (read in workers, write in writer worker), cleanup, indexes,
 * metrics, and report. `done.indexed` becomes true once the indexes are rebuilt.
 */
async function writeArchive(t: Tactics, ctx: JobContext, a: ArchiveImport, cols: ColumnMap, done: { indexed: boolean }): Promise<Record<string, unknown>> {
  const db = t.puzzles;
  const def = SOURCE_BY_KEY.get('lichess')!;
  const { archive, archiveSize, version, qKey, filter, downloadMs, t0, lag } = a;
  let state = a.state;
  // full-table bulk statements run in a worker (the server stays responsive meanwhile)
  const tp = Date.now();
  if (!state || state.archiveSize !== archiveSize) {
    const fresh = !hasLichess(t);
    state = { version, quality: qKey, filter, archiveSize, nextOffset: 0, frames: 0, carry: '', fresh, stats: emptyStats(), started: Date.now(), workMs: 0 };
    ctx.progress({ phase: 'import', message: 'Προετοιμασία της βάσης' });
    await dbTask(db.file, 'exec', DROP_INDEXES);
    if (!fresh) await dbTask(db.file, 'exec', `UPDATE puzzle SET flags = flags | ${F_STALE} WHERE source_id = 1`);
    db.setJson(STATE_KEY, state);
  } else {
    await dbTask(db.file, 'exec', DROP_INDEXES);
  }
  const prepareMs = Date.now() - tp;
  let st: ImportState = state;
  const resumedAt = st.frames;
  const frames = [...fileFrames(archive, st.nextOffset)];
  const totalFrames = st.frames + frames.length;
  ctx.progress({ phase: 'import', done: st.frames, total: totalFrames, imported: st.stats.accepted, rejected: sumRejected(st.stats), filtered: st.stats.filtered, message: resumedAt ? `Συνέχεια από το frame ${resumedAt + 1}` : 'Εισαγωγή' });

  const bits = themeBits();
  const nWorkers = Math.max(1, Math.min(a.workers ?? 8, os.availableParallelism() - 2));
  const workers: Worker[] = [];
  const idle: Worker[] = [];
  const pending = new Map<number, FrameResult>();
  const waiters = new Map<number, (r: FrameResult) => void>();
  let failure: Error | null = null;
  const onResult = (w: Worker) => (r: FrameResult) => {
    idle.push(w);
    const f = waiters.get(r.index);
    if (f) {
      waiters.delete(r.index);
      f(r);
    } else pending.set(r.index, r);
    feed();
  };
  for (let k = 0; k < Math.min(nWorkers, frames.length); k++) {
    const w = new Worker(WORKER_URL, { workerData: { file: archive, cols, quality: filter, bits } satisfies { file: string; cols: ColumnMap; quality: QualityFilter; bits: Record<string, number> } });
    w.on('message', onResult(w));
    w.on('error', (e: Error) => (failure = e));
    workers.push(w);
    idle.push(w);
  }
  // database writes (SQLite statements and COMMIT) run in a dedicated worker, not on the main thread
  const writer = new WriterClient({ file: db.file, cols, quality: filter, bits, state: st });
  let nextSend = 0;
  let nextWrite = 0;
  const maxAhead = nWorkers + 2;
  function feed(): void {
    while (idle.length && nextSend < frames.length && nextSend - nextWrite < maxAhead && !ctx.signal.aborted) {
      const w = idle.pop()!;
      const f = frames[nextSend];
      // the worker reads the frame from the file directly
      w.postMessage({ index: nextSend, offset: f.offset, length: f.length });
      nextSend++;
    }
  }
  const result = (i: number): Promise<FrameResult> => {
    const r = pending.get(i);
    if (r) {
      pending.delete(i);
      return Promise.resolve(r);
    }
    return new Promise((resolve, reject) => {
      waiters.set(i, resolve);
      const check = setInterval(() => {
        if (failure || ctx.signal.aborted) {
          clearInterval(check);
          waiters.delete(i);
          reject(failure ?? new Error('Ακυρώθηκε'));
        }
        if (!waiters.has(i)) clearInterval(check);
      }, 200);
    });
  };

  let decompressMs = 0;
  let processMs = 0;
  let writeMs = 0;
  const commits: number[] = [];
  try {
    feed();
    for (let i = 0; i < frames.length; i++) {
      const r = await result(i);
      nextWrite = i + 1;
      feed();
      if (r.error || !r.batch || !r.stats) throw new Error(`Frame ${st.frames + i + 1}: ${r.error ?? 'άγνωστο σφάλμα'}`);
      decompressMs += r.msDecompress ?? 0;
      processMs += r.msProcess ?? 0;
      // one frame per transaction, together with the resume state (in the writer worker)
      const w = await writer.request({ type: 'frame', offset: frames[i].offset, length: frames[i].length, frame: r }, batchTransfer(r.batch));
      writeMs += w.writeMs ?? 0;
      commits.push(w.commitMs ?? 0);
      ctx.progress({ phase: 'import', done: w.frames, total: totalFrames, imported: w.accepted, rejected: w.rejected, filtered: w.filtered, message: `Frame ${w.frames}/${totalFrames}` });
      if (ctx.signal.aborted) throw new Error('Ακυρώθηκε');
    }
    // last line without a trailing newline at EOF
    st = (await writer.request({ type: 'finish' })).state ?? st;
  } finally {
    await Promise.all([...workers.map((w) => w.terminate()), writer.close()]);
  }

  // end: rows not seen again are deleted, unless the user has seen them (in which case they stay inactive)
  ctx.progress({ phase: 'finish', message: 'Καθάρισμα παλιών puzzles' });
  let removed = 0;
  let deactivated = 0;
  if (!st.fresh) {
    // bulk in worker: switching from 'all' to 'recommended' removes ~1.7M puzzles
    const referenced = JSON.stringify([...t.user.referencedIds()]);
    deactivated = (await dbTask(db.file, 'exec', `UPDATE puzzle SET flags = (flags & ~${F_STALE}) | ${F_INACTIVE} WHERE source_id = 1 AND (flags & ${F_STALE}) != 0 AND id IN (SELECT value FROM json_each(?))`, [referenced])).changes ?? 0;
    removed = (await dbTask(db.file, 'exec', `DELETE FROM puzzle WHERE source_id = 1 AND (flags & ${F_STALE}) != 0`, [])).changes ?? 0;
  }
  ctx.progress({ phase: 'index', message: 'Ευρετήρια επιλογής' });
  const ti = Date.now();
  await dbTask(db.file, 'indexes');
  done.indexed = true;
  const indexMs = Date.now() - ti;
  ctx.progress({ phase: 'finish', message: 'Μετρήσεις θεμάτων και ανοιγμάτων' });
  const counts = await refreshCountsAsync(db);
  const n = Number((await dbTask(db.file, 'all', `SELECT count(*) FROM puzzle WHERE source_id = 1 AND (flags & ${F_INACTIVE}) = 0`)).rows?.[0]?.[0] ?? 0);
  const report = {
    version,
    quality: qKey,
    filter,
    lines: st.stats.lines,
    imported: st.stats.accepted,
    filtered: st.stats.filtered,
    rejected: st.stats.rejected,
    rejectedTotal: sumRejected(st.stats),
    samples: st.stats.samples,
    unknownThemes: st.stats.unknownThemes,
    mateLengthMismatch: st.stats.mateLengthMismatch,
    urlOrientation: st.stats.urlOrientation,
    removed,
    deactivated,
    active: n,
    resumedAtFrame: resumedAt || undefined,
    frames: totalFrames,
    archiveBytes: archiveSize,
    ms: { total: Date.now() - t0, download: downloadMs, prepare: prepareMs, import: st.workMs, decompressCpu: Math.round(decompressMs), parseValidateCpu: Math.round(processMs), write: writeMs, index: indexMs, counts: counts.ms },
    /** server event loop lag during import (p99/max) and slowest COMMIT */
    mainThread: { lagP99Ms: Math.round(lag.percentile(99) / 1e6), lagMaxMs: Math.round(lag.max / 1e6), commitMaxMs: Math.max(0, ...commits), commitsMs: commits },
  };
  saveSource(db, def, { version, n, info: { quality: qKey, filter, report: { ...report, samples: undefined } } });
  db.setJson(STATE_KEY, null);
  if (!a.keepArchive) fs.rmSync(archive, { force: true });
  t.puzzlesChanged();
  return report;
}

/** Is there an interrupted Lichess import? (for the sources screen: 'resume') */
export function interruptedLichess(t: Tactics): { frames: number; imported: number; version: string; quality: string } | null {
  const s = t.puzzles.getJson<ImportState>(STATE_KEY);
  return s ? { frames: s.frames, imported: s.stats.accepted, version: s.version, quality: s.quality } : null;
}
