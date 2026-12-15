/**
 * Ruru game database (single SQLite .skdb file).
 *
 * games  - headers (small rows, fast scanning/filtering)
 * moves  - moves (16-bit tokens) and comments per game
 * players / events / sites / annotators - name dictionaries with lookup keys
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RESULT_TEXT, formatPgnDate, nameWords, parseElo, parsePgnDate, parseResult, searchKey } from '../text.ts';
import { packJson, unpackJson } from './pack.ts';
import { SPEED_ALL, eventNameSpeed, eventSpeed, nameDecides } from './speed.ts';
import { START_FEN } from '../../core/chess.ts';
import { GF_COMMENTS, GF_NAGS, GF_SHAPES, GF_VARIATIONS, decodeGame, encodeGame } from '../../core/codec.ts';
import { medalsOfFlags, medalsToText, textToMedals } from '../../core/medals.ts';

export const GF_DELETED = 0x100;
export const GF_MARKED = 0x200;

/**
 * Schema by format. Format 1: tags as JSON (+ deflate) in the `tags` column. Format 2: tag
 * dictionary (`tagkeys`, `tagvals`) and numeric pairs in `tagdata`; `tags` is omitted so
 * versions up to 2.2.0 (which do not check format) fail loudly instead of misreading it.
 */
function schema(format: number): string {
  return `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sites(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS annotators(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS games(
  id INTEGER PRIMARY KEY,
  white INTEGER NOT NULL, black INTEGER NOT NULL,
  welo INTEGER NOT NULL DEFAULT 0, belo INTEGER NOT NULL DEFAULT 0,
  event INTEGER NOT NULL, site INTEGER NOT NULL,
  date INTEGER NOT NULL DEFAULT 0, round TEXT NOT NULL DEFAULT '',
  result INTEGER NOT NULL DEFAULT 0, eco TEXT NOT NULL DEFAULT '',
  plies INTEGER NOT NULL DEFAULT 0, annotator INTEGER NOT NULL DEFAULT 0,
  flags INTEGER NOT NULL DEFAULT 0, fen TEXT, ${format >= 2 ? 'tagdata BLOB' : 'tags TEXT'}
);
CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY, data BLOB NOT NULL, comments TEXT);
${
  format >= 2
    ? `CREATE TABLE IF NOT EXISTS tagkeys(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, inline INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tagvals(id INTEGER PRIMARY KEY, value TEXT NOT NULL UNIQUE);`
    : ''
}
`;
}

export const INDEXES = `
CREATE INDEX IF NOT EXISTS players_key ON players(key);
CREATE INDEX IF NOT EXISTS events_key ON events(key);
CREATE INDEX IF NOT EXISTS sites_key ON sites(key);
CREATE INDEX IF NOT EXISTS annotators_key ON annotators(key);
CREATE INDEX IF NOT EXISTS games_white ON games(white);
CREATE INDEX IF NOT EXISTS games_black ON games(black);
CREATE INDEX IF NOT EXISTS games_event ON games(event);
CREATE INDEX IF NOT EXISTS games_date ON games(date);
CREATE INDEX IF NOT EXISTS games_eco ON games(eco);
`;

/** Tags stored in dedicated columns (all others go into tags). */
const COLUMN_TAGS = new Set(['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result', 'WhiteElo', 'BlackElo', 'ECO', 'Annotator', 'PlyCount', 'FEN', 'SetUp', 'Medals']);

export interface GameRow {
  id: number;
  white: string;
  black: string;
  welo: number;
  belo: number;
  event: string;
  site: string;
  date: number;
  round: string;
  result: number;
  eco: string;
  plies: number;
  annotator: string;
  flags: number;
}

export interface NewGame {
  headers: Record<string, string>;
  tokens: Uint16Array;
  comments: string[] | null;
  fen: string | null;
  flags: number;
  plies: number;
  /** pre-compressed comments (from import workers) */
  packedComments?: Uint8Array | null;
}

/** Tags that do not have their own dedicated column. */
export function extraTags(h: Record<string, string>): Record<string, string> | null {
  let out: Record<string, string> | null = null;
  for (const [k, v] of Object.entries(h)) {
    if (COLUMN_TAGS.has(k) || v === '' || v === undefined) continue;
    (out ??= {})[k] = v;
  }
  return out;
}

export interface StoredGame {
  row: GameRow;
  headers: Record<string, string>;
  tokens: Uint16Array;
  comments: string[] | null;
  fen: string | null;
}

export interface SearchCriteria {
  white?: string;
  black?: string;
  /** search player with either color */
  player?: string;
  /** if true, white/black also match with reversed colors */
  ignoreColors?: boolean;
  event?: string;
  site?: string;
  annotator?: string;
  yearFrom?: number;
  yearTo?: number;
  eloFrom?: number;
  eloTo?: number;
  /** minimum Elo of both / either player */
  eloBoth?: boolean;
  ecoFrom?: string;
  ecoTo?: string;
  results?: number[];
  minPlies?: number;
  maxPlies?: number;
  annotated?: boolean;
  /** medals (MEDALS bitmask): matching any one suffices */
  medals?: number;
  deleted?: boolean;
  ids?: number[];
  /** text contained in comments */
  commentText?: string;
  /** material balance at some point in the game, e.g. "KRP-KR" (move scan, not SQL) */
  material?: string;
  /** match material with reversed colors too */
  materialAnyColor?: boolean;
  /** piece maneuver, e.g. "Nd2 Nf1 Ng3" (move scan) */
  maneuver?: string;
  /** 0 white, 1 black (omitted: either) */
  maneuverSide?: number;
  /** pawn structure at some point in the game, from FEN (move scan) */
  pawns?: string;
  /** exact (both colors, default) · white · black · files (files only) */
  pawnsMode?: string;
  /** speed (SPEED_* bitmask from speed.ts): classical 1, rapid 2, blitz 4, correspondence 8; any match suffices */
  speeds?: number;
}

export type DictName = 'players' | 'events' | 'sites' | 'annotators';

const DICT_COL: Record<Exclude<DictName, 'players'>, 'event' | 'site' | 'annotator'> = {
  events: 'event',
  sites: 'site',
  annotators: 'annotator',
};

/** Version of the speeds file (<db>.speed): bumped when speed.ts rules change. */
const SPEED_FILE_VERSION = 1;

/**
 * File format version (meta "format"). Bumped when storage layout changes;
 * databases without "format" (all up to 2.2.0) are version 1. Written only to new files.
 * 2: tag dictionary (new databases only or explicit conversion via `convertToCurrentFormat`).
 */
export const DB_FORMAT = 2;

/** Stats version in meta (2: avgElo includes both colors; older databases have no `v`). */
const STATS_VERSION = 2;

/** Database from a newer Ruru version: refuse to open to avoid misreading or corrupting it. */
export class DbFormatError extends Error {}

/** Format of an open connection: 0 = new file without tables. */
function storedFormat(db: DatabaseSync): number {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get()) return 0;
  const r = db.prepare("SELECT value FROM meta WHERE key = 'format'").get() as { value: string } | undefined;
  return r ? Number(r.value) || 1 : 1;
}

function tokensToBlob(t: Uint16Array): Uint8Array {
  return new Uint8Array(t.buffer, t.byteOffset, t.byteLength);
}

function blobToTokens(b: Uint8Array): Uint16Array {
  if (b.byteOffset % 2 === 0) return new Uint16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
  return new Uint16Array(b.slice().buffer);
}

function pushVarint(out: number[], n: number): void {
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
}

/**
 * Key usage count after which we check whether its values are nearly unique (> 90% distinct,
 * e.g. GameId). Earlier than this, FIDE IDs would look unique too: at the start of any database everyone is new.
 */
const INLINE_AFTER = 2000;

/**
 * Format 2 tag dictionary (like Scid): each distinct key (tagkeys) and value (tagvals) is
 * stored once, and the game keeps varint pairs in `tagdata`: the key id and either 2·id
 * of the value or 2·length+1 followed by UTF-8 bytes (inline value). Keys with mostly unique
 * values (e.g., GameId) switch to inline values (`inline`), since the dictionary would take
 * double the space. Caches query the database on a miss (another connection may have added
 * keys/values); the dictionary never deletes entries, so ids stay valid.
 */
class TagDict {
  private keys = new Map<string, number>();
  private keyNames = new Map<number, string>();
  private inline = new Set<number>();
  private vals = new Map<string, number>();
  private texts = new Map<number, string>();
  /** uses / new values per key on this connection */
  private use = new Map<number, { n: number; fresh: number }>();
  private loaded = false;
  private pos = 0;
  private readonly prep: (sql: string) => StatementSync;

  constructor(prep: (sql: string) => StatementSync) {
    this.prep = prep;
  }

  /** After ROLLBACK: anything written in the transaction is lost, so caches are invalidated too. */
  reset(): void {
    for (const m of [this.keys, this.keyNames, this.vals, this.texts, this.use]) m.clear();
    this.inline.clear();
    this.loaded = false;
  }

  private loadKeys(): void {
    if (this.loaded) return;
    for (const r of this.prep('SELECT id, name, inline FROM tagkeys').all() as Array<{ id: number; name: string; inline: number }>) {
      this.keys.set(r.name, r.id);
      this.keyNames.set(r.id, r.name);
      if (r.inline) this.inline.add(r.id);
    }
    this.loaded = true;
  }

  private keyId(name: string): number {
    this.loadKeys();
    let id = this.keys.get(name);
    if (id === undefined) {
      const r = this.prep('SELECT id, inline FROM tagkeys WHERE name = ?').get(name) as { id: number; inline: number } | undefined;
      id = r ? r.id : Number(this.prep('INSERT INTO tagkeys(name) VALUES (?)').run(name).lastInsertRowid);
      if (r?.inline) this.inline.add(id);
      this.keys.set(name, id);
      this.keyNames.set(id, name);
    }
    return id;
  }

