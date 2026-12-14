/**
 * Γράφημα αξιολόγησης παρτίδας (από [%eval] ή από την πλήρη ανάλυση): κλικ → η κίνηση, tooltip με την κίνηση και την
 * αξιολόγηση, κουκκίδες στα σύμβολα, διαχωριστικά φάσεων και × για απόκρυψη. Όσο τρέχει η ανάλυση (`live`) οι θέσεις
 * χωρίς τιμή μένουν κενές, ώστε το γράφημα να γεμίζει σταδιακά (από δεξιά, όπως αναλύει ο server).
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import { winChance } from './EnginePanel.tsx';
import { L, language } from '../i18n.ts';

export interface EvalPoint {
  cp: number | null;
  mate: number | null;
  /** σήμανση: 1 ?!, 2 ?, 3 ??, 4 !, 5 !!, 6 □ (μοναδική) */
  mark?: number;
}

/** Η τάξη χρώματος (--q-*) κάθε σήμανσης. */
const MARK_Q = ['', 'dubious', 'mistake', 'blunder', 'good', 'brilliant', 'only'];

/** «+3,2», «−0,4», «#3», «−#2» (από την πλευρά των λευκών). */
export function graphEval(p: EvalPoint): string {
  if (p.mate !== null) return p.mate < 0 ? `−#${-p.mate}` : `#${p.mate}`;
  const v = (p.cp ?? 0) / 100;
  const s = `${v > 0.04 ? '+' : v < -0.04 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
  return language() === 'el' ? s.replace('.', ',') : s;
}

interface Props {
  points: Array<EvalPoint | null>;
  current: number;
  onSelect: (ply: number) => void;
  /** η κίνηση κάθε σημείου για το tooltip («24. Qxh7??») */
  labels?: string[];
  /** διαχωριστικά φάσεων: το σημείο όπου αρχίζει η φάση και το όνομά της */
  phases?: Array<{ at: number; label: string }>;
  /** ανάλυση σε εξέλιξη: χωρίς τιμή = κενό (όχι 0,00) */
  live?: boolean;
  onClose?: () => void;
}

export function EvalGraph({ points, current, onSelect, labels, phases = [], live, onClose }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  if (n < 2) return null;
  const W = 600;
  const H = 90;
  const x = (i: number) => (i / (n - 1)) * W;
  const wc = (p: EvalPoint | null) => (p ? winChance(p.cp, p.mate) : 0.5);
  const y = (p: EvalPoint | null) => (1 - wc(p)) * H;
  // γραμμή, μαύρα πάνω από αυτήν και λευκά κάτω (όπως η μπάρα αξιολόγησης)· στο live κάθε συνεχές κομμάτι χωριστά
  let line = '';
  let top = '';
  let bottom = '';
  let seg: number[] = [];
  const flush = () => {
    if (!seg.length) return;
    const pts = seg.map((i) => `${x(i).toFixed(1)},${y(points[i]).toFixed(1)}`).join(' L');
    const x0 = x(seg[0]).toFixed(1);
    const x1 = x(seg[seg.length - 1]).toFixed(1);
    line += ` M${pts}`;
    top += ` M${x0},0 L${pts} L${x1},0 Z`;
    bottom += ` M${x0},${H} L${pts} L${x1},${H} Z`;
    seg = [];
  };
  points.forEach((p, i) => {
    if (live && !p) flush();
    else seg.push(i);
  });
  flush();
  const indexAt = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))));
  };
  const pctX = (i: number) => (i / (n - 1)) * 100;
  const hp = hover !== null ? points[hover] : null;
  const tip = hover !== null && hover > 0 ? `${labels?.[hover] ?? ''}${hp ? `  ${graphEval(hp)}` : ''}`.trim() : hover === 0 ? L('Αρχική θέση', 'Start position') : '';
  return (
    <div className={`eval-graph-wrap${live ? ' live' : ''}`}>
      <svg
        className="eval-graph"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onClick={(e) => onSelect(indexAt(e))}
        onMouseMove={(e) => setHover(indexAt(e))}
        onMouseLeave={() => setHover(null)}
      >
        <path d={top} className="eg-black" />
        <path d={bottom} className="eg-white" />
        <path d={line} className="eg-line" fill="none" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="eg-mid" />
        {phases.map((ph) => (
          <line key={ph.at} x1={x(ph.at)} x2={x(ph.at)} y1={0} y2={H} className="eg-phase" />
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="eg-hover" />}
        {current >= 0 && current < n && <line x1={x(current)} x2={x(current)} y1={0} y2={H} className="eg-cursor" />}
      </svg>
      {/* σε HTML, ώστε να μένουν στρογγυλές όσο κι αν τεντωθεί το γράφημα */}
      {points.map((p, i) =>
        p?.mark ? <span key={i} className={`eg-dot q-${MARK_Q[p.mark]}${p.mark === 3 || p.mark === 5 ? ' big' : ''}`} style={{ left: `${pctX(i)}%`, top: `${(1 - wc(p)) * 100}%` }} /> : null,
      )}
      {phases.map((ph) => (
        <span key={ph.at} className="eg-phase-label" style={{ left: `${pctX(ph.at)}%` }}>
          {ph.label}
        </span>
      ))}
      {tip && (
        <div className="eg-tip" style={{ left: `${pctX(hover!)}%`, transform: `translateX(-${pctX(hover!)}%)` }}>
          {tip}
        </div>
      )}
      {onClose && (
        <button className="eg-close" onClick={onClose} title={L('Απόκρυψη γραφήματος (Προβολή → Γράφημα αξιολόγησης)', 'Hide the graph (View → Evaluation graph)')} aria-label={L('Απόκρυψη γραφήματος', 'Hide the graph')}>
          <X size={12} />
        </button>
      )}
    </div>
  );
}
