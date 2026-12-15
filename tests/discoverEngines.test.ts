/**
 * Discovery of engines already on the machine (discoverEngines) in mock folders: Windows .exe only, Linux /
 * macOS executables excluding text / scripts / archives, max depth 2, each file once, symlinks (where allowed).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { discoverEngines } from '../src/server/engine.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-discover-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const put = (rel: string, mode = 0o755) => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'x', { mode });
  return p;
};

/** on Windows, file symlinks require privileges (Developer Mode / administrator) */
const canSymlink = (() => {
  try {
    const t = put('probe/target');
    fs.symlinkSync(t, path.join(dir, 'probe', 'link'));
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(path.join(dir, 'probe'), { recursive: true, force: true });
  }
})();

const root = path.join(dir, 'root');
const engines = put('root/stockfish-ubuntu-x86-64-avx2');
const lc0 = put('root/lc0');
const nested = put('root/a/b/komodo-14');
put('root/a/b/c/berserk-13'); // depth 3: beyond the limit
for (const doc of ['stockfish.1', 'stockfish-notes.md', 'stockfish.tar', 'stockfish-ubuntu.tar.gz', 'stockfish.nnue', 'lc0.json', 'lc0-readme.txt', 'stockfish.exe.zip']) put(`root/${doc}`, 0o644);
put('root/notanengine', 0o755);
const winExe = put('root/win/stockfish_x64_bmi2.exe');
const sorted = (a: string[]) => [...a].sort();

describe('discoverEngines', () => {
  it('Linux / macOS: εκτελέσιμα με γνωστό όνομα, χωρίς κείμενα / manpage / αρχειοθήκες / δεδομένα, βάθος ως 2', () => {
    // .exe is not an executable on Linux / macOS
    expect(sorted(discoverEngines('linux', [root]))).toEqual(sorted([engines, lc0, nested]));
    expect(sorted(discoverEngines('darwin', [root]))).toEqual(sorted([engines, lc0, nested]));
  });

  it('Windows: μόνο .exe με γνωστό όνομα', () => {
    expect(discoverEngines('win32', [root])).toEqual([winExe]);
  });

  it('ένα αρχείο μία φορά (ίδιος φάκελος δύο φορές), και φάκελοι που λείπουν δεν πειράζουν', () => {
    expect(sorted(discoverEngines('linux', [root, root, path.join(dir, 'missing')]))).toEqual(sorted([engines, lc0, nested]));
  });

  it.runIf(process.platform !== 'win32')('προσπερνά αρχεία χωρίς δικαίωμα εκτέλεσης', () => {
    const d = path.join(dir, 'noexec');
    const p = put('noexec/stockfish', 0o644);
    expect(discoverEngines('linux', [d])).not.toContain(p);
  });

  it.runIf(canSymlink)('ακολουθεί συνδέσμους (Homebrew) χωρίς διπλά, και προσπερνά σπασμένους', () => {
    const brew = path.join(dir, 'brew', 'bin');
    fs.mkdirSync(brew, { recursive: true });
    fs.symlinkSync(engines, path.join(brew, 'stockfish'));
    fs.symlinkSync(path.join(dir, 'nowhere', 'lc0'), path.join(brew, 'lc0'));
    expect(discoverEngines('darwin', [brew])).toEqual([path.join(brew, 'stockfish')]);
    // symlink points to an already discovered file: do not include twice
    expect(sorted(discoverEngines('linux', [root, brew]))).toEqual(sorted([engines, lc0, nested]));
  });
});
