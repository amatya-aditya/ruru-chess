/**
 * "Opponent Prep" (persistent tab next to Watch Live): games of a player from three sources (FIDE / OTB,
 * Lichess, Chess.com) are merged into one database "Opponent - <name>", under a unified player name (so the player dossier
 * and search find them once). Then a report is generated: score by color and time control, Elo, repertoire tree as White /
 * Black (from their side), and recent games.
 * - OTB: from all local databases combined, without per-database selection (prepPlayers.ts). No online source exists for a
 *   player's OTB games: FIDE does not publish games and Lichess's FIDE player tournaments page has no API (and sits behind
 *   a Cloudflare check). Lichess only resolves who a FIDE ID belongs to.
 * - Filters (period, total limit, color, time controls, rated) apply across all three sources. Sources are fetched in
 *   parallel (one request at a time per site), deduplicated, share the limit, and are written newest-first.
 * - Abort or error: everything downloaded so far is kept, and a source's "fetched-up-to" cursor advances only on completion
 *   (otherwise "Update" would skip older games that had not been fetched yet).
 * - Update: only new games (Lichess by createdAt, Chess.com by end_time, local by unseen ids).
 * - Prep catalog: APP_DIR/prep.json. Progress pushed to windows via SSE `prep`.
 * - Standard chess only (no Chess960, variants, or from-position games).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Position, START_FEN } from '../core/chess.ts';
import { decodeGame, encodeGame, replayMainline, tokenToMove } from '../core/codec.ts';
import { parseGames, writeGame } from '../core/pgn.ts';
import {
  GameSet,
  PREP_DEFAULTS,
  PREP_PICK_SPEEDS,
  PREP_SOURCES,
  PREP_SPEEDS,
  addLine,
  cleanPlayerName,
  inPeriod,
  newRoot,
  periodStart,
  prepSource,
  pruneTree,
  renameInPgn,
  sameName,
  shareLimit,
  siteGameKey,
  type FidePlayer,
  type GameId,
  type OtbSuggestion,
  type PrepInfo,
  type PrepNode,
  type PrepOpts,
  type PrepOtb,
  type PrepProgress,
  type PrepSource,
  type PrepSourceProgress,
  type PrepSpeed,
} from '../core/prep.ts';
import { cleanSiteUser } from '../core/social.ts';
import type { Router } from './http.ts';
import { HttpError, type Library } from './library.ts';
import { APP_DIR } from './paths.ts';
import { findOtb, gameSpeeds, mainMoves, otbDbs, searchPlayers } from './prepPlayers.ts';
import { formatPgnDate } from './text.ts';
import { chesscomJson, codeOf, lichessCached, lichessStream } from './watch.ts';

const STATE_FILE = path.join(APP_DIR, 'prep.json');
/** depth of the repertoire tree (plies) */
const TREE_PLIES = 16;
/** per-site limit when the user chooses "all" (protects against accounts with hundreds of thousands of games) */
const HARD_MAX = 20_000;
/** Lichess does not accept an earlier `since` */
const LICHESS_EPOCH = 1356998400070;

/** Prep entry as persisted on disk. */
interface Prep extends PrepInfo {
  /** legacy format (single database, single name): migrated to `locals` */
  local?: { dbId: string; player: string };
  /** Lichess: createdAt of the most recent game; Chess.com: end_time (ms) */
  li?: number;
  cc?: number;
  /** initial fetch completed across all sources */
  done?: boolean;
  /** local: per source database, the ids already seen (imported, duplicate, or filtered out) */
  localSeen?: Record<string, number[]>;
  /** legacy format: ids of the single database */
  localIds?: number[];
}

const trimFide = (x: any): FidePlayer | null =>
  x && Number.isInteger(x.id) && typeof x.name === 'string'
    ? {
        id: x.id,
        name: cleanPlayerName(x.name),
        federation: String(x.federation ?? ''),
        year: Number.isInteger(x.year) ? x.year : null,
        title: typeof x.title === 'string' ? x.title : null,
        ...(x.standard ? { standard: Number(x.standard) } : {}),
        ...(x.rapid ? { rapid: Number(x.rapid) } : {}),
        ...(x.blitz ? { blitz: Number(x.blitz) } : {}),
      }
    : null;

