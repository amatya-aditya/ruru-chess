/**
 * A dictionary of player names for the PDF view's "Header": a list of "Surname, Given name" per line (e.g. the players
 * of a large database, one per line, with repeats) becomes an index keyed by surname, and the name
 * read from the book finds its full form there ("Euwe, M." → "Euwe, Max") or is corrected from reading errors
 * ("Kcres" → "Keres", "Kasparnv" → "Kasparov"). No dependencies and no files: the server reads the list.
 */

import { notNameWord, playerName } from './headerSnip.ts';

/** the first word of many place names ("San Remo", "Monte Carlo", "Bad Nauheim", "New York", "Mar del Plata") */
const PLACE_START_RE = /^(?:san|santa|santo|s[ãa]o|saint|sankt|st\.?|monte|mont|mar|las|los|la|le|el|new|bad|port|porto|puerto|fort|grand|north|south|east|west|nord|s[üu]d|ost|lake|cape)$/i;

/** A player in the dictionary: how many times they were found in the list (all their spellings together). */
export interface NamePerson {
  display: string;
  /** key of the given name (letters only, lowercase) */
  given: string;
  /** the initials of the given name ("Jose Raul" → "jr") */
  initials: string;
  count: number;
}

export interface NameIndex {
  /** surname key → its players, most frequent first */
  surnames: Map<string, NamePerson[]>;
  /** key with the common reading errors merged (rn/m, cl/d, l/i, 0/o) → surname keys */
  ocr: Map<string, string[]>;
  /** surname keys by length (for the approximate search) */
  byLength: string[][];
  /** how many players */
  size: number;
}

export interface NameMatch {
  /** the name as requested */
  query: string;
  /** the dictionary's best match */
  best: string;
  /** a safe match: it replaces the name that was read on its own */
  auto: boolean;
  /** the suggestions, best first (up to 8) */
  suggestions: string[];
}

const FOLD: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/** Name key: letters only, lowercase, without accents ("Nimzowitsch", "Nimzowitsch-", "NIMZOWITSCH" → "nimzowitsch"). */
export function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßøæœłđðþı]/g, (c) => FOLD[c] ?? c)
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/5/g, 's')
    .replace(/[^\p{L}]/gu, '');
}

/** The key with the common reading errors merged: rn→m, cl→d, vv→w, l→i. */
export function ocrKey(key: string): string {
  return key.replace(/cl/g, 'd').replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/l/g, 'i');
}

const INITIALS_ONLY_RE = /^(?:\p{L}{1,2}\.?[\s.-]*){1,3}$/u;

/** Whether the given name is only initials ("M.", "T.A.", "MK"; not "Kir."). */
function initialsOnly(given: string): boolean {
  const t = given.trim();
  if (!t) return false;
  // ("MK", "AF.": capitals without full stops; "Al", "Bo" are names)
  if (/^\p{Lu}{1,3}\.?$/u.test(t)) return t.replace('.', '').length === 1 || t === t.toUpperCase();
  return INITIALS_ONLY_RE.test(t) && t.split(/[\s.-]+/).filter(Boolean).every((w) => w.length === 1 || /^\p{Lu}{2}$/u.test(w));
}

/** The initials of a given name: "Jose Raul" → "jr", "T.A." → "ta", "MK" → "mk". */
function initialsOf(given: string): string {
  const t = given.trim();
  if (/^\p{Lu}{2,3}\.?$/u.test(t)) return nameKey(t);
  return t
    .split(/[\s.-]+/)
    .filter(Boolean)
    .map((w) => nameKey(w)[0] ?? '')
    .join('');
}

