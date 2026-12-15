/**
 * PDF book alongside the board (digital or scanned): page-by-page viewer with pdf.js, offline (see pdfjs.ts).
 * Select or drag-and-drop a file, zoom, and remember the last page of each PDF (by name + size) to resume where you
 * left off. Everything runs locally on the user's machine.
 *
 * "Diagrams": the page (at ~1600 px) is sent to the local server (POST /api/book/page-diagrams), which detects boards
 * and their positions; clicking a diagram box sets it up on the board. "Crop": the user drags a rectangle around a
 * diagram that was not detected automatically.
 *
 * "Import pages": loads moves from one or a few pages (up to 20: a chapter or a game) onto the board. The PDF is
 * uploaded to the local server once on first request (POST /api/book/pdf-session), and its copy is deleted when
 * switching PDFs or closing the panel or window.
 *
 * "Snip": the user drags rectangles around any region (one of two games on a page, a column, continuation on the next
 * page), up to 8 in order. Snips (at ~1600 px per page) are read on the server like scanned pages
 * (POST /api/book/snip-import) and their games go to the board; "From board position": their moves start from the
 * current board position (e.g. a diagram loaded with a click).
 *
 * "Study database" (bottom bar): the database where book games and positions are saved (see studyDb.ts).
 * "Save & New" writes the board game there and clears the board; ◀ ▶ load saved database entries onto the board (in
 * save order); "Save all" writes all page diagrams as separate positions.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { BookUser, Bookmark, Check, ChevronLeft, ChevronRight, CircleHelp, Crop, Database, FileInput, FileText, FolderOpen, Grid3x3, MoveHorizontal, Pencil, Pin, Save, SaveAll, ScanSearch, Scissors, Tag, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ApiError, api, onServerEvent, pickFiles, type DbInfo } from '../api.ts';
import { HEADER_TAGS, mergeHeaders, pgnWithHeaders, readHeaderText, textLines, type HeaderTag, type TextPiece } from '../../core/headerSnip.ts';
import { parseHeaderBlock } from '../../core/pgn.ts';
import type { NameMatch } from '../../core/nameMatch.ts';
import { L } from '../i18n.ts';
import { reportError, useApp } from '../store.ts';
import { openPdf } from './pdfjs.ts';
import { addMark, loadMarks, markLabel, removeMark, renameMark, saveMarks, type PdfMark } from './bookmarks.ts';
import { bookEvent, diagramsPgn, storeStudyDb, storedStudyDb } from './studyDb.ts';
import './pdf-panel.css';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
/** page image width for diagram recognition (regardless of zoom level) */
const DETECT_W = 1600;
/** for "Snip": ~300-350 DPI (up to 4.5 pixels per pt), for small text in PP-OCR */
const SNIP_W = 2600;

/** A diagram on the page (server: pagediagrams.ts); `box` is in page fractions (0-1). */
interface Diagram {
  box: { x: number; y: number; w: number; h: number };
  /** FEN with White to move */
  fen: string;
  valid: boolean;
  source: 'net' | 'shapes';
}
/** server response: `box` here is in pixels of the `w` × `h` image */
type Found = { w: number; h: number; diagrams: Diagram[] };

/** "Import pages": maximum page range in a single read (server: MAX_SESSION_PAGES) */
const MAX_PAGES = 20;
/** A game from the parsed pages (server: books/import.ts); `moves` 0: a diagram position. */
interface PageGame {
  title: string;
  white: string;
  black: string;
  moves: number;
  pgn: string;
  page?: number;
}
type StartMode = 'auto' | 'board' | 'start';
type PagesResult = { games: PageGame[]; cancelled?: boolean; usedBoard?: boolean };
/** progress (server `bookPages` event); `upload`: PDF is uploading */
type Progress = { status: 'upload' | 'reading' | 'ocr' | 'parsing'; page: number; pages: number };

/** "Header": the names of the fields in the form */
const HEAD_LABELS: Record<HeaderTag, [string, string]> = {
  White: ['Λευκά', 'White'],
  WhiteElo: ['Elo λευκών', 'White Elo'],
  Black: ['Μαύρα', 'Black'],
  BlackElo: ['Elo μαύρων', 'Black Elo'],
  Event: ['Τουρνουά', 'Event'],
  Site: ['Τόπος', 'Site'],
  Date: ['Ημερομηνία', 'Date'],
  Round: ['Γύρος', 'Round'],
  Result: ['Αποτέλεσμα', 'Result'],
  ECO: ['ECO', 'ECO'],
  Annotator: ['Σχολιαστής', 'Annotator'],
};

/** "Header": the fields with player names, looked up in the name dictionary */
const NAME_TAGS = ['White', 'Black', 'Annotator'] as const;
type NameTag = (typeof NAME_TAGS)[number];
/** the status of the name dictionary (GET /api/names) */
type NamesStatus = { configured: boolean; builtIn?: boolean; name?: string; players?: number; error?: string };
/** "Header": what was read, the form fields and the dictionary's matches per name */
interface HeadForm {
  lines: string[];
  unused: string[];
  /** the fields as read (before the dictionary) */
  read: Partial<Record<HeaderTag, string>>;
  values: Partial<Record<HeaderTag, string>>;
  names: Partial<Record<NameTag, NameMatch>>;
  /** the line that the dictionary split into two players (without a separator between them) */
  paired?: string;
  /** read from the image (scanned page): which reader */
  ocr?: 'ppocr' | 'system';
}

/** "Snip": maximum snips in a single import (server: MAX_SNIPS) */
const MAX_SNIPS = 8;
/** A snip, in the order cropped by the user: `box` in page fractions, `png` in base64. */
interface Snip {
  page: number;
  box: Diagram['box'];
  png: string;
  /** pixels per inch of its image (for its page size on the server) */
  dpi: number;
  /** has PDF text (digital): the server parses it from text rather than the image */
  text: boolean;
}

/** PDF text inside `area` (fractions from top-left) of page `n`: start or center of a text item. */
async function textIn(doc: PDFDocumentProxy, n: number, area: Diagram['box']): Promise<boolean> {
  const p = await doc.getPage(n);
  const vp = p.getViewport({ scale: 1 });
  const tc = await p.getTextContent();
  const inside = (x: number, y: number) => {
    const [vx, vy] = vp.convertToViewportPoint(x, y);
    return vx >= area.x * vp.width && vx <= (area.x + area.w) * vp.width && vy >= area.y * vp.height && vy <= (area.y + area.h) * vp.height;
  };
  return tc.items.some((it) => 'str' in it && it.str.trim() !== '' && (inside(it.transform[4], it.transform[5]) || inside(it.transform[4] + it.width / 2, it.transform[5] + it.height / 2)));
}

/** "Header": the PDF's text inside area `area` (fractions) of page `n`, in lines (empty: it has no text). */
async function linesIn(doc: PDFDocumentProxy, n: number, area: Diagram['box']): Promise<string[]> {
  const p = await doc.getPage(n);
  const vp = p.getViewport({ scale: 1 });
  const tc = await p.getTextContent();
  const pieces: TextPiece[] = [];
  for (const it of tc.items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
    const h = it.height || Math.hypot(it.transform[2], it.transform[3]);
    const cx = x + it.width / 2;
    const cy = y - h / 2;
    if (cx >= area.x * vp.width && cx <= (area.x + area.w) * vp.width && cy >= area.y * vp.height && cy <= (area.y + area.h) * vp.height) {
      pieces.push({ str: it.str, x, y, w: it.width, h });
    }
  }
  return textLines(pieces);
}

/** Page `n` rendered at ~`targetW` pixels wide (regardless of view zoom), and pixels per pt. */
async function renderPage(doc: PDFDocumentProxy, n: number, targetW = DETECT_W, maxScale = 4): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
  const p = await doc.getPage(n);
  const scale = Math.min(maxScale, Math.max(1, targetW / p.getViewport({ scale: 1 }).width));
  const vp = p.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await p.render({ canvas, viewport: vp }).promise;
  return { canvas, scale };
}

/** The `area` region (fractions) of the image onto its own canvas. */
function cropTo(full: HTMLCanvasElement, area: Diagram['box']): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(area.w * full.width));
  c.height = Math.max(1, Math.round(area.h * full.height));
  c.getContext('2d')!.drawImage(full, Math.round(area.x * full.width), Math.round(area.y * full.height), c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

/** Encode a canvas as base64 PNG (for server JSON). */
async function pngBase64(c: HTMLCanvasElement): Promise<string> {
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!png) throw new Error(L('Η εικόνα της σελίδας δεν φτιάχτηκε.', 'The page image could not be made.'));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('FileReader'));
    r.readAsDataURL(png);
  });
}