/** Migrate legacy preps to the new format: one local database with one name, filters without color. */
function upgrade(p: Prep): Prep {
  const opts: PrepOpts = { ...p.opts, color: p.opts.color ?? 'both' };
  if (!p.local || p.locals) return { ...p, opts };
  const { local, localIds, ...rest } = p;
  return { ...rest, opts, locals: [{ dbId: local.dbId, players: [local.player] }], localSeen: { [local.dbId]: localIds ?? [] } };
}

function readAll(): Prep[] {
  try {
    const v = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Prep[];
    return Array.isArray(v) ? v.map(upgrade) : [];
  } catch {
    return [];
  }
}

function writeAll(list: Prep[]): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(list));
  } catch {
    /* no file yet: prep lives only for this session */
  }
}

/** Lichess time controls (perfType) mapped to our own. */
const LICHESS_PERF: Record<PrepSpeed, string> = { bullet: 'ultraBullet,bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'correspondence' };
/** Chess.com time_class mapping. */
const CC_CLASS: Record<string, PrepSpeed> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', daily: 'daily' };

function cleanOpts(v: unknown): PrepOpts {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const speeds = PREP_PICK_SPEEDS.filter((s) => Array.isArray(o.speeds) && o.speeds.includes(s));
  const num = (x: unknown, fallback: number, top: number) => (typeof x === 'number' && x >= 0 ? Math.min(top, Math.floor(x)) : fallback);
  const after = typeof o.after === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.after) && !Number.isNaN(Date.parse(o.after)) ? o.after : undefined;
  return {
    speeds: speeds.length ? speeds : PREP_DEFAULTS.speeds,
    months: after ? 0 : num(o.months, PREP_DEFAULTS.months, 240),
    ...(after ? { after } : {}),
    max: num(o.max, PREP_DEFAULTS.max, HARD_MAX),
    rated: o.rated !== false,
    color: o.color === 'white' || o.color === 'black' ? o.color : 'both',
  };
}

function cleanOtb(v: unknown): PrepOtb | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 120) : '';
  if (!name) return undefined;
  const id = Number(o.fideId);
  const extra = Array.isArray(o.extra) ? o.extra.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  return { name, ...(Number.isSafeInteger(id) && id > 0 ? { fideId: id } : {}), ...(extra.length ? { extra } : {}) };
}

/** Same opponent: same Lichess, same Chess.com, and same OTB player (or none of them), case-insensitive. */
export function sameOpponent(a: Pick<PrepInfo, 'lichess' | 'chesscom' | 'otb'>, b: Pick<PrepInfo, 'lichess' | 'chesscom' | 'otb'>): boolean {
  const low = (s: string | undefined) => (s ?? '').trim().toLowerCase();
  const otb = (o: PrepOtb | undefined) => (o?.fideId ? `#${o.fideId}` : low(o?.name));
  return low(a.lichess) === low(b.lichess) && low(a.chesscom) === low(b.chesscom) && otb(a.otb) === otb(b.otb);
}

/** Game ready to be inserted into the prep database. */
interface Candidate extends GameId {
  /** for sorting newest-first */
  time: number;
  pgn: () => string;
}

/** Everything a source needs while reading. */
interface Fetch {
  signal: AbortSignal;
  start: { day: number; ms: number };
  /** filled as it reads, so on abort whatever arrived is preserved */
  out: Candidate[];
  report: (found: number, month?: string) => void;
}

const dayOfMs = (ms: number) => {
  const d = new Date(ms);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
};
const msOfDay = (day: number) => (day >= 10000 ? Date.UTC(Math.floor(day / 10000), Math.max(0, (Math.floor(day / 100) % 100) - 1), day % 100 || 1) : 0);

/** Site game with unified player name (null: no moves or malformed). */
function onlineGame(raw: string, user: string, name: string, time: number): Candidate | null {
  const pgn = renameInPgn(raw.trim(), user, name);
  const game = parseGames(pgn)[0]?.game;
  if (!game) return null;
  const moves = mainMoves(encodeGame(game).tokens);
  if (!moves.length) return null;
  const h = game.headers;
  const color = h.WhiteAccount ? 'white' : 'black';
  const result = h.Result === '1-0' ? 1 : h.Result === '1/2-1/2' ? 2 : h.Result === '0-1' ? 3 : 0;
  return { color, opp: (color === 'white' ? h.Black : h.White) ?? '', date: dayOfMs(time), result, moves, key: siteGameKey(h), time, pgn: () => pgn };
}

