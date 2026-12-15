/**
 * The PDF view's "Header": the text the user cut above a game of the book ("Max Euwe – Paul Keres"
 * / "Netherlands (9) 1940") becomes PGN headers: White, Black, Elo, Event, Site, Date, Round, Result, ECO,
 * Annotator. Line by line: PGN tags ("[White "…"]"), named fields ("White: …", "Brancas: …"), a pair of players
 * with a dash, "vs" or "■" (also with site and year after a comma), two names on two lines, a line with site / event /
 * round / date. Whatever is not read stays in `unused`, for the user to see. Only with pgn.ts: it also runs in the
 * window.
 */

import { parseHeaderBlock, writeHeaders } from './pgn.ts';

export type HeaderTag = 'White' | 'Black' | 'WhiteElo' | 'BlackElo' | 'Event' | 'Site' | 'Date' | 'Round' | 'Result' | 'ECO' | 'Annotator';

/** The order of the fields in the confirmation form. */
export const HEADER_TAGS: readonly HeaderTag[] = ['White', 'WhiteElo', 'Black', 'BlackElo', 'Event', 'Site', 'Date', 'Round', 'Result', 'ECO', 'Annotator'];

export interface HeaderRead {
  headers: Partial<Record<HeaderTag, string>>;
  /** the lines that became no header */
  unused: string[];
}

