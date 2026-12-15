/**
 * Local parsing of Chess-Results `.xlsx` files (starting rank list) - 100% in memory,
 * zero external libraries (uses only built-in `node:zlib`), zero PII stored on disk.
 */
import zlib from 'node:zlib';
import { computeFieldStats, type XlsxPlayer, type XlsxScoutResult } from '../core/otb.ts';

const MAX_ZIP_ENTRIES = 512;
const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;

interface ZipEntry {
  method: number;
  csize: number;
  size: number;
  offset: number;
}

function readZipEntries(buf: Buffer): Map<string, ZipEntry> {
  // Check for legacy BIFF8 `.xls` (OLE2 compound file magic: D0 CF 11 E0)
  if (buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) {
    throw new Error('Το αρχείο είναι παλιό .xls — εξήγαγε μορφή Excel (.xlsx) από το Chess-Results.');
  }
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]), Math.max(0, buf.length - 22));
  if (eocd < 0 || buf.length - eocd > 22 + 0xffff) {
    throw new Error('Μη έγκυρο αρχείο .xlsx (δεν βρέθηκε έγκυρη δομή ZIP).');
  }
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) {
    throw new Error('Η μορφή ZIP64 δεν υποστηρίζεται.');
  }
  if (count > MAX_ZIP_ENTRIES) {
    throw new Error('Το αρχείο .xlsx περιέχει υπερβολικά πολλές εγγραφές.');
  }

  const entries = new Map<string, ZipEntry>();
  let totalUncompressed = 0;

  for (let i = 0, p = cdOffset; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error('Κατεστραμμένος κατάλογος ZIP στο αρχείο .xlsx.');
    }
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    totalUncompressed += size;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Το αρχείο .xlsx υπερβαίνει το όριο ασφαλείας μεγέθους.');
    }
    if (!name.includes('..') && !name.startsWith('/') && !name.endsWith('/')) {
      entries.set(name, { method, csize, size, offset });
    }
  }
  return entries;
}

function readZipText(buf: Buffer, entry: ZipEntry): string {
  const off = entry.offset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
    throw new Error('Κατεστραμμένη εγγραφή ZIP στο αρχείο .xlsx.');
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.csize;
  if (dataEnd > buf.length) {
    throw new Error('Κομμένο αρχείο .xlsx.');
  }
  const slice = buf.subarray(dataStart, dataEnd);
  if (entry.method === 0) return slice.toString('utf8');
  if (entry.method === 8) {
    return zlib.inflateRawSync(slice, { maxOutputLength: MAX_UNCOMPRESSED_BYTES }).toString('utf8');
  }
  throw new Error(`Μη υποστηριζόμενη μέθοδος συμπίεσης ZIP (${entry.method}).`);
}

function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_m, ent: string) => {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const cp = parseInt(ent.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    }
    if (ent.startsWith('#')) {
      const cp = parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    }
    return '';
  });
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml)) !== null) {
    const inner = m[1];
    let text = '';
    tRe.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(inner)) !== null) {
      text += decodeXmlEntities(tm[1]);
    }
    strings.push(text);
  }
  return strings;
}

function colRefToIndex(ref: string): number {
  const letters = /^([A-Z]+)/i.exec(ref)?.[1]?.toUpperCase();
  if (!letters) return -1;
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseWorksheetRows(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let rm: RegExpExecArray | null;

  while ((rm = rowRe.exec(xml)) !== null) {
    const rowBody = rm[1];
    const row: string[] = [];
    let fallbackCol = 0;
    cellRe.lastIndex = 0;
    let cm: RegExpExecArray | null;

    while ((cm = cellRe.exec(rowBody)) !== null) {
      const attrs = cm[1] ?? '';
      const body = cm[2] ?? '';
      const rAttr = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1];
      const tAttr = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? '';
      const col = rAttr ? colRefToIndex(rAttr) : fallbackCol;
      fallbackCol = Math.max(fallbackCol + 1, col + 1);
      if (col < 0) continue;

      let value = '';
      if (tAttr === 's') {
        const idxStr = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const idx = idxStr !== undefined ? parseInt(idxStr.trim(), 10) : NaN;
        value = Number.isInteger(idx) && idx >= 0 && idx < shared.length ? shared[idx] : '';
      } else if (tAttr === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(body)) !== null) value += decodeXmlEntities(tm[1]);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        if (vMatch) value = decodeXmlEntities(vMatch[1]);
      }

      row[col] = value.trim();
    }

    if (row.some((c) => Boolean(c))) rows.push(row);
  }

  return rows;
}

interface ColumnMap {
  headerRowIdx: number;
  rank: number;
  title: number;
  name: number;
  fideId: number;
  rating: number;
  fed: number;
}

function normalizeHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9α-ωа-я]+/g, ' ')
    .trim();
}

