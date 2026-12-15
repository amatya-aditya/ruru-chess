/**
 * UCI engine hardening: crash on "uci" or "go" -> immediate reject (no 10-30s wait or hanging
 * Promise), Stockfish build detection from "compiler", search check in probeEngine, and on failure no
 * changes to settings or the install folder. Local only (mock Node.js engine), no network.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { UciEngine, buildLabel } from '../src/server/engine.ts';
import { addEngine, probeEngine } from '../src/server/analysis.ts';
import { installEngineFolder } from '../src/server/downloads.ts';
import type { EngineConfig, Library } from '../src/server/library.ts';
import { fakeEngineScript, type FakeMode } from './fakeUci.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const script = fakeEngineScript();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-probe-'));
afterAll(() => {
  fs.rmSync(path.dirname(script), { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});

const fake = (mode: FakeMode) => new UciEngine(process.execPath, [script, mode]);
/** file that exists but is not executable (on Windows a ".exe" with plain text, elsewhere lacking execute permission) */
const notAnEngine = (name: string) => {
  const p = path.join(dir, name, process.platform === 'win32' ? 'stockfish.exe' : 'stockfish');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'not an engine');
  return p;
};
const since = (t: number) => performance.now() - t;
const fakeLib = (engines: EngineConfig[], defaultEngine: string | null) => {
  const settings = { engines, defaultEngine };
  const saveSettings = vi.fn((patch: Partial<typeof settings>) => Object.assign(settings, patch));
  return { lib: { settings, saveSettings } as unknown as Library, settings, saveSettings };
};

describe('buildLabel (εντολή «compiler» του Stockfish)', () => {
  const lines = (settings: string, arch = 'x86-64') => ['Compiled by : g++', `Compilation architecture   : ${arch}`, `Compilation settings       : ${settings}`];
  it('σύντομη ετικέτα από τη γραμμή «Compilation settings»', () => {
    expect(buildLabel(lines('64bit BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT', 'x86-64-bmi2'))).toBe('BMI2 / AVX2');
    expect(buildLabel(lines('64bit AVX2 SSE41 SSSE3 SSE2 POPCNT', 'x86-64-avx2'))).toBe('AVX2');
    expect(buildLabel(lines('64bit AVX512 BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT'))).toBe('AVX-512');
    expect(buildLabel(lines('64bit VNNI AVX512 BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT'))).toBe('AVX-512 VNNI');
    expect(buildLabel(lines('64bit VNNI BMI2 AVX2 SSE41 SSSE3 SSE2 POPCNT'))).toBe('AVX-VNNI');
    expect(buildLabel(lines('64bit SSE41 SSSE3 SSE2 POPCNT'))).toBe('SSE4.1');
    expect(buildLabel(lines('64bit SSE2'))).toBe('SSE2');
    expect(buildLabel(lines('64bit NEON_DOTPROD POPCNT', 'apple-silicon'))).toBe('NEON DotProd');
    expect(buildLabel(lines('64bit NEON POPCNT', 'armv8'))).toBe('NEON');
  });
  it('χωρίς γνωστές εντολές: η αρχιτεκτονική, αλλιώς undefined', () => {
    expect(buildLabel(lines('64bit', 'riscv64'))).toBe('riscv64');
    expect(buildLabel(lines('64bit', '(undefined architecture)'))).toBeUndefined();
    expect(buildLabel(["Unknown command: 'compiler'."])).toBeUndefined();
    expect(buildLabel([])).toBeUndefined();
  });
});