  private valueId(key: number, v: string): number {
    let u = this.use.get(key);
    if (!u) this.use.set(key, (u = { n: 0, fresh: 0 }));
    u.n++;
    let id = this.vals.get(v);
    if (id === undefined) {
      id = (this.prep('SELECT id FROM tagvals WHERE value = ?').get(v) as { id: number } | undefined)?.id;
      if (id === undefined) {
        id = Number(this.prep('INSERT INTO tagvals(value) VALUES (?)').run(v).lastInsertRowid);
        u.fresh++;
        // almost every value for this key is new: store inline in the game from now on
        if (u.n >= INLINE_AFTER && u.fresh * 10 > u.n * 9) {
          this.inline.add(key);
          this.prep('UPDATE tagkeys SET inline = 1 WHERE id = ?').run(key);
        }
      }
      this.vals.set(v, id);
      this.texts.set(id, v);
    }
    return id;
  }

  encode(tags: Record<string, string>): Uint8Array | null {
    const out: number[] = [];
    for (const [k, raw] of Object.entries(tags)) {
      const v = String(raw);
      const key = this.keyId(k);
      pushVarint(out, key);
      if (this.inline.has(key)) {
        const b = Buffer.from(v, 'utf8');
        pushVarint(out, b.length * 2 + 1);
        for (const x of b) out.push(x);
      } else pushVarint(out, this.valueId(key, v) * 2);
    }
    return out.length ? Uint8Array.from(out) : null;
  }

  private varint(b: Uint8Array): number {
    let n = 0;
    let mul = 1;
    for (;;) {
      if (this.pos >= b.length) throw new Error('Χαλασμένες ετικέτες');
      const x = b[this.pos++];
      n += (x & 0x7f) * mul;
      if (x < 0x80) return n;
      mul *= 0x80;
    }
  }

  private keyName(id: number): string {
    let name = this.keyNames.get(id);
    if (name === undefined) {
      name = (this.prep('SELECT name FROM tagkeys WHERE id = ?').get(id) as { name: string } | undefined)?.name;
      if (name === undefined) throw new Error('Χαλασμένες ετικέτες');
      this.keyNames.set(id, name);
    }
    return name;
  }

  private text(id: number): string {
    let v = this.texts.get(id);
    if (v === undefined) {
      v = (this.prep('SELECT value FROM tagvals WHERE id = ?').get(id) as { value: string } | undefined)?.value;
      if (v === undefined) throw new Error('Χαλασμένες ετικέτες');
      this.texts.set(id, v);
    }
    return v;
  }

  decode(b: Uint8Array): Record<string, string> {
    const h: Record<string, string> = {};
    this.pos = 0;
    while (this.pos < b.length) {
      const key = this.keyName(this.varint(b));
      const v = this.varint(b);
      if (v % 2) {
        const len = (v - 1) / 2;
        if (this.pos + len > b.length) throw new Error('Χαλασμένες ετικέτες');
        h[key] = Buffer.from(b.buffer, b.byteOffset + this.pos, len).toString('utf8');
        this.pos += len;
      } else h[key] = this.text(v / 2);
    }
    return h;
  }
}

export class GameDatabase {
  readonly file: string;
  readonly db: DatabaseSync;
  private dicts: Record<DictName, Map<string, number>> = {
    players: new Map(),
    events: new Map(),
    sites: new Map(),
    annotators: new Map(),
  };
  private dictLoaded = false;
  private stmt: Record<string, StatementSync> = {};
  private bulk = false;
  /** read-only connection: writes nothing, not even sidecar files next to the database */
  private readonly reader: boolean;
  /** file format version (1 = JSON tags, 2 = tag dictionary) */
  readonly format: number;
  /** extra tags column: `tags` (format 1) or `tagdata` (format 2) */
  private readonly tagCol: string;
  private readonly tagDict: TagDict | null;
  /**
   * Read connection while another connection imports games (step 4 of the Scid design): count
   * and max id of the database before import. New games get sequential ids, so the committed
   * count is derived from max(id), without count(*) and without reading stale meta.
   */
  growing: { count: number; maxId: number } | null = null;

  /** `format`: only for new files (e.g., 1 in tests for a 2.2.0-style database). */
  constructor(file: string, opts: { create?: boolean; reader?: boolean; format?: number } = {}) {
    if (!opts.create && !fs.existsSync(file)) throw new Error(`Δεν βρέθηκε η βάση ${file}`);
    this.file = file;
    this.reader = Boolean(opts.reader);
    this.db = new DatabaseSync(file);
    // wait instead of "database is locked" when multiple connections open together (workers)
    this.db.exec('PRAGMA busy_timeout=10000;');
    // before schema init: do not even create tables on a newer-format database
    const format = storedFormat(this.db);
    if (format > DB_FORMAT) {
      this.db.close();
      throw new DbFormatError(`Η βάση «${path.basename(file)}» είναι από νεότερη έκδοση του Ruru (μορφή ${format}). Ενημέρωσε το Ruru για να την ανοίξεις.`);
    }
    this.format = format || Math.min(DB_FORMAT, Math.max(1, opts.format ?? DB_FORMAT));
    this.tagCol = this.format >= 2 ? 'tagdata' : 'tags';
    this.tagDict = this.format >= 2 ? new TagDict((sql) => this.prep(sql)) : null;
    if (opts.reader) {
      // worker scans: read-only, skip schema init, small cache
      this.db.exec('PRAGMA query_only=1; PRAGMA cache_size=-8192; PRAGMA temp_store=MEMORY;');
      return;
    }
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-65536; PRAGMA temp_store=MEMORY;');
    // new file: create schema and "format" together so a format-2 schema never lacks "format"
    if (format === 0) this.db.exec('BEGIN');
    this.db.exec(schema(this.format));
    this.db.exec(INDEXES);
    // empty dictionary entries (id 0 = "?")
    for (const d of ['players', 'events', 'sites', 'annotators'] as DictName[]) {
      this.db.exec(`INSERT OR IGNORE INTO ${d}(id, name, key) VALUES (0, '', '')`);
    }
    if (format === 0) {
      this.setMeta('format', String(this.format));
      this.db.exec('COMMIT');
    }
  }

  /**
   * ROLLBACK of a caller-opened transaction. Anything inserted into the dictionaries (players,
   * tournaments, tags) during it is lost, so their caches must be cleared; otherwise subsequent
   * games would reference nonexistent ids.
   */
  rollback(): void {
    this.db.exec('ROLLBACK');
    for (const m of Object.values(this.dicts)) m.clear();
    this.dictLoaded = false;
    this.tagDict?.reset();
  }

  /** Extra tags → `tags`/`tagdata` column value. */
  private packTags(tags: Record<string, string> | null): Uint8Array | null {
    if (!tags) return null;
    return this.tagDict ? this.tagDict.encode(tags) : packJson(tags);
  }

