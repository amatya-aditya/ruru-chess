/**
 * Πλαίσιο εφαρμογής: καρτέλες παραθύρων (βάσεις, βάση, σκακιέρα, ρυθμίσεις). Με τα
 * ξεχωριστά παράθυρα (προεπιλογή) το κύριο κρατά τη Βιβλιοθήκη και κάθε άλλο έχει μία καρτέλα.
 */
import { Suspense, lazy, memo, useEffect, useRef, useState } from 'react';
import { BookOpen, Bot, ChartPie, Database, LayoutGrid, Settings as SettingsIcon, X, Swords, FilePlus2, GraduationCap, TrendingUp, Users, Radio, Eye, Target, Trophy, Sparkles, Snowflake } from 'lucide-react';
import { START_FEN } from '../core/chess.ts';
import { L, language } from './i18n.ts';
import { FIXED_TABS, NOTES_TAB, OPEN_KEY, newTabId, reportError, useApp, type Tab } from './store.ts';
import { api, onServerEvent } from './api.ts';
import { isDarkUiTheme, isPatternTheme, snowOf, themeOf } from './themes.ts';
import { applyNotationVars, hiddenTabsOf, notationPrefsOf } from './uiPrefs.ts';
import { SnowOverlay } from './components/SnowOverlay.tsx';
import { dropController } from './gameModel.ts';
import { Toasts } from './components/ui.tsx';
import { Guide, restartGuide } from './components/Guide.tsx';
import { FeedbackButton } from './components/FeedbackButton.tsx';
import { HelpButton } from './components/HelpMenu.tsx';
import { ReleaseNotesWindow, useReleaseNotesAutoOpen, useUnseenReleaseNotes } from './components/ReleaseNotes.tsx';
import { ScreenSnipHost, ScreenSnipTopButton } from './components/ScreenSnip.tsx';
import { SoundButton } from './components/SoundControl.tsx';
import { setSoundConfig, soundConfig } from './sounds.ts';
import { LibraryWindow } from './windows/LibraryWindow.tsx';
import { DatabaseWindow } from './windows/DatabaseWindow.tsx';
import { BoardWindow } from './windows/BoardWindow.tsx';
import { SettingsWindow } from './windows/SettingsWindow.tsx';
import { TrainerWindow } from './windows/TrainerWindow.tsx';
import { ImproveWindow } from './windows/ImproveWindow.tsx';
import { BotsWindow } from './windows/BotsWindow.tsx';
import { BooksWindow } from './windows/BooksWindow.tsx';
import { OpeningsWindow } from './openings/OpeningsWindow.tsx';
import { FriendWindow } from './windows/FriendWindow.tsx';
import { ShareWindow } from './windows/ShareWindow.tsx';
import { WatchWindow } from './watch/WatchWindow.tsx';
import { PrepWindow } from './prep/PrepWindow.tsx';
import { OtbErrorBoundary } from './otb/OtbErrorBoundary.tsx';

const LazyOtbWindow = lazy(() => import('./otb/OtbWindow.tsx'));
import { markEventsSeen, unseenEvents, useBigEvents, useBigEventsPoll } from './watch/events.ts';
import { ChatDock, SocialNotices } from './social/ChatDock.tsx';
import { InviteGameDialog } from './social/InviteGame.tsx';
import { InviteAnalysisDialog } from './social/InviteAnalysis.tsx';
import { TeamDialogs } from './social/TeamDialog.tsx';
import { SendFileDialog } from './social/SendFile.tsx';
import { accountOf, connectSocial } from './social/social.ts';
import { SOCIAL } from '../core/features.ts';
import { SafetyDialogs } from './social/Safety.tsx';

