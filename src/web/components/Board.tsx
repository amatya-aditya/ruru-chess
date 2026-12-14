/**
 * Σκακιέρα (SVG): μετακίνηση με σύρσιμο ή κλικ, προαγωγή, βέλη / τετράγωνα με
 * δεξί κλικ (Shift = κόκκινο, Alt = κίτρινο, Ctrl = μπλε), βέλη μηχανής, προ-κίνηση όσο παίζει ο αντίπαλος.
 */
import { memo, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { BLACK_BIT, F_C960, F_CASTLE, KING, PAWN, Position, QUEEN, ROOK, BISHOP, KNIGHT, castleRookSquare, moveFrom, moveTo, squareName } from '../../core/chess.ts';
import type { Shape } from '../../core/game.ts';
import { oneClickFroms, premoveTargets, type Premove } from './quickMove.ts';
import { useApp } from '../store.ts';
import { boardFrameOf, type BoardFrame } from '../themes.ts';
import { EvergreenFrame } from './EvergreenFrame.tsx';

export interface BoardTheme {
  light: string;
  dark: string;
  /** προαιρετικά χρώματα συντεταγμένων (π.χ. πάνω σε υφή ξύλου για καθαρότερη αντίθεση) */
  coordLight?: string;
  coordDark?: string;
  /** προ-σχεδιασμένη 8×8 υφή (π.χ. ξύλο) ως CSS background: 1 GPU texture αντί για 64 SVG patterns */
  boardImg?: string;
  lastFrom: string;
  highlight: string;
}

export const DEFAULT_BOARD_THEME = 'wood-grain';

export const BOARD_THEMES: Record<string, BoardTheme> = {
  'wood-grain': {
    light: '#e8c796',
    dark: '#a66a3c',
    coordLight: '#fff3dc',
    coordDark: '#4a260b',
    boardImg: '/themes/board/board-wood.webp',
    lastFrom: 'rgba(242, 206, 78, 0.52)',
    highlight: 'rgba(20, 85, 30, 0.5)',
  },
  classic: { light: '#f0d9b5', dark: '#b58863', lastFrom: 'rgba(205, 210, 106, 0.75)', highlight: 'rgba(20, 85, 30, 0.5)' },
  blue: { light: '#dee3e6', dark: '#8ca2ad', lastFrom: 'rgba(155, 199, 0, 0.55)', highlight: 'rgba(20, 85, 30, 0.5)' },
  green: { light: '#ffffdd', dark: '#86a666', lastFrom: 'rgba(255, 255, 0, 0.4)', highlight: 'rgba(20, 85, 30, 0.5)' },
  slate: { light: '#e8ebef', dark: '#7d93b2', lastFrom: 'rgba(255, 222, 102, 0.6)', highlight: 'rgba(30, 60, 120, 0.45)' },
  wood: { light: '#e6c99b', dark: '#a8784a', lastFrom: 'rgba(240, 220, 90, 0.55)', highlight: 'rgba(20, 85, 30, 0.5)' },
  gray: { light: '#d9d9d9', dark: '#9e9e9e', lastFrom: 'rgba(255, 210, 80, 0.6)', highlight: 'rgba(20, 85, 30, 0.5)' },
};

const SHAPE_COLORS: Record<string, string> = {
  G: 'rgba(21, 120, 27, 0.8)',
  R: 'rgba(200, 30, 30, 0.8)',
  Y: 'rgba(230, 160, 0, 0.85)',
  B: 'rgba(0, 48, 136, 0.8)',
  E: 'rgba(30, 100, 220, 0.55)',
  /** η καλύτερη κίνηση της πλήρους ανάλυσης στα λάθη */
  A: 'rgba(40, 150, 70, 0.72)',
  /** η απειλή (η απάντηση της μηχανής) μετά από λάθος */
  T: 'rgba(235, 105, 20, 0.78)',
  /** η καλή κίνηση που παίχτηκε */
  P: 'rgba(0, 150, 170, 0.7)',
};

const PIECE_NAMES = ' PNBRQK';

type BadgeIcon = 'only' | 'check' | 'book';
interface BadgeStyle {
  fill: string;
  text: string;
  sym: string;
  icon?: BadgeIcon;
}

/** σήμα ποιότητας κίνησης (NAG 1–7): χρώμα και γράμματα, ίδια σε φωτεινό και σκοτεινό θέμα (η σκακιέρα δεν αλλάζει) */
const BADGE: Record<number, BadgeStyle> = {
  1: { fill: '#1565c0', text: '#fff', sym: '!' },
  2: { fill: '#e8590c', text: '#fff', sym: '?' },
  3: { fill: '#ffcc00', text: '#1c2430', sym: '!!' },
  4: { fill: '#d32f2f', text: '#fff', sym: '??' },
  5: { fill: '#9c27b0', text: '#fff', sym: '!?' },
  6: { fill: '#f59f00', text: '#1c2430', sym: '?!' },
  7: { fill: '#0d9488', text: '#fff', sym: '□', icon: 'only' },
};

/** σήμα κατηγορίας της πλήρους ανάλυσης (ταυτότητα Ruru: στρογγυλεμένα πλακίδια, □ μοναδική, ✓ καλύτερη, vector βιβλίο)· η
 * «good» δεν έχει σήμα: δείχνει ό,τι NAG έχει ο κόμβος */
const REVIEW_BADGE: Record<string, BadgeStyle> = {
  brilliant: BADGE[3],
  great: BADGE[7],
  best: { fill: '#2e7d32', text: '#fff', sym: '✓', icon: 'check' },
  book: { fill: '#4b6478', text: '#fff', sym: '', icon: 'book' },
  inaccuracy: BADGE[6],
  mistake: BADGE[2],
  blunder: BADGE[4],
  missed: { fill: '#8e24aa', text: '#fff', sym: '×' },
};

/** προ-κίνηση: τα δύο τετράγωνα και οι στόχοι όσο διαλέγεται */
const PREMOVE_FILL = 'rgba(214, 80, 20, 0.5)';
const PREMOVE_DOT = 'rgba(200, 70, 15, 0.55)';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  /** ποιος μπορεί να μετακινήσει */
  movable: 'white' | 'black' | 'both' | 'none';
  lastMove?: number;
  shapes?: Shape[];
  /** βέλη μηχανής (δεν αποθηκεύονται) */
  hintArrows?: Shape[];
  theme?: string;
  pieceSet?: string;
  /** true: και τα δύο· 'files' / 'ranks': μόνο γράμματα / μόνο αριθμοί */
  coordinates?: boolean | 'files' | 'ranks';
  onMove?: (from: number, to: number, promo: number) => void;
  onShape?: (shape: Shape) => void;
  onClearShapes?: () => void;
  /** επεξεργασία θέσης: κλικ σε τετράγωνο */
  onSquareClick?: (sq: number, button: number) => void;
  /** διάρκεια της κίνησης των κομματιών σε ms (0 = χωρίς) */
  animationMs?: number;
  /** κίνηση με ένα κλικ στο τετράγωνο-προορισμό, όταν πάει εκεί ένα μόνο κομμάτι */
  oneClick?: boolean;
  /** προ-κίνηση: τα κομμάτια αυτού του χρώματος παίζουν και όταν δεν είναι η σειρά τους */
  premovable?: 'white' | 'black';
  /** η προ-κίνηση που περιμένει (πορτοκαλί τετράγωνα) */
  premove?: Premove | null;
  /** νέα προ-κίνηση ή ακύρωση (null: δεξί κλικ ή κλικ αλλού) */
  onPremove?: (pm: Premove | null) => void;
  /** σήμα ποιότητας (NAG 1–6: ! ? !! ?? !? ?!) πάνω δεξιά στο τετράγωνο `sq` */
  /** σήμα στο τετράγωνο της κίνησης: η κατηγορία της πλήρους ανάλυσης (`cls`), αλλιώς το NAG */
  badge?: { sq: number; nag: number; cls?: string } | null;
  /** προαιρετικό πλαίσιο σκακιέρας (false = πάντα χωρίς, undefined = από τις ρυθμίσεις) */
  frame?: BoardFrame | false;
}

