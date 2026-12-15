/**
 * The "Header" player-name dictionary: "Surname, Given name" per line, read once (again only when it changes)
 * and its index (nameMatch.ts) stays in memory. Without a `namesPath` setting, the built-in one
 * (src/data/players.txt: Wikidata's chess players, CC0, from scripts/players-from-wikidata.ts); with the setting, a
 * text file of the user's, which stays where it is (the app does not copy it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNameIndex, matchName, splitPair, type NameIndex, type NameMatch } from '../core/nameMatch.ts';

/** the built-in dictionary */
export const BUILTIN_NAMES = fileURLToPath(new URL('../data/players.txt', import.meta.url));

/** The dictionary file for the `namesPath` setting (empty: the built-in one). */
export function namesFile(setting: string): string {
  return setting || BUILTIN_NAMES;
}

/** the largest dictionary file that is read */
const MAX_NAMES_FILE = 64 * 1024 * 1024;

/** Text from bytes: UTF-8 (with or without BOM), UTF-16 with BOM, otherwise Windows-1252. */
export function decodeText(buf: Buffer): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString('utf16le');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export interface NamesStatus {
  configured: boolean;
  /** the built-in dictionary (no setting) */
  builtIn?: boolean;
  /** the file name */
  name?: string;
  /** how many players */
  players?: number;
  error?: string;
}

let cache: { file: string; mtime: number; size: number; index: NameIndex } | null = null;

/** The index of file `file` (from memory, if the file has not changed); an error if it cannot be read. */
export function namesIndex(file: string): NameIndex {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new Error('Δεν είναι αρχείο');
  if (st.size > MAX_NAMES_FILE) throw new Error(`Το αρχείο είναι πολύ μεγάλο (το όριο είναι ${MAX_NAMES_FILE / 1024 / 1024} MB)`);
  if (cache && cache.file === file && cache.mtime === st.mtimeMs && cache.size === st.size) return cache.index;
  cache = null;
  const index = buildNameIndex(decodeText(fs.readFileSync(file)).split(/\r?\n/));
  cache = { file, mtime: st.mtimeMs, size: st.size, index };
  return index;
}

/**
 * The status of the dictionary of setting `setting` (empty: the built-in one), and loads it, so that it is ready for the
 * first match.
 */
export function namesStatus(setting: string): NamesStatus {
  const file = namesFile(setting);
  const which = setting ? { configured: true, name: path.basename(file) } : { configured: true, builtIn: true, name: 'Wikidata' };
  try {
    return { ...which, players: namesIndex(file).size };
  } catch (e) {
    return { ...which, error: (e as Error).message };
  }
}

/** The names in the dictionary of setting `setting` (empty: the built-in one). */
export function matchNames(setting: string, names: readonly string[]): NameMatch[] {
  const index = namesIndex(namesFile(setting));
  return names.map((n) => matchName(index, n));
}

/** Lines with two players without a separator (nameMatch.ts: `splitPair`), with the dictionary of setting `setting`. */
export function splitPairs(setting: string, lines: readonly string[]): ReturnType<typeof splitPair>[] {
  if (!lines.length) return [];
  const index = namesIndex(namesFile(setting));
  return lines.map((l) => splitPair(index, l));
}
