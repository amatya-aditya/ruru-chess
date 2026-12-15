/** Game notation: main line, indented variations, comments, NAG symbols. */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { L } from '../i18n.ts';
import type { GameNode } from '../../core/game.ts';
import { NAG_QUALITY, isMoveNag, isPrefixNag, nagSymbol, qualityNag } from '../../core/nag.ts';
import { type GameController, useController } from '../gameModel.ts';

export type NotationStyle = 'figurine' | 'letters' | 'greek';

/** Colored highlight on moves: !! ! □ ?! ? ?? and (with analysis only) missed win. */
export type MoveMark = 'brilliant' | 'good' | 'only' | 'dubious' | 'mistake' | 'blunder' | 'missed';
const NAG_MARK: Partial<Record<string, MoveMark>> = { brilliant: 'brilliant', good: 'good', dubious: 'dubious', mistake: 'mistake', blunder: 'blunder' };

const FIGURINES: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
const GREEK: Record<string, string> = { K: 'Ρ', Q: 'Β', R: 'Π', B: 'Α', N: 'Ι' };

export function displaySan(san: string, style: NotationStyle): string {
  if (style === 'letters') return san;
  const map = style === 'figurine' ? FIGURINES : GREEK;
  return san.replace(/[KQRBN]/g, (c) => map[c] ?? c);
}

interface Props {
  ctrl: GameController;
  style: NotationStyle;
  onMoveContext?: (node: GameNode, x: number, y: number) => void;
  onEditComment?: (node: GameNode, before: boolean) => void;
  /** training mode: only moves up to the current one, without variations */
  hideFuture?: boolean;
  /** lesson mode: main line up to this ply (with its comments and variations), continuation hidden */
  revealPly?: number;
  /** clock times ([%clk]) and evaluations ([%eval]) inline in text (when hidden, they stay in the move tooltip) */
  showClocks?: boolean;
  showEvals?: boolean;
  /** classification of each move from full analysis (node id → color); otherwise, color comes from the NAG symbol */
  marks?: ReadonlyMap<number, MoveMark> | null;
}

