/**
 * Mock UCI engine for tests (Node.js, offline): `node fake.mjs <mode>`.
 * good: responds to everything including "compiler" like Stockfish (BMI2 / AVX2); no-compiler: ignores "compiler";
 * crash-uci: crashes on "uci" (exit code 3, message on stderr); crash-go: crashes on "go" (exit code 1);
 * hang-go: never responds to "go"; bad-move: outputs an illegal move.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type FakeMode = 'good' | 'no-compiler' | 'crash-uci' | 'crash-go' | 'hang-go' | 'bad-move';

const SOURCE = `import readline from 'node:readline';
const mode = process.argv[2];
const out = (s) => process.stdout.write(s + '\\n');
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  if (l === 'uci') {
    if (mode === 'crash-uci') {
      process.stderr.write('CRITICAL ERROR: boom\\n');
      process.exit(3);
    }
    out('id name FakeFish 19\\nid author test\\noption name Threads type spin default 1 min 1 max 1024\\noption name Hash type spin default 16 min 1 max 33554432\\nuciok');
  } else if (l === 'isready') out('readyok');
  else if (l === 'compiler') {
    if (mode === 'no-compiler') out("Unknown command: 'compiler'.");
    else out('Compiled by                : g++ (GNUC) 15.2.0 on MinGW64\\nCompilation architecture   : x86-64-bmi2\\nCompilation settings       : 64bit BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT\\nCompiler __VERSION__ macro : 15.2.0\\n');
  } else if (l.startsWith('go')) {
    if (mode === 'crash-go') process.exit(1);
    if (mode === 'hang-go') return;
    out('info depth 1 seldepth 1 multipv 1 score cp 20 nodes 1 nps 1 time 0 pv e2e4');
    out(mode === 'bad-move' ? 'bestmove e2e5' : 'bestmove e2e4');
  } else if (l === 'stop') out('bestmove e2e4');
  else if (l === 'quit') process.exit(0);
});
`;

/** Writes the mock engine script to a new temp directory (cleaned up by the test) and returns its path. */
export function fakeEngineScript(): string {
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-fake-uci-')), 'fake.mjs');
  fs.writeFileSync(script, SOURCE);
  return script;
}
