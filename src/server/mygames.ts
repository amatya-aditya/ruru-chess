/**
 * "My Games" from Lichess and Chess.com (`myGames` setting, only if enabled by the user): every `every` minutes
 * (default 10), newly finished games are added to the "My Games" database. On the first run (or with a new username),
 * games from the last 24 hours; afterwards only new ones. Several accounts per site, comma-separated. Full history
 * import fetches all older games page by page. Games already in the database are always skipped by URL.
 * Sync state is stored in APP_DIR/mygames.json.
 * Standard chess only (no Chess960, variants, or custom starting positions).
 */
import fs from 'node:fs';
import path from 'node:path';
import { cleanSiteUser } from '../core/social.ts';
import type { Router } from './http.ts';
import type { Library } from './library.ts';
import { APP_DIR } from './paths.ts';
import { chesscomJson, codeOf, lichessNdjson } from './watch.ts';

const STATE_FILE = path.join(APP_DIR, 'mygames.json');
/**
 * "Sync now": whenever the user wants (e.g. right after a game), 10s after the previous one (auto or manual)
 * only as a brake on double clicks; one sync is a few requests.
 */
export const MANUAL_COOLDOWN_MS = 10_000;

/** Auto-sync interval: the `myGames.every` setting in minutes (1–1440), default 10. */
export function everyMs(v: unknown): number {
  const m = Number((v as { every?: unknown } | null | undefined)?.every);
  return (Number.isFinite(m) && m >= 1 ? Math.min(1440, m) : 10) * 60_000;
}
/** First run: games from the last 24 hours. */
const FIRST = 24 * 3600_000;
/** Games per Lichess request: ~13s without an account (measured), well under the 1-minute request timeout. */
const LICHESS_PAGE = 100;
const SOURCES = ['lichess', 'chesscom'] as const;
type SourceName = (typeof SOURCES)[number];

/** One fetched page of PGNs and the cursor reached so sync can resume if interrupted. */
type Page = (pgn: string[], last: number) => void;

/** Accounts per site (one or more). */
export interface MyGames {
  lichess?: string[];
  chesscom?: string[];
}

interface Source {
  user: string;
  /** Lichess: createdAt of the last game; Chess.com: end_time (ms). */
  last: number;
  /** Previous cursor saved before a history import so regular sync never regresses. */
  prevLast?: number;
  /** True while a history import pass is active. */
  history?: boolean;
}

interface State {
  /** Per account ("lichess:name", "chesscom:name", lower case). */
  accounts?: Record<string, Source>;
  /** Old file, one account per site: sync continues from there, then it is deleted. */
  lichess?: Source;
  chesscom?: Source;
  /** Last check timestamp, number of games added, and error if any. */
  at?: number;
  added?: number;
  error?: string | null;
}

/** A site's usernames: one or more accounts separated by commas (invalid and duplicate ones dropped). */
export function siteUsers(v: unknown): string[] {
  if (typeof v !== 'string') return [];
  const out = new Map<string, string>();
  for (const part of v.split(',')) {
    const u = cleanSiteUser(part);
    if (u && !out.has(u.toLowerCase())) out.set(u.toLowerCase(), u);
  }
  return [...out.values()];
}

/** Sanitized setting (null: disabled). */
export function myGamesOf(v: unknown): MyGames | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const li = siteUsers(o.lichess);
  const cc = siteUsers(o.chesscom);
  return li.length || cc.length ? { ...(li.length ? { lichess: li } : {}), ...(cc.length ? { chesscom: cc } : {}) } : null;
}

const accountKey = (src: SourceName, user: string) => `${src}:${user.toLowerCase()}`;

function readState(stateFile = STATE_FILE): State {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8')) as State;
  } catch {
    return {};
  }
}

function writeState(s: State, stateFile = STATE_FILE): void {
  try {
    fs.writeFileSync(stateFile, JSON.stringify(s));
  } catch {
    /* will retry on the next check (risk of duplicates only if the state file is also lost) */
  }
}

/** Cutoff timestamp (ms) for a history import; null or <= 0 imports all games (0). */
export function historySinceMs(months: number | null | undefined, now = Date.now()): number {
  if (months == null || !Number.isFinite(months) || months <= 0) return 0;
  const clamped = Math.min(120, Math.max(1, Math.round(months)));
  const d = new Date(now);
  const cut = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  cut.setUTCMonth(cut.getUTCMonth() - clamped);
  return Math.max(0, cut.getTime());
}

