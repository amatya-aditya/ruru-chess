/**
 * Settings: language, appearance, sound, notation, engines, online services.
 * Changes are staged in a draft first: "Apply" previews them across all windows without
 * persisting, "Save" persists them. Closing the window without saving reverts everything.
 * Engines update immediately (add, remove, default).
 */
import { useEffect, useRef, useState } from 'react';
import { AppWindow, Check, Cpu, Globe, Info, LayoutGrid, Palette, Plus, RefreshCw, Trash2, Type, Volume2 } from 'lucide-react';
import { START_FEN } from '../../core/chess.ts';
import { WINDOW_ID, api, pickFiles, type EngineConfig, type Settings } from '../api.ts';
import { APP_LANGS, intlLocale, type AppLang } from '../../core/lang.ts';
import { L, language, loadLanguage } from '../i18n.ts';
import { reportError, useApp } from '../store.ts';
import { BOARD_THEMES, Board } from '../components/Board.tsx';
import { Field } from '../components/ui.tsx';
import { StockfishInstall } from '../components/StockfishInstall.tsx';
import { Lc0Install } from '../components/Lc0Install.tsx';
import { AboutSection, useAppInfo } from '../components/About.tsx';
import { MyGamesSetting } from '../components/MyGamesSetting.tsx';
import { previewSound, soundThemeName, soundThemeNote } from '../components/SoundControl.tsx';
import { CUSTOM_SLOTS, SOUND_THEMES, playSound, soundConfig, type CustomSlot, type SoundConfig } from '../sounds.ts';
import { boardFrameOf, snowOf, themeOf } from '../themes.ts';
import { HIDEABLE_TABS, UI_ZOOM_OPTIONS, hiddenTabsOf, notationPrefsOf, uiZoomOf, windowPrefsOf, type HideableTabId } from '../uiPrefs.ts';

const HIDEABLE_TAB_LABELS: Record<HideableTabId, [string, string]> = {
  tactics: ['Βελτίωση', 'Improve'],
  openings: ['Εξερεύνηση ανοιγμάτων', 'Opening explorer'],
  bots: ['Παίξε με bots', 'Play bots'],
  books: ['Βιβλία', 'Books'],
  friend: ['Παίξε με φίλο', 'Play a friend'],
  share: ['Κοινή ανάλυση', 'Shared analysis'],
  watch: ['Ζωντανά', 'Watch Live'],
  prep: ['Προετοιμασία', 'Prepare for opponent'],
  otb: ['Τουρνουά OTB', 'OTB Tournaments'],
  notes: ['Εκδόσεις', 'Patch Notes'],
};

const BOARD_THEME_LABELS: Record<string, [string, string]> = {
  'wood-grain': ['Ξύλο (υφή)', 'Wood (textured)'],
  classic: ['Παλιό Ruru', 'Old Ruru'],
  blue: ['Μπλε', 'Blue'],
  green: ['Πράσινη', 'Green'],
  slate: ['Γαλάζια-γκρι', 'Slate'],
  wood: ['Ξύλο (επίπεδη)', 'Wood (flat)'],
  gray: ['Γκρι', 'Gray'],
};

const SETTINGS_CATS = [
  { id: 'set-appearance', el: 'Εμφάνιση & Γλώσσα', en: 'Appearance & Language', Icon: Palette },
  { id: 'set-notation', el: 'Παρτιτούρα & Σχόλια', en: 'Notation & Comments', Icon: Type },
  { id: 'set-board', el: 'Σκακιέρα & Κινήσεις', en: 'Board & Moves', Icon: LayoutGrid },
  { id: 'set-windows', el: 'Παράθυρα & Καρτέλες', en: 'Windows & Tabs', Icon: AppWindow },
  { id: 'set-sound', el: 'Ήχος', en: 'Sound', Icon: Volume2 },
  { id: 'set-online', el: 'Βάσεις & Online', en: 'Databases & Online', Icon: Globe },
  { id: 'set-engines', el: 'Μηχανές (UCI)', en: 'Engines (UCI)', Icon: Cpu },
  { id: 'set-system', el: 'Ενημερώσεις & Σύστημα', en: 'Updates & System', Icon: RefreshCw },
  { id: 'set-about', el: 'Σχετικά', en: 'About', Icon: Info },
] as const;

const PREVIEW_FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

