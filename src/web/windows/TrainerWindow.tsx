/**
 * Opening trainer: the app plays the opponent's moves from a database
 * (weighted) and the user finds their repertoire moves. Per-position progress
 * is tracked with spaced repetition (Documents\Ruru\.knightbase\training).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookCheck, BookOpen, Cpu, Eye, FlipVertical2, GitBranch, GraduationCap, Lightbulb, MessageSquareText, Repeat, RotateCcw, Shuffle, SkipBack, SkipForward, Swords, Trash2, X } from 'lucide-react';
import { Position, START_FEN, moveFrom, moveTo } from '../../core/chess.ts';
import { Game, type Shape } from '../../core/game.ts';
import type { EcoBook, OpeningInfo } from '../../core/eco.ts';
import { NAG_SYMBOLS } from '../../core/nag.ts';
import { bookMoves, sanMoves, type BookMove } from '../../core/openingTree.ts';
import { writeGame } from '../../core/pgn.ts';
import {
  answers,
  branchEdgeKey,
  cardState,
  evalLoss,
  findBacktrackBranch,
  pickOpponentMove,
  pickSequentialOpponentMove,
  review,
  summarize,
  userPositions,
  withTheory,
  type CardState,
  type CardStat,
  type CardStats,
  type TrainMode,
  type TrainMove,
  type TrainTree,
} from '../../core/training.ts';
import { api, type PvLine } from '../api.ts';
import { L, fmtNum } from '../i18n.ts';
import { newTabId, reportError, useApp, type Tab } from '../store.ts';
import { Board } from '../components/Board.tsx';
import { useDrawnShapes } from '../components/drawnShapes.ts';
import { Progress } from '../components/ui.tsx';
import { EnginePanel } from '../components/EnginePanel.tsx';
import type { NotationStyle } from '../components/Notation.tsx';
import { useEcoBook } from '../eco.ts';
import { OpeningPane } from '../openings/OpeningPane.tsx';
import { setUiLater } from '../tactics/store.ts';
import { playMoveSound, playSound } from '../sounds.ts';

type TrainerTab = Extract<Tab, { kind: 'trainer' }>;
type Color = 'white' | 'black';

interface Step {
  uci: string;
  san: string;
  fromKey: string;
  user: boolean;
  /** opponent move outside opening theory (Book check) */
  off?: boolean;
  /** user move: correct on first try without hints */
  ok?: boolean;
  nags?: number[];
}

interface Line {
  fen: string;
  key: string;
  ply: number;
  steps: Step[];
  lastMove?: number;
  tries: number;
  /** position already marked as wrong (wrong move or hint used) */
  failed: boolean;
  /** 0 none, 1 piece square, 2 arrow */
  hint: number;
  ended: boolean;
}

type Msg = { text: string; kind: 'info' | 'ok' | 'bad' };
type TrainerComment = { move: string; text: string };

const DEPTHS = [8, 12, 16, 20, 24, 30, 40, 60];
const DEFAULT_DEPTH = 40; // 20 full moves
const MODES: readonly TrainMode[] = ['random', 'learn', 'review'];

const sideToMove = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

function formatNags(nags?: number[]): string {
  return nags?.length ? nags.map((g) => NAG_SYMBOLS[g] ?? '').join('') : '';
}

/** SAN labels with move numbers for moves played from `rootFen` ("1.e4", "1...e5" when Black starts, "e5"). */
function moveLabels(rootFen: string, moves: ReadonlyArray<{ san: string; nags?: number[] }>): string[] {
  const [, turn, , , , full] = rootFen.split(' ');
  const first = turn === 'b' ? 1 : 0;
  return moves.map((m, i) => {
    const ply = first + i;
    const num = Math.floor(ply / 2) + (Number(full) || 1);
    return (ply % 2 === 0 ? `${num}.${m.san}` : i === 0 ? `${num}...${m.san}` : m.san) + formatNags(m.nags);
  });
}

/** Deepest named opening (ECO) along tree keys (hashKey: 16 hex digits = hi, lo), from the last key back. */
function openingOn(book: EcoBook | null, keys: readonly string[]): OpeningInfo | null {
  for (let i = keys.length - 1; book && i >= 0; i--) {
    const o = book.lookup(parseInt(keys[i].slice(0, 8), 16) | 0, parseInt(keys[i].slice(8), 16) | 0);
    if (o) return o;
  }
  return null;
}

const START_KEY = Position.fromFen(START_FEN).hashKey();
let bookIdx: Map<string, BookMove[]> | null = null;
/** The Opening explorer's moves per position, built once. */
const bookIndex = (b: EcoBook) => (bookIdx ??= bookMoves(b.entries));
const DAY = 86_400_000;
type ListKind = 'all' | CardState | 'missed' | 'engine';
const LIST_ROWS = 50;
/** Engine check of the user's main move in a position: the engine's best move (SAN) and the centipawns given away. */
type EngineCheck = { uci: string; best: string; loss: number };
const ENGINE_FLAG = 50; // cp: from an inaccuracy up
const ENGINE_MS = 300;
const checksKey = (db: string, color: Color) => `ruru.trainerEngine.${db}.${color}`;
const pawns = (cp: number) => (cp >= 9000 ? L('ματ', 'mate') : `−${(cp / 100).toFixed(1)}`);

/** Moves of `path` up to where its opening family first appears (null: the root is already in it). */
function familyStart(book: EcoBook | null, root: string, path: readonly TrainMove[], family: string): TrainMove[] | null {
  const keys = [root];
  const fam = () => openingOn(book, keys)?.name.split(':')[0].trim();
  if (fam() === family) return null;
  for (let i = 0; i < path.length; i++) {
    keys.push(path[i].to);
    if (fam() === family) return path.slice(0, i + 1);
  }
  return null;
}

/** One line of a position list: box, next review and answers so far. */
function cardText(s: CardStat | undefined, now: number): string {
  if (!s) return L('νέα', 'new');
  const when = s.due <= now ? L('τώρα', 'now') : `${Math.ceil((s.due - now) / DAY)} ${L('ημ.', 'd')}`;
  return `${L('κουτί', 'box')} ${s.box} · ${L('επόμενη', 'next')}: ${when} · ✓${s.ok} ✗${s.bad}`;
}

function moveLabelAt(fen: string, san: string, nags?: number[]): string {
  const parts = fen.split(' ');
  const num = Number(parts[5]) || 1;
  const base = parts[1] === 'b' ? `${num}... ${san}` : `${num}. ${san}`;
  return base + formatNags(nags);
}

function replayPrefix(rootFen: string, steps: ReadonlyArray<{ uci: string }>, len: number): { fen: string; key: string; lastMove?: number } {
  const p = Position.fromFen(rootFen);
  let lastMove: number | undefined;
  for (let i = 0; i < len && i < steps.length; i++) {
    const mv = p.parseUci(steps[i].uci);
    if (!mv) break;
    p.makeMove(mv);
    lastMove = mv;
  }
  return { fen: p.fen(), key: p.hashKey(), lastMove };
}