/** Lichess: games since `since` (createdAt), standard time controls only, with clocks and opening, page by page. */
export async function fromLichess(user: string, since: number, page: Page, shouldStop?: () => boolean): Promise<void> {
  for (;;) {
    if (shouldStop?.()) return;
    const q = new URLSearchParams({
      since: String(since + 1),
      max: String(LICHESS_PAGE),
      pgnInJson: 'true',
      clocks: 'true',
      opening: 'true',
      sort: 'dateAsc',
      perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence',
    });
    const text = await lichessNdjson(`/api/games/user/${encodeURIComponent(user)}?${q}`);
    const pgn: string[] = [];
    let last = since;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const g = JSON.parse(line) as { createdAt?: number; variant?: string; pgn?: string };
        if (typeof g.createdAt === 'number') last = Math.max(last, g.createdAt);
        if (g.variant === 'standard' && typeof g.pgn === 'string' && g.pgn.trim()) pgn.push(g.pgn.trim());
      } catch {
        /* partial line */
      }
    }
    page(pgn, last);
    // done only when nothing newer came: Lichess's `max` is approximate (for 100 it returns 94–104), so a short page is not the end
    if (shouldStop?.() || last === since) return;
    since = last;
  }
}

const monthOf = (t: number): string => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Extracts sorted "YYYY/MM" archive months from Chess.com that may contain games after `since`. */
export function chesscomMonths(archives: string[], since: number): string[] {
  const from = monthOf(since);
  return archives
    .map((a) => /(\d{4}\/\d{2})\/?$/.exec(a)?.[1] ?? '')
    .filter((m) => m && m >= from)
    .sort();
}

/**
 * Chess.com: games finished after `since`, one monthly archive at a time.
 * For recent syncs checks the current (and previous) month; for older syncs uses the player's archive list.
 */
async function fromChesscom(user: string, since: number, page: Page, shouldStop?: () => boolean): Promise<void> {
  if (shouldStop?.()) return;
  const u = user.toLowerCase();
  const now = new Date();
  const prevStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const months =
    since < prevStart
      ? chesscomMonths((await chesscomJson<{ archives?: string[] }>(`/player/${u}/games/archives`))?.archives ?? [], since)
      : [...new Set([monthOf(since), monthOf(now.getTime())])];
  let last = since;
  for (const m of months) {
    if (shouldStop?.()) return;
    const d = await chesscomJson<{ games?: Array<{ end_time?: number; rules?: string; pgn?: string }> }>(`/player/${u}/games/${m}`);
    const games = (d?.games ?? []).filter((g) => Number(g.end_time) * 1000 > since).sort((a, b) => Number(a.end_time) - Number(b.end_time));
    const pgn: string[] = [];
    for (const g of games) {
      last = Math.max(last, Number(g.end_time) * 1000);
      if (g.rules === 'chess' && typeof g.pgn === 'string' && g.pgn.trim()) pgn.push(g.pgn.trim());
    }
    page(pgn, last);
  }
}

/** Unique URL of an online game: Link (Chess.com) or http(s) Site (Lichess). */
export function gameUrl(pgn: string): string | null {
  return /^\[Link "([^"]+)"\]/m.exec(pgn)?.[1] ?? /^\[Site "(https?:[^"]+)"\]/m.exec(pgn)?.[1] ?? null;
}

/**
 * Games not already in the database (`known`: its URLs, updated); games without a URL always go in. Checked on every
 * sync: the cursor in mygames.json can fall behind the database (interrupted between import and save, a second Ruru,
 * an older version) and duplicates would come back.
 */
export function freshGames(pgn: string[], known: Set<string>): string[] {
  return pgn.filter((p) => {
    const u = gameUrl(p);
    if (!u) return true;
    if (known.has(u)) return false;
    known.add(u);
    return true;
  });
}

/** Seconds until the next allowed manual sync (0: now). `lastStart` 0: none has run yet. */
export function syncCooldownSec(lastStart: number, now: number): number {
  return lastStart ? Math.max(0, Math.ceil((lastStart + MANUAL_COOLDOWN_MS - now) / 1000)) : 0;
}