/** The PDF (or PDF converted from EPUB) on the local server, for "Import pages" / "Snip". */
async function startSession(blob: Blob, name: string): Promise<string> {
  const res = await fetch(`/api/book/pdf-session?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: blob });
  const data = (await res.json().catch(() => null)) as { sid?: string; error?: string } | null;
  if (!res.ok || !data?.sid) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data.sid;
}

/** Convert EPUB to digital PDF on the local server (with disk cache). */
async function convertEpub(f: File): Promise<ArrayBuffer> {
  const res = await fetch(`/api/book/epub-to-pdf?name=${encodeURIComponent(f.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/epub+zip' },
    body: f,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error ?? `HTTP ${res.status}`);
  }
  return res.arrayBuffer();
}

/** Delete the PDF copy on the server (`keepalive`: still completes when closing the window). */
const closeSession = (sid: string) => void fetch(`/api/book/pdf-session/${sid}/close`, { method: 'POST', keepalive: true }).catch(() => {});

const gameName = (g: PageGame) => [g.white, g.black].filter(Boolean).join(' – ') || g.title;
/** "12 moves", or for a diagram position "pos · p. 45" */
const gameSize = (g: PageGame) =>
  g.moves ? L(`${g.moves} κιν.`, `${g.moves} mv.`) : g.page ? L(`θέση · σ. ${g.page}`, `position · p. ${g.page}`) : L('θέση', 'position');

/** Position with the side to move. */
const withTurn = (fen: string, turn: 'w' | 'b') => fen.split(' ').map((p, i) => (i === 1 ? turn : p)).join(' ');

/** Send the image (or page crop) to the server; diagrams return `box` in image pixels. */
async function detect(c: HTMLCanvasElement, single: boolean): Promise<Found> {
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!png) throw new Error(L('Η εικόνα της σελίδας δεν φτιάχτηκε.', 'The page image could not be made.'));
  const res = await fetch(`/api/book/page-diagrams${single ? '?single=1' : ''}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png });
  const data = (await res.json().catch(() => null)) as (Found & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data;
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isEpub = (f: File) => f.type === 'application/epub+zip' || /\.epub$/i.test(f.name);
const pageKey = (f: File) => `kb.pdfPage:${f.name}:${f.size}`;

/** "Header": the fields pinned for the whole book (they also go into the games of the "Snip") */
const PIN_TAGS = ['Event', 'Site'] as const;
type PinTag = (typeof PIN_TAGS)[number];
type Pins = Partial<Record<PinTag, string>>;
const pinKey = (f: File) => `kb.pdfPins:${f.name}:${f.size}`;

function storedPins(f: File): Pins {
  try {
    const v = JSON.parse(localStorage.getItem(pinKey(f)) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(PIN_TAGS.flatMap((t) => (typeof v[t] === 'string' && v[t].trim() ? [[t, v[t].trim()]] : [])));
  } catch {
    return {};
  }
}

function storePins(f: File, pins: Pins): void {
  try {
    if (Object.keys(pins).length) localStorage.setItem(pinKey(f), JSON.stringify(pins));
    else localStorage.removeItem(pinKey(f));
  } catch {
    // (no localStorage: they last only while the book is open)
  }
}

function storedPage(f: File): number {
  try {
    return Number(localStorage.getItem(pageKey(f))) || 1;
  } catch {
    return 1;
  }
}

/** User-friendly messages for pdf.js errors. */
function pdfError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'PasswordException') return L('Το PDF έχει κωδικό. Άνοιξέ το, αποθήκευσέ το χωρίς κωδικό και δοκίμασε ξανά.', 'The PDF is password-protected. Open it, save it without a password and try again.');
  if (name === 'InvalidPDFException') return L('Το αρχείο δεν είναι έγκυρο PDF ή είναι κατεστραμμένο.', 'The file is not a valid PDF or it is damaged.');
  const msg = (e as Error | null)?.message ?? String(e);
  return L(`Το PDF δεν άνοιξε: ${msg}`, `The PDF did not open: ${msg}`);
}

/** "Study database": what the board shows and its actions. */
export interface StudyLink {
  /** current board game, when loaded from a database */
  board?: { dbId: string; gameId: number };
  /** the board has something to save (not the initial position with no moves) */
  canSave: boolean;
  /** save board game to database (`event` if unset) and clear board; false: cancelled/failed */
  save: (dbId: string, event: string) => Promise<boolean>;
  /** load database game `gameId` onto board; false: not loaded (e.g. user kept current changes) */
  open: (dbId: string, gameId: number, viewKey: string) => Promise<boolean>;
}

/** the "+ New database..." option in the list */
const NEW_DB = '__new__';

/**
 * `onPosition`: diagram position for the board; `edit`: open in "Setup position" first. `onGame`: game from
 * "Import pages" (PGN) for the board; false when not loaded (e.g. user kept current changes). `study`: the
 * "Study database".
 */
export function PdfPanel({
  onClose,
  onPosition,
  onGame,
  boardFen,
  headers,
  onHeaders,
  study,
}: {
  onClose: () => void;
  onPosition: (fen: string, edit: boolean) => void;
  onGame: (pgn: string) => boolean;
  /** current board position (for "Snip" with "From board position") */
  boardFen: () => string;
  /** "Header": the headers of the board's game, and the new ones (all together) */
  headers: () => Record<string, string>;
  onHeaders: (h: Record<string, string>) => void;
  study: StudyLink;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [pageText, setPageText] = useState('1');
  /** PDF bookmarks (bookmarks.ts), their popover, and the page before the last bookmark jump */
  const [marks, setMarks] = useState<PdfMark[]>([]);
  const [marksOpen, setMarksOpen] = useState(false);
  const [markName, setMarkName] = useState('');
  const [renaming, setRenaming] = useState<PdfMark | null>(null);
  const [back, setBack] = useState<number | null>(null);
  const marksRef = useRef<HTMLSpanElement>(null);
  /** null: fit to width */
  const [zoom, setZoom] = useState<number | null>(null);
  /** displayed scale (for % readout and -/+ stepping from fit-to-width) */
  const [shown, setShown] = useState(1);
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const [busyMsg, setBusyMsg] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  /** requested diagrams per page (for the open PDF); `hidden`: pages with hidden boxes */
  const [found, setFound] = useState<Record<number, Diagram[]>>({});
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [scanning, setScanning] = useState(false);
  /** "Crop": dragging a rectangle over the page; `rect` is the live rectangle while dragging (page fractions) */
  const [cropping, setCropping] = useState(false);
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** clicked diagram: menu shown next to it */
  const [pick, setPick] = useState<Diagram | null>(null);
  const [note, setNote] = useState('');
  /** "Import pages": the "From - To" bar, progress, detected games, and the loaded game */
  const [imp, setImp] = useState<{ from: string; to: string } | null>(null);
  const [reading, setReading] = useState<Progress | null>(null);
  const [games, setGames] = useState<PageGame[]>([]);
  /** source of the `games` list: "Import pages" or "Snip" (shown in its bar) */
  const [gamesFrom, setGamesFrom] = useState<'pages' | 'snip'>('pages');
  const [current, setCurrent] = useState(-1);
  const [impNote, setImpNote] = useState('');
  /** "Header": rectangle dragging is on, the lines that were read and the form fields */
  const [heading, setHeading] = useState(false);
  const [head, setHead] = useState<HeadForm | null>(null);
  const [names, setNames] = useState<NamesStatus | null>(null);
  const namesPath = useApp((s) => s.settings?.namesPath ?? '');
  const saveSettings = useApp((s) => s.saveSettings);
  const headListId = useId();
  const [headOverwrite, setHeadOverwrite] = useState(false);
  const [headNote, setHeadNote] = useState('');
  /** "Header": reading the image (OCR) is running */
  const [headBusy, setHeadBusy] = useState(false);
  /** "Header": the book's pinned fields (Event, Site) */
  const [pins, setPinsState] = useState<Pins>({});
  const setPins = (next: Partial<Record<PinTag, string | undefined>>) => {
    const clean: Pins = Object.fromEntries(PIN_TAGS.flatMap((t) => (next[t]?.trim() ? [[t, next[t]!.trim()]] : [])));
    setPinsState(clean);
    if (file) storePins(file, clean);
  };
  /** "Snip": the next rectangle is the game's header; and the header that was read (for "Import") */
  const [snipHeadMode, setSnipHeadMode] = useState(false);
  const [snipHead, setSnipHead] = useState<Record<string, string> | null>(null);
  /** the form values: what was read, and the pinned fields where nothing was read */
  const baseValues = (read: Partial<Record<HeaderTag, string>>): Partial<Record<HeaderTag, string>> => ({ ...pins, ...read });
  /** "Snip": bar open state (and rectangle dragging), queue, image being prepared, running import */
  const [snipping, setSnipping] = useState(false);
  const [snips, setSnips] = useState<Snip[]>([]);
  const [snipBusy, setSnipBusy] = useState(false);
  const [snipRun, setSnipRun] = useState<Progress | null>(null);
  const [snipNote, setSnipNote] = useState('');
  const [snipUsedBoard, setSnipUsedBoard] = useState(false);
  const [startMode, setStartMode] = useState<StartMode>('auto');
  /** "Moves only (no comments)", shared by "Import pages" and "Snip" */
  const [movesOnly, setMovesOnly] = useState(false);
  /** ID of the running snip import (for progress and "Cancel") */
  const snipId = useRef<string | null>(null);
  /** "Study database": the PDF's database, its list (save order; `index` 1...: board game position in it) */
  const library = useApp((s) => s.library);
  const toast = useApp((s) => s.toast);
  const [studyDb, setStudyDb] = useState<string | null>(null);
  const [list, setList] = useState<{ key: string; count: number; index: number | null } | null>(null);
  const [listRev, setListRev] = useState(0);
  const [studyBusy, setStudyBusy] = useState(false);
  /** "Save all": pages already saved, per database ("dbId:page") */
  const [savedAll, setSavedAll] = useState<ReadonlySet<string>>(new Set());
  /** server session for the open PDF (created on first "Import"); `stop`: "Cancel" while uploading */
  const sid = useRef<string | null>(null);
  const stop = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  /** PDF Blob to upload to the server (same as the file for PDF, or the converted PDF for EPUB) */
  const pdfBlobRef = useRef<Blob | null>(null);
  const closed = useRef(false);
  /** mouse wheel: last wheel event and whether inertia is ignored; `toBottom`: open the new page scrolled to bottom */
  const wheel = useRef({ last: -Infinity, hold: false });
  const toBottom = useRef(false);
  const pages = doc?.numPages ?? 0;

  // close the document (and its worker) with the panel; also close the "Import pages" session when closing
  // the window
  useEffect(() => {
    closed.current = false;
    const unload = () => {
      if (sid.current) closeSession(sid.current);
      sid.current = null;
      cancelSnips();
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      closed.current = true;
      window.removeEventListener('beforeunload', unload);
      unload();
      void docRef.current?.loadingTask.destroy();
      docRef.current = null;
    };
  }, []);

  useEffect(
    () =>
      onServerEvent('bookPages', (p: Progress & { sid: string }) => {
        if (p.sid === sid.current) setReading((r) => r && { status: p.status, page: p.page, pages: p.pages });
      }),
    [],
  );
  useEffect(
    () =>
      onServerEvent('bookSnip', (p: Progress & { id: string }) => {
        if (p.id === snipId.current) setSnipRun((r) => r && { status: p.status, page: p.page, pages: p.pages });
      }),
    [],
  );

  const open = async (f: File | undefined) => {
    if (!f) return;
    const epub = isEpub(f);
    if (!isPdf(f) && !epub) {
      setError(L('Χρειάζεται αρχείο PDF ή EPUB.', 'A PDF or EPUB file is needed.'));
      return;
    }
    setBusy(true);
    setBusyMsg(epub ? L('Ετοιμάζεται το EPUB…', 'Preparing EPUB…') : L('Άνοιγμα…', 'Opening…'));
    setError('');
    try {
      const buf = epub ? await convertEpub(f) : await f.arrayBuffer();
      const blob = epub ? new Blob([buf], { type: 'application/pdf' }) : f;
      const d = await openPdf(new Uint8Array(buf));
      if (closed.current) {
        void d.loadingTask.destroy();
        return;
      }
      void docRef.current?.loadingTask.destroy();
      docRef.current = d;
      pdfBlobRef.current = blob;
      // switching books: close the previous book's session (and stop parsing it)
      if (sid.current) closeSession(sid.current);
      sid.current = null;
      setImp(null);
      setReading(null);
      setGames([]);
      setImpNote('');
      setDoc(d);
      setFile(f);
      setFound({});
      setHidden(new Set());
      setCropping(false);
      setHeading(false);
      setHead(null);
      setHeadNote('');
      setSnipHead(null);
      setSnipHeadMode(false);
      setPinsState(storedPins(f));
      // (snips belong to the previous book: clear the queue and stop their import)
      cancelSnips();
      snipId.current = null;
      setSnipRun(null);
      setSnips([]);
      setSnipping(false);
      setSnipNote('');
      setSnipUsedBoard(false);
      setStudyDb(storedStudyDb(f));
      setSavedAll(new Set());
      setMarks(loadMarks(f));
      setMarksOpen(false);
      setRenaming(null);
      setBack(null);
      setPage(Math.min(Math.max(1, storedPage(f)), d.numPages));
    } catch (e) {
      setError(epub ? (e as Error).message : pdfError(e));
    } finally {
      setBusy(false);
      setBusyMsg('');
    }
  };

  // page state: input field, scrolled to top, and saved for reopening the same PDF
  useEffect(() => {
    setPageText(String(page));
    view.current?.scrollTo(0, 0);
    setPick(null);
    setRect(null);
    setNote('');
    if (!file) return;
    try {
      localStorage.setItem(pageKey(file), String(page));
    } catch {
      /* not saved: next time it opens on the first page */
    }
  }, [file, page]);

  // width for fit-to-width (debounced slightly while dragging the splitter)
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    let t = 0;
    let first = true;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.floor(e.contentRect.width);
      clearTimeout(t);
      if (first) setWidth(w);
      else t = window.setTimeout(() => setWidth(w), 120);
      first = false;
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [doc]);

  useEffect(() => {
    const c = canvas.current;
    if (!doc || !c || (zoom === null && width <= 0)) return;
    let task: RenderTask | null = null;
    let alive = true;
    void (async () => {
      try {
        const p = await doc.getPage(page);
        if (!alive) return;
        const natural = p.getViewport({ scale: 1 });
        const scale = zoom ?? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, width / natural.width));
        // crisp rendering even with Windows display scaling (125%, 150%), capped at ~16M pixels
        const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(16e6 / (natural.width * natural.height * scale * scale)));
        const vp = p.getViewport({ scale: scale * dpr });
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        c.style.width = `${Math.floor(vp.width / dpr)}px`;
        c.style.height = `${Math.floor(vp.height / dpr)}px`;
        setShown(scale);
        // previous page via scroll wheel: open at the bottom
        if (toBottom.current && view.current) view.current.scrollTop = view.current.scrollHeight;
        toBottom.current = false;
        task = p.render({ canvas: c, viewport: vp });
        await task.promise;
      } catch (e) {
        if (alive && (e as { name?: string } | null)?.name !== 'RenderingCancelledException') setError(pdfError(e));
      }
    })();
    return () => {
      alive = false;
      task?.cancel();
    };
  }, [doc, page, zoom, width]);

  // the study database, if it still exists in the library
  const linkedInfo = library.find((d) => d.id === studyDb);
  const linked = linkedInfo ? linkedInfo.id : null;
  const boardDb = study.board?.dbId;
  const boardGame = study.board?.gameId;

  // study database list: count and position of the current board game; refreshed after each database change
  useEffect(() => {
    if (!linked) return setList(null);
    let alive = true;
    void (async () => {
      try {
        const v = await api.post<{ key: string; count: number }>(`/api/db/${linked}/view`, { filter: {}, sort: { col: 'id', desc: false } });
        let index: number | null = null;
        if (boardDb === linked && boardGame && v.count) {
          const n = await api.get<{ index: number }>(`/api/db/${linked}/neighbors?key=${encodeURIComponent(v.key)}&game=${boardGame}`);
          if (n.index >= 0) index = n.index + 1;
        }
        if (alive) setList({ key: v.key, count: v.count, index });
      } catch {
        if (alive) setList(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [linked, boardDb, boardGame, listRev]);
  useEffect(() => {
    if (!linked) return;
    const fn = (e: Event) => {
      if ((e as CustomEvent<string>).detail === linked) setListRev((r) => r + 1);
    };
    window.addEventListener('knightbase:db-changed', fn);
    return () => window.removeEventListener('knightbase:db-changed', fn);
  }, [linked]);

  const go = (n: number) => {
    if (!pages) return;
    const p = Math.min(pages, Math.max(1, Math.round(n) || 1));
    setPage(p);
    setPageText(String(p));
  };

  /** Bookmarks are editable and persist for the next time the same PDF is opened. */
  const updateMarks = (next: PdfMark[]) => {
    setMarks(next);
    if (file) saveMarks(file, next);
  };
  /** Jump to a bookmark (without modifying it); "← p. X" returns to where you came from. */
  const jumpTo = (n: number) => {
    if (n !== page) setBack(page);
    go(n);
    setMarksOpen(false);
  };
  const commitRename = () => {
    if (renaming) updateMarks(renameMark(marks, renaming.page, renaming.name));
    setRenaming(null);
  };
  // bookmarks popover closes on outside click (preserving an in-progress rename)
  useEffect(() => {
    if (!marksOpen) return;
    const fn = (e: PointerEvent) => {
      if (marksRef.current?.contains(e.target as Node)) return;
      commitRename();
      setMarksOpen(false);
    };
    document.addEventListener('pointerdown', fn);
    return () => document.removeEventListener('pointerdown', fn);
  });

  const zoomBy =(k: number) => setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(shown * k * 100) / 100)));

  /** Diagram boxes on page `n` are shown (`on`) or hidden. */
  const showOn = (n: number, on: boolean) =>
    setHidden((h) => {
      if (h.has(n) !== on) return h;
      const s = new Set(h);
      if (on) s.delete(n);
      else s.add(n);
      return s;
    });
  const noDiagram = () =>
    setNote(L('Δεν βρέθηκε διάγραμμα σε αυτή τη σελίδα. Με το «Κόψε» σέρνεις ένα ορθογώνιο γύρω από το διάγραμμα.', 'No diagram found on this page. With “Crop” you drag a rectangle around the diagram.'));

  /**
   * "Diagrams": the first time on a page, fetches them from the server; afterwards the button (or Esc) toggles
   * the boxes from memory without a new request.
   */
  const toggleDiagrams = () => {
    setCropping(false);
    setPick(null);
    const list = found[page];
    if (!list) return void scan();
    const on = hidden.has(page);
    showOn(page, on);
    if (on && !list.length) noDiagram();
    else setNote('');
  };

  /**
   * Wheel at page edges: scrolling down at the bottom goes to the next page, scrolling up at the top goes to the
   * previous page (which opens at its bottom). Only triggers on a wheel gesture starting at the edge after ~250 ms
   * of idle time: ignores continued in-page scrolling and multi-page jumps.
   */
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || !e.deltaY) return;
    const w = wheel.current;
    const quiet = e.timeStamp - w.last > 250;
    w.last = e.timeStamp;
    if (w.hold && !quiet) return;
    w.hold = true;
    const el = e.currentTarget;
    const down = e.deltaY > 0;
    if (down ? page >= pages || el.scrollTop + el.clientHeight < el.scrollHeight - 2 : page <= 1 || el.scrollTop > 1) return;
    toBottom.current = !down;
    go(page + (down ? 1 : -1));
  };

  /**
   * Recognition on the visible page: full page ("Diagrams"), or the user-cropped `area` (page fractions).
   * The page is re-rendered at ~1600 pixels regardless of the current view zoom.
   */
  const scan = async (area?: { x: number; y: number; w: number; h: number }) => {
    if (!doc || scanning) return;
    const n = page;
    setScanning(true);
    setNote('');
    setPick(null);
    try {
      const { canvas: full } = await renderPage(doc, n);
      const ox = area ? Math.round(area.x * full.width) : 0;
      const oy = area ? Math.round(area.y * full.height) : 0;
      const r = await detect(area ? cropTo(full, area) : full, Boolean(area));
      // from submitted image pixels to page fractions
      const list = r.diagrams.map((d) => ({ ...d, box: { x: (ox + d.box.x) / full.width, y: (oy + d.box.y) / full.height, w: d.box.w / full.width, h: d.box.h / full.height } }));
      setFound((f) => ({ ...f, [n]: area ? [...(f[n] ?? []), ...list] : list }));
      showOn(n, true);
      if (area) {
        setCropping(false);
        setPick(list[0] ?? null);
      } else if (!list.length) noDiagram();
    } catch (e) {
      setNote(L(`Η αναγνώριση απέτυχε: ${(e as Error).message}`, `Recognition failed: ${(e as Error).message}`));
    } finally {
      setScanning(false);
    }
  };

  /** Load game `i` from the list onto the board. */
  const load = (i: number) => {
    if (games[i] && onGame(games[i].pgn)) setCurrent(i);
  };

  /**
   * Games from "Import pages" or "Snip": a single game opens on the board, multiple stay in a list.
   * Status message for the user (`none` when nothing was found).
   */
  const showGames = (res: PagesResult | null, from: 'pages' | 'snip', none: string): string => {
    if (!res || res.cancelled) return L('Η ανάγνωση ακυρώθηκε.', 'Reading cancelled.');
    if (!res.games.length) return none;
    if (res.games.length === 1) {
      const g = res.games[0];
      return onGame(g.pgn) ? L(`Στη σκακιέρα: ${gameName(g) || L('η θέση', 'the position')} (${gameSize(g)})`, `On the board: ${gameName(g) || 'the position'} (${gameSize(g)})`) : '';
    }
    setGames(res.games);
    setGamesFrom(from);
    const n = res.games.length;
    return res.games.some((g) => g.moves)
      ? L(`Βρέθηκαν ${n} παρτίδες: διάλεξε ποια θα ανοίξει στη σκακιέρα.`, `${n} games found: choose which one opens on the board.`)
      : L(`Χωρίς κινήσεις· βρέθηκαν ${n} θέσεις διαγραμμάτων: διάλεξε ποια θα ανοίξει στη σκακιέρα.`, `No moves; ${n} diagram positions found: choose which one opens on the board.`);
  };

  /** "Import pages": pages "From" - "To" are read on the server and their games are sent to the board. */
  const importPages = async () => {
    if (!file || !imp || reading) return;
    const num = (s: string) => Math.min(pages, Math.max(1, Math.round(Number(s)) || page));
    const [from, to] = [num(imp.from), num(imp.to)].sort((a, b) => a - b);
    setImp({ from: String(from), to: String(to) });
    if (to - from + 1 > MAX_PAGES) {
      setImpNote(L(`Ως ${MAX_PAGES} σελίδες κάθε φορά (ένα κεφάλαιο ή μία παρτίδα).`, `Up to ${MAX_PAGES} pages at a time (a chapter or a game).`));
      return;
    }
    const d = docRef.current;
    stop.current = false;
    setImpNote('');
    setGames([]);
    setCurrent(-1);
    setReading({ status: 'upload', page: 0, pages: to - from + 1 });
    try {
      let res: PagesResult | null = null;
      for (let tries = 0; !res; tries++) {
        if (!sid.current) {
          const s = await startSession(pdfBlobRef.current ?? file, file.name);
          // another book was opened or the panel was closed in the meantime
          if (docRef.current !== d) return closeSession(s);
          sid.current = s;
        }
        if (stop.current) break;
        try {
          res = await api.post<PagesResult>(`/api/book/pdf-session/${sid.current}/pages`, { from, to, ...(movesOnly ? { movesOnly: true } : {}) });
        } catch (e) {
          // session expired on the server (one hour idle or restart): re-upload the PDF once
          if (!(e instanceof ApiError && e.status === 404 && !tries)) throw e;
          sid.current = null;
        }
      }
      if (docRef.current !== d) return;
      setImpNote(showGames(res, 'pages', L('Δεν βρέθηκαν κινήσεις σε αυτές τις σελίδες.', 'No moves were found on these pages.')));
    } catch (e) {
      if (docRef.current === d) setImpNote(L(`Η εισαγωγή απέτυχε: ${(e as Error).message}`, `Import failed: ${(e as Error).message}`));
    } finally {
      if (docRef.current === d) setReading(null);
    }
  };

  const cancelPages = () => {
    stop.current = true;
    if (sid.current) void api.post(`/api/book/pdf-session/${sid.current}/cancel`).catch(() => {});
  };

  // "Header": the status of the name dictionary (the server loads it now, so it is ready at the first rectangle)
  useEffect(() => {
    if (!heading && !snipping) return;
    let alive = true;
    setNames(null);
    api
      .get<NamesStatus>('/api/names')
      .then((st) => alive && setNames(st))
      .catch(() => alive && setNames({ configured: true, error: L('Το λεξικό δεν διαβάστηκε', 'The dictionary could not be read') }));
    return () => {
      alive = false;
    };
  }, [heading, snipping, namesPath]);

  /**
   * The names of the fields in the dictionary: where the match is safe, the field takes the dictionary's form; the
   * suggestions become the field's list.
   */
  const withNames = async (form: HeadForm): Promise<HeadForm> => {
    const tags = NAME_TAGS.filter((t) => form.read[t]?.trim());
    // no players: maybe a line has them without a separator ("Max Euwe Paul Keres": OCR lost the dash)
    const pairs = form.read.White || form.read.Black ? [] : form.unused.slice(0, 4);
    if (!tags.length && !pairs.length) return { ...form, values: baseValues(form.read), names: {}, paired: undefined };
    const r = await api.post<{ matches: NameMatch[]; pairs?: Array<{ white: NameMatch; black: NameMatch } | null> }>('/api/names/match', {
      names: tags.map((t) => form.read[t]),
      pairs,
    });
    const values = baseValues(form.read);
    const found: Partial<Record<NameTag, NameMatch>> = {};
    tags.forEach((t, i) => {
      const m = r.matches[i];
      if (!m) return;
      found[t] = m;
      if (m.auto && m.best) values[t] = m.best;
    });
    const i = (r.pairs ?? []).findIndex(Boolean);
    const pair = r.pairs?.[i];
    if (!pair) return { ...form, values, names: found, paired: undefined };
    // (surnames only, "Rubinstein Schlechter": the dictionary's surname, and the full name in the field's list)
    values.White = pair.white.auto ? pair.white.best : pair.white.query;
    values.Black = pair.black.auto ? pair.black.best : pair.black.query;
    return { ...form, values, names: { ...found, White: pair.white, Black: pair.black }, paired: pairs[i] };
  };

  /** "Name dictionary": a text file of the user's ("Surname, Given name" per line); empty: the built-in one. */
  const chooseNames = async (file?: string) => {
    const p = file ?? (await pickFiles('text').catch(() => []))[0];
    if (p === undefined) return;
    try {
      await saveSettings({ namesPath: p });
      if (head) setHead(await withNames({ ...head, values: baseValues(head.read) }));
    } catch (e) {
      setHeadNote(L(`Το λεξικό ονομάτων δεν διαβάστηκε: ${(e as Error).message}`, `The name dictionary could not be read: ${(e as Error).message}`));
    }
  };

  /** "Header": the headers from the PDF's text inside area `area` of the page shown. */
  const readHead = async (area: Diagram['box']) => {
    if (!doc || headBusy) return;
    const d = doc;
    const n = page;
    setHeadNote('');
    try {
      let lines = await linesIn(d, n, area);
      let ocr: HeadForm['ocr'];
      if (docRef.current !== d) return;
      if (!lines.length) {
        // a scanned page (no PDF text there): the rectangle's image goes through OCR on the server
        setHeadBusy(true);
        try {
          const { canvas: full } = await renderPage(d, n, SNIP_W, 4.5);
          const png = await pngBase64(cropTo(full, area));
          const r = await api.post<{ lines: string[]; engine: 'ppocr' | 'system' }>('/api/book/header-ocr', { png });
          lines = r.lines;
          ocr = r.engine;
        } finally {
          setHeadBusy(false);
        }
        if (docRef.current !== d) return;
        if (!lines.length) {
          setHead(null);
          setHeadNote(L('Δεν διαβάστηκε κείμενο στο ορθογώνιο: σύρε ένα λίγο μεγαλύτερο γύρω από τα ονόματα.', 'No text was read in the rectangle: drag a slightly larger one around the names.'));
          return;
        }
      }
      const r = readHeaderText(lines);
      const form: HeadForm = { lines, unused: r.unused, read: r.headers, values: baseValues(r.headers), names: {}, ocr };
      let named = form;
      try {
        named = await withNames(form);
      } catch (e) {
        setHeadNote(L(`Το λεξικό ονομάτων δεν διαβάστηκε: ${(e as Error).message}`, `The name dictionary could not be read: ${(e as Error).message}`));
      }
      if (docRef.current !== d) return;
      setHead(named);
      if (!Object.keys(r.headers).length) setHeadNote(L('Δεν αναγνωρίστηκε κανένα πεδίο: συμπλήρωσέ τα ή σύρε άλλο ορθογώνιο.', 'No field was recognised: fill them in or drag another rectangle.'));
    } catch (e) {
      setHeadNote(L(`Η ανάγνωση απέτυχε: ${(e as Error).message}`, `Reading failed: ${(e as Error).message}`));
    }
  };

  /** "Apply": the form fields onto the board's game (only in empty fields, unless overwriting was asked for). */
  const applyHead = () => {
    if (!head) return;
    const values = Object.fromEntries(Object.entries(head.values).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v));
    if (snipping) {
      // ("Snip": the header waits for "Import")
      setSnipHead(values);
      setSnipHeadMode(false);
      setHead(null);
      setHeadNote('');
      return;
    }
    onHeaders(mergeHeaders(headers(), values, headOverwrite));
    setHead(null);
    setHeadNote(L('Η κεφαλίδα της παρτίδας ενημερώθηκε.', 'The game header was updated.'));
  };

  /** "Snip": append the `area` of the visible page to the end of the queue (page image rendered at ~1600 pixels). */
  const addSnip = async (area: Diagram['box']) => {
    if (!doc || snipBusy || snips.length >= MAX_SNIPS) return;
    const d = doc;
    const n = page;
    setSnipBusy(true);
    setSnipNote('');
    try {
      const { canvas: full, scale } = await renderPage(d, n, SNIP_W, 4.5);
      const png = await pngBase64(cropTo(full, area));
      const text = await textIn(d, n, area).catch(() => false);
      if (docRef.current !== d) return;
      setSnips((s) => (s.length >= MAX_SNIPS ? s : [...s, { page: n, box: area, png, dpi: Math.round(scale * 72), text }]));
    } catch (e) {
      setSnipNote(L(`Το απόκομμα δεν φτιάχτηκε: ${(e as Error).message}`, `The snip could not be made: ${(e as Error).message}`));
    } finally {
      setSnipBusy(false);
    }
  };

  /**
   * "Import" snips: read sequentially on the server and their games are sent to the board. If they contain
   * PDF text (digital), the server reads from text: the PDF is uploaded once in the "Import pages" session
   * (and re-uploaded once if it expired in the meantime).
   */
  /**
   * The games of the "Snip" with the book's pinned fields, and the snip's header on the first one (the
   * game of the snips; if more came out, the others are continuations or other games without their own header).
   */
  const snipGames = (res: PagesResult): PagesResult => {
    if (!snipHead && !Object.keys(pins).length) return res;
    const name = (v: string | undefined) => (v && !/^[?\s]*$/.test(v) ? v : '');
    const games = res.games.map((g, i) => {
      let pgn = pgnWithHeaders(g.pgn, pins, true);
      if (i === 0 && snipHead) pgn = pgnWithHeaders(pgn, snipHead, true);
      const h = parseHeaderBlock(pgn).headers;
      return { ...g, pgn, white: name(h.White) || g.white, black: name(h.Black) || g.black };
    });
    return { ...res, games };
  };

  const importSnips = async () => {
    if (!snips.length || snipRun) return;
    const d = docRef.current;
    const id = crypto.randomUUID();
    snipId.current = id;
    setSnipNote('');
    setSnipUsedBoard(false);
    setGames([]);
    setCurrent(-1);
    setSnipRun({ status: 'upload', page: 0, pages: snips.length });
    const body = {
      id,
      name: file?.name ?? '',
      snips: snips.map(({ page: p, png, dpi, box }) => ({ page: p, png, dpi, box })),
      startMode,
      ...(startMode !== 'start' ? { startFen: boardFen() } : {}),
      ...(movesOnly ? { movesOnly: true } : {}),
    };
    const digital = file && snips.some((s) => s.text) ? file : null;
    try {
      let res: PagesResult | null = null;
      for (let tries = 0; !res; tries++) {
        if (digital && !sid.current) {
          const s = await startSession(pdfBlobRef.current ?? digital, digital.name);
          if (docRef.current !== d) return closeSession(s);
          sid.current = s;
        }
        try {
          res = await api.post<PagesResult>('/api/book/snip-import', { ...body, ...(digital ? { sid: sid.current } : {}) });
        } catch (e) {
          if (!(digital && e instanceof ApiError && e.status === 404 && !tries)) throw e;
          sid.current = null;
        }
      }
      if (docRef.current === d) {
        setSnipUsedBoard(Boolean(res?.usedBoard && res.games.length > 0));
        setSnipNote(showGames(res && snipGames(res), 'snip', L('Δεν βρέθηκαν κινήσεις στα αποκόμματα.', 'No moves were found in the snips.')));
      }
    } catch (e) {
      if (docRef.current === d) setSnipNote(L(`Η εισαγωγή απέτυχε: ${(e as Error).message}`, `Import failed: ${(e as Error).message}`));
    } finally {
      if (snipId.current === id) {
        snipId.current = null;
        setSnipRun(null);
      }
    }
  };

  /** "Cancel" snip import (also triggered when switching PDFs or closing the panel). */
  const cancelSnips = () => {
    if (snipId.current) void api.post(`/api/book/snip-import/${snipId.current}/cancel`).catch(() => {});
  };

  /** "Moves only (no comments)": shared across the "Import pages" and "Snip" bars */
  const movesOnlyBox = (disabled: boolean) => (
    <label
      title={L(
        'Χωρίς τα σχόλια του βιβλίου: μένουν οι κινήσεις, οι βαριάντες και τα σύμβολα !! ! ? ??',
        'Without the comments of the book: the moves, variations and the !! ! ? ?? symbols stay',
      )}
    >
      <input type="checkbox" checked={movesOnly} disabled={disabled} onChange={(e) => setMovesOnly(e.target.checked)} />
      {L('Μόνο κινήσεις (χωρίς σχόλια)', 'Moves only (no comments)')}
    </label>
  );

  const progressText = (r: Progress, snip = false) =>
    r.status === 'upload'
      ? L('Προετοιμασία…', 'Preparing…')
      : r.status === 'reading'
      ? snip
        ? L(`Ανάγνωση αποκόμματος ${r.page}/${r.pages}…`, `Reading snip ${r.page}/${r.pages}…`)
        : L(`Ανάγνωση σελίδας ${r.page}/${r.pages}…`, `Reading page ${r.page}/${r.pages}…`)
      : r.status === 'ocr'
      ? L(`Αναγνώριση κειμένου ${r.page}/${r.pages}…`, `Text recognition ${r.page}/${r.pages}…`)
      : L('Ανάλυση των κινήσεων…', 'Analysing the moves…');

  /** Study database for the PDF; "+ New database...": pick name and folder via the Windows dialog (defaults to PDF name). */
  const linkDb = async (v: string) => {
    if (!file) return;
    let id: string | null = v || null;
    if (v === NEW_DB) {
      try {
        const path = (await pickFiles('savedb', { name: `${file.name.replace(/\.(pdf|epub)$/i, '')}.kbdb` }))[0];
        if (!path) return;
        const name = path.split(/[\\/]/).pop()!.replace(/\.(kbdb|skdb)$/i, '');
        const r = await api.post<{ entry: DbInfo }>('/api/library/new', { name, file: path });
        await useApp.getState().refreshLibrary();
        id = r.entry.id;
      } catch (e) {
        return reportError(e);
      }
    }
    setStudyDb(id);
    storeStudyDb(file, id);
  };

  /** "Save & New": save the current game or board position to the study database, then reset the board for the next one. */
  const saveAndNew = async () => {
    if (!linked || !file || studyBusy) return;
    setStudyBusy(true);
    try {
      if (await study.save(linked, bookEvent(file.name, page))) setListRev((r) => r + 1);
    } finally {
      setStudyBusy(false);
    }
  };

  /** ◀ ▶: load previous / next database entry onto the board (from another game: ▶ loads first, ◀ loads last). */
  const step = async (dir: 1 | -1) => {
    if (!linked || !list?.count || studyBusy) return;
    const i = list.index === null ? (dir > 0 ? 1 : list.count) : list.index + dir;
    if (i < 1 || i > list.count) return;
    setStudyBusy(true);
    try {
      const r = await api.get<{ rows: { id: number }[] }>(`/api/db/${linked}/rows?key=${encodeURIComponent(list.key)}&offset=${i - 1}&limit=1`);
      const id = r.rows[0]?.id;
      if (id && (await study.open(linked, id, list.key))) setList((l) => l && { ...l, index: i });
    } catch (e) {
      // list expired on the server: rebuild it
      if (e instanceof ApiError && e.status === 410) setListRev((r) => r + 1);
      else reportError(e);
    } finally {
      setStudyBusy(false);
    }
  };

  /** "Save all to database": valid diagrams on the page, sent in one request, one entry each. */
  const saveAll = async () => {
    if (!linked || !file || studyBusy) return;
    const { pgn, count } = diagramsPgn(
      diagrams.filter((d) => d.valid).map((d) => d.fen),
      bookEvent(file.name, page),
    );
    if (!count) return;
    setStudyBusy(true);
    try {
      await api.post(`/api/db/${linked}/games`, { pgn });
      setSavedAll((s) => new Set(s).add(`${linked}:${page}`));
      setListRev((r) => r + 1);
      toast(L(`${count} θέσεις αποθηκεύτηκαν στη βάση «${linkedInfo?.name ?? ''}»`, `${count} positions saved to “${linkedInfo?.name ?? ''}”`), 'ok');
      void useApp.getState().refreshLibrary();
    } catch (e) {
      reportError(e);
    } finally {
      setStudyBusy(false);
    }
  };

  /** Position on the page (fractions) from the pointer coordinates. */
  const at = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const pct = (b: Diagram['box']): React.CSSProperties => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const choose = (turn: 'w' | 'b' | null) => {
    if (!pick) return;
    onPosition(withTurn(pick.fen, turn ?? 'w'), turn === null);
    setPick(null);
  };
  /** Found games (when more than one): clicking an entry opens it on the board. */
  const gameList = (label: string) =>
    games.length > 1 && (
      <ul className="pdf-games" aria-label={label}>
        {games.map((g, i) => (
          <li key={i}>
            <button type="button" className={i === current ? 'on' : undefined} aria-current={i === current || undefined} title={g.title} onClick={() => load(i)}>
              <span className="pdf-game-name">{gameName(g) || L(`Θέση ${i + 1}`, `Position ${i + 1}`)}</span>
              <span className="pdf-game-moves">{gameSize(g)}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  /** The "Header" form (and the name dictionary): in the "Header" or the "Snip" bar. */
  const headBody = () => (
    <>
      {head && (
        <>
          <p className="pdf-head-read" title={L('Το κείμενο που διαβάστηκε', 'The text that was read')}>
            {head.lines.map((l, i) => (
              <span key={i} className={head.unused.includes(l) && l !== head.paired ? 'unused' : undefined}>
                {l}
              </span>
            ))}
          </p>
          <div className="pdf-head-grid">
            {HEADER_TAGS.map((t) => {
              const now = headers()[t];
              const m = (NAME_TAGS as readonly string[]).includes(t) ? head.names[t as NameTag] : undefined;
              const read = head.read[t] ?? '';
              const value = head.values[t] ?? '';
              // (mark: corrected from the dictionary, or the dictionary has suggestions only)
              const fixed = m?.auto && m.best === value && value !== read;
              const pick = m && !m.auto && m.suggestions.length > 0 && !m.suggestions.includes(value);
              const pin = (PIN_TAGS as readonly string[]).includes(t) ? (t as PinTag) : null;
              const pinned = Boolean(pin && pins[pin]);
              return (
                <label key={t}>
                  <span>{L(...HEAD_LABELS[t])}</span>
                  <span className="pdf-head-field">
                    <input
                      value={value}
                      list={m?.suggestions.length ? `${headListId}-${t}` : undefined}
                      placeholder={now && !/^[?.\s]*$/.test(now) ? now : ''}
                      title={now ? L(`Τώρα: ${now}`, `Now: ${now}`) : undefined}
                      onChange={(e) => {
                        setHead({ ...head, values: { ...head.values, [t]: e.target.value } });
                        if (pin && pinned) setPins({ ...pins, [pin]: e.target.value.trim() || undefined });
                      }}
                    />
                    {pin && (
                      <button
                        type="button"
                        className={`pdf-head-pin${pinned ? ' on' : ''}`}
                        aria-pressed={pinned}
                        aria-label={L('Το ίδιο σε όλες τις παρτίδες του βιβλίου', 'The same for every game of the book')}
                        title={
                          pinned
                            ? L('Καρφιτσωμένο: μπαίνει σε κάθε παρτίδα αυτού του βιβλίου (κλικ: ξεκαρφίτσωμα)', 'Pinned: goes into every game of this book (click: unpin)')
                            : L('Καρφίτσωμα: το ίδιο σε κάθε παρτίδα αυτού του βιβλίου (και στο «Απόκομμα»)', 'Pin: the same for every game of this book (also in “Snip”)')
                        }
                        disabled={!pinned && !value.trim()}
                        onClick={() => setPins({ ...pins, [pin]: pinned ? undefined : value.trim() })}
                      >
                        <Pin size={13} aria-hidden />
                      </button>
                    )}
                    {fixed && (
                      <span className="pdf-head-mark fixed" title={L(`Από το λεξικό ονομάτων (διαβάστηκε: «${read}»)`, `From the name dictionary (read: “${read}”)`)}>
                        <BookUser size={13} aria-hidden />
                      </span>
                    )}
                    {pick && (
                      <span
                        className="pdf-head-mark pick"
                        title={L(`Δεν είναι βέβαιο: διάλεξε από τη λίστα του πεδίου (π.χ. «${m.best}»)`, `Not certain: pick from the field’s list (e.g. “${m.best}”)`)}
                      >
                        <CircleHelp size={13} aria-hidden />
                      </span>
                    )}
                  </span>
                  {m && m.suggestions.length > 0 && (
                    <datalist id={`${headListId}-${t}`}>
                      {m.suggestions.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  )}
                </label>
              );
            })}
          </div>
          <div className="pdf-imp-row">
            {snipping ? (
              <span className="pdf-imp-hint">{L('Πηγαίνει στην παρτίδα της «Εισαγωγής».', 'Goes into the game of the “Import”.')}</span>
            ) : (
              <label title={L('Χωρίς αυτό, αλλάζουν μόνο τα πεδία που είναι κενά ή «?»', 'Without this, only the fields that are empty or “?” change')}>
                <input type="checkbox" checked={headOverwrite} onChange={(e) => setHeadOverwrite(e.target.checked)} />
                {L('Αντικατάσταση των συμπληρωμένων πεδίων', 'Replace fields already filled in')}
              </label>
            )}
            <button type="button" className="kb-btn sm pdf-imp-close" onClick={() => setHead(null)}>
              {L('Άκυρο', 'Cancel')}
            </button>
            <button type="button" className="kb-btn sm primary" onClick={applyHead}>
              <Check size={14} />
              {snipping ? L('Χρήση', 'Use') : L('Εφαρμογή', 'Apply')}
            </button>
          </div>
        </>
      )}
      {headNote && <p className="pdf-imp-hint">{headNote}</p>}
      <div className="pdf-imp-row pdf-head-names">
        <BookUser size={14} aria-hidden />
        <span className="pdf-imp-hint" title={namesPath || undefined}>
          {!names
            ? L('Φόρτωση του λεξικού ονομάτων…', 'Loading the name dictionary…')
            : names.error
              ? L(`Λεξικό ονομάτων: ${names.name ?? ''}: ${names.error}`, `Name dictionary: ${names.name ?? ''}: ${names.error}`)
              : names.builtIn
                ? L(
                    `Λεξικό ονομάτων (${(names.players ?? 0).toLocaleString()} παίκτες): το ενσωματωμένο, από το Wikidata`,
                    `Name dictionary (${(names.players ?? 0).toLocaleString()} players): the built-in one, from Wikidata`,
                  )
                : L(`Λεξικό ονομάτων (${(names.players ?? 0).toLocaleString()} παίκτες): ${names.name}`, `Name dictionary (${(names.players ?? 0).toLocaleString()} players): ${names.name}`)}
        </span>
        <button
          type="button"
          className="kb-btn sm"
          title={L(
            'Ένα αρχείο κειμένου με ένα όνομα ανά γραμμή, «Επώνυμο, Όνομα» (π.χ. οι παίκτες μιας βάσης)· μένει στον υπολογιστή σου',
            'A text file with one name per line, “Surname, Given name” (e.g. the players of a database); it stays on your computer',
          )}
          onClick={() => void chooseNames()}
        >
          {namesPath ? L('Αλλαγή…', 'Change…') : L('Δική σου λίστα…', 'Your own list…')}
        </button>
        {namesPath && (
          <button type="button" className="bw-tb ic" title={L('Πίσω στο ενσωματωμένο λεξικό', 'Back to the built-in dictionary')} onClick={() => void chooseNames('')}>
            <X size={14} />
          </button>
        )}
      </div>
    </>
  );
  /** The book's pinned fields (and unpinning), in the "Header" and the "Snip" bar. */
  const pinsRow = () =>
    Object.keys(pins).length > 0 && (
      <div className="pdf-imp-row pdf-pins">
        <Pin size={14} aria-hidden />
        <span className="pdf-imp-hint">{L('Σε κάθε παρτίδα του βιβλίου:', 'In every game of the book:')}</span>
        {PIN_TAGS.filter((t) => pins[t]).map((t) => (
          <span key={t} className="pdf-snip-head">
            <span className="pdf-snip-chip" title={pins[t]}>
              {L(...HEAD_LABELS[t])}: {pins[t]}
            </span>
            <button
              type="button"
              className="pdf-snip-del"
              title={L('Ξεκαρφίτσωμα', 'Unpin')}
              aria-label={L(`Ξεκαρφίτσωμα: ${t}`, `Unpin: ${t}`)}
              onClick={() => setPins({ ...pins, [t]: undefined })}
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
    );
  const diagrams = (!hidden.has(page) && found[page]) || [];
  const shownPick = pick && diagrams.includes(pick) ? pick : null;
  const validDiagrams = diagrams.filter((d) => d.valid).length;
  const pageSaved = savedAll.has(`${linked}:${page}`);
  const studyOff = studyBusy || Boolean(linkedInfo?.busy);

  return (
    <div
      className={`pdf-panel${dragging ? ' over' : ''}${doc ? ' has-doc' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void open(e.dataTransfer.files[0]);
      }}
    >
      <input
        ref={input}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        hidden
        onChange={(e) => {
          void open(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="pdf-head">
        <FileText size={16} aria-hidden />
        <b className="pdf-name" title={file?.name}>
          {file?.name ?? L('Βιβλίο (PDF / EPUB)', 'Book (PDF / EPUB)')}
        </b>
        <button type="button" className="bw-tb ic" title={L('Άνοιγμα PDF ή EPUB…', 'Open PDF or EPUB…')} disabled={busy} onClick={() => input.current?.click()}>
          <FolderOpen size={16} />
        </button>
        <button type="button" className="bw-tb ic" title={L('Κλείσιμο του βιβλίου', 'Close the book')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {doc && busy && busyMsg && (
        <p className="pdf-note" role="status">
          <span className="spinner" /> {busyMsg}
        </p>
      )}

      {doc ? (
        <>
          <div className="pdf-bar" role="toolbar" aria-label={L('Σελίδες και μεγέθυνση', 'Pages and zoom')}>
            <button type="button" className="bw-tb ic" title={L('Προηγούμενη σελίδα (Page Up)', 'Previous page (Page Up)')} disabled={page <= 1} onClick={() => go(page - 1)}>
              <ChevronLeft size={16} />
            </button>
            <input
              className="kb-input pdf-page"
              inputMode="numeric"
              aria-label={L('Σελίδα', 'Page')}
              value={pageText}
              onChange={(e) => setPageText(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && go(Number(pageText))}
              onBlur={() => go(Number(pageText))}
            />
            <span className="pdf-of">/ {pages}</span>
            <button type="button" className="bw-tb ic" title={L('Επόμενη σελίδα (Page Down)', 'Next page (Page Down)')} disabled={page >= pages} onClick={() => go(page + 1)}>
              <ChevronRight size={16} />
            </button>
            {/* bookmarks: named, single click jumps to their page without modifying them */}
            <span className="pdf-marks" ref={marksRef}>
              <button
                type="button"
                className={`bw-tb${marksOpen ? ' on' : ''}`}
                aria-expanded={marksOpen}
                aria-label={L('Σελιδοδείκτες', 'Bookmarks')}
                title={L('Σελιδοδείκτες του PDF (π.χ. ασκήσεις, λύσεις, κεφάλαια)', 'PDF bookmarks (e.g. exercises, solutions, chapters)')}
                onClick={() => {
                  if (marksOpen) commitRename();
                  setMarksOpen(!marksOpen);
                }}
              >
                <Bookmark size={16} />
                {marks.length > 0 && <span className="pdf-marks-count">{marks.length}</span>}
              </button>
              {marksOpen && (
                <div
                  className="pdf-marks-pop"
                  role="dialog"
                  aria-label={L('Σελιδοδείκτες', 'Bookmarks')}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.stopPropagation();
                    if (renaming) setRenaming(null);
                    else setMarksOpen(false);
                  }}
                >
                  <div className="pdf-marks-add">
                    <input
                      className="kb-input"
                      autoFocus
                      maxLength={60}
                      aria-label={L('Όνομα σελιδοδείκτη', 'Bookmark name')}
                      placeholder={L('Όνομα (π.χ. Ασκήσεις)', 'Name (e.g. Exercises)')}
                      value={markName}
                      onChange={(e) => setMarkName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        updateMarks(addMark(marks, page, markName));
                        setMarkName('');
                      }}
                    />
                    <button
                      type="button"
                      className="kb-btn sm primary"
                      onClick={() => {
                        updateMarks(addMark(marks, page, markName));
                        setMarkName('');
                      }}
                    >
                      + {L(`Προσθήκη σ. ${page}`, `Add p. ${page}`)}
                    </button>
                  </div>
                  {marks.length ? (
                    <ul className="pdf-marks-list">
                      {marks.map((m) => (
                        <li key={m.page} className={m.page === page ? 'on' : undefined}>
                          {renaming?.page === m.page ? (
                            <input
                              className="kb-input"
                              autoFocus
                              maxLength={60}
                              aria-label={L(`Νέο όνομα για τη σ. ${m.page}`, `New name for p. ${m.page}`)}
                              placeholder={L(`Σελίδα ${m.page}`, `Page ${m.page}`)}
                              value={renaming.name}
                              onChange={(e) => setRenaming({ page: m.page, name: e.target.value })}
                              onKeyDown={(e) => e.key === 'Enter' && commitRename()}
                              onBlur={commitRename}
                            />
                          ) : (
                            <button type="button" className="pdf-marks-go" title={L(`Πήγαινε στη σ. ${m.page}`, `Go to p. ${m.page}`)} onClick={() => jumpTo(m.page)}>
                              <span className="pdf-marks-name">{markLabel(m)}</span>
                              <span className="pdf-marks-page">
                                {L('σ.', 'p.')} {m.page}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="bw-tb ic"
                            title={L('Μετονομασία', 'Rename')}
                            aria-label={L(`Μετονομασία: ${markLabel(m)}`, `Rename: ${markLabel(m)}`)}
                            onClick={() => setRenaming(m)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="bw-tb ic"
                            title={L('Διαγραφή', 'Delete')}
                            aria-label={L(`Διαγραφή: ${markLabel(m)}`, `Delete: ${markLabel(m)}`)}
                            onClick={() => updateMarks(removeMark(marks, m.page))}
                          >
                            <X size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="pdf-imp-hint">{L('Κανένας σελιδοδείκτης ακόμα: δώσε ένα όνομα (ή άφησέ το κενό) και πάτα «Προσθήκη».', 'No bookmarks yet: give a name (or leave it empty) and press «Add».')}</p>
                  )}
                </div>
              )}
            </span>
            {back !== null && back !== page && (
              <button
                type="button"
                className="bw-tb pdf-back"
                title={L(`Πίσω στη σ. ${back}, από όπου ήρθες`, `Back to p. ${back}, where you came from`)}
                onClick={() => {
                  setBack(null);
                  go(back);
                }}
              >
                ← {L('σ.', 'p.')} {back}
              </button>
            )}
            <span className="bw-sep" />
            <button type="button" className="bw-tb ic" title={L('Σμίκρυνση', 'Zoom out')} disabled={shown <= MIN_ZOOM} onClick={() => zoomBy(1 / 1.2)}>
              <ZoomOut size={16} />
            </button>
            <span className="pdf-zoom">{Math.round(shown * 100)}%</span>
            <button type="button" className="bw-tb ic" title={L('Μεγέθυνση', 'Zoom in')} disabled={shown >= MAX_ZOOM} onClick={() => zoomBy(1.2)}>
              <ZoomIn size={16} />
            </button>
            <button type="button" className={`bw-tb ic${zoom === null ? ' on' : ''}`} title={L('Προσαρμογή στο πλάτος', 'Fit width')} onClick={() => setZoom(null)}>
              <MoveHorizontal size={16} />
            </button>
            <span className="bw-sep" />
            <button
              type="button"
              className={`bw-tb${diagrams.length ? ' on' : ''}`}
              aria-pressed={diagrams.length > 0}
              title={L(
                'Βρες τα διαγράμματα της σελίδας· κλικ σε ένα το στήνει στη σκακιέρα (ξανά κλικ ή Esc: απόκρυψη)',
                'Find the diagrams of the page; a click on one sets it up on the board (click again or Esc: hide)',
              )}
              disabled={scanning}
              onClick={toggleDiagrams}
            >
              {scanning && !cropping ? <span className="spinner" /> : <ScanSearch size={16} />}
              <span>{L('Διαγράμματα', 'Diagrams')}</span>
            </button>
            <button
              type="button"
              className={`bw-tb ic${cropping ? ' on' : ''}`}
              title={L('Κόψε: σύρε ένα ορθογώνιο γύρω από διάγραμμα που δεν βρέθηκε (Esc: ακύρωση)', 'Crop: drag a rectangle around a diagram that was not found (Esc: cancel)')}
              disabled={scanning}
              onClick={() => {
                setCropping((c) => !c);
                setSnipping(false);
                setHeading(false);
                setPick(null);
              }}
            >
              {scanning && cropping ? <span className="spinner" /> : <Crop size={16} />}
            </button>
            <span className="bw-sep" />
            <button
              type="button"
              className={`bw-tb${heading ? ' on' : ''}`}
              aria-pressed={heading}
              title={L(
                'Κεφαλίδα: σύρε ένα ορθογώνιο γύρω από τους παίκτες, τον τόπο και τη χρονιά της παρτίδας, και τα στοιχεία της συμπληρώνονται',
                'Header: drag a rectangle around the players, place and year of the game, and its data is filled in',
              )}
              onClick={() => {
                setHeading((h) => !h);
                setHead(null);
                setSnipHeadMode(false);
                setCropping(false);
                setSnipping(false);
                setPick(null);
                setHeadNote('');
              }}
            >
              <Tag size={16} />
              <span>{L('Κεφαλίδα', 'Header')}</span>
            </button>
            <button
              type="button"
              className={`bw-tb${snipping ? ' on' : ''}`}
              aria-pressed={snipping}
              title={L(
                'Απόκομμα: σύρε ορθογώνια γύρω από το κείμενο που θέλεις (και στις επόμενες σελίδες) και εισήγαγέ το στη σκακιέρα',
                'Snip: drag rectangles around the text you want (also on the next pages) and import it to the board',
              )}
              onClick={() => {
                setSnipping((s) => !s);
                setHead(null);
                setSnipHeadMode(false);
                setCropping(false);
                setHeading(false);
                setPick(null);
              }}
            >
              <Scissors size={16} />
              <span>{L('Απόκομμα', 'Snip')}</span>
            </button>
            <button
              type="button"
              className={`bw-tb${imp ? ' on' : ''}`}
              title={L('Εισαγωγή σελίδων: οι κινήσεις μίας ή λίγων σελίδων στη σκακιέρα', 'Import pages: the moves of one or a few pages on the board')}
              disabled={Boolean(reading)}
              onClick={() => {
                setImpNote('');
                setImp(imp ? null : { from: String(page), to: String(page) });
              }}
            >
              <FileInput size={16} />
              <span>{L('Εισαγωγή σελίδων', 'Import pages')}</span>
            </button>
          </div>
          {imp && (
            <div
              className="pdf-imp"
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || reading) return;
                e.stopPropagation();
                setImp(null);
              }}
            >
              <div className="pdf-imp-row">
                {(['from', 'to'] as const).map((k) => (
                  <label key={k}>
                    {k === 'from' ? L('Από', 'From') : L('Έως', 'To')}
                    <input
                      className="kb-input pdf-page"
                      inputMode="numeric"
                      value={imp[k]}
                      disabled={Boolean(reading)}
                      onChange={(e) => setImp({ ...imp, [k]: e.target.value.replace(/\D/g, '') })}
                      onKeyDown={(e) => e.key === 'Enter' && void importPages()}
                    />
                  </label>
                ))}
                {movesOnlyBox(Boolean(reading))}
                {reading ? (
                  <>
                    <span className="pdf-imp-progress" role="status">
                      <span className="spinner" />
                      {progressText(reading)}
                    </span>
                    <button type="button" className="kb-btn sm" onClick={cancelPages}>
                      {L('Ακύρωση', 'Cancel')}
                    </button>
                  </>
                ) : (
                  <button type="button" className="kb-btn sm primary" onClick={() => void importPages()}>
                    <FileInput aria-hidden />
                    {L('Εισαγωγή', 'Import')}
                  </button>
                )}
                <button type="button" className="bw-tb ic pdf-imp-close" title={L('Κλείσιμο (Esc)', 'Close (Esc)')} disabled={Boolean(reading)} onClick={() => setImp(null)}>
                  <X size={16} />
                </button>
              </div>
              <p className="pdf-imp-hint">
                {impNote || L(`Ξεκίνα από τη σελίδα όπου αρχίζει η παρτίδα · ως ${MAX_PAGES} σελίδες`, `Start from the page where the game begins · up to ${MAX_PAGES} pages`)}
              </p>
              {gamesFrom === 'pages' && gameList(L('Παρτίδες από τις σελίδες', 'Games from the pages'))}
            </div>
          )}
          {heading && (
            <div
              className="pdf-imp pdf-head"
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setHeading(false);
              }}
            >
              <div className="pdf-imp-row">
                <span className="pdf-imp-hint">
                  {headBusy
                    ? L('Ανάγνωση της εικόνας (OCR)…', 'Reading the image (OCR)…')
                    : head?.ocr
                      ? L('Διαβάστηκε από την εικόνα (OCR): έλεγξε τα πεδία και πάτησε «Εφαρμογή».', 'Read from the image (OCR): check the fields and press “Apply”.')
                      : head
                        ? L('Έλεγξε τα πεδία και πάτησε «Εφαρμογή» (ή σύρε άλλο ορθογώνιο).', 'Check the fields and press “Apply” (or drag another rectangle).')
                        : L('Σύρε ένα ορθογώνιο γύρω από τους παίκτες, τον τόπο και τη χρονιά.', 'Drag a rectangle around the players, place and year.')}
                </span>
                {headBusy && <span className="spinner" role="status" aria-label={L('Ανάγνωση της εικόνας…', 'Reading the image…')} />}
                <button type="button" className="bw-tb ic pdf-imp-close" title={L('Κλείσιμο (Esc)', 'Close (Esc)')} onClick={() => setHeading(false)}>
                  <X size={16} />
                </button>
              </div>
              {headBody()}
              {pinsRow()}
            </div>
          )}
          {snipping && (
            <div
              className="pdf-imp pdf-snips"
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setSnipping(false);
              }}
            >
              <div className="pdf-imp-row">
                <button
                  type="button"
                  className={`bw-tb${snipHeadMode ? ' on' : ''}`}
                  aria-pressed={snipHeadMode}
                  disabled={Boolean(snipRun)}
                  title={L(
                    'Κεφαλίδα: το επόμενο ορθογώνιο είναι οι παίκτες, ο τόπος και η χρονιά της παρτίδας, για την «Εισαγωγή»',
                    'Header: the next rectangle is the players, place and year of the game, for the “Import”',
                  )}
                  onClick={() => {
                    setSnipHeadMode((m) => !m);
                    setHead(null);
                    setHeadNote('');
                  }}
                >
                  <Tag size={14} />
                  <span>{L('Κεφαλίδα', 'Header')}</span>
                </button>
                {snipHead && (
                  <span className="pdf-snip-head">
                    <span className="pdf-snip-chip" title={Object.entries(snipHead).map(([k, v]) => `${k}: ${v}`).join('\n')}>
                      <Tag size={12} aria-hidden /> {[snipHead.White, snipHead.Black].filter(Boolean).join(' – ') || L('Κεφαλίδα', 'Header')}
                    </span>
                    <button
                      type="button"
                      className="pdf-snip-del"
                      title={L('Αφαίρεση της κεφαλίδας', 'Remove the header')}
                      aria-label={L('Αφαίρεση της κεφαλίδας', 'Remove the header')}
                      disabled={Boolean(snipRun)}
                      onClick={() => setSnipHead(null)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                )}
                {snips.length ? (
                  <ol className="pdf-snip-list" aria-label={L('Αποκόμματα', 'Snips')}>
                    {snips.map((s, i) => (
                      <li key={i}>
                        <button type="button" className="pdf-snip-chip" title={L(`Πήγαινε στη σελίδα ${s.page}`, `Go to page ${s.page}`)} onClick={() => go(s.page)}>
                          #{i + 1} {L('σ.', 'p.')} {s.page}
                        </button>
                        <button
                          type="button"
                          className="pdf-snip-del"
                          title={L(`Αφαίρεση του #${i + 1}`, `Remove #${i + 1}`)}
                          aria-label={L(`Αφαίρεση του #${i + 1}`, `Remove #${i + 1}`)}
                          disabled={Boolean(snipRun)}
                          onClick={() => setSnips((list) => list.filter((_, k) => k !== i))}
                        >
                          <X size={12} />
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="pdf-imp-hint">
                    {snipHeadMode
                      ? L('Σύρε ένα ορθογώνιο γύρω από τους παίκτες, τον τόπο και τη χρονιά.', 'Drag a rectangle around the players, place and year.')
                      : L('Σύρε ένα ορθογώνιο γύρω από το κείμενο που θέλεις.', 'Drag a rectangle around the text you want.')}
                  </span>
                )}
                {(snipBusy || headBusy) && <span className="spinner" role="status" aria-label={headBusy ? L('Ανάγνωση της εικόνας…', 'Reading the image…') : L('Ετοιμάζεται το απόκομμα…', 'Preparing the snip…')} />}
                <button type="button" className="bw-tb ic pdf-imp-close" title={L('Κλείσιμο (Esc)', 'Close (Esc)')} onClick={() => setSnipping(false)}>
                  <X size={16} />
                </button>
              </div>
              {(snipHeadMode || head) && headBody()}
              <div className="pdf-imp-row">
                <div
                  className="pdf-start-mode"
                  role="radiogroup"
                  aria-label={L('Αρχική θέση', 'Starting position')}
                  title={L(
                    'Αυτόματα: αν υπάρχει θέση στη σκακιέρα και οι κινήσεις δεν αρχίζουν από 1., ξεκινά από τη θέση της σκακιέρας',
                    'Auto: if there is a position on the board and the moves do not start from 1., starts from the board position',
                  )}
                >
                  {(
                    [
                      ['auto', L('Αυτόματο', 'Auto')],
                      ['board', L('Από σκακιέρα', 'From board')],
                      ['start', L('Από αρχή', 'From start')],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={startMode === mode}
                      className={startMode === mode ? 'on' : undefined}
                      disabled={Boolean(snipRun)}
                      onClick={() => setStartMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {movesOnlyBox(Boolean(snipRun))}
                {snipRun ? (
                  <>
                    <span className="pdf-imp-progress" role="status">
                      <span className="spinner" />
                      {progressText(snipRun, true)}
                    </span>
                    <button type="button" className="kb-btn sm" onClick={cancelSnips}>
                      {L('Ακύρωση', 'Cancel')}
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="kb-btn sm primary" disabled={!snips.length || snipBusy} onClick={() => void importSnips()}>
                      <FileInput aria-hidden />
                      {L('Εισαγωγή', 'Import')}
                    </button>
                    <button
                      type="button"
                      className="kb-btn sm"
                      disabled={!snips.length && !snipHead}
                      onClick={() => {
                        setSnips([]);
                        setSnipHead(null);
                      }}
                    >
                      {L('Καθαρισμός', 'Clear')}
                    </button>
                  </>
                )}
              </div>
              <p className="pdf-imp-hint">
                {snipNote ? (
                  <>
                    {snipNote}
                    {snipUsedBoard && <span className="pdf-used-board"> · ✓ {L('Από τη θέση της σκακιέρας', 'From board position')}</span>}
                  </>
                ) : snips.length >= MAX_SNIPS ? (
                  L(`Ως ${MAX_SNIPS} αποκόμματα κάθε φορά.`, `Up to ${MAX_SNIPS} snips at a time.`)
                ) : (
                  L(`Με τη σειρά της παρτίδας · και η συνέχεια στην επόμενη σελίδα · ως ${MAX_SNIPS}`, `In the order of the game · also the continuation on the next page · up to ${MAX_SNIPS}`)
                )}
              </p>
              {pinsRow()}
              {gamesFrom === 'snip' && gameList(L('Παρτίδες από τα αποκόμματα', 'Games from the snips'))}
            </div>
          )}
          {(note || cropping) &&<p className="pdf-note">{note || L('Σύρε ένα ορθογώνιο γύρω από το διάγραμμα (Esc: ακύρωση).', 'Drag a rectangle around the diagram (Esc: cancel).')}</p>}
          <div
            className="pdf-view"
            ref={view}
            tabIndex={-1}
            onWheel={onWheel}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && (pick || cropping || snipping || heading)) {
                e.stopPropagation();
                setPick(null);
                setCropping(false);
                setSnipping(false);
                setHeading(false);
                setRect(null);
                return;
              }
              if (e.key === 'Escape' && diagrams.length) {
                e.stopPropagation();
                showOn(page, false);
                return;
              }
              const step = e.key === 'PageDown' ? 1 : e.key === 'PageUp' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              e.stopPropagation();
              go(page + step);
            }}
          >
            <div className="pdf-sheet">
              <canvas ref={canvas} aria-label={L(`Σελίδα ${page} από ${pages}`, `Page ${page} of ${pages}`)} />
              <div
                className={`pdf-layer${cropping ? ' crop cropping' : snipping || heading ? ' crop' : ''}`}
                onPointerDown={(e) => {
                  if (!cropping && !snipping && !heading) {
                    if (e.target === e.currentTarget) setPick(null);
                    return;
                  }
                  if (cropping ? scanning : snipping && !snipHeadMode ? snipBusy || snips.length >= MAX_SNIPS : headBusy) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const p = at(e);
                  setRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
                }}
                onPointerMove={(e) => {
                  if (!rect) return;
                  const p = at(e);
                  setRect({ ...rect, x1: p.x, y1: p.y });
                }}
                onPointerUp={(e) => {
                  if (!rect) return;
                  const a = { x: Math.min(rect.x0, rect.x1), y: Math.min(rect.y0, rect.y1), w: Math.abs(rect.x1 - rect.x0), h: Math.abs(rect.y1 - rect.y0) };
                  setRect(null);
                  // (ignore plain clicks: at least ~24 pixels on each side)
                  const r = e.currentTarget.getBoundingClientRect();
                  if (a.w * r.width >= 24 && a.h * r.height >= 24) void (heading || (snipping && snipHeadMode) ? readHead(a) : snipping ? addSnip(a) : scan(a));
                }}
              >
                {snipping &&
                  snips.map(
                    (s, i) =>
                      s.page === page && (
                        <div key={`s${i}`} className="pdf-snip" style={pct(s.box)}>
                          <span>#{i + 1}</span>
                        </div>
                      ),
                  )}
                {diagrams.map((d, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`pdf-diagram${shownPick === d ? ' on' : ''}${d.valid ? '' : ' bad'}`}
                    style={pct(d.box)}
                    title={L('Στήσε αυτή τη θέση στη σκακιέρα', 'Set up this position on the board')}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setPick(shownPick === d ? null : d)}
                  />
                ))}
                {rect && <div className="pdf-rect" style={pct({ x: Math.min(rect.x0, rect.x1), y: Math.min(rect.y0, rect.y1), w: Math.abs(rect.x1 - rect.x0), h: Math.abs(rect.y1 - rect.y0) })} />}
                {shownPick && (
                  <div
                    className="pdf-pick"
                    role="menu"
                    style={{
                      ...(shownPick.box.x + shownPick.box.w / 2 > 0.5 ? { right: `${(1 - shownPick.box.x - shownPick.box.w) * 100}%` } : { left: `${shownPick.box.x * 100}%` }),
                      ...(shownPick.box.y + shownPick.box.h < 0.75 ? { top: `calc(${(shownPick.box.y + shownPick.box.h) * 100}% + 6px)` } : { bottom: `calc(${(1 - shownPick.box.y) * 100}% + 6px)` }),
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {!shownPick.valid ? (
                      <p className="pdf-pick-msg bad">{L('Η θέση δεν διαβάστηκε ολόκληρη (π.χ. λείπει βασιλιάς): διόρθωσέ τη.', 'The position was not read completely (e.g. a king is missing): correct it.')}</p>
                    ) : (
                      shownPick.source === 'shapes' && (
                        <p className="pdf-pick-msg">
                          {L('Χωρίς τη «Βελτιωμένη ανάγνωση σκαναρισμένων» η θέση διαβάζεται από τα σχήματα: έλεγξέ τη.', 'Without “Improved reading of scanned books” the position is read from the piece shapes: check it.')}
                        </p>
                      )
                    )}
                    <button type="button" role="menuitem" disabled={!shownPick.valid} onClick={() => choose('w')}>
                      <span className="pdf-dot w" aria-hidden />
                      {L('Παίζουν Λευκά', 'White to move')}
                    </button>
                    <button type="button" role="menuitem" disabled={!shownPick.valid} onClick={() => choose('b')}>
                      <span className="pdf-dot b" aria-hidden />
                      {L('Παίζουν Μαύρα', 'Black to move')}
                    </button>
                    <button type="button" role="menuitem" onClick={() => choose(null)}>
                      <Grid3x3 size={14} aria-hidden />
                      {L('Επεξεργασία θέσης', 'Edit position')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="pdf-study" role="toolbar" aria-label={L('Βάση μελέτης', 'Study database')}>
            <label className="pdf-study-db">
              <Database size={14} aria-hidden />
              <span>{L('Βάση μελέτης:', 'Study database:')}</span>
              <select
                className="kb-input"
                value={linked ?? ''}
                disabled={studyBusy}
                title={L('Η βάση όπου πάνε οι παρτίδες και οι θέσεις αυτού του βιβλίου', 'The database for the games and positions of this book')}
                onChange={(e) => void linkDb(e.target.value)}
              >
                <option value="">{L('Επιλογή βάσης…', 'Choose database…')}</option>
                {library
                  .filter((d) => !d.busy || d.id === linked)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                <option value={NEW_DB}>{L('+ Νέα βάση…', '+ New database…')}</option>
              </select>
            </label>
            {linked && (
              <>
                <span className="pdf-study-nav">
                  <button
                    type="button"
                    className="bw-tb ic"
                    title={L('Προηγούμενη εγγραφή της βάσης στη σκακιέρα', 'Previous record of the database on the board')}
                    disabled={studyOff || !list?.count || (list.index !== null && list.index <= 1)}
                    onClick={() => void step(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="pdf-study-pos" aria-live="polite">
                    {list?.index ?? '—'} / {list?.count ?? 0}
                  </span>
                  <button
                    type="button"
                    className="bw-tb ic"
                    title={L('Επόμενη εγγραφή της βάσης στη σκακιέρα', 'Next record of the database on the board')}
                    disabled={studyOff || !list?.count || (list.index !== null && list.index >= list.count)}
                    onClick={() => void step(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </span>
                <button
                  type="button"
                  className="kb-btn sm primary"
                  title={L('Η παρτίδα ή η θέση της σκακιέρας στη βάση μελέτης, και καθαρή σκακιέρα για την επόμενη', 'The game or position on the board to the study database, then a clean board for the next one')}
                  disabled={studyOff || !study.canSave}
                  onClick={() => void saveAndNew()}
                >
                  <Save aria-hidden />
                  {L('Αποθήκευση & Νέα', 'Save & New')}
                </button>
                {validDiagrams >= 2 && (
                  <button
                    type="button"
                    className="kb-btn sm"
                    title={L('Τα διαγράμματα της σελίδας ως ξεχωριστές θέσεις (παίζουν Λευκά)', 'The diagrams of the page as separate positions (White to move)')}
                    disabled={studyOff || pageSaved}
                    onClick={() => void saveAll()}
                  >
                    {pageSaved ? <Check aria-hidden /> : <SaveAll aria-hidden />}
                    {pageSaved ? L('Αποθηκεύτηκαν', 'Saved') : L(`Αποθήκευση όλων στη βάση (${validDiagrams})`, `Save all to database (${validDiagrams})`)}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <div className="pdf-empty">
          <div className={dragging ? 'kb-drop over' : 'kb-drop'}>
            <span className="kb-drop-ic">
              <Upload size={30} aria-hidden />
            </span>
            <h2>{dragging ? L('Άφησε το βιβλίο εδώ', 'Drop the book here') : L('Σύρε ένα PDF ή EPUB εδώ', 'Drag a PDF or EPUB here')}</h2>
            <p>{L('ή', 'or')}</p>
            <button type="button" className="kb-btn primary" disabled={busy} onClick={() => input.current?.click()}>
              <FolderOpen aria-hidden />
              {busy ? busyMsg || L('Άνοιγμα…', 'Opening…') : L('Διάλεξε PDF ή EPUB…', 'Choose PDF or EPUB…')}
            </button>
            <p className="kb-drop-hint">{L('Ψηφιακό ή σκαναρισμένο PDF, ή EPUB χωρίς DRM · ανοίγει τοπικά, χωρίς internet', 'Digital or scanned PDF, or DRM-free EPUB · opens locally, no internet needed')}</p>
          </div>
        </div>
      )}
      {error && (
        <p className="pdf-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