/**
 * Κίνηση από τη μία θέση στην άλλη: για κάθε τετράγωνο με κομμάτι που ήρθε, από πού
 * ξεκινά (σε μονάδες σκακιέρας)· κομμάτια που φεύγουν (σβήνουν) ή εμφανίζονται.
 */
interface BoardDiff {
  moves: Map<number, { fx: number; fy: number }>;
  fading: Array<{ piece: number; x: number; y: number }>;
  appearing: Set<number>;
}

/**
 * Σύγκριση δύο τοποθετήσεων: κάθε κομμάτι που εμφανίστηκε ταιριάζει με το πιο κοντινό
 * ίδιο που χάθηκε (ροκέ: βασιλιάς και πύργος· προαγωγή: από το πιόνι). Πολλές αλλαγές
 * μαζί (νέα παρτίδα, άλμα στην αρχή / στο τέλος) δεν κινούνται.
 */
function diffBoards(prev: ArrayLike<number>, next: ArrayLike<number>, flipped: boolean): BoardDiff | null {
  const gone: number[] = [];
  const came: number[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = r * 16 + f;
      if (prev[sq] === next[sq]) continue;
      if (prev[sq]) gone.push(sq);
      if (next[sq]) came.push(sq);
    }
  }
  if (!came.length || gone.length + came.length > 8) return null;
  const moves = new Map<number, { fx: number; fy: number }>();
  const used = new Set<number>();
  const appearing = new Set<number>();
  const dist = (a: number, b: number) => Math.hypot((a & 7) - (b & 7), (a >> 4) - (b >> 4));
  for (const to of came) {
    let best = -1;
    for (const from of gone) {
      if (used.has(from) || prev[from] !== next[to]) continue;
      if (best < 0 || dist(from, to) < dist(best, to)) best = from;
    }
    // προαγωγή: το νέο κομμάτι ξεκινά από το πιόνι του ίδιου χρώματος
    if (best < 0) best = gone.find((from) => !used.has(from) && (prev[from] & 7) === PAWN && (prev[from] & BLACK_BIT) === (next[to] & BLACK_BIT)) ?? -1;
    if (best < 0) {
      appearing.add(to);
      continue;
    }
    used.add(best);
    const [fx, fy] = sqXY(best, flipped);
    moves.set(to, { fx, fy });
  }
  const fading = gone.filter((sq) => !used.has(sq)).map((sq) => {
    const [x, y] = sqXY(sq, flipped);
    return { piece: prev[sq], x, y };
  });
  return moves.size || fading.length || appearing.size ? { moves, fading, appearing } : null;
}

