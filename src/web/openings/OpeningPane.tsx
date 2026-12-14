/**
 * Καρτέλα «Θεωρία» της σκακιέρας: η θεωρία του Wikibooks για τη θέση, ή οι ονομασμένες γραμμές ECO που περνούν από
 * αυτήν (π.χ. όλες οι γραμμές της Γαλλικής όταν η παρτίδα είναι στο 1. e4 e6)· κλικ σε γραμμή: παίζεται στη σκακιέρα.
 */
import { useMemo } from 'react';
import { linesFrom } from '../../core/openingTree.ts';
import { useEcoBook } from '../eco.ts';
import { L, fmtNum } from '../i18n.ts';
import { useApp } from '../store.ts';
import { setUiLater } from '../tactics/store.ts';
import { FontSize, Theory } from './Theory.tsx';

const SHOWN = 200;

/** ['Nf3', 'd6'] από την 2η κίνηση του λευκού → «2. Nf3 d6» */
const restText = (rest: string[], ply: number): string => rest.map((m, i) => ((ply + i) % 2 ? (i ? m : `${Math.floor((ply + i) / 2) + 1}... ${m}`) : `${(ply + i) / 2 + 1}. ${m}`)).join(' ');

/** `opening`: η ετικέτα Opening της παρτίδας· όταν υπάρχει, οι γραμμές περιορίζονται στο άνοιγμά της (π.χ. όλη η Γαλλική). */
export function OpeningPane({ moves, opening, onPlay }: { moves: string[]; opening?: string; onPlay: (sans: string[]) => void }) {
  const view = useApp((s) => ((s.settings?.ui as Record<string, unknown> | undefined)?.boardOpeningView === 'lines' ? 'lines' : 'theory'));
  const book = useEcoBook();
  const key = moves.join(' ');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const family = opening?.split(':')[0].trim() ?? '';
  const lines = useMemo(() => {
    const all = book ? linesFrom(book.entries, moves) : [];
    const own = family ? all.filter((l) => l.info.name.split(':')[0].trim() === family) : [];
    return own.length ? own : all;
  }, [book, key, family]);

  return (
    <div className="opx-pane">
      <div className="opx-theory-head">
        <div className="kb-sgc" role="tablist">
          <button type="button" role="tab" aria-selected={view === 'theory'} onClick={() => setUiLater({ boardOpeningView: 'theory' })}>
            {L('Θεωρία', 'Theory')}
          </button>
          <button type="button" role="tab" aria-selected={view === 'lines'} onClick={() => setUiLater({ boardOpeningView: 'lines' })}>
            {L('Γραμμές', 'Lines')} <span className="faint">{fmtNum(lines.length)}</span>
          </button>
        </div>
        {view === 'theory' && <FontSize />}
      </div>
      {view === 'theory' ? (
        <Theory moves={moves} head={false} />
      ) : !lines.length ? (
        <p className="faint small">{L('Καμία ονομασμένη γραμμή από αυτή τη θέση.', 'No named lines from this position.')}</p>
      ) : (
        <div className="opx-lines" role="list">
          {lines.slice(0, SHOWN).map(({ info, rest }) => (
            <button
              key={info.name + info.pgn}
              type="button"
              role="listitem"
              disabled={!rest.length}
              onClick={() => onPlay(rest)}
              title={rest.length ? L('Παίξε τη γραμμή στη σκακιέρα', 'Play the line on the board') : undefined}
            >
              <span className="opx-line-name">
                <span className="faint">{info.eco}</span> {info.name}
              </span>
              <span className="opx-moves small">{rest.length ? restText(rest, moves.length) : L('(εδώ)', '(here)')}</span>
            </button>
          ))}
          {lines.length > SHOWN && (
            <p className="faint small">
              {L(`…και ${fmtNum(lines.length - SHOWN)} ακόμη· παίξε μερικές κινήσεις για να τις περιορίσεις.`, `…and ${fmtNum(lines.length - SHOWN)} more; play a few moves to narrow them down.`)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