function advance(tree: TrainTree, line: Line, m: TrainMove, depth: number, color: Color, step: Step): Line {
  const p = Position.fromFen(line.fen);
  const mv = p.parseUci(m.uci);
  p.makeMove(mv);
  const fen = p.fen();
  const ply = line.ply + 1;
  const ended = ply >= depth || (sideToMove(fen) === color ? !answers(tree, m.to).length : !tree.nodes[m.to]?.length);
  return { fen, key: m.to, ply, steps: [...line.steps, step], lastMove: mv, tries: 0, failed: false, hint: 0, ended };
}

function lineResult(line: Line, hasNextBranch = false): string {
  const mine = line.steps.filter((s) => s.user);
  const good = mine.filter((s) => s.ok).length;
  const nextHint = hasNextBranch ? L('Enter για επόμενη υποβαριάντα', 'Enter for next subvariation') : L('Enter για την επόμενη', 'Enter for the next');
  return `${L('Τέλος γραμμής:', 'End of line:')} ${good}/${mine.length} ${L('με την πρώτη', 'at first try')} · ${nextHint}`;
}

export interface OpeningTrainerProps {
  initialDbId?: string;
  initialColor?: Color;
  initialFen?: string;
  initialMode?: TrainMode;
  active: boolean;
  onTitleChange?: (dbName: string) => void;
  onBack?: () => void;
}

export function TrainerWindow({ tab, active }: { tab: TrainerTab; active: boolean }) {
  const updateTab = useApp((s) => s.updateTab);
  const onTitleChange = useCallback(
    (dbName: string) => {
      updateTab(tab.id, { title: `${L('Εκπαίδευση', 'Training')} · ${dbName || '…'}` });
    },
    [tab.id, updateTab],
  );
  return <OpeningTrainer initialDbId={tab.dbId} initialColor={tab.color ?? 'white'} initialFen={tab.fen ?? START_FEN} active={active} onTitleChange={onTitleChange} />;
}