/** Ο τίτλος των μόνιμων καρτελών (και του παραθύρου) στη γλώσσα της εφαρμογής. */
function fixedTitle(t: Tab): string {
  switch (t.kind) {
    case 'library':
      return L('Βάσεις', 'Databases');
    case 'settings':
      return L('Ρυθμίσεις', 'Settings');
    case 'tactics':
      return L('Βελτίωση', 'Improve');
    case 'openings':
      return L('Ανοίγματα', 'Openings');
    case 'bots':
      return L('Παίξε με bots', 'Play bots');
    case 'books':
      return L('Βιβλία', 'Books');
    case 'friend':
      return L('Παίξε με φίλο', 'Play a friend');
    case 'share':
      return L('Κοινή ανάλυση', 'Shared analysis');
    case 'watch':
      return L('Ζωντανά', 'Watch Live');
    case 'prep':
      return L('Προετοιμασία', 'Prepare for opponent');
    case 'otb':
      return L('Τουρνουά OTB', 'OTB Tournaments');
    case 'notes':
      return L('Εκδόσεις', 'Patch Notes');
    default:
      return t.title;
  }
}

function TabIcon({ tab }: { tab: Tab }) {
  if (tab.kind === 'library') return <LayoutGrid size={15} />;
  if (tab.kind === 'db') return <Database size={15} />;
  if (tab.kind === 'settings') return <SettingsIcon size={15} />;
  if (tab.kind === 'trainer') return <GraduationCap size={15} />;
  if (tab.kind === 'tactics') return <TrendingUp size={15} />;
  if (tab.kind === 'openings') return <ChartPie size={15} />;
  if (tab.kind === 'bots') return <Bot size={15} />;
  if (tab.kind === 'books') return <BookOpen size={15} />;
  if (tab.kind === 'friend') return <Users size={15} />;
  if (tab.kind === 'share') return <Radio size={15} />;
  if (tab.kind === 'watch') return <Eye size={15} />;
  if (tab.kind === 'prep') return <Target size={15} />;
  if (tab.kind === 'otb') return <Trophy size={15} />;
  if (tab.kind === 'notes') return <Sparkles size={15} />;
  return <Swords size={15} />;
}

/**
 * Νέα έκδοση στον server (π.χ. μετά από ενημέρωση και επανεκκίνηση) ενώ το παράθυρο τρέχει ακόμη τον παλιό κώδικα: το
 * index.html δείχνει άλλο bundle από αυτό που φορτώθηκε. Έλεγχος όταν το παράθυρο ξαναπαίρνει την εστίαση και κάθε λεπτό.
 */
function useNewVersion(): boolean {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const mine = [...document.scripts].map((s) => s.src).find((src) => /\/assets\/index-[\w-]+\.js$/.test(src));
    // στο Vite (ανάπτυξη) δεν υπάρχει bundle
    if (!mine) return;
    const check = () => {
      fetch('/', { cache: 'no-store' })
        .then((r) => r.text())
        .then((html) => {
          const m = /\/assets\/index-[\w-]+\.js/.exec(html);
          if (m && !mine.endsWith(m[0])) setStale(true);
        })
        .catch(() => {});
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 60_000);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, []);
  return stale;
}

const TabPane = memo(function TabPane({ tab, isActive, visited }: { tab: Tab; isActive: boolean; visited: boolean }) {
  return (
    <section className={`window${isActive ? ' active' : ''}`}>
      {tab.kind === 'library' && <LibraryWindow />}
      {tab.kind === 'db' && <DatabaseWindow tab={tab} />}
      {tab.kind === 'game' && <BoardWindow tab={tab} active={isActive} />}
      {tab.kind === 'settings' && <SettingsWindow />}
      {tab.kind === 'trainer' && <TrainerWindow tab={tab} active={isActive} />}
      {tab.kind === 'tactics' && visited && <ImproveWindow tab={tab} active={isActive} />}
      {tab.kind === 'openings' && visited && <OpeningsWindow />}
      {tab.kind === 'bots' && visited && <BotsWindow active={isActive} />}
      {tab.kind === 'books' && visited && <BooksWindow active={isActive} />}
      {tab.kind === 'friend' && visited && <FriendWindow active={isActive} />}
      {tab.kind === 'share' && visited && <ShareWindow active={isActive} />}
      {tab.kind === 'watch' && visited && <WatchWindow active={isActive} />}
      {tab.kind === 'prep' && visited && <PrepWindow active={isActive} />}
      {tab.kind === 'otb' && visited && (
        <OtbErrorBoundary>
          <Suspense fallback={<div className="loading-screen">{L('Φόρτωση τουρνουά OTB…', 'Loading OTB Tournaments…')}</div>}>
            <LazyOtbWindow active={isActive} />
          </Suspense>
        </OtbErrorBoundary>
      )}
      {tab.kind === 'notes' && visited && <ReleaseNotesWindow active={isActive} />}
    </section>
  );
});

