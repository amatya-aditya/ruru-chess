/**
 * Local server routes for the "OTB Tournaments" tab:
 * - Zero telemetry: never sends Elo, location, or filters.
 * - Lazy loading: nothing runs at startup; only when the user opens the tab.
 * - Supports `ETag` / `If-None-Match` + local cache in the data folder (`otb-index-cache.json`)
 *   for instant open and offline use.
 * - Supports instant local preview (`RURU_OTB_INDEX_FILE`, loading a local `.json`/`.json.gz`,
 *   or automatic dev fallback to `ruruchess-otb-index/docs/tournaments.json` on remote 404).
 * - Safe external link opening (strictly `http:` / `https:` only) via `openExternal`.
 * - In-memory local Chess-Results `.xlsx` parsing (zero PII storage).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Router } from './http.ts';
import { HttpError } from './library.ts';
import { APP_DIR, APP_ROOT, ensureDir } from './paths.ts';
import { openExternal } from './window.ts';
import {
  DEFAULT_OTB_REMOTE_URL,
  isSafeHttpUrl,
  parseOtbCatalog,
  type OtbCatalogPayload,
} from '../core/otb.ts';
import { parseChessResultsXlsx } from './otbXlsx.ts';

const CACHE_FILE = path.join(APP_DIR, 'otb-index-cache.json');
const CACHE_TTL_MS = 6 * 3600_000;
const MAX_LOCAL_FILE_BYTES = 16 * 1024 * 1024;
const MAX_XLSX_BYTES = 15 * 1024 * 1024;

interface DiskCache {
  url: string;
  etag: string | null;
  fetchedAt: number;
  generatedAt: string | null;
  raw: unknown;
}

/** Local file selected by the user during this session (in-memory only). */
let sessionLocalCatalog: OtbCatalogPayload | null = null;