function detectColumns(rows: string[][]): ColumnMap | null {
  const scanLimit = Math.min(rows.length, 30);
  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r];
    let rank = -1;
    let title = -1;
    let name = -1;
    let fideId = -1;
    let rating = -1;
    let ratingPriority = 0;
    let fed = -1;

    for (let c = 0; c < cells.length; c++) {
      const h = normalizeHeader(cells[c] ?? '');
      if (!h) continue;

      if (rank < 0 && /^(rk|no|sno|nr|rg|rank|α α|αα|№|pos)$/.test(h)) {
        rank = c;
      } else if (title < 0 && /^(title|tit|τιτλος|tytul|titel|титла)$/.test(h)) {
        title = c;
      } else if (name < 0 && /^(name|player|ονομα|ονοματεπωνυμο|spieler|nazwisko|nazwisko i imie|име|имена|nom|nombre)$/.test(h)) {
        name = c;
      } else if (fideId < 0 && /^(fideid|fide id|id|fide no|αριθμος fide)$/.test(h)) {
        fideId = c;
      } else if (fed < 0 && /^(fed|federation|χωρα|land|kraj|фед|country|nat)$/.test(h)) {
        fed = c;
      } else if (/^(rtgi|rtg|elo|ελο|fide|rating|ranking|rtgf|dwz|rtgn|elo fide)$/.test(h)) {
        const prio = /^(rtgi|rtgf|elo fide|fide)$/.test(h) ? 3 : /^(rtg|elo|ελο|rating|ranking)$/.test(h) ? 2 : 1;
        if (prio > ratingPriority) {
          rating = c;
          ratingPriority = prio;
        }
      }
    }

    if (name >= 0 && (rating >= 0 || rank >= 0 || fed >= 0 || fideId >= 0)) {
      return { headerRowIdx: r, rank, title, name, fideId, rating, fed };
    }
  }
  return null;
}

const KNOWN_TITLE_PREFIX = /^(GM|IM|FM|CM|WGM|WIM|WFM|WCM|AGM|AIM|AFM|ACM)\b/i;

function parseElo(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const n = parseInt(cleaned, 10);
  if (!Number.isFinite(n) || n < 500 || n > 3200) return null;
  return n;
}

function parseRank(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = /^\d+/.exec(raw.trim());
  if (!m) return null;
  const n = parseInt(m[0], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseChessResultsXlsx(buf: Buffer, fileName = 'players.xlsx'): XlsxScoutResult {
  const entries = readZipEntries(buf);
  const warnings: string[] = [];

  const sharedEntry = entries.get('xl/sharedStrings.xml');
  const shared = sharedEntry ? parseSharedStrings(readZipText(buf, sharedEntry)) : [];

  const sheetKey =
    entries.get('xl/worksheets/sheet1.xml')
      ? 'xl/worksheets/sheet1.xml'
      : [...entries.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort()[0];

  if (!sheetKey) {
    throw new Error('Δεν βρέθηκε φύλλο εργασίας (xl/worksheets/sheet1.xml) στο αρχείο .xlsx.');
  }

  const sheetXml = readZipText(buf, entries.get(sheetKey)!);
  const rows = parseWorksheetRows(sheetXml, shared);
  if (!rows.length) {
    throw new Error('Το αρχείο .xlsx είναι κενό.');
  }

  const cols = detectColumns(rows);
  if (!cols) {
    throw new Error('Δεν αναγνωρίστηκαν στήλες λίστας συμμετεχόντων (Name / Rtg / FED). Βεβαιώσου ότι εξήγαγες τη λίστα παικτών (Starting rank) από το Chess-Results.');
  }

  const players: XlsxPlayer[] = [];
  for (let r = cols.headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    let name = (row[cols.name] ?? '').trim();
    if (!name) continue;
    // Skip Chess-Results footers (e.g., "You find all details...", "Chess-Tournament-Results-Server")
    if (/chess-results\.com|chess-tournament-results|last update|τελευταία ενημέρωση/i.test(name)) break;
    // Skip repeated headers or numeric totals
    if (/^\d+$/.test(name)) continue;

    let title = cols.title >= 0 ? (row[cols.title] ?? '').trim().toUpperCase() : '';
    if (!title) {
      const m = KNOWN_TITLE_PREFIX.exec(name);
      if (m) {
        title = m[1].toUpperCase();
        name = name.slice(m[0].length).trim();
      }
    }
    if (!name) continue;

    const fideRaw = cols.fideId >= 0 ? (row[cols.fideId] ?? '').replace(/[^\d]/g, '') : '';
    const fideId = fideRaw.length >= 5 ? fideRaw : null;
    const rating = cols.rating >= 0 ? parseElo(row[cols.rating]) : null;
    const fed = cols.fed >= 0 ? (row[cols.fed] ?? '').trim().toUpperCase().slice(0, 3) : '';
    const rank = cols.rank >= 0 ? parseRank(row[cols.rank]) : players.length + 1;

    players.push({ rank, title, name, fideId, rating, fed });
  }

  if (!players.length) {
    warnings.push('Δεν βρέθηκαν γραμμές παικτών κάτω από την επικεφαλίδα.');
  }

  return {
    fileName,
    players,
    stats: computeFieldStats(players),
    warnings,
  };
}
