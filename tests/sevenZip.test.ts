/**
 * 7za from 7zip-bin (.7z / .zip / .gz archives during import, Lc0, scan pack): exists, and on Linux /
 * macOS has execute permission (ships as 0644 in the npm package; sevenZipPath fixes it).
 */
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { sevenZipPath } from '../src/server/db/importer.ts';

it('sevenZipPath: υπαρκτό αρχείο, εκτελέσιμο εκτός Windows', () => {
  const p = sevenZipPath();
  expect(fs.statSync(p).isFile()).toBe(true);
  if (process.platform !== 'win32') expect(() => fs.accessSync(p, fs.constants.X_OK)).not.toThrow();
});
