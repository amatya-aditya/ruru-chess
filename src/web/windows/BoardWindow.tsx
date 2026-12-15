/**
 * Board window: game, notation, engine, opening tree,
 * annotations, saving, full analysis, training, and playing against an engine.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, FlipVertical2, FilePlus2, Save, Grid3x3, Pencil, ClipboardPaste,
  Cpu, GraduationCap, Bot, Undo2, Redo2, MoreHorizontal, SkipBack, SkipForward, LayoutPanelLeft, PanelBottom, Radio,
  BookOpen, ChevronDown, ChevronUp, Database, EyeOff, Highlighter, Table2, List, MoveUpRight, Plus, Tv, FileText, RefreshCw, ScanSearch, Target, Timer,
} from 'lucide-react';
import { ShareHost, type ShareStart } from '../share/ShareHost.tsx';
import type { ShareEmote } from '../share/useShare.ts';
import { OwlEmoteBubble, OwlEmoteDock } from '../components/OwlEmotes.tsx';
import type { OwlEmoteId } from '../../core/emotes.ts';
import { soundConfig } from '../sounds.ts';
import { VideoEmbed } from '../components/VideoEmbed.tsx';
import { PdfPanel } from '../books/PdfPanel.tsx';
import { ScreenSnipBoardButton, useRegisterBoardSnip } from '../components/ScreenSnip.tsx';
import { MovesTable } from '../components/MovesTable.tsx';
import { withEvent } from '../books/studyDb.ts';
import { useSocial } from '../social/social.ts';
import { liveError, liveRemaining, useLive, type LiveState } from '../watch/useLive.ts';
import type { ShareLiveInfo } from '../../core/share.ts';
import { liveClocks } from '../../core/live.ts';
import { lichessLogin } from '../watch/account.ts';
import { Position, START_FEN, F_NULL, NULL_MOVE, moveFrom, moveTo } from '../../core/chess.ts';
import type { GameNode, Shape } from '../../core/game.ts';
import { OpeningPane } from '../openings/OpeningPane.tsx';
import { writeGame } from '../../core/pgn.ts';
import { rememberStudy, type StudyRecord } from '../study.ts';
import { MENU_NAGS, NAG_GROUPS, NAG_NAMES, isNagTextPrefix, nagGroup, nagSymbol, qualityNag, sameNag, textToNag } from '../../core/nag.ts';
import { api, type PvLine } from '../api.ts';
import { L, language } from '../i18n.ts';
import { controllerFor, dropController, GameController, useController, useMoveSounds } from '../gameModel.ts';
import { newTabId, reportError, useApp, type Tab } from '../store.ts';
import { Board } from '../components/Board.tsx';
import { Notation, displaySan, stepNotationRow, type MoveMark, type NotationStyle } from '../components/Notation.tsx';
import { EnginePanel, EvalBar } from '../components/EnginePanel.tsx';
import { TreePanel } from '../components/TreePanel.tsx';
import { EvalGraph, type EvalPoint } from '../components/EvalGraph.tsx';
import { ContextMenu, WinDialog, type MenuItem } from '../components/ui.tsx';
import { openDbWith } from '../components/QuickSearch.tsx';
import { PAWN_MODE_LABELS } from '../components/SearchDialog.tsx';
import { CommentDialog, HeaderDialog, NagPalette, NoveltyDialog, PlayDialog, RepertoireAddDialog, SaveDialog, SetupDialog, setupProblem, type PlaySettings } from '../components/GameDialogs.tsx';
import { ReviewPanel, gameKey, moveText, useFullAnalysis } from '../components/ReviewPanel.tsx';
import { RuruCard } from '../components/RuruCard.tsx';
import type { GameEval } from '../annotate.ts';
import { openingAt, useEcoBook } from '../eco.ts';
import { practiceItems, winningChances, type GameReview } from '../../core/review.ts';
import { printGame, printScoresheet } from '../print.ts';
import { OpeningReportDialog } from '../components/OpeningReport.tsx';

type GameTab = Extract<Tab, { kind: 'game' }>;

function parseEvalText(e: string): EvalPoint | null {
  if (!e) return null;
  if (e.startsWith('#')) return { cp: null, mate: Number(e.slice(1)) };
  const v = Number(e.split(',')[0]);
  if (!Number.isFinite(v)) return null;
  return { cp: e.includes(',') ? v : Math.round(v * 100), mate: null };
}

/** Chart point from analysis evaluation (checkmate / stalemate at game end without search). */
function evalPoint(e: GameEval): EvalPoint {
  if (e.src === 'mate') return { cp: e.fen.split(' ')[1] === 'w' ? -10000 : 10000, mate: null };
  if (e.src === 'stalemate') return { cp: 0, mate: null };
  return { cp: e.cp, mate: e.mate };
}

/** chart marker from NAG: ?? 3, ? 2, ?! 1, ! 4, !! 5 */
const GRAPH_MARK: Record<number, number> = { 4: 3, 2: 2, 6: 1, 1: 4, 3: 5 };

/** Practise my mistakes: current ply being played, attempts, and what is shown on the board. */
type Practice = {
  items: number[];
  i: number;
  tries: number;
  /** solved on first try */
  score: number;
  state: 'ask' | 'bad' | 'ok' | 'shown';
  msg: string;
  /** position after the right move (or solution), without modifying the game */
  view: { fen: string; move: number } | null;
};

/** Clock when playing against an engine (ms): the side to move at `node` has its clock running from `since`. */
type Clock = { w: number; b: number; inc: number; since: number; node: GameNode };

/** Οι κινήσεις (SAN) από την αρχική θέση ως τον κόμβο· null όταν η παρτίδα ξεκινά από άλλη θέση (εκεί δεν υπάρχει θεωρία). */
function theoryMoves(n: GameNode): string[] | null {
  const moves: string[] = [];
  let x = n;
  for (; x.parent; x = x.parent) moves.unshift(x.san);
  return x.fen.split(' ').slice(0, 4).join(' ') === START_FEN.split(' ').slice(0, 4).join(' ') ? moves : null;
}

const turnOf = (n: GameNode): 'w' | 'b' => (n.fen.split(' ')[1] === 'b' ? 'b' : 'w');

const remaining = (c: Clock, side: 'w' | 'b') => c[side] - (turnOf(c.node) === side ? Date.now() - c.since : 0);

/** m:ss (tenths under 10s); with `pgn`, h:mm:ss for [%clk]. */
function fmtClock(ms: number, pgn = false): string {
  const s = Math.max(0, ms) / 1000;
  const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  if (pgn) return `${Math.floor(s / 3600)}:${mmss(s % 3600).padStart(5, '0')}`;
  return s < 10 ? s.toFixed(1) : mmss(s);
}