const YEAR = String.raw`(?:1[5-9]|20)\d\d`;
const PARTICLE_RE = /^(?:van|von|de|der|den|da|di|du|le|la|ter|ten|dos|das|do|del|della|zu|y)$/i;
const ANON_RE = /^(?:anonymous|anon\.?|NN|N\.\s?N\.?|unknown)$/i;
/** words that open a line but are not a player's name ("Game 12", "Chapter 3") */
const NOT_NAME_RE = /^(?:game|partida|partie|spiel|παρτίδα|chapter|cap[ií]tulo|kapitel|chapitre|κεφάλαιο|section|part|example|exercise|diagram|figure|position|white|black|brancas|pretas|negras|blancas|weiß|weiss|schwarz|blancs|noirs|λευκά|μαύρα|notes?|introduction|the|a|an|in|on|at|from|after|before)$/i;
/** words of an opening's name: the line is not players ("Queen's Gambit Declined", "Sicilian Defence") */
const OPENING_WORD_RE = /^(?:gambit|gambito|gambitt?|defen[cs]e|defesa|defensa|d[ée]fense|verteidigung|opening|abertura|apertura|ouverture|er[öo]ffnung|attack|ataque|attaque|angriff|variation|varia[cç][aã]o|variante|declined|accepted|recusado|aceito|rehusado|aceptado|abgelehnt|angenommen|counter-?gambit|indian|sicilian|siciliana|queen'?s|king'?s)$/i;
/** A word that is not part of a player's name ("White", "Game", "Gambit", "Queen's"). */
export function notNameWord(w: string): boolean {
  return NOT_NAME_RE.test(w) || OPENING_WORD_RE.test(w.replace(/[’‘`]/g, "'"));
}
/** words that mean an event and not a site ("USSR Championship", "Moscow ol") */
const EVENT_WORD_RE = /\b(?:ch|chp|champ|championship|campeonato|meisterschaft|championnat|cup|copa|coupe|pokal|open|aberto|abierto|ol|olympiad|olimp[ií]ada|olympiade|tournament|torneio|torneo|turnier|tournoi|memorial|match|zt|izt|zonal|interzonal|candidates|candidatos|kandidaten|corr|simul|blitz|rapid|r[aá]pido|festival|congress|league|liga|bundesliga|team|world|mundial|wm|em|grand\s?prix|gp|τουρνουά|πρωτάθλημα|ολυμπιάδα)\b/i;

const LABELS: Array<[RegExp, HeaderTag]> = [
  [/^(?:white|brancas|blancas|weiß|weiss|blancs|λευκά|λευκός)$/i, 'White'],
  [/^(?:black|pretas|negras|schwarz|noirs|μαύρα|μαύρος)$/i, 'Black'],
  [/^(?:white\s?elo|elo\s(?:white|brancas|blancas))$/i, 'WhiteElo'],
  [/^(?:black\s?elo|elo\s(?:black|pretas|negras))$/i, 'BlackElo'],
  [/^(?:event|tournament|torneio|torneo|evento|turnier|veranstaltung|tournoi|événement|τουρνουά|διοργάνωση)$/i, 'Event'],
  [/^(?:site|place|venue|local|lugar|ort|lieu|τόπος)$/i, 'Site'],
  [/^(?:date|data|fecha|datum|ημερομηνία)$/i, 'Date'],
  [/^(?:round|rd|rodada|ronda|runde|ronde|γύρος)$/i, 'Round'],
  [/^(?:result|resultado|ergebnis|résultat|αποτέλεσμα)$/i, 'Result'],
  [/^(?:eco|opening\scode)$/i, 'ECO'],
  [/^(?:annotator|annotated\sby|notes\sby|annotations\sby|comentários|comentarios|comentador|anmerkungen|kommentator|commentaires|annotateur|σχολιαστής|σχόλια)$/i, 'Annotator'],
];

/** "Annotated by J. Nunn", "Comentários de Kasparov": the annotator without a colon. */
const ANNOTATOR_RE = /^(?:annotated\s+by|annotations\s+by|notes\s+by|comments\s+by|coment[aá]rios\s+de|comentado\s+por|notas\s+de|anmerkungen\s+von|kommentiert\s+von|commentaires\s+de|annot[ée]e?\s+par|σχόλια\s+(?:του|της|από\s+τον|από\s+την))\s+(.+)$/i;

const MONTHS: Record<string, number> = {
  jan: 1, ene: 1, gen: 1, ιαν: 1,
  feb: 2, fev: 2, fév: 2, φεβ: 2,
  mar: 3, mär: 3, maer: 3, μαρ: 3,
  apr: 4, abr: 4, avr: 4, απρ: 4,
  may: 5, mai: 5, mayo: 5, maio: 5, μαΐ: 5, μαι: 5,
  jun: 6, juin: 6, ιουν: 6,
  jul: 7, juil: 7, ιουλ: 7,
  aug: 8, ago: 8, aoû: 8, aou: 8, αυγ: 8,
  sep: 9, set: 9, σεπ: 9,
  oct: 10, out: 10, okt: 10, οκτ: 10,
  nov: 11, νοε: 11,
  dec: 12, dez: 12, dic: 12, déc: 12, δεκ: 12,
};
const MONTH = String.raw`(\p{L}{3,9})\.?`;

const monthOf = (w: string): number => {
  const k = w.toLowerCase().normalize('NFC');
  return MONTHS[k.slice(0, 4)] ?? MONTHS[k.slice(0, 3)] ?? 0;
};

const two = (n: number) => String(n).padStart(2, '0');

/** A PGN date ("1940.??.??", "1999.01.23"); `at`/`len`: where it was found in the text. */
export function readDate(text: string): { date: string; at: number; len: number } | null {
  const out = (y: string, m: number, d: number, match: RegExpExecArray) => ({
    date: `${y}.${m >= 1 && m <= 12 ? two(m) : '??'}.${m >= 1 && m <= 12 && d >= 1 && d <= 31 ? two(d) : '??'}`,
    at: match.index,
    len: match[0].length,
  });
  let m = new RegExp(String.raw`\b(${YEAR})[./-](\d{1,2}|\?\?)[./-](\d{1,2}|\?\?)\b`).exec(text);
  if (m) return out(m[1], Number(m[2]) || 0, Number(m[3]) || 0, m);
  m = new RegExp(String.raw`\b(\d{1,2})[./-](\d{1,2})[./-](${YEAR})\b`).exec(text);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    // (European order day.month, unless the "month" does not fit: 12/31/1999)
    return b > 12 && a <= 12 ? out(m[3], a, b, m) : out(m[3], b, a, m);
  }
  m = new RegExp(String.raw`\b(\d{1,2})\.?\s+(?:de\s+)?${MONTH}\s+(?:de\s+)?(${YEAR})\b`, 'u').exec(text);
  if (m && monthOf(m[2])) return out(m[3], monthOf(m[2]), Number(m[1]), m);
  m = new RegExp(String.raw`(?<!\p{L})${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(${YEAR})\b`, 'u').exec(text);
  if (m && monthOf(m[1])) return out(m[3], monthOf(m[1]), Number(m[2]), m);
  m = new RegExp(String.raw`(?<!\p{L})${MONTH}\s+(?:de\s+)?(${YEAR})\b`, 'u').exec(text);
  if (m && monthOf(m[1])) return out(m[2], monthOf(m[1]), 0, m);
  // (a season "1993/94": the first year)
  m = new RegExp(String.raw`\b(${YEAR})(?:/\d{2,4})?\b`).exec(text);
  if (m) return out(m[1], 0, 0, m);
  return null;
}

const RESULT_RE = /(?<![\d/])(1\s?[-–]\s?0|0\s?[-–]\s?1|½\s?[-–]\s?½|1\/2\s?[-–]\s?1\/2|0[.,]5\s?[-–]\s?0[.,]5)(?![\d/])/;

function resultOf(s: string): string {
  const t = s.replace(/\s/g, '').replace('–', '-');
  if (t === '1-0' || t === '0-1') return t;
  return '1/2-1/2';
}

const titleWord = (w: string) => (/^\p{Lu}{2,}$/u.test(w) && !/^(?:NN|II|III|IV|Jr|Sr)$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w);

/**
 * A name as in PGN, "Surname, Given name": "Max Euwe" → "Euwe, Max", "M.Euwe" → "Euwe, M.", "J.van der Wiel" → "van der
 * Wiel, J.", "KASPAROV" → "Kasparov", "Kasparov,G" → "Kasparov, G".
 */
export function playerName(raw: string): string {
  let t = raw.replace(/\s+/g, ' ').replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, '').trim();
  if (!t) return '';
  if (ANON_RE.test(t)) return 'NN';
  t = t
    .split(' ')
    .map((w) => w.split('-').map(titleWord).join('-'))
    .join(' ');
  if (t.includes(',')) return t.replace(/\s*,\s*/, ', ');
  // (initials stuck to the surname: "M.Euwe", "J.R.Capablanca", "Kir.Georgiev")
  t = t.replace(/^((?:\p{Lu}\p{Ll}{0,2}\.-?)+)(?=\p{L}\p{Ll})/u, '$1 ');
  const w = t.split(' ');
  if (w.length < 2 || /^(?:jr|sr)\.?$/i.test(w[w.length - 1])) return t;
  let k = w.length - 1;
  while (k > 1 && PARTICLE_RE.test(w[k - 1])) k--;
  return `${w.slice(k).join(' ')}, ${w.slice(0, k).join(' ')}`;
}

/** A name with maybe an Elo at the end ("Kasparov (2805)", "Topalov 2700"): null if it does not look like a player's name. */
function nameWithElo(s: string): { name: string; elo: string } | null {
  const t = s.replace(/\s+/g, ' ').trim();
  const m = /^(.*?)[\s,]*\(?\b([12]\d{3})\)?$/.exec(t);
  const elo = m && Number(m[2]) >= 1000 && Number(m[2]) <= 2999 && m[1] ? m[2] : '';
  const name = (elo ? m![1] : t).replace(/[,;:.]+$/, (p) => (p === '.' ? p : '')).trim();
  return looksLikeName(name) ? { name: playerName(name), elo } : null;
}

function looksLikeName(s: string): boolean {
  if (!s || s.length > 45 || /\d/.test(s)) return false;
  if (ANON_RE.test(s)) return true;
  const words = s.split(/[\s,]+/).filter(Boolean);
  if (!words.length || words.length > 5) return false;
  if (NOT_NAME_RE.test(words[0]) || words.some((w) => OPENING_WORD_RE.test(w.replace(/[’‘`]/g, "'")))) return false;
  // (every word capitalized or a name particle: "van der Wiel", "De Firmian", "M.")
  return /^\p{Lu}/u.test(words.find((w) => !PARTICLE_RE.test(w)) ?? '') && words.every((w) => /^\p{Lu}/u.test(w) || PARTICLE_RE.test(w));
}

