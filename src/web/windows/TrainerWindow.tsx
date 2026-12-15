/**
 * Opening trainer: the app plays the opponent's moves from a database
 * (weighted) and the user finds their repertoire moves. Per-position progress
 * is tracked with spaced repetition (Documents\Ruru\.knightbase\training).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Eye, FlipVertical2, GitBranch, GraduationCap, Lightbulb, MessageSquareText, Repeat, RotateCcw, Shuffle, SkipBack, SkipForward, Swords, Trash2 } from 'lucide-react';
import { Position, START_FEN, moveFrom, moveTo } from '../../core/chess.ts';
import { Game, type Shape } from '../../core/game.ts';
import { NAG_SYMBOLS } from '../../core/nag.ts';
import { writeGame } from '../../core/pgn.ts';
import {
  answers,
  branchEdgeKey,
  findBacktrackBranch,
  pickOpponentMove,
  pickSequentialOpponentMove,
  review,
  summarize,
  type CardStats,
  type TrainMode,
  type TrainMove,
  type TrainTree,
} from '../../core/training.ts';
import { api } from '../api.ts';
import { L, fmtNum } from '../i18n.ts';
import { newTabId, reportError, useApp, type Tab } from '../store.ts';
import { Board } from '../components/Board.tsx';
import { useDrawnShapes } from '../components/drawnShapes.ts';
import { Progress } from '../components/ui.tsx';
import { setUiLater } from '../tactics/store.ts';
import { playMoveSound, playSound } from '../sounds.ts';

type TrainerTab = Extract<Tab, { kind: 'trainer' }>;
type Color = 'white' | 'black';

interface Step {
  uci: string;
  san: string;
  fromKey: string;
  user: boolean;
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

function moveLabelAt(fen: string, san: string, nags?: number[]): string {
  const parts = fen.split(' ');
  const num = Number(parts[5]) || 1;
  const base = parts[1] === 'b' ? `${num}... ${san}` : `${num}. ${san}`;
  return base + formatNags(nags);
}

function replayPrefix(rootFen: string, steps: readonly Step[], len: number): { fen: string; key: string; lastMove?: number } {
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
  const [orientation, setOrientation] = useState<Color>(initialColor);
  const [tree, setTree] = useState<TrainTree | null>(null);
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
        const next = advance(tree, line, m, depth, color, { uci: m.uci, san: m.san, fromKey: line.key, user: false, nags: m.nags });
        setLine(next);
        playMoveSound(m.san);
        // Keep the user's previous move comment and shapes visible when the opponent's reply has none
        if (m.c) setComment({ move: moveLabelAt(line.fen, m.san, m.nags), text: m.c });
        if (m.shapes?.length) setMoveShapes(m.shapes);
        if (next.ended) {
          const hasSub =
            mode === 'learn' &&
            Boolean(findBacktrackBranch(tree, next.steps, { depth, stats: statsRef.current, now: Date.now(), visited: visitedBranches.current }));
          setMsg({ text: lineResult(next, hasSub), kind: 'info' });
        } else if (queued) {
          const oppLbl = moveLabelAt(line.fen, m.san, m.nags);
          setMsg({
            text: `${line.ply > 0 ? L('Υποβαριάντα:', 'Subvariation:') : L('Επόμενη βαριάντα:', 'Next variation:')} ${oppLbl} · ${L('η σειρά σου', 'your move')}`,
            kind: 'info',
          });
        } else if (!next.steps.some((s) => s.user)) {
          setMsg({ text: L('Η σειρά σου: παίξε την κίνηση του ρεπερτορίου', 'Your move: play the repertoire move'), kind: 'info' });
        }
      },
      queued ? 260 : line.steps.length ? 450 : 250,
    );
    return () => clearTimeout(t);
  }, [tree, line, depth, mode, color]);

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
      else if (others.length) text += L(` · παίζεται και: ${others.join(', ')}`, ` · also played: ${others.join(', ')}`);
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
    const marked = tree.nodes[line.key]?.some((m) => m.uci === uci);
    const why = marked ? L(`${san}: η βάση τη σημειώνει ως λάθος`, `${san}: marked as a mistake in the database`) : L(`${san}: δεν είναι στο ρεπερτόριο`, `${san}: not in the repertoire`);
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

  const openInBoard = () => {
    if (!tree || !line?.steps.length) return;
    const g = new Game(tree.rootFen);
    const p = Position.fromFen(tree.rootFen);
    let n = g.root;
    for (const s of line.steps) {
      const mv = p.parseUci(s.uci);
      n = g.addMove(n, mv, p);
      if (s.nags?.length) n.nags = [...s.nags];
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
    const [, turn, , , , full] = tree.rootFen.split(' ');
    const first = turn === 'b' ? 1 : 0;
    return line.steps.map((s, i) => {
      const ply = first + i;
      const num = Math.floor(ply / 2) + (Number(full) || 1);
      const label = (ply % 2 === 0 ? `${num}.${s.san}` : i === 0 ? `${num}...${s.san}` : s.san) + formatNags(s.nags);
      return { label, s };
    });
  }, [line, tree]);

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
      <div className="bw-left">
        <div className="bw-board-row">
          <div className="bw-board">
            <Board
              fen={line?.fen ?? rootFen}
              orientation={orientation}
              movable={userTurn ? color : 'none'}
              lastMove={line?.lastMove}
              shapes={boardShapes}
              hintArrows={hintShapes.arrows}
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
              {L('Από θέση', 'From position')}: <code>{rootFen.split(' ').slice(0, 2).join(' ')}</code>
              <button className="small-btn" onClick={() => setRootFen(START_FEN)}>
                {L('Από την αρχή', 'From the start')}
              </button>
            </div>
          )}
          {!dbId && <p className="muted">{L('Διάλεξε τη βάση με το ρεπερτόριό σου.', 'Choose the database with your repertoire.')}</p>}
          {loading && <p className="muted">{L('Φόρτωση δέντρου…', 'Loading tree…')}</p>}

          {summary && (
            <>
              <div className="stat-cards trainer-stats">
                <div className="stat-card">
                  <div className="v">{summary.total}</div>
                  <div className="k">{L('θέσεις σου', 'your positions')}</div>
                </div>
                <div className="stat-card">
                  <div className="v">{summary.fresh}</div>
                  <div className="k">{L('νέες', 'new')}</div>
                </div>
                <div className="stat-card">
                  <div className="v">{summary.due}</div>
                  <div className="k">{L('για επανάληψη', 'due')}</div>
                </div>
                <div className="stat-card">
                  <div className="v">{summary.learned}</div>
                  <div className="k">{L('μαθημένες', 'learned')}</div>
                </div>
              </div>
              <Progress
                value={summary.total ? (summary.learned + summary.learning / 2) / summary.total : 0}
                label={`${summary.learning} ${L('μαθαίνονται', 'learning')} · ${L('σήμερα', 'today')} ${session.ok}/${session.total} ${L('με την πρώτη', 'at first try')}`}
              />
            </>
          )}

          {line && (
            <div className="trainer-line">
              {moveList.length ? (
                moveList.map(({ label, s }, i) => (
                  <span key={i} className={s.user ? (s.ok ? 'mine ok' : 'mine bad') : 'opp'}>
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
            <button disabled={!line?.steps.length} onClick={openInBoard}>
              <Swords size={15} /> {L('Άνοιγμα στη σκακιέρα', 'Open on a board')}
            </button>
            <button disabled={!tree} onClick={() => setNow(Date.now())} title={L('Ανανέωση στατιστικών', 'Refresh statistics')}>
              <RotateCcw size={15} />
            </button>
            <button className="danger" disabled={!tree} onClick={resetProgress} title={L('Μηδενισμός προόδου', 'Reset progress')}>
              <Trash2 size={15} />
            </button>
          </div>

          {tree && (
            <p className="muted small">
              {tree.source === 'games'
                ? `${L('Δέντρο από', 'Tree from')} ${fmtNum(tree.games)} ${L('παρτίδες, με τις βαριάντες τους. Κινήσεις με ? ή ?? δεν μετρούν ως σωστές.', 'games, with their variations. Moves marked ? or ?? do not count as correct.')}`
                : L('Μεγάλη βάση: δέντρο από το ευρετήριο θέσεων (θέσεις με ≥24 παρτίδες· σωστές οι κινήσεις με ≥5% των παρτίδων).', 'Large database: tree from the position index (positions with ≥24 games; moves with ≥5% of the games count as correct).')}
              {tree.pruned ? L(' Μεγάλο δέντρο: κρατήθηκαν οι γραμμές με πιθανότητα ≥0,5%.', ' Large tree: only lines with ≥0.5% probability were kept.') : ''}
              {tree.truncated ? L(' Το δέντρο κόπηκε στο όριο θέσεων.', ' The tree was cut at the position limit.') : ''}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
