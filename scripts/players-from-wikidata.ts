// The Header's built-in name dictionary (src/data/players.txt) from Wikidata (CC0): people whose occupation is
// "chess player" (Q10873124) or who have a FIDE ID (P1440), one "Surname, Given name" per line, best known first
// (number of Wikipedia articles), so that among suggestions with the same surname the best-known player comes first.
//
// Also other spellings of the surname (Latin-script labels in other languages, aliases: "Gashimov" for "Hashimov"),
// because books transliterate names in many ways.
//
//   node scripts/players-from-wikidata.ts              (downloads ~7 MB and writes src/data/players.txt)
//   node scripts/players-from-wikidata.ts --from <dir>   (from saved answers: <name>.csv)
//   node scripts/players-from-wikidata.ts --save <dir>   (also keeps the answers)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { playerName } from '../src/core/headerSnip.ts';
import { nameKey } from '../src/core/nameMatch.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src', 'data', 'players.txt');
const ENDPOINT = 'https://query.wikidata.org/sparql';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const from = arg('--from');
const save = arg('--save');

// (one query for everything exceeds the service's 60 s limit: one per source and per field)
const SETS = { occ: 'wdt:P106 wd:Q10873124', fide: 'wdt:P1440 []' };
const LANGS = 'FILTER(LANG(?x) IN ("en", "mul"))';
const QUERIES: Record<string, string> = {};
for (const [k, set] of Object.entries(SETS)) {
  QUERIES[`l-${k}`] = `SELECT ?p ?x ?lang WHERE { ?p ${set} . ?p rdfs:label ?x ${LANGS} BIND(LANG(?x) AS ?lang) }`;
  QUERIES[`f-${k}`] = `SELECT ?p ?x WHERE { ?p ${set} . ?p wdt:P734 ?f . ?f rdfs:label ?x ${LANGS} }`;
  QUERIES[`s-${k}`] = `SELECT ?p ?x WHERE { ?p ${set} . ?p wikibase:sitelinks ?x }`;
  QUERIES[`a-${k}`] = `SELECT ?p ?x WHERE { ?p ${set} . ?p skos:altLabel ?x FILTER(LANG(?x) = "en") }`;
  // (other languages only for people with an article in at least two Wikipedias: otherwise the answer gets too large)
  QUERIES[`o-${k}`] =
    `SELECT ?p ?x WHERE { ?p ${set} . ?p wikibase:sitelinks ?s FILTER(?s >= 2) ?p rdfs:label ?en FILTER(LANG(?en) = "en") ` +
    `?p rdfs:label ?x FILTER(LANG(?x) IN ("de", "fr", "es", "it", "nl", "pt", "pl", "cs", "hu", "sv", "da", "tr", "az", "hr", "sl")) ` +
    `FILTER(STR(?x) != STR(?en)) }`;
}
QUERIES.f2 = `SELECT ?p ?x WHERE { { ?p ${SETS.occ} } UNION { ?p ${SETS.fide} } ?p wdt:P1950 ?f . ?f rdfs:label ?x ${LANGS} }`;

/** The rows of a CSV (with quotes), without the header. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.slice(1);
}

async function rows(name: string): Promise<string[][]> {
  if (from) return parseCsv(fs.readFileSync(path.join(from, `${name}.csv`), 'utf8'));
  const url = `${ENDPOINT}?query=${encodeURIComponent(QUERIES[name])}`;
  const res = await fetch(url, { headers: { Accept: 'text/csv', 'User-Agent': 'ruru-chess-players-script/1.0' } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const text = await res.text();
  if (save) fs.writeFileSync(path.join(save, `${name}.csv`), text);
  console.log(`${name}: ${text.length} bytes`);
  return parseCsv(text);
}

const id = (u: string) => u.replace('http://www.wikidata.org/entity/', '');
const LATIN = /^[\p{Script=Latin}\s.'’-]+$/u;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

if (save) fs.mkdirSync(save, { recursive: true });
/** one label per person (English, otherwise "mul") */
const labels = new Map<string, string>();
const group = (into: Map<string, Set<string>>, p: string, v: string) => into.set(id(p), (into.get(id(p)) ?? new Set()).add(v));
for (const k of Object.keys(SETS)) {
  for (const [p, label, lang] of await rows(`l-${k}`)) if (lang === 'en' || !labels.has(id(p))) labels.set(id(p), label);
}
const families = new Map<string, Set<string>>();
for (const k of Object.keys(SETS)) for (const [p, f] of await rows(`f-${k}`)) group(families, p, f);
const seconds = new Map<string, Set<string>>();
for (const [p, f] of await rows('f2')) group(seconds, p, f);
const links = new Map<string, number>();
for (const k of Object.keys(SETS)) for (const [p, s] of await rows(`s-${k}`)) links.set(id(p), Number(s));
const variants = new Map<string, Set<string>>();
for (const k of Object.keys(SETS)) for (const name of [`a-${k}`, `o-${k}`]) for (const [p, v] of await rows(name)) group(variants, p, v);

/** "Surname, Given name" from Wikidata's label and family name (otherwise as the Header reads a name). */
function entry(q: string, raw: string): string {
  // ("… (chess player)", "… Jr.": without qualifiers and suffixes)
  const label = raw
    .replace(/\s+/g, ' ')
    .replace(/\s*\(.*\)\s*$/, '')
    .replace(/,?\s+(?:Jr\.?|Sr\.?|III|II)$/i, '')
    .trim();
  if (!label || !LATIN.test(label) || /[\d,]/.test(label)) return '';
  const fam = [...(families.get(q) ?? [])].filter((f) => LATIN.test(f));
  if (fam.length === 1) {
    let f = fam[0].trim();
    // (second family name, "Vallejo Pons": kept with the first when it follows it in the label)
    const second = [...(seconds.get(q) ?? [])].filter((x) => LATIN.test(x));
    if (second.length === 1 && new RegExp(`(^|\\s)${escape(`${f} ${second[0]}`)}(?=\\s|$)`).test(label)) f = `${f} ${second[0]}`;
    const m = new RegExp(`(^|\\s)${escape(f)}(?=\\s|$)`).exec(label);
    if (m) {
      const given = `${label.slice(0, m.index)} ${label.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
      if (given) return `${f}, ${given}`;
    }
  }
  const n = playerName(label);
  return n.includes(',') ? n : '';
}

const surnameKey = (line: string) => nameKey(line.slice(0, line.indexOf(',')));
/** the person's line, and one for each other spelling of their surname */
function entries(q: string, label: string): string[] {
  const main = entry(q, label);
  if (!main) return [];
  const keys = new Set([surnameKey(main)]);
  const out = [main];
  for (const v of [...(variants.get(q) ?? [])].sort()) {
    const e = entry(q, v);
    if (e && !keys.has(surnameKey(e))) {
      keys.add(surnameKey(e));
      out.push(e);
    }
  }
  return out;
}

const out = [...labels]
  .flatMap(([q, label]) => entries(q, label).map((line) => ({ line, links: links.get(q) ?? 0 })))
  .sort((a, b) => b.links - a.links || a.line.localeCompare(b.line));
const lines = [...new Set(out.map((e) => e.line))];
fs.writeFileSync(OUT, `${lines.join('\n')}\n`);
console.log(`${labels.size} people, ${lines.length} lines -> ${path.relative(ROOT, OUT)}`);