/**
 * The separator of a pair of players: a dash with a space on at least one side ("Rubinstein -Teichmann": OCR lost
 * one space; without spaces it is a double name, "Jean-Pierre"), an en/em dash (also without spaces), "vs", "v.", "x", "■".
 */
const PAIR_SEP_RE = /\s+-\s*|\s*-\s+|\s*[–—■]\s*|\s+(?:vs\.?|v\.|versus|x|×|gegen|contra|contre)\s+/giu;

/**
 * The right part of the pair: Black's name (maybe with Elo) and whatever follows (site, year). The comma belongs
 * to the name when initials or a given name without a year follow ("Topalov,V (2700) Wijk aan Zee 1999", "Keres, Paul").
 */
function blackAndTail(s: string): { black: { name: string; elo: string }; tail: string } | null {
  const t = s.trim();
  // (with Elo in parentheses: the name goes up to there)
  const paren = /^(.{2,45}?)\s*\(([12]\d{3})\)\s*,?\s*(.*)$/.exec(t);
  if (paren) {
    const n = nameWithElo(paren[1]);
    return n ? { black: { name: n.name, elo: paren[2] }, tail: paren[3] } : null;
  }
  const c = t.indexOf(',');
  if (c < 0) {
    const n = nameWithElo(t);
    if (n) return { black: n, tail: '' };
    // (the comma was lost in OCR, "Aagaardl Turin (ol) 2006": the name goes up to where what is left is a site with a year)
    const w = t.split(' ');
    for (let k = 1; k <= Math.min(3, w.length - 1); k++) {
      const name = nameWithElo(w.slice(0, k).join(' '));
      const tail = w.slice(k).join(' ');
      if (name && readPlace(tail)?.Date) return { black: name, tail };
    }
    return null;
  }
  const head = t.slice(0, c);
  const rest = t.slice(c + 1).trim();
  const hasYear = new RegExp(String.raw`\b${YEAR}\b`);
  // initials after the comma: part of the name ("Topalov,V Wijk aan Zee 1999", "Short, N.D., London 1993")
  const initials = /^((?:\p{Lu}\.?){1,3})(?=$|[\s,(])\s*,?\s*(.*)$/u.exec(rest);
  if (initials) {
    const n = nameWithElo(`${head}, ${initials[1]}`);
    return n ? { black: n, tail: initials[2] } : null;
  }
  // a given name without a year: "Keres, Paul"
  if (!hasYear.test(rest) && looksLikeName(rest) && rest.split(/\s+/).length <= 2) {
    const n = nameWithElo(`${head}, ${rest}`);
    if (n) return { black: n, tail: '' };
  }
  const n = nameWithElo(head);
  return n ? { black: n, tail: rest } : null;
}

/** Round ("(9)", "Rd 5", "round 3.2", "Rodada 7", "Match (Game 4)"); `at`/`len`: where it was found. */
function readRound(text: string): { round: string; at: number; len: number } | null {
  const m =
    /\(\s*(?:rd\.?|round|r\.?|rodada|ronda|runde|ronde|γύρος|game|partida|partie|jogo|spiel|παρτίδα)?\s*(\d{1,2}(?:\.\d{1,2})?)\s*\)/i.exec(text) ??
    /(?<!\p{L})(?:rd\.?|round|rodada|ronda|runde|ronde|γύρος)\s*(\d{1,2}(?:\.\d{1,2})?)\b/iu.exec(text);
  return m ? { round: m[1], at: m.index, len: m[0].length } : null;
}

const cut = (s: string, at: number, len: number) => `${s.slice(0, at)} ${s.slice(at + len)}`;
const tidy = (s: string) =>
  s
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+([,;.])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, '')
    .replace(/(?<!\p{Lu})\.$/u, '')
    .trim();