/** One line of the list: "Euwe, Max", "Aagaard,Jacob", "Euwe" (surname only); null for teams and places without a comma. */
export function parseNameLine(line: string): { surname: string; given: string } | null {
  const t = line.replace(/^﻿/, '').replace(/[?*]+$/, '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 80 || /\d/.test(t)) return null;
  const c = t.indexOf(',');
  if (c < 0) return /^\p{Lu}[\p{L}'’-]+$/u.test(t) ? { surname: t, given: '' } : null;
  const surname = t.slice(0, c).trim();
  const given = t.slice(c + 1).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  return surname && /\p{L}/u.test(surname) ? { surname, given } : null;
}

/** The index from the lines of the list (repeats count: the most frequent player is suggested first). */
export function buildNameIndex(lines: Iterable<string>): NameIndex {
  // surname → (surname|given name) → spelling → count
  const groups = new Map<string, Map<string, Map<string, number>>>();
  for (const line of lines) {
    const e = parseNameLine(line);
    if (!e) continue;
    const sk = nameKey(e.surname);
    if (sk.length < 2) continue;
    const display = e.given ? `${e.surname}, ${e.given}` : e.surname;
    const pk = initialsOnly(e.given) ? `#${initialsOf(e.given)}` : nameKey(e.given);
    let people = groups.get(sk);
    if (!people) groups.set(sk, (people = new Map()));
    let spellings = people.get(pk);
    if (!spellings) people.set(pk, (spellings = new Map()));
    spellings.set(display, (spellings.get(display) ?? 0) + 1);
  }
  const surnames = new Map<string, NamePerson[]>();
  const ocr = new Map<string, string[]>();
  const byLength: string[][] = [];
  let size = 0;
  for (const [sk, people] of groups) {
    const list: NamePerson[] = [];
    for (const [pk, spellings] of people) {
      let display = '';
      let count = 0;
      let top = 0;
      for (const [d, n] of spellings) {
        count += n;
        if (n > top || (n === top && d.normalize('NFD').length > display.normalize('NFD').length)) [display, top] = [d, n];
      }
      const given = display.includes(',') ? display.slice(display.indexOf(',') + 1).trim() : '';
      list.push({ display, given: pk.startsWith('#') ? '' : pk, initials: pk.startsWith('#') ? pk.slice(1) : initialsOf(given), count });
    }
    // initials only ("Euwe, M"): folded into the only player with a full name and the same initials; surname only: dropped
    // when there are players with a given name
    const full = list.filter((p) => p.given);
    const kept = list.filter((p) => {
      if (p.given) return true;
      if (!p.initials) return full.length === 0;
      const same = full.filter((f) => f.initials.startsWith(p.initials));
      if (same.length !== 1) return true;
      same[0].count += p.count;
      return false;
    });
    kept.sort((a, b) => b.count - a.count);
    surnames.set(sk, kept);
    size += kept.length;
    const ok = ocrKey(sk);
    const o = ocr.get(ok);
    if (o) o.push(sk);
    else ocr.set(ok, [sk]);
    (byLength[sk.length] ??= []).push(sk);
  }
  return { surnames, ocr, byLength, size };
}

/** Damerau–Levenshtein distance (adjacent transpositions) with a limit: `max + 1` as soon as it exceeds the limit. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** How many errors a surname of this length tolerates. */
const tolerance = (len: number) => (len >= 8 ? 2 : len >= 4 ? 1 : 0);

/** The dictionary's surnames for a key: identical (0), identical with reading errors merged (0.5), or close (1, 2). */
function surnameCandidates(index: NameIndex, key: string, fuzzy: boolean): Array<{ key: string; dist: number }> {
  if (!fuzzy) {
    if (index.surnames.has(key)) return [{ key, dist: 0 }];
    return (index.ocr.get(ocrKey(key)) ?? []).map((k) => ({ key: k, dist: 0.5 }));
  }
  // (all the close ones, even when the key itself exists: a reading error may also be in the list)
  const out: Array<{ key: string; dist: number }> = [];
  const ocrSame = new Set(index.ocr.get(ocrKey(key)) ?? []);
  const max = tolerance(key.length);
  for (let len = Math.max(2, key.length - max); len <= key.length + max; len++) {
    for (const k of index.byLength[len] ?? []) {
      const d = k === key ? 0 : ocrSame.has(k) ? 0.5 : editDistance(key, k, max);
      if (d <= max) out.push({ key: k, dist: d });
    }
  }
  return out;
}

/** How well the given name that was read matches the player's (0: identical … 3: different). */
function givenScore(qGiven: string, p: NamePerson): number {
  // (without a given name: players with a full name are preferred)
  if (!qGiven.trim()) return p.given ? 0.5 : 0.75;
  if (initialsOnly(qGiven)) {
    const q = initialsOf(qGiven);
    return p.initials.startsWith(q) || (p.initials && q.startsWith(p.initials)) ? 0 : 3;
  }
  const q = nameKey(qGiven);
  if (!p.given) return p.initials && q.startsWith(p.initials[0]) ? 1 : 3;
  if (p.given === q) return 0;
  if (Math.min(p.given.length, q.length) >= 3 && (p.given.startsWith(q) || q.startsWith(p.given))) return 0.5;
  // ("Jose Raul" and "Jose": the first given name)
  if (p.given.startsWith(nameKey(qGiven.split(/\s+/)[0] ?? '')) && nameKey(qGiven.split(/\s+/)[0] ?? '').length >= 3) return 0.5;
  return editDistance(q, p.given, tolerance(q.length)) <= tolerance(q.length) ? 1 : 3;
}

/**
 * The name ("Surname, Given name", as the "Header" gives it) in the dictionary. Also tries other splits of the name
 * (a two-word surname, reversed order "Polgar Judit"), because the book does not say which part is the surname.
 */
export function matchName(index: NameIndex, query: string): NameMatch {
  const none: NameMatch = { query, best: '', auto: false, suggestions: [] };
  const q = query.replace(/\s+/g, ' ').trim();
  if (!q || /^(?:NN|N\.N\.|\?)$/i.test(q)) return none;
  const c = q.indexOf(',');
  const surname = (c < 0 ? q : q.slice(0, c)).trim();
  const given = c < 0 ? '' : q.slice(c + 1).trim();
  const words = [...given.split(' '), ...surname.split(' ')].filter((w) => w && !initialsOnly(w));
  const splits: Array<{ surname: string; given: string; penalty: number }> = [{ surname, given, penalty: 0 }];
  if (words.length >= 2 && words.length <= 4) {
    // (all surname: "Vallejo Pons"; reversed: "Polgar, Judit" from "Judit, Polgar"; the last part as the given name)
    splits.push({ surname: words.join(' '), given: initialsOnly(given) ? given : '', penalty: 0.5 });
    if (given && !initialsOnly(given)) splits.push({ surname: given, given: surname, penalty: 1 });
    for (let k = 1; k < words.length; k++) splits.push({ surname: words.slice(0, k).join(' '), given: words.slice(k).join(' '), penalty: 0.75 });
  }
  const scored = new Map<string, { display: string; score: number; dist: number; count: number }>();
  const add = (fuzzy: boolean) => {
    for (const s of splits) {
      const key = nameKey(s.surname);
      if (key.length < 2) continue;
      for (const cand of surnameCandidates(index, key, fuzzy)) {
        for (const p of index.surnames.get(cand.key) ?? []) {
          const score = cand.dist * 2 + givenScore(s.given, p) + s.penalty;
          const old = scored.get(p.display);
          if (!old || score < old.score) scored.set(p.display, { display: p.display, score, dist: cand.dist, count: p.count });
        }
      }
    }
  };
  add(false);
  // (approximately only when no split was found well as it is)
  if (![...scored.values()].some((s) => s.score <= 1)) add(true);
  const ranked = [...scored.values()].filter((s) => s.score < 5).sort((a, b) => a.score - b.score || b.count - a.count);
  if (!ranked.length) return none;
  const [best, second] = ranked;
  // surname only, and a single player in the dictionary has it (as written or with an OCR error): that one
  const sole = given ? null : soleBearer(index, surname);
  if (sole) return { query, best: sole.display, auto: true, suggestions: [sole.display] };
  // safe: with a given name or initials (surname only with many players: suggestions only), the same surname or one error,
  // a matching given name, and nobody else as close (or much rarer)
  const auto =
    Boolean(given) &&
    best.dist <= 1 &&
    best.score - best.dist * 2 <= 0.5 &&
    (!second || second.score >= best.score + 1 || (second.score === best.score && best.count >= 10 * second.count && best.count >= 5));
  // (the suggestions: those not much worse than the best)
  const close = ranked.filter((s) => s.score <= best.score + 1.5);
  return { query, best: best.display, auto, suggestions: close.slice(0, 8).map((s) => s.display) };
}

/**
 * The only player in the dictionary with this surname (identical, or with the usual OCR errors), with a given name; null if
 * there are none or many. Books often write surnames only ("Schlechter" → "Schlechter, Carl").
 */
function soleBearer(index: NameIndex, surname: string): NamePerson | null {
  const key = nameKey(surname);
  if (key.length < 3) return null;
  const people = surnameCandidates(index, key, false)
    .flatMap((c) => index.surnames.get(c.key) ?? [])
    .filter((p) => p.given);
  return people.length === 1 ? people[0] : null;
}

/**
 * A line with two players without their separator ("Max Euwe Paul Keres": OCR lost the dash). Every cut point
 * is tried; accepted only when both halves are certain ("auto") in the dictionary, and the closest one is kept.
 */
export function splitPair(index: NameIndex, line: string): { white: NameMatch; black: NameMatch } | null {
  const words = line.replace(/\s+/g, ' ').trim().split(' ');
  if (words.length < 2 || words.length > 8 || /\d/.test(line)) return null;
  let best: { white: NameMatch; black: NameMatch; score: number } | null = null;
  for (let k = 1; k < words.length; k++) {
    // (a half with one word, surname only: in surnamePair, with its checks for places and labels)
    if (k === 1 || k === words.length - 1) continue;
    const white = matchName(index, playerName(words.slice(0, k).join(' ')));
    if (!white.auto) continue;
    const black = matchName(index, playerName(words.slice(k).join(' ')));
    if (!black.auto) continue;
    // (the cut where the halves read closer to the dictionary, i.e. with fewer corrections, is preferred)
    const score = Number(white.best !== white.query) + Number(black.best !== black.query);
    if (!best || score < best.score) best = { white, black, score };
  }
  if (best) return { white: best.white, black: best.black };
  return words.length === 2 ? surnamePair(index, words[0], words[1], line) : null;
}

/**
 * "Rubinstein Schlechter": two words, each a surname in the dictionary as it is (or with a reading error, "Spielrnann"), and
 * the whole line is not one player ("Paul Keres"). Books often write surnames only; the given name is not
 * certain, so `auto` stays false: `query` is the dictionary's surname and the suggestions are its players.
 */
function surnamePair(index: NameIndex, a: string, b: string, line: string): { white: NameMatch; black: NameMatch } | null {
  // (not "White Rubinstein", "Baden Baden", "San Sebastian", "Monte Carlo": places without a year look like two surnames)
  if (notNameWord(a) || notNameWord(b) || nameKey(a) === nameKey(b) || PLACE_START_RE.test(a)) return null;
  if (matchName(index, playerName(line)).auto) return null;
  const one = (w: string): NameMatch | null => {
    if (!/^\p{Lu}/u.test(w)) return null;
    const key = nameKey(w);
    if (key.length < 3) return null;
    const people = surnameCandidates(index, key, false).flatMap((c) => index.surnames.get(c.key) ?? []);
    if (!people.length) return null;
    people.sort((x, y) => y.count - x.count);
    const surname = people[0].display.split(',')[0].trim();
    // (a single player with this surname: their full name)
    const sole = soleBearer(index, w);
    if (sole) return { query: surname, best: sole.display, auto: true, suggestions: [sole.display] };
    return { query: surname, best: people[0].display, auto: false, suggestions: people.slice(0, 8).map((p) => p.display) };
  };
  const white = one(a);
  const black = white && one(b);
  return white && black ? { white, black } : null;
}
