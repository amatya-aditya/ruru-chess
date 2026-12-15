/**
 * Live board (Watch Live): the game window receives moves from the server (SSE `/api/watch/live`)
 * and appends them to the main line. The user's variations, comments, and engine stay intact; if the user is
 * at the latest live move, it follows new ones: when several arrive at once, they play one by one with the board
 * animation (more than `STEP_MAX` or in a hidden window: jump). When the game ends, the connection closes
 * and the board remains.
 */
import { useEffect, useRef, useState } from 'react';
import { liveClocks, mergeLive, pathBetween, type LiveClocks } from '../../core/live.ts';
import { parseGames } from '../../core/pgn.ts';
import type { GameNode } from '../../core/game.ts';
import type { GameController } from '../gameModel.ts';
import { L } from '../i18n.ts';
import { useApp } from '../store.ts';

/** Up to this many queued plies are played one by one; more (e.g. returning after a while): jump to the latest. */
const STEP_MAX = 6;
/** pause after each move's animation so it is visible before the next */
const STEP_PAUSE_MS = 450;

/** Source of the live game: a Lichess game (`game`) or a game from a broadcast round (`round` + `game`). */
export interface LiveSource {
  game: string;
  round?: string;
}

export interface LiveState {
  status: 'connecting' | 'live' | 'ended' | 'error';
  /** server error code (rate, auth, notfound, busy, disabled, net) */
  error?: string;
  clocks: LiveClocks | null;
  /** timestamp of the last state update (the active player's clock counts down from here) */
  at: number;
  /** moves in the live line */
  plies: number;
}

export function liveError(code: string | undefined): string {
  switch (code) {
    case 'rate':
      return L('Το Lichess ζήτησε να περιμένουμε ένα λεπτό.', 'Lichess asked us to wait a minute.');
    case 'auth':
      return L('Τα τουρνουά θέλουν «Σύνδεση με Lichess».', 'Tournaments need “Connect Lichess”.');
    case 'notfound':
      return L('Η παρτίδα δεν βρέθηκε στο Lichess.', 'The game was not found on Lichess.');
    case 'busy':
      return L('Πάρα πολλές live σκακιέρες ανοιχτές· κλείσε κάποια.', 'Too many live boards open; close one.');
    case 'disabled':
      return L('Τα Ζωντανά είναι κλειστά στις ρυθμίσεις.', 'Watch Live is turned off in the settings.');
    default:
      return L('Δεν υπάρχει σύνδεση με το Lichess.', 'No connection to Lichess.');
  }
}

/** Remaining time for each side right now (the active player's clock runs while the game is live). */
export function liveRemaining(st: LiveState, side: 'w' | 'b', now = Date.now()): number | null {
  const c = st.clocks;
  const v = c?.[side];
  if (v === null || v === undefined) return null;
  // on Lichess, the clock starts after both players have made their first move
  if (st.status !== 'live' || c!.turn !== side || st.plies < 2) return v;
  return Math.max(0, v - (now - st.at));
}

/** Mainline node at this ply (the tree is new after "Undo"). */
function mainAt(ctrl: GameController, ply: number): GameNode {
  let n = ctrl.game.root;
  while (n.ply < ply && n.children.length) n = n.children[0];
  return n;
}