/**
 * Site, event, round and date from one line ("Netherlands (9) 1940", "USSR Championship, Moscow 1955",
 * "Wijk aan Zee, 23.01.1999", "Saint Louis (simul) 1909"). Null if it has no year or round.
 */
export function readPlace(text: string): Partial<Record<'Event' | 'Site' | 'Date' | 'Round', string>> | null {
  let t = ` ${text} `;
  const out: Partial<Record<'Event' | 'Site' | 'Date' | 'Round', string>> = {};
  const r = readRound(t);
  if (r) {
    out.Round = r.round;
    t = cut(t, r.at, r.len);
  }
  const d = readDate(t);
  if (d) {
    out.Date = d.date;
    t = cut(t, d.at, d.len);
  }
  if (!d && !r) return null;
  // (parentheses without a number, "(simul)", "(m/3)": a qualifier of the event)
  const notes: string[] = [];
  t = t.replace(/\(([^()\d]{2,30})\)/g, (_, n: string) => {
    notes.push(n.trim());
    return ' ';
  });
  const parts = tidy(t)
    .split(/\s*[,;]\s*/)
    .map(tidy)
    .filter((p) => p && /\p{L}/u.test(p));
  if (parts.length > 3 || parts.some((p) => p.length > 60)) return Object.keys(out).length ? out : null;
  if (parts.length === 1) {
    if (EVENT_WORD_RE.test(parts[0])) out.Event = parts[0];
    else out.Site = parts[0];
  } else if (parts.length > 1) {
    let site = parts[parts.length - 1];
    let event = parts.slice(0, -1).join(', ');
    if (EVENT_WORD_RE.test(site) && !EVENT_WORD_RE.test(event)) [site, event] = [event, site];
    out.Site = site;
    out.Event = event;
  }
  if (notes.length) out.Event = [out.Event, ...notes].filter(Boolean).join(' ');
  return out;
}

