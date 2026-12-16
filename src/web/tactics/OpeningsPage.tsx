/**
 * "Improve -> Openings": focused Opening Repertoire hub with 1-click Lichess study import,
 * file import (PGN/CBH/SI4/SI5), inline new repertoire creation, and the embedded <OpeningTrainer />
 * defaulting to Learn mode.
 */
import { useEffect, useMemo, useState } from 'react';
import { START_FEN, playSan } from '../../core/chess.ts';
import { Check, Database, FileUp, FolderOpen, GraduationCap, Plus, Swords } from 'lucide-react';
import { api, pickFiles, type DbInfo, type JobInfo } from '../api.ts';
import { LichessStudyDialog } from '../components/LichessStudyDialog.tsx';
import { L, fmtNum } from '../i18n.ts';
import { newTabId, reportError, useApp } from '../store.ts';
import { OpeningTrainer } from '../windows/TrainerWindow.tsx';
import { setUiLater } from './store.ts';
import './openings.css';

interface TrainSession {
  dbId: string;
  color: 'white' | 'black';
  /** train one opening: from its position */
  fen?: string;
}

/** An opening the user played (server: playedOpenings in training.ts). */
interface PlayedOpening {
  eco: string;
  name: string;
  moves: string[];
  games: number;
  win: number;
  draw: number;
  loss: number;
}
type Played = { variations: PlayedOpening[]; openings: PlayedOpening[] };
const TOPS = [10, 20, 30];