/** Ενεργό σύρσιμο κομματιού (σε ref ώστε τα pointermove να μην προκαλούν React re-renders). */
interface DragState {
  from: number;
  piece: number;
  startX: number;
  startY: number;
  initX: number;
  initY: number;
  x: number;
  y: number;
  moved: boolean;
  /** το κομμάτι ήταν ήδη επιλεγμένο: δεύτερο κλικ = αποεπιλογή */
  again: boolean;
  pointerId: number;
}

interface FadingBatch {
  id: number;
  dur: number;
  items: Array<{ piece: number; x: number; y: number }>;
}

const SLIDE_EASING = 'cubic-bezier(0.25, 0.1, 0.25, 1)';

function sqXY(sq: number, flipped: boolean): [number, number] {
  const f = sq & 7;
  const r = sq >> 4;
  return flipped ? [7 - f, r] : [f, 7 - r];
}

/** Μόνο η τοποθέτηση των κομματιών από FEN (0x88), χωρίς έλεγχο εγκυρότητας. */
function placement(fen: string): Int8Array {
  const b = new Int8Array(128);
  fen.split(' ')[0].split('/').slice(0, 8).forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += Number(ch);
      else {
        const idx = ' PNBRQK  pnbrqk'.indexOf(ch);
        if (idx > 0 && f < 8) b[(7 - r) * 16 + f] = idx;
        f++;
      }
    }
  });
  return b;
}

export function pieceUrl(set: string, piece: number): string {
  return `/pieces/${set}/${piece & BLACK_BIT ? 'b' : 'w'}${PIECE_NAMES[piece & 7]}.svg`;
}