const clean = (line: string) =>
  line
    .replace(/[  -​]/g, ' ')
    .replace(/[‐‑‒―]/g, '-')
    .replace(/^[\s□☐]+/, '')
    .replace(/\s+/g, ' ')
    // (OCR errors in a scanned book: a year split in two, "Konya 201 1"; "(ol)" read as "(01)")
    .replace(/\b((?:1[5-9]|20)\d) (\d)\b/g, '$1$2')
    .replace(/\((?:0[1lI]|o1)\)/g, '(ol)')
    .trim();

/** The headers from the lines read inside the rectangle (top to bottom). */
export function readHeaderText(lines: readonly string[]): HeaderRead {
  const h: Partial<Record<HeaderTag, string>> = {};
  const unused: string[] = [];
  const set = (tag: HeaderTag, v: string | undefined) => {
    if (v && !h[tag]) h[tag] = v;
  };
  const players = (white: { name: string; elo: string }, black: { name: string; elo: string }) => {
    set('White', white.name);
    set('WhiteElo', white.elo);
    set('Black', black.name);
    set('BlackElo', black.elo);
  };
  /** a site from a line without a year ("Match (Game 4)"): only if no line with a year gives a site, otherwise the event */
  const soft: string[] = [];
  const place = (text: string): boolean => {
    const p = readPlace(text);
    if (!p) return false;
    for (const [k, v] of Object.entries(p)) {
      if (k === 'Site' && !p.Date) soft.push(v);
      else set(k as HeaderTag, v);
    }
    return true;
  };
  /** lines with a single name (for "Euwe" / "Keres" on two lines) */
  const single: Array<{ i: number; name: { name: string; elo: string } }> = [];
  const all = lines.map(clean).filter(Boolean);

  all.forEach((line, i) => {
    const tag = /^\[(\w+)\s+"(.*)"\]$/.exec(line);
    if (tag) {
      const known = HEADER_TAGS.find((t) => t.toLowerCase() === tag[1].toLowerCase());
      if (known && tag[2] && tag[2] !== '?') set(known, tag[2]);
      else unused.push(line);
      return;
    }
    const labelled = /^([\p{L} ]{2,24}?)\s*[:：]\s*(.+)$/u.exec(line);
    const label = labelled && LABELS.find(([re]) => re.test(labelled[1].trim()));
    if (labelled && label) {
      const [, value] = [labelled[1], labelled[2].trim()];
      const t = label[1];
      if (t === 'White' || t === 'Black') {
        const n = nameWithElo(value);
        if (n) {
          set(t, n.name);
          set(t === 'White' ? 'WhiteElo' : 'BlackElo', n.elo);
        } else set(t, value);
      } else if (t === 'Date') set('Date', readDate(value)?.date ?? value);
      else if (t === 'Result') {
        const r = RESULT_RE.exec(value);
        set('Result', r ? resultOf(r[1]) : value);
      } else if (t === 'Round') set('Round', readRound(`rd ${value}`)?.round ?? value);
      else if (t === 'ECO') set('ECO', /\b[A-E]\d\d\b/.exec(value)?.[0] ?? value);
      else if (t === 'Annotator') set('Annotator', playerName(value));
      else set(t, value);
      return;
    }
    const annotator = ANNOTATOR_RE.exec(line);
    if (annotator) {
      set('Annotator', playerName(annotator[1].replace(/[.)]+$/, '')));
      return;
    }
    let rest = line;
    const res = RESULT_RE.exec(rest);
    if (res && !/\d\s?\.\s?[a-hKQRBNO]/.test(rest)) {
      set('Result', resultOf(res[1]));
      rest = tidy(cut(rest, res.index, res[0].length));
      if (!rest) return;
    }
    const eco = /^(?:ECO\s*)?([A-E]\d\d)\b\s*(.*)$/.exec(rest) ?? /[[(]([A-E]\d\d)[\])]/.exec(rest);
    if (eco) {
      set('ECO', eco[1]);
      rest = tidy(eco.index === 0 && eco[0].startsWith(eco[1]) ? eco[2] ?? '' : cut(rest, eco.index, eco[0].length));
      if (!rest) return;
    }
    // a pair of players: the first separator position that gives two names
    if (!h.White && !h.Black) {
      // (without the exercise or game number in front: "8. Gashimov – Navara, Wijk aan Zee 2012", "№ 5 …")
      const pair = rest.replace(/^(?:(?:n[oº°]|№)\s*)?\d{1,4}\s*[.)]?\s+(?=\p{Lu})/iu, '');
      for (const sep of pair.matchAll(PAIR_SEP_RE)) {
        const white = nameWithElo(pair.slice(0, sep.index));
        const right = white && blackAndTail(pair.slice(sep.index! + sep[0].length));
        if (!white || !right) continue;
        players(white, right.black);
        if (right.tail && !place(right.tail)) unused.push(right.tail);
        return;
      }
    }
    if (place(rest)) return;
    const one = nameWithElo(rest);
    if (one && rest.split(/\s+/).length <= 4) {
      single.push({ i, name: one });
      return;
    }
    unused.push(line);
  });

  // two names on consecutive lines: White and Black
  if (!h.White && !h.Black) {
    const k = single.findIndex((s, j) => single[j + 1]?.i === s.i + 1);
    if (k >= 0) {
      players(single[k].name, single[k + 1].name);
      single.splice(k, 2);
    }
  }
  for (const s of single) unused.push(all[s.i]);
  for (const s of soft) set(h.Site ? 'Event' : 'Site', s);
  return { headers: h, unused };
}