/** A request that does not accept an abort signal: "Stop" does not wait for it. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('aborted'));
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export function registerPrep(r: Router, lib: Library): void {
  const running = new Map<string, { ac: AbortController; progress: PrepProgress }>();
  const send = (p: PrepProgress) => r.broadcast('prep', p);

  /** Preps whose database still exists. */
  const list = (): Prep[] => readAll().filter((p) => lib.entries.some((e) => e.id === p.dbId));
  const save = (p: Prep) => {
    const all = readAll().filter((x) => x.id !== p.id);
    all.unshift(p);
    writeAll(all);
  };
  const find = (id: string): Prep => {
    const p = list().find((x) => x.id === id);
    if (!p) throw new HttpError(404, 'Η προετοιμασία δεν βρέθηκε (μήπως σβήστηκε η βάση της;)');
    return p;
  };

  /** Databases searched for FIDE / OTB (excluding prep databases). */
  const searchable = () => otbDbs(lib, new Set(readAll().map((p) => p.dbId)));

  /** Lichess: ndjson stream with PGN, newest-first; color, time controls, and rated are filtered server-side. */
  async function fromLichess(p: Prep, f: Fetch): Promise<number> {
    const o = p.opts;
    const since = Math.max(p.li ? p.li + 1 : 0, f.start.ms);
    const limit = o.max || HARD_MAX;
    const q = new URLSearchParams({
      max: String(limit),
      pgnInJson: 'true',
      clocks: 'true',
      opening: 'true',
      sort: 'dateDesc',
      perfType: o.speeds.map((s) => LICHESS_PERF[s]).join(','),
    });
    if (since) q.set('since', String(Math.max(LICHESS_EPOCH, Math.floor(since))));
    if (o.rated) q.set('rated', 'true');
    if (o.color !== 'both') q.set('color', o.color);
    let last = p.li ?? 0;
    // Lichess does not always honor max (e.g. 50 for max=30): enforce the limit here too
    await lichessStream(`/api/games/user/${encodeURIComponent(p.lichess!)}?${q}`, f.signal, (line) => {
      try {
        const g = JSON.parse(line) as { createdAt?: number; variant?: string; pgn?: string; initialFen?: string };
        if (typeof g.createdAt !== 'number') return;
        last = Math.max(last, g.createdAt);
        if (g.variant !== 'standard' || g.initialFen || typeof g.pgn !== 'string') return;
        const c = onlineGame(g.pgn, p.lichess!, p.name, g.createdAt);
        if (!c) return;
        f.out.push(c);
        f.report(f.out.length);
        if (f.out.length >= limit) return 'stop';
      } catch {
        /* partial line or malformed game */
      }
    });
    return last;
  }

  /** Chess.com: monthly archives one by one, newest-first, up to the limit or period. */
  async function fromChesscom(p: Prep, f: Fetch): Promise<number> {
    const o = p.opts;
    const user = p.chesscom!.toLowerCase();
    const arch = await abortable(chesscomJson<{ archives?: string[] }>(`/player/${user}/games/archives`), f.signal);
    if (!arch) throw new HttpError(404, 'notfound');
    let last = p.cc ?? 0;
    // Chess.com has no classical time-control category
    if (!o.speeds.some((s) => s !== 'classical')) return last;
    const since = Math.max(p.cc ? p.cc + 1 : 0, f.start.ms);
    const months = (arch.archives ?? [])
      .map((u) => /\/games\/(\d{4})\/(\d{2})$/.exec(u))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => ({ key: `${m[1]}/${m[2]}`, end: Date.UTC(Number(m[1]), Number(m[2]), 1) }))
      .filter((m) => m.end > since)
      .reverse();
    const limit = o.max || HARD_MAX;
    type CcArchived = { end_time?: number; rules?: string; rated?: boolean; time_class?: string; pgn?: string; initial_setup?: string; white?: { username?: string } };
    for (const m of months) {
      if (f.signal.aborted || f.out.length >= limit) break;
      f.report(f.out.length, m.key);
      const d = await abortable(chesscomJson<{ games?: CcArchived[] }>(`/player/${user}/games/${m.key}`), f.signal);
      const games = (d?.games ?? []).sort((a, b) => Number(b.end_time) - Number(a.end_time));
      for (const g of games) {
        const end = Number(g.end_time) * 1000;
        if (!(end >= since)) continue;
        last = Math.max(last, end);
        if (g.rules !== 'chess' || typeof g.pgn !== 'string' || !g.pgn.trim()) continue;
        if (g.initial_setup && g.initial_setup !== START_FEN) continue;
        if (!o.speeds.includes(CC_CLASS[g.time_class ?? ''] ?? 'rapid')) continue;
        if (o.rated && g.rated === false) continue;
        if (o.color !== 'both' && (g.white?.username?.toLowerCase() === user) !== (o.color === 'white')) continue;
        const c = onlineGame(g.pgn, p.chesscom!, p.name, end);
        if (!c) continue;
        f.out.push(c);
        if (f.out.length >= limit) break;
      }
    }
    f.report(f.out.length);
    return last;
  }

  /**
   * OTB from all databases, with the same filters. A game whose copy was already seen is not added again (even if
   * another database provides it now). Legacy preps keep their original databases and names, without filters.
   */
  async function fromOtb(p: Prep, f: Fetch): Promise<{ seen: Record<string, number[]>; fideId?: number }> {
    const o = p.opts;
    const old = !p.otb;
    const { games, match } = await findOtb(searchable(), p.otb ?? { name: p.name }, f.signal, old ? p.locals : undefined);
    if (f.signal.aborted) return { seen: {} };
    const before = new Map(Object.entries(p.localSeen ?? {}).map(([db, ids]) => [db, new Set(ids)]));
    const seen = new Map([...before].map(([db, ids]) => [db, new Set(ids)]));
    for (const g of games) {
      let known = false;
      for (const c of g.copies) {
        if (before.get(c.dbId)?.has(c.id)) known = true;
        if (!seen.has(c.dbId)) seen.set(c.dbId, new Set());
        seen.get(c.dbId)!.add(c.id);
      }
      if (known) continue;
      const h = g.game.headers;
      if (!old) {
        if (o.color !== 'both' && g.color !== o.color) continue;
        if (!inPeriod(g.date, f.start.day)) continue;
        if (!gameSpeeds(h).some((s) => o.speeds.includes(s))) continue;
        // OTB games lack a rated tag: only explicitly casual ones are excluded
        if (o.rated && /^casual\b/i.test(h.Event ?? '')) continue;
      }
      f.out.push({
        color: g.color,
        opp: g.opp,
        date: g.date,
        result: g.result,
        moves: g.moves,
        key: g.key,
        time: msOfDay(g.date),
        pgn: () => {
          const game = decodeGame(g.game.tokens, g.game.comments, START_FEN);
          game.headers = { ...game.headers, ...h, [g.color === 'white' ? 'White' : 'Black']: p.name };
          if (g.date !== g.game.row.date) game.headers.Date = formatPgnDate(g.date);
          return writeGame(game);
        },
      });
    }
    f.report(f.out.length);
    return { seen: Object.fromEntries([...seen].map(([db, ids]) => [db, [...ids]])), fideId: match.fideId };
  }

  async function run(p: Prep, ac: AbortController): Promise<void> {
    const active = PREP_SOURCES.filter((s) => (s === 'otb' ? p.otb || p.locals?.length : p[s]));
    const states = new Map<PrepSource, PrepSourceProgress>(active.map((s) => [s, { state: 'running', found: 0 }]));
    const progress: PrepProgress = { id: p.id, phase: 'running', added: 0, sources: Object.fromEntries(states) };
    running.set(p.id, { ac, progress });
    send(progress);
    // not one SSE per game: up to 5 per second
    let timer: NodeJS.Timeout | undefined;
    const sendSoon = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        send(progress);
      }, 200);
    };
    const start = periodStart(p.opts);
    const got: Record<PrepSource, Candidate[]> = { otb: [], lichess: [], chesscom: [] };
    const next: { li?: number; cc?: number; seen?: Record<string, number[]> } = {};
    let fideId = p.otb?.fideId ?? p.fide?.id;
    try {
      await Promise.all(
        active.map(async (src) => {
          const state = states.get(src)!;
          const f: Fetch = {
            signal: ac.signal,
            start,
            out: got[src],
            report: (found, month) => {
              state.found = found;
              state.month = month;
              sendSoon();
            },
          };
          try {
            if (src === 'lichess') {
              const last = await fromLichess(p, f);
              if (!ac.signal.aborted) next.li = last;
            } else if (src === 'chesscom') {
              const last = await fromChesscom(p, f);
              if (!ac.signal.aborted) next.cc = last;
            } else {
              const r = await fromOtb(p, f);
              if (!ac.signal.aborted) next.seen = r.seen;
              fideId ??= r.fideId;
            }
            state.state = ac.signal.aborted ? 'cancelled' : 'done';
          } catch (e) {
            if (ac.signal.aborted) state.state = 'cancelled';
            else {
              state.state = 'error';
              // a database error message is not an error code
              state.error = src === 'otb' ? 'failed' : codeOf(e);
              if (src === 'otb') console.error('Προετοιμασία, OTB:', e);
            }
          }
          state.found = got[src].length;
          delete state.month;
          sendSoon();
        }),
      );

      // deduplicate: existing database games first, then OTB, Lichess, Chess.com
      const target = lib.handle(p.dbId).db;
      const set = new GameSet<GameId>();
      let existing = 0;
      for (const id of target.search({ deleted: false })) {
        const g = target.getGame(id);
        if (!g) continue;
        existing++;
        const white = sameName(g.headers.White, p.name);
        set.add({ color: white ? 'white' : 'black', opp: white ? g.row.black : g.row.white, date: g.row.date, result: g.row.result, moves: mainMoves(g.tokens), key: siteGameKey(g.headers) });
      }
      const fresh = active.map((src) => got[src].filter((g) => !set.add(g)).sort((a, b) => b.time - a.time));

      // total limit; a source cut off mid-way keeps its share for the next attempt
      const finished = p.done ?? p.at > 0;
      const unfinished = active.map((src) => {
        const s = states.get(src)!;
        return s.state !== 'done' && s.error !== 'notfound';
      });
      const room = p.opts.max ? Math.max(0, finished ? p.opts.max : p.opts.max - existing) : null;
      const quota = room === null ? fresh.map((x) => x.length) : shareLimit(fresh.map((x, i) => (unfinished[i] ? Infinity : x.length)), room);
      const picked = active.flatMap((src, i) => fresh[i].slice(0, quota[i]).map((g) => ({ src, g }))).sort((a, b) => b.g.time - a.g.time);
      if (picked.length && lib.addPgn) {
        // in chunks, to avoid one huge transaction
        for (let i = 0; i < picked.length; i += 500) progress.added += lib.addPgn(p.dbId, picked.slice(i, i + 500).map((x) => x.g.pgn()).join('\n\n'));
        for (const { src } of picked) p.counts[src === 'otb' ? 'local' : src]++;
      }

      if (next.li !== undefined) p.li = next.li;
      if (next.cc !== undefined) p.cc = next.cc;
      if (next.seen) p.localSeen = next.seen;
      p.done = finished || !unfinished.includes(true);
      if (fideId && !ac.signal.aborted) {
        try {
          const f = trimFide(await abortable(lichessCached(`/api/fide/player/${fideId}`), ac.signal));
          if (f) p.fide = f;
        } catch {
          /* keep Elo ratings from the previous run */
        }
      }
      p.at = Date.now();
      const errors = [...states].flatMap(([src, s]) => (s.error ? [`${src}:${s.error}`] : []));
      p.error = errors.length ? errors.join(' ') : null;
      // if removed from the list while running, do not re-add it
      if (readAll().some((x) => x.id === p.id)) save(p);
      if (progress.added) r.broadcast('db', { id: p.dbId });
      progress.phase = ac.signal.aborted ? 'cancelled' : 'done';
    } catch (e) {
      console.error('Προετοιμασία:', e);
      progress.phase = 'error';
    } finally {
      clearTimeout(timer);
      running.delete(p.id);
      send(progress);
    }
  }

  // -------------------------------------------------------------------------
  // report

  function report(p: Prep) {
    const gdb = lib.handle(p.dbId).db;
    const tree = { white: newRoot(), black: newRoot() };
    const score = { white: [0, 0, 0], black: [0, 0, 0] };
    const bySpeed = new Map<PrepSpeed, number[]>();
    const bySource = new Map<string, number>();
    const ratings = new Map<string, { source: string; speed: PrepSpeed; elo: number; date: number }>();
    const opponents = new Map<string, number[]>();
    const recent: Array<{ id: number; at: string; color: 'white' | 'black'; opp: string; oppElo: number; elo: number; res: number | null; date: number; speed: PrepSpeed; source: string; opening: string; event: string }> = [];
    let total = 0;
    let first = 0;
    let lastDate = 0;
    const pos = Position.start();
    for (const id of gdb.search({ deleted: false })) {
      const g = gdb.getGame(id);
      if (!g) continue;
      const h = g.headers;
      const color: 'white' | 'black' | null = sameName(h.White, p.name) ? 'white' : sameName(h.Black, p.name) ? 'black' : null;
      if (!color) continue;
      total++;
      const res = g.row.result === 1 ? (color === 'white' ? 1 : 0) : g.row.result === 3 ? (color === 'white' ? 0 : 1) : g.row.result === 2 ? 0.5 : null;
      const slot = res === 1 ? 0 : res === 0.5 ? 1 : res === 0 ? 2 : -1;
      const date = g.row.date || 0;
      if (date && (!first || date < first)) first = date;
      if (date > lastDate) lastDate = date;
      // online only if they have a site id: OTB databases also record "chess.com INT" as site (FIDE Elo, times in minutes)
      const source = siteGameKey(h) ? prepSource(h) : 'otb';
      const speed = gameSpeeds(h)[0] ?? 'classical';
      bySource.set(source, (bySource.get(source) ?? 0) + 1);
      if (slot >= 0) {
        score[color][slot]++;
        const s = bySpeed.get(speed) ?? [0, 0, 0];
        s[slot]++;
        bySpeed.set(speed, s);
      } else if (!bySpeed.has(speed)) bySpeed.set(speed, [0, 0, 0]);
      const elo = color === 'white' ? g.row.welo : g.row.belo;
      const rk = `${source}:${speed}`;
      if (elo && (!ratings.has(rk) || date >= ratings.get(rk)!.date)) ratings.set(rk, { source, speed, elo, date });
      const opp = color === 'white' ? g.row.black : g.row.white;
      if (slot >= 0) {
        const o = opponents.get(opp) ?? [0, 0, 0];
        o[slot]++;
        opponents.set(opp, o);
      }
      recent.push({ id, at: h.UTCTime ?? h.EndTime ?? '', color, opp, oppElo: color === 'white' ? g.row.belo : g.row.welo, elo, res, date, speed, source, opening: h.Opening ?? '', event: g.row.event });
      if (g.fen) continue;
      const sans: string[] = [];
      try {
        replayMainline(g.tokens, pos, null, (pp, ply, next) => {
          if (ply >= TREE_PLIES || next === 0xffff) return true;
          sans.push(pp.san(tokenToMove(pp, next)));
          return false;
        });
      } catch {
        /* malformed game: keep whatever moves were parsed */
      }
      addLine(tree[color], sans, res, date);
    }
    recent.sort((a, b) => b.date - a.date || b.at.localeCompare(a.at) || b.id - a.id);
    const speeds = PREP_SPEEDS.filter((s) => bySpeed.has(s)).map((s) => ({ speed: s, w: bySpeed.get(s)![0], d: bySpeed.get(s)![1], l: bySpeed.get(s)![2] }));
    return {
      prep: p,
      games: total,
      first,
      last: lastDate,
      sources: Object.fromEntries(bySource),
      score,
      speeds,
      ratings: [...ratings.values()].sort((a, b) => b.date - a.date),
      opponents: [...opponents.entries()]
        .map(([name, s]) => ({ name, w: s[0], d: s[1], l: s[2] }))
        .sort((a, b) => b.w + b.d + b.l - (a.w + a.d + a.l))
        .slice(0, 10),
      tree: { white: pruneTree(tree.white), black: pruneTree(tree.black) } as { white: PrepNode; black: PrepNode },
      recent: recent.slice(0, 30),
    };
  }

  // -------------------------------------------------------------------------
  // API

  r.get('/api/prep', () => ({ preps: list(), running: [...running.values()].map((x) => x.progress) }));

  r.post('/api/prep/start', (req) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    let p: Prep;
    if (typeof b.id === 'string') {
      // update: same sources and filters, only new games
      const old = find(b.id);
      if (running.has(old.id)) throw new HttpError(409, 'Η προετοιμασία τρέχει ήδη');
      p = { ...old, counts: { ...old.counts } };
    } else {
      const user = (v: unknown, site: string): string | undefined => {
        if (typeof v !== 'string' || !v.trim()) return undefined;
        const clean = cleanSiteUser(v);
        if (!clean) throw new HttpError(400, `Το username του ${site} δεν είναι έγκυρο`);
        return clean;
      };
      const lichess = user(b.lichess, 'Lichess');
      const chesscom = user(b.chesscom, 'Chess.com');
      const otb = cleanOtb(b.otb);
      if (!lichess && !chesscom && !otb) throw new HttpError(400, 'Συμπλήρωσε ένα πεδίο: FIDE / OTB, Lichess ή Chess.com');
      const name = cleanPlayerName(otb?.name ?? '') || lichess || chesscom!;
      const opts = cleanOpts(b.opts);
      const isEmpty = (x: Prep) => !lib.handle(x.dbId).db.search({ deleted: false }).length;
      // same opponent (same sources) already exists: with identical filters update it instead of creating a duplicate prep
      const same = list().find((x) => !running.has(x.id) && sameOpponent(x, { lichess, chesscom, otb }));
      if (same && JSON.stringify(same.opts) === JSON.stringify(opts)) {
        p = { ...same, counts: { ...same.counts } };
        void run(p, new AbortController());
        return { prep: p };
      }
      // "filters changed", or same opponent with no games: reuse the same database, not "Opponent - ... (2)", "(3)"
      const prev = typeof b.replace === 'string' ? list().find((x) => x.id === b.replace) : same;
      const reuse = prev && !running.has(prev.id) && isEmpty(prev) ? prev : undefined;
      const title = `Αντίπαλος - ${name}`;
      const entry = reuse ? lib.rename(reuse.dbId, title) : lib.create(title);
      p = {
        id: reuse?.id ?? crypto.randomUUID().slice(0, 10),
        name,
        dbId: entry.id,
        lichess,
        chesscom,
        otb,
        opts,
        counts: { lichess: 0, chesscom: 0, local: 0 },
        at: 0,
        done: false,
      };
      save(p);
      r.broadcast('db', { id: entry.id });
    }
    void run(p, new AbortController());
    return { prep: p };
  });

  /** The FIDE / OTB field: name → database players; FIDE ID → player from Lichess (names are not sent). */
  r.get('/api/prep/players', async (req): Promise<OtbSuggestion[]> => {
    const q = (req.query.get('q') ?? '').trim();
    if (!/^\d+$/.test(q)) return searchPlayers(searchable(), q);
    if (q.length < 4 || q.length > 10) return [];
    try {
      const f = trimFide(await lichessCached(`/api/fide/player/${q}`));
      return f ? [{ name: f.name, fideId: f.id, games: 0, maxElo: f.standard ?? 0, first: 0, last: 0, fide: f }] : [];
    } catch (e) {
      if (codeOf(e) === 'notfound') return [];
      throw new HttpError(502, codeOf(e));
    }
  });

  /** The selected player: game count, source databases, and player names. */
  r.post('/api/prep/player', async (req) => {
    const who = cleanOtb(req.body);
    if (!who) throw new HttpError(400, 'Λείπει το όνομα του παίκτη');
    return (await findOtb(searchable(), who)).match;
  });

  r.post('/api/prep/:id/cancel', (req) => {
    running.get(req.params.id)?.ac.abort();
    return { ok: true };
  });

  // the report is only recomputed when the database (games) or the prep (update) changes
  const reports = new Map<string, { key: string; data: ReturnType<typeof report> }>();
  r.get('/api/prep/:id/report', (req) => {
    const p = find(req.params.id);
    const key = `${p.at}:${lib.handle(p.dbId).db.count()}`;
    const hit = reports.get(p.id);
    if (hit && hit.key === key) return hit.data;
    const data = report(p);
    reports.set(p.id, { key, data });
    if (reports.size > 20) reports.delete(reports.keys().next().value!);
    return data;
  });

  /**
   * Remove from the catalog (the database remains; the user can delete it from Databases). `emptyDb`: its database
   * has no games, so the page deletes it to avoid leaving an empty "Opponent - ..." database.
   */
  r.post('/api/prep/:id/forget', (req) => {
    running.get(req.params.id)?.ac.abort();
    const p = readAll().find((x) => x.id === req.params.id);
    writeAll(readAll().filter((x) => x.id !== req.params.id));
    const empty = !!p && !running.has(p.id) && lib.entries.some((e) => e.id === p.dbId) && !lib.handle(p.dbId).db.search({ deleted: false }).length;
    return { ok: true, emptyDb: empty ? p.dbId : null };
  });
}