export function OpeningTrainer({ initialDbId = '', initialColor = 'white', initialFen = START_FEN, initialMode, active, onTitleChange, onBack }: OpeningTrainerProps) {
  const settings = useApp((s) => s.settings);
  const library = useApp((s) => s.library);
  const openTab = useApp((s) => s.openTab);
  const ui = (settings?.ui ?? {}) as Record<string, unknown>;

  const [dbId, setDbId] = useState(initialDbId);
  const [color, setColor] = useState<Color>(initialColor);
  const [rootFen, setRootFen] = useState(initialFen);
  const depth = typeof ui.trainerDepth === 'number' && DEPTHS.includes(ui.trainerDepth) ? ui.trainerDepth : DEFAULT_DEPTH;
  const setDepth = (next: number) => setUiLater({ trainerDepth: next });
  const showComments = ui.trainerComments !== false;
  const toggleComments = () => setUiLater({ trainerComments: !showComments });
  const savedMode = typeof ui.trainerMode === 'string' && MODES.includes(ui.trainerMode as TrainMode) ? (ui.trainerMode as TrainMode) : undefined;
  const mode: TrainMode = savedMode ?? initialMode ?? 'random';
  const setMode = (next: TrainMode) => setUiLater({ trainerMode: next });
  const pane = ui.trainerPane === 'theory' || ui.trainerPane === 'engine' ? ui.trainerPane : '';
  const togglePane = (next: 'theory' | 'engine') => setUiLater({ trainerPane: pane === next ? '' : next });
  const notation = (ui.notation as NotationStyle | undefined) ?? 'figurine';
  const [engineSid] = useState(() => newTabId('train-engine'));
  const [engineBest, setEngineBest] = useState<string | null>(null);
  const [list, setList] = useState<ListKind | null>(null);
  const [checks, setChecks] = useState<Record<string, EngineCheck>>({});
  const checksRef = useRef(checks);
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);
  const checkRun = useRef(0);
  const analysisEngines = (settings?.engines ?? []).filter((e) => !e.human);
  const engineId = settings?.defaultEngine ?? analysisEngines[0]?.id ?? '';
  const book = useEcoBook();
  const [orientation, setOrientation] = useState<Color>(initialColor);
  const [rawTree, setTree] = useState<TrainTree | null>(null);
  const dbKind = library.find((d) => d.id === dbId)?.kind;
  const bookCheck = typeof ui.trainerBook === 'boolean' ? ui.trainerBook : dbKind === 'mygames';
  const theory = useMemo(() => (book ? bookIndex(book) : null), [book]);
  // the games' tree, judged by opening theory when Book check is on (which waits for the opening names)
  const tree = useMemo(
    () => (!rawTree ? null : !bookCheck ? rawTree : theory ? withTheory(rawTree, theory, sideToMove(rawTree.rootFen) === color) : null),
    [rawTree, bookCheck, theory, color],
  );
  const [leftDrag, setLeftDrag] = useState<number | null>(null);
  const leftW = leftDrag ?? (typeof ui.trainerLeftW === 'number' ? ui.trainerLeftW : null);
  const leftRef = useRef<HTMLDivElement>(null);
  /** Board / side panel splitter (width in ui.trainerLeftW). */
  const dragSplit = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = e.clientX;
    const orig = leftRef.current?.getBoundingClientRect().width ?? 600;
    const el = e.currentTarget as HTMLElement;
    el.classList.add('active');
    let cur = orig;
    const move = (ev: PointerEvent) => setLeftDrag((cur = Math.min(Math.max(orig + ev.clientX - start, 280), Math.max(280, window.innerWidth - 380))));
    const up = () => {
      el.classList.remove('active');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setUiLater({ trainerLeftW: Math.round(cur) });
      setLeftDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<CardStats>({});
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const [line, setLine] = useState<Line | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [comment, setComment] = useState<TrainerComment | null>(null);
  const [moveShapes, setMoveShapes] = useState<Shape[]>([]);
  const [session, setSession] = useState({ ok: 0, total: 0 });
  const [now, setNow] = useState(() => Date.now());
  // Tracks opponent branch edges already explored in Learn mode for systematic DFS backtracking
  const visitedBranches = useRef(new Set<string>());
  // Queued opponent subvariation after snapping back to a branch point (for a clear 2-step visual move)
  const queuedOpp = useRef<{ key: string; move: TrainMove } | null>(null);

  const dbName = library.find((d) => d.id === dbId)?.name ?? '';
  useEffect(() => {
    onTitleChange?.(dbName);
  }, [dbName, onTitleChange]);

  // save progress (debounced; immediately on database/color change or window close)
  const pending = useRef<{ db: string; color: Color; stats: CardStats } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (p) void api.put('/api/training/stats', p).catch(reportError);
  }, []);
  useEffect(() => flush, [dbId, color, flush]);

  const setProgress = (next: CardStats) => {
    statsRef.current = next;
    setStats(next);
    pending.current = { db: dbId, color, stats: next };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  };
  const grade = (key: string, correct: boolean) => setProgress({ ...statsRef.current, [key]: review(statsRef.current[key], correct, Date.now()) });

  // tree and progress
  useEffect(() => {
    if (!dbId) return;
    let cancelled = false;
    setLoading(true);
    setTree(null);
    setLine(null);
    setMsg(null);
    Promise.all([
      api.post<TrainTree>('/api/training/tree', { db: dbId, fen: rootFen, color, depth }),
      api.get<{ stats: CardStats }>(`/api/training/stats?db=${dbId}&color=${color}`),
    ])
      .then(([t, s]) => {
        if (cancelled) return;
        statsRef.current = s.stats;
        setStats(s.stats);
        setTree(t);
      })
      .catch(reportError)
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [dbId, color, rootFen, depth]);

  const startLine = useCallback(() => {
    if (!tree) return;
    queuedOpp.current = null;
    const mine = sideToMove(tree.rootFen) === color;
    const ended = mine ? !answers(tree, tree.root).length : !tree.nodes[tree.root]?.length;
    setLine({ fen: tree.rootFen, key: tree.root, ply: 0, steps: [], tries: 0, failed: false, hint: 0, ended });
    setComment(null);
    setMoveShapes([]);
    setNow(Date.now());
    setMsg(
      ended
        ? { text: L('Η βάση δεν έχει κινήσεις από αυτή τη θέση για αυτό το χρώμα.', 'The database has no moves from this position for this colour.'), kind: 'bad' }
        : { text: mine ? L('Η σειρά σου: παίξε την κίνηση του ρεπερτορίου', 'Your move: play the repertoire move') : L('Ο αντίπαλος παίζει…', 'The opponent is moving…'), kind: 'info' },
    );
  }, [tree, color]);

  useEffect(() => {
    visitedBranches.current.clear();
  }, [tree, color, depth, mode]);

  useEffect(() => {
    let saved: Record<string, EngineCheck> = {};
    try {
      saved = dbId ? (JSON.parse(localStorage.getItem(checksKey(dbId, color)) ?? '{}') as Record<string, EngineCheck>) : {};
    } catch {
      // unreadable: check again
    }
    checksRef.current = saved;
    setChecks(saved);
  }, [dbId, color]);
  useEffect(
    () => () => {
      checkRun.current++;
      setChecking(null);
    },
    [tree],
  );

  useEffect(() => startLine(), [startLine]);

  // opponent's move
  useEffect(() => {
    if (!tree || !line || line.ended || sideToMove(line.fen) === color) return;
    const queued = queuedOpp.current && queuedOpp.current.key === line.key ? queuedOpp.current.move : null;
    const t = setTimeout(
      () => {
        queuedOpp.current = null;
        const avoidKeys = new Set<string>([tree.root, ...line.steps.map((s) => s.fromKey), line.key]);
        const m =
          queued ??
          (mode === 'learn'
            ? pickSequentialOpponentMove(tree, line.key, {
                stats: statsRef.current,
                now: Date.now(),
                depth: depth - line.ply,
                visited: visitedBranches.current,
                avoidKeys,
              })
            : pickOpponentMove(tree, line.key, { stats: statsRef.current, now: Date.now(), depth: depth - line.ply, mode }));
        if (!m) return setLine({ ...line, ended: true });
        if (mode === 'learn') visitedBranches.current.add(branchEdgeKey(line.key, m.uci));
        const next = advance(tree, line, m, depth, color, { uci: m.uci, san: m.san, fromKey: line.key, user: false, nags: m.nags, off: m.off });
        setLine(next);
        playMoveSound(m.san);
        const book = theory?.get(line.key)?.slice(0, 4).map((b) => b.san).join(', ');
        const left = m.off ? `${moveLabelAt(line.fen, m.san, m.nags)}: ${L('ο αντίπαλος βγήκε από τη θεωρία', 'the opponent left opening theory')}${book ? ` (${L('θεωρία', 'theory')}: ${book})` : ''}` : '';
        // Keep the user's previous move comment and shapes visible when the opponent's reply has none
        if (m.c) setComment({ move: moveLabelAt(line.fen, m.san, m.nags), text: m.c });
        if (m.shapes?.length) setMoveShapes(m.shapes);
        if (next.ended) {
          const hasSub =
            mode === 'learn' &&
            Boolean(findBacktrackBranch(tree, next.steps, { depth, stats: statsRef.current, now: Date.now(), visited: visitedBranches.current }));
          setMsg({ text: left ? `${left} · ${lineResult(next, hasSub)}` : lineResult(next, hasSub), kind: 'info' });
        } else if (queued) {
          const oppLbl = moveLabelAt(line.fen, m.san, m.nags);
          setMsg({
            text: `${line.ply > 0 ? L('Υποβαριάντα:', 'Subvariation:') : L('Επόμενη βαριάντα:', 'Next variation:')} ${oppLbl}${left ? ` · ${left}` : ''} · ${L('η σειρά σου', 'your move')}`,
            kind: 'info',
          });
        } else if (left) {
          setMsg({ text: `${left} · ${L('η σειρά σου', 'your move')}`, kind: 'info' });
        } else if (!next.steps.some((s) => s.user)) {
          setMsg({ text: L('Η σειρά σου: παίξε την κίνηση του ρεπερτορίου', 'Your move: play the repertoire move'), kind: 'info' });
        }
      },
      queued ? 260 : line.steps.length ? 450 : 250,
    );
    return () => clearTimeout(t);
  }, [tree, line, depth, mode, color, theory]);

  const userTurn = Boolean(tree && line && !line.ended && sideToMove(line.fen) === color);
  const mainAnswer = useMemo(() => (tree && line && userTurn ? (answers(tree, line.key)[0] ?? null) : null), [tree, line, userTurn]);

  const onMove = (from: number, to: number, promo: number) => {
    if (!tree || !line || !userTurn) return;
    const p = Position.fromFen(line.fen);
    const mv = p.findMove(from, to, promo);
    if (!mv) return;
    const uci = p.moveToUci(mv);
    const san = p.san(mv);
    const acc = answers(tree, line.key);
    const hit = acc.find((a) => a.uci === uci);
    if (hit) {
      const correct = !line.failed;
      if (correct) grade(line.key, true);
      setSession((s) => ({ ok: s.ok + (correct ? 1 : 0), total: s.total + 1 }));
      const next = advance(tree, line, hit, depth, color, { uci, san, fromKey: line.key, user: true, ok: correct, nags: hit.nags });
      setLine(next);
      playMoveSound(san);
      setComment(hit.c ? { move: moveLabelAt(line.fen, san, hit.nags), text: hit.c } : null);
      setMoveShapes(hit.shapes ?? []);
      let text = correct ? L('Σωστά!', 'Correct!') : L('Σωστά (με βοήθεια)', 'Correct (with help)');
      const others = acc.filter((a) => a !== hit).map((a) => a.san);
      if (hit !== acc[0]) text += L(` · κύρια συνέχεια: ${acc[0].san}`, ` · main move: ${acc[0].san}`);
      else if (others.length && bookCheck) text += L(` · θεωρία και: ${others.join(', ')}`, ` · also theory: ${others.join(', ')}`);
      else if (others.length) text += L(` · παίζεται και: ${others.join(', ')}`, ` · also played: ${others.join(', ')}`);
      if (bookCheck && hit.n === 0) text += L(' · κίνηση της θεωρίας που δεν υπάρχει στις παρτίδες σου', ' · a theory move that is not in your games');
      const ec = checksRef.current[line.key];
      if (ec && ec.uci === uci && ec.loss >= ENGINE_FLAG) text += L(` · η μηχανή προτιμά ${ec.best} (${pawns(ec.loss)})`, ` · the engine prefers ${ec.best} (${pawns(ec.loss)})`);
      if (next.ended) {
        const hasSub =
          mode === 'learn' &&
          Boolean(findBacktrackBranch(tree, next.steps, { depth, stats: statsRef.current, now: Date.now(), visited: visitedBranches.current }));
        text += ` · ${lineResult(next, hasSub)}`;
      }
      setMsg({ text, kind: correct ? 'ok' : 'info' });
      return;
    }
    if (!line.failed) grade(line.key, false);
    const tries = line.tries + 1;
    setLine({ ...line, tries, failed: true, hint: tries >= 2 ? 2 : line.hint });
    if (acc[0]?.c) setComment({ move: moveLabelAt(line.fen, acc[0].san, acc[0].nags), text: acc[0].c });
    if (acc[0]?.shapes?.length) setMoveShapes(acc[0].shapes);
    playSound('error');
    const known = tree.nodes[line.key]?.find((m) => m.uci === uci);
    const why = known?.off
      ? L(`${san}: δεν είναι θεωρία εδώ`, `${san}: not opening theory here`)
      : known
        ? L(`${san}: η βάση τη σημειώνει ως λάθος`, `${san}: marked as a mistake in the database`)
        : L(`${san}: δεν είναι στο ρεπερτόριο`, `${san}: not in the repertoire`);
    setMsg({ text: why + (tries >= 2 ? L(` · παίξε ${acc[0].san} (βέλος)`, ` · play ${acc[0].san} (arrow)`) : L(' · δοκίμασε ξανά', ' · try again')), kind: 'bad' });
  };

  const showHint = (level: number) => {
    if (!line || !userTurn) return;
    if (!line.failed) grade(line.key, false);
    if (mainAnswer?.c) setComment({ move: moveLabelAt(line.fen, mainAnswer.san, mainAnswer.nags), text: mainAnswer.c });
    if (mainAnswer?.shapes?.length) setMoveShapes(mainAnswer.shapes);
    setLine({ ...line, failed: true, hint: Math.max(line.hint, level) });
  };

  const hintShapes = useMemo(() => {
    const none = { squares: [] as Shape[], arrows: [] as Shape[] };
    if (!tree || !line || !line.hint || line.ended) return none;
    const a = answers(tree, line.key)[0];
    if (!a) return none;
    const mv = Position.fromFen(line.fen).parseUci(a.uci);
    if (!mv) return none;
    if (line.hint === 1) {
      return { ...none, squares: [{ color: 'G', from: moveFrom(mv), to: moveFrom(mv) }] };
    }
    return { ...none, arrows: [{ color: 'G', from: moveFrom(mv), to: moveTo(mv) }] };
  }, [tree, line]);

  /** The current line (plus `extra` SAN moves, e.g. a named line from the Theory pane) in a new board tab. */
  const openInBoard = (extra: string[] = []) => {
    if (!tree || !line || !(line.steps.length || extra.length)) return;
    const g = new Game(tree.rootFen);
    const p = Position.fromFen(tree.rootFen);
    let n = g.root;
    for (const s of line.steps) {
      const mv = p.parseUci(s.uci);
      n = g.addMove(n, mv, p);
      if (s.nags?.length) n.nags = [...s.nags];
      p.makeMove(mv);
    }
    for (const san of extra) {
      const mv = p.parseSan(san);
      if (!mv) break;
      n = g.addMove(n, mv, p);
      p.makeMove(mv);
    }
    g.headers.Event = `${L('Εκπαίδευση', 'Training')}: ${dbName}`;
    openTab({ id: newTabId('game'), kind: 'game', title: L('Γραμμή εκπαίδευσης', 'Training line'), pgn: writeGame(g) });
  };

  const resetProgress = () => {
    if (!window.confirm(L(`Μηδενισμός της προόδου (${color === 'white' ? 'λευκά' : 'μαύρα'}) σε αυτή τη βάση;`, `Reset the progress (${color}) for this database?`))) return;
    visitedBranches.current.clear();
    setProgress({});
    flush();
    startLine();
  };

  // Next unvisited opponent subvariation along the current path (Learn mode only)
  const nextBranch = useMemo(() => {
    if (mode !== 'learn' || !tree || !line || !line.steps.length) return null;
    return findBacktrackBranch(tree, line.steps, {
      depth,
      stats,
      now: Math.max(now, Date.now()),
      visited: visitedBranches.current,
    });
  }, [mode, tree, line, depth, stats, now]);

  /** Advances to the nearest unvisited subvariation in Learn mode, or starts a fresh line from move 1. */
  const continueTraining = () => {
    if (!tree) return;
    if (mode === 'learn' && line && line.steps.length) {
      const bt = findBacktrackBranch(tree, line.steps, {
        depth,
        stats: statsRef.current,
        now: Date.now(),
        visited: visitedBranches.current,
      });
      if (bt) {
        const prefix = line.steps.slice(0, bt.prefixLen);
        const { fen: branchFen, key: branchKey, lastMove } = replayPrefix(tree.rootFen, prefix, bt.prefixLen);
        queuedOpp.current = { key: branchKey, move: bt.oppMove };
        setComment(null);
        setMoveShapes([]);
        setNow(Date.now());
        setMsg({ text: L('Ο αντίπαλος παίζει…', 'The opponent is moving…'), kind: 'info' });
        setLine({ fen: branchFen, key: branchKey, ply: bt.prefixLen, steps: prefix, lastMove, tries: 0, failed: false, hint: 0, ended: false });
        return;
      }
      visitedBranches.current.clear();
    }
    startLine();
  };

  // keyboard: Enter / Space / -> next subvariation or line, H hint
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (line?.ended && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) {
      e.preventDefault();
      continueTraining();
    } else if (e.key === 'h' || e.key === 'H') showHint((line?.hint ?? 0) + 1);
  };
  useEffect(() => {
    if (!active) return;
    const fn = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [active]);

  // `now` used only as a refresh trigger: a missed position becomes due immediately
  const summary = useMemo(() => (tree ? summarize(tree, sideToMove(tree.rootFen) === color, depth, stats, Math.max(now, Date.now())) : null), [tree, color, depth, stats, now]);

  const moveList = useMemo(() => {
    if (!line || !tree) return [];
    const labels = moveLabels(tree.rootFen, line.steps);
    return line.steps.map((s, i) => ({ label: labels[i], s }));
  }, [line, tree]);

  // opening of the current position: from the opponent's last move, so it never gives away the answer
  const lineOpening = useMemo(() => (line ? openingOn(book, [...line.steps.map((s) => s.fromKey), line.key]) : null), [book, line]);

  // Wikibooks titles are move sequences from the start: from another root, via the named line that reaches it
  const theoryMoves = useMemo(() => {
    if (!tree || !line) return null;
    const root = tree.root === START_KEY ? [] : openingOn(book, [tree.root]);
    if (!root) return null;
    return [...(Array.isArray(root) ? root : sanMoves(root.pgn)), ...line.steps.map((s) => s.san)];
  }, [tree, line, book]);

  const engineArrows = useMemo(() => {
    if (pane !== 'engine' || !engineBest || !line) return [];
    const mv = Position.fromFen(line.fen).parseUci(engineBest);
    return mv ? [{ color: 'E', from: moveFrom(mv), to: moveTo(mv) }] : [];
  }, [pane, engineBest, line]);

  // the user's positions (as counted by the summary), each with its line and opening
  const positions = useMemo(
    () => (tree ? userPositions(tree, sideToMove(tree.rootFen) === color, depth).map((p) => ({ ...p, opening: openingOn(book, [tree.root, ...p.path.map((m) => m.to)]) })) : []),
    [tree, color, depth, book],
  );
  /** The engine check of a position, if it is for the current main move. */
  const checkOf = useCallback((key: string) => (tree && checks[key]?.uci === answers(tree, key)[0]?.uci ? checks[key] : null), [tree, checks]);
  const counts = useMemo(
    () => ({
      missed: positions.filter((p) => stats[p.key]?.bad).length,
      checked: positions.filter((p) => checkOf(p.key)).length,
      flagged: positions.filter((p) => (checkOf(p.key)?.loss ?? 0) >= ENGINE_FLAG).length,
    }),
    [positions, stats, checkOf],
  );

  // the positions behind a clicked stat card: grouped by opening family (largest first), each row naming its variation;
  // "missed" and "engine" as one list, worst first
  const listGroups = useMemo(() => {
    if (!list || !tree) return [];
    const t = Math.max(now, Date.now());
    const flat = list === 'missed' || list === 'engine';
    const rows = positions
      .filter(({ key }) => (list === 'all' ? true : list === 'missed' ? stats[key]?.bad : list === 'engine' ? (checkOf(key)?.loss ?? 0) >= ENGINE_FLAG : cardState(stats[key], t) === list))
      .map((p) => {
        const c = list === 'engine' ? checkOf(p.key)! : null;
        return { ...p, text: c ? `${answers(tree, p.key)[0].san} → ${L('μηχανή', 'engine')}: ${c.best} (${pawns(c.loss)})` : cardText(stats[p.key], t) };
      });
    if (flat) {
      const worst = (key: string) => (list === 'missed' ? (stats[key]?.bad ?? 0) : (checkOf(key)?.loss ?? 0));
      return [{ family: '', start: null, flat, rows: rows.sort((a, b) => worst(b.key) - worst(a.key)) }];
    }
    const groups = new Map<string, { family: string; start: TrainMove[] | null; flat: boolean; rows: typeof rows }>();
    for (const r of rows) {
      const family = r.opening?.name.split(':')[0].trim() ?? '';
      const g = groups.get(family) ?? { family, start: family ? familyStart(book, tree.root, r.path, family) : null, flat, rows: [] };
      g.rows.push(r);
      groups.set(family, g);
    }
    return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length);
  }, [list, tree, positions, stats, now, book, checkOf]);

  /** Trains only one opening: the tree is rebuilt from the position where its family starts. */
  const trainOpening = (start: TrainMove[]) => {
    if (!tree) return;
    setList(null);
    setRootFen(replayPrefix(tree.rootFen, start, start.length).fen);
  };

  /** Engine check of the main move in every position not yet checked (ENGINE_MS for the best line, again after the move). */
  const engineCheck = async () => {
    if (!tree || !engineId) return;
    const run = ++checkRun.current;
    const todo = positions.filter((p) => !checkOf(p.key));
    setChecking({ done: 0, total: todo.length });
    try {
      for (const [i, p] of todo.entries()) {
        const main = answers(tree, p.key)[0];
        const pos = Position.fromFen(replayPrefix(tree.rootFen, p.path, p.path.length).fen);
        const best = await api.post<{ bestmove?: string; line: PvLine | null }>('/api/engine/move', { engineId, fen: pos.fen(), movetime: ENGINE_MS });
        if (run !== checkRun.current) return;
        const bestMv = best.bestmove ? pos.parseUci(best.bestmove) : 0;
        const bestSan = bestMv ? pos.san(bestMv) : '?';
        let loss = 0;
        if (best.bestmove && best.bestmove !== main.uci) {
          pos.makeMove(pos.parseUci(main.uci));
          const after = await api.post<{ line: PvLine | null }>('/api/engine/move', { engineId, fen: pos.fen(), movetime: ENGINE_MS });
          if (run !== checkRun.current) return;
          loss = Math.max(0, evalLoss(best.line, after.line, color === 'white'));
        }
        checksRef.current = { ...checksRef.current, [p.key]: { uci: main.uci, best: bestSan, loss } };
        setChecks(checksRef.current);
        localStorage.setItem(checksKey(dbId, color), JSON.stringify(checksRef.current));
        setChecking({ done: i + 1, total: todo.length });
      }
    } catch (e) {
      reportError(e);
    } finally {
      if (run === checkRun.current) setChecking(null);
    }
  };
  const stopCheck = () => {
    checkRun.current++;
    setChecking(null);
  };
  const rootOpening = useMemo(() => (rootFen === START_FEN ? null : openingOn(book, [Position.fromFen(rootFen).hashKey()])), [book, rootFen]);

  /** Starts a line at a listed position: its moves are replayed and the user plays from there. */
  const practise = (path: TrainMove[]) => {
    if (!tree) return;
    queuedOpp.current = null;
    const keys = [tree.root, ...path.map((m) => m.to)];
    const steps: Step[] = path.map((m, i) => ({ uci: m.uci, san: m.san, fromKey: keys[i], user: false, nags: m.nags, off: m.off }));
    const { fen, key, lastMove } = replayPrefix(tree.rootFen, steps, steps.length);
    setLine({ fen, key, ply: steps.length, steps, lastMove, tries: 0, failed: false, hint: 0, ended: false });
    setComment(null);
    setMoveShapes([]);
    setNow(Date.now());
    setMsg({ text: L('Η σειρά σου: παίξε την κίνηση του ρεπερτορίου', 'Your move: play the repertoire move'), kind: 'info' });
  };

  const dbs = library.filter((d) => d.games > 0);
  const drawn = useDrawnShapes(line?.fen ?? rootFen);
  const displayComment: TrainerComment | null =
    line && mainAnswer?.c && line.failed
      ? { move: moveLabelAt(line.fen, mainAnswer.san, mainAnswer.nags), text: mainAnswer.c }
      : comment;
  const displayMoveShapes: Shape[] = !showComments
    ? []
    : line && mainAnswer?.shapes?.length && line.failed
      ? mainAnswer.shapes
      : moveShapes;
  const boardShapes =
    displayMoveShapes.length || hintShapes.squares.length || drawn.shapes.length
      ? [...displayMoveShapes, ...hintShapes.squares, ...drawn.shapes]
      : [];

  return (
    <div className="board-window">
      <div className="bw-left" ref={leftRef} style={leftW ? { width: `min(${leftW}px, calc(100vw - 330px))` } : undefined}>
        <div className="bw-board-row">
          <div className="bw-board">
            <Board
              fen={line?.fen ?? rootFen}
              orientation={orientation}
              movable={userTurn ? color : 'none'}
              lastMove={line?.lastMove}
              shapes={boardShapes}
              hintArrows={engineArrows.length ? [...hintShapes.arrows, ...engineArrows] : hintShapes.arrows}
              onShape={drawn.onShape}
              theme={settings?.boardTheme}
              pieceSet={settings?.pieceSet}
              coordinates={settings?.showCoordinates ?? true}
              onMove={onMove}
              animationMs={settings?.animationMs ?? 250}
              oneClick={(settings?.ui as Record<string, unknown> | undefined)?.oneClick !== false}
            />
          </div>
        </div>
        <div className="nav-bar">
          <button className="icon-btn" title={L('Γύρισμα σκακιέρας', 'Flip board')} onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
            <FlipVertical2 size={17} />
          </button>
          <span className="spacer" />
          <span className="fen-turn">{color === 'white' ? L('Παίζεις με τα λευκά', 'You play White') : L('Παίζεις με τα μαύρα', 'You play Black')}</span>
        </div>
        {msg && <div className={`mode-banner trainer-msg ${msg.kind}`}>{msg.text}</div>}
      </div>

      <div className="splitter vertical" onPointerDown={dragSplit} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />
      <div className="bw-right">
        <div className="toolbar trainer-setup">
          {onBack && (
            <button type="button" className="trainer-back-btn" onClick={onBack}>
              <ArrowLeft size={15} aria-hidden />
              {L('Πίσω στα ρεπερτόρια', 'Back to repertoires')}
            </button>
          )}
          <select value={dbId} onChange={(e) => setDbId(e.target.value)} title={L('Βάση ρεπερτορίου', 'Repertoire database')}>
            {!dbId && <option value="">{L('Διάλεξε βάση…', 'Choose a database…')}</option>}
            {dbs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({fmtNum(d.games)})
              </option>
            ))}
          </select>
          <div className="seg">
            {(['white', 'black'] as const).map((c) => (
              <button
                key={c}
                type="button"
                className={color === c ? 'on' : ''}
                onClick={() => {
                  setColor(c);
                  setOrientation(c);
                }}
              >
                {c === 'white' ? L('Λευκά', 'White') : L('Μαύρα', 'Black')}
              </button>
            ))}
          </div>
          <label className="trainer-depth" title={L('Βάθος βαριάντας (σε κινήσεις)', 'Line depth (in moves)')}>
            <span>{L('Βάθος', 'Depth')}</span>
            <select value={depth} aria-label={L('Βάθος', 'Depth')} onChange={(e) => setDepth(Number(e.target.value))}>
              {DEPTHS.map((d) => (
                <option key={d} value={d}>
                  {d / 2} {L('κινήσεις', 'moves')}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`trainer-comments-btn${showComments ? ' on' : ''}`}
            aria-pressed={showComments}
            title={L('Εμφάνιση ή απόκρυψη σχολίων κινήσεων', 'Show or hide move comments')}
            onClick={toggleComments}
          >
            <MessageSquareText size={14} aria-hidden />
            <span>{L('Σχόλια', 'Comments')}</span>
          </button>
          <button
            type="button"
            className={`trainer-comments-btn${bookCheck ? ' on' : ''}`}
            aria-pressed={bookCheck}
            title={L(
              'Η θεωρία (οι ονομασμένες γραμμές της Εξερεύνησης ανοιγμάτων) κρίνει τις κινήσεις: οι δικές σου εκτός θεωρίας μετρούν λάθος, του αντιπάλου σημειώνονται',
              'Opening theory (the named lines of the Opening explorer) judges the moves: yours outside it count as wrong, the opponent’s are flagged',
            )}
            onClick={() => setUiLater({ trainerBook: !bookCheck })}
          >
            <BookCheck size={14} aria-hidden />
            <span>{L('Έλεγχος θεωρίας', 'Book check')}</span>
          </button>
          <button
            type="button"
            className={`trainer-comments-btn${pane === 'theory' ? ' on' : ''}`}
            aria-pressed={pane === 'theory'}
            title={L('Θεωρία από το Wikibooks και οι ονομασμένες γραμμές της θέσης', 'Theory from Wikibooks and the named lines of the position')}
            onClick={() => togglePane('theory')}
          >
            <BookOpen size={14} aria-hidden />
            <span>{L('Θεωρία', 'Theory')}</span>
          </button>
          <button
            type="button"
            className={`trainer-comments-btn${pane === 'engine' ? ' on' : ''}`}
            aria-pressed={pane === 'engine'}
            title={L('Η μηχανή αναλύει τη θέση και δείχνει την καλύτερη κίνηση', 'The engine analyses the position and shows the best move')}
            onClick={() => togglePane('engine')}
          >
            <Cpu size={14} aria-hidden />
            <span>{L('Μηχανή', 'Engine')}</span>
          </button>
        </div>

        <div className="trainer-body">
          <h2 className="trainer-title">
            <GraduationCap size={18} /> {L('Εκπαίδευση ανοιγμάτων', 'Opening training')}
          </h2>

          <div className="trainer-modes" role="group" aria-label={L('Επιλογή γραμμών', 'Line selection')}>
            {(
              [
                {
                  id: 'random' as TrainMode,
                  Icon: Shuffle,
                  label: L('Τυχαία', 'Random'),
                  desc: L('Τυχαίες γραμμές από όλο το ρεπερτόριο', 'Random lines from your repertoire'),
                },
                {
                  id: 'learn' as TrainMode,
                  Icon: GitBranch,
                  label: L('Βαριάντες', 'Branches'),
                  desc: L('Μία-μία οι υποβαριάντες από κάθε διακλάδωση', 'Step through subvariations from each branch'),
                },
                {
                  id: 'review' as TrainMode,
                  Icon: Repeat,
                  label: L('Επανάληψη', 'Review'),
                  desc: L('Πρώτα όσες έχασες ή θέλουν επανάληψη', 'Focus on missed and due positions'),
                  badge: summary?.due ?? 0,
                },
              ]
            ).map(({ id, Icon, label, desc, badge }) => (
              <button
                key={id}
                type="button"
                className={`trainer-mode-card${mode === id ? ' on' : ''}`}
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
              >
                <div className="trainer-mode-head">
                  <Icon size={15} aria-hidden />
                  <span>{label}</span>
                  {badge ? <span className="trainer-mode-badge tnum">{badge}</span> : null}
                </div>
                <div className="trainer-mode-desc">{desc}</div>
              </button>
            ))}
          </div>
          {rootFen !== START_FEN && (
            <div className="trainer-root">
              {L('Από θέση', 'From position')}:{' '}
              {rootOpening ? (
                <b>
                  <span className="faint">{rootOpening.eco}</span> {rootOpening.name}
                </b>
              ) : (
                <code>{rootFen.split(' ').slice(0, 2).join(' ')}</code>
              )}
              <button className="small-btn" onClick={() => setRootFen(START_FEN)}>
                {L('Από την αρχή', 'From the start')}
              </button>
            </div>
          )}
          {!dbId && <p className="muted">{L('Διάλεξε τη βάση με το ρεπερτόριό σου.', 'Choose the database with your repertoire.')}</p>}
          {loading && <p className="muted">{L('Φόρτωση δέντρου…', 'Loading tree…')}</p>}

          {summary && (
            <>
              <div className="stat-cards trainer-stats" role="group" aria-label={L('Οι θέσεις σου ανά κατάσταση', 'Your positions by state')}>
                {(
                  [
                    ['all', summary.total, L('θέσεις σου', 'your positions')],
                    ['new', summary.fresh, L('νέες', 'new')],
                    ['due', summary.due, L('για επανάληψη', 'due')],
                    ['learning', summary.learning, L('μαθαίνονται', 'learning')],
                    ['learned', summary.learned, L('μαθημένες', 'learned')],
                    ['missed', counts.missed, L('με λάθη', 'missed')],
                    ...(counts.checked ? ([['engine', counts.flagged, L('κατά τη μηχανή', 'engine flags')]] as const) : []),
                  ] as const
                ).map(([kind, v, k]) => (
                  <button
                    key={kind}
                    type="button"
                    className={`stat-card${list === kind ? ' on' : ''}`}
                    aria-pressed={list === kind}
                    title={L('Δείξε τις θέσεις με το άνοιγμα και τη γραμμή τους', 'Show these positions with their opening and line')}
                    onClick={() => setList(list === kind ? null : kind)}
                  >
                    <div className="v">{v}</div>
                    <div className="k">{k}</div>
                  </button>
                ))}
              </div>
              <Progress
                value={summary.total ? (summary.learned + summary.learning / 2) / summary.total : 0}
                label={`${L('σήμερα', 'today')} ${session.ok}/${session.total} ${L('με την πρώτη', 'at first try')}`}
              />
              {positions.length > 0 && (
                <div className="trainer-engine-check">
                  <Cpu size={14} aria-hidden />
                  {checking ? (
                    <>
                      {L('Έλεγχος μηχανής', 'Engine check')}: {checking.done}/{checking.total}
                      <button type="button" className="small-btn" onClick={stopCheck}>
                        {L('Διακοπή', 'Stop')}
                      </button>
                    </>
                  ) : (
                    <>
                      {L(`Η μηχανή έλεγξε ${counts.checked} από ${positions.length} κινήσεις σου`, `Engine checked ${counts.checked} of your ${positions.length} moves`)}
                      {counts.checked < positions.length && (
                        <button
                          type="button"
                          className="small-btn"
                          disabled={!engineId}
                          title={engineId ? L('Η μηχανή κρίνει την κύρια κίνησή σου σε κάθε θέση', 'The engine judges your main move in every position') : L('Πρόσθεσε μηχανή στις Ρυθμίσεις → Μηχανές', 'Add an engine in Settings → Engines')}
                          onClick={() => void engineCheck()}
                        >
                          {counts.checked ? L('Έλεγξε τις υπόλοιπες', 'Check the rest') : L('Έλεγξε τις κινήσεις μου', 'Check my moves')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
              {list && (
                <div className="trainer-pos-list">
                  <div className="trainer-pos-head">
                    <span>
                      {listGroups[0]?.flat
                        ? L(`${listGroups[0].rows.length} θέσεις`, `${listGroups[0].rows.length} positions`)
                        : L(`${listGroups.reduce((n, g) => n + g.rows.length, 0)} θέσεις σε ${listGroups.length} ανοίγματα`, `${listGroups.reduce((n, g) => n + g.rows.length, 0)} positions in ${listGroups.length} openings`)}
                      <span className="muted"> · {L('κλικ σε γραμμή για εξάσκηση από εκεί', 'click a line to practise it')}</span>
                    </span>
                    <button type="button" className="icon-btn" onClick={() => setList(null)} title={L('Κλείσιμο', 'Close')} aria-label={L('Κλείσιμο', 'Close')}>
                      <X size={14} />
                    </button>
                  </div>
                  {!listGroups.length && <p className="muted small">{L('Καμία θέση εδώ.', 'No positions here.')}</p>}
                  {listGroups.map(({ family, start, flat, rows }) => (
                    <section key={family} className="trainer-pos-group">
                      <h4>
                        {flat
                          ? list === 'missed'
                            ? L('Πρώτα όσες έχασες πιο συχνά', 'Most missed first')
                            : L('Η μηχανή προτιμά άλλη κίνηση (χάνεις ≥0,5)', 'The engine prefers another move (you lose ≥0.5)')
                          : family || L('Χωρίς όνομα ανοίγματος', 'No opening name')}{' '}
                        <span className="faint tnum">{rows.length}</span>
                        {start && (
                          <button type="button" className="small-btn" onClick={() => trainOpening(start)} title={L('Νέο δέντρο από την αρχή αυτού του ανοίγματος', 'A new tree from where this opening starts')}>
                            <GraduationCap size={12} aria-hidden /> {L('Μόνο αυτό το άνοιγμα', 'Train this opening only')}
                          </button>
                        )}
                      </h4>
                      {rows.slice(0, LIST_ROWS).map(({ key, path, opening, text }) => (
                        <button key={key} type="button" className="trainer-pos-row" onClick={() => practise(path)}>
                          <span className="trainer-pos-name" title={opening?.name}>
                            {opening && <span className="faint">{opening.eco}</span>} {flat ? opening?.name : (opening?.name.split(':')[1]?.trim() ?? '')}
                          </span>
                          <span className="trainer-pos-moves">{moveLabels(tree!.rootFen, path).join(' ') || (rootFen === START_FEN ? L('(αρχική θέση)', '(starting position)') : L('(η θέση εκκίνησης)', '(the start position above)'))}</span>
                          <span className="faint small">{text}</span>
                        </button>
                      ))}
                      {rows.length > LIST_ROWS && <p className="faint small">{L(`…και ${rows.length - LIST_ROWS} ακόμη`, `…and ${rows.length - LIST_ROWS} more`)}</p>}
                    </section>
                  ))}
                </div>
              )}
            </>
          )}

          {line && (
            <div className="trainer-opening">
              {lineOpening ? (
                <>
                  <span className="faint">{lineOpening.eco}</span> {lineOpening.name}
                </>
              ) : (
                <span className="muted">{book && line.steps.length ? L('Χωρίς όνομα ανοίγματος', 'No opening name') : ''}</span>
              )}
            </div>
          )}
          {line && (
            <div className="trainer-line">
              {moveList.length ? (
                moveList.map(({ label, s }, i) => (
                  <span key={i} className={s.user ? (s.ok ? 'mine ok' : 'mine bad') : s.off ? 'opp off' : 'opp'} title={s.off ? L('Εκτός θεωρίας', 'Outside opening theory') : undefined}>
                    {label}
                  </span>
                ))
              ) : (
                <span className="muted">{L('Η γραμμή ξεκινά…', 'The line starts…')}</span>
              )}
            </div>
          )}

          {showComments && displayComment && (
            <div className="trainer-comment-card" role="note">
              <div className="trainer-comment-head">
                <MessageSquareText size={14} aria-hidden />
                <span>
                  {L('Σχόλιο', 'Comment')} · <b>{displayComment.move}</b>
                </span>
              </div>
              <div className="trainer-comment-body">{displayComment.text}</div>
            </div>
          )}

          <div className="trainer-actions">
            <button disabled={!userTurn} onClick={() => showHint((line?.hint ?? 0) + 1)} title={L('Υπόδειξη (H): πρώτα το κομμάτι, μετά η κίνηση', 'Hint (H): first the piece, then the move')}>
              <Lightbulb size={15} /> {L('Υπόδειξη', 'Hint')}
            </button>
            <button disabled={!userTurn} onClick={() => showHint(2)}>
              <Eye size={15} /> {L('Δείξε την κίνηση', 'Show the move')}
            </button>
            <button className={line?.ended ? 'primary' : ''} disabled={!tree} onClick={continueTraining} title="Enter">
              {nextBranch ? <GitBranch size={15} /> : <SkipForward size={15} />}{' '}
              {nextBranch ? L('Επόμενη υποβαριάντα', 'Next subvariation') : L('Επόμενη γραμμή', 'Next line')}
            </button>
            {mode === 'learn' && nextBranch && (
              <button
                type="button"
                disabled={!tree}
                onClick={() => {
                  visitedBranches.current.clear();
                  startLine();
                }}
                title={L('Επιστροφή στην κίνηση 1', 'Restart from move 1')}
              >
                <SkipBack size={15} /> {L('Από την αρχή', 'From the start')}
              </button>
            )}
            <button disabled={!line?.steps.length} onClick={() => openInBoard()}>
              <Swords size={15} /> {L('Άνοιγμα στη σκακιέρα', 'Open on a board')}
            </button>
            <button disabled={!tree} onClick={() => setNow(Date.now())} title={L('Ανανέωση στατιστικών', 'Refresh statistics')}>
              <RotateCcw size={15} />
            </button>
            <button className="danger" disabled={!tree} onClick={resetProgress} title={L('Μηδενισμός προόδου', 'Reset progress')}>
              <Trash2 size={15} />
            </button>
          </div>

          {pane === 'theory' && (
            <div className="trainer-pane">
              {theoryMoves ? (
                <OpeningPane moves={theoryMoves} onPlay={openInBoard} />
              ) : (
                <p className="faint small">{L('Η θεωρία ανοιγμάτων υπάρχει μόνο για γραμμές από την αρχική θέση ή από ονομασμένο άνοιγμα.', 'Opening theory is only available for lines from the starting position or a named opening.')}</p>
              )}
            </div>
          )}
          {pane === 'engine' && (
            <div className="trainer-pane">
              <EnginePanel session={engineSid} fen={line?.fen ?? rootFen} style={notation} autoStart onBest={(lines) => setEngineBest(lines[0]?.uci[0] ?? null)} />
            </div>
          )}

          {tree && (
            <p className="muted small">
              {tree.source === 'games'
                ? `${L('Δέντρο από', 'Tree from')} ${fmtNum(tree.games)} ${L('παρτίδες, με τις βαριάντες τους. Κινήσεις με ? ή ?? δεν μετρούν ως σωστές.', 'games, with their variations. Moves marked ? or ?? do not count as correct.')}`
                : L('Μεγάλη βάση: δέντρο από το ευρετήριο θέσεων (θέσεις με ≥24 παρτίδες· σωστές οι κινήσεις με ≥5% των παρτίδων).', 'Large database: tree from the position index (positions with ≥24 games; moves with ≥5% of the games count as correct).')}
              {bookCheck
                ? L(' Όπου υπάρχει θεωρία (οι ονομασμένες γραμμές της Εξερεύνησης ανοιγμάτων), αυτή κρίνει τι είναι σωστό.', ' Where opening theory has moves (the named lines of the Opening explorer), it decides what is correct.')
                : ''}
              {tree.mine ? L(` Μόνο οι παρτίδες όπου έπαιξες με τα ${color === 'white' ? 'λευκά' : 'μαύρα'}.`, ` Only the games where you played ${color === 'white' ? 'White' : 'Black'}.`) : ''}
              {tree.pruned ? L(' Μεγάλο δέντρο: κρατήθηκαν οι γραμμές με πιθανότητα ≥0,5%.', ' Large tree: only lines with ≥0.5% probability were kept.') : ''}
              {tree.truncated ? L(' Το δέντρο κόπηκε στο όριο θέσεων.', ' The tree was cut at the position limit.') : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