  /** `tags`/`tagdata` column value → tags (throws if corrupted). */
  private unpackTags(raw: unknown): Record<string, string> | null {
    if (raw == null) return null;
    return this.tagDict ? this.tagDict.decode(raw as Uint8Array) : unpackJson<Record<string, string>>(raw);
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // already closed
    }
  }

  private prep(sql: string): StatementSync {
    let s = this.stmt[sql];
    if (!s) this.stmt[sql] = s = this.db.prepare(sql);
    return s;
  }

  /**
   * Returns URLs of online games stored in this database: each game's Site (Lichess) and Link tag (Chess.com), to skip
   * duplicates without parsing move data. Live games only: the `sites` dictionary also keeps names of deleted games.
   */
  gameUrls(): Set<string> {
    const out = new Set<string>();
    const rows = this.db.prepare(`SELECT s.name AS site, g.${this.tagCol} AS tags FROM games g LEFT JOIN sites s ON s.id = g.site WHERE (g.flags & ${GF_DELETED}) = 0`);
    for (const r of rows.iterate() as Iterable<{ site: string | null; tags: unknown }>) {
      if (r.site) out.add(r.site);
      const link = r.tags == null ? undefined : this.unpackTags(r.tags)?.Link;
      if (link) out.add(link);
    }
    return out;
  }

  getMeta(key: string): string | null {
    const r = this.prep('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? r.value : null;
  }

  setMeta(key: string, value: string): void {
    this.prep('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  private cachedCount: number | null = null;
  private dataVersion = -1;

  /**
   * Persistent connection (e.g., list worker): if another connection wrote since the last
   * check, in-memory counts are stale and must be re-read from meta.
   */
  syncCounts(): void {
    const v = (this.prep('PRAGMA data_version').get() as { data_version: number }).data_version;
    if (v === this.dataVersion) return;
    this.dataVersion = v;
    this.cachedCount = null;
    this.cachedStats = null;
    this.speedCache = null;
  }

  /** Game count (cached: count(*) is expensive on multi-million-game databases). */
  count(): number {
    if (this.growing) return this.growing.count + Math.max(0, this.maxId() - this.growing.maxId);
    if (this.cachedCount !== null) return this.cachedCount;
    const meta = this.getMeta('count');
    if (meta !== null && !this.bulk) return (this.cachedCount = Number(meta));
    const c = (this.prep('SELECT count(*) AS c FROM games').get() as { c: number }).c;
    if (!this.bulk && !this.reader) this.setMeta('count', String(c));
    return (this.cachedCount = c);
  }

  /** After writes: cached counts and statistics are no longer valid. */
  private invalidateCounts(): void {
    this.cachedCount = null;
    this.cachedStats = null;
    this.speedCache = null;
    if (!this.bulk) {
      this.prep("DELETE FROM meta WHERE key IN ('count', 'stats')").run();
      fs.rmSync(this.speedFile(), { force: true });
    }
  }

  minId(): number {
    return (this.prep('SELECT ifnull(min(id), 1) AS m FROM games').get() as { m: number }).m;
  }

  maxId(): number {
    return (this.prep('SELECT ifnull(max(id), 0) AS m FROM games').get() as { m: number }).m;
  }

  // -------------------------------------------------------------------------
  // Time control speed (classical / rapid / blitz / correspondence) per tournament

  private speedCache: { sig: string; masks: Uint8Array } | null = null;

  /** The speed sidecar file next to the database, like .pos / .tree. */
  private speedFile(): string {
    return this.file.replace(/\.(skdb|kbdb)$/i, '') + '.speed';
  }

  /**
   * Speed bitmask (SPEED_*) per tournament id: derived from its name and the tags (Mode,
   * TimeControl) of its first game. Computed once (e.g., 600k tournaments in a few seconds), kept
   * in memory and in <db>.speed, and recomputed when games or tournaments change.
   */
  eventSpeeds(): Uint8Array {
    const maxEvent = (this.prep('SELECT ifnull(max(id), 0) AS m FROM events').get() as { m: number }).m;
    const sig = `v${SPEED_FILE_VERSION}:${this.count()}:${this.maxId()}:${maxEvent}`;
    if (this.speedCache?.sig === sig) return this.speedCache.masks;
    const file = this.speedFile();
    try {
      const buf = fs.readFileSync(file);
      const nl = buf.indexOf(10);
      if (nl > 0 && buf.subarray(0, nl).toString('utf8') === sig && buf.length - nl - 1 === maxEvent + 1) {
        const masks = new Uint8Array(buf.subarray(nl + 1));
        this.speedCache = { sig, masks };
        return masks;
      }
    } catch {
      // does not exist yet
    }
    const masks = new Uint8Array(maxEvent + 1);
    // names first; read first-game tags only where the name is insufficient, ordered
    // by id (sequential disk reads, not random)
    const names = new Map<number, string>();
    for (const e of this.db.prepare('SELECT id, name FROM events').iterate() as Iterable<{ id: number; name: string }>) {
      const byName = eventNameSpeed(e.name);
      if (nameDecides(byName)) masks[e.id] = byName;
      else names.set(e.id, e.name);
    }
    const pending: Array<[game: number, event: number]> = [];
    for (const r of this.db.prepare('SELECT event, min(id) AS g FROM games GROUP BY event').iterate() as Iterable<{ event: number; g: number }>) {
      if (names.has(r.event)) pending.push([r.g, r.event]);
    }
    pending.sort((a, b) => a[0] - b[0]);
    const tagsOf = this.db.prepare(`SELECT ${this.tagCol} AS tags FROM games WHERE id = ?`);
    for (const [g, ev] of pending) {
      const raw = (tagsOf.get(g) as { tags: unknown } | undefined)?.tags;
      let tags: Record<string, string> | null = null;
      try {
        tags = this.unpackTags(raw);
      } catch {
        tags = null;
      }
      masks[ev] = eventSpeed(names.get(ev)!, tags);
    }
    this.speedCache = { sig, masks };
    if (this.reader) return masks;
    try {
      fs.writeFileSync(file, Buffer.concat([Buffer.from(sig + '\n', 'utf8'), Buffer.from(masks.buffer, masks.byteOffset, masks.byteLength)]));
    } catch {
      // e.g., read-only directory: keep in memory only
    }
    return masks;
  }

  // -------------------------------------------------------------------------
  // Bulk import

  beginBulk(): void {
    this.bulk = true;
    this.db.exec('PRAGMA synchronous=OFF;');
    this.loadDicts();
    this.db.exec('BEGIN');
  }

  commitBulk(intermediate = true): void {
    this.db.exec('COMMIT');
    if (intermediate) this.db.exec('BEGIN');
  }

  endBulk(): void {
    if (this.bulk) this.db.exec('COMMIT');
    this.bulk = false;
    this.invalidateCounts();
    this.db.exec('PRAGMA synchronous=NORMAL;');
  }

  /** Drops indexes before a large import (rebuilt in endBulk). */
  dropIndexes(): void {
    for (const name of ['games_white', 'games_black', 'games_event', 'games_date', 'games_eco']) this.db.exec(`DROP INDEX IF EXISTS ${name}`);
  }

  createIndexes(): void {
    this.db.exec(INDEXES);
  }

  private loadDicts(): void {
    if (this.dictLoaded) return;
    for (const d of Object.keys(this.dicts) as DictName[]) {
      const map = this.dicts[d];
      for (const r of this.db.prepare(`SELECT id, name FROM ${d}`).iterate() as Iterable<{ id: number; name: string }>) map.set(r.name, r.id);
    }
    this.dictLoaded = true;
  }

  private dictId(d: DictName, name: string | undefined): number {
    const n = (name ?? '').trim();
    if (!n || n === '?' || n === '-') return 0;
    this.loadDicts();
    const map = this.dicts[d];
    const id = map.get(n);
    if (id !== undefined) return id;
    const r = this.prep(`INSERT INTO ${d}(name, key) VALUES (?, ?)`).run(n, searchKey(n));
    const nid = Number(r.lastInsertRowid);
    map.set(n, nid);
    return nid;
  }

  private headerColumns(h: Record<string, string>, plies: number, flags: number, fen: string | null) {
    const tags = extraTags(h);
    return [
      this.dictId('players', h.White),
      this.dictId('players', h.Black),
      parseElo(h.WhiteElo),
      parseElo(h.BlackElo),
      this.dictId('events', h.Event),
      this.dictId('sites', h.Site),
      parsePgnDate(h.Date),
      h.Round && h.Round !== '?' && h.Round !== '-' ? h.Round : '',
      parseResult(h.Result),
      /^[A-E]\d\d/.test(h.ECO ?? '') ? h.ECO!.slice(0, 3) : '',
      plies,
      this.dictId('annotators', h.Annotator),
      // medals in bits 16-31 (from the Medals tag)
      (flags & 0xffff) + textToMedals(h.Medals) * 65536,
      fen,
      this.packTags(tags),
    ] as const;
  }

  private batchStmt(rows: number, kind: 'games' | 'moves'): StatementSync {
    const key = `batch:${kind}:${rows}`;
    let s = this.stmt[key];
    if (!s) {
      const sql =
        kind === 'games'
          ? `INSERT INTO games(id, white, black, welo, belo, event, site, date, round, result, eco, plies, annotator, flags, fen, ${this.tagCol}) VALUES ${new Array(rows).fill('(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')}`
          : `INSERT INTO moves(id, data, comments) VALUES ${new Array(rows).fill('(?,?,?)').join(',')}`;
      this.stmt[key] = s = this.db.prepare(sql);
    }
    return s;
  }

  /** Bulk import with known ids (firstId, firstId+1, ...). */
  insertBatch(games: NewGame[], firstId: number): void {
    this.invalidateCounts();
    const CHUNK = 64;
    for (let k = 0; k < games.length; k += CHUNK) {
      const part = games.slice(k, k + CHUNK);
      const gArgs: Array<number | string | Uint8Array | null> = [];
      const mArgs: Array<number | string | Uint8Array | null> = [];
      part.forEach((g, i) => {
        const id = firstId + k + i;
        gArgs.push(id, ...this.headerColumns(g.headers, g.plies, g.flags, g.fen));
        mArgs.push(id, tokensToBlob(g.tokens), g.packedComments ?? (g.comments ? packJson(g.comments) : null));
      });
      this.batchStmt(part.length, 'games').run(...gArgs);
      this.batchStmt(part.length, 'moves').run(...mArgs);
    }
  }

  insertGame(g: NewGame, id?: number): number {
    this.invalidateCounts();
    const cols = this.headerColumns(g.headers, g.plies, g.flags, g.fen);
    const r = this.prep(
      `INSERT INTO games(id, white, black, welo, belo, event, site, date, round, result, eco, plies, annotator, flags, fen, ${this.tagCol}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id ?? null, ...cols);
    const gid = Number(r.lastInsertRowid);
    this.prep('INSERT INTO moves(id, data, comments) VALUES (?, ?, ?)').run(gid, tokensToBlob(g.tokens), g.packedComments ?? (g.comments ? packJson(g.comments) : null));
    return gid;
  }

  replaceGame(id: number, g: NewGame): void {
    this.invalidateCounts();
    const cols = this.headerColumns(g.headers, g.plies, g.flags, g.fen);
    this.db.exec('BEGIN');
    try {
      this.prep(`UPDATE games SET white=?, black=?, welo=?, belo=?, event=?, site=?, date=?, round=?, result=?, eco=?, plies=?, annotator=?, flags=?, fen=?, ${this.tagCol}=? WHERE id=?`).run(...cols, id);
      this.prep('UPDATE moves SET data=?, comments=? WHERE id=?').run(tokensToBlob(g.tokens), g.comments ? packJson(g.comments) : null, id);
      this.db.exec('COMMIT');
    } catch (e) {
      this.rollback();
      throw e;
    }
  }

  /** Ids of games matching any flag in the bitmask (e.g., annotated). */
  idsWithFlags(mask: number): Int32Array {
    const out: number[] = [];
    for (const r of this.prep('SELECT id FROM games WHERE (flags & ?) <> 0').iterate(mask) as Iterable<{ id: number }>) out.push(r.id);
    return Int32Array.from(out);
  }

  /** Strips variations / comments / NAGs / graphics from games (single transaction; UnAnnotateDB). */
  stripGames(ids: ArrayLike<number>, opts: { variations?: boolean; comments?: boolean; nags?: boolean; shapes?: boolean }): void {
    const ANN = GF_VARIATIONS | GF_COMMENTS | GF_NAGS | GF_SHAPES;
    const upMoves = this.prep('UPDATE moves SET data = ?, comments = ? WHERE id = ?');
    const upFlags = this.prep(`UPDATE games SET flags = (flags & ~${ANN}) | ? WHERE id = ?`);
    this.db.exec('BEGIN');
    try {
      for (let i = 0; i < ids.length; i++) {
        const g = this.getGame(ids[i]);
        if (!g) continue;
        const game = decodeGame(g.tokens, g.comments, g.fen ?? START_FEN);
        game.strip(opts);
        const enc = encodeGame(game);
        upMoves.run(tokensToBlob(enc.tokens), enc.comments.length ? packJson(enc.comments) : null, ids[i]);
        upFlags.run(enc.flags & ANN, ids[i]);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** Marks / unmarks games as deleted; permanently removed on purge. */
  setDeleted(ids: number[], deleted: boolean): void {
    const st = this.prep(deleted ? `UPDATE games SET flags = flags | ${GF_DELETED} WHERE id = ?` : `UPDATE games SET flags = flags & ~${GF_DELETED} WHERE id = ?`);
    this.db.exec('BEGIN');
    for (const id of ids) st.run(id);
    this.db.exec('COMMIT');
  }

  /** Permanently deletes marked games; returns how many were removed. */
  purgeDeleted(): number {
    this.invalidateCounts();
    this.db.exec('BEGIN');
    this.db.exec(`DELETE FROM moves WHERE id IN (SELECT id FROM games WHERE flags & ${GF_DELETED})`);
    const r = this.prep(`DELETE FROM games WHERE flags & ${GF_DELETED}`).run();
    this.db.exec('COMMIT');
    return Number(r.changes);
  }

  /** Permanently deletes specific games (Delete in the list); returns how many were removed. */
  deleteGames(ids: number[]): number {
    this.invalidateCounts();
    const moves = this.prep('DELETE FROM moves WHERE id = ?');
    const games = this.prep('DELETE FROM games WHERE id = ?');
    let n = 0;
    this.db.exec('BEGIN');
    for (const id of ids) {
      moves.run(id);
      n += Number(games.run(id).changes);
    }
    this.db.exec('COMMIT');
    return n;
  }

  /**
   * Duplicate games (same players, result, plies, year, and moves); keeps the oldest, ignoring
   * already-deleted games. First finds candidates using a 52-bit key from header fields (~20 B
   * per game, scaling to 12M+), then compares moves only for those candidates.
   */
  /** `onProgress`: (done, total) at most every 250 ms, from 0 up to done = total. */
  doubleIds(onProgress?: (done: number, total: number) => void): Int32Array {
    const minId = this.minId();
    const cap = this.maxId() - minId + 1;
    const ids = new Int32Array(cap);
    const keys = new Float64Array(cap);
    let n = 0;
    // scanning all rows takes up to SPLIT; comparing candidate moves takes the rest
    const TOTAL = 1000;
    const SPLIT = 850;
    let last = 0;
    const tick = (done: number) => {
      const now = Date.now();
      if (now - last < 250) return;
      last = now;
      onProgress!(done, TOTAL);
    };
    onProgress?.(0, TOTAL);
    const st = this.prep(`SELECT id, white AS w, black AS b, result AS r, plies AS p, date AS d FROM games WHERE (flags & ${GF_DELETED}) = 0`);
    for (const row of st.iterate() as Iterable<{ id: number; w: number; b: number; r: number; p: number; d: number }>) {
      if (onProgress && (n & 4095) === 4095) tick(Math.min(SPLIT, Math.floor((SPLIT * (row.id - minId + 1)) / cap)));
      const y = Math.floor(row.d / 10000);
      let h1 = Math.imul(row.w, 0x9e3779b1) ^ Math.imul(row.b, 0x85ebca77) ^ Math.imul(row.r * 4096 + row.p, 0xc2b2ae3d) ^ Math.imul(y, 0x27d4eb2f);
      h1 = Math.imul(h1 ^ (h1 >>> 15), 0x2c1b3c6d);
      let h2 = Math.imul(row.w ^ 0x5bd1e995, 0x27d4eb2f) + Math.imul(row.b ^ 0x1b873593, 0x165667b1) + Math.imul(y + row.p * 8, 0x9e3779b1) + row.r;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 0x5bd1e995);
      ids[n] = row.id;
      keys[n++] = ((h1 ^ (h1 >>> 12)) >>> 0) * 1048576 + ((h2 ^ (h2 >>> 15)) & 0xfffff);
    }
    const sorted = keys.slice(0, n).sort();
    const dupKeys = new Set<number>();
    for (let i = 1; i < n; i++) if (sorted[i] === sorted[i - 1]) dupKeys.add(sorted[i]);
    const cand: number[] = [];
    for (let i = 0; i < n; i++) if (dupKeys.has(keys[i])) cand.push(ids[i]);
    cand.sort((a, b) => a - b);
    const one = this.prep('SELECT g.white AS w, g.black AS b, g.result AS r, g.plies AS p, g.date AS d, m.data AS data FROM games g JOIN moves m ON m.id = g.id WHERE g.id = ?');
    const seen = new Set<string>();
    const dups: number[] = [];
    for (let j = 0; j < cand.length; j++) {
      const id = cand[j];
      if (onProgress && (j & 1023) === 1023) tick(SPLIT + Math.floor(((TOTAL - SPLIT) * j) / cand.length));
      const g = one.get(id) as { w: number; b: number; r: number; p: number; d: number; data: Uint8Array } | undefined;
      if (!g) continue;
      const k = `${g.w}|${g.b}|${g.r}|${g.p}|${Math.floor(g.d / 10000)}|${createHash('sha1').update(g.data).digest('base64')}`;
      if (seen.has(k)) dups.push(id);
      else seen.add(k);
    }
    onProgress?.(TOTAL, TOTAL);
    return Int32Array.from(dups);
  }

  // -------------------------------------------------------------------------
  // Read

  private static ROW_SQL = `SELECT g.id, pw.name AS white, pb.name AS black, g.welo, g.belo, e.name AS event, s.name AS site,
      g.date, g.round, g.result, g.eco, g.plies, a.name AS annotator, g.flags
    FROM games g JOIN players pw ON pw.id = g.white JOIN players pb ON pb.id = g.black
    JOIN events e ON e.id = g.event JOIN sites s ON s.id = g.site JOIN annotators a ON a.id = g.annotator`;

  rows(ids: ArrayLike<number>): GameRow[] {
    if (!ids.length) return [];
    const list = Array.from(ids);
    const out = new Map<number, GameRow>();
    for (let k = 0; k < list.length; k += 500) {
      const chunk = list.slice(k, k + 500);
      const sql = `${GameDatabase.ROW_SQL} WHERE g.id IN (${chunk.map(() => '?').join(',')})`;
      for (const r of this.db.prepare(sql).all(...chunk) as unknown as GameRow[]) out.set(r.id, r);
    }
    return list.map((id) => out.get(id)).filter((r): r is GameRow => Boolean(r));
  }

  getGame(id: number): StoredGame | null {
    const row = this.rows([id])[0];
    if (!row) return null;
    const g = this.prep(`SELECT fen, ${this.tagCol} AS tags FROM games WHERE id = ?`).get(id) as { fen: string | null; tags: unknown };
    const m = this.prep('SELECT data, comments FROM moves WHERE id = ?').get(id) as { data: Uint8Array; comments: unknown } | undefined;
    let tags: Record<string, string> | null = null;
    try {
      tags = this.unpackTags(g.tags);
    } catch {
      // corrupted tags: ignored
    }
    const headers = rowToHeaders(row, tags);
    if (g.fen) {
      headers.SetUp = '1';
      headers.FEN = g.fen;
    }
    return {
      row,
      headers,
      tokens: m ? blobToTokens(m.data) : new Uint16Array(0),
      comments: m ? unpackJson<string[]>(m.comments) : null,
      fen: g.fen,
    };
  }

  /** Moves only (for indexes / searches). */
  moveData(id: number): { tokens: Uint16Array; fen: string | null } | null {
    const m = this.prep('SELECT m.data AS data, g.fen AS fen FROM moves m JOIN games g ON g.id = m.id WHERE m.id = ?').get(id) as { data: Uint8Array; fen: string | null } | undefined;
    return m ? { tokens: blobToTokens(m.data), fen: m.fen } : null;
  }

  /** Iterator over all games (moves + core fields) in id order. */
  *iterateMoves(fromId = 0): Generator<{ id: number; tokens: Uint16Array; fen: string | null; result: number; welo: number; belo: number; date: number }> {
    const st = this.db.prepare('SELECT g.id AS id, m.data AS data, g.fen AS fen, g.result AS result, g.welo AS welo, g.belo AS belo, g.date AS date FROM games g JOIN moves m ON m.id = g.id WHERE g.id > ? ORDER BY g.id');
    for (const r of st.iterate(fromId) as Iterable<{ id: number; data: Uint8Array; fen: string | null; result: number; welo: number; belo: number; date: number }>) {
      yield { id: r.id, tokens: blobToTokens(r.data), fen: r.fen, result: r.result, welo: r.welo, belo: r.belo, date: r.date };
    }
  }

  /** Iterator over non-deleted games with their comments, e.g., for the training tree. */
  *iterateWithComments(): Generator<{ id: number; tokens: Uint16Array; fen: string | null; comments: string[] | null }> {
    const st = this.db.prepare(`SELECT g.id AS id, m.data AS data, g.fen AS fen, m.comments AS comments FROM games g JOIN moves m ON m.id = g.id WHERE (g.flags & ${GF_DELETED}) = 0 ORDER BY g.id`);
    for (const r of st.iterate() as Iterable<{ id: number; data: Uint8Array; fen: string | null; comments: unknown }>) {
      yield { id: r.id, tokens: blobToTokens(r.data), fen: r.fen, comments: unpackJson<string[]>(r.comments) };
    }
  }

  /** Moves for games in an id range (worker scans). */
  *movesInRange(from: number, to: number): Generator<{ id: number; tokens: Uint16Array; fen: string | null }> {
    const st = this.prep('SELECT g.id AS id, m.data AS data, g.fen AS fen FROM games g JOIN moves m ON m.id = g.id WHERE g.id BETWEEN ? AND ?');
    for (const r of st.iterate(from, to) as Iterable<{ id: number; data: Uint8Array; fen: string | null }>) {
      yield { id: r.id, tokens: blobToTokens(r.data), fen: r.fen };
    }
  }

  allIds(): Int32Array {
    const n = this.count();
    const out = new Int32Array(n);
    let k = 0;
    // narrow index scan (much faster than scanning the table with tags)
    let st: StatementSync;
    try {
      st = this.db.prepare('SELECT id FROM games INDEXED BY games_date');
    } catch {
      st = this.db.prepare('SELECT id FROM games');
    }
    st.setReturnArrays(true);
    for (const r of st.iterate() as Iterable<number[]>) {
      if (k < n) out[k++] = r[0];
    }
    const res = k === n ? out : out.slice(0, k);
    return res.sort();
  }

  /** In-memory sort of many ids by name (player / tournament) via an index scan. */
  private sortByName(ids: Int32Array, column: 'white' | 'black' | 'event', desc: boolean): Int32Array {
    const dict = column === 'event' ? 'events' : 'players';
    const maxDict = (this.db.prepare(`SELECT ifnull(max(id), 0) AS m FROM ${dict}`).get() as { m: number }).m;
    const rank = new Int32Array(maxDict + 1);
    let r = 0;
    const ds = this.db.prepare(`SELECT id FROM ${dict} ORDER BY key, id`);
    ds.setReturnArrays(true);
    for (const row of ds.iterate() as Iterable<number[]>) rank[row[0]] = r++;
    const maxId = this.maxId();
    const keyOf = new Int32Array(maxId + 1);
    const gs = this.db.prepare(`SELECT id, ${column} FROM games INDEXED BY games_${column}`);
    gs.setReturnArrays(true);
    for (const row of gs.iterate() as Iterable<number[]>) keyOf[row[0]] = rank[row[1]];
    // stable counting sort by key (ids sorted ascending first)
    const sorted = ids.slice().sort();
    const counts = new Int32Array(r + 1);
    for (let i = 0; i < sorted.length; i++) counts[keyOf[sorted[i]] + 1]++;
    for (let i = 1; i <= r; i++) counts[i] += counts[i - 1];
    const out = new Int32Array(sorted.length);
    for (let i = 0; i < sorted.length; i++) out[counts[keyOf[sorted[i]]]++] = sorted[i];
    return desc ? out.reverse() : out;
  }

  // -------------------------------------------------------------------------
  // Header search

  /**
   * Names (players, tournaments, ...) matching a search query:
   * - with "*": anywhere (LIKE);
   * - single word or contains comma: prefix match from start ("carl" → "Carlsen, Magnus");
   * - multiple words without comma: any order, each word matching the prefix of any name word
   *   ("Magnus Carlsen" → "Carlsen, Magnus"). Candidates come from the index, one range per word
   *   (surname is first in the key); single-letter initials ("M") only filter without opening a range.
   */
  private dictMatch(d: DictName, text: string): number[] | null {
    const key = searchKey(text);
    if (!key) return null;
    if (key.includes('*')) return (this.db.prepare(`SELECT id FROM ${d} WHERE key LIKE ?`).all(key.replace(/\*/g, '%')) as Array<{ id: number }>).map((r) => r.id);
    const range = this.prep(`SELECT id, key FROM ${d} WHERE key >= ? AND key < ?`);
    const ids = new Set<number>();
    for (const r of range.all(key, key + '￿') as Array<{ id: number }>) ids.add(r.id);
    const words = nameWords(key);
    if (key.includes(',') || words.length < 2) return [...ids];
    for (const w of new Set(words)) {
      if (w.length < 2) continue;
      for (const r of range.all(w, w + '￿') as Array<{ id: number; key: string }>) {
        if (ids.has(r.id)) continue;
        const nw = nameWords(r.key);
        if (words.every((q) => nw.some((x) => x.startsWith(q)))) ids.add(r.id);
      }
    }
    return [...ids].sort((a, b) => a - b);
  }

  search(c: SearchCriteria): Int32Array {
    const where: string[] = [];
    const args: Array<number | string> = [];
    const inList = (col: string, ids: number[]) => {
      if (!ids.length) {
        where.push('0');
        return;
      }
      where.push(`${col} IN (${ids.join(',')})`);
    };
    const pw = c.white ? this.dictMatch('players', c.white) : null;
    const pb = c.black ? this.dictMatch('players', c.black) : null;
    if (pw && pb) {
      if (c.ignoreColors) {
        const a = pw.join(',') || '-1';
        const b = pb.join(',') || '-1';
        where.push(`((white IN (${a}) AND black IN (${b})) OR (white IN (${b}) AND black IN (${a})))`);
      } else {
        inList('white', pw);
        inList('black', pb);
      }
    } else if (pw) {
      if (c.ignoreColors) {
        const a = pw.join(',') || '-1';
        where.push(`(white IN (${a}) OR black IN (${a}))`);
      } else inList('white', pw);
    } else if (pb) {
      if (c.ignoreColors) {
        const b = pb.join(',') || '-1';
        where.push(`(white IN (${b}) OR black IN (${b}))`);
      } else inList('black', pb);
    }
    if (c.player) {
      const p = this.dictMatch('players', c.player) ?? [];
      const a = p.join(',') || '-1';
      where.push(`(white IN (${a}) OR black IN (${a}))`);
    }
    if (c.event) inList('event', this.dictMatch('events', c.event) ?? []);
    if (c.site) inList('site', this.dictMatch('sites', c.site) ?? []);
    if (c.annotator) inList('annotator', this.dictMatch('annotators', c.annotator) ?? []);
    if (c.yearFrom) {
      where.push('date >= ?');
      args.push(c.yearFrom * 10000);
    }
    if (c.yearTo) {
      where.push('date < ?');
      args.push((c.yearTo + 1) * 10000);
    }
    if (c.eloFrom) {
      where.push(c.eloBoth ? 'welo >= ? AND belo >= ?' : '(welo >= ? OR belo >= ?)');
      args.push(c.eloFrom, c.eloFrom);
    }
    if (c.eloTo) {
      where.push(c.eloBoth ? 'welo <= ? AND belo <= ?' : '(welo <= ? OR belo <= ?)');
      args.push(c.eloTo, c.eloTo);
    }
    if (c.ecoFrom) {
      where.push('eco >= ?');
      args.push(c.ecoFrom.toUpperCase());
    }
    if (c.ecoTo) {
      where.push('eco <= ? AND eco <> \'\'');
      args.push(c.ecoTo.toUpperCase());
    }
    if (c.results && c.results.length && c.results.length < 4) where.push(`result IN (${c.results.map(Number).join(',')})`);
    if (c.minPlies) {
      where.push('plies >= ?');
      args.push(c.minPlies);
    }
    if (c.maxPlies) {
      where.push('plies <= ?');
      args.push(c.maxPlies);
    }
    if (c.annotated) where.push('(flags & 2) <> 0');
    if (c.medals) where.push(`((flags >> 16) & ${c.medals & 0xffff}) <> 0`);
    if (c.deleted !== undefined) where.push(c.deleted ? `(flags & ${GF_DELETED}) <> 0` : `(flags & ${GF_DELETED}) = 0`);
    if (c.ids) where.push(`id IN (${c.ids.map(Number).join(',') || '-1'})`);
    const speeds = (c.speeds ?? 0) & SPEED_ALL;
    if (speeds && speeds !== SPEED_ALL) {
      // tournaments matching the speed, or excluded ones (whichever list is smaller: classical is most common)
      const masks = this.eventSpeeds();
      const yes: number[] = [];
      const no: number[] = [];
      for (let e = 0; e < masks.length; e++) if (masks[e]) (masks[e] & speeds ? yes : no).push(e);
      if (yes.length <= no.length) where.push(yes.length ? `event IN (${yes.join(',')})` : '0');
      else if (no.length) where.push(`event NOT IN (${no.join(',')})`);
    }
    const sql = `SELECT id FROM games${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY id`;
    const out: number[] = [];
    for (const r of this.db.prepare(sql).iterate(...args) as Iterable<{ id: number }>) out.push(r.id);
    if (c.commentText && c.commentText.trim()) {
      const key = searchKey(c.commentText);
      const hits = new Set<number>();
      for (const r of this.db.prepare('SELECT id, comments FROM moves WHERE comments IS NOT NULL').iterate() as Iterable<{ id: number; comments: unknown }>) {
        const list = unpackJson<string[]>(r.comments);
        if (list && list.some((t) => searchKey(t.replace(/\[%[^\]]*\]/g, '')).includes(key))) hits.add(r.id);
      }
      return Int32Array.from(out.filter((id) => hits.has(id)));
    }
    return Int32Array.from(out);
  }

  // -------------------------------------------------------------------------
  // Sorting

  /** Sorts an id list by column. */
  sortIds(ids: Int32Array, column: string, desc: boolean): Int32Array {
    const sorts: Record<string, [string, string]> = {
      white: ['pw.key', 'JOIN players pw ON pw.id = g.white'],
      black: ['pb.key', 'JOIN players pb ON pb.id = g.black'],
      welo: ['g.welo', ''],
      belo: ['g.belo', ''],
      event: ['e.key', 'JOIN events e ON e.id = g.event'],
      site: ['s.key', 'JOIN sites s ON s.id = g.site'],
      date: ['g.date', ''],
      round: ['CAST(g.round AS INTEGER)', ''],
      result: ['g.result', ''],
      eco: ['g.eco', ''],
      plies: ['g.plies', ''],
      annotator: ['a.key', 'JOIN annotators a ON a.id = g.annotator'],
    };
    const s = sorts[column];
    if (!s) {
      const copy = ids.slice().sort();
      return desc ? copy.reverse() : copy;
    }
    if ((column === 'white' || column === 'black' || column === 'event') && ids.length > 100_000) {
      try {
        return this.sortByName(ids, column, desc);
      } catch {
        // no index: fall back to SQL
      }
    }
    const dir = desc ? 'DESC' : 'ASC';
    let from = 'games g';
    // read connection: its cached count may be stale (growing database), so always join via table
    if (this.reader || ids.length !== this.count()) {
      // temp table does not touch the database file, but query_only forbids creating it
      if (this.reader) this.db.exec('PRAGMA query_only=0');
      try {
        this.db.exec('DROP TABLE IF EXISTS temp.sel; CREATE TEMP TABLE sel(id INTEGER PRIMARY KEY);');
        const ins = this.db.prepare('INSERT OR IGNORE INTO temp.sel(id) VALUES (?)');
        this.db.exec('BEGIN');
        for (const id of ids) ins.run(id);
        this.db.exec('COMMIT');
      } finally {
        if (this.reader) this.db.exec('PRAGMA query_only=1');
      }
      from = 'temp.sel t JOIN games g ON g.id = t.id';
    }
    const out = new Int32Array(ids.length);
    let k = 0;
    for (const r of this.db.prepare(`SELECT g.id AS id FROM ${from} ${s[1]} ORDER BY ${s[0]} ${dir}, g.id ${dir}`).iterate() as Iterable<{ id: number }>) {
      if (k < out.length) out[k++] = r.id;
    }
    return k === out.length ? out : out.slice(0, k);
  }

  // -------------------------------------------------------------------------
  // Catalogs (players, tournaments)

  players(prefix: string, limit = 200): Array<{ id: number; name: string; games: number; maxElo: number; first: number; last: number }> {
    const key = searchKey(prefix);
    const cols = `p.id, p.name,
          (SELECT count(*) FROM games WHERE white = p.id) + (SELECT count(*) FROM games WHERE black = p.id) AS games`;
    // multiple words without comma ("Magnus Carlsen"): any order, matching header search
    const anyOrder = !key.includes(',') && !key.includes('*') && nameWords(key).length > 1;
    const ids = anyOrder ? (this.dictMatch('players', prefix) ?? []).slice(0, 5000) : [];
    const rows = (
      anyOrder
        ? ids.length
          ? this.db.prepare(`SELECT ${cols} FROM players p WHERE p.id > 0 AND p.id IN (${ids.join(',')}) ORDER BY p.key LIMIT ?`).all(limit)
          : []
        : this.db.prepare(`SELECT ${cols} FROM players p WHERE p.id > 0 AND p.key >= ? AND p.key < ? ORDER BY p.key LIMIT ?`).all(key, key + '￿', limit)
    ) as Array<{ id: number; name: string; games: number }>;
    return rows.map((r) => {
      const s = this.db
        .prepare(
          `SELECT max(CASE WHEN white = ? THEN welo ELSE belo END) AS maxElo, min(nullif(date,0)) AS first, max(date) AS last FROM games WHERE white = ? OR black = ?`,
        )
        .get(r.id, r.id, r.id) as { maxElo: number | null; first: number | null; last: number | null };
      return { ...r, maxElo: s.maxElo ?? 0, first: s.first ?? 0, last: s.last ?? 0 };
    });
  }

  playerIdByName(name: string): number | null {
    const r = this.prep('SELECT id FROM players WHERE name = ?').get(name) as { id: number } | undefined;
    return r ? r.id : null;
  }

  playerName(id: number): string {
    const r = this.prep('SELECT name FROM players WHERE id = ?').get(id) as { name: string } | undefined;
    return r?.name ?? '';
  }

  // -------------------------------------------------------------------------
  // Database maintenance (ImproveDB)

  /** All players: id → name. */
  playerNames(): Map<number, string> {
    const out = new Map<number, string>();
    for (const r of this.db.prepare('SELECT id, name FROM players WHERE id > 0').iterate() as Iterable<{ id: number; name: string }>) out.set(r.id, r.name);
    return out;
  }

  /** Games per player (name → count, excluding deleted). */
  playerGameCounts(): Map<string, number> {
    const byId = new Map<number, number>();
    for (const col of ['white', 'black']) {
      for (const r of this.db.prepare(`SELECT ${col} AS id, count(*) AS n FROM games WHERE (flags & ${GF_DELETED}) = 0 GROUP BY ${col}`).iterate() as Iterable<{ id: number; n: number }>) {
        byId.set(r.id, (byId.get(r.id) ?? 0) + r.n);
      }
    }
    const out = new Map<string, number>();
    for (const [id, name] of this.playerNames()) {
      const n = byId.get(id);
      if (n) out.set(name, n);
    }
    return out;
  }

  /** Players whose search key starts with `prefix`. */
  playersByKeyPrefix(prefix: string): Array<{ id: number; name: string }> {
    return this.prep('SELECT id, name FROM players WHERE key >= ? AND key < ?').all(prefix, prefix + '￿') as Array<{ id: number; name: string }>;
  }

  playerGames(id: number): number {
    return (this.prep('SELECT (SELECT count(*) FROM games WHERE white = ?1) + (SELECT count(*) FROM games WHERE black = ?1) AS n').get(id) as { n: number }).n;
  }

  /** Elo history of a player from games with a known date. */
  eloHistory(id: number): Array<{ date: number; elo: number }> {
    return this.prep('SELECT date, welo AS elo FROM games WHERE white = ?1 AND welo > 0 AND date > 0 UNION ALL SELECT date, belo AS elo FROM games WHERE black = ?1 AND belo > 0 AND date > 0').all(id) as Array<{ date: number; elo: number }>;
  }

  /** FIDE ID of a player from the tags of their most recent games ('' if not found). */
  fideIdOf(id: number): string {
    for (const [col, tag] of [['white', 'WhiteFideId'], ['black', 'BlackFideId']] as const) {
      for (const r of this.prep(`SELECT ${this.tagCol} AS tags FROM games WHERE ${col} = ? AND ${this.tagCol} IS NOT NULL ORDER BY date DESC LIMIT 8`).all(id) as Array<{ tags: unknown }>) {
        const v = this.unpackTags(r.tags)?.[tag];
        if (v && /^[1-9]\d*$/.test(v)) return v;
      }
    }
    return '';
  }

  /** Games with a known date where either side is missing an Elo rating. */
  missingElo(): Array<{ id: number; white: number; black: number; welo: number; belo: number; date: number }> {
    return this.db.prepare(`SELECT id, white, black, welo, belo, date FROM games WHERE (welo = 0 OR belo = 0) AND date > 0 AND (flags & ${GF_DELETED}) = 0`).all() as Array<{ id: number; white: number; black: number; welo: number; belo: number; date: number }>;
  }

  /** Players and FIDE IDs (from tags) of each game. */
  *fideTags(): Generator<{ id: number; white: number; black: number; wf: string; bf: string }> {
    for (const r of this.db.prepare(`SELECT id, white, black, ${this.tagCol} AS tags FROM games WHERE (flags & ${GF_DELETED}) = 0`).iterate() as Iterable<{ id: number; white: number; black: number; tags: unknown }>) {
      const t = this.unpackTags(r.tags);
      yield { id: r.id, white: r.white, black: r.black, wf: t?.WhiteFideId ?? '', bf: t?.BlackFideId ?? '' };
    }
  }

  /**
   * Lists dictionary names (excluding id 0) for autocomplete (`recent`) or the Name Editor (`withCounts`).
   * Matches prefix, multi-word in any order ("Magnus Carlsen" -> "Carlsen, Magnus"), Greek without accents,
   * and word/substring fallback when prefix matches are fewer than `limit`.
   */
  listNames(
    kind: DictName,
    query = '',
    limit = 50,
    opts: { withCounts?: boolean; recent?: boolean } = {},
  ): Array<{ id: number; name: string; games?: number }> {
    const cap = Math.max(1, Math.min(300, Math.floor(limit) || 50));
    const fetchLim = opts.withCounts ? Math.min(500, cap * 2) : cap;
    const trimmed = query.trim();
    const raw = trimmed === '?' || trimmed === '-' ? '' : trimmed;
    const qKey = searchKey(raw);
    let rows: Array<{ id: number; name: string; key?: string }> = [];

    if (raw) {
      const byId = new Map<number, { id: number; name: string; key: string }>();
      const addRows = (list: Array<{ id: number; name: string; key: string }>) => {
        for (const r of list) {
          if (r.id > 0 && !byId.has(r.id)) byId.set(r.id, r);
        }
      };
      if (qKey) {
        if (qKey.includes('*')) {
          const ids = (this.dictMatch(kind, raw) ?? []).filter((id) => id > 0).slice(0, fetchLim * 2);
          if (ids.length) {
            addRows(
              this.db.prepare(`SELECT id, name, key FROM ${kind} WHERE id IN (${ids.join(',')}) ORDER BY key LIMIT ?`).all(fetchLim) as Array<{
                id: number;
                name: string;
                key: string;
              }>,
            );
          }
        } else {
          // 1) Fast indexed prefix match
          addRows(
            this.prep(`SELECT id, name, key FROM ${kind} WHERE id > 0 AND key >= ? AND key < ? ORDER BY key LIMIT ?`).all(qKey, qKey + '\uffff', fetchLim) as Array<{
              id: number;
              name: string;
              key: string;
            }>,
          );
          // 2) Multi-word without comma: any word order via dictMatch ("Magnus Carlsen" -> "Carlsen, Magnus")
          const words = nameWords(qKey);
          if (!qKey.includes(',') && words.length >= 2) {
            const ids = (this.dictMatch(kind, raw) ?? []).filter((id) => id > 0 && !byId.has(id)).slice(0, fetchLim * 2);
            if (ids.length) {
              addRows(
                this.db.prepare(`SELECT id, name, key FROM ${kind} WHERE id IN (${ids.join(',')}) ORDER BY key LIMIT ?`).all(fetchLim) as Array<{
                  id: number;
                  name: string;
                  key: string;
                }>,
              );
            }
          }
          // 3) Single-word / substring fallback (e.g. "Magnus" -> "Carlsen, Magnus", "Open" -> "Athens Open")
          if (byId.size < fetchLim && qKey.length >= 2 && words.length < 2) {
            const safeLike = qKey.replace(/[\\%_]/g, '\\$&');
            addRows(
              this.prep(`SELECT id, name, key FROM ${kind} WHERE id > 0 AND key LIKE ? ESCAPE '\\' ORDER BY key LIMIT ?`).all(`%${safeLike}%`, fetchLim) as Array<{
                id: number;
                name: string;
                key: string;
              }>,
            );
          }
        }
      } else {
        const safeLike = raw.replace(/[\\%_]/g, '\\$&');
        addRows(
          this.prep(`SELECT id, name, key FROM ${kind} WHERE id > 0 AND name LIKE ? ESCAPE '\\' ORDER BY key LIMIT ?`).all(`%${safeLike}%`, fetchLim) as Array<{
            id: number;
            name: string;
            key: string;
          }>,
        );
      }

      const rankOf = (r: { name: string; key: string }): number => {
        if (r.name === raw) return 0;
        if (qKey && r.key === qKey) return 1;
        if (qKey && r.key.startsWith(qKey)) return 2;
        return 3;
      };
      rows = [...byId.values()]
        .sort((a, b) => rankOf(a) - rankOf(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id - b.id))
        .slice(0, fetchLim);
    } else if (opts.recent) {
      const seen = new Set<number>();
      const order: number[] = [];
      if (kind === 'players') {
        for (const r of this.prep('SELECT white, black FROM games ORDER BY id DESC LIMIT 2000').iterate() as Iterable<{ white: number; black: number }>) {
          if (r.white > 0 && !seen.has(r.white)) {
            seen.add(r.white);
            order.push(r.white);
            if (order.length >= fetchLim) break;
          }
          if (r.black > 0 && !seen.has(r.black)) {
            seen.add(r.black);
            order.push(r.black);
            if (order.length >= fetchLim) break;
          }
        }
      } else {
        const col = DICT_COL[kind];
        for (const r of this.prep(`SELECT ${col} AS val FROM games ORDER BY id DESC LIMIT 2000`).iterate() as Iterable<{ val: number }>) {
          if (r.val > 0 && !seen.has(r.val)) {
            seen.add(r.val);
            order.push(r.val);
            if (order.length >= fetchLim) break;
          }
        }
      }
      if (order.length) {
        const map = new Map<number, { id: number; name: string }>();
        for (const r of this.db.prepare(`SELECT id, name FROM ${kind} WHERE id IN (${order.join(',')})`).all() as Array<{ id: number; name: string }>) {
          map.set(r.id, r);
        }
        for (const id of order) {
          const item = map.get(id);
          if (item) rows.push(item);
        }
      }
      if (rows.length < fetchLim) {
        for (const r of this.prep(`SELECT id, name FROM ${kind} WHERE id > 0 ORDER BY key LIMIT ?`).all(fetchLim) as Array<{ id: number; name: string }>) {
          if (!seen.has(r.id)) {
            seen.add(r.id);
            rows.push(r);
            if (rows.length >= fetchLim) break;
          }
        }
      }
    } else {
      rows = this.prep(`SELECT id, name FROM ${kind} WHERE id > 0 ORDER BY key LIMIT ?`).all(fetchLim) as Array<{ id: number; name: string }>;
    }

    if (!opts.withCounts) {
      return rows.slice(0, cap).map(({ id, name }) => ({ id, name }));
    }
    if (!rows.length) return [];

    const counts = new Map<number, number>();
    if (kind === 'players') {
      const cnt = this.prep('SELECT (SELECT count(*) FROM games WHERE white = ?1) + (SELECT count(*) FROM games WHERE black = ?1) AS n');
      for (const r of rows) counts.set(r.id, (cnt.get(r.id) as { n: number }).n);
    } else if (kind === 'events') {
      const cnt = this.prep('SELECT count(*) AS n FROM games WHERE event = ?');
      for (const r of rows) counts.set(r.id, (cnt.get(r.id) as { n: number }).n);
    } else {
      const col = DICT_COL[kind];
      const ids = rows.map((r) => r.id);
      for (const r of this.db.prepare(`SELECT ${col} AS id, count(*) AS n FROM games WHERE ${col} IN (${ids.join(',')}) GROUP BY ${col}`).all() as Array<{ id: number; n: number }>) {
        counts.set(r.id, r.n);
      }
    }

    const out: Array<{ id: number; name: string; games: number }> = [];
    for (const r of rows) {
      const n = counts.get(r.id) ?? 0;
      if (n > 0) out.push({ id: r.id, name: r.name, games: n });
      if (out.length >= cap) break;
    }
    return out;
  }

  /**
   * Renames or merges an entry in `players`, `events`, `sites`, or `annotators`.
   * Simple rename is O(1) (updates dictionary row only); if `to` already exists, merges games into it
   * and deletes the old dictionary row.
   */
  renameName(kind: DictName, from: string, to: string): { games: number; merged: boolean; from: string; to: string } {
    const toTrim = to.trim();
    if (!toTrim || toTrim === '?' || toTrim === '-') throw new Error('Μη έγκυρο όνομα');
    const fromRow = this.prep(`SELECT id FROM ${kind} WHERE name = ? AND id > 0`).get(from) as { id: number } | undefined;
    if (!fromRow || from === toTrim) return { games: 0, merged: false, from, to: toTrim };
    const toRow = this.prep(`SELECT id FROM ${kind} WHERE name = ? AND id > 0`).get(toTrim) as { id: number } | undefined;
    const merged = Boolean(toRow && toRow.id !== fromRow.id);
    const games =
      kind === 'players'
        ? (this.prep('SELECT count(*) AS n FROM games WHERE white = ? OR black = ?').get(fromRow.id, fromRow.id) as { n: number }).n
        : (this.prep(`SELECT count(*) AS n FROM games WHERE ${DICT_COL[kind]} = ?`).get(fromRow.id) as { n: number }).n;

    this.tx(() => {
      if (!merged) {
        this.prep(`UPDATE ${kind} SET name = ?, key = ? WHERE id = ?`).run(toTrim, searchKey(toTrim), fromRow.id);
      } else {
        const targetId = toRow!.id;
        if (kind === 'players') {
          this.prep('UPDATE games SET white = ? WHERE white = ?').run(targetId, fromRow.id);
          this.prep('UPDATE games SET black = ? WHERE black = ?').run(targetId, fromRow.id);
        } else {
          const col = DICT_COL[kind];
          this.prep(`UPDATE games SET ${col} = ? WHERE ${col} = ?`).run(targetId, fromRow.id);
        }
        this.prep(`DELETE FROM ${kind} WHERE id = ?`).run(fromRow.id);
      }
    });

    if (merged) {
      this.dicts[kind].delete(from);
    } else {
      this.dicts[kind].delete(from);
      if (this.dictLoaded) this.dicts[kind].set(toTrim, fromRow.id);
    }
    this.invalidateCounts();
    return { games, merged, from, to: toTrim };
  }

  /** Renames a player across all games (merges if the new name already exists). */
  renamePlayer(from: string, to: string): number {
    return this.renameName('players', from, to).games;
  }

  /** Fills in missing Elo ratings (single transaction). */
  setElos(list: ReadonlyArray<{ id: number; side: 'w' | 'b'; elo: number }>): void {
    const w = this.prep('UPDATE games SET welo = ? WHERE id = ?');
    const b = this.prep('UPDATE games SET belo = ? WHERE id = ?');
    this.tx(() => {
      for (const x of list) (x.side === 'w' ? w : b).run(x.elo, x.id);
    });
    this.invalidateCounts();
  }

  /** Adds extra tags to games, e.g., FIDE ID (single transaction). */
  addTags(list: ReadonlyArray<{ id: number; tags: Record<string, string> }>): void {
    const get = this.prep(`SELECT ${this.tagCol} AS tags FROM games WHERE id = ?`);
    const put = this.prep(`UPDATE games SET ${this.tagCol} = ? WHERE id = ?`);
    this.tx(() => {
      for (const x of list) {
        const r = get.get(x.id) as { tags: unknown } | undefined;
        if (r) put.run(this.packTags({ ...(this.unpackTags(r.tags) ?? {}), ...x.tags }), x.id);
      }
    });
  }

  private tx(fn: () => void): void {
    this.db.exec('BEGIN');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (e) {
      this.rollback();
      throw e;
    }
  }

  tournaments(prefix: string, limit = 300): Array<{ event: string; site: string; year: number; games: number; eventId: number; siteId: number }> {
    const key = searchKey(prefix);
    // filter tournaments first (dictionary), then only their games; fast even on huge databases
    const eventIds = key
      ? (this.db.prepare('SELECT id FROM events WHERE key >= ? AND key < ? ORDER BY key LIMIT ?').all(key, key + '￿', limit) as Array<{ id: number }>).map((r) => r.id)
      : (this.db.prepare('SELECT DISTINCT event AS id FROM (SELECT event FROM games ORDER BY id DESC LIMIT 50000) LIMIT ?').all(limit) as Array<{ id: number }>).map((r) => r.id);
    if (!eventIds.length) return [];
    return this.db
      .prepare(
        `SELECT e.name AS event, s.name AS site, g.date / 10000 AS year, count(*) AS games, g.event AS eventId, g.site AS siteId
         FROM games g JOIN events e ON e.id = g.event JOIN sites s ON s.id = g.site
         WHERE g.event IN (${eventIds.join(',')})
         GROUP BY g.event, g.site, g.date / 10000 ORDER BY year DESC, e.key LIMIT ?`,
      )
      .all(limit) as Array<{ event: string; site: string; year: number; games: number; eventId: number; siteId: number }>;
  }

  tournamentGames(eventId: number, siteId: number, year: number): Int32Array {
    const out: number[] = [];
    for (const r of this.db
      .prepare('SELECT id FROM games WHERE event = ? AND site = ? AND date / 10000 = ? ORDER BY id')
      .iterate(eventId, siteId, year) as Iterable<{ id: number }>) out.push(r.id);
    return Int32Array.from(out);
  }

  /** Basic database statistics. */
  private cachedStats: DbStats | null = null;
  /** meta statistics are from an older format (recompute with `refreshStats` in a worker) */
  statsOutdated = false;

  stats(): DbStats {
    if (this.cachedStats) return this.cachedStats;
    const meta = this.getMeta('stats');
    if (meta) {
      const { v, ...s } = JSON.parse(meta) as DbStats & { v?: number };
      this.statsOutdated = v !== STATS_VERSION;
      return (this.cachedStats = s);
    }
    const s = this.computeStats();
    this.statsOutdated = false;
    if (!this.reader) this.setMeta('stats', JSON.stringify({ ...s, v: STATS_VERSION }));
    return (this.cachedStats = s);
  }

  /** Re-reads statistics from meta (e.g., after `refreshStats` on another connection). */
  forgetStats(): void {
    this.cachedStats = null;
  }

  /**
   * Recomputes stats and writes them to meta in a single transaction: if the database was
   * modified by another connection in the meantime, nothing is written (false). `beforeWrite`: for tests only.
   */
  refreshStats(beforeWrite?: () => void): boolean {
    this.db.exec('BEGIN');
    try {
      const s = this.computeStats();
      beforeWrite?.();
      this.setMeta('stats', JSON.stringify({ ...s, v: STATS_VERSION }));
      this.db.exec('COMMIT');
      this.cachedStats = s;
      this.statsOutdated = false;
      return true;
    } catch {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // transaction already closed
      }
      return false;
    }
  }

  private computeStats(): DbStats {
    const g = this.prep(
      `SELECT count(*) AS games, min(nullif(date, 0)) AS first, max(date) AS last,
        sum(result = 1) AS w, sum(result = 2) AS d, sum(result = 3) AS b, sum(result = 0) AS u,
        (coalesce(sum(nullif(welo, 0)), 0) + coalesce(sum(nullif(belo, 0)), 0)) * 1.0
          / nullif(count(nullif(welo, 0)) + count(nullif(belo, 0)), 0) AS avgElo FROM games`,
    ).get() as { games: number; first: number | null; last: number | null; w: number; d: number; b: number; u: number; avgElo: number | null };
    const p = (this.prep('SELECT count(*) AS c FROM players').get() as { c: number }).c - 1;
    const e = (this.prep('SELECT count(*) AS c FROM events').get() as { c: number }).c - 1;
    return {
      games: g.games,
      players: p,
      events: e,
      firstYear: g.first ? Math.floor(g.first / 10000) : 0,
      lastYear: g.last ? Math.floor(g.last / 10000) : 0,
      results: [g.w ?? 0, g.d ?? 0, g.b ?? 0, g.u ?? 0],
      avgElo: Math.round(g.avgElo ?? 0),
    };
  }

  /**
   * Converts a format-1 database to the current format (manual trigger only, never automatic).
   * Writes a new file alongside (`<file>.convert`) with the same games and IDs (preserving .pos/.tree/.speed),
   * then backs up the old file as `<file>.bak` and swaps the new one into place. Until then the original
   * file remains untouched; on error or cancellation only the partial new file is deleted.
   * All other connections to the database must be closed.
   */
  static async convertToCurrentFormat(
    file: string,
    opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
  ): Promise<{ backup: string; before: number; after: number }> {
    const tmp = `${file}.convert`;
    const clean = () => {
      for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`]) fs.rmSync(f, { force: true });
    };
    clean();
    const before = fs.statSync(file).size;
    const src = new GameDatabase(file);
    let dst: GameDatabase | null = null;
    try {
      if (src.format >= DB_FORMAT) throw new Error('Η βάση έχει ήδη τη νέα μορφή');
      const free = fs.statfsSync(path.dirname(file));
      if (free.bavail * free.bsize < before + 256 * 1024 * 1024) throw new Error(`Δεν υπάρχει αρκετός ελεύθερος χώρος στον δίσκο (χρειάζονται έως ${Math.ceil(before / 1024 ** 2)} MB).`);
      const total = (src.prep('SELECT count(*) AS n FROM games').get() as { n: number }).n;
      const span = src.prep('SELECT ifnull(min(id), 1) AS lo, ifnull(max(id), 0) AS hi FROM games').get() as { lo: number; hi: number };
      const d = (dst = new GameDatabase(tmp, { create: true }));
      d.dropIndexes();
      d.db.prepare('ATTACH DATABASE ? AS v1').run(file);
      d.db.exec('PRAGMA synchronous=OFF');
      d.db.exec('BEGIN');
      for (const t of ['players', 'events', 'sites', 'annotators']) d.db.exec(`INSERT OR REPLACE INTO main.${t}(id, name, key) SELECT id, name, key FROM v1.${t}`);
      d.db.exec("INSERT OR REPLACE INTO main.meta(key, value) SELECT key, value FROM v1.meta WHERE key <> 'format'");
      const moves = d.db.prepare('INSERT INTO main.moves(id, data, comments) SELECT id, data, comments FROM v1.moves WHERE id BETWEEN ? AND ?');
      const rows = d.db.prepare('SELECT id, white, black, welo, belo, event, site, date, round, result, eco, plies, annotator, flags, fen, tags FROM v1.games WHERE id BETWEEN ? AND ? ORDER BY id');
      const ins = d.db.prepare('INSERT INTO main.games(id, white, black, welo, belo, event, site, date, round, result, eco, plies, annotator, flags, fen, tagdata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      type Row = { id: number; white: number; black: number; welo: number; belo: number; event: number; site: number; date: number; round: string; result: number; eco: string; plies: number; annotator: number; flags: number; fen: string | null; tags: unknown };
      let done = 0;
      const STEP = 20_000;
      for (let a = span.lo; a <= span.hi; a += STEP) {
        opts.signal?.throwIfAborted();
        moves.run(a, a + STEP - 1);
        for (const r of rows.iterate(a, a + STEP - 1) as Iterable<Row>) {
          let tags: Record<string, string> | null = null;
          try {
            tags = unpackJson<Record<string, string>>(r.tags);
          } catch {
            // malformed tags: format-1 reader ignores them too
          }
          ins.run(r.id, r.white, r.black, r.welo, r.belo, r.event, r.site, r.date, r.round, r.result, r.eco, r.plies, r.annotator, r.flags, r.fen, d.packTags(tags));
          done++;
        }
        d.db.exec('COMMIT');
        opts.onProgress?.(done, total);
        await new Promise((res) => setImmediate(res));
        d.db.exec('BEGIN');
      }
      d.db.exec('COMMIT');
      d.db.exec('PRAGMA synchronous=NORMAL');
      const count = (sql: string) => (d.db.prepare(sql).get() as { n: number }).n;
      if (count('SELECT count(*) AS n FROM main.games') !== total || count('SELECT count(*) AS n FROM main.moves') !== count('SELECT count(*) AS n FROM v1.moves')) {
        throw new Error('Η μετατροπή δεν βγήκε πλήρης· η βάση έμεινε όπως ήταν.');
      }
      d.db.exec('DETACH DATABASE v1');
      d.createIndexes();
      d.db.exec('ANALYZE');
      d.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      d.close();
      dst = null;
      src.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      src.close();
    } catch (e) {
      dst?.close();
      src.close();
      clean();
      throw e;
    }
    const wal = `${file}-wal`;
    if (fs.existsSync(wal) && fs.statSync(wal).size > 0) {
      clean();
      throw new Error('Η βάση είναι ανοιχτή και αλλού (π.χ. σε άλλο παράθυρο του Ruru)· κλείσ\' την και ξαναδοκίμασε.');
    }
    let backup = `${file}.bak`;
    for (let i = 2; fs.existsSync(backup); i++) backup = `${file}.${i}.bak`;
    try {
      fs.renameSync(file, backup);
    } catch (e) {
      clean();
      throw new Error(`Η βάση είναι σε χρήση και δεν αντικαταστάθηκε (${(e as Error).message}).`);
    }
    for (const f of [wal, `${file}-shm`]) fs.rmSync(f, { force: true });
    try {
      fs.renameSync(tmp, file);
    } catch (e) {
      fs.renameSync(backup, file);
      clean();
      throw e;
    }
    return { backup, before, after: fs.statSync(file).size };
  }
}

export interface DbStats {
  games: number;
  players: number;
  events: number;
  firstYear: number;
  lastYear: number;
  results: number[];
  avgElo: number;
}

export function rowToHeaders(row: GameRow, tags: Record<string, string> | null): Record<string, string> {
  const h: Record<string, string> = {
    Event: row.event || '?',
    Site: row.site || '?',
    Date: formatPgnDate(row.date),
    Round: row.round || '?',
    White: row.white || '?',
    Black: row.black || '?',
    Result: RESULT_TEXT[row.result] ?? '*',
  };
  if (row.welo) h.WhiteElo = String(row.welo);
  if (row.belo) h.BlackElo = String(row.belo);
  if (row.eco) h.ECO = row.eco;
  if (row.annotator) h.Annotator = row.annotator;
  const medals = medalsOfFlags(row.flags);
  if (medals) h.Medals = medalsToText(medals);
  if (tags) Object.assign(h, tags);
  return h;
}
