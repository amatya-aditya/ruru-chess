/**
 * Database improvement (ImproveDB): "Last, First" name parsing, variant unification
 * (e.g. "Banikas, H" -> "Banikas, Hristos"), matching against a reference database, and
 * Elo near a given date. Zero dependencies.
 */

/** Comparison key: lowercase, diacritics stripped, "ς" -> "σ", single spaces. */
export function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface NameParts {
  sur: string;
  /** first/middle names or initials, in order */
  given: string[];
}

/** "Last, First Middle" -> parts; null if no comma (word order is unknown). */
export function parseName(name: string): NameParts | null {
  const k = nameKey(name);
  const c = k.indexOf(',');
  if (c <= 0) return null;
  const sur = k.slice(0, c).trim();
  return sur ? { sur, given: k.slice(c + 1).split(/[\s.\-]+/).filter(Boolean) } : null;
}

const hasDigit = (s: string) => /\d/.test(s);

/**
 * `a` is an abbreviated (or identical) form of `b`: same surname, same number of given
 * names (no extra middle names), each name in `a` is a prefix of the corresponding name
 * in `b`. Names with digits (e.g. "Alexander2", for namesakes) must match exactly.
 */
export function isVariantOf(a: NameParts, b: NameParts): boolean {
  if (a.sur !== b.sur || (a.given.length && a.given.length !== b.given.length)) return false;
  return a.given.every((g, i) => (hasDigit(g) || hasDigit(b.given[i]) ? g === b.given[i] : b.given[i].startsWith(g)));
}

const fullKey = (p: NameParts) => `${p.sur},${p.given.join(' ')}`;

/** Same name differing only in spelling/formatting (case, accents, dots, hyphens, spaces). */
export function sameForm(a: string, b: string): boolean {
  const pa = parseName(a);
  const pb = parseName(b);
  return pa && pb ? fullKey(pa) === fullKey(pb) : nameKey(a) === nameKey(b);
}

/** Noisy spelling: spaces around hyphens, double spaces or dots, parentheses. */
export const untidy = (s: string): boolean => /\s-|-\s|\s{2}|\.\.|[()]|^\s|\s$/.test(s);

export interface NameCount {
  name: string;
  games: number;
}

export interface Rename {
  from: string;
  to: string;
}

type Form = { best: NameCount & { p: NameParts }; all: Array<NameCount & { p: NameParts }> };

/** Forms under one surname: same full key = same form (canonical spelling: most frequent "clean" form). */
function formsOf(list: Array<NameCount & { p: NameParts }>): Form[] {
  const byKey = new Map<string, Form>();
  const better = (x: NameCount, y: NameCount) => (untidy(x.name) !== untidy(y.name) ? !untidy(x.name) : x.games > y.games);
  for (const x of list) {
    const k = fullKey(x.p);
    const f = byKey.get(k);
    if (!f) byKey.set(k, { best: x, all: [x] });
    else {
      f.all.push(x);
      if (better(x, f.best)) f.best = x;
    }
  }
  return [...byKey.values()];
}

/** Maximal (fullest) forms: those that are not an abbreviated form of any other. */
const maximalOf = (forms: Form[]) => forms.filter((f) => !forms.some((o) => o !== f && isVariantOf(f.best.p, o.best.p)));

const formGames = (f: Form) => f.all.reduce((s, x) => s + x.games, 0);

/**
 * Canonical form of a group of compatible forms (all abbreviated forms of `full`): the
 * fullest form, unless it is rare (<10% of the most frequent); in that case, the most frequent.
 */
function canonicalOf(cluster: Form[], full: Form): Form {
  const top = cluster.reduce((a, f) => (formGames(f) > formGames(a) ? f : a));
  return formGames(full) * 10 >= formGames(top) ? full : top;
}

/**
 * Unification suggestions within a database: (1) same name with different formatting (case,
 * accents, dots, spaces) -> most frequent spelling; (2) abbreviated form -> canonical form
 * of its group, never toward a less complete form. When a form matches multiple fullest forms
 * (e.g. "Smith, J" -> John or Jane), nothing is suggested.
 */
export function unifyNames(names: NameCount[]): { renames: Rename[]; ambiguous: string[] } {
  const groups = new Map<string, Array<NameCount & { p: NameParts }>>();
  for (const n of names) {
    const p = parseName(n.name);
    if (!p) continue;
    const g = groups.get(p.sur);
    if (g) g.push({ ...n, p });
    else groups.set(p.sur, [{ ...n, p }]);
  }
  const renames: Rename[] = [];
  const ambiguous: string[] = [];
  const add = (f: Form, to: string) => {
    for (const x of f.all) if (x.name !== to) renames.push({ from: x.name, to });
  };
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const forms = formsOf(g);
    const maximal = maximalOf(forms);
    const clusters = new Map<Form, Form[]>(maximal.map((m) => [m, [m]]));
    for (const f of forms) {
      if (clusters.has(f)) continue;
      const cands = maximal.filter((m) => isVariantOf(f.best.p, m.best.p));
      if (cands.length === 1) clusters.get(cands[0])!.push(f);
      else {
        ambiguous.push(f.best.name);
        add(f, f.best.name);
      }
    }
    for (const [full, cluster] of clusters) {
      const c = canonicalOf(cluster, full);
      for (const f of cluster) add(f, isVariantOf(f.best.p, c.best.p) ? c.best.name : f.best.name);
    }
  }
  return { renames, ambiguous };
}

/**
 * Name lookup in a reference database: the reference's canonical form if all compatible
 * forms belong to one player (a single fullest form); otherwise only an exact form match, if present.
 */
export function matchReference(name: string, refs: NameCount[]): string | null {
  const p = parseName(name);
  if (!p) return refs.some((r) => r.name === name) ? name : null;
  const list: Array<NameCount & { p: NameParts }> = [];
  for (const r of refs) {
    const rp = parseName(r.name);
    if (rp && isVariantOf(p, rp)) list.push({ ...r, p: rp });
  }
  if (!list.length) return null;
  const forms = formsOf(list);
  const maximal = maximalOf(forms);
  if (maximal.length === 1) return canonicalOf(forms, maximal[0]).best.name;
  return forms.find((f) => fullKey(f.best.p) === fullKey(p))?.best.name ?? null;
}

// ---------------------------------------------------------------------------
// Elo by date

const monthOf = (date: number) => {
  const y = Math.floor(date / 10000);
  const m = Math.floor(date / 100) % 100;
  return y ? y * 12 + (m ? m - 1 : 6) : 0;
};

/**
 * Elo from a player's history (date YYYYMMDD, elo) for a game on `date`: closest in time
 * within `maxMonths` months; 0 if none exists.
 */
export function eloNear(history: ReadonlyArray<{ date: number; elo: number }>, date: number, maxMonths = 6): number {
  const t = monthOf(date);
  if (!t) return 0;
  let best = 0;
  let dist = Infinity;
  for (const h of history) {
    const m = monthOf(h.date);
    if (!m || !h.elo) continue;
    const d = Math.abs(m - t);
    if (d < dist || (d === dist && h.date > date)) {
      dist = d;
      best = h.elo;
    }
  }
  return dist <= maxMonths ? best : 0;
}