function isGzipBuffer(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

function decodeCatalogBytes(buf: Buffer): unknown {
  const plain = isGzipBuffer(buf) ? zlib.gunzipSync(buf, { maxOutputLength: 32 * 1024 * 1024 }) : buf;
  return JSON.parse(plain.toString('utf8')) as unknown;
}

function readDiskCache(): DiskCache | null {
  try {
    if (!fs.existsSync(CACHE_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) as Partial<DiskCache>;
    if (!data || typeof data.fetchedAt !== 'number' || data.raw === undefined) return null;
    return {
      url: typeof data.url === 'string' ? data.url : DEFAULT_OTB_REMOTE_URL,
      etag: typeof data.etag === 'string' ? data.etag : null,
      fetchedAt: data.fetchedAt,
      generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : null,
      raw: data.raw,
    };
  } catch {
    return null;
  }
}

function writeDiskCache(cache: DiskCache): void {
  try {
    ensureDir(APP_DIR);
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {
    // cache write failure must not block display
  }
}

function readLocalFilePayload(filePath: string): OtbCatalogPayload {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new HttpError(400, 'Η διαδρομή δεν είναι αρχείο.');
  if (stat.size > MAX_LOCAL_FILE_BYTES) throw new HttpError(413, 'Το αρχείο JSON είναι πολύ μεγάλο.');
  const raw = decodeCatalogBytes(fs.readFileSync(filePath));
  const parsed = parseOtbCatalog(raw);
  // Optionally read adjacent meta.json for generated_at_utc
  let generatedAt = parsed.generatedAt;
  if (!generatedAt) {
    try {
      const metaPath = path.join(path.dirname(filePath), 'meta.json');
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { generated_at_utc?: string };
        if (typeof meta.generated_at_utc === 'string') generatedAt = meta.generated_at_utc;
      }
    } catch {
      // optional
    }
  }
  return {
    tournaments: parsed.tournaments,
    source: 'local',
    sourceLabel: path.basename(filePath),
    fetchedAt: stat.mtimeMs || Date.now(),
    generatedAt,
    etag: null,
    stale: false,
    error: null,
    skippedInvalid: parsed.skippedInvalid,
  };
}

/** Locates a local dev index (`ruruchess-otb-index/docs/tournaments.json`) when GitHub Pages has not been published yet. */
function findDevFallbackFile(): string | null {
  const candidates = [
    path.join(os.homedir(), '.gemini', 'antigravity', 'scratch', 'ruruchess-otb-index', 'docs', 'tournaments.json'),
    path.join(os.homedir(), '.gemini', 'antigravity', 'scratch', 'ruruchess-otb-index', 'docs', 'tournaments.json.gz'),
    path.resolve(APP_ROOT, '..', 'ruruchess-otb-index', 'docs', 'tournaments.json'),
    path.resolve(APP_ROOT, '..', 'ruruchess-otb-index', 'docs', 'tournaments.json.gz'),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      // continue
    }
  }
  return null;
}

export async function loadOtbCatalog(opts: { refresh?: boolean; source?: 'auto' | 'remote' } = {}): Promise<OtbCatalogPayload> {
  const refresh = Boolean(opts.refresh);
  const forceRemote = opts.source === 'remote';

  if (forceRemote) {
    sessionLocalCatalog = null;
  } else if (sessionLocalCatalog && !refresh) {
    return sessionLocalCatalog;
  }

  // 1. Env override (`RURU_OTB_INDEX_FILE`)
  const envFile = process.env.RURU_OTB_INDEX_FILE?.trim();
  if (!forceRemote && envFile && fs.existsSync(envFile)) {
    return readLocalFilePayload(envFile);
  }

  // 2. Local cache (instant open if < 6 hours old and refresh not requested)
  const remoteUrl = process.env.RURU_OTB_INDEX_URL?.trim() || DEFAULT_OTB_REMOTE_URL;
  const cached = readDiskCache();
  if (!refresh && cached && cached.url === remoteUrl && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    const parsed = parseOtbCatalog(cached.raw);
    return {
      tournaments: parsed.tournaments,
      source: 'cache',
      sourceLabel: remoteUrl,
      fetchedAt: cached.fetchedAt,
      generatedAt: cached.generatedAt ?? parsed.generatedAt,
      etag: cached.etag,
      stale: false,
      error: null,
      skippedInvalid: parsed.skippedInvalid,
    };
  }

  // 3. Remote fetch with If-None-Match (ETag), zero telemetry
  try {
    if (!isSafeHttpUrl(remoteUrl)) {
      throw new Error('Μη έγκυρη διεύθυνση καταλόγου.');
    }
    const headers: Record<string, string> = {
      Accept: 'application/json, application/gzip, */*',
      'User-Agent': 'RuruChess-OTB-Index-Client/1.0',
    };
    if (cached && cached.url === remoteUrl && cached.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    const res = await fetch(remoteUrl, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });

    if (res.status === 304 && cached) {
      const updated: DiskCache = { ...cached, fetchedAt: Date.now() };
      writeDiskCache(updated);
      const parsed = parseOtbCatalog(updated.raw);
      return {
        tournaments: parsed.tournaments,
        source: 'cache',
        sourceLabel: remoteUrl,
        fetchedAt: updated.fetchedAt,
        generatedAt: updated.generatedAt ?? parsed.generatedAt,
        etag: updated.etag,
        stale: false,
        error: null,
        skippedInvalid: parsed.skippedInvalid,
      };
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const arr = await res.arrayBuffer();
    if (arr.byteLength > MAX_LOCAL_FILE_BYTES) {
      throw new Error('Ο κατάλογος υπερβαίνει το όριο μεγέθους.');
    }
    const raw = decodeCatalogBytes(Buffer.from(arr));
    const parsed = parseOtbCatalog(raw);
    const etag = res.headers.get('etag');
    const fetchedAt = Date.now();
    writeDiskCache({
      url: remoteUrl,
      etag,
      fetchedAt,
      generatedAt: parsed.generatedAt,
      raw,
    });

    return {
      tournaments: parsed.tournaments,
      source: 'remote',
      sourceLabel: remoteUrl,
      fetchedAt,
      generatedAt: parsed.generatedAt,
      etag,
      stale: false,
      error: null,
      skippedInvalid: parsed.skippedInvalid,
    };
  } catch (err) {
    const message = (err as Error).message || 'Αποτυχία σύνδεσης';

    // Offline fallback to local cache
    if (cached) {
      const parsed = parseOtbCatalog(cached.raw);
      return {
        tournaments: parsed.tournaments,
        source: 'cache',
        sourceLabel: cached.url,
        fetchedAt: cached.fetchedAt,
        generatedAt: cached.generatedAt ?? parsed.generatedAt,
        etag: cached.etag,
        stale: true,
        error: message,
        skippedInvalid: parsed.skippedInvalid,
      };
    }

    // Dev preview fallback to local ruruchess-otb-index/docs/tournaments.json if present
    const devFile = !forceRemote ? findDevFallbackFile() : null;
    if (devFile) {
      return readLocalFilePayload(devFile);
    }

    return {
      tournaments: [],
      source: 'remote',
      sourceLabel: remoteUrl,
      fetchedAt: Date.now(),
      generatedAt: null,
      etag: null,
      stale: false,
      error: message,
      skippedInvalid: 0,
    };
  }
}

export function registerOtb(r: Router): void {
  r.get('/api/otb/tournaments', async (req) => {
    const refresh = req.query.get('refresh') === '1';
    const source = req.query.get('source') === 'remote' ? 'remote' : 'auto';
    return loadOtbCatalog({ refresh, source });
  });

  r.post('/api/otb/load-local', (req) => {
    const body = (req.body ?? {}) as { fileName?: unknown; base64?: unknown; path?: unknown };

    if (typeof body.base64 === 'string' && body.base64.length > 0) {
      const buf = Buffer.from(body.base64, 'base64');
      if (buf.byteLength === 0) throw new HttpError(400, 'Κενό αρχείο.');
      if (buf.byteLength > MAX_LOCAL_FILE_BYTES) throw new HttpError(413, 'Το αρχείο υπερβαίνει το όριο των 16 MB.');
      let raw: unknown;
      try {
        raw = decodeCatalogBytes(buf);
      } catch {
        throw new HttpError(400, 'Το αρχείο δεν είναι έγκυρο JSON ή .json.gz.');
      }
      const parsed = parseOtbCatalog(raw);
      const label = typeof body.fileName === 'string' && body.fileName.trim() ? path.basename(body.fileName.trim()) : 'tournaments.json';
      const payload: OtbCatalogPayload = {
        tournaments: parsed.tournaments,
        source: 'local',
        sourceLabel: label,
        fetchedAt: Date.now(),
        generatedAt: parsed.generatedAt,
        etag: null,
        stale: false,
        error: null,
        skippedInvalid: parsed.skippedInvalid,
      };
      sessionLocalCatalog = payload;
      return payload;
    }

    if (typeof body.path === 'string' && body.path.trim()) {
      const target = body.path.trim();
      if (!/\.(json|json\.gz)$/i.test(target)) {
        throw new HttpError(400, 'Επιτρέπονται μόνο αρχεία .json ή .json.gz.');
      }
      if (!fs.existsSync(target)) throw new HttpError(404, 'Το αρχείο δεν βρέθηκε.');
      const payload = readLocalFilePayload(target);
      sessionLocalCatalog = payload;
      return payload;
    }

    throw new HttpError(400, 'Δώσε αρχείο JSON (.json ή .json.gz).');
  });

  r.post('/api/otb/open-external', (req) => {
    const url = (req.body as { url?: unknown } | undefined)?.url;
    if (!isSafeHttpUrl(url)) {
      throw new HttpError(400, 'Μη αποδεκτός σύνδεσμος (επιτρέπονται μόνο http:// και https://).');
    }
    openExternal(url.trim());
    return { ok: true };
  });

  r.post('/api/otb/scout-xlsx', (req) => {
    const body = (req.body ?? {}) as { fileName?: unknown; base64?: unknown };
    if (typeof body.base64 !== 'string' || !body.base64.length) {
      throw new HttpError(400, 'Δεν δόθηκε αρχείο .xlsx.');
    }
    const buf = Buffer.from(body.base64, 'base64');
    if (buf.byteLength === 0) throw new HttpError(400, 'Κενό αρχείο .xlsx.');
    if (buf.byteLength > MAX_XLSX_BYTES) throw new HttpError(413, 'Το αρχείο .xlsx υπερβαίνει το όριο των 15 MB.');
    const fileName = typeof body.fileName === 'string' && body.fileName.trim() ? path.basename(body.fileName.trim()) : 'players.xlsx';
    try {
      return parseChessResultsXlsx(buf, fileName);
    } catch (e) {
      throw new HttpError(400, (e as Error).message || 'Αποτυχία ανάγνωσης .xlsx.');
    }
  });
}