// (Polyglot book, `bookPath`, is chosen in the tree's "Book" tab: if it were here too, an open Settings
// window would overwrite the new value with the old one)
const DRAFT_KEYS = ['language', 'boardTheme', 'pieceSet', 'showCoordinates', 'animationMs', 'onlineLookups', 'watchLive', 'myGames', 'updateCheck', 'autoUpdate', 'ui'] as const;
type Draft = Pick<Settings, (typeof DRAFT_KEYS)[number]>;
const pickDraft = (s: Settings): Draft => JSON.parse(JSON.stringify(Object.fromEntries(DRAFT_KEYS.map((k) => [k, s[k]])))) as Draft;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed compared to saved settings (in `ui`, only modified keys). */
function diff(draft: Draft, saved: Draft): { patch: Record<string, unknown>; ui: Record<string, unknown> } {
  const patch: Record<string, unknown> = {};
  for (const k of DRAFT_KEYS) if (k !== 'ui' && !same(draft[k], saved[k])) patch[k] = draft[k];
  const d = (draft.ui ?? {}) as Record<string, unknown>;
  const s = (saved.ui ?? {}) as Record<string, unknown>;
  const ui: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(d), ...Object.keys(s)])) if (!same(d[k], s[k])) ui[k] = d[k];
  return { patch, ui };
}

const revertPreview = () => api.post('/api/settings/preview', {}).catch(() => {});

