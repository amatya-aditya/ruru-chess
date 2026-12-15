/**
 * Engine installation from staging folder (installEngineFolder): validation runs before touching the release
 * folder or settings. The folder "executable" is mapped here to a mock Node.js engine (its mode taken
 * from the folder name), so a real UCI process runs without network or an actual Stockfish binary.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { installEngineFolder } from '../src/server/downloads.ts';
import type { EngineConfig, Library } from '../src/server/library.ts';
import { fakeEngineScript } from './fakeUci.ts';

const fake = vi.hoisted(() => ({ script: '' }));
vi.mock('../src/server/analysis.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/server/analysis.ts')>();
  const { basename, dirname } = await import('node:path');
  return {
    ...real,
    probeEngine: (exe: string, _args: string[] = [], opts: { search?: boolean } = {}) => real.probeEngine(process.execPath, [fake.script, basename(dirname(exe))], opts),
  };
});

fake.script = fakeEngineScript();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-install-'));
afterAll(() => {
  fs.rmSync(path.dirname(fake.script), { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});

/** the "extracted" folder: executable + license, with the mock engine mode as the folder name */
const extracted = (mode: string) => {
  const d = path.join(dir, '_tmp', mode);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'stockfish.exe'), 'binary');
  fs.writeFileSync(path.join(d, 'Copying.txt'), 'GPL');
  return path.join(d, 'stockfish.exe');
};
const setup = () => {
  const target = path.join(dir, 'engines', 'Stockfish', 'sf_19');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'keep.txt'), 'old');
  const prev: EngineConfig = { id: 'stockfish', name: 'Stockfish 18', path: path.join(dir, 'engines', 'Stockfish', 'sf_18', 'stockfish.exe'), options: { Threads: 4, Hash: 256 } };
  const other: EngineConfig = { id: 'sf11', name: 'Stockfish 11', path: 'C:/sf11.exe', options: {} };
  const settings = { engines: [other, prev], defaultEngine: 'sf11' as string | null };
  const saveSettings = vi.fn((patch: Partial<typeof settings>) => Object.assign(settings, patch));
  return { target, prev, other, settings, saveSettings, lib: { settings, saveSettings } as unknown as Library };
};

describe('installEngineFolder', () => {
  it('κρασάρει στον έλεγχο (go): ο φάκελος της έκδοσης και οι ρυθμίσεις μένουν όπως ήταν', async () => {
    const { target, prev, other, settings, saveSettings, lib } = setup();
    await expect(installEngineFolder(lib, extracted('crash-go'), target, { id: 'stockfish', makeDefault: true })).rejects.toThrow(/σταμάτησε απρόσμενα/);
    expect(fs.readdirSync(target)).toEqual(['keep.txt']);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(settings.engines).toEqual([other, prev]);
    expect(settings.defaultEngine).toBe('sf11');
  });

  it('περνά τον έλεγχο: αντιγραφή στον φάκελο της έκδοσης και καταχώριση με το build', async () => {
    const { target, other, settings, saveSettings, lib } = setup();
    const engine = await installEngineFolder(lib, extracted('good'), target, { id: 'stockfish', makeDefault: true });
    expect(fs.readdirSync(target).sort()).toEqual(['Copying.txt', 'stockfish.exe']);
    expect(engine).toMatchObject({ id: 'stockfish', name: 'FakeFish 19', path: path.join(target, 'stockfish.exe'), build: 'BMI2 / AVX2' });
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(settings.engines).toEqual([other, engine]);
    expect(settings.defaultEngine).toBe('stockfish');
  });
});