/** A piece of PDF text in page coordinates (from the top left): `y` the baseline, `h` the height. */
export interface TextPiece {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The pieces of text in lines, top to bottom: on the same line when their baselines are less than half their
 * height apart, with a space where a gap separates them (PDFs often write each word separately, without the space).
 */
export function textLines(pieces: readonly TextPiece[]): string[] {
  const rows: Array<{ y: number; h: number; items: TextPiece[] }> = [];
  for (const p of [...pieces].filter((q) => q.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r.y - p.y) < Math.max(r.h, p.h, 1) / 2);
    if (row) row.items.push(p);
    else rows.push({ y: p.y, h: p.h, items: [p] });
  }
  return rows
    .sort((a, b) => a.y - b.y)
    .map((r) => {
      let out = '';
      let end = -Infinity;
      for (const p of r.items.sort((a, b) => a.x - b.x)) {
        if (out && !/\s$/.test(out) && !/^\s/.test(p.str) && p.x - end > Math.max(r.h, p.h) * 0.15) out += ' ';
        out += p.str;
        end = p.x + p.w;
      }
      return out.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

/**
 * The game's headers with those that were read: only in empty fields (or "?", "????.??.??"), unless `overwrite`.
 */
export function mergeHeaders(current: Record<string, string>, read: Partial<Record<string, string>>, overwrite: boolean): Record<string, string> {
  const empty = (v: string | undefined) => !v || /^[?.\s]*$/.test(v);
  const out = { ...current };
  for (const [k, v] of Object.entries(read)) if (v && (overwrite || empty(out[k]))) out[k] = v;
  return out;
}

/**
 * The headers `read` inside a PGN (for the games of the "Snip"): in empty fields or "?", or everywhere with `overwrite`.
 * The moves stay as they are.
 */
export function pgnWithHeaders(pgn: string, read: Partial<Record<string, string>>, overwrite: boolean): string {
  const { headers, bodyStart } = parseHeaderBlock(pgn);
  const values = Object.fromEntries(Object.entries(read).filter((e): e is [string, string] => Boolean(e[1]?.trim())));
  if (!Object.keys(values).length) return pgn;
  return `${writeHeaders(mergeHeaders(headers, values, overwrite))}\n\n${pgn.slice(bodyStart).replace(/^\s+/, '')}`;
}
