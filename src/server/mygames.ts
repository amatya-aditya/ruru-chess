/**
 * «Οι παρτίδες μου» από Lichess και Chess.com (ρύθμιση `myGames`, μόνο αν την ανοίξει ο χρήστης): κάθε `every` λεπτά (προεπιλογή 10) οι νέες
 * τελειωμένες παρτίδες του μπαίνουν στη βάση «Οι παρτίδες μου». Την πρώτη φορά (ή με νέο username) όσες έπαιξε τις
 * τελευταίες 24 ώρες· μετά μόνο οι καινούργιες. Πού έμεινε ο συγχρονισμός: APP_DIR/mygames.json.
 * Μόνο κλασικό σκάκι (όχι Chess960, παραλλαγές ή παρτίδες από θέση).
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
 * «Συγχρονισμός τώρα»: όποτε θέλει ο χρήστης (π.χ. μόλις τελείωσε μια παρτίδα), με 10″ από τον προηγούμενο
 * (αυτόματο ή χειροκίνητο) μόνο ως φρένο στα διπλά κλικ· ένας συγχρονισμός είναι λίγα αιτήματα.
 */
export const MANUAL_COOLDOWN_MS = 10_000;

/** Κάθε πόσο ο αυτόματος συγχρονισμός: η ρύθμιση `myGames.every` σε λεπτά (1–1440), προεπιλογή 10. */
export function everyMs(v: unknown): number {
  const m = Number((v as { every?: unknown } | null | undefined)?.every);
  return (Number.isFinite(m) && m >= 1 ? Math.min(1440, m) : 10) * 60_000;
}
/** την πρώτη φορά: οι παρτίδες των τελευταίων 24 ωρών */
const FIRST = 24 * 3600_000;
const SOURCES = ['lichess', 'chesscom'] as const;
type SourceName = (typeof SOURCES)[number];

/** Οι λογαριασμοί ανά site (ένας ή περισσότεροι). */
export interface MyGames {
  lichess?: string[];
  chesscom?: string[];
}

interface Source {
  user: string;
  /** Lichess: createdAt της τελευταίας παρτίδας· Chess.com: end_time (ms) */
  last: number;
}

interface State {
  /** ανά λογαριασμό («lichess:όνομα», «chesscom:όνομα», πεζά) */
  accounts?: Record<string, Source>;
  /** παλιό αρχείο, ένας λογαριασμός ανά site: ο συγχρονισμός συνεχίζει από εκεί και μετά σβήνεται */
  lichess?: Source;
  chesscom?: Source;
  /** τελευταίος έλεγχος, πόσες μπήκαν τότε, σφάλμα */
  at?: number;
  added?: number;
  error?: string | null;
}

/** Τα username ενός site: ένας ή περισσότεροι λογαριασμοί χωρισμένοι με κόμμα (οι άκυροι και οι διπλοί φεύγουν). */
export function siteUsers(v: unknown): string[] {
  if (typeof v !== 'string') return [];
  const out = new Map<string, string>();
  for (const part of v.split(',')) {
    const u = cleanSiteUser(part);
    if (u && !out.has(u.toLowerCase())) out.set(u.toLowerCase(), u);
  }
  return [...out.values()];
}

/** Η ρύθμιση, καθαρή (null: κλειστή). */
export function myGamesOf(v: unknown): MyGames | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const li = siteUsers(o.lichess);
  const cc = siteUsers(o.chesscom);
  return li.length || cc.length ? { ...(li.length ? { lichess: li } : {}), ...(cc.length ? { chesscom: cc } : {}) } : null;
}

const accountKey = (src: SourceName, user: string) => `${src}:${user.toLowerCase()}`;

function readState(): State {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as State;
  } catch {
    return {};
  }
}

function writeState(s: State): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(s));
  } catch {
    /* θα ξαναδοκιμάσει στον επόμενο έλεγχο (με κίνδυνο διπλών μόνο αν χαθεί και το αρχείο) */
  }
}

/** παρτίδες ανά αίτημα στο Lichess: ~13″ χωρίς λογαριασμό (μετρημένο), μακριά από το όριο του 1′ του αιτήματος */
const LICHESS_PAGE = 100;
/** Μία σελίδα: τα PGN της και ως πού φτάσαμε (ο συγχρονισμός συνεχίζει από εκεί, και μετά από διακοπή). */
type Page = (pgn: string[], last: number) => void;