describe('UciEngine: κρασάρισμα → άμεσο reject', () => {
  it('κρασάρει στο «uci»: reject σε <3″ με τον κωδικό και το stderr', async () => {
    const t = performance.now();
    await expect(fake('crash-uci').start()).rejects.toThrow(/σταμάτησε απρόσμενα \(κωδικός 3\): CRITICAL ERROR: boom/);
    expect(since(t)).toBeLessThan(3000);
  });

  it('αρχείο που δεν είναι πρόγραμμα: reject σε <3″ («δεν ξεκίνησε»)', async () => {
    const t = performance.now();
    await expect(new UciEngine(notAnEngine('bad-exe')).start()).rejects.toThrow(/δεν ξεκίνησε/);
    expect(since(t)).toBeLessThan(3000);
  });

  it('κρασάρει στο «go»: η analyse απορρίπτεται αμέσως (όχι κρέμασμα) και οι επόμενες κλήσεις επίσης', async () => {
    const e = fake('crash-go');
    await e.start();
    const t = performance.now();
    await expect(e.analyse(START, { nodes: 1 }, 1, () => {})).rejects.toThrow(/σταμάτησε απρόσμενα \(κωδικός 1\)/);
    expect(since(t)).toBeLessThan(3000);
    expect(e.exited).toBe(true);
    const t2 = performance.now();
    await expect(e.analyse(START, { nodes: 1 }, 1, () => {})).rejects.toThrow(/σταμάτησε απρόσμενα/);
    await expect(e.ready()).rejects.toThrow(/σταμάτησε απρόσμενα/);
    await e.quit();
    expect(since(t2)).toBeLessThan(100);
  });

  it('quit() όσο τρέχει άπειρη ανάλυση: η analyse απορρίπτεται («έκλεισε») και το quit τελειώνει', async () => {
    const e = fake('hang-go');
    await e.start();
    const run = e.analyse(START, { infinite: true }, 1, () => {});
    await new Promise((r) => setTimeout(r, 50));
    await e.quit();
    await expect(run).rejects.toThrow(/έκλεισε/);
    expect(e.exited).toBe(true);
  });

  it('η κανονική μηχανή δουλεύει όπως πριν (analyse → bestmove)', async () => {
    const e = fake('good');
    await e.start();
    const u = await e.analyse(START, { nodes: 1 }, 1, () => {});
    expect(u.bestmove).toBe('e2e4');
    expect(u.lines[0].san).toEqual(['e4']);
    await e.quit();
  });
});

describe('build και έλεγχος αναζήτησης (probeEngine)', () => {
  it('Stockfish: το build από το «compiler», χωρίς να αλλάξει το όνομα', async () => {
    const idn = await probeEngine(process.execPath, [script, 'good'], { search: true });
    expect(idn.name).toBe('FakeFish 19');
    expect(idn.build).toBe('BMI2 / AVX2');
  });

  it('μηχανή που αγνοεί το «compiler»: build undefined χωρίς καθυστέρηση', async () => {
    const e = fake('no-compiler');
    await e.start();
    const t = performance.now();
    expect(await e.buildInfo()).toBeUndefined();
    expect(since(t)).toBeLessThan(500);
    await e.quit();
    const idn = await probeEngine(process.execPath, [script, 'no-compiler'], { search: true });
    expect(idn.name).toBe('FakeFish 19');
    expect(idn.build).toBeUndefined();
  });

  it('κρασάρει στο «go»: το probe με έλεγχο αναζήτησης αποτυγχάνει αμέσως (χωρίς έλεγχο περνά)', async () => {
    const t = performance.now();
    await expect(probeEngine(process.execPath, [script, 'crash-go'], { search: true })).rejects.toThrow(/σταμάτησε απρόσμενα/);
    expect(since(t)).toBeLessThan(3000);
    // without `search` (e.g. option list in Settings) no search is run
    expect((await probeEngine(process.execPath, [script, 'crash-go'])).name).toBe('FakeFish 19');
  });

  it('άκυρη κίνηση στον έλεγχο: σφάλμα', async () => {
    await expect(probeEngine(process.execPath, [script, 'bad-move'], { search: true })).rejects.toThrow(/άκυρη κίνηση/);
  });
});

describe('αποτυχημένος έλεγχος: η προηγούμενη μηχανή μένει ανέγγιχτη', () => {
  const prev: EngineConfig = { id: 'stockfish', name: 'Stockfish 18', path: path.join(dir, 'sf_18', 'stockfish.exe'), options: { Threads: 4, Hash: 256 }, build: 'BMI2 / AVX2' };

  it('addEngine: καμία εγγραφή στις ρυθμίσεις', async () => {
    const { lib, settings, saveSettings } = fakeLib([prev], 'stockfish');
    await expect(addEngine(lib, notAnEngine('add'), { id: 'stockfish', makeDefault: true })).rejects.toThrow(/δεν ξεκίνησε/);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(settings.engines).toEqual([prev]);
    expect(settings.defaultEngine).toBe('stockfish');
  });

  it('installEngineFolder: ο φάκελος της έκδοσης και οι ρυθμίσεις δεν αλλάζουν', async () => {
    const target = path.join(dir, 'engines', 'Stockfish', 'sf_19');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'keep.txt'), 'old');
    const { lib, settings, saveSettings } = fakeLib([prev], 'stockfish');
    await expect(installEngineFolder(lib, notAnEngine('_tmp'), target, { id: 'stockfish', makeDefault: true })).rejects.toThrow(/δεν ξεκίνησε/);
    expect(fs.readdirSync(target)).toEqual(['keep.txt']);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(settings.engines).toEqual([prev]);
  });
});
