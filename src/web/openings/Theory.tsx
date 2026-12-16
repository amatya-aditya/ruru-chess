/**
 * Θεωρία από το Wikibooks «Chess Opening Theory» (CC BY-SA): μία σελίδα ανά θέση, με τίτλο τη σειρά κινήσεων. Αν η θέση
 * δεν έχει σελίδα, ανεβαίνει έως 4 μισοκινήσεις στην πλησιέστερη που έχει.
 */
import { useEffect, useState } from 'react';
import { AArrowDown, AArrowUp, ExternalLink } from 'lucide-react';
import { wikibooksTitle, wikibooksUrl } from '../../core/openingTree.ts';
import { ApiError, api } from '../api.ts';
import { L } from '../i18n.ts';
import { useApp } from '../store.ts';
import { setUiLater } from '../tactics/store.ts';
import './openings.css';

interface Page {
  title: string;
  paragraphs: string[];
  plies: number;
}

/** Τα κείμενα των παραγράφων της σελίδας, χωρίς πίνακες, πλαίσια και σημειώσεις [1]. */
function paragraphs(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('.mw-parser-output > p')]
    .map((p) => (p.textContent ?? '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 1);
}

const cache = new Map<string, Page | null>();

async function load(moves: string[]): Promise<Page | null> {
  for (let back = 0; back <= 4 && back <= moves.length; back++) {
    const title = wikibooksTitle(moves.slice(0, moves.length - back));
    if (!cache.has(title)) {
      const r = await api.get<{ parse?: { title: string; text: string } } | null>(`/api/online/wikibooks?title=${encodeURIComponent(title)}`);
      const ps = r?.parse ? paragraphs(r.parse.text) : [];
      cache.set(title, ps.length ? { title: r!.parse!.title, paragraphs: ps, plies: moves.length - back } : null);
    }
    const hit = cache.get(title);
    if (hit) return hit;
  }
  return null;
}

/** Μέγεθος γραμμάτων της θεωρίας (ui.theoryFont) με κουμπιά Α−/Α+. */
export function FontSize() {
  const size = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.theoryFont as number | undefined) ?? 13;
  const step = (d: number) => setUiLater({ theoryFont: Math.min(24, Math.max(10, size + d)) });
  return (
    <span className="opx-theory-size">
      <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={size <= 10} title={L('Μικρότερα γράμματα', 'Smaller text')} aria-label={L('Μικρότερα γράμματα', 'Smaller text')}>
        <AArrowDown size={16} />
      </button>
      <button type="button" className="icon-btn" onClick={() => step(1)} disabled={size >= 24} title={L('Μεγαλύτερα γράμματα', 'Larger text')} aria-label={L('Μεγαλύτερα γράμματα', 'Larger text')}>
        <AArrowUp size={16} />
      </button>
    </span>
  );
}

export function Theory({ moves, head = true }: { moves: string[]; head?: boolean }) {
  const size = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.theoryFont as number | undefined) ?? 13;
  const key = moves.join(' ');
  const [state, setState] = useState<{ key: string; page?: Page | null; error?: string }>({ key: '' });
  useEffect(() => {
    let alive = true;
    load(key ? key.split(' ') : []).then(
      (page) => alive && setState({ key, page }),
      (e) => alive && setState({ key, error: e instanceof ApiError && e.status === 403 ? L('Οι online αναζητήσεις είναι κλειστές στις ρυθμίσεις.', 'Online lookups are off in settings.') : L('Δεν φορτώθηκε η θεωρία.', 'Could not load theory.') }),
    );
    return () => {
      alive = false;
    };
  }, [key]);

  const ready = state.key === key;
  return (
    <section className="opx-theory" style={{ fontSize: size }}>
      {head && (
        <div className="opx-theory-head">
          <h4>{L('Θεωρία', 'Theory')}</h4>
          <FontSize />
        </div>
      )}
      {!ready ? (
        <p className="faint small">{L('Φόρτωση…', 'Loading…')}</p>
      ) : state.error ? (
        <p className="faint small">{state.error}</p>
      ) : !state.page ? (
        <p className="faint small">{L('Δεν υπάρχει σελίδα θεωρίας για αυτή τη θέση.', 'No theory page for this position.')}</p>
      ) : (
        <>
          {state.page.plies < moves.length && <p className="faint small">{L('Από την πλησιέστερη θέση με σελίδα:', 'From the nearest position with a page:')}</p>}
          {state.page.paragraphs.slice(0, 6).map((t, i) => (
            <p key={i}>
              {t}
            </p>
          ))}
          <a className="faint small" href={wikibooksUrl(state.page.title)} target="_blank" rel="noreferrer">
            Wikibooks · CC BY-SA <ExternalLink size={12} aria-hidden />
          </a>
        </>
      )}
    </section>
  );
}