export function SettingsWindow() {
  const live = useApp((s) => s.settings);
  const library = useApp((s) => s.library);
  const load = useApp((s) => s.loadSettings);
  const toast = useApp((s) => s.toast);
  const appInfo = useAppInfo();
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [previewed, setPreviewed] = useState(false);
  const [activeCat, setActiveCat] = useState<string>(SETTINGS_CATS[0].id);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previewedRef = useRef(false);
  previewedRef.current = previewed;

  useEffect(() => {
    api.get<{ discovered: string[] }>('/api/engines').then((r) => setDiscovered(r.discovered)).catch(() => {});
  }, [live?.engines.length]);

  // saved settings from the server (the store may show unpersisted "Apply" changes)
  useEffect(() => {
    api
      .get<Settings>('/api/settings')
      .then((s) => {
        setSaved(pickDraft(s));
        setDraft(pickDraft(s));
      })
      .catch(reportError);
  }, []);

  // sync when settings change externally (e.g. ❄ button in the top bar) if no pending changes here
  useEffect(() => {
    if (!live || !saved || !draft || previewedRef.current) return;
    const cur = diff(draft, saved);
    if (Object.keys(cur.patch).length || Object.keys(cur.ui).length) return;
    const next = pickDraft(live);
    if (!same(next, saved)) {
      setSaved(next);
      setDraft(next);
    }
  }, [live, saved, draft]);

  // closing without saving after "Apply": revert all windows to saved settings
  useEffect(() => {
    const onHide = () => {
      if (previewedRef.current) navigator.sendBeacon('/api/settings/preview', new Blob(['{}'], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      if (previewedRef.current) void revertPreview();
    };
  }, []);

  if (!live || !draft || !saved) return null;
  const ui = (draft.ui ?? {}) as Record<string, unknown>;
  const snd = soundConfig(ui);
  const notationPrefs = notationPrefsOf(ui);
  const windowPrefs = windowPrefsOf(ui);
  const curZoom = uiZoomOf(ui);
  const zoomChoices = UI_ZOOM_OPTIONS.includes(curZoom as (typeof UI_ZOOM_OPTIONS)[number]) ? [...UI_ZOOM_OPTIONS] : [...UI_ZOOM_OPTIONS, curZoom].sort((a, b) => a - b);
  const hiddenTabs = hiddenTabsOf(ui);
  const toggleTopTab = (id: HideableTabId, visible: boolean) => {
    const next = new Set(hiddenTabs);
    if (visible) next.delete(id);
    else next.add(id);
    const list = HIDEABLE_TABS.filter((t) => next.has(t));
    setUi('hiddenTabs', list.length ? list : undefined);
  };
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });
  const setUi = (k: string, v: unknown) => setDraft((d) => d && { ...d, ui: { ...((d.ui ?? {}) as Record<string, unknown>), [k]: v } });
  const changed = diff(draft, saved);
  const dirty = Object.keys(changed.patch).length > 0 || Object.keys(changed.ui).length > 0;

  // send full ui: current server values (e.g. tabs changed in other
  // windows) overlaid with only what changed here
  const payload = async () => {
    const cur = await api.get<Settings>('/api/settings');
    return { ...changed.patch, ui: { ...((cur.ui ?? {}) as Record<string, unknown>), ...changed.ui } };
  };
  const apply = async () => {
    try {
      // only what changed; server overlays it on saved settings and reverts when
      // closes this window without "Save"
      await api.post('/api/settings/preview', { win: WINDOW_ID, settings: { ...changed.patch, ui: changed.ui } });
      setPreviewed(true);
    } catch (e) {
      reportError(e);
    }
  };
  const saveAll = async () => {
    try {
      const s = await api.put<Settings>('/api/settings', await payload());
      setSaved(pickDraft(s));
      setDraft(pickDraft(s));
      setPreviewed(false);
      if ('myGames' in changed.patch) void useApp.getState().refreshLibrary();
      toast(L('Οι ρυθμίσεις αποθηκεύτηκαν', 'Settings saved'), 'ok');
    } catch (e) {
      reportError(e);
    }
  };
  // language changes and saves immediately across all windows (no "Apply"/"Save",
  // which would revert when closing the window)
  const setLanguage = async (language: AppLang) => {
    try {
      await loadLanguage(language);
      const s = await api.put<Settings>('/api/settings', { language });
      await loadLanguage(s.language);
      setSaved((x) => x && { ...x, language: s.language });
      setDraft((d) => d && { ...d, language: s.language });
    } catch (e) {
      reportError(e);
    }
  };
  const discard = async () => {
    setDraft(saved);
    if (previewed) await revertPreview();
    setPreviewed(false);
  };

  const addEngine = async (path?: string) => {
    try {
      const p = path ?? (await pickFiles('exe'))[0];
      if (!p) return;
      setBusy(true);
      await api.post('/api/engines', { path: p });
      await load();
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  };

  const updateEngine = async (e: EngineConfig, patch: Partial<EngineConfig> & { makeDefault?: boolean }) => {
    try {
      await api.put(`/api/engines/${e.id}`, patch);
      await load();
    } catch (err) {
      reportError(err);
    }
  };

  const jumpTo = (id: string) => {
    setActiveCat(id);
    const el = scrollRef.current?.querySelector(`#${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const onScroll = () => {
    const box = scrollRef.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top + 90;
    let cur: string = SETTINGS_CATS[0].id;
    for (const c of SETTINGS_CATS) {
      const el = box.querySelector(`#${c.id}`);
      if (el && el.getBoundingClientRect().top <= top) cur = c.id;
    }
    setActiveCat(cur);
  };

  return (
    <div className="settings-window" ref={scrollRef} onScroll={onScroll}>
      <div className="settings-shell">
        <nav className="settings-nav" aria-label={L('Κατηγορίες ρυθμίσεων', 'Settings categories')}>
          <div className="settings-nav-title">{L('Κατηγορίες', 'Categories')}</div>
          {SETTINGS_CATS.map(({ id, el, en, Icon }) => (
            <button key={id} type="button" className={`settings-nav-item${activeCat === id ? ' on' : ''}`} onClick={() => jumpTo(id)}>
              <Icon size={15} aria-hidden />
              <span>{L(el, en)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-main">
          <section id="set-appearance">
            <h2>
              <Palette size={17} aria-hidden /> {L('Εμφάνιση & Γλώσσα', 'Appearance & Language')}
            </h2>
            <p className="settings-sec-desc">{L('Γλώσσα εφαρμογής, θέμα χρωμάτων, απαλό χιόνι και μεγέθυνση διεπαφής.', 'App language, color theme, falling snow, and interface scaling.')}</p>
            <div className="form-grid">
              <Field label={L('Γλώσσα', 'Language')}>
                <select value={draft.language} onChange={(e) => void setLanguage(e.target.value as AppLang)}>
                  {APP_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Μέγεθος περιβάλλοντος (Zoom · Ctrl+/Ctrl-/Ctrl+0)', 'Interface zoom (Ctrl+/Ctrl-/Ctrl+0)')}>
                <select value={curZoom} onChange={(e) => setUi('uiZoom', Number(e.target.value))}>
                  {zoomChoices.map((z) => (
                    <option key={z} value={z}>
                      {z}%{z === 100 ? ` (${L('προεπιλογή', 'default')})` : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Θέμα εμφάνισης', 'Appearance')}>
                <select
                  value={themeOf(ui)}
                  onChange={(e) => {
                    const next = e.target.value;
                    const prev = themeOf(ui);
                    if (next === 'christmas') {
                      set({ ui: { ...ui, theme: 'christmas', boardFrame: 'evergreen', snow: true } });
                    } else if (prev === 'christmas') {
                      const nextUi: Record<string, unknown> = { ...ui, theme: next, snow: false };
                      if (boardFrameOf(ui) === 'evergreen') nextUi.boardFrame = 'none';
                      set({ ui: nextUi });
                    } else {
                      setUi('theme', next);
                    }
                  }}
                >
                  <option value="light">{L('Φωτεινό', 'Light')}</option>
                  <option value="dark">{L('Σκοτεινό', 'Dark')}</option>
                  <option value="christmas">{L('Χριστούγεννα (Χειμωνιάτικη Νύχτα)', 'Christmas (Winter Night)')}</option>
                  <option value="velvet">{L('Βασιλικό Βελούδο (Μπορντό)', 'Royal Velvet (Crimson)')}</option>
                  <option value="baroque">{L('Μπορντό Μπαρόκ', 'Burgundy Baroque')}</option>
                  <option value="chesterfield">{L('Καπιτονέ Λέσχης', 'Tufted Club')}</option>
                  <option value="tartan">{L('Σκωτσέζικο Καρό (Πράσινο)', 'Forest Tartan')}</option>
                  <option value="argyle">{L('Πράσινο Διαμάντι (Λέσχη)', 'Emerald Argyle')}</option>
                </select>
              </Field>
              <label className="check" style={{ alignSelf: 'end', paddingBottom: 6 }}>
                <input type="checkbox" checked={snowOf(ui)} onChange={(e) => setUi('snow', e.target.checked)} />
                <span>{L('Απαλό χιόνι στο φόντο', 'Gentle falling snow')}</span>
              </label>
            </div>
          </section>

          <section id="set-notation">
            <h2>
              <Type size={17} aria-hidden /> {L('Παρτιτούρα & Σχόλια', 'Notation & Comments')}
            </h2>
            <p className="settings-sec-desc">{L('Πώς εμφανίζονται οι κινήσεις, τα σχόλια, οι χρόνοι και οι αξιολογήσεις.', 'How moves, comments, clock times, and evaluations are displayed.')}</p>
            <div className="form-grid">
              <Field label={L('Σημειογραφία κινήσεων', 'Move notation')}>
                <select value={(ui.notation as string) ?? 'figurine'} onChange={(e) => setUi('notation', e.target.value)}>
                  <option value="figurine">{L('Εικονίδια (♘f3)', 'Figurines (♘f3)')}</option>
                  <option value="letters">{L('Αγγλικά γράμματα (Nf3)', 'English letters (Nf3)')}</option>
                  <option value="greek">{L('Ελληνικά γράμματα (Ιf3)', 'Greek letters (Ιf3)')}</option>
                </select>
              </Field>
              <Field label={L('Γραμματοσειρά παρτιτούρας & σχολίων', 'Notation & comment font')}>
                <select value={notationPrefs.font} onChange={(e) => setUi('notationFont', e.target.value)}>
                  <option value="default">{L('Προεπιλογή', 'Default')}</option>
                  <option value="serif">{L('Serif (Georgia)', 'Serif (Georgia)')}</option>
                  <option value="mono">{L('Σταθερού πλάτους (Monospace)', 'Monospace')}</option>
                </select>
              </Field>
              <Field label={L('Μέγεθος κειμένου παρτιτούρας', 'Notation text size')}>
                <select value={notationPrefs.size} onChange={(e) => setUi('notationSize', Number(e.target.value))}>
                  <option value={13}>{L('Μικρό (13 px)', 'Small (13 px)')}</option>
                  <option value={14.5}>{L('Κανονικό (14.5 px)', 'Normal (14.5 px)')}</option>
                  <option value={16}>{L('Μεγάλο (16 px)', 'Large (16 px)')}</option>
                  <option value={18}>{L('Πολύ μεγάλο (18 px)', 'Extra large (18 px)')}</option>
                </select>
              </Field>
              <Field label={L('Χρώμα σχολίων', 'Comment color')}>
                <select value={notationPrefs.commentColor} onChange={(e) => setUi('commentColor', e.target.value)}>
                  <option value="default">{L('Προεπιλογή θέματος', 'Theme default')}</option>
                  <option value="contrast">{L('Υψηλή αντίθεση (κείμενο)', 'High contrast (body text)')}</option>
                  <option value="blue">{L('Μπλε', 'Blue')}</option>
                  <option value="green">{L('Πράσινο', 'Green')}</option>
                  <option value="amber">{L('Κεχριμπαρί / Πορτοκαλί', 'Amber')}</option>
                  <option value="purple">{L('Μωβ', 'Purple')}</option>
                </select>
              </Field>
              <label className="check">
                <input type="checkbox" checked={ui.showClocks !== false} onChange={(e) => setUi('showClocks', e.target.checked)} />
                <span>{L('Χρόνοι ([%clk]) μέσα στην παρτιτούρα', 'Clock times ([%clk]) inside the notation')}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={ui.showEvals !== false} onChange={(e) => setUi('showEvals', e.target.checked)} />
                <span>{L('Αξιολογήσεις ([%eval]) μέσα στην παρτιτούρα', 'Evaluations ([%eval]) inside the notation')}</span>
              </label>
            </div>
          </section>

          <section id="set-board">
            <h2>
              <LayoutGrid size={17} aria-hidden /> {L('Σκακιέρα & Κινήσεις', 'Board & Moves')}
            </h2>
            <p className="settings-sec-desc">{L('Χρώματα σκακιέρας, σετ κομματιών, πλαίσιο, ενδείξεις και ταχύτητα κίνησης.', 'Board colors, piece set, frame, highlights, and piece animation speed.')}</p>
            <div className="board-themes">
              {Object.keys(BOARD_THEMES).map((t) => {
                const lbl = BOARD_THEME_LABELS[t];
                const textured = Boolean(BOARD_THEMES[t].boardImg);
                return (
                  <button
                    key={t}
                    className={`theme-swatch${textured ? ' textured' : ''}${draft.boardTheme === t ? ' on' : ''}`}
                    onClick={() => set({ boardTheme: t })}
                    title={lbl ? L(lbl[0], lbl[1]) : t}
                  >
                    <span style={{ backgroundColor: BOARD_THEMES[t].light }} />
                    <span style={{ backgroundColor: BOARD_THEMES[t].dark }} />
                  </button>
                );
              })}
            </div>
            <div className="form-grid">
              <Field label={L('Κομμάτια', 'Pieces')}>
                <select value={draft.pieceSet} onChange={(e) => set({ pieceSet: e.target.value })}>
                  <option value="cburnett">Cburnett</option>
                  <option value="merida">Merida</option>
                </select>
              </Field>
              <Field label={L('Πλαίσιο σκακιέρας', 'Board frame')}>
                <select value={boardFrameOf(ui)} onChange={(e) => setUi('boardFrame', e.target.value)}>
                  <option value="none">{L('Χωρίς', 'None')}</option>
                  <option value="wood">{L('Ξύλινη κορνίζα', 'Wood frame')}</option>
                  <option value="evergreen">{L('Χριστουγεννιάτικο πράσινο (Έλατο)', 'Evergreen holiday frame')}</option>
                </select>
              </Field>
              <label className="check">
                <input type="checkbox" checked={draft.showCoordinates} onChange={(e) => set({ showCoordinates: e.target.checked })} />
                <span>{L('Συντεταγμένες', 'Coordinates')}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={ui.lastMoveHighlight !== false} onChange={(e) => setUi('lastMoveHighlight', e.target.checked)} />
                <span>{L('Χρώμα στην τελευταία κίνηση', 'Highlight the last move')}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={ui.legalDots !== false} onChange={(e) => setUi('legalDots', e.target.checked)} />
                <span>{L('Κουκκίδες στις νόμιμες κινήσεις', 'Dots on legal moves')}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={ui.variationDialog !== false} onChange={(e) => setUi('variationDialog', e.target.checked)} />
                <span>{L('Παράθυρο επιλογής βαριάντας (→ σε διακλάδωση)', 'Variation chooser (→ at a branch)')}</span>
              </label>
              <label className="check wide">
                <input type="checkbox" checked={ui.oneClick !== false} onChange={(e) => setUi('oneClick', e.target.checked)} />
                <span>{L('Κίνηση με ένα κλικ στον προορισμό (όταν πάει εκεί ένα μόνο κομμάτι)', 'One-click move on the target square (when only one piece can go there)')}</span>
              </label>
              <Field label={L(`Κίνηση κομματιών: ${draft.animationMs ? `${draft.animationMs} ms` : 'χωρίς'}`, `Piece movement: ${draft.animationMs ? `${draft.animationMs} ms` : 'off'}`)}>
                <input type="range" min={0} max={600} step={25} value={draft.animationMs} onChange={(e) => set({ animationMs: Number(e.target.value) })} />
              </Field>
            </div>
            <div className="settings-preview">
              <Board fen={PREVIEW_FEN || START_FEN} orientation="white" movable="none" theme={draft.boardTheme} pieceSet={draft.pieceSet} coordinates={draft.showCoordinates} frame={boardFrameOf(ui)} />
            </div>
          </section>

          <section id="set-windows">
            <h2>
              <AppWindow size={17} aria-hidden /> {L('Παράθυρα & Καρτέλες', 'Windows & Tabs')}
            </h2>
            <p className="settings-sec-desc">{L('Αν οι βάσεις και οι παρτίδες ανοίγουν σε ξεχωριστά παράθυρα και ποιες καρτέλες φαίνονται στην πάνω γραμμή.', 'Whether databases and games open in separate windows, and which top bar tabs are visible.')}</p>
            <div className="form-grid">
              <label className="check">
                <input type="checkbox" checked={windowPrefs.db} onChange={(e) => setUi('windowDb', e.target.checked)} />
                <span>{L('Κάθε βάση σε δικό της παράθυρο', 'Each database in its own window')}</span>
              </label>
              <label className="check">
                <input type="checkbox" checked={windowPrefs.game} onChange={(e) => setUi('windowGame', e.target.checked)} />
                <span>{L('Κάθε παρτίδα σε δικό της παράθυρο', 'Each game in its own window')}</span>
              </label>
              <div className="field wide">
                <span>{L('Ορατές καρτέλες στην πάνω γραμμή (οι «Βάσεις» μένουν πάντα ορατές)', 'Visible top bar tabs (Databases always stay visible)')}</span>
                <div className="settings-tabs-grid">
                  {HIDEABLE_TABS.map((id) => {
                    const [el, en] = HIDEABLE_TAB_LABELS[id];
                    return (
                      <label key={id} className="check">
                        <input type="checkbox" checked={!hiddenTabs.has(id)} onChange={(e) => toggleTopTab(id, e.target.checked)} />
                        <span>{L(el, en)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section id="set-sound">
            <h2>
              <Volume2 size={17} aria-hidden /> {L('Ήχος', 'Sound')}
            </h2>
            <p className="settings-sec-desc">{L('Ήχοι κινήσεων, ένταση και επιλογή σετ ήχων.', 'Move sounds, volume, and sound sets.')}</p>
            <div className="form-grid">
              <label className="check">
                <input type="checkbox" checked={snd.on} onChange={(e) => setUi('sound', { ...snd, on: e.target.checked })} />
                <span>{L('Ήχοι στις κινήσεις (διαφορετικός ήχος όταν τρώγεται κομμάτι)', 'Move sounds (a different sound for captures)')}</span>
              </label>
              <Field label={L(`Ένταση: ${snd.volume}%`, `Volume: ${snd.volume}%`)}>
                <input type="range" min={0} max={100} step={5} value={snd.volume} disabled={!snd.on} onChange={(e) => setUi('sound', { ...snd, volume: Number(e.target.value) })} onPointerUp={(e) => previewSound({ ...snd, volume: Number(e.currentTarget.value), on: true })} onKeyUp={(e) => previewSound({ ...snd, volume: Number(e.currentTarget.value), on: true })} />
              </Field>
            </div>
            <div className="sound-themes" role="radiogroup" aria-label={L('Σετ ήχων', 'Sound set')}>
              {SOUND_THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={snd.theme === t}
                  className={`sound-theme${snd.theme === t ? ' on' : ''}`}
                  disabled={!snd.on}
                  onClick={() => {
                    setUi('sound', { ...snd, theme: t });
                    previewSound({ ...snd, theme: t, on: true });
                  }}
                >
                  <b>
                    <Volume2 size={14} aria-hidden /> {soundThemeName(t)}
                  </b>
                  <span className="muted small">{soundThemeNote(t)}</span>
                </button>
              ))}
            </div>
            {snd.theme === 'custom' && <CustomSounds snd={snd} onChange={(custom) => setUi('sound', { ...snd, custom })} />}
            <p className="muted small">{L('Πάτα ένα σετ για να το ακούσεις. Την ένταση και το σετ τα αλλάζεις και από το ηχείο της πάνω γραμμής.', 'Click a set to hear it. You can also change the volume and the set from the speaker in the top bar.')}</p>
          </section>

          <section id="set-online">
            <h2>
              <Globe size={17} aria-hidden /> {L('Βάσεις & Online υπηρεσίες', 'Databases & Online services')}
            </h2>
            <p className="settings-sec-desc">{L('Προεπιλεγμένη βάση αναφοράς, Lichess tablebases, ζωντανές μεταδόσεις και συγχρονισμός των παρτίδων σου.', 'Default reference database, Lichess tablebases, live broadcasts, and syncing your online games.')}</p>
            <div className="form-grid">
              <Field wide label={L('Βάση αναφοράς (καρτέλα «Αναφορά»: δέντρο και παρτίδες της θέσης)', 'Reference database (“Reference” tab: tree and games of the position)')}>
                <select value={(ui.referenceDb as string) ?? ''} onChange={(e) => setUi('referenceDb', e.target.value || undefined)}>
                  <option value="">{L('— η μεγαλύτερη βάση —', '— the largest database —')}</option>
                  {library
                    .filter((d) => d.games > 0)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.games.toLocaleString(intlLocale(language()))})
                      </option>
                    ))}
                </select>
              </Field>
              <label className="check wide">
                <input type="checkbox" checked={draft.onlineLookups} onChange={(e) => set({ onlineLookups: e.target.checked })} />
                <span>{L('Online tablebases και αξιολογήσεις από το Lichess (στέλνει μόνο τη θέση)', 'Online tablebases and evaluations from Lichess (sends only the position)')}</span>
              </label>
              <label className="check wide">
                <input type="checkbox" checked={draft.watchLive !== false} onChange={(e) => set({ watchLive: e.target.checked })} />
                <span>{L('Ζωντανά: παρτίδες από το Lichess (όσο είναι ανοιχτό, ρωτά το Lichess και για μεγάλα τουρνουά σε εξέλιξη)', 'Watch Live: games from Lichess (while on, it also asks Lichess about big tournaments in progress)')}</span>
              </label>
              <MyGamesSetting value={draft.myGames} saved={saved.myGames} onChange={(v) => set({ myGames: v })} />
            </div>
          </section>

          <section id="set-engines">
            <h2>
              <Cpu size={17} aria-hidden /> {L('Μηχανές ανάλυσης (UCI)', 'Analysis engines (UCI)')}
            </h2>
            <p className="settings-sec-desc">{L('Διαχείριση Stockfish, Lc0 και άλλων μηχανών UCI. Οι αλλαγές στις μηχανές ισχύουν αμέσως.', 'Manage Stockfish, Lc0, and other UCI engines. Engine changes take effect immediately.')}</p>
            <table className="data-table">
              <thead>
                <tr>
                  <th>{L('Όνομα', 'Name')}</th>
                  <th>Threads</th>
                  <th>Hash (MB)</th>
                  <th>{L('Προεπιλογή', 'Default')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {/* Maia engines are shown on the Lc0 card */}
                {live.engines.filter((e) => !e.human).map((e) => (
                  <tr key={e.id}>
                    <td title={e.path}>
                      <b>{e.name}</b>
                      {e.build && <span className="muted small" title={L('Build του επεξεργαστή που διάλεξε η μηχανή', 'CPU build chosen by the engine')}> · {e.build}</span>}
                      <div className="muted tiny">{e.path}</div>
                    </td>
                    <td>
                      <input type="number" min={1} max={64} value={Number(e.options.Threads ?? 1)} onChange={(ev) => void updateEngine(e, { options: { ...e.options, Threads: Number(ev.target.value) } })} />
                    </td>
                    <td>
                      <input type="number" min={16} max={16384} step={16} value={Number(e.options.Hash ?? 64)} onChange={(ev) => void updateEngine(e, { options: { ...e.options, Hash: Number(ev.target.value) } })} />
                    </td>
                    <td>
                      {live.defaultEngine === e.id ? (
                        <Check size={16} />
                      ) : (
                        <button className="small-btn" onClick={() => void updateEngine(e, { makeDefault: true })}>
                          {L('Ορισμός', 'Set')}
                        </button>
                      )}
                    </td>
                    <td>
                      <button
                        className="icon-btn danger"
                        title={L('Αφαίρεση', 'Remove')}
                        onClick={async () => {
                          await api.del(`/api/engines/${e.id}`).catch(reportError);
                          await load();
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <StockfishInstall />
            <Lc0Install />
            <div className="row gap wrap">
              <button disabled={busy} onClick={() => void addEngine()}>
                <Plus size={16} /> {L('Προσθήκη μηχανής…', 'Add engine…')}
              </button>
              {discovered.map((d) => (
                <button key={d} disabled={busy} onClick={() => void addEngine(d)} title={d}>
                  <Plus size={14} /> {d.split(/[\\/]/).pop()}
                </button>
              ))}
            </div>
            <p className="muted small">
              {L(
                'Το Stockfish κατεβαίνει από τις επίσημες εκδόσεις του (github.com/official-stockfish, GPLv3) και γίνεται η προεπιλεγμένη μηχανή.',
                'Stockfish is downloaded from its official releases (github.com/official-stockfish, GPLv3) and becomes the default engine.',
              )}
            </p>
          </section>

          <section id="set-system">
            <h2>
              <RefreshCw size={17} aria-hidden /> {L('Ενημερώσεις & Σύστημα', 'Updates & System')}
            </h2>
            <p className="settings-sec-desc">{L('Έλεγχος για νέες εκδόσεις και επιλογές σταθερότητας γραφικών.', 'Automatic update checks and graphics stability options.')}</p>
            <div className="form-grid">
              {appInfo?.links.releases && (
                <label className="check wide">
                  <input type="checkbox" checked={draft.updateCheck !== false} onChange={(e) => set({ updateCheck: e.target.checked })} />
                  <span>{L('Έλεγχος για νέα έκδοση στην εκκίνηση (ρωτά μόνο το GitHub)', 'Check for a new version at startup (asks GitHub only)')}</span>
                </label>
              )}
              {appInfo?.links.releases && (
                <label className="check wide">
                  <input type="checkbox" disabled={draft.updateCheck === false} checked={draft.updateCheck !== false && draft.autoUpdate !== false} onChange={(e) => set({ autoUpdate: e.target.checked })} />
                  <span>{L('Η νέα έκδοση κατεβαίνει μόνη της και εγκαθίσταται αθόρυβα όταν κλείσεις το Ruru (ή άμεσα με ένα κλικ)', 'New versions download automatically and install silently when you close Ruru (or right away with one click)')}</span>
                </label>
              )}
              <label className="check wide">
                <input type="checkbox" checked={ui.disableGpu === true} onChange={(e) => setUi('disableGpu', e.target.checked)} />
                <span>{L('Απενεργοποίηση επιτάχυνσης γραφικών (GPU) για σταθερότητα (απαιτεί επανεκκίνηση)', 'Disable GPU hardware acceleration for stability (requires restart)')}</span>
              </label>
            </div>
          </section>

          <div id="set-about" className="settings-anchor">
            <AboutSection databasesDir={live.databasesDir} />
          </div>

          <div className="settings-actions">
            <span className="muted small">
              {dirty ? (previewed ? L('Εφαρμόστηκαν χωρίς αποθήκευση', 'Applied, not saved') : L('Υπάρχουν αλλαγές που δεν εφαρμόστηκαν', 'There are changes not applied yet')) : L('Όλα αποθηκευμένα', 'Everything is saved')}
            </span>
            <button disabled={!dirty && !previewed} onClick={() => void discard()}>
              {L('Ακύρωση αλλαγών', 'Discard changes')}
            </button>
            <button disabled={!dirty} onClick={() => void apply()} title={L('Δες τις αλλαγές σε όλα τα παράθυρα χωρίς να αποθηκευτούν', 'Preview the changes in all windows without saving')}>
              {L('Εφαρμογή', 'Apply')}
            </button>
            <button className="primary" disabled={!dirty} onClick={() => void saveAll()}>
              {L('Αποθήκευση', 'Save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "My sounds": one audio file each for move, capture, check, and checkmate (missing ones fall back to Wood). */
function CustomSounds({ snd, onChange }: { snd: SoundConfig; onChange: (custom: Partial<Record<CustomSlot, number>>) => void }) {
  const [busy, setBusy] = useState<CustomSlot | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<CustomSlot>('move');
  const custom = snd.custom ?? {};
  const name = (k: CustomSlot) => ({ move: L('Κίνηση', 'Move'), capture: L('Αιχμαλωσία', 'Capture'), check: L('Σαχ', 'Check'), mate: L('Ματ', 'Checkmate') })[k];
  const hear = (k: CustomSlot, c = custom) => playSound(k, { preview: { ...snd, on: true, custom: c } });

  const upload = async (k: CustomSlot, file: File) => {
    setBusy(k);
    try {
      const r = await fetch(`/api/sounds/custom/${k}`, { method: 'POST', headers: { 'Content-Type': file.type || 'audio/mpeg' }, body: file });
      const out = (await r.json()) as { version?: number; error?: string };
      if (!r.ok || !out.version) throw new Error(out.error || L('Δεν ανέβηκε ο ήχος', 'The sound was not uploaded'));
      const next = { ...custom, [k]: out.version };
      onChange(next);
      hear(k, next);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (k: CustomSlot) => {
    await api.del(`/api/sounds/custom/${k}`).catch(reportError);
    const next = { ...custom };
    delete next[k];
    onChange(next);
  };

  return (
    <div className="custom-sounds">
      <input
        ref={input}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void upload(target.current, f);
        }}
      />
      {CUSTOM_SLOTS.map((k) => (
        <div key={k} className="row gap">
          <span style={{ minWidth: 90 }}>{name(k)}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy !== null}
            onClick={() => {
              target.current = k;
              input.current?.click();
            }}
          >
            {busy === k ? L('Ανεβαίνει…', 'Uploading…') : custom[k] ? L('Άλλο αρχείο…', 'Other file…') : L('Διάλεξε αρχείο…', 'Choose file…')}
          </button>
          <button type="button" className="icon-btn" title={L('Άκουσέ το', 'Listen')} aria-label={L('Άκουσέ το', 'Listen')} onClick={() => hear(k)}>
            <Volume2 size={14} />
          </button>
          {custom[k] ? (
            <button type="button" className="icon-btn" title={L('Αφαίρεση (παίζει το Ξύλο)', 'Remove (Wood plays)')} aria-label={L('Αφαίρεση', 'Remove')} disabled={busy !== null} onClick={() => void remove(k)}>
              <Trash2 size={14} />
            </button>
          ) : (
            <span className="muted small">{k === 'mate' ? L('χωρίς: ο ήχος σαχ', 'none: the check sound') : k === 'check' ? L('χωρίς: ο ήχος κίνησης', 'none: the move sound') : L('χωρίς: Ξύλο', 'none: Wood')}</span>
          )}
        </div>
      ))}
      <p className="muted small">{L('Αρχεία mp3, wav ή ogg ως 2 MB. Καλύτερα σύντομα (κάτω από 1 δευτερόλεπτο).', 'mp3, wav or ogg files up to 2 MB. Short ones work best (under a second).')}</p>
    </div>
  );
}