export function Notation({ ctrl, style, onMoveContext, onEditComment, hideFuture, revealPly, showClocks = true, showEvals = true, marks }: Props) {
  useController(ctrl);
  const game = ctrl.game;
  const current = ctrl.node;
  const ref = useRef<HTMLDivElement>(null);
  // collapsed variations (▸): only the first move is shown; auto-expands when the current move is deeper inside
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  const onPath = new Set<number>();
  for (let n: GameNode | null = current; n; n = n.parent) onPath.add(n.id);
  const inside = (alt: GameNode) => onPath.has(alt.id) && current !== alt;
  // collapsing while the current move is inside: jumps to the first move of the variation, which stays visible
  const toggle = (alt: GameNode, shut: boolean) => {
    if (!shut && inside(alt)) ctrl.goTo(alt);
    setClosed((s) => {
      const next = new Set(s);
      if (shut) next.delete(alt.id);
      else next.add(alt.id);
      return next;
    });
  };
  const size = (n: GameNode): number => n.children.reduce((s, c) => s + size(c), 1);

  useEffect(() => {
    const el = ref.current?.querySelector('.move.current');
    el?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const moveSpan = (n: GameNode, force: boolean): ReactNode => {
    const white = n.whiteMoved(game.startTurn);
    const num = n.moveNumber(game.startFullmove, game.startTurn);
    const label = white ? `${num}.` : force ? `${num}...` : '';
    const moveNags = n.nags.filter(isMoveNag);
    const posNags = n.nags.filter((g) => !isMoveNag(g) && !isPrefixNag(g));
    const preNags = n.nags.filter(isPrefixNag);
    const quality = NAG_QUALITY[qualityNag(n.nags)];
    const mark = marks?.get(n.id) ?? (quality ? NAG_MARK[quality] : undefined);
    return (
      <Fragment key={n.id}>
        {n.preComment && (
          <span className="comment pre" onDoubleClick={() => onEditComment?.(n, true)}>
            {n.preComment}{' '}
          </span>
        )}
        {preNags.map((g) => (
          <span key={g} className="nag pos pre">
            {nagSymbol(g)}{' '}
          </span>
        ))}
        <span
          className={`move${n === current ? ' current' : ''}${n.isMainline() ? ' main' : ''}${quality ? ` q-${quality}` : ''}${mark ? ` mark m-${mark}` : ''}`}
          data-node-id={n.id}
          onClick={() => ctrl.goTo(n)}
          onContextMenu={(e) => {
            e.preventDefault();
            ctrl.goTo(n);
            onMoveContext?.(n, e.clientX, e.clientY);
          }}
          title={[n.evalText && `[%eval ${n.evalText}]`, n.clock && `⏱ ${n.clock}`].filter(Boolean).join('  ') || undefined}
        >
          {label && <span className="num">{label}</span>}
          <span className="san">
            {displaySan(n.san, style)}
            {moveNags.map((g) => (
              <span key={g} className="nag">
                {nagSymbol(g)}
              </span>
            ))}
          </span>
        </span>
        {posNags.map((g) => (
          <span key={g} className="nag pos">
            {nagSymbol(g)}
          </span>
        ))}
        {(n.comment || (showClocks && n.clock) || (showEvals && n.evalText)) && (
          <span className="comment" onDoubleClick={() => onEditComment?.(n, false)}>
            {showEvals && n.evalText && <span className="eval-tag">{formatEvalTag(n.evalText)}</span>}
            {showClocks && n.clock && <span className="clock-tag">⏱ {n.clock}</span>}
            {n.comment}
          </span>
        )}{' '}
      </Fragment>
    );
  };

  const line = (parent: GameNode, depth: number, firstForce: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    let n = parent;
    let force = firstForce;
    while (n.children.length) {
      const main = n.children[0];
      if (depth === 0 && revealPly !== undefined && main.ply > revealPly) {
        out.push(
          <span key="hidden" className="hidden-moves">
            …
          </span>,
        );
        break;
      }
      out.push(moveSpan(main, force));
      force = Boolean(main.comment);
      if (n.children.length > 1) {
        out.push(
          <div key={`v${main.id}`} className={`variations d${Math.min(depth + 1, 6)}`}>
            {n.children.slice(1).map((alt) => {
              const more = size(alt) - 1;
              const shut = more > 0 && closed.has(alt.id) && !inside(alt);
              return (
                <div key={alt.id} className={`variation${shut ? ' closed' : ''}`}>
                  {more > 0 && (
                    <button type="button" className="var-fold" onClick={() => toggle(alt, shut)} title={shut ? L('Άνοιγμα της βαριάντας', 'Expand the variation') : L('Κλείσιμο της βαριάντας', 'Collapse the variation')} aria-expanded={!shut}>
                      {shut ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                    </button>
                  )}
                  <span className="paren">(</span>
                  {moveSpan(alt, true)}
                  {shut ? (
                    <span className="var-more" onClick={() => toggle(alt, shut)}>
                      … +{more}{' '}
                    </span>
                  ) : (
                    line(alt, depth + 1, Boolean(alt.comment))
                  )}
                  <span className="paren">)</span>
                </div>
              );
            })}
          </div>,
        );
        force = true;
      }
      n = main;
    }
    return out;
  };

  const h = game.headers;
  if (hideFuture) {
    const path: GameNode[] = [];
    for (let n: GameNode | null = current; n && !n.isRoot; n = n.parent) path.unshift(n);
    return (
      <div className="notation" ref={ref}>
        <div className="mainline">
          {path.map((n, i) => moveSpan(n, i === 0 || Boolean(path[i - 1].comment)))}
          {current.children.length > 0 && <span className="hidden-moves">…</span>}
        </div>
      </div>
    );
  }
  return (
    <div className="notation" ref={ref}>
      {game.root.comment && (
        <div className="comment game-comment" onDoubleClick={() => onEditComment?.(game.root, false)}>
          {game.root.comment}
        </div>
      )}
      <div className="mainline">
        {line(game.root, 0, true)}
        <span className="result">{h.Result && h.Result !== '*' && (revealPly === undefined || !hasMainAfter(game.root, revealPly)) ? h.Result.replace('1/2-1/2', '½-½') : ''}</span>
      </div>
    </div>
  );
}

/** Is there a main-line move after this ply? */
function hasMainAfter(root: GameNode, ply: number): boolean {
  let n = root;
  while (n.children.length) n = n.children[0];
  return n.ply > ply;
}

function formatEvalTag(e: string): string {
  if (e.startsWith('#')) return e;
  const v = Number(e.split(',')[0]);
  if (!Number.isFinite(v)) return e;
  const pawns = e.includes(',') ? v / 100 : v;
  return (pawns > 0 ? '+' : '') + pawns.toFixed(2);
}

export interface MoveBox {
  node: GameNode;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface VerticalStepResult {
  node: GameNode;
  /** Preserved across consecutive ↑ / ↓ presses so navigation stays in the same horizontal column even when passing through a shorter line. */
  goalX: number;
}

/**
 * Visual line-by-line navigation in the notation (↓ / ↑):
 * Moves to the visual line directly below or above, picking the move closest to the same
 * horizontal position (X) and keeping a stable column (goalX) across consecutive presses. On the
 * first / last line it returns null (start and end stay bound to Home / End).
 */
export function pickNotationRowTarget(
  boxes: readonly MoveBox[],
  current: GameNode,
  dir: 1 | -1,
  goalX?: number,
): VerticalStepResult | null {
  if (!boxes.length) return null;

  const rows: Array<{ cy: number; h: number; items: MoveBox[] }> = [];
  for (const b of boxes) {
    const cy = (b.top + b.bottom) / 2;
    const h = Math.max(1, b.bottom - b.top);
    let row = rows.find((r) => Math.abs(cy - r.cy) <= Math.max(6, Math.min(h, r.h) * 0.5));
    if (!row) {
      row = { cy, h, items: [] };
      rows.push(row);
    }
    row.items.push(b);
  }
  rows.sort((a, b) => a.cy - b.cy);
  for (const r of rows) r.items.sort((a, b) => a.left - b.left);

  const rowIdx = rows.findIndex((r) => r.items.some((b) => b.node === current));
  if (rowIdx < 0) return null;
  const targetIdx = rowIdx + dir;
  if (targetIdx < 0 || targetIdx >= rows.length) return null;

  const curRow = rows[rowIdx].items;
  const targetRow = rows[targetIdx].items;
  const curBox = curRow.find((b) => b.node === current)!;

  const refX = goalX ?? (curBox.left + curBox.right) / 2;
  const score = (b: MoveBox) => {
    const edge = refX < b.left ? b.left - refX : refX > b.right ? refX - b.right : 0;
    const center = Math.abs((b.left + b.right) / 2 - refX);
    return [edge, center] as const;
  };
  let best = targetRow[0];
  let [bestEdge, bestCenter] = score(best);
  for (let i = 1; i < targetRow.length; i++) {
    const [edge, center] = score(targetRow[i]);
    if (edge < bestEdge || (edge === bestEdge && center < bestCenter)) {
      best = targetRow[i];
      bestEdge = edge;
      bestCenter = center;
    }
  }
  return { node: best.node, goalX: refX };
}

/** Measures visible moves inside the notation container and returns the move above/below. */
export function stepNotationRow(
  container: HTMLElement | null,
  root: GameNode,
  current: GameNode,
  dir: 1 | -1,
  goalX?: number,
): VerticalStepResult | null {
  if (!container || current.isRoot) return null;
  const byId = new Map<number, GameNode>();
  const stack: GameNode[] = [...root.children];
  while (stack.length) {
    const n = stack.pop()!;
    byId.set(n.id, n);
    for (const c of n.children) stack.push(c);
  }
  const boxes: MoveBox[] = [];
  for (const el of container.querySelectorAll<HTMLElement>('.move[data-node-id]')) {
    const node = byId.get(Number(el.dataset.nodeId));
    if (!node) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    boxes.push({ node, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  return pickNotationRowTarget(boxes, current, dir, goalX);
}