/** Lichess: οι παρτίδες από το `since` (createdAt), μόνο κλασικές ταχύτητες, με ρολόγια και άνοιγμα· ανά σελίδα. */
export async function fromLichess(user: string, since: number, page: Page): Promise<void> {
  for (;;) {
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
        /* μισή γραμμή */
      }
    }
    page(pgn, last);
    // τέλος μόνο όταν δεν ήρθε τίποτα νεότερο: το `max` του Lichess είναι κατά προσέγγιση (για 100 δίνει 94–104)
    if (last === since) return;
    since = last;
  }
}

const monthOf = (t: number): string => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Από τη λίστα αρχείων του Chess.com, οι μήνες «ΕΕΕΕ/ΜΜ» που μπορεί να έχουν παρτίδες μετά το `since`, με τη σειρά. */
export function chesscomMonths(archives: string[], since: number): string[] {
  const from = monthOf(since);
  return archives
    .map((a) => /(\d{4}\/\d{2})\/?$/.exec(a)?.[1] ?? '')
    .filter((m) => m && m >= from)
    .sort();
}

/**
 * Chess.com: όσες τελείωσαν μετά το `since`, ένας μήνας τη φορά. Για τις πρόσφατες ο τρέχων (και ο προηγούμενος)
 * μήνας· για παλαιότερες (π.χ. όλο το ιστορικό) οι μήνες από τη λίστα αρχείων του παίκτη.
 */
