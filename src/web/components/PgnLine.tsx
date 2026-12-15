/**
 * Lines from a PGN tree (comments, nested variations) where every move is clickable, letting the user
 * inspect an annotator's variations or a solution on the board. Also supports arrow navigation (`pgnStep`, `VariationChooser`).
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { GameNode } from '../../core/game.ts';
import { isMoveNag, nagSymbol } from '../../core/nag.ts';
import { L } from '../i18n.ts';
import { displaySan, type NotationStyle } from './Notation.tsx';

/**
 * Tree arrow navigation: → next move in line, ← previous move, ↓ next alternative for the same move
 * (cycles including the main line), ↑ back to the parent line where the variation started (one level).
 */
export function pgnStep(n: GameNode, key: string): GameNode {
  if (key === 'ArrowRight') return n.children[0] ?? n;
  if (key === 'ArrowLeft') return n.parent ?? n;
  if (key === 'ArrowDown') {
    const sibs = n.parent?.children ?? [n];
    return sibs[(sibs.indexOf(n) + 1) % sibs.length];
  }
  if (key === 'ArrowUp') {
    let x = n;
    while (x.parent && x.parent.children[0] === x) x = x.parent;
    return x.parent ? x.parent.children[0] : n;
  }
  return n;
}

/** Start of the outermost variation containing the node (null: the node is on the main line). */
export function variationRoot(n: GameNode): GameNode | null {
  if (n.isMainline()) return null;
  let v = n;
  while (v.parent && !v.parent.isMainline()) v = v.parent;
  return v;
}

/** Move number and side to move from the position before the move. */
function numberOf(n: GameNode): { num: number; white: boolean } {
  const f = (n.parent?.fen ?? '').split(' ');
  return { num: Number(f[5]) || 1, white: f[1] !== 'b' };
}

/** "14.Rfd1", "13…bxc5" (black move numbers shown only when requested), with move symbols. */
function moveLabel(n: GameNode, force: boolean, style: NotationStyle): string {
  const { num, white } = numberOf(n);
  return `${white ? `${num}.` : force ? `${num}…` : ''}${displaySan(n.san, style)}${n.nags.filter(isMoveNag).map(nagSymbol).join('')}`;
}

/**
 * Variation chooser, matching the game window: pressing → at a branch shows candidate
 * moves with their continuations. ↑ ↓ select, Enter / → continue, Esc / ← cancel, 1-9 direct pick. Keeps
 * focus while open so arrow keys do not leak to the screen behind; closes on any other key.
 */
export function VariationChooser({
  node,
  onPick,
  onClose,
  style = 'letters',
  ahead = () => 4,
  note,
}: {
  /** branching position: choices are its continuations */
  node: GameNode;
  onPick: (n: GameNode) => void;
  onClose: () => void;
  style?: NotationStyle;
  /** how many moves after the choice are shown (e.g. excluding game moves not yet revealed) */
  ahead?: (c: GameNode) => number;
  /** short label next to the move (e.g. "game") */
  note?: (c: GameNode) => string;
}) {
  const opts = node.children;
  const [index, setIndex] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  // on close, restore previous focus unless the user clicked elsewhere
  const [before] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(
    () => () => {
      const a = document.activeElement;
      if (before?.isConnected && (!a || a === document.body)) before.focus();
    },
    [before],
  );
  useEffect(() => {
    box.current?.querySelectorAll('button')[index]?.focus();
  }, [index]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') setIndex((i) => (i + (k === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length);
    else if (k === 'Enter' || k === 'ArrowRight') onPick(opts[index]);
    else if (k === 'Escape' || k === 'ArrowLeft') onClose();
    else if (/^[1-9]$/.test(k) && Number(k) <= opts.length) onPick(opts[Number(k) - 1]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      ref={box}
      className="var-chooser"
      role="listbox"
      aria-label={L('Υποψήφιες κινήσεις', 'Candidate moves')}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onClose();
      }}
    >
      <div className="var-title">{L('Υποψήφιες κινήσεις', 'Candidate moves')}</div>
      {opts.map((c, i) => {
        const cont: string[] = [];
        for (let x = c.children[0], k = 0; x && k < ahead(c); x = x.children[0], k++) cont.push(moveLabel(x, false, style));
        const tag = note?.(c);
        return (
          <button key={c.id} type="button" role="option" aria-selected={i === index} className={i === index ? 'on' : ''} onMouseEnter={() => setIndex(i)} onClick={() => onPick(c)}>
            <b>{moveLabel(c, true, style)}</b>
            {tag && <span className="var-note">{tag}</span>} <span className="cont">{cont.join(' ')}</span>
          </button>
        );
      })}
      <div className="var-hint">↑ ↓ · Enter · Esc</div>
    </div>
  );
}

export function PgnLine({
  first,
  withFirstAlts = false,
  current,
  onPick,
  style = 'letters',
}: {
  /** first move of the line */
  first: GameNode;
  /** also include alternatives to the first move (e.g. full solution from the root) */
  withFirstAlts?: boolean;
  current?: GameNode | null;
  onPick: (n: GameNode) => void;
  style?: NotationStyle;
}) {
  const move = (n: GameNode, force: boolean): ReactNode => {
    const { num, white } = numberOf(n);
    const label = white ? `${num}.` : force ? `${num}…` : '';
    return (
      <span key={`m${n.id}`} className="tx-mvw">
        {label && <span className="mn">{label}</span>}
        <button type="button" className={`tx-mv${n === current ? ' is-cur' : ''}`} onClick={() => onPick(n)} aria-current={n === current ? 'step' : undefined}>
          {displaySan(n.san, style)}
          {n.nags.filter(isMoveNag).map(nagSymbol).join('')}
        </button>
      </span>
    );
  };
  const line = (start: GameNode, withAlts: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    let force = true;
    for (let n: GameNode | undefined = start; n; n = n.children[0]) {
      if (n.preComment) out.push(<span key={`p${n.id}`} className="tx-sol-c">{n.preComment}</span>);
      out.push(move(n, force));
      force = false;
      if (n.comment) {
        out.push(
          <span key={`c${n.id}`} className="tx-sol-c">
            {n.comment}
          </span>,
        );
        force = true;
      }
      // alternatives for this move (for the first move only if requested)
      const parent: GameNode | null = n.parent;
      if (parent && parent.children[0] === n && parent.children.length > 1 && (n !== start || withAlts)) {
        for (const alt of parent.children.slice(1))
          out.push(
            <span key={`v${alt.id}`} className="tx-sol-v">
              {line(alt, false)}
            </span>,
          );
        force = true;
      }
    }
    return out;
  };
  return <span className="tx-sol pgn-line">{line(first, withFirstAlts)}</span>;
}
