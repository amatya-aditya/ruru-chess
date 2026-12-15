/**
 * Download the scanned-books pack (server: books/scanpack.ts): the image reader handles scanned books much
 * better than Windows OCR. `hint`: shown below "Choose PDF..." (and "installed" when present); `offer`: shown on
 * an OCR-read book card only while the pack is missing. Non-Windows without a downloadable archive: only a
 * gentle note in `hint` (nothing in `offer`: the card error already states what is missing).
 */
import { useEffect, useState } from 'react';
import { Check, Download, ScanSearch } from 'lucide-react';
import { api, onServerEvent } from '../api.ts';
import { L, fmtBytes } from '../i18n.ts';
import { reportError } from '../store.ts';

interface PackState {
  status: 'downloading' | 'installing' | 'done' | 'error';
  got: number;
  total: number;
  error?: string;
  vcRedist?: boolean;
}
interface PackInfo {
  supported: boolean;
  installed: boolean;
  /** server OS-architecture, e.g. `win32-x64`, `linux-x64` */
  target?: string;
  bytes: number;
  vcRedistUrl: string | null;
  ramGB: number;
  state: PackState | null;
  /** the page layout model, downloaded on its own for packs without it */
  layout?: { installed: boolean; bytes: number; state: PackState | null };
}

export function ScanPack({ variant }: { variant: 'hint' | 'offer' }) {
  const [info, setInfo] = useState<PackInfo | null>(null);

  useEffect(() => {
    api
      .get<PackInfo>('/api/book/scanpack')
      .then(setInfo)
      .catch(() => {});
    const off = onServerEvent('scanPack', (s: PackState | null) => setInfo((i) => (i ? { ...i, state: s, installed: i.installed || s?.status === 'done' } : i)));
    const offLayout = onServerEvent('scanPackLayout', (s: PackState | null) =>
      setInfo((i) => (i?.layout ? { ...i, layout: { ...i.layout, state: s, installed: i.layout.installed || s?.status === 'done' } } : i)),
    );
    return () => {
      off();
      offLayout();
    };
  }, []);

  if (!info) return null;
  const win = info.target?.startsWith('win32') ?? true;
  // (on Windows as before: if no pack exists for this machine, show nothing)
  if (!info.supported && win) return null;
  const st = info.state;
  if (info.installed && st?.status !== 'done') {
    return variant === 'hint' ? (
      <>
        <p className="scanpack ok">
          <Check size={14} aria-hidden /> {L('Βελτιωμένη ανάγνωση σκαναρισμένων: εγκατεστημένη', 'Improved reading of scanned books: installed')}
        </p>
        {info.layout && <LayoutAddon layout={info.layout} onState={(s) => setInfo((i) => (i?.layout ? { ...i, layout: { ...i.layout, state: s } } : i))} />}
      </>
    ) : null;
  }
  if (!info.supported) {
    const mac = info.target?.startsWith('darwin');
    return variant === 'hint' ? (
      <p className="scanpack muted">
        {mac
          ? L(
              `Στο macOS (Intel) τα σκαναρισμένα βιβλία διαβάζονται με το ενσωματωμένο OCR του macOS (χωρίς πρόσθετη λήψη).`,
              `On Intel macOS, scanned books are read with built-in macOS OCR (no extra download needed).`,
            )
          : L(
              `Η ανάγνωση σκαναρισμένων βιβλίων δεν διατίθεται ακόμη για αυτό το λειτουργικό (${info.target}). Τα ψηφιακά PDF και τα EPUB διαβάζονται κανονικά.`,
              `Reading scanned books is not yet available for this system (${info.target}). Digital PDFs and EPUBs work normally.`,
            )}
      </p>
    ) : null;
  }

  const busy = st?.status === 'downloading' || st?.status === 'installing';
  const start = () => {
    api
      .post<PackState>('/api/book/scanpack/install', {})
      .then((s) => setInfo((i) => (i ? { ...i, state: s } : i)))
      .catch(reportError);
  };

  let status = '';
  if (st?.status === 'downloading') status = `${L('Λήψη', 'Downloading')}… ${st.total ? Math.round((st.got / st.total) * 100) : 0}%`;
  else if (st?.status === 'installing') status = L('Εγκατάσταση και έλεγχος…', 'Installing and checking…');

  return (
    <div className={`scanpack${st?.status === 'done' ? ' done' : ' card'}${variant === 'offer' ? ' offer' : ''}`}>
      {st?.status === 'done' ? (
        <p className="scanpack-done">
          <Check size={14} aria-hidden />{' '}
          {variant === 'offer'
            ? L('Εγκαταστάθηκε. Ξαναδιάβασε το βιβλίο για να το διαβάσει ο νέος αναγνώστης.', 'Installed. Read the book again to use the new reader.')
            : L('Εγκαταστάθηκε: τα σκαναρισμένα βιβλία διαβάζονται πια με τον νέο αναγνώστη.', 'Installed: scanned books are now read with the new reader.')}
        </p>
      ) : (
        <>
          <div className="scanpack-head">
            <span className="scanpack-ic" aria-hidden>
              <ScanSearch size={18} />
            </span>
            <div className="scanpack-copy">
              <div className="scanpack-title">
                <b>{L('Βελτιωμένη ανάγνωση σκαναρισμένων', 'Improved reading of scanned books')}</b>
                <span className="kb-pill ok">{L('Προτεινόμενο · Δωρεάν', 'Recommended · Free')}</span>
              </div>
              <p className="scanpack-desc">
                {win
                  ? L(
                      'Διαβάζει σκαναρισμένα βιβλία και διαγράμματα πολύ πιο καθαρά από το OCR των Windows, 100% τοπικά στον υπολογιστή σου.',
                      'Reads scanned books and diagrams much more accurately than Windows OCR, 100% locally on your PC.',
                    )
                  : L(
                      'Διαβάζει σκαναρισμένα βιβλία και διαγράμματα, 100% τοπικά στον υπολογιστή σου.',
                      'Reads scanned books and diagrams, 100% locally on your computer.',
                    )}
              </p>
            </div>
          </div>
          <div className="scanpack-row">
            <button type="button" className="kb-btn primary scanpack-btn" disabled={busy} onClick={start}>
              <Download aria-hidden />
              {busy
                ? status || L('Εγκατάσταση…', 'Installing…')
                : `${L('Λήψη αναγνώστη σκαναρισμένων', 'Download scanned-book reader')} (${fmtBytes(info.bytes)})`}
            </button>
          </div>
          {/* benchmark 28/11 (1 process, 2 threads): ~2.7s per page and ~1.2 GB, vs 0.4s and ~0.6 GB with Windows OCR */}
          <p className="scanpack-note">
            {win
              ? L(
                  'Θέλει περίπου 1 GB μνήμης και είναι πιο αργός από το OCR των Windows (λίγα δευτερόλεπτα ανά σελίδα).',
                  'Needs about 1 GB of memory and is slower than Windows OCR (a few seconds per page).',
                )
              : L('Θέλει περίπου 1 GB μνήμης (λίγα δευτερόλεπτα ανά σελίδα).', 'Needs about 1 GB of memory (a few seconds per page).')}
          </p>
          {info.ramGB > 0 && info.ramGB < 7 && (
            <p className="scanpack-warn">
              {L(
                `Αυτός ο υπολογιστής έχει ${info.ramGB} GB μνήμης: η ανάγνωση μπορεί να είναι πολύ αργή.`,
                `This PC has ${info.ramGB} GB of memory: reading may be very slow.`,
              )}
            </p>
          )}
          {st?.status === 'error' && (
            <p className="scanpack-error" role="alert">
              {st.error}{' '}
              {st.vcRedist && info.vcRedistUrl && (
                <a href={info.vcRedistUrl} target="_blank" rel="noreferrer">
                  {L('Σελίδα της Microsoft', 'Microsoft page')}
                </a>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** A pack installed without the page layout model: the model alone (columns of scanned two-column books). */
function LayoutAddon({ layout, onState }: { layout: NonNullable<PackInfo['layout']>; onState: (s: PackState) => void }) {
  const st = layout.state;
  if (layout.installed && st?.status !== 'done') return null;
  if (st?.status === 'done')
    return (
      <p className="scanpack ok">
        <Check size={14} aria-hidden /> {L('Μοντέλο διάταξης σελίδας: εγκαταστάθηκε', 'Page layout model: installed')}
      </p>
    );
  const busy = st?.status === 'downloading';
  const start = () => {
    api.post<PackState>('/api/book/scanpack/layout', {}).then(onState).catch(reportError);
  };
  return (
    <div className="scanpack-row">
      <button
        type="button"
        className="kb-btn scanpack-btn"
        disabled={busy}
        onClick={start}
        title={L('Σωστή σειρά στηλών στα σκαναρισμένα βιβλία με δύο στήλες', 'Correct column order in scanned two-column books')}
      >
        <Download aria-hidden />
        {busy ? `${L('Λήψη', 'Downloading')}…` : `${L('Μοντέλο διάταξης σελίδας', 'Page layout model')} (${fmtBytes(layout.bytes)})`}
      </button>
      {st?.status === 'error' && (
        <p className="scanpack-error" role="alert">
          {st.error}
        </p>
      )}
    </div>
  );
}