export function useLive(src: LiveSource | undefined, ctrl: GameController): { state: LiveState | null; retry: () => void; toLive: (() => void) | null; newMoves: number; latestMove: string | null } {
  const [state, setState] = useState<LiveState | null>(src ? { status: 'connecting', clocks: null, at: 0, plies: 0 } : null);
  const [seq, setSeq] = useState(0);
  const [newMoves, setNewMoves] = useState(0);
  const end = useRef<GameNode | null>(null);
  const [, setTick] = useState(0);
  /** playback: last shown move (null: not playing) and timer for the next one */
  const shown = useRef<GameNode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const liveTarget = () => (end.current ? mainAt(ctrl, end.current.ply) : null);
  /** user is still following playback: at the shown move, or further ahead on the live line via arrow keys */
  const following = () => {
    const s = shown.current;
    if (!s) return false;
    if (ctrl.node === s) return true;
    const t = liveTarget();
    return t !== null && pathBetween(s, ctrl.node) !== null && pathBetween(ctrl.node, t) !== null;
  };

  /** Advance one move toward the end of the live line and, if more remain, schedule the next after the animation and a pause. */
  const step = () => {
    timer.current = undefined;
    const target = liveTarget();
    const path = target && following() ? pathBetween(ctrl.node, target) : [];
    // reached the end, or the user navigated to another move: leave them there
    if (!target || path?.length === 0) {
      shown.current = null;
      return;
    }
    // null: live line changed earlier (broadcast correction); many at once or hidden window: jump
    const next = !path || path.length > STEP_MAX || document.hidden ? target : path[0];
    shown.current = next === target ? null : next;
    ctrl.goTo(next);
    if (shown.current) timer.current = setTimeout(step, (useApp.getState().settings?.animationMs ?? 250) + STEP_PAUSE_MS);
  };
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    shown.current = null;
  };

  useEffect(() => {
    if (!src) return;
    setState((s) => ({ clocks: null, at: 0, plies: 0, ...s, status: 'connecting', error: undefined }));
    // (from "Retry" / "Refresh": also reconnects the server to Lichess if its stream froze)
    const qs = new URLSearchParams({ game: src.game, ...(src.round ? { round: src.round } : {}), ...(seq ? { fresh: '1' } : {}) });
    const es = new EventSource(`/api/watch/live?${qs}`);
    es.addEventListener('game', (ev) => {
      const snap = JSON.parse((ev as MessageEvent<string>).data) as { pgn: string; ended: boolean; at: number };
      const parsed = parseGames(snap.pgn)[0];
      if (!parsed) return;
      // (with no moves while the board already has live moves: empty reconnect; otherwise the end of the live
      // line would become the starting position and the board would stop following new moves)
      if (!parsed.game.root.children.length && end.current && !end.current.isRoot) return;
      const first = !end.current;
      const prevPly = end.current?.ply ?? 0;
      const atEnd = first || ctrl.node === mainAt(ctrl, prevPly) || following();
      if (ctrl.game.root.fen !== parsed.game.root.fen) {
        // custom starting position (game from position): keep the live game as-is
        stop();
        ctrl.load(parsed.game);
        let n = ctrl.game.root;
        while (n.children.length) n = n.children[0];
        end.current = n;
        ctrl.goTo(n);
        setNewMoves(0);
      } else {
        const r = mergeLive(ctrl.game, parsed.game);
        end.current = r.end;
        if (r.changed) ctrl.emit();
        // on open, jump straight to the current position; afterwards animate new moves one by one (queued if already playing)
        if (atEnd && ctrl.node !== r.end) {
          setNewMoves(0);
          if (first) ctrl.goTo(r.end);
          else if (timer.current === undefined) {
            shown.current = ctrl.node;
            step();
          }
        } else if (!atEnd && r.end.ply > prevPly) {
          setNewMoves((c) => c + (r.end.ply - prevPly));
        }
      }
      setState({ status: snap.ended ? 'ended' : 'live', clocks: liveClocks(end.current, ctrl.game.headers), at: snap.at, plies: end.current.ply });
      if (snap.ended) es.close();
    });
    es.addEventListener('fail', (ev) => {
      const { code } = JSON.parse((ev as MessageEvent<string>).data) as { code: string };
      es.close();
      setState((s) => ({ clocks: null, at: 0, plies: 0, ...s, status: 'error', error: code }));
    });
    // EventSource reconnects on its own; if it gave up (e.g. server returned an error), report connection error
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) setState((s) => (s?.status === 'ended' || s?.status === 'error' ? s : { clocks: null, at: 0, plies: 0, ...s, status: 'error', error: 'net' }));
    };
    return () => {
      es.close();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src?.game, src?.round, seq]);

  // clock of the side to move
  const ticking = state?.status === 'live' && state.clocks !== null;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [ticking]);

  const liveEnd = liveTarget();
  const atLive = Boolean(liveEnd && (ctrl.node === liveEnd || following()));
  useEffect(() => {
    if (atLive && newMoves) setNewMoves(0);
  }, [atLive, newMoves]);
  const latestMove =
    liveEnd && !liveEnd.isRoot
      ? `${liveEnd.moveNumber(ctrl.game.startFullmove, ctrl.game.startTurn)}${liveEnd.whiteMoved(ctrl.game.startTurn) ? '.' : '…'}${liveEnd.san}`
      : null;
  // while moves are animating, hide "Go to live" (it would flicker on every move)
  const toLive =
    liveEnd && !atLive
      ? () => {
          stop();
          setNewMoves(0);
          ctrl.goTo(liveEnd);
        }
      : null;
  return { state, retry: () => setSeq((x) => x + 1), toLive, newMoves: atLive ? 0 : newMoves, latestMove };
}
