/** Full game review: plan (skips, order, lines) and both passes with a mock UCI engine. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { START_FEN } from '../src/core/chess.ts';
import { AnalysisManager, planGameAnalysis, type GameAnalysisJob } from '../src/server/analysis.ts';

// mock engine: logs everything it receives; evaluation (from White's perspective) is +0.20 up to ply 4
// and -5.00 afterwards (ply 5, White's move, is a blunder); responds in 20 ms when depth-limited, otherwise in
// movetime/10 ms (or 3s with the "slow" arg), or immediately on stop
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-ga-'));
const script = path.join(dir, 'fake.mjs');
const log = path.join(dir, 'log.txt');
fs.writeFileSync(
  script,
  `import fs from 'node:fs';
import readline from 'node:readline';
const out = (s) => process.stdout.write(s + '\\n');
let plies = 0;
let timer = null;
const finish = () => {
  clearTimeout(timer);
  timer = null;
  const white = plies % 2 === 0;
  const cp = plies >= 5 ? -500 : 20;
  // η μηχανή δίνει το σκορ από την πλευρά που παίζει
  const s = white ? cp : -cp;
  out('info depth 12 multipv 1 score cp ' + s + ' pv a1a1');
  out('info depth 12 multipv 2 score cp ' + (s - 300) + ' pv a1a1');
  out('bestmove a1a1');
};
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  fs.appendFileSync(${JSON.stringify(log)}, l + '\\n');
  if (l === 'uci') out('id name Fake\\noption name MultiPV type spin default 1 min 1 max 500\\noption name Threads type spin default 1 min 1 max 512\\noption name Hash type spin default 16 min 1 max 33554432\\nuciok');
  else if (l === 'isready') out('readyok');
  else if (l.startsWith('position')) plies = l.includes(' moves ') ? l.split(' moves ')[1].trim().split(/\\s+/).length : 0;
  else if (l.startsWith('go')) timer = setTimeout(finish, process.argv.includes('slow') ? 3000 : l.includes(' depth ') ? 20 : Math.min(3000, Number(/movetime (\\d+)/.exec(l)?.[1] ?? 100) / 10));
  else if (l === 'stop') { if (timer) finish(); }
  else if (l === 'quit') process.exit(0);
});
`,
);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5'];
const manager = (extra: { slow?: boolean; leela?: boolean } = {}) =>
  new AnalysisManager(() => [{ id: 'fake', name: 'Fake', path: process.execPath, args: extra.slow ? [script, 'slow'] : [script], options: { Threads: 8, Hash: 512 }, ...(extra.leela ? { leela: true } : {}) }]);
const SCAN = 'go movetime 200 depth 14 nodes 90000';
const DEEP = 'go movetime 600 depth 19 nodes 600000';
const goLines = () => fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('go'));
const until = async (f: () => boolean, ms = 5000) => {
  const t = Date.now();
  while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 20));
};

describe('planGameAnalysis', () => {
  it('από το τέλος προς την αρχή, χωρίς θεωρία και τέλος παρτίδας, 2 γραμμές για την πλευρά που αναλύεται', () => {
    const scholar = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];
    const p = planGameAnalysis(START_FEN, scholar, 'white', 2);
    expect(p.fens).toHaveLength(8);
    expect(p.terminal[7]).toBe('mate');
    expect(p.order).toEqual([6, 5, 4, 3, 2]);
    expect(p.multipv).toEqual([2, 1, 2, 1, 2, 1, 2, 1]);
    expect(planGameAnalysis(START_FEN, scholar, 'both', 0).multipv.every((m) => m === 2)).toBe(true);
  });

  it('μοναδική νόμιμη κίνηση: χωρίς αναζήτηση', () => {
    const p = planGameAnalysis('R6k/7p/8/8/8/8/8/K7 b - - 0 1', ['h8g7', 'a8a7'], 'both', 0);
    expect(p.forced[0]).toEqual({ uci: 'h8g7', san: 'Kg7' });
    expect(p.order).toEqual([2, 1]);
  });

  it('άκυρες κινήσεις: σφάλμα 400', () => {
    expect(() => planGameAnalysis(START_FEN, ['e2e5'], 'both', 0)).toThrow(/Μη νόμιμη κίνηση στην ημικίνηση 1/);
    expect(() => planGameAnalysis(START_FEN, [], 'both', 0)).toThrow();
  });
});

describe('analyzeGame', () => {
  it('πέρασμα 1 από το τέλος με ιστορικό, πέρασμα 2 στις κρίσιμες θέσεις βαθύτερα (1 μηχανή)', async () => {
    fs.writeFileSync(log, '');
    const am = manager();
    const events: Array<{ status: string; updated: number }> = [];
    am.onJob = (j, u) => events.push({ status: j.status, updated: u.length });
    const job = am.analyzeGame('fake', { startFen: START_FEN, moves: MOVES, preset: 'fast', sides: 'both', bookPlies: 0, deep: true, workers: 1 });
    await until(() => job.status !== 'running');
    expect(job.status).toBe('done');
    expect(job.pass).toBe(2);
    expect(job.total).toBe(11);
    expect(job.done).toBe(11);
    expect(job.evals.every(Boolean)).toBe(true);
    expect(job.evals[5]?.cp).toBe(-500);
    expect(job.evals[4]?.cp).toBe(20);
    expect(job.evals[4]?.second?.cp).toBe(-280);
    expect(job.evals[5]?.deep).toBe(true);
    expect(job.evals[4]?.deep).toBe(true);
    expect(job.evals[6]?.deep).toBeUndefined();
    const lines = fs.readFileSync(log, 'utf8').split('\n');
    const gos = lines.filter((l) => l.startsWith('go'));
    expect(gos).toEqual([...Array(9).fill(SCAN), DEEP, DEEP]);
    const positions = lines.filter((l) => l.startsWith('position'));
    expect(positions[0]).toBe(`position fen ${START_FEN} moves ${MOVES.join(' ')}`);
    expect(positions[8]).toBe(`position fen ${START_FEN}`);
    expect(positions[9]).toBe(`position fen ${START_FEN} moves ${MOVES.slice(0, 5).join(' ')}`);
    expect(lines).toContain('setoption name MultiPV value 2');
    // 1 thread and small Hash per engine, overriding user settings
    expect(lines.filter((l) => l.startsWith('setoption name Threads'))).toEqual(['setoption name Threads value 1']);
    expect(lines.filter((l) => l.startsWith('setoption name Hash'))).toEqual(['setoption name Hash value 64']);
    expect(events.at(-1)?.status).toBe('done');
    await until(() => fs.readFileSync(log, 'utf8').includes('quit'));
    am.closeAll();
  });

  it('3 μηχανές παράλληλα: κάθε θέση μία φορά, ίδιο αποτέλεσμα με τη 1 μηχανή', async () => {
    fs.writeFileSync(log, '');
    const am = manager();
    const job = am.analyzeGame('fake', { startFen: START_FEN, moves: MOVES, preset: 'fast', sides: 'both', bookPlies: 0, deep: true, workers: 3 });
    await until(() => job.status !== 'running', 15_000);
    expect(job.status).toBe('done');
    expect(job.done).toBe(11);
    expect(job.evals.map((e) => e?.cp)).toEqual([20, 20, 20, 20, 20, -500, -500, -500, -500]);
    expect(goLines().filter((l) => l === SCAN)).toHaveLength(9);
    expect(goLines().filter((l) => l === DEEP)).toHaveLength(2);
    const positions = fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('position'));
    expect(new Set(positions.slice(0, 9)).size).toBe(9);
    await until(() => fs.readFileSync(log, 'utf8').split('\n').filter((l) => l === 'quit').length === 3);
    expect(fs.readFileSync(log, 'utf8').split('\n').filter((l) => l === 'uci')).toHaveLength(3);
  }, 20_000);

  it('Lc0 / Maia: μία μηχανή με σταθερό χρόνο (×2,5 στο πέρασμα 2), χωρίς αλλαγή σε Threads / Hash', async () => {
    fs.writeFileSync(log, '');
    const am = manager({ leela: true });
    const job = am.analyzeGame('fake', { startFen: START_FEN, moves: MOVES, preset: 'fast', sides: 'both', bookPlies: 0, deep: true, workers: 3 });
    await until(() => job.status !== 'running');
    expect(job.status).toBe('done');
    expect(goLines()).toEqual([...Array(9).fill('go movetime 250'), 'go movetime 625', 'go movetime 625']);
    expect(fs.readFileSync(log, 'utf8')).toContain('setoption name Threads value 8');
    await until(() => fs.readFileSync(log, 'utf8').includes('quit'));
  });

  it('διακοπή: αμέσως «cancelled», stop και quit σε όλες τις μηχανές', async () => {
    fs.writeFileSync(log, '');
    const am = manager({ slow: true });
    const statuses: string[] = [];
    am.onJob = (j) => statuses.push(j.status);
    // the mock engine responds in 3s; abort does not wait
    const job: GameAnalysisJob = am.analyzeGame('fake', { startFen: START_FEN, moves: MOVES, preset: 'fast', sides: 'both', bookPlies: 0, deep: true, workers: 3 });
    await until(() => goLines().length === 3, 15_000);
    const t = Date.now();
    am.cancelJob(job.id);
    expect(job.status).toBe('cancelled');
    expect(statuses).toContain('cancelled');
    await until(() => fs.readFileSync(log, 'utf8').split('\n').filter((l) => l === 'quit').length === 3);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(fs.readFileSync(log, 'utf8').split('\n').filter((l) => l === 'stop').length).toBeGreaterThanOrEqual(3);
    await new Promise((r) => setTimeout(r, 50));
    expect(job.status).toBe('cancelled');
    expect(job.done).toBe(0);
  }, 20_000);

  it('θεωρία: οι θέσεις πριν από το τέλος της παίρνουν την αξιολόγηση του τέλους της', async () => {
    fs.writeFileSync(log, '');
    const am = manager();
    const job = am.analyzeGame('fake', { startFen: START_FEN, moves: MOVES, preset: 'fast', sides: 'both', bookPlies: 3, deep: false });
    await until(() => job.status !== 'running');
    expect(job.total).toBe(6);
    expect(job.evals[0]?.src).toBe('book');
    expect(job.evals[2]?.cp).toBe(job.evals[3]?.cp);
    expect(job.evals[3]?.src).toBeUndefined();
    expect(fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('go'))).toHaveLength(6);
    await until(() => fs.readFileSync(log, 'utf8').includes('quit'));
  });
});
