/** Λεξικό ονομάτων της «Κεφαλίδας» στον server: κωδικοποιήσεις του αρχείου, κατάσταση, και ευρετήριο από τη μνήμη. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { decodeText, matchNames, namesIndex, namesStatus, splitPairs } from '../src/server/names.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-names-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('Λεξικό ονομάτων (server)', () => {
  it('UTF-8 με και χωρίς BOM, UTF-16 με BOM, αλλιώς Windows-1252', () => {
    expect(decodeText(Buffer.from('﻿Capablanca, José Raúl', 'utf8'))).toBe('Capablanca, José Raúl');
    expect(decodeText(Buffer.from('Réti, Richard', 'utf8'))).toBe('Réti, Richard');
    expect(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Réti, Richard', 'utf16le')]))).toBe('Réti, Richard');
    expect(decodeText(Buffer.from([0x52, 0xe9, 0x74, 0x69]))).toBe('Réti');
  });

  it('κατάσταση, αντιστοιχίες, και ξανά ανάγνωση μόνο όταν αλλάξει το αρχείο', () => {
    const file = path.join(dir, 'players.txt');
    fs.writeFileSync(file, '﻿Euwe, Max\r\nKeres, Paul\r\nKeres, Paul\r\n');
    // (χωρίς ρύθμιση: το ενσωματωμένο λεξικό από το Wikidata)
    expect(namesStatus('')).toMatchObject({ configured: true, builtIn: true, name: 'Wikidata' });
    expect(namesStatus('').players).toBeGreaterThan(20000);
    expect(namesStatus(file)).toEqual({ configured: true, name: 'players.txt', players: 2 });
    expect(namesIndex(file)).toBe(namesIndex(file));
    expect(matchNames(file, ['Kcres, Paul']).map((m) => m.best)).toEqual(['Keres, Paul']);
    fs.writeFileSync(file, 'Euwe, Max\nKeres, Paul\nTal, Mikhail\n');
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(namesStatus(file).players).toBe(3);
    expect(namesStatus(path.join(dir, 'missing.txt'))).toMatchObject({ configured: true, name: 'missing.txt', error: expect.any(String) });
    expect(matchNames('', ['Euwe, M.', 'Schlechter'])).toMatchObject([
      { best: 'Euwe, Max', auto: true },
      { best: 'Schlechter, Carl', auto: true },
    ]);
    expect(splitPairs('', ['Rubinstein Spielrnann'])[0]).toMatchObject({ white: { query: 'Rubinstein' }, black: { query: 'Spielmann' } });
  });
});