export const Board = memo(function Board(props: BoardProps) {
  const { fen, orientation, movable, lastMove, shapes = [], hintArrows = [], coordinates = true } = props;
  const theme = BOARD_THEMES[props.theme ?? DEFAULT_BOARD_THEME] ?? BOARD_THEMES[DEFAULT_BOARD_THEME];
  const pieceSet = props.pieceSet ?? 'cburnett';
  const flipped = orientation === 'black';
  // Ρυθμίσεις → Σκακιέρα: scalar selectors ώστε αλλαγές άσχετων ui πεδίων (π.χ. improvePage) να μην ξαναζωγραφίζουν τη σκακιέρα
  const showLast = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.lastMoveHighlight !== false);
  const showDots = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.legalDots !== false);
  const defaultFrame = useApp((s) => boardFrameOf(s.settings?.ui as Record<string, unknown> | undefined));
  const activeFrame: BoardFrame = props.frame === false ? 'none' : props.frame ?? defaultFrame;
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragImgRef = useRef<SVGImageElement>(null);
  const hoverRef = useRef(-1);
  const animsRef = useRef<Animation[]>([]);
  const fadeSeqRef = useRef(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<{ from: number; piece: number; x: number; y: number } | null>(null);
  const [fading, setFading] = useState<FadingBatch | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [drawFrom, setDrawFrom] = useState<{ sq: number; color: string } | null>(null);
  const [drawTo, setDrawTo] = useState<number | null>(null);

  const { pos, board, valid } = useMemo(() => {
    try {
      const p = Position.fromFen(fen);
      return { pos: p, board: p.board, valid: true };
    } catch {
      // άκυρο FEN (π.χ. χωρίς βασιλιά στον διάλογο θέσης): μόνο τα κομμάτια, χωρίς κινήσεις
      return { pos: Position.start(), board: placement(fen), valid: false };
    }
  }, [fen]);
  const legal = useMemo(() => (valid && movable !== 'none' ? pos.legalMoves() : []), [pos, valid, movable]);
  const checkSq = valid && pos.inCheck() ? pos.kingSq[pos.turn] : -1;

  // κίνηση των κομματιών με GPU Web Animations API (`el.animate`) πριν από το πρώτο paint:
  // 0 JS rAF loop, 0 SVG layout ανά frame, απρόσβλητο από GC pauses στον main thread
  const prevBoard = useRef<Int8Array | null>(null);
  const prevFlipped = useRef(flipped);
  /** τετράγωνο όπου μόλις αφέθηκε κομμάτι με σύρσιμο: αυτό δεν ξανακινείται */
  const dropped = useRef<{ sq: number; at: number } | null>(null);
  useLayoutEffect(() => {
    for (const a of animsRef.current) a.cancel();
    animsRef.current = [];
    // αν το κομμάτι που σέρνεται χάθηκε από εξωτερική αλλαγή θέσης, ακύρωση του drag
    const activeDrag = dragRef.current;
    if (activeDrag && board[activeDrag.from] !== activeDrag.piece) {
      dragRef.current = null;
      if (activeDrag.moved) setDragging(null);
    }
    const prev = prevBoard.current;
    prevBoard.current = Int8Array.from(board);
    const dur = props.animationMs ?? 200;
    const turned = prevFlipped.current !== flipped;
    prevFlipped.current = flipped;
    const drop = dropped.current && performance.now() - dropped.current.at < 1000 ? dropped.current.sq : -1;
    dropped.current = null;
    const d = prev && dur > 0 && !turned ? diffBoards(prev, board, flipped) : null;
    if (d) d.moves.delete(drop);
    const svg = svgRef.current;
    if (svg && d) {
      for (const [sq, m] of d.moves) {
        const el = svg.querySelector<SVGImageElement>(`image[data-sq="${sq}"]`);
        if (el && typeof el.animate === 'function') {
          const [tx, ty] = sqXY(sq, flipped);
          const dx = m.fx - tx;
          const dy = m.fy - ty;
          if (dx || dy) {
            animsRef.current.push(
              el.animate(
                [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
                { duration: dur, easing: SLIDE_EASING },
              ),
            );
          }
        }
      }
      for (const sq of d.appearing) {
        const el = svg.querySelector<SVGImageElement>(`image[data-sq="${sq}"]`);
        if (el && typeof el.animate === 'function') {
          animsRef.current.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: 'ease-out' }));
        }
      }
    }
    if (d && d.fading.length) setFading({ id: ++fadeSeqRef.current, dur, items: d.fading });
    else setFading(null);
    return () => {
      for (const a of animsRef.current) a.cancel();
      animsRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, flipped]);

  // ομαλό σβήσιμο αιχμαλωτισμένων κομματιών (μόνο σε αιχμαλωσίες)
  useLayoutEffect(() => {
    if (!fading) return;
    const svg = svgRef.current;
    const fadeAnims: Animation[] = [];
    if (svg) {
      for (let i = 0; i < fading.items.length; i++) {
        const el = svg.querySelector<SVGImageElement>(`image[data-anim-fade="${i}"]`);
        if (el && typeof el.animate === 'function') {
          fadeAnims.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fading.dur, easing: 'ease-out', fill: 'forwards' }));
        }
      }
    }
    const timer = setTimeout(() => setFading((cur) => (cur?.id === fading.id ? null : cur)), fading.dur + 30);
    return () => {
      clearTimeout(timer);
      for (const a of fadeAnims) a.cancel();
    };
  }, [fading]);

  // συγχρονισμός του συρόμενου κομματιού μόλις γίνει mount (αν ήρθαν pointermove πριν το commit)
  useLayoutEffect(() => {
    if (dragging && dragImgRef.current && dragRef.current) {
      const d = dragRef.current;
      dragImgRef.current.style.transform = `translate(${d.x - d.initX}px, ${d.y - d.initY}px)`;
    }
  }, [dragging]);

  const canMove = (piece: number) => {
    if (!piece || movable === 'none' || !props.onMove) return false;
    const color = piece & BLACK_BIT ? 'black' : 'white';
    if (movable !== 'both' && movable !== color) return false;
    return (color === 'white' ? 0 : 1) === pos.turn;
  };
  // προ-κίνηση: δεν είναι η σειρά του `premovable`, αλλά τα κομμάτια του διαλέγονται
  const preSide = valid && props.premovable && props.onPremove ? (props.premovable === 'white' ? 0 : 1) : -1;
  const pre = preSide >= 0 && pos.turn !== preSide;
  const canPre = (piece: number) => pre && piece !== 0 && (piece & BLACK_BIT ? 1 : 0) === preSide;

  // δρομέας: χέρι πάνω σε κομμάτι που έχει νόμιμη κίνηση (όχι καρφωμένο, όχι σε σαχ χωρίς
  // διέξοδο) και στους στόχους του επιλεγμένου· ενημερώνεται απευθείας στο DOM (0 React re-renders στο hover)
  const fromSquares = useMemo(() => new Set(legal.map((m) => moveFrom(m))), [legal]);

  const targets = useMemo(() => {
    const from = dragging?.from ?? selected;
    if (from === null || from === undefined) return new Set<number>();
    if (canPre(board[from])) return premoveTargets(pos, from);
    // ροκέ Chess960: στόχος είναι ο πύργος (ο βασιλιάς «πάνω στον πύργο»)
    return new Set(legal.filter((m) => moveFrom(m) === from).map((m) => (m & F_C960 ? castleRookSquare(m) : moveTo(m))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging?.from, selected, legal, pre]);

  const cursorFor = (sq: number): string => {
    if (props.onSquareClick) return 'pointer';
    if (dragRef.current) return 'grabbing';
    const pickable = sq >= 0 && ((canMove(board[sq]) && fromSquares.has(sq)) || canPre(board[sq]) || (selected !== null && targets.has(sq)));
    return pickable ? 'pointer' : 'default';
  };
  const syncCursor = (sq = hoverRef.current) => {
    hoverRef.current = sq;
    if (svgRef.current) svgRef.current.style.cursor = cursorFor(sq);
  };
  useLayoutEffect(() => {
    if (svgRef.current) svgRef.current.style.cursor = cursorFor(hoverRef.current);
  });

  const pointToSquare = (clientX: number, clientY: number): { sq: number; x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * 8;
    const y = ((clientY - r.top) / r.height) * 8;
    if (x < 0 || y < 0 || x >= 8 || y >= 8) return { sq: -1, x, y };
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const file = flipped ? 7 - fx : fx;
    const rank = flipped ? fy : 7 - fy;
    return { sq: rank * 16 + file, x, y };
  };

  const tryMove = (from: number, to: number) => {
    if (from === to) return false;
    if (canPre(board[from])) {
      if (!premoveTargets(pos, from).has(to)) return false;
      props.onPremove?.({ from, to });
      return true;
    }
    // το ροκέ Chess960 γίνεται μόνο πάνω στον πύργο (αλλιώς μπερδεύεται με απλή κίνηση του βασιλιά)
    const candidates = legal.filter((m) => moveFrom(m) === from && moveTo(m) === to && !(m & F_C960));
    if (!candidates.length) {
      // ροκέ με κλικ στον πύργο (κλασικό και Chess960): η θέση το λύνει με findMove
      const p = board[from];
      if ((p & 7) === KING && board[to] === (ROOK | (p & BLACK_BIT)) && legal.some((m) => moveFrom(m) === from && m & F_CASTLE && castleRookSquare(m) === to)) {
        props.onMove?.(from, to, 0);
        return true;
      }
      return false;
    }
    if (candidates.length > 1) {
      setPromo({ from, to });
      return true;
    }
    props.onMove?.(from, to, 0);
    return true;
  };

  const shapeColor = (e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) => (e.shiftKey ? 'R' : e.altKey ? 'Y' : e.ctrlKey || e.metaKey ? 'B' : 'G');

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    const p = pointToSquare(e.clientX, e.clientY);
    if (!p || p.sq < 0) return;
    if (promo) return;
    if (props.onSquareClick) {
      props.onSquareClick(p.sq, e.button);
      e.preventDefault();
      return;
    }
    if (e.button === 2) {
      // δεξί κλικ με προ-κίνηση: μόνο την ακυρώνει (δεν σχεδιάζει)
      if (props.premove) {
        props.onPremove?.(null);
        setSelected(null);
        return;
      }
      setDrawFrom({ sq: p.sq, color: shapeColor(e) });
      setDrawTo(p.sq);
      return;
    }
    if (e.button !== 0) return;
    // κάθε αριστερό κλικ ακυρώνει την προ-κίνηση που περιμένει· σε δικό μας κομμάτι αρχίζει νέα
    if (props.premove) props.onPremove?.(null);
    const piece = board[p.sq];
    // (σε προ-κίνηση το κλικ σε δικό μας κομμάτι το διαλέγει· το «ξαναπαίρνω εκεί» γίνεται με σύρσιμο)
    if (selected !== null && selected !== p.sq && targets.has(p.sq) && !canPre(piece)) {
      tryMove(selected, p.sq);
      setSelected(null);
      dragRef.current = null;
      setDragging(null);
      return;
    }
    if (canMove(piece) || canPre(piece)) {
      setSelected(p.sq);
      dragRef.current = {
        from: p.sq,
        piece,
        startX: e.clientX,
        startY: e.clientY,
        initX: p.x,
        initY: p.y,
        x: p.x,
        y: p.y,
        moved: false,
        again: selected === p.sq,
        pointerId: e.pointerId,
      };
      svgRef.current?.setPointerCapture?.(e.pointerId);
      if (svgRef.current) svgRef.current.style.cursor = 'grabbing';
    } else {
      if (selected === null && props.oneClick && props.onMove && movable !== 'none') oneClickMove(p.sq);
      setSelected(null);
    }
  };

  /**
   * Κίνηση με ένα κλικ στον προορισμό: αν πάει εκεί ένα μόνο κομμάτι (π.χ. e4 στην αρχή), αν είναι
   * φάγωμα με ένα φθηνότερο κομμάτι από τα άλλα (exd5 πριν από Nxd5) ή αν ανάμεσα στους υποψήφιους
   * είναι το ροκέ (κλικ στο g1 / c1), γίνεται η κίνηση. Αλλιώς δείχνονται για λίγο τα κομμάτια
   * ανάμεσα στα οποία διαλέγει ο χρήστης.
   */
  const [pickHint, setPickHint] = useState<number[]>([]);
  const oneClickMove = (sq: number) => {
    const color = pos.turn === 0 ? 'white' : 'black';
    if (movable !== 'both' && movable !== color) return;
    const cands = legal.filter((m) => moveTo(m) === sq);
    if (!cands.length) return;
    const castle = cands.find((m) => m & F_CASTLE);
    const froms = oneClickFroms(cands, board);
    if (castle || froms.length === 1) {
      const mine = castle ? [castle] : cands.filter((m) => moveFrom(m) === froms[0]);
      const m = mine[0];
      // προαγωγή: επιλογή κομματιού όπως στη μεταφορά με το ποντίκι
      if (mine.length > 1) setPromo({ from: moveFrom(m), to: sq });
      else props.onMove?.(moveFrom(m), m & F_C960 ? castleRookSquare(m) : sq, 0);
      return;
    }
    setPickHint(froms);
    setTimeout(() => setPickHint([]), 1200);
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (d) {
      const p = pointToSquare(e.clientX, e.clientY);
      if (!p) return;
      d.x = p.x;
      d.y = p.y;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
        d.moved = true;
        d.initX = p.x;
        d.initY = p.y;
        setDragging({ from: d.from, piece: d.piece, x: p.x, y: p.y });
      } else if (dragImgRef.current) {
        dragImgRef.current.style.transform = `translate(${p.x - d.initX}px, ${p.y - d.initY}px)`;
      }
    } else if (drawFrom) {
      const p = pointToSquare(e.clientX, e.clientY);
      if (p && p.sq >= 0 && p.sq !== drawTo) setDrawTo(p.sq);
    } else {
      const p = pointToSquare(e.clientX, e.clientY);
      const sq = p && p.sq >= 0 ? p.sq : -1;
      if (sq !== hoverRef.current) syncCursor(sq);
    }
  };

  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    if (drawFrom) {
      const p = pointToSquare(e.clientX, e.clientY);
      const to = p && p.sq >= 0 ? p.sq : drawFrom.sq;
      props.onShape?.({ color: drawFrom.color, from: drawFrom.sq, to });
      setDrawFrom(null);
      setDrawTo(null);
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    try {
      if (svgRef.current?.hasPointerCapture?.(d.pointerId)) svgRef.current.releasePointerCapture(d.pointerId);
    } catch {
      // ignore if capture already released
    }
    if (d.moved) setDragging(null);
    const p = pointToSquare(e.clientX, e.clientY);
    syncCursor(p && p.sq >= 0 ? p.sq : -1);
    if (!p || p.sq < 0) return;
    if (p.sq === d.from) {
      // απλό κλικ: μένει επιλεγμένο· δεύτερο κλικ στο ίδιο κομμάτι: σβήνουν η επιλογή και οι κινήσεις του
      if (d.again && !d.moved) setSelected(null);
      return;
    }
    // (η προ-κίνηση δεν αλλάζει τη θέση: το κομμάτι γυρίζει πίσω ως την ώρα του)
    if (d.moved && !canPre(d.piece)) dropped.current = { sq: p.sq, at: performance.now() };
    if (tryMove(d.from, p.sq)) setSelected(null);
  };

  const onPointerCancel = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (d.moved) setDragging(null);
    syncCursor(-1);
  };

  const squares = useMemo(() => {
    const out = [];
    if (!theme.boardImg) {
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = r * 16 + f;
          const [x, y] = sqXY(sq, flipped);
          const light = (r + f) % 2 === 1;
          out.push(<rect key={`s${sq}`} x={x} y={y} width={1} height={1} fill={light ? theme.light : theme.dark} />);
        }
      }
    }
    return out;
  }, [theme, flipped]);

  const highlights = [];
  if (lastMove && showLast) {
    for (const sq of [moveFrom(lastMove), moveTo(lastMove)]) {
      const [x, y] = sqXY(sq, flipped);
      highlights.push(<rect key={`l${sq}`} x={x} y={y} width={1} height={1} fill={theme.lastFrom} />);
    }
  }
  if (props.premove) {
    for (const sq of [props.premove.from, props.premove.to]) {
      const [x, y] = sqXY(sq, flipped);
      highlights.push(<rect key={`pm${sq}`} className="premove-sq" x={x} y={y} width={1} height={1} fill={PREMOVE_FILL} />);
    }
  }
  if (selected !== null) {
    const [x, y] = sqXY(selected, flipped);
    highlights.push(<rect key="sel" x={x} y={y} width={1} height={1} fill={theme.highlight} />);
  }
  if (checkSq >= 0) {
    const [x, y] = sqXY(checkSq, flipped);
    highlights.push(<rect key="check" x={x} y={y} width={1} height={1} fill={`url(#${uid}-check)`} />);
  }

  const coloredSquares = shapes
    .filter((s) => s.from === s.to)
    .map((s, i) => {
      const [x, y] = sqXY(s.from, flipped);
      return <circle key={`c${i}`} cx={x + 0.5} cy={y + 0.5} r={0.46} fill="none" stroke={SHAPE_COLORS[s.color] ?? SHAPE_COLORS.G} strokeWidth={0.07} />;
    });

  const pieceAt = (key: string, piece: number, x: number, y: number, extra?: Record<string, number>) => (
    <image key={key} href={pieceUrl(pieceSet, piece)} x={x} y={y} width={1} height={1} style={{ pointerEvents: 'none' }} {...extra} />
  );

  // κάτω τα αιχμαλωτισμένα κομμάτια που σβήνουν, πάνω τα κομμάτια της θέσης
  const pieces = (fading?.items ?? []).map((g, i) => pieceAt(`g${fading!.id}-${i}`, g.piece, g.x, g.y, { 'data-anim-fade': i }));
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = r * 16 + f;
      const p = board[sq];
      if (!p) continue;
      if (dragging && dragging.from === sq) continue;
      const [x, y] = sqXY(sq, flipped);
      pieces.push(pieceAt(`p${sq}`, p, x, y, { 'data-sq': sq }));
    }
  }

  // κίνηση με ένα κλικ χωρίς μοναδικό κομμάτι: κύκλοι στα κομμάτια που μπορούν να πάνε εκεί
  const picks = pickHint.map((sq) => {
    const [x, y] = sqXY(sq, flipped);
    return <circle key={`k${sq}`} cx={x + 0.5} cy={y + 0.5} r={0.46} fill="none" stroke="rgba(230,160,0,0.9)" strokeWidth={0.08} />;
  });

  const dotColor = selected !== null && canPre(board[selected]) ? PREMOVE_DOT : 'rgba(20,85,30,0.45)';
  const dots = [...(showDots ? targets : [])].map((sq) => {
    const [x, y] = sqXY(sq, flipped);
    const occupied = board[sq] !== 0;
    return occupied ? (
      <circle key={`t${sq}`} cx={x + 0.5} cy={y + 0.5} r={0.46} fill="none" stroke={dotColor} strokeWidth={0.08} />
    ) : (
      <circle key={`t${sq}`} cx={x + 0.5} cy={y + 0.5} r={0.16} fill={dotColor} />
    );
  });

  const arrow = (s: Shape, key: string, width: number, opacity = 1) => {
    const [x1, y1] = sqXY(s.from, flipped);
    const [x2, y2] = sqXY(s.to, flipped);
    const ax = x1 + 0.5;
    const ay = y1 + 0.5;
    const bx = x2 + 0.5;
    const by = y2 + 0.5;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (!len) return null;
    const ux = dx / len;
    const uy = dy / len;
    const head = 0.35;
    const ex = bx - ux * head * 0.95;
    const ey = by - uy * head * 0.95;
    const color = SHAPE_COLORS[s.color] ?? SHAPE_COLORS.G;
    return (
      <g key={key} opacity={opacity} style={{ pointerEvents: 'none' }}>
        <line x1={ax + ux * 0.18} y1={ay + uy * 0.18} x2={ex} y2={ey} stroke={color} strokeWidth={width} strokeLinecap="round" />
        <polygon points={`${bx},${by} ${ex - uy * head * 0.6},${ey + ux * head * 0.6} ${ex + uy * head * 0.6},${ey - ux * head * 0.6}`} fill={color} />
      </g>
    );
  };

  const badgeStyle = props.badge ? ((props.badge.cls && REVIEW_BADGE[props.badge.cls]) || BADGE[props.badge.nag]) : undefined;
  const badge =
    props.badge && badgeStyle
      ? (() => {
          const [x, y] = sqXY(props.badge.sq, flipped);
          const cx = x + 0.81;
          const cy = y + 0.19;
          return (
            <g className="move-badge" style={{ pointerEvents: 'none' }}>
              <rect x={cx - 0.17} y={cy - 0.17} width={0.34} height={0.34} rx={0.085} ry={0.085} fill={badgeStyle.fill} stroke="#fff" strokeWidth={0.025} />
              {badgeStyle.icon === 'only' ? (
                <rect x={cx - 0.08} y={cy - 0.08} width={0.16} height={0.16} rx={0.02} fill="none" stroke={badgeStyle.text} strokeWidth={0.036} />
              ) : badgeStyle.icon === 'check' ? (
                <path
                  d={`M ${cx - 0.085} ${cy + 0.005} L ${cx - 0.025} ${cy + 0.068} L ${cx + 0.095} ${cy - 0.068}`}
                  fill="none"
                  stroke={badgeStyle.text}
                  strokeWidth={0.04}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : badgeStyle.icon === 'book' ? (
                <path
                  d={`M ${cx} ${cy - 0.062} C ${cx - 0.04} ${cy - 0.088} ${cx - 0.085} ${cy - 0.082} ${cx - 0.105} ${cy - 0.062} V ${cy + 0.068} C ${cx - 0.085} ${cy + 0.048} ${cx - 0.04} ${cy + 0.042} ${cx} ${cy + 0.068} C ${cx + 0.04} ${cy + 0.042} ${cx + 0.085} ${cy + 0.048} ${cx + 0.105} ${cy + 0.068} V ${cy - 0.062} C ${cx + 0.085} ${cy - 0.082} ${cx + 0.04} ${cy - 0.088} ${cx} ${cy - 0.062} Z M ${cx} ${cy - 0.062} V ${cy + 0.068}`}
                  fill="none"
                  stroke={badgeStyle.text}
                  strokeWidth={0.026}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <text x={cx} y={cy + 0.005} fontSize={badgeStyle.sym.length > 1 ? 0.175 : 0.215} fontWeight={700} textAnchor="middle" dominantBaseline="central" fill={badgeStyle.text}>
                  {badgeStyle.sym}
                </text>
              )}
            </g>
          );
        })()
      : null;

  const arrows = shapes.filter((s) => s.from !== s.to).map((s, i) => arrow(s, `a${i}`, 0.15));
  // λεπτότερες μόνο οι δεύτερες γραμμές της μηχανής· τα βέλη της ανάλυσης (καλύτερη / απειλή / κίνηση) ίσα
  const hints = hintArrows.map((s, i) => (i === 0 || s.color !== 'E' ? arrow(s, `h${i}`, 0.13, 0.9) : arrow(s, `h${i}`, 0.08, 0.55)));
  if (drawFrom && drawTo !== null && drawTo !== drawFrom.sq) arrows.push(arrow({ color: drawFrom.color, from: drawFrom.sq, to: drawTo }, 'drawing', 0.15, 0.7));

  const coords = useMemo(() => {
    const out = [];
    if (coordinates) {
      const cLight = theme.coordLight ?? theme.light;
      const cDark = theme.coordDark ?? theme.dark;
      for (let i = 0; i < 8; i++) {
        const file = flipped ? 7 - i : i;
        const rank = flipped ? i : 7 - i;
        if (coordinates !== 'ranks')
          out.push(
            <text key={`f${i}`} x={i + 0.94} y={7.95} fontSize={0.2} textAnchor="end" fill={i % 2 === 0 ? cLight : cDark} style={{ pointerEvents: 'none', fontWeight: 600 }}>
              {'abcdefgh'[file]}
            </text>,
          );
        if (coordinates !== 'files')
          out.push(
            <text key={`r${i}`} x={0.05} y={i + 0.22} fontSize={0.2} fill={i % 2 === 0 ? cDark : cLight} style={{ pointerEvents: 'none', fontWeight: 600 }}>
              {rank + 1}
            </text>,
          );
      }
    }
    return out;
  }, [coordinates, flipped, theme]);

  const promoChoices = promo
    ? (() => {
        const white = pos.turn === 0;
        const [x, y0] = sqXY(promo.to, flipped);
        const down = y0 === 0;
        return [QUEEN, KNIGHT, ROOK, BISHOP].map((t, i) => {
          const y = down ? y0 + i : y0 - i;
          const piece = t | (white ? 0 : BLACK_BIT);
          return (
            <g
              key={t}
              className="promo-choice"
              onPointerDown={(e) => {
                e.stopPropagation();
                props.onMove?.(promo.from, promo.to, t);
                setPromo(null);
                setSelected(null);
              }}
            >
              <rect x={x} y={y} width={1} height={1} fill="#fafafa" stroke="#888" strokeWidth={0.02} />
              <image href={pieceUrl(pieceSet, piece)} x={x + 0.05} y={y + 0.05} width={0.9} height={0.9} />
            </g>
          );
        });
      })()
    : null;

  const svgStyle = theme.boardImg
    ? { backgroundImage: `url(${theme.boardImg})`, backgroundSize: '100% 100%' }
    : undefined;

  const svg = (
    <svg
      ref={svgRef}
      className="board"
      viewBox="0 0 8 8"
      style={svgStyle}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={() => syncCursor(-1)}
      onContextMenu={(e) => e.preventDefault()}
      role="img"
      aria-label={`Σκακιέρα: ${fen}`}
    >
      <defs>
        <radialGradient id={`${uid}-check`}>
          <stop offset="0%" stopColor="rgba(255,0,0,1)" />
          <stop offset="25%" stopColor="rgba(231,0,0,1)" />
          <stop offset="89%" stopColor="rgba(169,0,0,0)" />
          <stop offset="100%" stopColor="rgba(158,0,0,0)" />
        </radialGradient>
      </defs>
      {squares}
      {highlights}
      {coords}
      {coloredSquares}
      {pieces}
      {dots}
      {picks}
      {hints}
      {arrows}
      {badge}
      {dragging && (
        <image
          ref={dragImgRef}
          href={pieceUrl(pieceSet, dragging.piece)}
          x={dragging.x - 0.5}
          y={dragging.y - 0.5}
          width={1}
          height={1}
          style={{ pointerEvents: 'none' }}
        />
      )}
      {promo && <rect x={0} y={0} width={8} height={8} fill="rgba(0,0,0,0.35)" onPointerDown={(e) => { e.stopPropagation(); setPromo(null); }} />}
      {promoChoices}
    </svg>
  );

  if (activeFrame === 'none') return svg;
  return (
    <div className={`board-frame frame-${activeFrame}`}>
      {svg}
      {activeFrame === 'evergreen' && <EvergreenFrame />}
    </div>
  );
});

/** Τετράγωνο σε όνομα (για προσβασιμότητα / δοκιμές). */
export const sqName = squareName;