async function fromChesscom(user: string, since: number, page: Page): Promise<void> {
  const u = user.toLowerCase();
  const now = new Date();
  const prevStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const months =
    since < prevStart
      ? chesscomMonths((await chesscomJson<{ archives?: string[] }>(`/player/${u}/games/archives`))?.archives ?? [], since)
      : [...new Set([monthOf(since), monthOf(now.getTime())])];
  let last = since;
  for (const m of months) {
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

/** Το μοναδικό URL μιας online παρτίδας: Link (Chess.com) ή Site (Lichess). */
export function gameUrl(pgn: string): string | null {
  return /^\[Link "([^"]+)"\]/m.exec(pgn)?.[1] ?? /^\[Site "(https?:[^"]+)"\]/m.exec(pgn)?.[1] ?? null;
}

/**
 * Όσες δεν είναι ήδη στη βάση (`known`: τα URL της, ενημερώνεται)· χωρίς URL μπαίνουν πάντα. Ο έλεγχος γίνεται σε κάθε
 * συγχρονισμό: η θέση στο mygames.json μπορεί να μείνει πίσω από τη βάση (διακοπή ανάμεσα σε εισαγωγή και αποθήκευση,
 * δεύτερο Ruru, παλιότερη έκδοση) και τότε θα ξανάμπαιναν διπλές.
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

/** Δευτερόλεπτα ως τον επόμενο επιτρεπτό χειροκίνητο συγχρονισμό (0: τώρα). `lastStart` 0: δεν έγινε ακόμη κανένας. */
export function syncCooldownSec(lastStart: number, now: number): number {
  return lastStart ? Math.max(0, Math.ceil((lastStart + MANUAL_COOLDOWN_MS - now) / 1000)) : 0;
}

export function registerMyGames(r: Router, lib: Library): void {
  let running: Promise<number> | null = null;
  let lastCfg = '';
  /** πότε ξεκίνησε ο τελευταίος συγχρονισμός (αυτόματος ή χειροκίνητος) */
  let lastStart = 0;

  /** πόσες έχει τώρα η βάση (όχι άθροισμα των εισαγωγών: ο χρήστης σβήνει και ξαναφέρνει παρτίδες) */
  const dbCount = (): number => {
    const target = lib.entries.find((e) => e.kind === 'mygames');
    try {
      return target ? lib.handle(target.id).db.count() : 0;
    } catch {
      return 0; // σε εισαγωγή / μετατροπή
    }
  };

  const status = () => {
    const s = readState();
    const cooldownSec = syncCooldownSec(lastStart, Date.now());
    return {
      on: Boolean(myGamesOf(lib.settings.myGames)),
      at: s.at ?? null,
      added: s.added ?? 0,
      total: dbCount(),
      error: s.error ?? null,
      running: Boolean(running),
      cooldownSec,
      nextAllowedAt: cooldownSec ? lastStart + MANUAL_COOLDOWN_MS : null,
    };
  };

  const sync = async (): Promise<number> => {
    const cfg = myGamesOf(lib.settings.myGames);
    const target = lib.entries.find((e) => e.kind === 'mygames');
    if (!cfg || !target || !lib.addPgn) return 0;
    const addPgn = lib.addPgn;
    const st = readState();
    let added = 0;
    let error: string | null = null;
    const accounts = (st.accounts ??= {});
    /** τα URL της βάσης, μόλις έρθει η πρώτη παρτίδα (οι περισσότεροι συγχρονισμοί δεν φέρνουν καμία) */
    let known: Set<string> | null = null;
    for (const src of SOURCES) for (const user of cfg[src] ?? []) {
      const key = accountKey(src, user);
      const legacy = st[src]?.user.toLowerCase() === user.toLowerCase() ? st[src] : undefined;
      const cur: Source = accounts[key] ?? legacy ?? { user, last: Date.now() - FIRST };
      try {
        const page: Page = (pgn, last) => {
          const fresh = pgn.length ? freshGames(pgn, (known ??= lib.handle(target.id).db.gameUrls())) : [];
          if (fresh.length) added += addPgn(target.id, fresh.join('\n\n'));
          accounts[key] = cur;
          cur.last = last;
          st.added = added;
          writeState(st);
          r.broadcast('mygamesStatus', status());
        };
        await (src === 'lichess' ? fromLichess(user, cur.last, page) : fromChesscom(user, cur.last, page));
      } catch (e) {
        error = `${src}/${user}:${codeOf(e)}`;
      }
      accounts[key] = cur;
    }
    delete st.lichess;
    delete st.chesscom;
    st.at = Date.now();
    st.added = added;
    st.error = error;
    writeState(st);
    if (added) r.broadcast('mygames', { added, name: target.name, dbId: target.id });
    return added;
  };

  /** ένας συγχρονισμός τη φορά */
  const run = (): Promise<number> => {
    if (!running) {
      lastStart = Date.now();
      // η τελική κατάσταση μόλις αδειάσει το `running`: αλλιώς φεύγει με running: true και το κουμπί μένει «συγχρονίζει»
      running = sync().finally(() => {
        running = null;
        r.broadcast('mygamesStatus', status());
      });
    }
    return running;
  };

  // κάθε `every` λεπτά, και αμέσως μόλις αλλάξουν οι λογαριασμοί (έλεγχος κάθε 15″, χωρίς δίκτυο)
  setInterval(() => {
    const cfg = JSON.stringify(myGamesOf(lib.settings.myGames));
    const changed = cfg !== lastCfg;
    lastCfg = cfg;
    if (cfg === 'null') return;
    if (changed || Date.now() - lastStart >= everyMs(lib.settings.myGames)) {
      void run().catch(() => {});
    }
  }, 15_000).unref();

  r.get('/api/mygames', () => status());
  // 10″ μετά τον προηγούμενο (ή ενώνεται με αυτόν που τρέχει): όχι διπλές κλήσεις σε Lichess / Chess.com
  r.post('/api/mygames/sync', async () => {
    if (!running && syncCooldownSec(lastStart, Date.now())) return { ...status(), added: 0, cooldown: true };
    const added = await run();
    return { ...status(), added };
  });
  // «Όλο το ιστορικό»: από την αρχή (όσες υπάρχουν ήδη παραλείπονται). Μπορεί να κρατήσει λεπτά· απαντά αμέσως και
  // η πρόοδος έρχεται με το «mygamesStatus».
  r.post('/api/mygames/history', async () => {
    const cfg = myGamesOf(lib.settings.myGames);
    if (!cfg) return status();
    await running?.catch(() => {});
    const st = readState();
    const accounts = (st.accounts ??= {});
    for (const src of SOURCES) for (const user of cfg[src] ?? []) accounts[accountKey(src, user)] = { user, last: 0 };
    st.added = 0;
    writeState(st);
    void run().catch(() => {});
    return status();
  });
}