/** My Games: the openings the user played most with each colour, each with a button that trains it. */
function MyOpenings({ db, onTrain }: { db: DbInfo; onTrain: (color: 'white' | 'black', fen: string) => void }) {
  const topUi = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.myOpeningsTop);
  const levelUi = useApp((s) => (s.settings?.ui as Record<string, unknown> | undefined)?.myOpeningsLevel);
  const top = TOPS.includes(topUi as number) ? (topUi as number) : 10;
  const level = levelUi === 'openings' ? 'openings' : 'variations';
  const [data, setData] = useState<{ white: Played | null; black: Played | null } | null>(null);
  useEffect(() => {
    let alive = true;
    api.get<{ white: Played | null; black: Played | null }>(`/api/training/openings?db=${db.id}`).then((d) => alive && setData(d), reportError);
    return () => {
      alive = false;
    };
  }, [db.id, db.games]);

  return (
    <section className="op-mine">
      <div className="op-mine-head">
        <h2>{L('Κορυφαία ανοίγματα', 'Top openings')}</h2>
        <span className="faint small">{db.name}</span>
        <span className="spacer" />
        <div className="seg">
          {(
            [
              ['openings', L('Ανοίγματα', 'Openings')],
              ['variations', L('Παραλλαγές', 'Variations')],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" className={level === v ? 'on' : ''} onClick={() => setUiLater({ myOpeningsLevel: v })}>
              {label}
            </button>
          ))}
        </div>
        <select value={top} aria-label={L('Πόσα', 'How many')} onChange={(e) => setUiLater({ myOpeningsTop: Number(e.target.value) })}>
          {TOPS.map((n) => (
            <option key={n} value={n}>
              {L(`Τα ${n} πρώτα`, `Top ${n}`)}
            </option>
          ))}
        </select>
      </div>
      {!data ? (
        <p className="muted small">{L('Φόρτωση…', 'Loading…')}</p>
      ) : !data.white || !data.black ? (
        <p className="muted small">{L('Όρισε το όνομα χρήστη σου (Lichess / Chess.com) στις «Παρτίδες μου» για να δεις τα ανοίγματά σου.', 'Set your Lichess / Chess.com username in My Games to see your openings.')}</p>
      ) : (
        <div className="op-mine-cols">
          {(['white', 'black'] as const).map((color) => {
            const all = data[color]![level];
            const games = all.reduce((n, r) => n + r.games, 0);
            return (
              <div key={color} className="op-mine-col">
                <h3>
                  <span className={`op-dot ${color === 'white' ? 'w' : 'b'}`} aria-hidden /> {color === 'white' ? L('Με τα λευκά', 'As White') : L('Με τα μαύρα', 'As Black')}{' '}
                  <span className="faint small">
                    {fmtNum(games)} {L('παρτίδες', 'games')}
                  </span>
                </h3>
                {!all.length ? (
                  <p className="muted small">{L('Καμία παρτίδα.', 'No games.')}</p>
                ) : (
                  <ol>
                    {all.slice(0, top).map((r) => {
                      const decided = r.win + r.draw + r.loss;
                      return (
                        <li key={r.name}>
                          <span className="op-mine-name" title={r.moves.map((m, i) => (i % 2 ? m : `${i / 2 + 1}. ${m}`)).join(' ')}>
                            <span className="faint">{r.eco}</span> {r.name}
                          </span>
                          <span className="tnum" title={L('Παρτίδες', 'Games')}>
                            {fmtNum(r.games)}
                          </span>
                          <span className="tnum faint" title={`${L('Νίκες', 'Wins')} ${r.win} · ${L('Ισοπαλίες', 'Draws')} ${r.draw} · ${L('Ήττες', 'Losses')} ${r.loss}`}>
                            {decided ? `${Math.round(((r.win + r.draw / 2) / decided) * 100)}%` : '–'}
                          </span>
                          <button type="button" className="small-btn" onClick={() => onTrain(color, playSan(START_FEN, r.moves).fen())} title={L('Εξάσκηση μόνο σε αυτό το άνοιγμα', 'Practise only this opening')}>
                            <GraduationCap size={13} aria-hidden /> {L('Εκπαίδευση', 'Train')}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function defaultRepertoireName(): string {
  return L('Ρεπερτόριο Ανοιγμάτων', 'Opening Repertoire');
}

export function OpeningsPage({ active }: { active: boolean }) {
  const library = useApp((s) => s.library);
  const openTab = useApp((s) => s.openTab);
  const refreshLibrary = useApp((s) => s.refreshLibrary);
  const toast = useApp((s) => s.toast);

  // Active embedded trainer session (null = repertoire hub)
  const [session, setSession] = useState<TrainSession | null>(null);

  // Inline "New repertoire" form and dialogs
  const [showNew, setShowNew] = useState(false);
  const [showStudy, setShowStudy] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdDb, setCreatedDb] = useState<DbInfo | null>(null);

  const trainableDbs = useMemo(() => library.filter((d) => d.games > 0), [library]);
  const myGamesDb = trainableDbs.find((d) => d.kind === 'mygames');

  const handleImportFile = async () => {
    if (importingFile) return;
    setImportingFile(true);
    try {
      const paths = await pickFiles('open');
      if (!paths.length) return;
      const r = await api.post<{ opened: Array<{ entry: DbInfo; job: JobInfo | null }> }>('/api/library/open', { paths });
      await refreshLibrary();
      if (r.opened.some((o) => o.job)) {
        toast(L('Ξεκίνησε η εισαγωγή του αρχείου…', 'File import started…'), 'ok');
      } else if (r.opened.length === 1) {
        toast(`${L('Εισήχθη:', 'Imported:')} ${r.opened[0].entry.name}`, 'ok');
      } else if (r.opened.length > 1) {
        toast(`${L('Εισήχθησαν αρχεία:', 'Imported files:')} ${r.opened.length}`, 'ok');
      }
    } catch (err) {
      reportError(err);
    } finally {
      setImportingFile(false);
    }
  };

  const handleCreateRepertoire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    const name = newName.trim() || defaultRepertoireName();
    setCreating(true);
    try {
      const res = await api.post<{ entry: DbInfo }>('/api/library/new', { name });
      await refreshLibrary();
      setCreatedDb(res.entry);
      setNewName('');
      setShowNew(false);
      toast(`${L('Δημιουργήθηκε το ρεπερτόριο:', 'Created repertoire:')} ${res.entry.name}`, 'ok');
    } catch (err) {
      reportError(err);
    } finally {
      setCreating(false);
    }
  };

  const openBoardForRepertoire = (db: DbInfo) => {
    openTab({
      id: newTabId('game'),
      kind: 'game',
      title: `${L('Νέα γραμμή', 'New line')} · ${db.name}`,
      targetDb: db.id,
    });
  };

  const openDatabase = (db: DbInfo) => {
    openTab({
      id: `db-${db.id}`,
      kind: 'db',
      title: db.name,
      dbId: db.id,
    });
  };

  const startTraining = (dbId: string, color: 'white' | 'black', fen?: string) => {
    setSession({ dbId, color, fen });
  };

  return (
    <div className="subpages">
      <div className="subpages-body" data-guide="openings">
        {session ? (
          <OpeningTrainer
            key={`${session.dbId}:${session.color}:${session.fen ?? ''}`}
            initialDbId={session.dbId}
            initialColor={session.color}
            initialFen={session.fen}
            active={active}
            onBack={() => setSession(null)}
          />
        ) : (
          <div className="op-page">
            <div className="op-scroll">
              <div className="op-inner">
                <header className="op-head">
                  <div className="op-head-txt">
                    <h1>{L('Ανοίγματα (Ρεπερτόριο)', 'Openings (Repertoire)')}</h1>
                    <p>
                      {L(
                        'Εκπαίδευση ρεπερτορίου με επανάληψη κατά διαστήματα πάνω στις δικές σου βάσεις ή μελέτες Lichess.',
                        'Drill your opening repertoire with spaced repetition from your own databases or Lichess studies.',
                      )}
                    </p>
                  </div>
                  <div className="op-head-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setShowStudy(true)}
                      title={L('Εισαγωγή μελέτης Lichess σε νέα βάση', 'Import a Lichess study into a new database')}
                    >
                      <GraduationCap size={15} aria-hidden />
                      {L('Μελέτη Lichess', 'Lichess study')}
                    </button>
                    <button
                      type="button"
                      disabled={importingFile}
                      onClick={() => void handleImportFile()}
                      title={L('Εισαγωγή αρχείου PGN, CBH, SI4 ή SI5', 'Import a PGN, CBH, SI4, or SI5 file')}
                    >
                      <FileUp size={15} aria-hidden />
                      {L('Εισαγωγή αρχείου…', 'Import file…')}
                    </button>
                    <button type="button" onClick={() => setShowNew((v) => !v)}>
                      <Plus size={15} aria-hidden />
                      {L('Νέο ρεπερτόριο', 'New repertoire')}
                    </button>
                  </div>
                </header>

                {showNew && (
                  <form className="op-new-form" onSubmit={handleCreateRepertoire}>
                    <label htmlFor="op-new-name">{L('Όνομα βάσης:', 'Database name:')}</label>
                    <input
                      id="op-new-name"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={defaultRepertoireName()}
                      autoFocus
                    />
                    <button type="submit" className="primary" disabled={creating}>
                      {creating ? L('Δημιουργία…', 'Creating…') : L('Δημιουργία', 'Create')}
                    </button>
                    <button type="button" onClick={() => setShowNew(false)}>
                      {L('Ακύρωση', 'Cancel')}
                    </button>
                  </form>
                )}

                {createdDb && (
                  <div className="op-banner">
                    <div className="op-banner-txt">
                      <Check size={16} aria-hidden />
                      <span>
                        {createdDb.name} · {L('Πρόσθεσε γραμμές στη σκακιέρα για να ξεκινήσεις την προπόνηση.', 'Add lines on the board to start training.')}
                      </span>
                    </div>
                    <div className="op-banner-actions">
                      <button type="button" className="primary" onClick={() => openBoardForRepertoire(createdDb)}>
                        <Swords size={14} aria-hidden />
                        {L('Πρόσθεσε γραμμές στη σκακιέρα', 'Add lines on board')}
                      </button>
                    </div>
                  </div>
                )}

                {trainableDbs.length > 0 ? (
                  <div className="op-rep-grid">
                    {trainableDbs.map((db) => (
                      <article key={db.id} className="op-rep-card">
                        <div className="op-rep-top">
                          <div className="op-rep-name">
                            <Database size={16} aria-hidden />
                            <span>{db.name}</span>
                          </div>
                          <span className="op-rep-count">
                            {db.games === 1 ? L('1 παρτίδα', '1 game') : `${fmtNum(db.games)} ${L('παρτίδες', 'games')}`}
                          </span>
                        </div>
                        <div className="op-rep-actions">
                          <button
                            type="button"
                            className="op-side-btn primary"
                            onClick={() => startTraining(db.id, 'white')}
                          >
                            <span className="op-dot w" aria-hidden />
                            {L('Προπόνηση Λευκά', 'Train White')}
                          </button>
                          <button
                            type="button"
                            className="op-side-btn"
                            onClick={() => startTraining(db.id, 'black')}
                          >
                            <span className="op-dot b" aria-hidden />
                            {L('Προπόνηση Μαύρα', 'Train Black')}
                          </button>
                          <button
                            type="button"
                            onClick={() => openDatabase(db)}
                            title={L('Άνοιγμα βάσης για επεξεργασία γραμμών και σχολίων', 'Open database to edit lines and comments')}
                          >
                            <FolderOpen size={15} aria-hidden />
                            {L('Άνοιγμα βάσης', 'Open database')}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="op-empty">
                    <h2>{L('Δεν υπάρχει ακόμα βάση με γραμμές για προπόνηση', 'No repertoire database with lines yet')}</h2>
                    <p>
                      {L(
                        'Φέρε μια Μελέτη Lichess, εισήγαγε ένα PGN ή φτιάξε νέο ρεπερτόριο.',
                        'Import a Lichess study, open a PGN file, or create a new repertoire.',
                      )}
                    </p>
                    <div className="op-empty-actions">
                      <button type="button" className="primary" onClick={() => setShowStudy(true)}>
                        <GraduationCap size={15} aria-hidden />
                        {L('Μελέτη Lichess', 'Lichess study')}
                      </button>
                      <button type="button" disabled={importingFile} onClick={() => void handleImportFile()}>
                        <FileUp size={15} aria-hidden />
                        {L('Εισαγωγή αρχείου…', 'Import file…')}
                      </button>
                      <button type="button" onClick={() => setShowNew(true)}>
                        <Plus size={15} aria-hidden />
                        {L('Νέο ρεπερτόριο', 'New repertoire')}
                      </button>
                    </div>
                  </div>
                )}

                {myGamesDb && <MyOpenings db={myGamesDb} onTrain={(color, fen) => startTraining(myGamesDb.id, color, fen)} />}
              </div>
            </div>
          </div>
        )}
      </div>

      {showStudy && (
        <LichessStudyDialog
          onClose={() => setShowStudy(false)}
          onImported={async (r) => {
            await refreshLibrary();
            toast(`${L('Εισήχθη η μελέτη:', 'Imported study:')} ${r.entry.name}`, 'ok');
          }}
        />
      )}
    </div>
  );
}