export function BoardWindow({
  tab,
  active,
  shareLeaveSignal,
  onShareExit,
  onShareEnded,
}: {
  tab: GameTab;
  active: boolean;
  shareLeaveSignal?: number;
  onShareExit?: () => void;
  onShareEnded?: () => void;
}) {
  const ctrl = controllerFor(tab.id, () => {
    if (tab.pgn) {
      const c = GameController.fromPgn(tab.pgn).ctrl;
      if (tab.dirty) c.dirty = true;
      // open at a mainline ply (e.g. a Tactics puzzle)
      if (tab.ply) {
        let n = c.node;
        for (let i = 0; i < tab.ply && n.children.length; i++) n = n.children[0];
        c.goTo(n);
      }
      return c;
    }
    const c = new GameController();
    if (tab.fen) c.newGame(tab.fen);
    return c;
  });
  useController(ctrl);
  useMoveSounds(ctrl);
  /** Watch Live: moves arrive from Lichess onto the mainline */
  const live = useLive(tab.live, ctrl);
  const settings = useApp((s) => s.settings);
  const updateTab = useApp((s) => s.updateTab);
  const openTab = useApp((s) => s.openTab);
  const toast = useApp((s) => s.toast);
  const eco = useEcoBook();

  const [source, setSource] = useState(tab.source);
  /** database owning this game (new game created inside a database): saves there without prompting */
  const [targetDb, setTargetDb] = useState<string | undefined>(tab.targetDb ?? tab.source?.dbId);
  // when PGN is provided (e.g. reopening with unsaved edits), do not reload the game from the database
  const [loaded, setLoaded] = useState(!tab.source || Boolean(tab.pgn));
  // numbering for new games ("New game 1, 2, ...")
  const [gameNo, setGameNo] = useState<number | null>(null);
  const takeGameNumber = () => {
    api
      .post<{ n: number }>('/api/game-number', {})
      .then((r) => setGameNo(r.n))
      .catch(() => {});
  };
  useEffect(() => {
    if (!tab.source && !tab.pgn) takeGameNumber();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [orientation, setOrientation] = useState<'white' | 'black'>(tab.orientation ?? 'white');
  // κάτω καρτέλα: αρχικά «Σημειογραφία»: τίποτα δεν τρέχει και η
  // σημειογραφία πιάνει όλο το ύψος· η μηχανή και η αναφορά ανοίγουν όταν τις διαλέξεις
  type Pane = 'engine' | 'tree' | 'review' | 'symbols' | 'theory';
  const [panes, setPanes] = useState<Record<Pane, boolean>>({ engine: Boolean(tab.engine), tree: false, review: false, symbols: false, theory: false });
  /** ποιες μηχανές τρέχουν (για να μένει σταθερή η μπάρα αξιολόγησης όσο περιμένει νέα θέση) */
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const lastEval = useRef<PvLine | null>(null);
  const [engines, setEngines] = useState<string[]>([`${tab.id}-e1`]);
  const [hints, setHints] = useState<Record<string, PvLine[]>>({});
  const [treeDb, setTreeDb] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'comment'; node: GameNode; before: boolean } | { kind: 'header'; thenSave?: boolean } | { kind: 'setup'; fen?: string; pdf?: boolean } | { kind: 'save' } | { kind: 'play' } | { kind: 'repertoire' } | { kind: 'report' } | { kind: 'novelty' }>(
    tab.setup ? { kind: 'setup', fen: tab.fen, pdf: true } : null,
  );
  // training: upcoming moves are hidden; guess on the board or step forward with →
  const [training, setTraining] = useState<{ tries: number; message: string } | null>(null);
  const [play, setPlay] = useState<(PlaySettings & { thinking: boolean }) | null>(null);
  /** live shared analysis (via link) */
  const [share, setShare] = useState<ShareStart | null>(tab.share ?? null);
  /** embedded YouTube player (in the right column during normal analysis, or in place of the camera in Shared analysis) */
  const [videoOpen, setVideoOpen] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  /** PDF book in a column left of the board (mutually exclusive with video: opening one closes the other) */
  const [pdfOpen, setPdfOpen] = useState(Boolean(tab.pdf));
  /** live game from the host (when joined as a guest in shared analysis over Watch Live) */
  const [remoteLive, setRemoteLive] = useState<ShareLiveInfo | null>(null);
  const [shareEmote, setShareEmote] = useState<ShareEmote | null>(null);
  const [shareHideMoves, setShareHideMoves] = useState(false);
  const shareEmoteSendRef = useRef<((id: OwlEmoteId) => void) | null>(null);
  const [shareEmoteReady, setShareEmoteReady] = useState(false);
  const onShareEmoteReady = useCallback((fn: ((id: OwlEmoteId) => void) | null) => {
    shareEmoteSendRef.current = fn;
    setShareEmoteReady(Boolean(fn));
  }, []);
  const liveState: LiveState | null =
    live.state ??
    (remoteLive
      ? { status: remoteLive.status, clocks: remoteLive.w !== null || remoteLive.b !== null ? { w: remoteLive.w, b: remoteLive.b, turn: remoteLive.turn } : null, at: remoteLive.at, plies: remoteLive.plies }
      : null);
  const remoteTicking = !live.state && remoteLive?.status === 'live' && (remoteLive.w !== null || remoteLive.b !== null);
  useEffect(() => {
    if (!remoteTicking) return;
    const t = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [remoteTicking]);
  // "Shared analysis with..." from Friends: start shared analysis on this game
  const shareReq = useSocial((s) => s.shareTab === tab.id);
  useEffect(() => {
    if (!shareReq) return;
    useSocial.setState({ shareTab: null });
    if (share) return;
    setPlay(null);
    setTraining(null);
    setShare('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareReq]);
  const [clock, setClock] = useState<Clock | null>(null);
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const playRef = useRef(play);
  playRef.current = play;
  const notationRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const navGoalX = useRef<{ node: GameNode; x: number } | null>(null);
  const [, setTick] = useState(0);
  const ui = (settings?.ui ?? {}) as Record<string, unknown>;
  const style: NotationStyle = (ui.notation as NotationStyle) ?? 'figurine';
  // ---------------------------------------------------------------------
  // full analysis: job state lives here (keeps running with the panel closed); shows Ruru's summary card when done
  const [ruru, setRuru] = useState(false);
  const [practice, setPractice] = useState<Practice | null>(null);
  /** analysis panel view: "Summary" on completion, "Coach" on every navigation (except via the counters) */
  const [rvView, setRvView] = useState<'coach' | 'summary'>('coach');
  const holdView = useRef(false);
  const fa = useFullAnalysis(ctrl, () => {
    setPanes((p) => (p.review ? p : { ...p, review: true }));
    setRvView('summary');
    if (ui.ruruCard !== false) setRuru(true);
  });
  const mainNodes = useMemo(() => [ctrl.game.root, ...ctrl.game.mainline()], [ctrl, ctrl.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const currentKey = useMemo(() => gameKey(ctrl), [ctrl, ctrl.version]); // eslint-disable-line react-hooks/exhaustive-deps
  /** analysis result, valid only if the mainline has not changed since */
  const rv = fa.result && fa.result.key === currentKey ? fa.result : null;
  const graphOn = ui.evalGraph !== false;
  const toggleGraph = () => void useApp.getState().saveUi({ evalGraph: !graphOn }).catch(reportError);
  const headerOn = ui.gameHeader !== false;
  const toggleHeader = () => void useApp.getState().saveUi({ gameHeader: !headerOn }).catch(reportError);
  /** "Reference" database: the one chosen here by the user, otherwise the reference database from settings */
  const refDb = treeDb ?? ((ui.referenceDb as string | undefined) || null);
  // Engine / Reference / Symbols: toggles, can be open together (engine always first)
  const togglePane = (p: Pane) => {
    setPanes((o) => ({ ...o, [p]: !o[p] }));
    if (p === 'engine' && panes.engine) {
      setHints({});
      setRunning({});
    }
  };
  // ---------------------------------------------------------------------
  // layout ("View") and splitter-dragged sizes
  type Layout = { mode: 'full' | 'columns' | 'below' | 'moves' | 'board'; leftW?: number; bottomH?: number; sideW?: number; shareW?: number; pdfW?: number; boardH?: number };
  const [layout, setLayout] = useState<Layout>(() => ({ mode: 'full', ...((ui.boardLayout as Layout | undefined) ?? {}) }));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  // recompute on every window resize
  const [, setWinTick] = useState(0);
  useEffect(() => {
    const f = () => setWinTick((t) => t + 1);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  const win = { w: window.innerWidth, h: window.innerHeight };
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const pdfStack = pdfOpen && layout.mode === 'below' && !share;
  const belowMoves = layout.mode === 'below' && !pdfStack;
  // live: room for the player bars above and below the board
  const maxBoard = Math.max(280, win.h - 110 - (liveState ? 76 : 0));
  const maxBoardBelow = Math.max(240, win.h - 300 - (liveState ? 76 : 0));
  // shared analysis or video in a wide window: panel (link, members, chat or YouTube) in a third right column (CSS: .bw-right.share-col);
  // width is draggable (wider video/chat/camera shrinks the board) and persisted in boardLayout
  const shareMax = Math.max(300, win.w - 720); // board >= 280, moves >= 440
  const shareW = !pdfStack && (share || videoOpen) && layout.mode !== 'board' && win.w >= 1200 ? clamp(layout.shareW ?? (win.w >= 1600 ? 440 : 380), 300, shareMax) : 0;
  // with PDF open: the right column reserves space for all toolbar buttons (icon-only, ~490 px)
  const rightMin = shareW ? 440 + shareW : pdfOpen ? 520 : 330; // moves (+ panel)
  // PDF on the left (below 900 px everything stacks vertically via CSS); in pdfStack the book can take 50%-65%+
  const pdfMax = pdfStack ? Math.max(300, win.w - 380) : Math.max(300, win.w - (layout.mode === 'board' ? 24 : rightMin) - 286);
  const pdfW = pdfOpen && win.w > 900 ? clamp(layout.pdfW ?? Math.round(win.w * (pdfStack ? 0.52 : 0.3)), 300, pdfMax) : 0;
  const pdfSpace = pdfW ? pdfW + 6 : 0;
  const stackW = Math.max(360, win.w - pdfSpace);
  const stackBoardMax = Math.max(220, Math.min(stackW - 24, Math.max(240, win.h - (headerOn ? 300 : 235))));
  const stackBoardW = clamp(
    layout.boardH ?? Math.min(stackW - 28, Math.round((win.h - (headerOn ? 210 : 145)) * (headerOn ? 0.54 : 0.62))),
    220,
    stackBoardMax,
  );
  const leftMin = belowMoves ? 240 : 280;
  const leftMax = Math.max(leftMin, Math.min(belowMoves ? maxBoardBelow : maxBoard, win.w - rightMin - pdfSpace));
  const leftDefault = belowMoves
    ? Math.min(maxBoardBelow, win.w * 0.5, win.w - rightMin - pdfSpace)
    : Math.min(win.h - 170, win.w * 0.56, win.w - rightMin - pdfSpace);
  const leftWidth =
    layout.mode === 'board'
      ? Math.min(win.w - 24 - pdfSpace, maxBoard)
      : clamp(layout.leftW ?? leftDefault, leftMin, leftMax);
  const restCount = (panes.tree ? 1 : 0) + (panes.review ? 1 : 0) + (panes.symbols ? 1 : 0) + (panes.theory ? 1 : 0);
  const defaultBottomRatio = pdfStack ? 0.22 : restCount > 1 ? 0.46 : 0.32;
  const bottomHeight = clamp(layout.bottomH ?? Math.round((win.h - 200) * defaultBottomRatio), 110, Math.max(110, win.h - 300));
  const extraW = shareW + pdfSpace;
  const twoCols = layout.mode === 'columns' && win.w - leftWidth - extraW >= 620;
  const sideWidth = clamp(layout.sideW ?? Math.max(380, win.w - leftWidth - extraW - 390), 240, Math.max(240, win.w - leftWidth - 260 - extraW));
  const saveLayout = (l: Layout) => void useApp.getState().saveUi({ boardLayout: l }).catch(() => {});
  const setMode = (mode: Layout['mode']) => {
    const l = { ...layoutRef.current, mode };
    setLayout(l);
    saveLayout(l);
  };
  const drag = (kind: 'left' | 'bottom' | 'side' | 'share' | 'pdf' | 'boardH') => (e: React.PointerEvent) => {
    e.preventDefault();
    const isY = kind === 'bottom' || kind === 'boardH';
    const start = isY ? e.clientY : e.clientX;
    const orig = kind === 'left' ? leftWidth : kind === 'bottom' ? Math.round(panelRef.current?.getBoundingClientRect().height ?? bottomHeight) : kind === 'boardH' ? stackBoardW : kind === 'share' ? shareW : kind === 'pdf' ? pdfW : sideWidth;
    const el = e.currentTarget as HTMLElement;
    el.classList.add('active');
    const move = (ev: PointerEvent) => {
      const d = (isY ? ev.clientY : ev.clientX) - start;
      setLayout((l) =>
        kind === 'left'
          ? { ...l, leftW: orig + d }
          : kind === 'bottom'
            ? { ...l, bottomH: orig + d }
            : kind === 'boardH'
              ? { ...l, boardH: clamp(orig + d, 220, stackBoardMax) }
              : kind === 'share'
                ? { ...l, shareW: clamp(orig - d, 300, shareMax) }
                : kind === 'pdf'
                  ? { ...l, pdfW: clamp(orig + d, 300, pdfMax) }
                  : { ...l, sideW: orig - d },
      );
    };
    const up = () => {
      el.classList.remove('active');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      saveLayout(layoutRef.current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // video and PDF cannot be open together (would squeeze the board): opening one closes the other
  const toggleVideo = () => {
    if (!videoOpen && layoutRef.current.mode === 'board') setMode('full');
    if (!videoOpen) setPdfOpen(false);
    setVideoOpen((o) => !o);
  };
  const togglePdf = () => {
    if (!pdfOpen) setVideoOpen(false);
    setPdfOpen((o) => !o);
  };
  const viewMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const item = (mode: Layout['mode'], label: string): MenuItem => ({ label, checked: layout.mode === mode, onClick: () => setMode(mode) });
    const ensurePanelMode = () => {
      if (layoutRef.current.mode === 'board' || layoutRef.current.mode === 'moves') setMode('full');
    };
    setMenu({
      x: Math.max(8, r.right - 270),
      y: r.bottom + 4,
      items: [
        item('full', L('Κινήσεις και καρτέλες σε μία στήλη', 'Moves and panels in one column')),
        item('columns', L('Κινήσεις και καρτέλες σε δύο στήλες', 'Moves and panels in two columns')),
        item('below', L('Κινήσεις κάτω από τη σκακιέρα', 'Moves below the board')),
        item('moves', L('Σκακιέρα και κινήσεις', 'Board and moves')),
        item('board', L('Μόνο σκακιέρα', 'Board only')),
        { separator: true, label: '' },
        {
          label: L('Βίντεο (YouTube / Twitch / Kick)', 'Video (YouTube / Twitch / Kick)'),
          checked: videoOpen,
          onClick: toggleVideo,
        },
        {
          label: L('Βιβλίο PDF δίπλα στη σκακιέρα', 'PDF book next to the board'),
          checked: pdfOpen,
          onClick: togglePdf,
        },
        {
          label: L('Κοινή ανάλυση', 'Shared analysis'),
          checked: Boolean(share),
          disabled: Boolean(share),
          onClick: () => {
            if (layoutRef.current.mode === 'board') setMode('full');
            setPlay(null);
            setTraining(null);
            setShare('new');
          },
        },
        {
          label: L('Μηχανή', 'Engine'),
          checked: panes.engine && layout.mode !== 'board' && layout.mode !== 'moves',
          onClick: () => {
            if (!panes.engine) ensurePanelMode();
            togglePane('engine');
          },
        },
        {
          label: L('Αναφορά', 'Reference'),
          checked: panes.tree && layout.mode !== 'board' && layout.mode !== 'moves',
          onClick: () => {
            if (!panes.tree) ensurePanelMode();
            togglePane('tree');
          },
        },
        {
          label: L('Πλήρης ανάλυση', 'Full analysis'),
          checked: panes.review && layout.mode !== 'board' && layout.mode !== 'moves',
          onClick: () => {
            if (!panes.review) ensurePanelMode();
            togglePane('review');
          },
        },
        {
          label: L('Σύμβολα & γραφικά', 'Symbols & graphics'),
          checked: panes.symbols && layout.mode !== 'board' && layout.mode !== 'moves',
          onClick: () => {
            if (!panes.symbols) ensurePanelMode();
            togglePane('symbols');
          },
        },
        {
          label: L('Θεωρία', 'Theory'),
          checked: panes.theory && layout.mode !== 'board' && layout.mode !== 'moves',
          onClick: () => {
            if (!panes.theory) ensurePanelMode();
            togglePane('theory');
          },
        },
        { separator: true, label: '' },
        {
          label: L('Βέλη μηχανής στη σκακιέρα', 'Engine arrows on board'),
          checked: showArrows,
          onClick: toggleArrows,
        },
        {
          label: L('Σήματα στη σκακιέρα', 'Badges on the board'),
          checked: badgesOn,
          onClick: toggleBadges,
        },
        {
          label: L('Βέλη ανάλυσης', 'Analysis arrows'),
          checked: reviewArrowsOn,
          onClick: toggleReviewArrows,
        },
        {
          label: L('Κεφαλίδα παρτίδας (παίκτες & άνοιγμα)', 'Game header (players & opening)'),
          checked: headerOn,
          onClick: toggleHeader,
        },
        {
          label: L('Γράφημα αξιολόγησης', 'Evaluation graph'),
          checked: graphOn,
          onClick: toggleGraph,
        },
        {
          label: L('Παίκτες και ρολόγια δίπλα στη σκακιέρα', 'Players and clocks by the board'),
          checked: barsOn,
          onClick: toggleBars,
        },
        {
          label: L('Χρόνοι στην παρτιτούρα ([%clk])', 'Clock times in the notation ([%clk])'),
          checked: clocksOn,
          onClick: toggleClocks,
        },
        {
          label: L('Αξιολογήσεις στην παρτιτούρα ([%eval])', 'Evaluations in the notation ([%eval])'),
          checked: evalsOn,
          onClick: toggleEvals,
        },
        {
          label: L('Επαναφορά μεγεθών', 'Reset sizes'),
          onClick: () => {
            const l: Layout = { mode: layoutRef.current.mode };
            setLayout(l);
            saveLayout(l);
          },
        },
      ],
    });
  };

  // clocks / evaluations inline in the move list (display only; underlying data is kept)
  const clocksOn = ui.showClocks !== false;
  const evalsOn = ui.showEvals !== false;
  /** οι κινήσεις σε πίνακα (κίνηση, σύμβολο, ακρίβεια, αξιολόγηση, χρόνος) αντί για παρτιτούρα */
  const movesTableOn = ui.movesTable === true;
  const toggleClocks = () => void useApp.getState().saveUi({ showClocks: !clocksOn }).catch(reportError);
  const toggleEvals = () => void useApp.getState().saveUi({ showEvals: !evalsOn }).catch(reportError);
  const hasTag = (k: 'clock' | 'evalText'): boolean => {
    const walk = (n: GameNode): boolean => Boolean(n[k]) || n.children.some(walk);
    return walk(ctrl.game.root);
  };
  const hasClocks = hasTag('clock');
  // παίκτες και ρολόγια πάνω / κάτω από τη σκακιέρα και εκτός live (όπως στο Chess.com)
  const barsOn = ui.playerBars !== false;
  const toggleBars = () => void useApp.getState().saveUi({ playerBars: !barsOn }).catch(reportError);

  // engine arrows on the board: only if requested by the user
  const showArrows = ui.engineArrows === true;
  const toggleArrows = () => void useApp.getState().saveUi({ engineArrows: !showArrows }).catch(reportError);
  // move badges (analysis classification or NAG) and full-analysis arrows on the board
  const badgesOn = ui.reviewBadges !== false;
  const toggleBadges = () => void useApp.getState().saveUi({ reviewBadges: !badgesOn }).catch(reportError);
  const reviewArrowsOn = ui.reviewArrows !== false;
  const toggleReviewArrows = () => void useApp.getState().saveUi({ reviewArrows: !reviewArrowsOn }).catch(reportError);

  // load game from database
  useEffect(() => {
    if (loaded || !source) return;
    api
      .get<{ pgn: string }>(`/api/db/${source.dbId}/game/${source.gameId}`)
      .then((r) => {
        const err = ctrl.loadPgn(r.pgn);
        if (err) toast(err, 'error');
        // "Continue studying": jump to the mainline move where the user left off
        if (tab.ply) {
          let n = ctrl.game.root;
          for (let i = 0; i < tab.ply && n.children.length; i++) n = n.children[0];
          ctrl.goTo(n);
        } else startExercise();
        setLoaded(true);
      })
      .catch(reportError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, source, ctrl, toast]);


  const h = ctrl.game.headers;
  const title = useMemo(() => {
    const w = h.White && h.White !== '?' ? h.White.split(',')[0] : '';
    const b = h.Black && h.Black !== '?' ? h.Black.split(',')[0] : '';
    if (w || b) return `${w || '?'} – ${b || '?'}`;
    // no players: use event name (e.g. "Tactics #005gP"), otherwise "New game"
    if (h.Event && h.Event !== '?') return h.Event;
    return gameNo ? L(`Νέα παρτίδα ${gameNo}`, `New game ${gameNo}`) : L('Νέα παρτίδα', 'New game');
  }, [h.White, h.Black, h.Event, gameNo]);
  useEffect(() => {
    updateTab(tab.id, { title: (ctrl.dirty ? '• ' : '') + title, source, targetDb } as Partial<GameTab>);
  }, [title, ctrl.dirty, source, targetDb, tab.id, updateTab]);

  // "Continue studying" in Databases: the database game and the mainline move where the user left off.
  // Written when the tab becomes active and when leaving it (not on every move).
  const study = useRef<StudyRecord | null>(null);
  if (source && loaded) {
    let n: GameNode = ctrl.node;
    while (!n.isMainline() && n.parent) n = n.parent;
    study.current = { dbId: source.dbId, gameId: source.gameId, title, event: h.Event && h.Event !== '?' ? h.Event : '', ply: n.ply };
  } else study.current = null;
  useEffect(() => {
    if (!active || !study.current) return;
    rememberStudy(study.current);
    return () => {
      if (study.current) rememberStudy(study.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, source?.dbId, source?.gameId, loaded]);

  const node = ctrl.node;
  const fen = node.fen;
  useEffect(() => {
    if (holdView.current) holdView.current = false;
    else setRvView('coach');
  }, [node]);
  /** color of each move from analysis (while the move still carries its analysis symbol): including missed win */
  const marks = useMemo(() => {
    if (!rv) return null;
    const out = new Map<number, MoveMark>();
    const CLS: Partial<Record<string, MoveMark>> = { brilliant: 'brilliant', great: 'only', inaccuracy: 'dubious', mistake: 'mistake', blunder: 'blunder', missed: 'missed' };
    for (const m of rv.review.moves) {
      const n = mainNodes[m.ply];
      const k = m.cls ? CLS[m.cls] : undefined;
      if (n && k && m.nag && n.nags.includes(m.nag)) out.set(n.id, k);
    }
    return out;
  }, [rv, mainNodes]);
  const pos = useMemo(() => Position.fromFen(fen), [fen]);
  const opening = useMemo(() => openingAt(eco, ctrl, node), [eco, ctrl, node]);

  // ---------------------------------------------------------------------
  // moves

  const playMove = useCallback(
    (from: number, to: number, promo: number) => {
      const m = pos.findMove(from, to, promo);
      if (!m) return;
      if (practice) {
        checkPractice(m);
        return;
      }
      if (training) {
        // like notation, except upcoming moves are hidden: the played move must match one of those
        // present here (mainline or a variation); no new move is added
        const expected = node.children[0];
        if (!expected) {
          // exercise without a recorded solution: the engine judges the move
          void checkExercise(node.fen, m);
          return;
        }
        const known = node.children.find((c) => c.move === m);
        if (known) {
          ctrl.goTo(known);
          setTraining({ tries: 0, message: known === expected ? L('Σωστά!', 'Correct!') : L(`Βαριάντα της ανάλυσης: ${known.san}`, `A line of the analysis: ${known.san}`) });
        } else if (training.tries + 1 >= 3) {
          ctrl.goTo(expected);
          setTraining({ tries: 0, message: L(`Η κίνηση ήταν ${expected.san}`, `The move was ${expected.san}`) });
        } else setTraining((t) => t && { ...t, tries: t.tries + 1, message: L('Όχι αυτή — δοκίμασε ξανά ή πάτα →', 'Not that one — try again or press →') });
        return;
      }
      ctrl.play(m);
    },
    [pos, ctrl, training, node, practice, rv], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /**
   * Book exercise (header "Exercise"): opens in training mode, from the side to move's perspective, with the
   * solution hidden; "End training" reveals it.
   */
  const startExercise = () => {
    const g = ctrl.game;
    if (!g.headers.Exercise) return;
    ctrl.goTo(g.root);
    setPlay(null);
    setOrientation(Position.fromFen(g.root.fen).turn === 0 ? 'white' : 'black');
    setTraining({ tries: 0, message: L('Άσκηση: βρες την καλύτερη συνέχεια', 'Exercise: find the best continuation') });
  };

  /** Checks the user's move with the engine (for exercise positions). */
  const checkExercise = async (fenBefore: string, move: number) => {
    const before = Position.fromFen(fenBefore);
    const userSan = before.san(move);
    const userUci = before.moveToUci(move);
    before.makeMove(move);
    const fenAfter = before.fen();
    before.unmakeMove();
    const sign = before.turn === 0 ? 1 : -1;
    const score = (l: { cp: number | null; mate: number | null } | null) => (l?.mate != null ? (l.mate > 0 ? 10000 - l.mate : -10000 - l.mate) : (l?.cp ?? 0));
    setTraining((t) => t && { ...t, message: L(`${userSan}: η μηχανή ελέγχει…`, `${userSan}: engine is checking…`) });
    try {
      const best = await api.post<{ bestmove?: string; line: { cp: number | null; mate: number | null } | null }>('/api/engine/move', { fen: fenBefore, movetime: 1500 });
      const after = await api.post<{ line: { cp: number | null; mate: number | null } | null }>('/api/engine/move', { fen: fenAfter, movetime: 1000 });
      const bestMove = best.bestmove ? before.parseUci(best.bestmove) : 0;
      const bestSan = bestMove ? before.san(bestMove) : '?';
      const loss = sign * score(best.line) - sign * score(after.line);
      ctrl.play(move);
      setTraining((t) => {
        if (!t) return t;
        if (userUci === best.bestmove || loss <= 30) return { tries: 0, message: L(`${userSan} — εξαιρετικά!`, `${userSan} — excellent!`) };
        if (loss <= 100) return { tries: 0, message: L(`${userSan} — καλή, αλλά καλύτερη είναι ${bestSan}`, `${userSan} — good, but ${bestSan} is better`) };
        return { tries: 0, message: L(`${userSan} — όχι· η καλύτερη ήταν ${bestSan}`, `${userSan} — no; the best was ${bestSan}`) };
      });
    } catch (e) {
      reportError(e);
    }
  };

  const playUciLine = useCallback(
    (ucis: string[]) => {
      const p = Position.fromFen(ctrl.node.fen);
      const moves: number[] = [];
      for (const u of ucis) {
        const m = p.parseUci(u);
        if (!m) break;
        moves.push(m);
        p.makeMove(m);
      }
      if (!moves.length) return;
      if (moves.length === 1) ctrl.play(moves[0]);
      else ctrl.goTo(ctrl.addLine(ctrl.node, moves));
    },
    [ctrl],
  );

  /** Μια γραμμή SAN από την τρέχουσα θέση (από την καρτέλα «Θεωρία → Γραμμές»). */
  const playSanLine = (sans: string[]) => {
    const p = Position.fromFen(ctrl.node.fen);
    const moves: number[] = [];
    for (const s of sans) {
      const m = p.parseSan(s);
      if (!m) break;
      moves.push(m);
      p.makeMove(m);
    }
    if (moves.length) ctrl.goTo(ctrl.addLine(ctrl.node, moves));
  };

  // ---------------------------------------------------------------------
  // practise my mistakes: from the position before each mistake the user finds the move; the game is not modified
  const myAcc = useSocial((s) => s.myAcc);
  /** "me": the side analyzed alone, or the player matching one of my connected account names */
  const mySide = (r: GameReview): 'white' | 'black' | null => {
    if (r.sides !== 'both') return r.sides;
    // στο «Οι παρτίδες μου» πολλοί λογαριασμοί ανά site, χωρισμένοι με κόμμα
    const mine = [myAcc?.lichess, myAcc?.chesscom, settings?.myGames?.lichess, settings?.myGames?.chesscom].flatMap((x) => (x ?? '').split(',')).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const w = (ctrl.game.headers.White ?? '').trim().toLowerCase();
    const b = (ctrl.game.headers.Black ?? '').trim().toLowerCase();
    if (w && mine.includes(w)) return 'white';
    if (b && mine.includes(b)) return 'black';
    return null;
  };
  const me = rv ? mySide(rv.review) : null;
  const practiceList = rv ? practiceItems(rv.review, me) : [];
  const practiceMove = practice && rv ? rv.review.moves[practice.items[practice.i] - 1] : null;
  const practiceNode = practiceMove ? mainNodes[practiceMove.ply - 1] : null;
  // exit mistake practice when the user navigates elsewhere or the game changes
  useEffect(() => {
    if (practice && (!practiceNode || node !== practiceNode)) setPractice(null);
  }, [node, practiceNode]); // eslint-disable-line react-hooks/exhaustive-deps

  const goPractice = (items: number[], i: number, score: number) => {
    const m = rv?.review.moves[items[i] - 1];
    const n = m && mainNodes[m.ply - 1];
    if (!m || !n) return setPractice(null);
    setOrientation(m.white ? 'white' : 'black');
    setPractice({
      items,
      i,
      tries: 0,
      score,
      state: 'ask',
      view: null,
      msg: L(`${i + 1}/${items.length} · Στην παρτίδα: ${moveText(m, style)} — βρες καλύτερη κίνηση`, `${i + 1}/${items.length} · In the game: ${moveText(m, style)} — find a better move`),
    });
    ctrl.goTo(n);
  };
  const startPractice = () => {
    if (!practiceList.length) return;
    setTraining(null);
    setPlay(null);
    setRuru(false);
    goPractice(
      practiceList.map((m) => m.ply),
      0,
      0,
    );
  };
  const nextPractice = () => {
    if (!practice) return;
    if (practice.i + 1 < practice.items.length) return goPractice(practice.items, practice.i + 1, practice.score);
    toast(L(`Εξάσκηση: ${practice.score} / ${practice.items.length} με την πρώτη προσπάθεια`, `Practice: ${practice.score} / ${practice.items.length} on the first try`), 'ok');
    setPractice(null);
  };
  const showSolution = () => {
    if (!practice || !practiceMove?.best || !practiceNode) return;
    const p = Position.fromFen(practiceNode.fen);
    const bm = p.parseUci(practiceMove.best.uci[0]);
    if (!bm) return;
    const san = displaySan(p.san(bm), style);
    p.makeMove(bm);
    const why = practiceMove.reason ? ` · ${language() === 'el' ? practiceMove.reason.el : practiceMove.reason.en}` : '';
    setPractice({ ...practice, state: 'shown', view: { fen: p.fen(), move: bm }, msg: L(`Η καλύτερη ήταν ${san}${why}`, `The best was ${san}${why}`) });
  };
  /** Correct: the 1st engine line, or the 2nd if it loses less than 0.1 in win probability (not an inaccuracy). */
  const checkPractice = (m: number) => {
    if (!practice || !rv || !practiceMove?.best || !practiceNode || practice.state === 'ok' || practice.state === 'shown') return;
    const p = Position.fromFen(practiceNode.fen);
    const u = p.moveToUci(m);
    const san = displaySan(p.san(m), style);
    const ev = rv.evals[practiceMove.ply - 1];
    const sec = ev?.second;
    const pov = practiceMove.white ? 1 : -1;
    const best = practiceMove.best.uci[0];
    const okBest = u === best;
    const okSecond = !okBest && u !== practiceMove.uci && Boolean(ev && sec && sec.uci[0] === u && pov * (winningChances(ev.cp, ev.mate) - winningChances(sec.cp, sec.mate)) < 0.1);
    if (okBest || okSecond) {
      p.makeMove(m);
      const bestSan = displaySan(practiceMove.best.san[0] ?? '', style);
      setPractice({
        ...practice,
        state: 'ok',
        score: practice.score + (practice.tries === 0 ? 1 : 0),
        view: { fen: p.fen(), move: m },
        msg: okBest ? L(`${san} — σωστά, η καλύτερη κίνηση!`, `${san} — correct, the best move!`) : L(`${san} — σωστά, κι αυτή κρατά τη θέση (η καλύτερη: ${bestSan})`, `${san} — correct, this one holds too (the best: ${bestSan})`),
      });
      return;
    }
    const tries = practice.tries + 1;
    if (tries >= 3) {
      const b = Position.fromFen(practiceNode.fen);
      const bm = b.parseUci(best);
      if (bm) {
        const bestSan = displaySan(b.san(bm), style);
        b.makeMove(bm);
        setPractice({ ...practice, tries, state: 'shown', view: { fen: b.fen(), move: bm }, msg: L(`${san} — όχι. Η καλύτερη ήταν ${bestSan}`, `${san} — no. The best was ${bestSan}`) });
        return;
      }
    }
    setPractice({
      ...practice,
      tries,
      state: 'bad',
      msg:
        u === practiceMove.uci
          ? L(`${san} παίχτηκε στην παρτίδα — βρες καλύτερη (${3 - tries} ακόμη)`, `${san} was played in the game — find a better one (${3 - tries} left)`)
          : L(`${san} — όχι αυτή, δοκίμασε ξανά (${3 - tries} ακόμη)`, `${san} — not that one, try again (${3 - tries} left)`),
    });
  };

  // engine opponent
  useEffect(() => {
    if (!play || play.thinking) return;
    const engineTurn = (pos.turn === 0 ? 'white' : 'black') !== play.color;
    if (!engineTurn || pos.status() !== 'ongoing') return;
    setPlay({ ...play, thinking: true });
    // with clock: simple time management from the engine's remaining time
    const c = clockRef.current;
    const left = c ? c[pos.turn === 0 ? 'w' : 'b'] : 0;
    const movetime = c ? Math.round(Math.max(100, Math.min(left * 0.3, left / 25 + c.inc * 0.8))) : play.movetime;
    api
      .post<{ bestmove?: string }>('/api/engine/move', { fen, movetime, skill: play.level })
      .then((r) => {
        const m = r.bestmove ? Position.fromFen(fen).parseUci(r.bestmove) : 0;
        // not if the game ended in the meantime (e.g. flagged)
        if (m && ctrl.node.fen === fen && playRef.current) ctrl.play(m, { replaceMainline: true });
      })
      .catch(reportError)
      .finally(() => setPlay((p) => p && { ...p, thinking: false }));
  }, [play, pos, fen, ctrl]);

  // clock: on each move, stop the mover's clock (+ increment) and write [%clk]
  useEffect(() => {
    if (!play || !clock || node === clock.node) return;
    // only moves after the clock position, not navigating backward
    let p = node.parent;
    while (p && p !== clock.node) p = p.parent;
    if (!p) return;
    const side = turnOf(clock.node);
    const left = clock[side] - (Date.now() - clock.since) + clock.inc;
    node.clock = fmtClock(left, true);
    setClock({ ...clock, [side]: left, since: Date.now(), node });
  }, [node, play, clock]);

  // clock: display refresh and flag fall
  useEffect(() => {
    if (!play || !clock) return;
    const t = setInterval(() => {
      const side = turnOf(clock.node);
      if (remaining(clock, side) > 0) return setTick((x) => x + 1);
      toast(side === 'w' ? L('Έπεσε η σημαία των λευκών — κερδίζουν τα μαύρα', 'White’s flag fell — Black wins') : L('Έπεσε η σημαία των μαύρων — κερδίζουν τα λευκά', 'Black’s flag fell — White wins'), 'ok');
      ctrl.setHeaders({ ...ctrl.game.headers, Result: side === 'w' ? '0-1' : '1-0' });
      setPlay(null);
    }, 200);
    return () => clearInterval(t);
  }, [play, clock, ctrl, toast]);

  useEffect(() => {
    if (!play) return;
    const st = pos.status();
    if (st !== 'ongoing') {
      const msg = st === 'checkmate' ? L('Ματ!', 'Checkmate!') : st === 'stalemate' ? L('Πατ — ισοπαλία', 'Stalemate — draw') : L('Ισοπαλία', 'Draw');
      toast(msg, 'ok');
      const result = st === 'checkmate' ? (pos.turn === 0 ? '0-1' : '1-0') : '1/2-1/2';
      ctrl.setHeaders({ ...ctrl.game.headers, Result: result });
      setPlay(null);
    }
  }, [pos, play, toast, ctrl]);

  // ---------------------------------------------------------------------
  // actions

  const confirmDiscard = () => !ctrl.dirty || window.confirm(L('Η παρτίδα έχει αλλαγές που δεν αποθηκεύτηκαν. Συνέχεια;', 'The game has unsaved changes. Continue?'));

  // closing with unsaved changes: save prompt (requested by App)
  const closeRequest = useApp((s) => s.closeRequest);
  const closeTab = useApp((s) => s.closeTab);
  const closeAfterSave = useRef(false);
  const closeNow = () => {
    useApp.setState({ closeRequest: null });
    dropController(tab.id);
    closeTab(tab.id);
  };

  /**
   * Save: without prompting when the game belongs to a database (the same game or new in the database where
   * it was created); otherwise prompt "which database?". `thenClose`: closes the window afterward.
   */
  const requestSave = async (thenClose: boolean, askDetails = true) => {
    // first save: "Details" dialog first (players, tournament...), OK continues saving
    if (!source && askDetails) {
      closeAfterSave.current = thenClose;
      setDialog({ kind: 'header', thenSave: true });
      return;
    }
    const db = source?.dbId ?? targetDb;
    if (!db) {
      closeAfterSave.current = thenClose;
      setDialog({ kind: 'save' });
      return;
    }
    try {
      const pgn = ctrl.pgn();
      if (source) await api.put(`/api/db/${source.dbId}/game/${source.gameId}`, { pgn });
      else {
        const r = await api.post<{ ids: number[] }>(`/api/db/${db}/games`, { pgn });
        setSource({ dbId: db, gameId: r.ids[0] });
      }
      ctrl.markSaved();
      toast(L(`Αποθηκεύτηκε στη βάση «${dbName(db)}»`, `Saved to “${dbName(db)}”`), 'ok');
      void useApp.getState().refreshLibrary();
      if (thenClose) closeNow();
    } catch (e) {
      reportError(e);
    }
  };
  const library = useApp((s) => s.library);
  const dbName = (id: string) => library.find((d) => d.id === id)?.name ?? '';

  /** `dirty`: position from a PDF diagram that needs a "Save?" prompt on close even without moves */
  const newGame = (fenStr = START_FEN, dirty = false) => {
    if (!confirmDiscard()) return;
    ctrl.newGame(fenStr, dirty);
    setTargetDb((t) => source?.dbId ?? t);
    setSource(undefined);
    takeGameNumber();
    setTraining(null);
    setPlay(null);
  };

  /**
   * PDF panel "Study database", "Save & New": saves directly to database `dbId` without prompting (updating the
   * existing record if already from there, otherwise creating a new one), setting `event` if missing, then resets to a clean board (new game in the same database).
   */
  const studySave = async (dbId: string, event: string) => {
    try {
      const g = ctrl.game.clone();
      g.headers = withEvent(g.headers, event);
      const pgn = writeGame(g);
      if (source?.dbId === dbId) await api.put(`/api/db/${dbId}/game/${source.gameId}`, { pgn });
      else await api.post(`/api/db/${dbId}/games`, { pgn });
      ctrl.markSaved();
      toast(L(`Αποθηκεύτηκε στη βάση «${dbName(dbId)}»`, `Saved to “${dbName(dbId)}”`), 'ok');
      void useApp.getState().refreshLibrary();
      newGame();
      setTargetDb(dbId);
      return true;
    } catch (e) {
      reportError(e);
      return false;
    }
  };

  /** "Study database", ◀ ▶: load database record `gameId` onto the board (with unsaved changes: prompt first). */
  const studyOpen = async (dbId: string, gameId: number, viewKey: string) => {
    if (!confirmDiscard()) return false;
    try {
      const g = await api.get<{ pgn: string }>(`/api/db/${dbId}/game/${gameId}`);
      const err = ctrl.loadPgn(g.pgn);
      if (err) toast(err, 'error');
      setSource({ dbId, gameId, viewKey });
      setTargetDb(dbId);
      setTraining(null);
      setPlay(null);
      return true;
    } catch (e) {
      reportError(e);
      return false;
    }
  };

  const gotoNeighbor = async (dir: 1 | -1) => {
    if (!source?.viewKey || !confirmDiscard()) return;
    try {
      const r = await api.get<{ prev: number | null; next: number | null }>(`/api/db/${source.dbId}/neighbors?key=${encodeURIComponent(source.viewKey)}&game=${source.gameId}`);
      const id = dir > 0 ? r.next : r.prev;
      if (!id) return;
      const g = await api.get<{ pgn: string }>(`/api/db/${source.dbId}/game/${id}`);
      ctrl.loadPgn(g.pgn);
      setSource({ ...source, gameId: id });
      startExercise();
    } catch (e) {
      reportError(e);
    }
  };

  const copyText = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(L(`Αντιγράφηκε: ${what}`, `Copied: ${what}`), 'ok');
    } catch (e) {
      reportError(e);
    }
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      if (/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(text)) {
        Position.fromFen(text);
        newGame(text);
        return;
      }
      if (!confirmDiscard()) return;
      const err = ctrl.loadPgn(text);
      setSource(undefined);
      if (err) toast(err, 'error');
    } catch (e) {
      reportError(e);
    }
  };

  /** The board as a standalone SVG (with embedded pieces). */
  const diagramSvg = async (): Promise<string | null> => {
    const svgEl = document.querySelector(`[data-board="${tab.id}"] svg.board`) as SVGSVGElement | null;
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '640');
    clone.setAttribute('height', '640');
    const cache = new Map<string, string>();
    for (const img of Array.from(clone.querySelectorAll('image'))) {
      const href = img.getAttribute('href') ?? '';
      if (!cache.has(href)) {
        const txt = await fetch(href).then((r) => r.text());
        cache.set(href, 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(txt))));
      }
      img.setAttribute('href', cache.get(href)!);
    }
    return new XMLSerializer().serializeToString(clone);
  };

  const exportDiagram = async () => {
    const svg = await diagramSvg();
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '')}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const nagName = (g: number) => (NAG_NAMES[g] ? L(NAG_NAMES[g].el, NAG_NAMES[g].en) : `$${g}`);
  /** symbols submenu: "(none)" and one item per symbol, with ✓ on those the move already has */
  const nagItems = (n: GameNode, list: number[], group: number[]): MenuItem[] => [
    { label: L('(κανένα)', '(none)'), checked: !n.nags.some((g) => group.includes(g)), onClick: () => ctrl.setNag(n, 0, group) },
    ...list.map((g) => {
      const on = n.nags.some((h) => sameNag(h, g));
      return { label: nagName(g), symbol: nagSymbol(g), checked: on, onClick: () => ctrl.setNag(n, on ? 0 : g, nagGroup(g)) };
    }),
  ];

  // right-click on a move: symbols, comments, variations
  const moveMenu = (n: GameNode, x: number, y: number) => {
    const deletes: MenuItem[] = [
      { label: L('Βαριάντα', 'Variation'), onClick: () => ctrl.deleteVariation(n), danger: true, disabled: n.isMainline() },
      { label: L('Επόμενες κινήσεις', 'Remaining moves'), onClick: () => ctrl.deleteRemaining(n), danger: true, disabled: !n.children.length, shortcut: 'Del' },
      { label: L('Προηγούμενες κινήσεις', 'Previous moves'), onClick: () => ctrl.deletePrevious(n), danger: true, disabled: n.isRoot },
      {
        label: L('Σχόλιο κίνησης', 'Move comment'),
        onClick: () =>
          ctrl.edit(() => {
            n.preComment = '';
            n.comment = '';
          }),
        danger: true,
        disabled: !n.comment && !n.preComment,
      },
    ];
    const items: MenuItem[] = [
      { label: L('Σχόλιο πριν την κίνηση…', 'Text before move…'), onClick: () => setDialog({ kind: 'comment', node: n, before: true }), disabled: n.isRoot },
      { label: L('Σχόλιο μετά την κίνηση…', 'Text after move…'), onClick: () => setDialog({ kind: 'comment', node: n, before: false }) },
      { label: L('Σύμβολο κίνησης (!, ?, …)', 'Move symbol (!, ?, …)'), submenu: nagItems(n, MENU_NAGS.move, NAG_GROUPS.move), disabled: n.isRoot, shortcut: '!' },
      { label: L('Αξιολόγηση (+−, =, …)', 'Evaluation (+−, =, …)'), submenu: nagItems(n, MENU_NAGS.eval, [...NAG_GROUPS.eval, ...NAG_GROUPS.novelty]), disabled: n.isRoot, shortcut: '=' },
      { label: L('Πρόθεμα (∆, ⌓, …)', 'Prefix (∆, ⌓, …)'), submenu: nagItems(n, MENU_NAGS.prefix, NAG_GROUPS.prefix), disabled: n.isRoot },
      { separator: true, label: '' },
      { label: L('Προώθηση βαριάντας', 'Promote variation'), onClick: () => ctrl.promote(n), disabled: n.isMainline() },
      { label: L('Κάνε την κύρια γραμμή', 'Make main line'), onClick: () => ctrl.makeMainline(n), disabled: n.isMainline() },
      { label: L('Διαγραφή', 'Delete'), submenu: deletes, danger: true, disabled: deletes.every((d) => d.disabled) },
      { separator: true, label: '' },
      { label: L('Προσθήκη στο ρεπερτόριο…', 'Add to repertoire…'), onClick: () => setDialog({ kind: 'repertoire' }), disabled: n.isRoot },
      { label: L('Αντιγραφή FEN θέσης', 'Copy position FEN'), onClick: () => void copyText(n.fen, 'FEN') },
    ];
    setMenu({ x, y, items });
  };

  const moreMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({
      x: r.left,
      y: r.bottom + 4,
      items: [
        { heading: true, label: L('Παρτίδα', 'Game') },
        {
          label: L('Πλήρης ανάλυση / έλεγχος λαθών…', 'Full analysis / blunder check…'),
          onClick: () => {
            if (layoutRef.current.mode === 'board' || layoutRef.current.mode === 'moves') setMode('full');
            setPanes((p) => ({ ...p, review: true }));
          },
        },
        play
          ? { label: L('Τέλος παιχνιδιού με μηχανή', 'Stop engine game'), onClick: () => setPlay(null) }
          : { label: L('Παίξε με μηχανή…', 'Play the engine…'), onClick: () => setDialog({ kind: 'play' }) },
        { label: L('Σχόλιο μετά την κίνηση…', 'Comment after move…'), onClick: () => setDialog({ kind: 'comment', node: ctrl.node, before: false }) },
        { label: L('Σχόλιο παρτίδας…', 'Game comment…'), onClick: () => setDialog({ kind: 'comment', node: ctrl.game.root, before: false }) },
        { label: L('Αντιγραφή PGN', 'Copy PGN'), onClick: () => void copyText(ctrl.pgn(), 'PGN') },
        { label: L('Αντιγραφή FEN', 'Copy FEN'), onClick: () => void copyText(fen, 'FEN') },
        { label: L('Επικόλληση PGN / FEN', 'Paste PGN / FEN'), onClick: () => void paste() },
        { heading: true, label: L('Εξαγωγή', 'Export') },
        { label: L('Εξαγωγή διαγράμματος (SVG)', 'Export diagram (SVG)'), onClick: () => void exportDiagram() },
        { label: L('Εκτύπωση παρτίδας…', 'Print game…'), onClick: () => void diagramSvg().then((svg) => printGame(ctrl.game, style, svg)) },
        { label: L('Εκτύπωση φύλλου σημειογραφίας…', 'Print scoresheet…'), onClick: () => printScoresheet(ctrl.game, style) },
        { heading: true, label: L('Προετοιμασία', 'Preparation') },
        { label: L('Προσθήκη γραμμής στο ρεπερτόριο…', 'Add line to repertoire…'), onClick: () => setDialog({ kind: 'repertoire' }), disabled: ctrl.node.isRoot },
        { label: L('Αναφορά ανοίγματος…', 'Opening report…'), onClick: () => setDialog({ kind: 'report' }) },
        {
          label: L('Εκπαίδευση ανοιγμάτων από εδώ', 'Opening training from here'),
          onClick: () => openTab({ id: newTabId('train'), kind: 'trainer', title: L('Εκπαίδευση', 'Training'), dbId: source?.dbId ?? refDb ?? '', color: pos.turn === 0 ? 'white' : 'black', fen }),
        },
        { label: L('Εύρεση καινοτομίας…', 'Find novelty…'), onClick: () => setDialog({ kind: 'novelty' }), disabled: !ctrl.game.root.children.length },
        {
          label: L('Όμοιες δομές πιονιών', 'Similar pawn structures'),
          disabled: !refDb,
          submenu: PAWN_MODE_LABELS.map(([mode, el, en]) => ({
            label: L(el[0].toUpperCase() + el.slice(1), en[0].toUpperCase() + en.slice(1)),
            onClick: () => {
              const lib = useApp.getState().library.find((d) => d.id === refDb);
              openDbWith(refDb!, lib?.name ?? 'DB', { filter: { pawns: fen, ...(mode === 'exact' ? {} : { pawnsMode: mode }) } });
            },
          })),
        },
        { separator: true, label: '' },
        { label: L('Κενή κίνηση (--)', 'Null move (--)'), onClick: () => ctrl.play(NULL_MOVE), disabled: pos.inCheck() || Boolean(play) },
        {
          label: L('Αφαίρεση', 'Remove'),
          danger: true,
          submenu: [
            { label: L('Βαριαντών', 'Variations'), onClick: () => ctrl.strip({ variations: true }), danger: true },
            { label: L('Σχολίων', 'Comments'), onClick: () => ctrl.strip({ comments: true }), danger: true },
            { label: L('Συμβόλων', 'Symbols'), onClick: () => ctrl.strip({ nags: true }), danger: true },
            { label: L('Γραφικών', 'Graphics'), onClick: () => ctrl.strip({ shapes: true }), danger: true },
            { label: L('Χρόνων ([%clk])', 'Clock times ([%clk])'), onClick: () => ctrl.strip({ clocks: true }), danger: true, disabled: !hasClocks },
            { label: L('Αξιολογήσεων ([%eval])', 'Evaluations ([%eval])'), onClick: () => ctrl.strip({ evals: true }), danger: true, disabled: !hasTag('evalText') },
          ],
        },
      ],
    });
  };

  // ---------------------------------------------------------------------
  // variation picker: pressing → at a branch opens a list of
  // continuations; ↑ ↓ to select, Enter / → to continue, Esc / ← to cancel

  const [varPick, setVarPick] = useState<{ node: GameNode; index: number } | null>(null);
  const goForward = () => {
    if (shareHideMoves) return;
    if (ui.variationDialog !== false && ctrl.node.children.length > 1) setVarPick({ node: ctrl.node, index: 0 });
    else ctrl.forward();
  };
  const pickVariation = (i: number) => {
    const c = varPick?.node.children[i];
    setVarPick(null);
    if (c) ctrl.goTo(c);
  };
  useEffect(() => {
    if (varPick && (varPick.node !== node || shareHideMoves)) setVarPick(null);
  }, [node, varPick, shareHideMoves]);
  const moveLabel = (n: GameNode, first: boolean) => {
    const { startFullmove: sf, startTurn: st } = ctrl.game;
    const num = n.whiteMoved(st) ? `${n.moveNumber(sf, st)}.` : first ? `${n.moveNumber(sf, st)}...` : '';
    return num + displaySan(n.san, style);
  };
  const continuation = (c: GameNode) => {
    const out: string[] = [];
    for (let n = c.children[0], k = 0; n && k < 4; n = n.children[0], k++) out.push(moveLabel(n, false));
    return out.join(' ');
  };

  // ---------------------------------------------------------------------
  // keyboard

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const typed = useRef({ text: '', at: 0 });
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (dialog || closeRequest === tab.id) return;
    if (e.key === 'Escape' && (ruru || practice)) {
      e.preventDefault();
      if (ruru) setRuru(false);
      else setPractice(null);
      return;
    }
    // practice: keep the position fixed (arrow keys would reveal the game move)
    if (practice) return;
    if (varPick) {
      const n = varPick.node.children.length;
      if (e.key === 'ArrowDown') setVarPick({ ...varPick, index: (varPick.index + 1) % n });
      else if (e.key === 'ArrowUp') setVarPick({ ...varPick, index: (varPick.index + n - 1) % n });
      else if (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ') pickVariation(varPick.index);
      else if (e.key === 'Escape' || e.key === 'ArrowLeft') setVarPick(null);
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= n) pickVariation(Number(e.key) - 1);
      else return;
      e.preventDefault();
      return;
    }
    const ctrlKey = e.ctrlKey || e.metaKey;
    // training: arrow keys navigate normally through revealed moves, only "End" is disallowed
    if ((training && e.key === 'End') || (shareHideMoves && (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'End'))) {
      e.preventDefault();
      return;
    }
    // keyboard symbols: ! ? !! ?? !? ?! = += =+ +/- -/+ +- -+ ~ (unclear)
    if (!ctrlKey && !e.altKey && e.key.length === 1 && '!?=+-/~'.includes(e.key) && !training) {
      e.preventDefault();
      if (ctrl.node.isRoot) return;
      const now = performance.now();
      let text = now - typed.current.at < 900 ? typed.current.text + e.key : e.key;
      if (!isNagTextPrefix(text)) text = e.key;
      typed.current = { text, at: now };
      const nag = textToNag(text);
      if (nag) ctrl.setNag(ctrl.node, nag);
      return;
    }
    switch (e.key) {
      case 'ArrowRight':
        goForward();
        break;
      case 'ArrowLeft':
        ctrl.back();
        break;
      case 'ArrowUp':
      case 'ArrowDown': {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        const gx = navGoalX.current?.node === ctrl.node ? navGoalX.current.x : undefined;
        const step = stepNotationRow(notationRef.current, ctrl.game.root, ctrl.node, dir, gx);
        if (step) {
          navGoalX.current = step.goalX !== undefined ? { node: step.node, x: step.goalX } : null;
          ctrl.goTo(step.node);
        }
        break;
      }
      case 'Home':
        ctrl.toStart();
        break;
      case 'End':
        ctrl.toEnd();
        break;
      case 'z':
      case 'Z':
        if (ctrlKey) (e.shiftKey ? ctrl.redo() : ctrl.undo());
        else return;
        break;
      case 'y':
        if (ctrlKey) ctrl.redo();
        else return;
        break;
      case 's':
        if (ctrlKey) void requestSave(false);
        else return;
        break;
      case 'f':
        if (!ctrlKey) setOrientation((o) => (o === 'white' ? 'black' : 'white'));
        else return;
        break;
      case 'Delete':
        if (!ctrl.node.isRoot) ctrl.deleteRemaining(ctrl.node);
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  useEffect(() => {
    if (!active) return;
    const fn = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [active]);

  // ---------------------------------------------------------------------
  // evaluation chart: live while analysis is running, then from its result, otherwise from [%eval]

  const graph = useMemo(() => {
    const main = mainNodes;
    const labels = main.map((n, i) => {
      if (!i) return '';
      const q = qualityNag(n.nags);
      return moveLabel(n, true) + (q ? nagSymbol(q) : '');
    });
    const src = fa.live ?? rv?.evals ?? null;
    let pts: Array<EvalPoint | null>;
    if (src) {
      pts = main.map((_, i) => {
        const e = src[i];
        if (!e) return null;
        const mv = rv?.review.moves[i - 1];
        return { ...evalPoint(e), mark: fa.live ? 0 : mv?.cls === 'great' ? 6 : (GRAPH_MARK[mv?.nag ?? 0] ?? 0) };
      });
    } else {
      pts = main.map((n, i) => {
        if (i === 0) return { cp: 20, mate: null };
        const p = parseEvalText(n.evalText);
        if (!p) return null;
        return { ...p, mark: GRAPH_MARK[qualityNag(n.nags)] ?? 0 };
      });
      if (!pts.slice(1).some(Boolean)) return null;
    }
    // phase dividers: first move of the middlegame and endgame
    const phases: Array<{ at: number; label: string }> = [];
    if (rv) {
      const mid = rv.review.moves.find((m) => m.phase === 'middlegame');
      const end = rv.review.moves.find((m) => m.phase === 'endgame');
      if (mid) phases.push({ at: mid.ply, label: L('Μέσο', 'Middlegame') });
      if (end) phases.push({ at: end.ply, label: L('Φινάλε', 'Endgame') });
    }
    return { pts, idx: main.indexOf(node), main, labels, phases };
  }, [mainNodes, node, fa.live, rv, style]); // eslint-disable-line react-hooks/exhaustive-deps

  // analysis arrows: on a mistake (?! ? ?? missed win), the best move (green) and the threat after the played move
  // (orange); on a good move (!! ! ★ ✓), the move played (teal)
  const reviewMove = rv && !node.isRoot && node.isMainline() ? rv.review.moves[node.ply - 1] : undefined;
  const reviewArrows: Shape[] = useMemo(() => {
    if (!reviewArrowsOn || !reviewMove?.cls || !node.parent) return [];
    const out: Shape[] = [];
    const add = (fen: string, u: string | undefined, color: string) => {
      const m = u ? Position.fromFen(fen).parseUci(u) : 0;
      if (m) out.push({ color, from: moveFrom(m), to: moveTo(m) });
    };
    if (reviewMove.nag === 2 || reviewMove.nag === 4 || reviewMove.nag === 6) {
      add(node.parent.fen, reviewMove.best?.uci[0], 'A');
      add(node.fen, reviewMove.reply?.uci, 'T');
    } else if (reviewMove.cls !== 'book') add(node.parent.fen, reviewMove.uci, 'P');
    return out;
  }, [reviewMove, node, reviewArrowsOn]);

  const engineHints: Shape[] = useMemo(() => {
    const out: Shape[] = [];
    for (const lines of Object.values(hints)) {
      for (const l of lines.slice(0, 2)) {
        const u = l.uci[0];
        if (!u) continue;
        const m = pos.parseUci(u);
        if (!m || m & F_NULL) continue;
        if (!out.some((s) => s.from === moveFrom(m) && s.to === moveTo(m))) out.push({ color: 'E', from: moveFrom(m), to: moveTo(m) });
      }
    }
    return out;
  }, [hints, pos]);

  // keep the eval bar visible while the engine is running (holding the last value until the next arrives):
  // if it disappeared on every move, the board width would shift and flicker
  const engineOn = panes.engine && Object.values(running).some(Boolean);
  const topEval = Object.values(hints)[0]?.[0];
  if (topEval) lastEval.current = topEval;
  if (!engineOn) lastEval.current = null;
  const shownEval = topEval ?? lastEval.current;
  const showEvalBar = engineOn;

  const playerLine = (color: 'white' | 'black') => {
    const name = color === 'white' ? h.White : h.Black;
    const elo = color === 'white' ? h.WhiteElo : h.BlackElo;
    return (
      <span className={`player ${color}`}>
        <span className="dot" />
        {name && name !== '?' ? name : color === 'white' ? L('Λευκά', 'White') : L('Μαύρα', 'Black')}
        {elo && <span className="elo">{elo}</span>}
      </span>
    );
  };

  /**
   * Όνομα, τίτλος, Elo και ρολόι του παίκτη αυτού του χρώματος (πάνω ο αντίπαλος της πλευράς της σκακιέρας). Live: το
   * ρολόι που τρέχει· αλλιώς ο χρόνος του [%clk] στην τρέχουσα κίνηση.
   */
  const liveBar = (color: 'white' | 'black') => {
    const st = liveState;
    const s = color === 'white' ? 'w' : 'b';
    const ms = st ? liveRemaining(st, s) : liveClocks(node, h)[s];
    const on = st?.status === 'live' && st.clocks?.turn === s;
    const name = color === 'white' ? h.White : h.Black;
    const title = color === 'white' ? h.WhiteTitle : h.BlackTitle;
    const elo = color === 'white' ? h.WhiteElo : h.BlackElo;
    const res = h.Result && h.Result !== '*' ? h.Result.split('-')[color === 'white' ? 0 : 1].replace('1/2', '½') : '';
    return (
      <div className={`live-bar ${color}${on ? ' on' : ''}`}>
        <span className="live-who">
          <span className={`live-dot ${color}`} />
          {title && <b className="live-title">{title}</b>}
          <span className="live-name">{name && name !== '?' ? name : color === 'white' ? L('Λευκά', 'White') : L('Μαύρα', 'Black')}</span>
          {elo && elo !== '?' && <span className="live-elo">{elo}</span>}
          {res && <b className="live-score">{res}</b>}
        </span>
        {ms !== null && <span className={`live-clock${on ? ' on' : ''}${on && ms < 60_000 ? ' low' : ''}`}>{fmtClock(ms, ms >= 3_600_000)}</span>}
      </div>
    );
  };

  const named = (n?: string) => Boolean(n && n !== '?');
  // εκτός live: όταν η παρτίδα έχει παίκτες ή ρολόγια (όχι στο παιχνίδι με τη μηχανή, που έχει τα δικά του ρολόγια)
  const showBars = Boolean(liveState) || (barsOn && !play && (named(h.White) || named(h.Black) || hasClocks));

  // κοινή ανάλυση χωρίς άδεια αλλαγών: η σκακιέρα μόνο δείχνει
  const movable = ctrl.locked
    ? 'none'
    : practice
      ? practice.state === 'ask' || practice.state === 'bad'
        ? pos.turn === 0
          ? 'white'
          : 'black'
        : 'none'
      : play
        ? play.color
        : training
          ? pos.turn === 0
            ? 'white'
            : 'black'
          : 'both';

  const meta = [h.Event, h.Site, h.Date?.replace(/\.\?\?/g, ''), h.Round && h.Round !== '?' ? `${L('γύρος', 'rd')} ${h.Round}` : '']
    .filter((x) => x && x !== '?' && x !== '????')
    .join(' · ');
  // empty notation: available actions hint (hidden in live, play, training, and shared analysis modes)
  const noMoves = !ctrl.game.root.children.length && !ctrl.game.root.comment && !tab.live && !play && !training && !share;
  const notation = (
    <div className="notation-wrap" ref={notationRef}>
      {shareHideMoves ? (
        <div className="sa-hidden-moves" role="status">
          <EyeOff size={18} aria-hidden />
          <span>{L('Ο οικοδεσπότης έχει κρύψει την παρτιτούρα (μόνο σκακιέρα).', 'The host has hidden the notation (board only).')}</span>
        </div>
      ) : noMoves ? (
        <div className="bw-empty">
          <div className="bw-empty-ic">
            <List size={24} />
          </div>
          <b>{L('Δεν υπάρχουν κινήσεις ακόμη', 'No moves yet')}</b>
          <span>{L('Παίξε στη σκακιέρα ή ξεκίνα από εδώ:', 'Play on the board or start here:')}</span>
          <div className="bw-empty-act">
            <button className="kb-btn sm" onClick={() => void paste()}>
              <ClipboardPaste size={14} />
              {L('Επικόλληση PGN / FEN', 'Paste PGN / FEN')}
            </button>
            <button className="kb-btn sm" onClick={() => setDialog({ kind: 'setup' })}>
              <Grid3x3 size={14} />
              {L('Στήσε θέση', 'Set up a position')}
            </button>
            <button className="kb-btn sm" onClick={() => setDialog({ kind: 'header' })}>
              <Pencil size={14} />
              {L('Στοιχεία παρτίδας', 'Game details')}
            </button>
          </div>
          <p className="bw-keys">
            <kbd>←</kbd>
            <kbd>→</kbd> {L('κινήσεις', 'moves')} · <kbd>F</kbd> {L('γύρισμα', 'flip')} · <kbd>Ctrl</kbd>+<kbd>V</kbd> {L('επικόλληση', 'paste')}
          </p>
        </div>
      ) : movesTableOn ? (
        <MovesTable ctrl={ctrl} style={style} review={rv?.review ?? null} evals={rv?.evals ?? null} />
      ) : (
        <Notation
          ctrl={ctrl}
          style={style}
          hideFuture={Boolean(training || practice)}
          showClocks={clocksOn}
          showEvals={evalsOn}
          marks={marks}
          onMoveContext={moveMenu}
          onEditComment={(n, before) => setDialog({ kind: 'comment', node: n, before })}
        />
      )}
    </div>
  );
  // tabs above their content; in single-column mode, clicking the open tab again closes it
  const tabBtn = (id: Pane, icon: React.ReactNode, label: string) => (
    <button aria-pressed={panes[id]} onClick={() => togglePane(id)}>
      {icon}
      {label}
    </button>
  );
  const panelTabs = (
    <div className="bw-ptabs">
      {layout.mode !== 'moves' && (
        <div className="kb-sgc">
          {tabBtn('engine', <Cpu size={15} />, L('Μηχανή', 'Engine'))}
          {tabBtn('tree', <Database size={15} />, L('Αναφορά', 'Reference'))}
          {tabBtn('review', <ScanSearch size={15} />, L('Πλήρης ανάλυση', 'Full analysis'))}
          {tabBtn('symbols', <Highlighter size={15} />, L('Σύμβολα & γραφικά', 'Symbols & graphics'))}
          {tabBtn('theory', <BookOpen size={15} />, L('Θεωρία', 'Theory'))}
        </div>
      )}
      <span className="spacer" />
      {hasClocks && (
        <button
          className={`bw-tb ic${clocksOn ? ' on' : ''}`}
          aria-pressed={clocksOn}
          title={clocksOn ? L('Απόκρυψη χρόνων από την παρτιτούρα (μένουν στο tooltip της κίνησης)', 'Hide clock times from the notation (they stay in the move tooltip)') : L('Εμφάνιση χρόνων στην παρτιτούρα', 'Show clock times in the notation')}
          onClick={toggleClocks}
        >
          <Timer size={16} />
        </button>
      )}
      {layout.mode !== 'board' && (
        <button
          className={`bw-tb ic${layout.mode === 'below' ? ' on' : ''}`}
          aria-pressed={layout.mode === 'below'}
          title={L('Κινήσεις κάτω από τη σκακιέρα', 'Moves below the board')}
          onClick={() => setMode(layout.mode === 'below' ? 'full' : 'below')}
        >
          <PanelBottom size={16} />
        </button>
      )}
      <button className="bw-tb" title={L('Προβολή: ποια παράθυρα φαίνονται', 'View: which panels are shown')} onClick={viewMenu}>
        <LayoutPanelLeft size={16} />
        <span>{L('Προβολή', 'View')}</span>
        <ChevronDown size={14} className="chev" />
      </button>
    </div>
  );
  const engineExtra = (
    <>
      <button className="kb-chip" aria-pressed={showArrows} onClick={toggleArrows} title={L('Βέλη με τις καλύτερες κινήσεις της μηχανής πάνω στη σκακιέρα', 'Arrows with the engine’s best moves on the board')}>
        <MoveUpRight size={13} />
        {L('Βέλη', 'Arrows')}
      </button>
      {engines.length < 2 && (
        <button className="kb-chip" onClick={() => setEngines((e) => [...e, `${tab.id}-e${e.length + 1}`])} title={L('Δεύτερη μηχανή', 'Second engine')}>
          <Plus size={13} />
          {L('Δεύτερη', 'Second')}
        </button>
      )}
    </>
  );
  const engineBody = panes.engine && (
    <div className="bw-eng">
      {engines.map((sid, i) => (
          <EnginePanel
            key={sid}
            session={sid}
            fen={fen}
            style={style}
            autoStart={i > 0 || Boolean(tab.engine)}
            extra={i === 0 ? engineExtra : undefined}
            onPlayLine={playUciLine}
            onBest={(lines, run) => {
              setHints((hh) => ({ ...hh, [sid]: lines }));
              setRunning((rr) => (rr[sid] === run ? rr : { ...rr, [sid]: run }));
            }}
            onClose={
              i > 0
                ? () => {
                    setEngines((e) => e.filter((x) => x !== sid));
                    setHints((hh) => {
                      const c = { ...hh };
                      delete c[sid];
                      return c;
                    });
                    setRunning((rr) => {
                      const c = { ...rr };
                      delete c[sid];
                      return c;
                    });
                  }
                : undefined
            }
          />
        ))}
    </div>
  );
  const restOpen = restCount > 0;
  const soloReview = panes.review && restCount === 1;
  /** single column, analysis-only in "Coach" view: fits the Ruru box cleanly without clipping */
  const compactReview = soloReview && Boolean(rv) && rvView === 'coach';
  /** single column, analysis-only before manual resize: fits Summary / options without slicing controls */
  const autoFitReview = soloReview && !compactReview && layout.bottomH === undefined;
  const restBody = (
    <>
      {panes.tree && (
        <TreePanel
          fen={fen}
          style={style}
          dbId={refDb}
          onDbChange={setTreeDb}
          onOpenGame={(dbId, gameId) => openTab({ id: newTabId('game'), kind: 'game', title: '…', source: { dbId, gameId } })}
          onPlay={(u) => playUciLine([u])}
          onShowGames={(dbId, f) => {
            const lib = useApp.getState().library.find((d) => d.id === dbId);
            openTab({ id: `db-${dbId}`, kind: 'db', dbId, title: lib?.name ?? 'DB', fen: f });
            window.dispatchEvent(new CustomEvent('knightbase:position-search', { detail: { dbId, fen: f } }));
          }}
        />
      )}
      {panes.review && (
        <ReviewPanel
          ctrl={ctrl}
          fa={fa}
          valid={rv}
          names={{ white: h.White && h.White !== '?' ? h.White : '', black: h.Black && h.Black !== '?' ? h.Black : '' }}
          style={style}
          graphOn={graphOn}
          onToggleGraph={toggleGraph}
          onRuru={() => setRuru(true)}
          practice={{ count: practiceList.length, mine: me !== null }}
          onPractice={startPractice}
          badgesOn={badgesOn}
          onToggleBadges={toggleBadges}
          arrowsOn={reviewArrowsOn}
          onToggleArrows={toggleReviewArrows}
          quiet={Boolean(training || practice)}
          view={rvView}
          onView={setRvView}
          onHoldView={() => (holdView.current = true)}
        />
      )}
      {panes.symbols && <NagPalette ctrl={ctrl} node={node} />}
      {panes.theory && (
        <div className="bw-theory">
          {theoryMoves(node) ? <OpeningPane moves={theoryMoves(node)!} opening={h.Opening} onPlay={playSanLine} /> : <p className="faint small">{L('Η θεωρία ανοιγμάτων υπάρχει μόνο για παρτίδες από την αρχική θέση.', 'Opening theory is only available for games from the starting position.')}</p>}
        </div>
      )}
    </>
  );

  useRegisterBoardSnip(active, {
    boardFen: () => ctrl.node.fen,
    onPosition: (f, edit) => {
      if (edit || setupProblem(f)) setDialog({ kind: 'setup', fen: f, pdf: true });
      else newGame(Position.fromFen(f).fen(), true);
    },
    onGame: (pgn) => {
      if (!confirmDiscard()) return false;
      const err = ctrl.loadPgn(pgn);
      setSource(undefined);
      if (err) toast(err, 'error');
      return !err;
    },
  });

  // wheel over the board: down = next move, up = previous (one per notch; a touchpad accumulates distance)
  const wheelAcc = useRef(0);
  const onBoardWheel = (e: React.WheelEvent) => {
    if (!e.deltaY || e.ctrlKey || practice) return;
    if (wheelAcc.current && Math.sign(wheelAcc.current) !== Math.sign(e.deltaY)) wheelAcc.current = 0;
    // line-mode wheels report lines, not pixels
    wheelAcc.current += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(wheelAcc.current) < 40) return;
    const fwd = wheelAcc.current > 0;
    wheelAcc.current = 0;
    if (fwd) {
      if (!shareHideMoves) ctrl.forward();
    } else ctrl.back();
  };

  const boardSection = (
    <>
      {showBars && liveBar(orientation === 'white' ? 'black' : 'white')}
      <div className="bw-board-row">
        {showEvalBar && <EvalBar cp={shownEval?.cp ?? 0} mate={shownEval?.mate ?? null} flipped={orientation === 'black'} />}
        <div className="bw-board" data-board={tab.id} onWheel={onBoardWheel}>
          <Board
            fen={practice?.view?.fen ?? fen}
            orientation={orientation}
            movable={movable as 'both'}
            lastMove={practice ? practice.view?.move : node.isRoot || node.move & F_NULL ? undefined : node.move}
            // badge on move square: analysis classification, otherwise NAG (not in training mode: would give away the answer)
            badge={training || practice || !badgesOn || node.isRoot || node.move & F_NULL ? null : { sq: moveTo(node.move), nag: qualityNag(node.nags), cls: reviewMove?.cls ?? undefined }}
            shapes={practice ? [] : node.shapes}
            // engine arrows, otherwise analysis arrows (disabled in training / practice)
            hintArrows={practice || training ? [] : showArrows && engineHints.length ? engineHints : reviewArrows}
            theme={settings?.boardTheme}
            pieceSet={settings?.pieceSet}
            coordinates={settings?.showCoordinates ?? true}
            onMove={playMove}
            onShape={(s) => ctrl.toggleShape(node, s)}
            animationMs={settings?.animationMs ?? 250}
            oneClick={ui.oneClick !== false}
          />
          {share && <OwlEmoteBubble emote={shareEmote} side="corner" showName sound={soundConfig(ui).on} />}
          {ruru && rv && (
            <RuruCard
              review={rv.review}
              names={{ white: h.White && h.White !== '?' ? h.White : '', black: h.Black && h.Black !== '?' ? h.Black : '' }}
              onClose={() => setRuru(false)}
              onDetails={() => {
                holdView.current = false;
                setRuru(false);
                setPanes((p) => (p.review ? p : { ...p, review: true }));
                setRvView('coach');
              }}
            />
          )}
          {varPick && (
            <div className="var-chooser" role="listbox" aria-label={L('Επιλογή βαριάντας', 'Choose a variation')}>
              <div className="var-title">{L('Βαριάντες', 'Variations')}</div>
              {varPick.node.children.map((c, i) => (
                <button key={i} role="option" aria-selected={i === varPick.index} className={i === varPick.index ? 'on' : ''} onMouseEnter={() => setVarPick({ ...varPick, index: i })} onClick={() => pickVariation(i)}>
                  <b>{moveLabel(c, true)}</b> {!training && <span className="cont">{continuation(c)}</span>}
                </button>
              ))}
              <div className="var-hint">↑ ↓ · Enter · Esc</div>
            </div>
          )}
        </div>
      </div>
      {showBars && liveBar(orientation)}
      <div className="nav-bar">
        {share && (
          <>
            <OwlEmoteDock onSend={(id) => shareEmoteSendRef.current?.(id)} disabled={!shareEmoteReady} align="left" />
            <span className="sep" />
          </>
        )}
        <button className="icon-btn" title={L('Αρχή (Home)', 'Start (Home)')} onClick={() => ctrl.toStart()}>
          <ChevronFirst size={18} />
        </button>
        <button className="icon-btn" title={L('Πίσω (←)', 'Back (←)')} onClick={() => ctrl.back()}>
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn" title={L('Μπροστά (→)', 'Forward (→)')} onClick={goForward} disabled={shareHideMoves}>
          <ChevronRight size={18} />
        </button>
        <button className="icon-btn" title={L('Τέλος (End)', 'End (End)')} onClick={() => ctrl.toEnd()} disabled={Boolean(training || shareHideMoves)}>
          <ChevronLast size={18} />
        </button>
        <span className="sep" />
        <button className="icon-btn" title={L('Γύρισμα σκακιέρας (F)', 'Flip board (F)')} onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}>
          <FlipVertical2 size={17} />
        </button>
        {source?.viewKey && (
          <>
            <span className="sep" />
            <button className="icon-btn" title={L('Προηγούμενη παρτίδα', 'Previous game')} onClick={() => void gotoNeighbor(-1)}>
              <SkipBack size={16} />
            </button>
            <button className="icon-btn" title={L('Επόμενη παρτίδα', 'Next game')} onClick={() => void gotoNeighbor(1)}>
              <SkipForward size={16} />
            </button>
          </>
        )}
        <span className="spacer" />
        {/* (in training mode, its message stays on a single line: no box resizing that shifts the board) */}
        <span className="fen-turn" title={training?.message}>
          {training ? training.message : pos.turn === 0 ? L('Παίζουν τα λευκά', 'White to move') : L('Παίζουν τα μαύρα', 'Black to move')}
        </span>
      </div>
      {practice && (
        <div className={`mode-banner practice${practice.state === 'ok' ? ' ok' : practice.state === 'bad' ? ' bad' : ''}`}>
          <Target size={16} />
          <span className="msg">{practice.msg}</span>
          {(practice.state === 'ask' || practice.state === 'bad') && <button onClick={showSolution}>{L('Λύση', 'Solution')}</button>}
          {(practice.state === 'ok' || practice.state === 'shown') && (
            <button onClick={nextPractice}>{practice.i + 1 < practice.items.length ? L('Επόμενο', 'Next') : L('Τέλος', 'Finish')}</button>
          )}
          <button onClick={() => setPractice(null)}>{L('Έξοδος', 'Exit')}</button>
        </div>
      )}
      {graph && graphOn && (
        <EvalGraph
          points={graph.pts}
          current={graph.idx}
          labels={graph.labels}
          phases={graph.phases}
          live={Boolean(fa.live)}
          onClose={toggleGraph}
          onSelect={(i) => {
            const n = graph.main[i];
            if (n) ctrl.goTo(n);
          }}
        />
      )}
      {play && (
        <div className="mode-banner play">
          <Bot size={16} /> {L('Παιχνίδι με μηχανή', 'Playing the engine')} · {L('επίπεδο', 'level')} {play.level}
          {clock && (
            <span className="clocks">
              {(['w', 'b'] as const).map((s) => (
                <span key={s} className={`clock${turnOf(clock.node) === s ? ' on' : ''}${remaining(clock, s) < 10_000 ? ' low' : ''}`}>
                  {s === 'w' ? '♔' : '♚'} {fmtClock(remaining(clock, s))}
                </span>
              ))}
            </span>
          )}
          <span className="msg">{play.thinking ? L('η μηχανή σκέφτεται…', 'engine thinking…') : ''}</span>
          <button onClick={() => setPlay(null)}>{L('Τέλος', 'Stop')}</button>
        </div>
      )}
      {liveState && (() => {
        let mainEnd = ctrl.game.root;
        while (mainEnd.children.length) mainEnd = mainEnd.children[0];
        const jump = live.state ? live.toLive : ctrl.node !== mainEnd ? () => ctrl.goTo(mainEnd) : null;
        const jumpLabel =
          live.state && live.newMoves > 0 && live.latestMove
            ? L(`Νέα κίνηση: ${live.latestMove} · Στο live`, `New move: ${live.latestMove} · Back to live`)
            : L('Στο live', 'Back to live');
        return (
          <div className={`mode-banner live s-${liveState.status}`}>
            <Radio size={16} />
            <span className="live-tag">
              {liveState.status === 'live' ? 'LIVE' : liveState.status === 'ended' ? L('Τέλος', 'Finished') : liveState.status === 'connecting' ? L('Σύνδεση…', 'Connecting…') : L('Διακόπηκε', 'Stopped')}
              {liveState.status === 'ended' && h.Result && h.Result !== '*' && <b> · {h.Result.replace('1/2-1/2', '½-½')}</b>}
            </span>
            <span className="msg">{liveState.status === 'error' ? liveError(liveState.error) : ''}</span>
            {jump && (
              <button className={live.newMoves > 0 ? 'is-new' : undefined} onClick={jump}>
                {jumpLabel}
              </button>
            )}
            {tab.live && !share && (
              <button
                className="live-share-btn"
                title={L('Άνοιγμα κοινής ανάλυσης πάνω σε αυτή τη live παρτίδα', 'Start shared analysis on this live game')}
                onClick={() => {
                  setPlay(null);
                  setTraining(null);
                  setShare('new');
                }}
              >
                <Radio size={13} />
                {L('Κοινή ανάλυση', 'Shared analysis')}
              </button>
            )}
            {live.state?.status === 'error' && live.state.error === 'auth' && <button onClick={lichessLogin}>{L('Σύνδεση με Lichess', 'Connect Lichess')}</button>}
            {live.state?.status === 'error' && <button onClick={live.retry}>{L('Ξανά', 'Retry')}</button>}
            {(live.state?.status === 'live' || live.state?.status === 'connecting') && (
              <button
                className="live-refresh"
                onClick={live.retry}
                aria-label={L('Ανανέωση σύνδεσης', 'Refresh connection')}
                title={L('Ανανέωση: νέα σύνδεση με το Lichess, αν οι κινήσεις σταμάτησαν να έρχονται', 'Refresh: reconnect to Lichess if moves stopped coming')}
              >
                <RefreshCw size={13} />
              </button>
            )}
          </div>
        );
      })()}
    </>
  );

  return (
    <div className={`board-window layout-${layout.mode}${pdfStack ? ' pdf-stack' : ''}`}>
      {pdfOpen && (
        <>
          <div className="bw-pdf" style={{ width: pdfW || undefined }}>
            <PdfPanel
              onClose={() => setPdfOpen(false)}
              onPosition={(f, edit) => {
                // book diagram: load onto board, or open "Setup position" (when requested or when the position is invalid)
                if (edit || setupProblem(f)) setDialog({ kind: 'setup', fen: f, pdf: true });
                else newGame(Position.fromFen(f).fen(), true);
              }}
              onGame={(pgn) => {
                // "Import pages": behaves like pasting PGN
                if (!confirmDiscard()) return false;
                const err = ctrl.loadPgn(pgn);
                setSource(undefined);
                if (err) toast(err, 'error');
                return !err;
              }}
              boardFen={() => ctrl.node.fen}
              headers={() => ctrl.game.headers}
              onHeaders={(h) => ctrl.setHeaders(h)}
              study={{
                board: source && { dbId: source.dbId, gameId: source.gameId },
                canSave: Boolean(source) || !ctrl.game.isStandardStart || ctrl.game.root.children.length > 0,
                save: studySave,
                open: studyOpen,
              }}
            />
          </div>
          <div className="splitter vertical" onPointerDown={drag('pdf')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />
        </>
      )}
      {!pdfStack && (
        <div className="bw-left" style={{ width: leftWidth }}>
          {boardSection}
          {belowMoves && (
            <div className="bw-below-notes">
              <div className="bw-below-head">
                <List size={13} />
                {L('Κινήσεις', 'Moves')}
              </div>
              {notation}
            </div>
          )}
        </div>
      )}

      {!pdfStack && layout.mode !== 'board' && <div className="splitter vertical" onPointerDown={drag('left')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />}
      {layout.mode === 'board' && (
        <button className="view-float" onClick={viewMenu}>
          <LayoutPanelLeft size={15} /> {L('Προβολή', 'View')}
        </button>
      )}

      <div
        className={`bw-right${pdfStack ? ' bw-pdf-stack' : ''}${shareW ? ' share-col' : ''}${noMoves ? ' is-empty' : ''}`}
        style={layout.mode === 'board' ? { display: 'none' } : shareW ? ({ '--share-w': `${shareW}px` } as React.CSSProperties) : undefined}
      >
        <div className="bw-tools-wrap">
          <div className="bw-tools" role="toolbar" data-guide="board-tools">
            <button className="bw-tb" title={L('Νέα παρτίδα', 'New game')} onClick={() => newGame()}>
              <FilePlus2 size={16} />
              <span>{L('Νέα', 'New')}</span>
            </button>
            <button className={`bw-tb${ctrl.dirty ? ' dirty' : ''}`} title={L('Αποθήκευση (Ctrl+S)', 'Save (Ctrl+S)')} onClick={() => void requestSave(false)}>
              <Save size={16} />
              <span>{L('Αποθήκευση', 'Save')}</span>
            </button>
            <button className="bw-tb ic" title={L('Αναίρεση (Ctrl+Z)', 'Undo (Ctrl+Z)')} disabled={!ctrl.canUndo} onClick={() => ctrl.undo()}>
              <Undo2 size={16} />
            </button>
            <button className="bw-tb ic" title={L('Επανάληψη (Ctrl+Y)', 'Redo (Ctrl+Y)')} disabled={!ctrl.canRedo} onClick={() => ctrl.redo()}>
              <Redo2 size={16} />
            </button>
            <span className="bw-sep" />
            <button className="bw-tb" title={L('Στοιχεία παρτίδας', 'Game data')} onClick={() => setDialog({ kind: 'header' })}>
              <Pencil size={16} />
              <span>{L('Στοιχεία', 'Details')}</span>
            </button>
            <button
              className={`bw-tb${training ? ' on' : ''}`}
              title={L('Εκπαίδευση: κρύβει τις επόμενες κινήσεις (τα βελάκια δουλεύουν κανονικά)', 'Training: hides the next moves (arrow keys still work)')}
              onClick={() => {
                if (training) setTraining(null);
                else {
                  setPlay(null);
                  setPractice(null);
                  setTraining({ tries: 0, message: L('Βρες την επόμενη κίνηση', 'Find the next move') });
                }
              }}
            >
              <GraduationCap size={16} />
              <span>{training ? L('Τέλος εκπαίδευσης', 'Stop training') : L('Εκπαίδευση', 'Training')}</span>
            </button>
            <button className="bw-tb" title={L('Στήσε θέση (επεξεργασία)', 'Set up position (edit)')} onClick={() => setDialog({ kind: 'setup' })}>
              <Grid3x3 size={16} />
              <span>{L('Στήσε θέση', 'Set up position')}</span>
            </button>
            <button
              className={`bw-tb${share ? ' on' : ''}`}
              title={L('Κοινή ανάλυση live: link για να αναλύσετε μαζί αυτή την παρτίδα', 'Live shared analysis: a link to analyse this game together')}
              onClick={() => {
                if (share) return;
                if (layoutRef.current.mode === 'board') setMode('full');
                setPlay(null);
                setTraining(null);
                setShare('new');
              }}
            >
              <Radio size={16} />
              <span>{L('Κοινή ανάλυση', 'Shared analysis')}</span>
            </button>
            <button
              className={`bw-tb${videoOpen ? ' on' : ''}`}
              title={L('Βίντεο από YouTube, Twitch ή Kick (live μετάδοση ή ανάλυση)', 'YouTube, Twitch or Kick video (live broadcast or analysis)')}
              onClick={toggleVideo}
            >
              <Tv size={16} />
              <span>{L('Βίντεο', 'Video')}</span>
            </button>
            <button
              className={`bw-tb${pdfOpen ? ' on' : ''}`}
              title={L('Βιβλίο PDF δίπλα στη σκακιέρα (ψηφιακό ή σκαναρισμένο)', 'PDF book next to the board (digital or scanned)')}
              onClick={togglePdf}
            >
              <FileText size={16} />
              <span>PDF</span>
            </button>
            <ScreenSnipBoardButton />
            <button
              className={`bw-tb ic${movesTableOn ? ' on' : ''}`}
              aria-pressed={movesTableOn}
              title={movesTableOn ? L('Παρτιτούρα (κινήσεις ως κείμενο)', 'Notation (moves as text)') : L('Κινήσεις σε πίνακα: χρόνος, αξιολόγηση, ακρίβεια', 'Moves as a table: time, eval, accuracy')}
              onClick={() => void useApp.getState().saveUi({ movesTable: !movesTableOn }).catch(reportError)}
            >
              <Table2 size={16} />
            </button>
            <span className="bw-sep" />
            <button className="bw-tb" title={L('Περισσότερα', 'More')} onClick={moreMenu}>
              <MoreHorizontal size={16} />
              <span>{L('Περισσότερα', 'More')}</span>
              <ChevronDown size={14} className="chev" />
            </button>
          </div>
        </div>

        {shareW > 0 && <div className="splitter vertical share-split" onPointerDown={drag('share')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />}
        {share ? (
          <ShareHost
            ctrl={ctrl}
            start={share}
            fen={fen}
            lines={hints[engines[0]]}
            title={tab.title}
            tabId={tab.id}
            live={live.state}
            onLive={setRemoteLive}
            onEmote={setShareEmote}
            onEmoteReady={onShareEmoteReady}
            onHideMoves={setShareHideMoves}
            video={{
              open: videoOpen,
              localId: videoId,
              onLocalId: setVideoId,
              onOpenChange: (o) => {
                if (o) setPdfOpen(false);
                setVideoOpen(o);
              },
            }}
            leaveSignal={shareLeaveSignal}
            onRoom={setShare}
            onStop={() => {
              if (onShareExit) onShareExit();
              else setShare(null);
            }}
            onEnded={
              onShareEnded
                ? () => {
                    setShare(null);
                    onShareEnded();
                  }
                : undefined
            }
          />
        ) : (
          videoOpen && (
            <div className="sa-panel video-panel">
              <VideoEmbed
                videoId={videoId}
                editable
                onChange={setVideoId}
                onClose={() => {
                  setVideoId(null);
                  setVideoOpen(false);
                }}
              />
            </div>
          )
        )}

        {headerOn && (
          <div className="game-head">
            <div className="gh-main">
              <div className="players">
                {playerLine('white')}
                <span className="dash">–</span>
                {playerLine('black')}
                {h.Result && h.Result !== '*' && <span className="res">{h.Result.replace('1/2-1/2', '½-½')}</span>}
              </div>
              {(meta || opening) && (
                <div className="game-meta">
                  {meta && <span>{meta}</span>}
                  {opening && (
                    <span className="opening-line">
                      <b>{opening.eco}</b> {opening.name}
                    </span>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              className="icon-btn gh-hide"
              title={L('Απόκρυψη κεφαλίδας (μεγαλύτερη σκακιέρα)', 'Hide header (larger board)')}
              aria-label={L('Απόκρυψη κεφαλίδας', 'Hide header')}
              onClick={toggleHeader}
            >
              <ChevronUp size={15} />
            </button>
          </div>
        )}

        {pdfStack && (
          <>
            <div className="bw-stack-board">
              <div className="bw-stack-board-inner" style={{ width: stackBoardW }}>
                {boardSection}
              </div>
            </div>
            <div className="splitter horizontal" onPointerDown={drag('boardH')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />
          </>
        )}

        <div className={`bw-panes ${pdfStack ? 'full pdf-stack' : belowMoves ? 'below' : twoCols ? 'columns' : layout.mode === 'columns' ? 'full' : layout.mode}`}>
          {belowMoves ? (
            <>
              {panelTabs}
              {engineBody}
              {restOpen ? (
                <div className="bw-panel">{restBody}</div>
              ) : (
                !panes.engine && (
                  <p className="muted small pad">
                    {L('Άνοιξε «Μηχανή», «Αναφορά», «Πλήρης ανάλυση» ή «Σύμβολα» (και μαζί).', 'Open “Engine”, “Reference”, “Full analysis” or “Symbols” (also together).')}
                  </p>
                )
              )}
            </>
          ) : twoCols ? (
            <>
              <div className="bw-notes">
                <div className="bw-colh">
                  <List size={14} />
                  {L('Κινήσεις', 'Moves')}
                </div>
                {notation}
              </div>
              <div className="splitter vertical" onPointerDown={drag('side')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />
              <div className="bw-side" style={{ width: sideWidth }}>
                {panelTabs}
                {engineBody}
                {restOpen ? <div className="bw-panel">{restBody}</div> : !panes.engine && <p className="muted small pad">{L('Άνοιξε «Μηχανή», «Αναφορά», «Πλήρης ανάλυση» ή «Σύμβολα» (και μαζί).', 'Open “Engine”, “Reference”, “Full analysis” or “Symbols” (also together).')}</p>}
              </div>
            </>
          ) : (
            <>
              {panelTabs}
              {layout.mode !== 'moves' && engineBody}
              {layout.mode !== 'moves' && restOpen && (
                <>
                  <div
                    ref={panelRef}
                    className={`bw-panel${compactReview ? ' compact' : autoFitReview ? ' auto-fit' : ''}`}
                    style={compactReview || autoFitReview ? undefined : { height: bottomHeight }}
                  >
                    {restBody}
                  </div>
                  {!compactReview && <div className="splitter horizontal" onPointerDown={drag('bottom')} title={L('Σύρε για αλλαγή μεγέθους', 'Drag to resize')} />}
                </>
              )}
              {notation}
            </>
          )}
        </div>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {dialog?.kind === 'comment' && <CommentDialog ctrl={ctrl} node={dialog.node} before={dialog.before} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'header' && (
        <HeaderDialog
          ctrl={ctrl}
          dbId={source?.dbId ?? targetDb ?? null}
          onClose={() => {
            closeAfterSave.current = false;
            setDialog(null);
          }}
          onOk={
            dialog.thenSave
              ? () => {
                  setDialog(null);
                  void requestSave(closeAfterSave.current, false);
                }
              : undefined
          }
        />
      )}
      {dialog?.kind === 'setup' && (
        <SetupDialog
          initialFen={dialog.fen ?? fen}
          onClose={() => setDialog(null)}
          onDone={(f) => {
            setDialog(null);
            newGame(f, dialog.pdf);
          }}
        />
      )}
      {dialog?.kind === 'save' && (
        <SaveDialog
          ctrl={ctrl}
          source={source}
          onClose={() => {
            closeAfterSave.current = false;
            setDialog(null);
          }}
          onSaved={(dbId, gameId) => {
            setSource((s) => ({ dbId, gameId, viewKey: s?.dbId === dbId ? s.viewKey : undefined }));
            setTargetDb(dbId);
            toast(L('Η παρτίδα αποθηκεύτηκε', 'Game saved'), 'ok');
            void useApp.getState().refreshLibrary();
            if (closeAfterSave.current) closeNow();
          }}
        />
      )}
      {closeRequest === tab.id && (
        <WinDialog
          title={L('Παρτίδα', 'Game')}
          onClose={() => useApp.setState({ closeRequest: null })}
          footer={
            <>
              <button
                className="win-btn default"
                autoFocus
                onClick={() => {
                  useApp.setState({ closeRequest: null });
                  void requestSave(true);
                }}
              >
                {L('Ναι', 'Yes')}
              </button>
              <button className="win-btn" onClick={closeNow}>
                {L('Όχι', 'No')}
              </button>
              <button className="win-btn" onClick={() => useApp.setState({ closeRequest: null })}>
                {L('Άκυρο', 'Cancel')}
              </button>
            </>
          }
        >
          <div className="win-msg">
            <span className="win-icon">?</span>
            <div>
              <div>{L('Αποθήκευση;', 'Save?')}</div>
              <div className="muted small">
                {title}
                {source?.dbId || targetDb ? ` → ${dbName((source?.dbId ?? targetDb)!)}` : ''}
              </div>
            </div>
          </div>
        </WinDialog>
      )}
      {dialog?.kind === 'report' && (
        <OpeningReportDialog
          fen={fen}
          opening={opening ? `${opening.eco} ${opening.name}` : ''}
          defaultDb={refDb}
          onClose={() => setDialog(null)}
          onOpenGame={(dbId, gameId, viewKey) => openTab({ id: newTabId('game'), kind: 'game', title: '…', source: { dbId, gameId, viewKey } })}
        />
      )}
      {dialog?.kind === 'novelty' && <NoveltyDialog ctrl={ctrl} source={source} defaultDb={refDb} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'repertoire' && <RepertoireAddDialog ctrl={ctrl} node={node} opening={opening ? `${opening.eco} ${opening.name}` : ''} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'play' && (
        <PlayDialog
          onClose={() => setDialog(null)}
          onStart={(s) => {
            setDialog(null);
            setTraining(null);
            setOrientation(s.color);
            // new game: header with players and time control
            if (!h.White || h.White === '?') {
              const me = L('Παίκτης', 'Player');
              const engine = settings?.engines.find((e) => e.id === settings.defaultEngine)?.name ?? 'Engine';
              const d = new Date();
              ctrl.setHeaders({
                ...h,
                Event: L('Παιχνίδι με μηχανή', 'Engine game'),
                Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
                White: s.color === 'white' ? me : engine,
                Black: s.color === 'white' ? engine : me,
                ...(s.clock ? { TimeControl: `${s.clock.base}+${s.clock.inc}` } : {}),
              });
            }
            setClock(s.clock ? { w: s.clock.base * 1000, b: s.clock.base * 1000, inc: s.clock.inc * 1000, since: Date.now(), node: ctrl.node } : null);
            setPlay({ ...s, thinking: false });
          }}
        />
      )}
    </div>
  );
}