export function App() {
  const newVersion = useNewVersion();
  // Στοχευμένοι selectors αντί για γυμνό `useApp()`: toasts, jobs, library ή αλλαγές σε άσχετα ui πεδία (π.χ. improvePage) δεν ξαναζωγραφίζουν ολόκληρο το App
  const tabs = useApp((s) => s.tabs);
  const active = useApp((s) => s.active);
  const hasSettings = useApp((s) => Boolean(s.settings));
  const appLang = useApp((s) => s.settings?.language);
  const theme = useApp((s) => themeOf(s.settings?.ui as Record<string, unknown> | undefined));
  const showSnow = useApp((s) => snowOf(s.settings?.ui as Record<string, unknown> | undefined));
  const hiddenTabsKey = useApp((s) => JSON.stringify([...hiddenTabsOf(s.settings?.ui as Record<string, unknown> | undefined)]));
  const notationKey = useApp((s) => JSON.stringify(notationPrefsOf(s.settings?.ui as Record<string, unknown> | undefined)));
  const soundKey = useApp((s) => JSON.stringify(soundConfig(s.settings?.ui as Record<string, unknown> | undefined)));
  const socialKey = useApp((s) => {
    if (!s.settings || OPEN_KEY) return '';
    const a = accountOf(s.settings.ui as Record<string, unknown> | undefined);
    return a ? `${a.server}|${a.userId}|${a.key}` : '';
  });
  const activate = useApp((s) => s.activate);
  const openTab = useApp((s) => s.openTab);
  const loadSettings = useApp((s) => s.loadSettings);
  const refreshLibrary = useApp((s) => s.refreshLibrary);
  const unseenNotes = useUnseenReleaseNotes();
  useReleaseNotesAutoOpen(() => activate('notes'));

  useEffect(() => {
    loadSettings().catch(reportError);
    refreshLibrary().catch(reportError);
    // ξεχωριστό παράθυρο: η καρτέλα του από τον server
    if (OPEN_KEY) {
      api
        .get<{ tab: Tab }>(`/api/window/${OPEN_KEY}`)
        .then((r) => useApp.setState({ tabs: [r.tab], active: r.tab.id }))
        .catch(() => useApp.setState({ tabs: [{ id: 'library', kind: 'library', title: 'Βάσεις' }], active: 'library' }));
    }
    const t = setInterval(() => {
      if (useApp.getState().jobs.some((j) => j.status === 'running')) void refreshLibrary();
    }, 5000);
    return () => clearInterval(t);
  }, [loadSettings, refreshLibrary]);

  // «Οι παρτίδες μου» από Lichess / Chess.com: όταν μπουν νέες, η Βιβλιοθήκη (και η ανοιχτή βάση, από το πλήθος της)
  // ανανεώνεται σε κάθε παράθυρο· η ειδοποίηση μόνο στο κύριο
  useEffect(() => {
    return onServerEvent('mygames', (e: { added: number }) => {
      void useApp.getState().refreshLibrary();
      if (OPEN_KEY) return;
      useApp
        .getState()
        .toast(
          e.added === 1 ? L('Προστέθηκε 1 νέα παρτίδα στη βάση «Οι παρτίδες μου».', '1 new game added to “My games”.') : L(`Προστέθηκαν ${e.added} νέες παρτίδες στη βάση «Οι παρτίδες μου».`, `${e.added} new games added to “My games”.`),
          'ok',
        );
    });
  }, []);

  // Watch Live: κόκκινη τελεία στην καρτέλα όταν παίζεται μεγάλο event που δεν είδε ακόμη ο χρήστης
  useBigEventsPoll(!OPEN_KEY);
  const bigEvents = useBigEvents((s) => unseenEvents(s).map((e) => e.name).join(' · '));
  const activeKind = tabs.find((t) => t.id === active)?.kind;
  useEffect(() => {
    if (activeKind === 'watch') markEventsSeen();
  }, [activeKind, bigEvents]);

  // ήχος: διακόπτης, σετ και ένταση από τις ρυθμίσεις (και όταν αλλάξουν σε άλλο παράθυρο)
  useEffect(() => {
    const ui = useApp.getState().settings?.ui as Record<string, unknown> | undefined;
    setSoundConfig(soundConfig(ui));
  }, [soundKey]);

  // Φίλοι: μία σύνδεση, στο κύριο παράθυρο
  useEffect(() => {
    if (!hasSettings) return;
    const ui = useApp.getState().settings?.ui as Record<string, unknown> | undefined;
    connectSocial(!OPEN_KEY ? accountOf(ui) : null);
  }, [hasSettings, socialKey]);

  // θέμα εμφάνισης (φωτεινό, σκοτεινό & pattern themes) + απαλό χιόνι + προτιμήσεις παρτιτούρας
  const hasPatternBg = isPatternTheme(theme);
  const toggleSnow = () => void useApp.getState().saveUi({ snow: !showSnow }).catch(reportError);
  useEffect(() => {
    const root = document.documentElement;
    const dark = isDarkUiTheme(theme);
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-scheme', dark ? 'dark' : 'light');
    if (hasPatternBg) root.setAttribute('data-patterned', '1');
    else root.removeAttribute('data-patterned');
    applyNotationVars(root, useApp.getState().settings?.ui as Record<string, unknown> | undefined, dark);
    // το χρώμα της γραμμής καρτελών: με αυτό το Electron βάφει τα κουμπιά του παραθύρου (γραμμή τίτλου)
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'theme-color' })));
    meta.content = getComputedStyle(root).getPropertyValue('--tab-bg').trim();
  }, [theme, hasPatternBg, notationKey]);

  // απόκρυψη καρτελών: αν η τρέχουσα καρτέλα μόλις κρύφτηκε από τις Ρυθμίσεις, επιστροφή στις Βάσεις
  // (όχι στην αρχική φόρτωση ρυθμίσεων, ώστε τα Patch Notes να ανοίγουν 1 φορά μετά από ενημέρωση ακόμα κι αν η καρτέλα τους είναι κρυμμένη)
  const hiddenTabs = new Set<string>(JSON.parse(hiddenTabsKey) as string[]);
  const prevHiddenRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (OPEN_KEY || !hasSettings) return;
    const hidden = new Set<string>(JSON.parse(hiddenTabsKey) as string[]);
    const prev = prevHiddenRef.current;
    prevHiddenRef.current = hidden;
    if (prev && hidden.has(useApp.getState().active) && !prev.has(useApp.getState().active)) activate('library');
  }, [hasSettings, hiddenTabsKey, activate]);

  const close = (id: string) => {
    const tab = useApp.getState().tabs.find((t) => t.id === id);
    if (!tab || (FIXED_TABS.includes(tab.id) && !OPEN_KEY)) return;
    // παρτίδα με αλλαγές: «Αποθήκευση / Χωρίς αποθήκευση / Άκυρο» (στο παράθυρο της σκακιέρας)
    if (tab.kind === 'game' && tab.title.startsWith('• ')) {
      useApp.setState({ closeRequest: id, active: id });
      return;
    }
    dropController(id);
    useApp.getState().closeTab(id);
  };

  // γενικές συντομεύσεις (σταθερός listener μία φορά)
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        useApp.getState().openTab({ id: newTabId('game'), kind: 'game', title: L('Νέα παρτίδα', 'New game'), fen: START_FEN });
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        const id = useApp.getState().active;
        const tab = useApp.getState().tabs.find((t) => t.id === id);
        if (!tab || (FIXED_TABS.includes(tab.id) && !OPEN_KEY)) return;
        if (tab.kind === 'game' && tab.title.startsWith('• ')) {
          useApp.setState({ closeRequest: id, active: id });
          return;
        }
        dropController(id);
        useApp.getState().closeTab(id);
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  // Το × του ίδιου του παραθύρου με αλλαγές: η σελίδα ζητά επιβεβαίωση και ο server (browser.ts)
  // απορρίπτει αμέσως το μήνυμα του browser, οπότε το παράθυρο μένει ανοιχτό και εμφανίζεται μόνο η
  // δική μας ερώτηση «Αποθήκευση;» στο κέντρο. (Χωρίς τον server: πρώτα το μήνυμα του browser.)
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      const dirty = useApp.getState().tabs.find((t) => t.kind === 'game' && t.title.startsWith('• '));
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
      setTimeout(() => {
        useApp.setState({ closeRequest: dirty.id, active: dirty.id });
        void api.post('/api/window/asked', { key: OPEN_KEY ?? 'main' }).catch(() => {});
      }, 150);
    };
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, []);

  // τίτλος του παραθύρου (ξεχωρίζει στη γραμμή εργασιών)
  const current = tabs.find((t) => t.id === active);
  const name = !current || (current.kind === 'library' && !OPEN_KEY) ? '' : fixedTitle(current);
  useEffect(() => {
    document.title = name ? `${name} — Ruru Chess` : 'Ruru Chess';
  }, [name]);

  // ξεχωριστό παράθυρο που έκλεισε η τελευταία του καρτέλα (αν το browser δεν το κλείσει)
  const hadTabs = useRef(false);
  if (tabs.length) hadTabs.current = true;
  // η Βελτίωση φορτώνεται την πρώτη φορά που ανοίγει (όχι με την εκκίνηση)
  const visited = useRef(new Set<string>());
  visited.current.add(active);
  // κλάση overflow στις καρτέλες: λεπτή μπάρα πάνω από το περιεχόμενο + no-drag για να πιάνεται
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const check = () => {
      const el = tabsRef.current;
      if (!el) return;
      el.classList.toggle('overflow', el.scrollWidth > el.clientWidth);
      // η μπάρα πέφτει κάτω από τη σειρά· όσο ύψος πιάνει (0 στις overlay μπάρες του Firefox)
      el.style.marginBottom = `${el.clientHeight - el.offsetHeight}px`;
    };
    check(); // σε κάθε render: καρτέλες/τίτλοι αλλάζουν μόνο μέσω state
    addEventListener('resize', check);
    return () => removeEventListener('resize', check);
  });
  if (OPEN_KEY && !tabs.length && hadTabs.current) {
    return (
      <div className="loading-screen">
        {L('Μπορείς να κλείσεις αυτό το παράθυρο.', 'You can close this window.')}
      </div>
    );
  }
  if (!hasSettings || !tabs.length) return <div className="loading-screen">Ruru…</div>;

  return (
    <div className="app" key={appLang ?? language()}>
      <header className="tabbar">
        <div
          className="brand"
          title={OPEN_KEY ? L('Βάσεις (κύριο παράθυρο)', 'Databases (main window)') : 'Ruru Chess'}
          onClick={() => (OPEN_KEY ? openTab({ id: 'library', kind: 'library', title: 'Βάσεις' }) : activate('library'))}
        >
          <img src="/icon.png?v=3.0.0" alt="" />
        </div>
        <div className="tabs" ref={tabsRef} onWheel={(e) => !e.deltaX && (e.currentTarget.scrollLeft -= e.deltaY)}>
          {(OPEN_KEY ? tabs : tabs.filter((t) => t.id === 'library' || !hiddenTabs.has(t.id) || t.id === active)).map((t) => (
            <div
              key={t.id}
              className={`tab${t.id === active ? ' active' : ''}`}
              data-guide={FIXED_TABS.includes(t.id) ? `tab-${t.kind}` : undefined}
              onClick={() => activate(t.id)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  close(t.id);
                }
              }}
              title={t.title}
            >
              <TabIcon tab={t} />
              <span className="tab-title">{fixedTitle(t)}</span>
              {t.kind === 'watch' && bigEvents && <span className="tab-dot" title={L(`Live τώρα: ${bigEvents}`, `Live now: ${bigEvents}`)} aria-label={L(`Live τώρα: ${bigEvents}`, `Live now: ${bigEvents}`)} />}
              {t.kind === 'notes' && unseenNotes && <span className="tab-dot" title={L('Νέα έκδοση — δες τι άλλαξε', 'New version — see what changed')} aria-label={L('Νέα έκδοση', 'New version')} />}
              {t.kind !== 'library' && (!(FIXED_TABS.includes(t.id) && !OPEN_KEY) || hiddenTabs.has(t.id)) && (
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (FIXED_TABS.includes(t.id) && !OPEN_KEY) activate('library');
                    else close(t.id);
                  }}
                  aria-label={L('Κλείσιμο', 'Close')}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="tabbar-actions">
          {(theme === 'christmas' || showSnow) && (
            <button
              className={`icon-btn${showSnow ? ' on' : ''}`}
              aria-pressed={showSnow}
              title={showSnow ? L('Παύση χιονιού', 'Pause snow') : L('Χιόνι στο φόντο', 'Falling snow')}
              onClick={toggleSnow}
            >
              <Snowflake size={16} />
            </button>
          )}
          <button className="icon-btn" title={L('Νέα παρτίδα (Ctrl+N)', 'New game (Ctrl+N)')} onClick={() => openTab({ id: newTabId('game'), kind: 'game', title: L('Νέα παρτίδα', 'New game'), fen: START_FEN })}>
            <FilePlus2 size={17} />
          </button>
          <ScreenSnipTopButton />
          <SoundButton />
          <FeedbackButton />
          <HelpButton
            canRestartGuide={!OPEN_KEY}
            onRestartGuide={() => {
              restartGuide();
              activate('library');
            }}
            onOpenReleaseNotes={() => openTab(NOTES_TAB)}
            onOpenSettings={() => openTab({ id: 'settings', kind: 'settings', title: 'Settings' })}
          />
          <button className="icon-btn" title={L('Ρυθμίσεις', 'Settings')} onClick={() => openTab({ id: 'settings', kind: 'settings', title: 'Settings' })}>
            <SettingsIcon size={17} />
          </button>
        </div>
      </header>
      {newVersion && (
        <div className="new-version" role="status">
          {L('Το Ruru ενημερώθηκε σε νέα έκδοση. Ανανέωσε το παράθυρο για να τη δεις.', 'Ruru has been updated. Reload the window to see the new version.')}
          <button className="primary" onClick={() => location.reload()}>
            {L('Ανανέωση', 'Reload')}
          </button>
        </div>
      )}
      <main className="windows">
        {hasPatternBg && <div className={`pattern-bg p-${theme}`} aria-hidden="true" />}
        {showSnow && <SnowOverlay />}
        {tabs.map((t) => (
          <TabPane key={t.id} tab={t} isActive={t.id === active} visited={visited.current.has(t.id)} />
        ))}
      </main>
      {SOCIAL && !OPEN_KEY && <ChatDock />}
      {SOCIAL && !OPEN_KEY && <SocialNotices />}
      {SOCIAL && !OPEN_KEY && <InviteGameDialog />}
      {SOCIAL && !OPEN_KEY && <InviteAnalysisDialog />}
      {SOCIAL && !OPEN_KEY && <TeamDialogs />}
      {SOCIAL && <SendFileDialog />}
      {SOCIAL && !OPEN_KEY && <SafetyDialogs />}
      <ScreenSnipHost />
      <Toasts />
      <Guide />
    </div>
  );
}