export interface RegisterMyGamesOptions {
  fetchLichess?: (user: string, since: number) => Promise<{ pgn: string[]; last: number }>;
  fetchChesscom?: (user: string, since: number) => Promise<{ pgn: string[]; last: number }>;
  fetchLichessPages?: (user: string, since: number, page: Page, shouldStop: () => boolean) => Promise<void>;
  fetchChesscomPages?: (user: string, since: number, page: Page, shouldStop: () => boolean) => Promise<void>;
  stateFile?: string;
  /** Polling interval in ms (0 disables the background timer, useful in tests). */
  pollMs?: number;
}

export function registerMyGames(r: Router, lib: Library, opts: RegisterMyGamesOptions = {}): void {
  const fetchLi = opts.fetchLichessPages
    ? opts.fetchLichessPages
    : opts.fetchLichess
      ? async (user: string, since: number, page: Page) => {
          const got = await opts.fetchLichess!(user, since);
          page(got.pgn, got.last);
        }
      : fromLichess;
  const fetchCc = opts.fetchChesscomPages
    ? opts.fetchChesscomPages
    : opts.fetchChesscom
      ? async (user: string, since: number, page: Page) => {
          const got = await opts.fetchChesscom!(user, since);
          page(got.pgn, got.last);
        }
      : fromChesscom;
  const stateFile = opts.stateFile ?? STATE_FILE;
  const pollMs = opts.pollMs ?? 15_000;
  let running: Promise<number> | null = null;
  let importingHistory = false;
  let stopRequested = false;
  let lastCfg = '';
  /** When the last sync started (auto or manual). */
  let lastStart = 0;

  /** How many games the database has now (not a sum of imports: the user deletes and re-imports games). */
  const dbCount = (): number => {
    const target = lib.entries.find((e) => e.kind === 'mygames');
    try {
      return target ? lib.handle(target.id).db.count() : 0;
    } catch {
      return 0; // importing / converting
    }
  };

  const status = () => {
    const s = readState(stateFile);
    const cooldownSec = syncCooldownSec(lastStart, Date.now());
    return {
      on: Boolean(myGamesOf(lib.settings.myGames)),
      at: s.at ?? null,
      added: s.added ?? 0,
      total: dbCount(),
      error: s.error ?? null,
      running: Boolean(running),
      importingHistory: Boolean(running) && importingHistory,
      cooldownSec,
      nextAllowedAt: cooldownSec ? lastStart + MANUAL_COOLDOWN_MS : null,
    };
  };

  /** The saved cursor of an account: per-account entry, else the old one-account-per-site entry. */
  const sourceOf = (st: State, src: SourceName, user: string): Source | undefined =>
    st.accounts?.[accountKey(src, user)] ?? (st[src]?.user.toLowerCase() === user.toLowerCase() ? st[src] : undefined);

  const sync = async (): Promise<number> => {
    const cfg = myGamesOf(lib.settings.myGames);
    const target = lib.entries.find((e) => e.kind === 'mygames');
    if (!cfg || !target || !lib.addPgn) return 0;
    const addPgn = lib.addPgn;
    const st = readState(stateFile);
    const accounts = (st.accounts ??= {});
    importingHistory = SOURCES.some((src) => (cfg[src] ?? []).some((user) => sourceOf(st, src, user)?.history));
    let added = 0;
    let error: string | null = null;
    const shouldStop = () => stopRequested;
    /** The database's URLs, loaded when the first game arrives (most syncs bring none). */
    let known: Set<string> | null = null;
    for (const src of SOURCES)
      for (const user of cfg[src] ?? []) {
        const key = accountKey(src, user);
        const cur: Source = sourceOf(st, src, user) ?? { user, last: Date.now() - FIRST };
        const prevLast = cur.prevLast ?? 0;
        const endHistory = () => {
          cur.last = Math.max(cur.last, prevLast);
          delete cur.history;
          delete cur.prevLast;
        };
        if (stopRequested) {
          if (cur.history) endHistory();
          accounts[key] = cur;
          continue;
        }
        try {
          const isHistory = Boolean(cur.history);
          const page: Page = (pgn, last) => {
            const fresh = pgn.length ? freshGames(pgn, (known ??= lib.handle(target.id).db.gameUrls())) : [];
            if (fresh.length) added += addPgn(target.id, fresh.join('\n\n'));
            cur.last = last;
            accounts[key] = cur;
            st.added = added;
            writeState(st, stateFile);
            if (isHistory) r.broadcast('mygamesStatus', status());
          };
          await (src === 'lichess' ? fetchLi(user, cur.last, page, shouldStop) : fetchCc(user, cur.last, page, shouldStop));
          endHistory();
        } catch (e) {
          if (stopRequested) endHistory();
          else error = `${src}/${user}:${codeOf(e)}`;
        }
        accounts[key] = cur;
      }
    delete st.lichess;
    delete st.chesscom;
    st.at = Date.now();
    st.added = added;
    st.error = error;
    writeState(st, stateFile);
    if (added) r.broadcast('mygames', { added, name: target.name, dbId: target.id });
    return added;
  };

  /** One sync at a time. */
  const run = (): Promise<number> => {
    if (!running) {
      const cfg = myGamesOf(lib.settings.myGames);
      const target = lib.entries.find((e) => e.kind === 'mygames');
      if (!cfg || !target || !lib.addPgn) {
        r.broadcast('mygamesStatus', status());
        return Promise.resolve(0);
      }
      lastStart = Date.now();
      lastCfg = JSON.stringify(cfg);
      // the final status once `running` is cleared: otherwise it goes out with running: true and the button stays "syncing"
      running = sync().finally(() => {
        running = null;
        importingHistory = false;
        stopRequested = false;
        r.broadcast('mygamesStatus', status());
      });
      r.broadcast('mygamesStatus', status());
    }
    return running;
  };

  // keep clients in sync immediately whenever settings change (e.g. inline dialog save or My Games deleted)
  const prevOnSettings = lib.onSettingsChange;
  lib.onSettingsChange = (s) => {
    prevOnSettings?.(s);
    if (!myGamesOf(s.myGames) || !lib.entries.some((e) => e.kind === 'mygames')) lastStart = 0;
    r.broadcast('mygamesStatus', status());
  };

  // every `every` minutes, and immediately when the accounts change (checked every 15s, no network)
  if (pollMs > 0) {
    setInterval(() => {
      const cfg = JSON.stringify(myGamesOf(lib.settings.myGames));
      const changed = cfg !== lastCfg;
      lastCfg = cfg;
      if (cfg === 'null') return;
      if (changed || Date.now() - lastStart >= everyMs(lib.settings.myGames)) {
        void run().catch(() => {});
      }
    }, pollMs).unref();
  }

  r.get('/api/mygames', () => status());
  // 10s after the previous sync (or coalesces with an active one): never double calls to Lichess / Chess.com
  r.post('/api/mygames/sync', async () => {
    if (!running && syncCooldownSec(lastStart, Date.now())) return { ...status(), added: 0, cooldown: true };
    const added = await run();
    return { ...status(), added };
  });
  // History import over a chosen period (existing games are skipped by URL); replies immediately and streams progress
  r.post('/api/mygames/history', async (req) => {
    const cfg = myGamesOf(lib.settings.myGames);
    const target = lib.entries.find((e) => e.kind === 'mygames');
    if (!cfg || !target) return status();
    await running?.catch(() => {});
    const rawMonths = (req?.body as { months?: unknown } | undefined)?.months;
    const months = typeof rawMonths === 'number' && Number.isFinite(rawMonths) ? rawMonths : null;
    const since = historySinceMs(months);
    const st = readState(stateFile);
    const accounts = (st.accounts ??= {});
    for (const src of SOURCES)
      for (const user of cfg[src] ?? []) {
        const existing = sourceOf(st, src, user);
        const prevLast = existing ? Math.max(existing.last, existing.prevLast ?? 0) : 0;
        accounts[accountKey(src, user)] = { user, last: since, prevLast, history: true };
      }
    st.added = 0;
    st.error = null;
    stopRequested = false;
    importingHistory = true;
    writeState(st, stateFile);
    void run().catch(() => {});
    return status();
  });
  // Stops an active history import cleanly between pages/months while keeping games already imported
  r.post('/api/mygames/stop', () => {
    if (running) {
      stopRequested = true;
      r.broadcast('mygamesStatus', status());
    }
    return status();
  });
}
