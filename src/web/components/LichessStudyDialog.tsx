/**
 * Reusable dialog to import a Lichess study (all its chapters) into a new database.
 * Used in both the Library toolbar and Improve -> Openings (Repertoire Trainer hub).
 */
import { useState } from 'react';
import { api, type DbInfo, type JobInfo } from '../api.ts';
import { L } from '../i18n.ts';
import { Dialog, Field } from './ui.tsx';

export interface StudyImportResult {
  entry: DbInfo;
  job: JobInfo | null;
}

function studyError(code: string): string {
  switch (code) {
    case 'notstudy':
      return L('Δεν είναι link μελέτης Lichess.', 'Not a Lichess study link.');
    case 'notfound':
    case 'auth':
      return L(
        'Η μελέτη δεν βρέθηκε ή είναι ιδιωτική (για τις δικές σου: «Σύνδεση με Lichess»).',
        'Study not found or private (for your own: “Connect Lichess”).',
      );
    case 'rate':
      return L('Το Lichess ζήτησε να περιμένουμε ένα λεπτό.', 'Lichess asked us to wait a minute.');
    default:
      return L('Δεν υπάρχει σύνδεση με το Lichess.', 'No connection to Lichess.');
  }
}

export function LichessStudyDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (r: StudyImportResult) => void | Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.post<StudyImportResult>('/api/library/lichess-study', { url });
      onClose();
      await onImported(r);
    } catch (e) {
      setBusy(false);
      setError(studyError(e instanceof Error ? e.message : ''));
    }
  };

  return (
    <Dialog
      title={L('Μελέτη Lichess', 'Lichess study')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            {L('Άκυρο', 'Cancel')}
          </button>
          <button type="button" className="primary" disabled={!url.trim() || busy} onClick={() => void submit()}>
            {busy ? L('Λήψη…', 'Downloading…') : L('Εισαγωγή', 'Import')}
          </button>
        </>
      }
    >
      <Field label={L('Link ή id της μελέτης', 'Study link or id')} wide>
        <input
          autoFocus
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (error) setError('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
          placeholder="https://lichess.org/study/…"
        />
      </Field>
      <p className="muted small">
        {L(
          'Κάθε κεφάλαιο γίνεται μία παρτίδα σε νέα βάση, με τα σχόλια, τις βαριάντες και τα βέλη του. Link οποιουδήποτε κεφαλαίου: όλη η μελέτη. Για ιδιωτικές μελέτες σου: «Σύνδεση με Lichess».',
          'Each chapter becomes a game in a new database, with its comments, variations and arrows. A link to any chapter imports the whole study. For your private studies: “Connect Lichess”.',
        )}
      </p>
      {error && <p className="small mygames-bad">{error}</p>}
    </Dialog>
  );
}
