// Targeted SEO pages (EN at root /<slug>/, and EL at /el/<slug>/ where el is defined).
// Each page uses the same layout as the home page (renderLanding in page.mjs)
// and is automatically added to sitemap.xml, llms.txt, and the footer.
// ctaDownloads: download buttons link to all-platform downloads (#download) instead of the .exe.
export default [
  {
    slug: 'live-chess-analysis',
    img: 'share',
    homeSection: 'study',
    demoUrl: 'https://youtu.be/x8G3wYcd5SQ',
    en: {
      navLabel: 'Shared Live Chess Analysis',
      title: 'Free Shared Live Chess Analysis with Voice, Camera & Video | Ruru Chess',
      description:
        'Analyze chess live with friends, students or study teams for free. A shared board where everyone moves pieces, with Stockfish lines, arrows, encrypted voice and camera, and synced video. Host on Windows, macOS or Linux; guests join in the browser.',
      keywords:
        'shared live chess analysis, analyze chess together online, chess coaching board voice video, collaborative chess board free, chess lesson app Mac Linux, play.ruruchess.com',
      eyebrow: 'Live Study & Coaching · play.ruruchess.com',
      h1: 'Analyze chess live together, with voice, camera &amp; video.',
      lead: 'Send a single link on <strong>play.ruruchess.com</strong>: your friend or student joins straight from their browser with no account, or inside Ruru Chess on Windows, macOS or Linux. Everyone can move pieces and explore variations together on a crisp synced board, with the host’s Stockfish lines, encrypted WebRTC voice and camera, and YouTube, Twitch or Kick streams beside the board.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows installer · {setupMB} MB · Guests join free in the browser',
      imgAlt: 'Ruru Chess Shared Live Analysis showing Kasparov vs Topalov with Stockfish, embedded video panel, voice controls, and room chat',
      stepsEyebrow: 'Study together in seconds',
      stepsTitle: 'Host a live chess analysis session in 4 steps',
      steps: [
        [
          'Open any game or live broadcast',
          'Start from a database game, a tournament game you just finished, a blank board, or any live tournament broadcast in Watch Live.',
        ],
        [
          'Create a Shared Analysis room',
          'Click Shared Analysis in Ruru Chess on Windows, macOS or Linux to get a private room link on play.ruruchess.com, or invite friends and study teams in one click.',
        ],
        [
          'Friends join in the browser or in Ruru',
          'Guests open your link in any modern browser with zero account setup, or open it directly in their own Ruru Chess desktop app.',
        ],
        [
          'Move pieces together with voice & video',
          'Everyone can test variations and draw arrows live, follow the host’s Stockfish lines, talk over encrypted WebRTC voice and camera, and watch YouTube, Twitch or Kick side by side.',
        ],
      ],
      featuresEyebrow: 'Built for coaches, clubs & friends',
      featuresTitle: 'No more juggling Discord, screen share & static boards',
      featuresLead:
        'Everything needed for a live chess lesson, post-mortem, or tournament watch party works smoothly in one clean workspace.',
      cards: [
        {
          tag: 'Interactive Synced Board',
          title: 'Everyone moves pieces & explores lines live',
          text: 'Students and friends do not just watch a blurry screen share. Guests click your link in any browser (no account needed) and interact directly on a crisp, real-time chessboard.',
        },
        {
          tag: 'Encrypted Voice & Camera',
          title: 'Built-in WebRTC audio & video with TURN',
          text: 'Talk naturally while analyzing with end-to-end encrypted WebRTC voice and camera backed by Cloudflare TURN for reliable connections behind strict firewalls.',
        },
        {
          tag: 'Watch Together',
          title: 'Synced YouTube, Twitch & Kick video',
          text: 'Open a live tournament stream or chess lecture right inside Ruru Chess. Choose “For everyone” to watch together (with synced YouTube play, pause and seek) or “Only for me”.',
        },
        {
          tag: 'Friends & Study Teams',
          title: 'Permanent teams & one-click PGN sharing',
          text: 'Create an optional account (no email or password, 16+) for a permanent friends list, study teams with roles, live presence, direct PGN file import in chat, and one-click team invites.',
        },
      ],
      compareEyebrow: 'Better than screen sharing',
      compareTitle: 'Screen sharing a chess app vs. Ruru Shared Analysis',
      compareCols: ['Feature', 'Zoom / Discord screen share', 'Ruru Shared Analysis'],
      compareRows: [
        ['Everyone can move pieces & suggest lines', 'Only the host controls the board', 'Real-time synced board, variations & arrows'],
        ['Board & notation sharpness', 'Blurry video compression', 'Native crisp board for every participant'],
        ['Voice & camera included', 'Separate app required', 'Built-in encrypted WebRTC voice & camera'],
        ['Share host Stockfish lines', 'Only as video pixels', 'Live shared engine lines & evaluation'],
        ['Save the analyzed game directly to DB', 'Manual export & send later', 'Save straight into your local database / PGN'],
        ['Host from Mac or Linux', 'Depends on the chess app', 'Native Ruru Chess on Windows, macOS & Linux'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Shared live chess analysis FAQ',
      faq: [
        [
          'Do my friends or students need to install Ruru Chess to join?',
          'No. Anyone with your play.ruruchess.com room link can join directly in their web browser with no download and no account required.',
        ],
        [
          'Can guests move pieces and try variations too?',
          'Yes. Participants share the live board in real time, so coaches, students, and friends can test moves, branches, and colored arrows together.',
        ],
        [
          'Is Shared Live Analysis free for coaches and study groups?',
          'Yes. Hosting rooms, sharing Stockfish lines, and using encrypted voice/camera is free with no time limits or paywalls.',
        ],
        [
          'Can I host from a Mac or a Linux computer?',
          'Yes. Since v4.0.0 Ruru Chess runs natively on Windows, macOS (Apple Silicon and Intel) and Linux (x64 and arm64), and every version can host or join the same Shared Analysis rooms. Guests without the app simply use their browser.',
        ],
        [
          'Can we analyze live tournament broadcasts together?',
          'Yes. Open Watch Live in Ruru Chess, pick any live tournament game, and turn it into a Shared Analysis room in one click, even with an embedded stream alongside.',
        ],
        [
          'Can we go through a game I just finished?',
          'Yes. Open the finished game in a Shared Analysis room and step through the critical moments together with the host’s Stockfish lines. To review it on your own first, see <a href="../free-chess-game-review/">Free Chess Game Review</a>.',
        ],
        [
          'Is the voice and camera call encrypted?',
          'Yes. Voice and camera streams use encrypted WebRTC connections, with Cloudflare TURN fallback when direct peer-to-peer connections are blocked by a network.',
        ],
      ],
      ctaTitle: 'Host your next chess lesson or study session in one click.',
      ctaLead: 'Free, open-source desktop app for Windows, macOS and Linux with live synced analysis, encrypted voice, and browser guest access.',
    },
    el: {
      navLabel: 'Κοινή Ζωντανή Ανάλυση',
      title: 'Δωρεάν Κοινή Ζωντανή Ανάλυση Σκακιού με Φωνή, Κάμερα & Βίντεο | Ruru Chess',
      description:
        'Ανάλυσε σκάκι ζωντανά με φίλους, μαθητές ή ομάδες μελέτης δωρεάν. Κοινή σκακιέρα όπου όλοι κινούν κομμάτια, με Stockfish, βέλη, κρυπτογραφημένη φωνή και κάμερα και συγχρονισμένο βίντεο. Οικοδεσπότης σε Windows, macOS ή Linux· οι καλεσμένοι μπαίνουν από browser.',
      keywords:
        'κοινή ανάλυση σκακιού online, ζωντανή ανάλυση σκακιού, μάθημα σκακιού online σκακιέρα φωνή, κοινή σκακιέρα δωρεάν, πρόγραμμα σκακιού Mac Linux, play.ruruchess.com',
      eyebrow: 'Ζωντανή Μελέτη & Προπόνηση · play.ruruchess.com',
      h1: 'Αναλύστε σκάκι ζωντανά μαζί, με φωνή, κάμερα &amp; βίντεο.',
      lead: 'Στείλε ένα link στο <strong>play.ruruchess.com</strong>: ο φίλος ή ο μαθητής σου μπαίνει κατευθείαν από τον browser χωρίς λογαριασμό, ή μέσα από το Ruru Chess σε Windows, macOS ή Linux. Όλοι κινούν κομμάτια και δοκιμάζουν βαριάντες ζωντανά σε πεντακάθαρη σκακιέρα, με τις γραμμές Stockfish του οικοδεσπότη, κρυπτογραφημένη φωνή και κάμερα WebRTC και YouTube, Twitch ή Kick δίπλα στη σκακιέρα.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Εγκαταστάτης Windows · {setupMB} MB · Οι φίλοι μπαίνουν δωρεάν από browser',
      imgAlt: 'Κοινή ζωντανή ανάλυση στο Ruru Chess με Stockfish, ενσωματωμένο βίντεο, φωνή, κάμερα και chat',
      stepsEyebrow: 'Μελέτη μαζί σε δευτερόλεπτα',
      stepsTitle: 'Άνοιξε δωμάτιο κοινής ανάλυσης σε 4 βήματα',
      steps: [
        [
          'Άνοιξε παρτίδα ή ζωντανή μετάδοση',
          'Ξεκίνα από παρτίδα βάσης, από παρτίδα που μόλις έπαιξες, από άδεια σκακιέρα ή από οποιοδήποτε ζωντανό τουρνουά στο «Ζωντανά».',
        ],
        [
          'Φτιάξε δωμάτιο Κοινής Ανάλυσης',
          'Πάτα «Κοινή ανάλυση» στο Ruru Chess (Windows, macOS ή Linux) για να πάρεις ιδιωτικό link στο play.ruruchess.com, ή κάλεσε φίλους και ομάδες με ένα κλικ.',
        ],
        [
          'Οι φίλοι μπαίνουν από browser ή Ruru',
          'Όποιος πάρει το link μπαίνει αμέσως από οποιονδήποτε browser χωρίς εγγραφή, ή το ανοίγει απευθείας στην εφαρμογή Ruru Chess.',
        ],
        [
          'Κινείτε κομμάτια μαζί με φωνή & βίντεο',
          'Δοκιμάστε βαριάντες και βέλη όλοι μαζί, δείτε τις γραμμές Stockfish του οικοδεσπότη, μιλήστε με κρυπτογραφημένη φωνή και κάμερα και δείτε YouTube, Twitch ή Kick δίπλα στη σκακιέρα.',
        ],
      ],
      featuresEyebrow: 'Για προπονητές, συλλόγους & φίλους',
      featuresTitle: 'Τέλος το μπέρδεμα με Discord, screen share & θολές σκακιέρες',
      featuresLead:
        'Όλα όσα χρειάζεσαι για ένα μάθημα σκακιού, ανάλυση μετά την παρτίδα ή παρακολούθηση τουρνουά με παρέα σε ένα καθαρό περιβάλλον.',
      cards: [
        {
          tag: 'Διαδραστική Σκακιέρα',
          title: 'Όλοι κινούν κομμάτια & δοκιμάζουν ιδέες live',
          text: 'Οι φίλοι και οι μαθητές δεν βλέπουν απλώς ένα θολό screen share. Μπαίνουν με ένα link από τον browser (χωρίς λογαριασμό) και κινούν κομμάτια σε πραγματικό χρόνο.',
        },
        {
          tag: 'Κρυπτογραφημένη Φωνή & Κάμερα',
          title: 'Ενσωματωμένο WebRTC audio/video με TURN',
          text: 'Μιλάτε φυσικά ενώ αναλύετε, με κρυπτογραφημένη φωνή και κάμερα WebRTC και Cloudflare TURN για σταθερή σύνδεση ακόμα και πίσω από αυστηρά δίκτυα.',
        },
        {
          tag: 'Παρακολούθηση Μαζί',
          title: 'Συγχρονισμένο YouTube, Twitch & Kick',
          text: 'Άνοιξε ζωντανή μετάδοση τουρνουά ή σκακιστικό βίντεο μέσα στο Ruru Chess. Διάλεξε «Για όλους» (με συγχρονισμένο play, pause και seek στο YouTube) ή «Μόνο για μένα».',
        },
        {
          tag: 'Φίλοι & Ομάδες Μελέτης',
          title: 'Μόνιμες ομάδες & άμεση ανταλλαγή PGN',
          text: 'Με προαιρετικό λογαριασμό (χωρίς email ή κωδικό, 16+) έχεις λίστα φίλων, ομάδες μελέτης με ρόλους, εισαγωγή αρχείων PGN με ένα κλικ στο chat και άμεσες προσκλήσεις.',
        },
      ],
      compareEyebrow: 'Καλύτερο από screen share',
      compareTitle: 'Κοινή χρήση οθόνης vs. Κοινή Ανάλυση Ruru',
      compareCols: ['Δυνατότητα', 'Zoom / Discord screen share', 'Κοινή Ανάλυση Ruru'],
      compareRows: [
        ['Όλοι κινούν κομμάτια & προτείνουν βαριάντες', 'Μόνο ένας ελέγχει τη σκακιέρα', 'Συγχρονισμένη σκακιέρα, βαριάντες & βέλη σε πραγματικό χρόνο'],
        ['Καθαρότητα σκακιέρας & σημειογραφίας', 'Θολή συμπίεση βίντεο', 'Πεντακάθαρη σκακιέρα σε κάθε συσκευή'],
        ['Φωνή & κάμερα μαζί', 'Χρειάζεται ξεχωριστή εφαρμογή', 'Ενσωματωμένη κρυπτογραφημένη φωνή & κάμερα WebRTC'],
        ['Κοινή μηχανή Stockfish', 'Μόνο ως εικόνα οθόνης', 'Ζωντανές γραμμές μηχανής & αξιολόγηση'],
        ['Αποθήκευση της ανάλυσης σε βάση', 'Χειροκίνητη αποστολή μετά', 'Άμεση αποθήκευση στην τοπική σου βάση / PGN'],
        ['Οικοδεσπότης από Mac ή Linux', 'Εξαρτάται από την εφαρμογή σκακιού', 'Εγγενές Ruru Chess σε Windows, macOS & Linux'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την κοινή ζωντανή ανάλυση',
      faq: [
        [
          'Χρειάζεται να κατεβάσουν το Ruru Chess οι φίλοι ή οι μαθητές μου;',
          'Όχι. Όποιος έχει το link του δωματίου στο play.ruruchess.com μπαίνει απευθείας από τον browser του, χωρίς εγκατάσταση και χωρίς λογαριασμό.',
        ],
        [
          'Μπορούν και οι καλεσμένοι να κινούν κομμάτια και βαριάντες;',
          'Ναι. Όλοι μοιράζονται τη σκακιέρα σε πραγματικό χρόνο, ώστε προπονητές, μαθητές και φίλοι να δοκιμάζουν κινήσεις, βαριάντες και χρωματιστά βέλη μαζί.',
        ],
        [
          'Είναι δωρεάν η κοινή ζωντανή ανάλυση για προπονητές και ομάδες;',
          'Ναι. Η δημιουργία δωματίων, η κοινή μηχανή Stockfish και η κρυπτογραφημένη φωνή/κάμερα είναι δωρεάν χωρίς χρονικό όριο.',
        ],
        [
          'Μπορώ να είμαι οικοδεσπότης από Mac ή Linux;',
          'Ναι. Από την έκδοση 4.0.0 το Ruru Chess τρέχει εγγενώς σε Windows, macOS (Apple Silicon και Intel) και Linux (x64 και arm64), και κάθε έκδοση ανοίγει ή μπαίνει στα ίδια δωμάτια Κοινής Ανάλυσης. Όσοι δεν έχουν την εφαρμογή μπαίνουν απλώς από τον browser.',
        ],
        [
          'Μπορούμε να αναλύσουμε ζωντανές παρτίδες τουρνουά μαζί;',
          'Ναι. Από το «Ζωντανά» του Ruru Chess επιλέγεις οποιαδήποτε παρτίδα μεγάλου τουρνουά και τη μετατρέπεις σε δωμάτιο Κοινής Ανάλυσης με ένα κλικ.',
        ],
        [
          'Μπορούμε να δούμε μαζί μια παρτίδα που μόλις τελείωσε;',
          'Ναι. Άνοιξε την παρτίδα σε δωμάτιο Κοινής Ανάλυσης και περάστε μαζί τις κρίσιμες στιγμές με τις γραμμές Stockfish του οικοδεσπότη. Για ανάλυση μόνος σου πρώτα, δες τη <a href="../free-chess-game-review/">Δωρεάν Ανάλυση Παρτίδας</a>.',
        ],
        [
          'Είναι κρυπτογραφημένη η φωνή και η κάμερα;',
          'Ναι. Ο ήχος και το βίντεο μεταδίδονται με κρυπτογραφημένο WebRTC και υποστήριξη Cloudflare TURN όταν ένα δίκτυο μπλοκάρει απευθείας συνδέσεις.',
        ],
      ],
      ctaTitle: 'Ξεκίνα το επόμενο μάθημα ή κοινή ανάλυση με ένα κλικ.',
      ctaLead: 'Δωρεάν, ανοιχτού κώδικα εφαρμογή για Windows, macOS και Linux με συγχρονισμένη σκακιέρα, κρυπτογραφημένη φωνή και είσοδο φίλων από browser.',
    },
  },

  {
    slug: 'free-chess-database-windows',
    img: 'analysis',
    homeSection: 'analysis',
    en: {
      navLabel: 'Free Chess Database (Windows)',
      title: 'Free Open-Source Chess Database Software for Windows | Ruru Chess',
      description:
        'A fast, free, open-source desktop chess database for Windows 10 and 11, also native on macOS and Linux. Handle millions of games locally in SQLite, open .pgn, .cbh, .cbv and .si4 files, search positions, and train repertoires offline.',
      keywords:
        'free chess database, free chess database software Windows, open source chess database, local chess database PC, PGN database manager Windows, chess database Mac Linux, Ruru Chess',
      eyebrow: 'Free & Open-Source Desktop Database · Windows 10 & 11',
      h1: 'A fast, free chess database built for Windows.',
      lead: '<strong>Ruru Chess</strong> gives tournament players, coaches, and club players a modern local chess database with no subscriptions, no ads, and no cloud lock-in. Index millions of games on your PC, open <code>.pgn</code>, <code>.cbh</code>, <code>.cbv</code>, and <code>.si4</code> files, search by exact position or maneuver, and build your opening repertoire offline. The same app also runs natively on <strong>macOS</strong> and <strong>Linux</strong>.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · {setupMB} MB · Windows 10 & 11 (64-bit) · GPL / AGPL',
      imgAlt: 'Ruru Chess desktop workspace analyzing Kasparov vs Topalov 1999 with multi-PV lines, board arrows, and figurine notation',
      stepsEyebrow: 'Get started in minutes',
      stepsTitle: 'Set up your local chess library in 4 steps',
      steps: [
        [
          'Install on Windows 10 or 11',
          'Download the 64-bit installer or portable ZIP (native .dmg, .AppImage and .deb packages exist for macOS and Linux too). Runs as a standalone desktop app, with no account, no license key and no telemetry.',
        ],
        [
          'Import or open your game collections',
          'Open .pgn, .cbh, .cbv, and .si4 databases directly, even inside .7z or .zip archives, without modifying your original files.',
        ],
        [
          'Set a reference database',
          'Point Ruru to any large collection (such as Lumbra’s Gigabase) for instant opening move statistics, Elo performance, and novelty detection.',
        ],
        [
          'Search, annotate & train repertoires',
          'Filter millions of games by player, Elo, ECO, position, or material balance, annotate games cleanly, and drill your repertoire with spaced repetition.',
        ],
      ],
      featuresEyebrow: 'Built for big databases',
      featuresTitle: 'Local desktop speed with zero subscriptions',
      featuresLead:
        'Your games stay on your own computer in fast SQLite indexes, ready whenever you are, even completely offline at a tournament.',
      cards: [
        {
          tag: 'Multi-Format Support',
          title: 'Reads .pgn, .cbh, .cbv & .si4 natively',
          text: 'Open your existing game collections without converting everything first. Clean up duplicates, unify player name spellings, and export standard PGN anytime.',
        },
        {
          tag: 'Deep Search Engine',
          title: 'Position, material & maneuver search',
          text: 'Filter millions of games by player, Elo, ECO, year, exact board position, material balance, or specific piece maneuvers in seconds.',
        },
        {
          tag: 'Opening Reference & Repertoire',
          title: 'Move trees, novelties & Polyglot export',
          text: 'Inspect win/draw/loss scores and performance ratings per move, detect novelties automatically, practice your lines with spaced repetition, and export to PGN or Polyglot (.bin).',
        },
        {
          tag: 'Complete Study Suite',
          title: 'Engines, game review, prep, tournaments & tactics',
          text: 'Includes Stockfish/Lc0/Maia analysis, Full Game Review with Ruru Coach, opponent prep dossiers, an OTB tournament finder, shared live study rooms, and millions of offline puzzles.',
        },
      ],
      compareEyebrow: 'Why local & open source',
      compareTitle: 'Cloud-only chess sites vs. Ruru Chess on Windows',
      compareCols: ['Feature', 'Cloud-only chess sites', 'Ruru Chess (Free)'],
      compareRows: [
        ['Millions of games offline on your PC', 'Requires internet & storage limits', 'Fast local SQLite indexes, 100% offline'],
        ['Opens .pgn, .cbh, .cbv & .si4 files', 'Usually PGN only with size caps', 'Opens all four formats, even inside .7z/.zip'],
        ['Deep position & material search', 'Often limited or paywalled', 'Full local search + duplicate cleanup'],
        ['Price & ownership', 'Recurring subscriptions', 'Free and open source (GPL / AGPL)'],
        ['Privacy & telemetry', 'Accounts & tracking', 'Zero ads, zero cookies, zero telemetry'],
        ['Same app on macOS & Linux', 'Browser only', 'Native .dmg, .AppImage & .deb packages'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Free chess database FAQ',
      faq: [
        [
          'Can Ruru Chess handle databases with millions of games?',
          'Yes. Ruru Chess indexes games locally in SQLite directly on your Windows PC so position search, opening reference, and player filters stay fast on huge collections.',
        ],
        [
          'Does Ruru Chess come with a game database bundled?',
          'No game database is bundled with the installer so it stays small and clean. You can open any database you already own or free non-commercial collections such as Lumbra’s Gigabase from its official site.',
        ],
        [
          'Which chess file formats does Ruru Chess open?',
          'Ruru Chess opens .pgn, .cbh, .cbv, and .si4 files, including inside .7z and .zip archives, without altering your original files.',
        ],
        [
          'Is there a Mac or Linux version of this chess database?',
          'Yes. Since v4.0.0 the same free app runs natively on macOS (Apple Silicon and Intel) and Linux (x64 and arm64, .AppImage and .deb), with the same database formats and search. See the <a href="../chessbase-alternative-mac-linux/">Mac and Linux guide</a>.',
        ],
        [
          'Is there any paid pro version or game limit?',
          'No. Ruru Chess is 100% free and open source (GPL / AGPL) with no game limits and no paid tiers.',
        ],
      ],
      ctaTitle: 'Organize your entire chess library locally, for free.',
      ctaLead: 'Fast, open-source chess database for Windows (also on macOS and Linux) with zero subscriptions, zero ads, and full offline support.',
    },
    el: {
      navLabel: 'Δωρεάν Βάση Σκακιού (Windows)',
      title: 'Δωρεάν Πρόγραμμα Βάσης Σκακιού για Windows (Ανοιχτός Κώδικας) | Ruru Chess',
      description:
        'Γρήγορη, δωρεάν και ανοιχτού κώδικα βάση δεδομένων σκακιού για Windows 10 & 11, και εγγενώς για macOS και Linux. Εκατομμύρια παρτίδες τοπικά, άνοιγμα .pgn, .cbh, .cbv & .si4, αναζήτηση θέσεων και ρεπερτόριο offline.',
      keywords:
        'δωρεάν βάση σκακιού, πρόγραμμα βάσης σκακιού Windows, βάση παρτίδων σκακιού δωρεάν, διαχείριση PGN Windows, βάση σκακιού Mac Linux, Ruru Chess',
      eyebrow: 'Δωρεάν Βάση Σκακιού · Windows 10 & 11',
      h1: 'Μια γρήγορη, δωρεάν βάση σκακιού για Windows.',
      lead: 'Το <strong>Ruru Chess</strong> δίνει σε παίκτες τουρνουά, προπονητές και φίλους του σκακιού μια σύγχρονη τοπική βάση παρτίδων χωρίς συνδρομές, διαφημίσεις ή υποχρεωτικό cloud. Διαχειρίσου εκατομμύρια παρτίδες στον υπολογιστή σου, άνοιξε αρχεία <code>.pgn</code>, <code>.cbh</code>, <code>.cbv</code> και <code>.si4</code>, ψάξε θέσεις ή μανούβρες και χτίσε το ρεπερτόριό σου offline. Η ίδια εφαρμογή τρέχει εγγενώς και σε <strong>macOS</strong> και <strong>Linux</strong>.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · {setupMB} MB · Windows 10 & 11 (64-bit) · GPL / AGPL',
      imgAlt: 'Το Ruru Chess σε ανάλυση παρτίδας Kasparov εναντίον Topalov 1999 με γραμμές μηχανής, βέλη και σημειογραφία',
      stepsEyebrow: 'Ξεκίνα σε λίγα λεπτά',
      stepsTitle: 'Οργάνωσε τη σκακιστική σου βιβλιοθήκη σε 4 βήματα',
      steps: [
        [
          'Εγκατάσταση σε Windows 10 ή 11',
          'Κατέβασε τον εγκαταστάτη 64-bit ή το φορητό ZIP (υπάρχουν και εγγενή πακέτα .dmg, .AppImage και .deb για macOS και Linux). Τρέχει ως αυτόνομη εφαρμογή, χωρίς λογαριασμό, κλειδιά άδειας ή τηλεμετρία.',
        ],
        [
          'Άνοιξε τις υπάρχουσες βάσεις σου',
          'Άνοιξε αρχεία .pgn, .cbh, .cbv και .si4 απευθείας, ακόμα και μέσα από .7z ή .zip, χωρίς να πειραχτούν τα αρχικά σου αρχεία.',
        ],
        [
          'Όρισε βάση αναφοράς ανοιγμάτων',
          'Σύνδεσε οποιαδήποτε μεγάλη βάση (π.χ. τη Lumbra’s Gigabase) για άμεσα στατιστικά ανοιγμάτων, επίδοση Elo και εντοπισμό καινοτομίας.',
        ],
        [
          'Αναζήτηση, σχολιασμός & ρεπερτόριο',
          'Φιλτράρισε εκατομμύρια παρτίδες κατά παίκτη, Elo, ECO, θέση ή υλικό, σχολίασε καθαρά και εξασκήσου στο ρεπερτόριό σου με επανάληψη σε διαστήματα.',
        ],
      ],
      featuresEyebrow: 'Για μεγάλες βάσεις',
      featuresTitle: 'Ταχύτητα τοπικού υπολογιστή χωρίς συνδρομές',
      featuresLead:
        'Οι παρτίδες σου μένουν στον δικό σου δίσκο με γρήγορα ευρετήρια SQLite, έτοιμες ανά πάσα στιγμή, ακόμα και χωρίς ίντερνετ σε τουρνουά.',
      cards: [
        {
          tag: 'Πολλαπλές Μορφές',
          title: 'Διαβάζει .pgn, .cbh, .cbv & .si4 απευθείας',
          text: 'Άνοιξε τις συλλογές σου χωρίς προηγούμενη μετατροπή. Καθάρισε διπλότυπες παρτίδες, ενοποίησε ορθογραφίες ονομάτων και κάνε εξαγωγή σε στάνταρ PGN.',
        },
        {
          tag: 'Βαθιά Αναζήτηση',
          title: 'Αναζήτηση θέσης, υλικού & μανούβρας',
          text: 'Φιλτράρισε εκατομμύρια παρτίδες κατά παίκτη, Elo, ECO, έτος, ακριβή θέση στη σκακιέρα, ισορροπία υλικού ή συγκεκριμένες μανούβρες κομματιών.',
        },
        {
          tag: 'Θεωρία & Ρεπερτόριο',
          title: 'Δέντρα ανοιγμάτων, καινοτομίες & Polyglot',
          text: 'Δες ποσοστά νίκης/ισοπαλίας/ήττας και επίδοση ανά κίνηση, εντόπισε καινοτομίες, εξασκήσου με επανάληψη σε διαστήματα και εξήγαγε σε PGN ή Polyglot (.bin).',
        },
        {
          tag: 'Πλήρης Σουίτα Μελέτης',
          title: 'Μηχανές, ανάλυση παρτίδας, προετοιμασία, τουρνουά & τακτική',
          text: 'Περιλαμβάνει ανάλυση Stockfish/Lc0/Maia, Πλήρη Ανάλυση με τον Ruru Coach, προετοιμασία αντιπάλου, εύρεση τουρνουά OTB, κοινή ζωντανή ανάλυση και εκατομμύρια offline ασκήσεις.',
        },
      ],
      compareEyebrow: 'Γιατί τοπικά & open source',
      compareTitle: 'Online σκακιστικά sites vs. Ruru Chess στα Windows',
      compareCols: ['Δυνατότητα', 'Μόνο online sites', 'Ruru Chess (Δωρεάν)'],
      compareRows: [
        ['Εκατομμύρια παρτίδες offline στο PC σου', 'Θέλει ίντερνετ & όρια αποθήκευσης', 'Γρήγορα τοπικά ευρετήρια SQLite, 100% offline'],
        ['Άνοιγμα .pgn, .cbh, .cbv & .si4', 'Συνήθως μόνο μικρά PGN', 'Ανοίγει και τις 4 μορφές, ακόμα και σε .7z/.zip'],
        ['Βαθιά αναζήτηση θέσης & υλικού', 'Περιορισμένη ή επί πληρωμή', 'Πλήρης τοπική αναζήτηση + καθαρισμός διπλότυπων'],
        ['Κόστος & ιδιοκτησία', 'Μηνιαίες συνδρομές', 'Δωρεάν και ανοιχτός κώδικας (GPL / AGPL)'],
        ['Ιδιωτικότητα', 'Λογαριασμοί & tracking', 'Χωρίς διαφημίσεις, cookies ή τηλεμετρία'],
        ['Ίδια εφαρμογή σε macOS & Linux', 'Μόνο μέσα από browser', 'Εγγενή πακέτα .dmg, .AppImage & .deb'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για τη δωρεάν βάση σκακιού',
      faq: [
        [
          'Αντέχει το Ruru Chess βάσεις με εκατομμύρια παρτίδες;',
          'Ναι. Ευρετηριάζει τις παρτίδες τοπικά σε SQLite στον υπολογιστή σου, ώστε η αναζήτηση θέσεων, η αναφορά ανοιγμάτων και τα φίλτρα να μένουν γρήγορα και σε τεράστιες βάσεις.',
        ],
        [
          'Περιλαμβάνει έτοιμη βάση παρτίδων μέσα στον εγκαταστάτη;',
          'Όχι, ώστε το αρχείο λήψης να μένει μικρό και καθαρό. Μπορείς να ανοίξεις όποια βάση έχεις ήδη ή δωρεάν μη εμπορικές συλλογές όπως τη Lumbra’s Gigabase από τη σελίδα της.',
        ],
        [
          'Ποιες μορφές σκακιστικών αρχείων ανοίγει;',
          'Ανοίγει αρχεία .pgn, .cbh, .cbv και .si4, ακόμα και μέσα από συμπιεσμένα .7z και .zip, χωρίς να αλλοιώνει τα αρχικά σου αρχεία.',
        ],
        [
          'Υπάρχει αυτή η βάση σκακιού και για Mac ή Linux;',
          'Ναι. Από την 4.0.0 η ίδια δωρεάν εφαρμογή τρέχει εγγενώς σε macOS (Apple Silicon και Intel) και Linux (x64 και arm64, .AppImage και .deb), με τις ίδιες μορφές αρχείων και την ίδια αναζήτηση. Δες τον <a href="../chessbase-alternative-mac-linux/">οδηγό για Mac και Linux</a>.',
        ],
        [
          'Υπάρχει πληρωμένη έκδοση ή όριο παρτίδων;',
          'Όχι. Το Ruru Chess είναι 100% δωρεάν και ανοιχτού κώδικα (GPL / AGPL), χωρίς όρια παρτίδων και χωρίς πληρωμένα πακέτα.',
        ],
      ],
      ctaTitle: 'Οργάνωσε όλη τη σκακιστική σου βιβλιοθήκη τοπικά, δωρεάν.',
      ctaLead: 'Γρήγορη, ανοιχτού κώδικα βάση σκακιού για Windows (και για macOS και Linux) χωρίς συνδρομές, χωρίς διαφημίσεις και 100% offline.',
    },
  },

  {
    slug: 'open-cbh-cbv-files',
    img: 'reference',
    homeSection: 'analysis',
    en: {
      navLabel: 'Open .cbh & .cbv Files Free',
      title: 'How to Open .cbh and .cbv Chess Files Free on Windows, Mac & Linux | Ruru Chess',
      description:
        'Open .cbh and .cbv chess database files for free on Windows, macOS and Linux. Browse games, search positions, analyze with Stockfish, and export to standard PGN offline with Ruru Chess. Your original files stay untouched.',
      keywords:
        'open cbh file free, open cbv file free, cbh to pgn converter, cbv to pgn free, open cbh file on Mac, open cbh file on Linux, free cbh viewer, read cbh files offline',
      eyebrow: 'Free .cbh & .cbv Viewer · Windows, macOS & Linux',
      h1: 'Open .cbh and .cbv chess files for free on Windows, Mac &amp; Linux.',
      lead: 'Have chess databases saved in <code>.cbh</code> or <code>.cbv</code> format? <strong>Ruru Chess</strong> opens them directly on Windows, macOS and Linux, even when packed inside <code>.7z</code> or <code>.zip</code> archives, without modifying your original files. Browse your games, analyze them with Stockfish, or export them to standard PGN.',
      cta: 'Download Free .cbh / .cbv Viewer',
      ctaSub: 'v{version} · Windows installer · {setupMB} MB · 100% Free',
      imgAlt: 'Ruru Chess opening reference view displaying move statistics and master games from a local chess database',
      stepsEyebrow: 'Quick guide',
      stepsTitle: 'Open any .cbh or .cbv file in 4 steps',
      steps: [
        [
          'Download Ruru Chess for your system',
          'Grab the free Windows installer or portable ZIP, the macOS .dmg (Apple Silicon or Intel), or the Linux .AppImage or .deb (x64 or arm64). Everything runs offline.',
        ],
        [
          'Open your .cbh or .cbv archive',
          'Select your .cbh database or compressed .cbv bundle directly from Ruru Chess, even if it is still inside a .zip or .7z file.',
        ],
        [
          'Browse, search & analyze games',
          'Filter by player, Elo, ECO code, year, or exact board position, and inspect any game with multi-line Stockfish, Leela, or Maia.',
        ],
        [
          'Export to standard PGN anytime',
          'Need the games in another app? Export individual games or collections cleanly to standard .pgn with comments, NAG symbols, and variations intact.',
        ],
      ],
      featuresEyebrow: 'What you can do',
      featuresTitle: 'More than a read-only file viewer',
      featuresLead:
        'Ruru Chess keeps your original .cbh and .cbv files untouched while giving you full database search, engine analysis, and clean PGN export on every system.',
      cards: [
        {
          tag: 'Non-Destructive',
          title: 'Your original files stay untouched',
          text: 'Ruru Chess reads your .cbh, .cbv, Scid .si4, and .pgn files safely without overwriting or corrupting the original archive on disk.',
        },
        {
          tag: 'Archives Supported',
          title: 'Works inside .7z & .zip files too',
          text: 'No need to unpack huge tournament archives manually first: open supported chess database formats straight from compressed archives.',
        },
        {
          tag: 'Deep Search & Stats',
          title: 'Position search & opening reference',
          text: 'Use any opened database as an opening reference to see win/draw/loss percentages, Elo performance per move, and recent high-level games.',
        },
        {
          tag: 'Standard PGN Export',
          title: 'Convert .cbh / .cbv games to clean PGN',
          text: 'Export annotated games with nested variations, text commentary, colored arrows, and highlighted squares to portable standard PGN.',
        },
      ],
      compareEyebrow: 'File format support',
      compareTitle: 'Supported chess formats in Ruru Chess',
      compareCols: ['Format', 'Typical source', 'Support in Ruru Chess'],
      compareRows: [
        ['.cbh (multi-file database)', 'Legacy desktop chess collections', 'Direct read, search, analyze & export to PGN'],
        ['.cbv (compressed archive)', 'Single-file database bundles', 'Direct import without needing separate unpackers'],
        ['.si4 (Scid database)', 'Scid / Scid vs. PC collections', 'Native read, search & reference support'],
        ['.pgn (Portable Game Notation)', 'Lichess, Chess.com, TWIC, tournaments', 'Full read, edit, annotate & fast SQLite indexing'],
        ['.7z & .zip archives', 'Downloaded tournament packs', 'Opens supported chess databases inside archives'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Opening .cbh & .cbv files FAQ',
      faq: [
        [
          'What is the difference between .cbh and .cbv files?',
          'A .cbh file is the header file of a multi-file database folder, while a .cbv file is a single compressed archive bundling those database files together. Ruru Chess opens both.',
        ],
        [
          'Can I open .cbh files on a Mac or on Linux?',
          'Yes. Ruru Chess runs natively on macOS (Apple Silicon and Intel) and Linux (x64 and arm64) and reads .cbh, .cbv and .si4 there exactly as on Windows, with no virtual machine or Wine. More in the <a href="../chessbase-alternative-mac-linux/">Mac and Linux guide</a>.',
        ],
        [
          'Can I convert .cbh or .cbv files to PGN for free?',
          'Yes. Open your .cbh or .cbv database in Ruru Chess and export the games you need to standard .pgn format at no cost and with no game limits. Use it with databases you own or are allowed to use: commercial databases keep their own licence terms.',
        ],
        [
          'Will Ruru Chess modify my original .cbh files?',
          'No. Ruru Chess reads your original .cbh, .cbv, and .si4 files without altering them.',
        ],
        [
          'Are password-protected .cbz archives supported?',
          'Not yet. Regular .cbh, .cbv, .si4 and .pgn files open normally, but password-protected .cbz archives are not supported for now.',
        ],
        [
          'Are my databases uploaded anywhere to be converted?',
          'Never. Everything happens locally on your computer, with zero file uploads, zero cloud limits, and 100% offline use.',
        ],
      ],
      ctaTitle: 'Open your .cbh and .cbv collections in seconds.',
      ctaLead: 'Free, open-source app for Windows, macOS and Linux with fast local indexing, Stockfish analysis, and clean PGN export.',
    },
    el: {
      navLabel: 'Άνοιγμα αρχείων .cbh & .cbv',
      title: 'Πώς να ανοίξεις αρχεία σκακιού .cbh και .cbv δωρεάν σε Windows, Mac & Linux | Ruru Chess',
      description:
        'Άνοιξε σκακιστικά αρχεία .cbh και .cbv δωρεάν σε Windows, macOS και Linux. Δες παρτίδες, ψάξε θέσεις, ανάλυσε με Stockfish και κάνε εξαγωγή σε στάνταρ PGN offline με το Ruru Chess, χωρίς να αλλάξουν τα αρχικά σου αρχεία.',
      keywords:
        'άνοιγμα αρχείου cbh δωρεάν, άνοιγμα αρχείου cbv δωρεάν, μετατροπή cbh σε pgn, μετατροπή cbv σε pgn, αρχεία cbh σε Mac, αρχεία cbh σε Linux, πρόγραμμα για αρχεία cbh',
      eyebrow: 'Δωρεάν Προβολή .cbh & .cbv · Windows, macOS & Linux',
      h1: 'Άνοιξε αρχεία σκακιού .cbh και .cbv δωρεάν σε Windows, Mac &amp; Linux.',
      lead: 'Έχεις σκακιστικές βάσεις σε μορφή <code>.cbh</code> ή <code>.cbv</code>; Το <strong>Ruru Chess</strong> τις ανοίγει απευθείας σε Windows, macOS και Linux, ακόμα και μέσα από συμπιεσμένα <code>.7z</code> ή <code>.zip</code>, χωρίς να πειράξει τα αρχικά σου αρχεία. Κάνε αναζήτηση, ανάλυση με Stockfish ή εξαγωγή σε στάνταρ PGN.',
      cta: 'Κατέβασε Δωρεάν για .cbh / .cbv',
      ctaSub: 'v{version} · Εγκαταστάτης Windows · {setupMB} MB · 100% Δωρεάν',
      imgAlt: 'Καρτέλα αναφοράς ανοιγμάτων στο Ruru Chess με στατιστικά κινήσεων και παρτίδες από τοπική βάση',
      stepsEyebrow: 'Γρήγορος οδηγός',
      stepsTitle: 'Άνοιξε οποιοδήποτε .cbh ή .cbv σε 4 βήματα',
      steps: [
        [
          'Κατέβασε το Ruru Chess για το σύστημά σου',
          'Πάρε τον δωρεάν εγκαταστάτη ή το φορητό ZIP για Windows, το .dmg για macOS (Apple Silicon ή Intel) ή το .AppImage / .deb για Linux (x64 ή arm64). Όλα δουλεύουν offline.',
        ],
        [
          'Επίλεξε το αρχείο .cbh ή .cbv',
          'Άνοιξε τη βάση .cbh ή το πακέτο .cbv κατευθείαν από το Ruru Chess, ακόμα κι αν βρίσκεται μέσα σε .zip ή .7z.',
        ],
        [
          'Περιήγηση, αναζήτηση & ανάλυση',
          'Φιλτράρισε κατά παίκτη, Elo, κωδικό ECO, έτος ή ακριβή θέση, και έλεγξε κάθε παρτίδα με Stockfish, Leela ή Maia.',
        ],
        [
          'Εξαγωγή σε στάνταρ PGN όποτε θες',
          'Θέλεις τις παρτίδες σε άλλη εφαρμογή; Κάνε εξαγωγή μεμονωμένων παρτίδων ή ολόκληρων συλλογών σε καθαρό .pgn με σχόλια, σύμβολα και βαριάντες.',
        ],
      ],
      featuresEyebrow: 'Τι μπορείς να κάνεις',
      featuresTitle: 'Πολύ περισσότερα από απλή προβολή αρχείων',
      featuresLead:
        'Το Ruru Chess αφήνει άθικτα τα αρχικά σου αρχεία .cbh και .cbv, δίνοντάς σου πλήρη αναζήτηση, μηχανές ανάλυσης και καθαρή εξαγωγή PGN σε κάθε σύστημα.',
      cards: [
        {
          tag: 'Ασφαλής Ανάγνωση',
          title: 'Τα αρχικά σου αρχεία μένουν άθικτα',
          text: 'Διαβάζει αρχεία .cbh, .cbv, Scid .si4 και .pgn με ασφάλεια, χωρίς να γράφει πάνω στα πρωτότυπα αρχεία σου.',
        },
        {
          tag: 'Συμπιεσμένα Πακέτα',
          title: 'Δουλεύει και μέσα από .7z & .zip',
          text: 'Δεν χρειάζεται να αποσυμπιέζεις πρώτα μεγάλα πακέτα τουρνουά: άνοιξε τις υποστηριζόμενες βάσεις κατευθείαν από το αρχείο.',
        },
        {
          tag: 'Αναζήτηση & Στατιστικά',
          title: 'Αναζήτηση θέσης & αναφορά ανοιγμάτων',
          text: 'Χρησιμοποίησε οποιαδήποτε βάση ως αναφορά ανοιγμάτων για να βλέπεις ποσοστά αποτελεσμάτων, Elo επίδοσης και πρόσφατες παρτίδες.',
        },
        {
          tag: 'Εξαγωγή σε PGN',
          title: 'Μετατροπή .cbh / .cbv σε καθαρό PGN',
          text: 'Εξήγαγε σχολιασμένες παρτίδες με βαριάντες, σχόλια κειμένου, βέλη και χρωματιστά τετράγωνα σε φορητό στάνταρ PGN.',
        },
      ],
      compareEyebrow: 'Υποστηριζόμενες μορφές',
      compareTitle: 'Τύποι σκακιστικών αρχείων στο Ruru Chess',
      compareCols: ['Μορφή', 'Συνήθης προέλευση', 'Υποστήριξη στο Ruru Chess'],
      compareRows: [
        ['.cbh (βάση πολλών αρχείων)', 'Κλασικές desktop συλλογές σκακιού', 'Ανάγνωση, αναζήτηση, ανάλυση & εξαγωγή PGN'],
        ['.cbv (συμπιεσμένο πακέτο)', 'Μοναδικό αρχείο πακέτου βάσης', 'Άμεση εισαγωγή χωρίς ξεχωριστό πρόγραμμα'],
        ['.si4 (βάση Scid)', 'Συλλογές Scid / Scid vs. PC', 'Εγγενής ανάγνωση, αναζήτηση & αναφορά'],
        ['.pgn (Portable Game Notation)', 'Lichess, Chess.com, TWIC, τουρνουά', 'Πλήρης ανάγνωση, επεξεργασία & SQLite ευρετήριο'],
        ['.7z & .zip αρχεία', 'Κατεβασμένα πακέτα τουρνουά', 'Ανοίγει υποστηριζόμενες βάσεις μέσα από το αρχείο'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για τα αρχεία .cbh & .cbv',
      faq: [
        [
          'Ποια είναι η διαφορά ανάμεσα σε .cbh και .cbv;',
          'Το .cbh είναι το κύριο αρχείο μιας βάσης που αποτελείται από πολλά αρχεία σε έναν φάκελο, ενώ το .cbv είναι ένα συμπιεσμένο πακέτο που τα περιέχει όλα μαζί. Το Ruru Chess ανοίγει και τα δύο.',
        ],
        [
          'Μπορώ να ανοίξω αρχεία .cbh σε Mac ή Linux;',
          'Ναι. Το Ruru Chess τρέχει εγγενώς σε macOS (Apple Silicon και Intel) και Linux (x64 και arm64) και διαβάζει .cbh, .cbv και .si4 ακριβώς όπως στα Windows, χωρίς εικονική μηχανή ή Wine. Περισσότερα στον <a href="../chessbase-alternative-mac-linux/">οδηγό για Mac και Linux</a>.',
        ],
        [
          'Μπορώ να μετατρέψω αρχεία .cbh ή .cbv σε PGN δωρεάν;',
          'Ναι. Ανοίγεις τη βάση .cbh ή .cbv στο Ruru Chess και εξάγεις όσες παρτίδες θέλεις σε στάνταρ .pgn δωρεάν και χωρίς όριο. Χρησιμοποίησέ το με βάσεις που σου ανήκουν ή έχεις δικαίωμα να χρησιμοποιείς: οι εμπορικές βάσεις έχουν τους δικούς τους όρους άδειας.',
        ],
        [
          'Θα τροποποιήσει το Ruru Chess τα αρχικά μου αρχεία .cbh;',
          'Όχι. Διαβάζει τα πρωτότυπα αρχεία .cbh, .cbv και .si4 χωρίς να τα αλλοιώνει.',
        ],
        [
          'Υποστηρίζονται τα κλειδωμένα με κωδικό αρχεία .cbz;',
          'Όχι ακόμη. Τα κανονικά αρχεία .cbh, .cbv, .si4 και .pgn ανοίγουν κανονικά, αλλά τα αρχεία .cbz με κωδικό δεν υποστηρίζονται προς το παρόν.',
        ],
        [
          'Ανεβαίνουν οι βάσεις μου σε κάποιον server για να μετατραπούν;',
          'Ποτέ. Όλα γίνονται τοπικά στον υπολογιστή σου, χωρίς καμία αποστολή αρχείων και 100% offline.',
        ],
      ],
      ctaTitle: 'Άνοιξε τις συλλογές .cbh και .cbv σε δευτερόλεπτα.',
      ctaLead: 'Δωρεάν, ανοιχτού κώδικα εφαρμογή για Windows, macOS και Linux με γρήγορο τοπικό ευρετήριο, Stockfish και καθαρή εξαγωγή PGN.',
    },
  },

  {
    slug: 'chess-opponent-preparation',
    img: 'prep',
    homeSection: 'study',
    demoUrl: 'https://youtu.be/kjeWCzy4kdY',
    en: {
      navLabel: 'Chess Opponent Preparation',
      title: 'Free Chess Opponent Preparation (FIDE, Lichess & Chess.com) | Ruru Chess',
      description:
        'Prepare for your next chess opponent for free on Windows, macOS or Linux. Combine local FIDE/OTB databases with known Lichess or Chess.com usernames in one opening tree, or scout a whole tournament field from a Chess-Results .xlsx starting list.',
      keywords:
        'chess opponent preparation free, scout chess opponent, FIDE Lichess Chess.com preparation, chess opening tree opponent, Chess-Results starting list scouting, tournament chess prep software',
      eyebrow: 'Opponent Dossier · FIDE/OTB + Lichess + Chess.com',
      h1: 'Prepare for your next chess opponent in one place.',
      lead: '<strong>Ruru Chess</strong> combines games from your local FIDE/OTB databases with any public Lichess or Chess.com usernames you enter into a single opponent dossier. Inspect White and Black win rates, rating breakdown, and a playable opening repertoire tree, completely free on Windows, macOS and Linux. Scouting a whole event? Load the Chess-Results starting list (.xlsx) and open any player’s prep in one click.',
      cta: 'Download Opponent Prep Tool Free',
      ctaSub: 'v{version} · Windows installer · {setupMB} MB · No Subscription',
      imgAlt: 'Ruru Chess Prepare for opponent screen showing FIDE statistics, score bars, and an interactive opening repertoire tree',
      stepsEyebrow: 'Tournament workflow',
      stepsTitle: 'Build an opponent dossier in 4 steps',
      steps: [
        [
          'Pick the player or scout the field',
          'Select your opponent from your local FIDE/OTB database, or load a Chess-Results starting list (.xlsx) in OTB Tournaments and open any player in Opponent Prep with one click. Optionally add public Lichess or Chess.com usernames you already know.',
        ],
        [
          'Inspect their White & Black repertoire tree',
          'See exact move frequencies, win/draw/loss score bars, and rating breakdowns across every opening line they play.',
        ],
        [
          'Find ideas with Stockfish & reference stats',
          'Click straight into any line of their repertoire tree to test concrete ideas and practical sidelines with Stockfish and your reference database.',
        ],
        [
          'Refresh in one click before the round',
          'One-click updates pull only the newest online games from those handles so your dossier stays current before every tournament round.',
        ],
      ],
      featuresEyebrow: 'Complete scouting',
      featuresTitle: 'OTB and online games side by side',
      featuresLead:
        'Many players test new openings online before playing them over the board. When you know their handles, Ruru brings both sources into one interactive tree.',
      cards: [
        {
          tag: 'Combined Sources',
          title: 'Local FIDE/OTB DB + known online handles',
          text: 'Stop switching between separate websites and desktop tools. Combine your local tournament databases (.pgn, .cbh, .cbv, .si4) with the public Lichess and Chess.com handles you enter.',
        },
        {
          tag: 'Interactive Tree',
          title: 'Playable White & Black repertoire trees',
          text: 'Click through your opponent’s opening choices move by move with clear win/draw/loss score bars and game counts at every branch.',
        },
        {
          tag: 'Tournament Field Scouting',
          title: 'Chess-Results .xlsx starting lists, read locally',
          text: 'Load a tournament’s Chess-Results starting list (.xlsx) to see the Elo spread, titles and averages of the field, then open any player in Opponent Prep with one click. The file is read on your computer and nothing is uploaded. See <a href="../otb-chess-tournaments/">OTB Tournaments</a>.',
        },
        {
          tag: 'Coach & Team Ready',
          title: 'Save prep & review live with your coach',
          text: 'Turn your preparation lines into a personal repertoire database, drill them with spaced repetition, or review them live with your coach in Shared Analysis.',
        },
      ],
      compareEyebrow: 'Why Ruru Chess',
      compareTitle: 'Web scouting tools vs. Ruru Chess opponent prep',
      compareCols: ['Capability', 'Web-only prep sites', 'Ruru Chess (Free)'],
      compareRows: [
        ['Combine local FIDE/OTB DB + Lichess + Chess.com', 'Usually online-only or paywalled', 'Combined in one local dossier for free'],
        ['Analyze opponent lines with local Stockfish', 'Limited depth or paid', 'Full local Stockfish, Lc0 & Maia'],
        ['Keep your preparation private', 'Stored on third-party servers', '100% local on your computer (Windows, macOS or Linux)'],
        ['Scout a whole tournament field', 'Manual lookups one player at a time', 'Chess-Results .xlsx starting list, one click to prep'],
        ['Train your prep lines before the round', 'Separate tool needed', 'Built-in spaced-repetition repertoire trainer'],
        ['Cost & game limits', 'Monthly subscriptions / caps', 'Free and open source'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Chess opponent preparation FAQ',
      faq: [
        [
          'Does Ruru Chess automatically find a player’s Lichess or Chess.com account?',
          'No. You enter the public Lichess or Chess.com usernames you already know (or use only your local FIDE/OTB database), and Ruru combines those public games into one opening tree.',
        ],
        [
          'Can I scout every player in my next tournament?',
          'Yes. Download the starting list from Chess-Results as .xlsx, load it in OTB Tournaments, and Ruru shows field statistics locally. One click on a player opens their Opponent Prep. The file never leaves your computer.',
        ],
        [
          'Do I need a paid account or API key to pull Lichess and Chess.com games?',
          'No. Ruru Chess fetches public games directly using standard public endpoints with no paid subscription required.',
        ],
        [
          'Can I keep my opponent preparation private and offline?',
          'Yes. Once fetched, your opponent dossier and preparation lines are stored locally on your computer and work completely offline at the tournament venue.',
        ],
        [
          'Does opponent prep work on Mac and Linux?',
          'Yes. Opponent Prep, Lichess and Chess.com downloads, and local Stockfish analysis work the same on Windows, macOS and Linux.',
        ],
        [
          'Can I share my preparation live with a coach or training partner?',
          'Yes. You can open a <a href="../live-chess-analysis/">Shared Analysis</a> room on play.ruruchess.com with encrypted voice and review the exact lines together in real time.',
        ],
      ],
      ctaTitle: 'Walk into your next tournament round organized and prepared.',
      ctaLead: 'Free, open-source opponent scouting for Windows, macOS and Linux, combining your local FIDE/OTB databases with Lichess and Chess.com.',
    },
    el: {
      navLabel: 'Προετοιμασία Αντιπάλου',
      title: 'Δωρεάν Προετοιμασία Αντιπάλου στο Σκάκι (FIDE, Lichess & Chess.com) | Ruru Chess',
      description:
        'Προετοιμάσου για τον επόμενο αντίπαλό σου δωρεάν σε Windows, macOS ή Linux. Συνδύασε τοπικές βάσεις FIDE/OTB με τα usernames Lichess ή Chess.com που ξέρεις σε ένα δέντρο ανοιγμάτων, ή δες όλο το τουρνουά από λίστα εκκίνησης Chess-Results (.xlsx).',
      keywords:
        'προετοιμασία αντιπάλου σκάκι, ανάλυση αντιπάλου σκάκι FIDE Lichess Chess.com, δέντρο ανοιγμάτων αντιπάλου, λίστα εκκίνησης Chess-Results, δωρεάν πρόγραμμα προετοιμασίας σκακιού',
      eyebrow: 'Φάκελος Αντιπάλου · FIDE/OTB + Lichess + Chess.com',
      h1: 'Προετοιμάσου για τον επόμενο αντίπαλο σε ένα μέρος.',
      lead: 'Το <strong>Ruru Chess</strong> συνδυάζει παρτίδες από τις τοπικές σου βάσεις FIDE/OTB με τα δημόσια usernames Lichess ή Chess.com που θα εισάγεις, σε έναν ενιαίο φάκελο αντιπάλου. Δες ποσοστά με Λευκά και Μαύρα, κατανομή Elo και ένα διαδραστικό δέντρο ρεπερτορίου, δωρεάν σε Windows, macOS και Linux. Ετοιμάζεσαι για ολόκληρο τουρνουά; Φόρτωσε τη λίστα εκκίνησης του Chess-Results (.xlsx) και άνοιξε την προετοιμασία οποιουδήποτε παίκτη με ένα κλικ.',
      cta: 'Κατέβασε Δωρεάν για Προετοιμασία',
      ctaSub: 'v{version} · Εγκαταστάτης Windows · {setupMB} MB · Χωρίς συνδρομή',
      imgAlt: 'Οθόνη προετοιμασίας αντιπάλου στο Ruru Chess με στατιστικά FIDE, μπάρες αποτελεσμάτων και δέντρο ρεπερτορίου',
      stepsEyebrow: 'Ροή τουρνουά',
      stepsTitle: 'Φτιάξε φάκελο αντιπάλου σε 4 βήματα',
      steps: [
        [
          'Διάλεξε παίκτη ή δες όλο το τουρνουά',
          'Επίλεξε τον αντίπαλο από την τοπική σου βάση FIDE/OTB, ή φόρτωσε λίστα εκκίνησης Chess-Results (.xlsx) στα «OTB Τουρνουά» και άνοιξε οποιονδήποτε παίκτη στην Προετοιμασία με ένα κλικ. Αν ξέρεις τα δημόσια usernames του σε Lichess ή Chess.com, πρόσθεσέ τα στον ίδιο φάκελο.',
        ],
        [
          'Δες το δέντρο του με Λευκά & Μαύρα',
          'Εξέτασε συχνότητα κινήσεων, μπάρες νίκης/ισοπαλίας/ήττας και κατανομή αξιολόγησης σε κάθε άνοιγμα που παίζει.',
        ],
        [
          'Βρες ιδέες με Stockfish & στατιστικά',
          'Κάνε κλικ σε οποιαδήποτε γραμμή του δέντρου για να ελέγξεις συγκεκριμένες ιδέες και πρακτικές απαντήσεις με Stockfish και τη βάση αναφοράς σου.',
        ],
        [
          'Ανανέωση με ένα κλικ πριν τον γύρο',
          'Με ένα κλικ κατεβάζει μόνο τις πιο πρόσφατες online παρτίδες από τα handles αυτά, ώστε ο φάκελος να μένει ενημερωμένος πριν από κάθε γύρο.',
        ],
      ],
      featuresEyebrow: 'Ολοκληρωμένη εικόνα',
      featuresTitle: 'Παρτίδες τουρνουά και online δίπλα-δίπλα',
      featuresLead:
        'Πολλοί σκακιστές δοκιμάζουν νέα ανοίγματα online πριν τα παίξουν σε τουρνουά. Όταν ξέρεις τα usernames τους, το Ruru φέρνει και τις δύο πηγές σε ένα διαδραστικό δέντρο.',
      cards: [
        {
          tag: 'Συνδυασμός Πηγών',
          title: 'Τοπική βάση FIDE/OTB + γνωστά online handles',
          text: 'Τέλος οι αλλαγές ανάμεσα σε διαφορετικά sites και προγράμματα. Συνδύασε τοπικές βάσεις (.pgn, .cbh, .cbv, .si4) με τα δημόσια handles Lichess και Chess.com που θα βάλεις.',
        },
        {
          tag: 'Διαδραστικό Δέντρο',
          title: 'Δέντρα ρεπερτορίου με Λευκά & Μαύρα',
          text: 'Περιηγήσου στις επιλογές ανοιγμάτων του αντιπάλου κίνηση προς κίνηση, με καθαρές μπάρες αποτελεσμάτων και πλήθος παρτίδων σε κάθε κλάδο.',
        },
        {
          tag: 'Scouting Τουρνουά',
          title: 'Λίστες εκκίνησης Chess-Results (.xlsx) τοπικά',
          text: 'Φόρτωσε τη λίστα εκκίνησης ενός τουρνουά από το Chess-Results (.xlsx) για να δεις κατανομή Elo, τίτλους και μέσους όρους, και άνοιξε οποιονδήποτε παίκτη στην Προετοιμασία με ένα κλικ. Το αρχείο διαβάζεται στον υπολογιστή σου και δεν ανεβαίνει πουθενά. Δες τα <a href="../otb-chess-tournaments/">OTB Τουρνουά</a>.',
        },
        {
          tag: 'Για Προπονητές & Ομάδες',
          title: 'Αποθήκευσε γραμμές & δείξ’ τες ζωντανά',
          text: 'Κράτα τις γραμμές προετοιμασίας στο προσωπικό σου ρεπερτόριο, εξασκήσου με επανάληψη σε διαστήματα ή δες τες live με τον προπονητή σου στην Κοινή Ανάλυση.',
        },
      ],
      compareEyebrow: 'Γιατί Ruru Chess',
      compareTitle: 'Online εργαλεία vs. Προετοιμασία στο Ruru Chess',
      compareCols: ['Δυνατότητα', 'Μόνο online εργαλεία', 'Ruru Chess (Δωρεάν)'],
      compareRows: [
        ['Συνδυασμός τοπικής βάσης FIDE/OTB + Lichess + Chess.com', 'Συνήθως μόνο online ή επί πληρωμή', 'Συνδυασμένα σε έναν τοπικό φάκελο δωρεάν'],
        ['Ανάλυση γραμμών με τοπικό Stockfish', 'Περιορισμένο βάθος ή συνδρομή', 'Πλήρες τοπικό Stockfish, Lc0 & Maia'],
        ['Ιδιωτικότητα προετοιμασίας', 'Αποθηκευμένη σε ξένους servers', '100% τοπικά στον υπολογιστή σου (Windows, macOS ή Linux)'],
        ['Scouting σε όλο το τουρνουά', 'Χειροκίνητη αναζήτηση κάθε παίκτη', 'Λίστα εκκίνησης Chess-Results .xlsx, ένα κλικ ως την προετοιμασία'],
        ['Εξάσκηση στις γραμμές πριν τον γύρο', 'Θέλει ξεχωριστό εργαλείο', 'Ενσωματωμένη προπόνηση ρεπερτορίου'],
        ['Κόστος & όρια', 'Μηνιαίες συνδρομές / όρια', 'Δωρεάν και ανοιχτός κώδικας'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την προετοιμασία αντιπάλου',
      faq: [
        [
          'Βρίσκει το Ruru Chess αυτόματα τον λογαριασμό Lichess ή Chess.com ενός παίκτη;',
          'Όχι. Εσύ εισάγεις τα δημόσια usernames Lichess ή Chess.com που ήδη γνωρίζεις (ή δουλεύεις μόνο με την τοπική σου βάση FIDE/OTB), και το Ruru τα συνδυάζει σε ένα δέντρο ανοιγμάτων.',
        ],
        [
          'Μπορώ να ετοιμαστώ για όλους τους παίκτες του επόμενου τουρνουά;',
          'Ναι. Κατέβασε τη λίστα εκκίνησης από το Chess-Results ως .xlsx, φόρτωσέ τη στα «OTB Τουρνουά» και το Ruru δείχνει τοπικά στατιστικά του τουρνουά. Ένα κλικ σε παίκτη ανοίγει την Προετοιμασία του. Το αρχείο δεν φεύγει ποτέ από τον υπολογιστή σου.',
        ],
        [
          'Χρειάζεται πληρωμένος λογαριασμός ή API key για Lichess και Chess.com;',
          'Όχι. Το Ruru Chess κατεβάζει τις δημόσιες παρτίδες απευθείας χωρίς καμία συνδρομή.',
        ],
        [
          'Μένει η προετοιμασία μου ιδιωτική και διαθέσιμη offline;',
          'Ναι. Μόλις κατέβουν οι παρτίδες, ο φάκελος και οι γραμμές σου μένουν τοπικά στον υπολογιστή σου και ανοίγουν κανονικά χωρίς ίντερνετ στον χώρο των αγώνων.',
        ],
        [
          'Δουλεύει η προετοιμασία σε Mac και Linux;',
          'Ναι. Η Προετοιμασία, οι λήψεις από Lichess και Chess.com και η τοπική ανάλυση με Stockfish δουλεύουν το ίδιο σε Windows, macOS και Linux.',
        ],
        [
          'Μπορώ να δω την προετοιμασία ζωντανά με τον προπονητή μου;',
          'Ναι. Ανοίγεις ένα δωμάτιο <a href="../live-chess-analysis/">Κοινής Ανάλυσης</a> στο play.ruruchess.com με κρυπτογραφημένη φωνή και βλέπετε τις γραμμές μαζί σε πραγματικό χρόνο.',
        ],
      ],
      ctaTitle: 'Μπες στον επόμενο γύρο τουρνουά οργανωμένος και έτοιμος.',
      ctaLead: 'Δωρεάν, ανοιχτού κώδικα προετοιμασία αντιπάλου για Windows, macOS και Linux που συνδυάζει τις τοπικές βάσεις FIDE/OTB με Lichess και Chess.com.',
    },
  },

  {
    slug: 'stockfish-gui-windows',
    img: 'blunder',
    homeSection: 'analysis',
    en: {
      navLabel: 'Offline Analysis & Stockfish GUI',
      title: 'Modern Offline Chess Analysis & Stockfish GUI for Windows | Ruru Chess',
      description:
        'A clean, modern Windows chess analysis GUI for Stockfish, Leela Chess Zero (Lc0) and Maia, also native on macOS and Linux. Unlimited offline game reviews, accuracy graphs, multi-PV arrows, two-engine comparison, and 7-piece Syzygy.',
      keywords:
        'Stockfish GUI Windows, offline chess analysis software Windows, free chess blunder check, Leela Chess Zero GUI, Maia chess GUI, chess game review offline, Stockfish GUI Mac Linux',
      eyebrow: 'Modern Analysis Workspace · Stockfish, Lc0 & Maia',
      h1: 'Clean, offline chess game analysis for Windows.',
      lead: 'Stockfish is free for everyone. What is hard to find is a fast, clutter-free Windows interface around it. <strong>Ruru Chess</strong> puts Stockfish, Leela Chess Zero, and human-like Maia engines into a modern workspace with a two-pass Full Game Review, the local Ruru Coach, accuracy graphs, dual-engine comparison, and 7-piece Syzygy lookups, completely free and offline. Native macOS and Linux builds are available too.',
      cta: 'Download Analysis Workspace Free',
      ctaSub: 'v{version} · {setupMB} MB · Windows 10 & 11 (64-bit) · Optional Stockfish setup',
      imgAlt: 'Full-game blunder check in Ruru Chess showing evaluation graph, accuracy, and Stockfish annotations',
      stepsEyebrow: 'Zero friction setup',
      stepsTitle: 'Analyze your games offline in 4 steps',
      steps: [
        [
          'Install with optional Stockfish',
          'Run the Windows installer and leave Stockfish ticked to download it on first start, or load any UCI engine binary already on your PC. On macOS and Linux, Ruru offers a one-click Stockfish download.',
        ],
        [
          'Open a game or paste a PGN / FEN',
          'Load a game from any local database, paste a PGN/FEN from Lichess or Chess.com, or enter moves directly on the board.',
        ],
        [
          'Run a one-click Full Game Review',
          'Spot inaccuracies (?!), mistakes (?), and blunders (??) with an evaluation curve, accuracy, average centipawn loss, Ruru Coach explanations, and stronger continuations.',
        ],
        [
          'Compare with Lc0, Maia & Syzygy',
          'Run two engines side by side, test human-like moves with Maia (1100 to 1900), and check exact 7-piece Syzygy endgame evaluations.',
        ],
      ],
      featuresEyebrow: 'Modern desktop workflow',
      featuresTitle: 'Engine analysis without cluttered 1990s menus',
      featuresLead:
        'Board, multi-PV lines, evaluation bar, figurine notation, annotations, and opening reference sit cleanly side by side in light or dark mode.',
      cards: [
        {
          tag: 'Full Game Review & Accuracy',
          title: 'Unlimited offline game reviews',
          text: 'Analyze any tournament or online game in one click. Ruru plots the evaluation graph, computes accuracy and average centipawn loss for both sides, and explains turning points with the local Ruru Coach. More in <a href="../free-chess-game-review/">Free Chess Game Review</a>.',
        },
        {
          tag: 'Dual-Engine & Human Nets',
          title: 'Stockfish + Leela Chess Zero + Maia',
          text: 'Run two UCI engines side by side with multi-PV board arrows, or add Maia neural networks for realistic club-level analysis and sparring.',
        },
        {
          tag: 'Clean Annotations',
          title: 'Variations, NAG symbols & colored arrows',
          text: 'Write comments before or after any move, create nested variations, add !, ?, !!, ??, !?, ± symbols, and draw colored arrows saved directly to standard PGN.',
        },
        {
          tag: 'Endgame & Opening Context',
          title: '7-piece Syzygy & local reference stats',
          text: 'Combine engine evaluations with optional 7-piece Syzygy tablebase lookups and live opening reference statistics from your own database.',
        },
      ],
      compareEyebrow: 'Why desktop analysis',
      compareTitle: 'Browser-only game review vs. Ruru Chess on Windows',
      compareCols: ['Feature', 'Browser-only game review', 'Ruru Chess (Windows)'],
      compareRows: [
        ['Unlimited game reviews & accuracy', 'Often capped behind paid subscriptions', 'Unlimited, free & offline'],
        ['Full native CPU speed', 'Limited by browser WASM or cloud queue', 'Native Windows binaries at full local speed'],
        ['Run two engines side by side', 'Rarely available', 'Supported natively (Stockfish + Lc0 / Maia)'],
        ['Annotated PGN & local database', 'Tied to one website', 'Your PC, standard PGN + .cbh/.cbv/.si4'],
        ['Privacy & offline use', 'Requires internet & account', '100% offline, zero ads, zero tracking'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Offline analysis & Stockfish GUI FAQ',
      faq: [
        [
          'Does Ruru Chess set up Stockfish automatically?',
          'During installation you choose whether Ruru downloads Stockfish automatically on first launch. You can also connect any custom UCI engine binary you already have.',
        ],
        [
          'Can I run Leela Chess Zero (Lc0) and Maia in Ruru Chess?',
          'Yes. Ruru Chess supports Leela Chess Zero and Maia neural networks (1100 to 1900) both for analysis and for human-like bot sparring.',
        ],
        [
          'Are game reviews really unlimited?',
          'Yes. Everything runs locally on your own CPU with zero daily caps, no account required, and no subscription.',
        ],
        [
          'Does Ruru Chess also run on Mac and Linux?',
          'Yes. Since v4.0.0 there are native builds for macOS (Apple Silicon and Intel) and Linux (x64 and arm64). Stockfish downloads in one click there too, while Lc0 and Maia use a system Lc0 install (for example from Homebrew on macOS).',
        ],
        [
          'Can I export my analysis and annotations to standard PGN?',
          'Yes. Variations, evaluations, NAG symbols, comments, and board arrows save cleanly to standard PGN files.',
        ],
      ],
      ctaTitle: 'Review unlimited games offline in a clean Windows workspace.',
      ctaLead: 'Free, open-source desktop app (Windows, macOS and Linux) combining Stockfish, Lc0, Maia, Full Game Review, databases, and live shared study.',
    },
    el: {
      navLabel: 'Offline Ανάλυση & Stockfish GUI',
      title: 'Σύγχρονη Offline Ανάλυση Σκακιού & Stockfish GUI για Windows | Ruru Chess',
      description:
        'Καθαρό, σύγχρονο περιβάλλον ανάλυσης σκακιού για Windows με Stockfish, Leela Chess Zero (Lc0) και Maia, και εγγενώς για macOS και Linux. Απεριόριστη πλήρης ανάλυση offline, ακρίβεια, βέλη, 2η μηχανή και Syzygy 7 κομματιών.',
      keywords:
        'ανάλυση σκακιού Stockfish Windows, δωρεάν πρόγραμμα ανάλυσης σκακιού offline, Stockfish GUI Windows, έλεγχος λαθών σκάκι, Leela Chess Zero, Maia σκάκι, Stockfish GUI Mac Linux',
      eyebrow: 'Σύγχρονος Χώρος Ανάλυσης · Stockfish, Lc0 & Maia',
      h1: 'Καθαρή, offline ανάλυση παρτίδων σκακιού για Windows.',
      lead: 'Το Stockfish είναι δωρεάν για όλους. Αυτό που λείπει είναι ένα γρήγορο, καθαρό περιβάλλον Windows γύρω του. Το <strong>Ruru Chess</strong> βάζει Stockfish, Leela Chess Zero και Maia σε ένα σύγχρονο workspace με Πλήρη Ανάλυση δύο περασμάτων, τον τοπικό Ruru Coach, γράφημα αξιολόγησης, σύγκριση δύο μηχανών και Syzygy 7 κομματιών, εντελώς δωρεάν και offline. Υπάρχουν και εγγενείς εκδόσεις για macOS και Linux.',
      cta: 'Κατέβασε Δωρεάν για Ανάλυση',
      ctaSub: 'v{version} · {setupMB} MB · Windows 10 & 11 (64-bit) · Προαιρετικό Stockfish',
      imgAlt: 'Έλεγχος λαθών ολόκληρης παρτίδας στο Ruru Chess με γράφημα αξιολόγησης, ακρίβεια και σημάδια Stockfish',
      stepsEyebrow: 'Χωρίς πολύπλοκες ρυθμίσεις',
      stepsTitle: 'Ανάλυσε τις παρτίδες σου offline σε 4 βήματα',
      steps: [
        [
          'Εγκατάσταση με προαιρετικό Stockfish',
          'Τρέξε τον εγκαταστάτη και άφησε τικαρισμένο το Stockfish για αυτόματη λήψη στην πρώτη εκκίνηση, ή σύνδεσε όποια μηχανή UCI έχεις ήδη. Σε macOS και Linux το Ruru προσφέρει λήψη του Stockfish με ένα κλικ.',
        ],
        [
          'Άνοιξε παρτίδα ή κάνε επικόλληση PGN / FEN',
          'Φόρτωσε παρτίδα από οποιαδήποτε βάση, επικόλλησε PGN/FEN από Lichess ή Chess.com ή παίξε κινήσεις απευθείας στη σκακιέρα.',
        ],
        [
          'Πλήρης Ανάλυση με ένα κλικ',
          'Εντόπισε ανακρίβειες (?!), λάθη (?) και γκάφες (??) με γράφημα αξιολόγησης, ακρίβεια, μέσο centipawn loss, εξηγήσεις του Ruru Coach και την καλύτερη συνέχεια.',
        ],
        [
          'Σύγκριση με Lc0, Maia & Syzygy',
          'Τρέξε δύο μηχανές ταυτόχρονα, δες ανθρώπινες κινήσεις με τα νευρωνικά δίκτυα Maia (1100 έως 1900) και έλεγξε ακριβή φινάλε 7 κομματιών Syzygy.',
        ],
      ],
      featuresEyebrow: 'Σύγχρονη εμπειρία desktop',
      featuresTitle: 'Δύναμη μηχανών χωρίς παλιομοδίτικα μενού του ’90',
      featuresLead:
        'Σκακιέρα, πολλαπλές γραμμές, μπάρα αξιολόγησης, σύμβολα κομματιών, σχόλια και αναφορά ανοιγμάτων κάθονται καθαρά δίπλα-δίπλα σε φωτεινό ή σκοτεινό θέμα.',
      cards: [
        {
          tag: 'Πλήρης Ανάλυση & Ακρίβεια',
          title: 'Απεριόριστη ανάλυση παρτίδων offline',
          text: 'Ανάλυσε όσες παρτίδες τουρνουά ή online θες με ένα κλικ. Το Ruru σχεδιάζει το γράφημα αξιολόγησης, υπολογίζει ακρίβεια και centipawn loss και εξηγεί τα κρίσιμα σημεία με τον τοπικό Ruru Coach. Περισσότερα στη <a href="../free-chess-game-review/">Δωρεάν Ανάλυση Παρτίδας</a>.',
        },
        {
          tag: 'Δύο Μηχανές & Maia',
          title: 'Stockfish + Leela Chess Zero + Maia',
          text: 'Τρέξε δύο μηχανές UCI ταυτόχρονα με βέλη στη σκακιέρα, ή πρόσθεσε Maia για ρεαλιστικές ανθρώπινες κινήσεις και εξάσκηση.',
        },
        {
          tag: 'Καθαρός Σχολιασμός',
          title: 'Βαριάντες, σύμβολα NAG & χρωματιστά βέλη',
          text: 'Γράψε σχόλια πριν ή μετά από κάθε κίνηση, φτιάξε βαριάντες, βάλε σύμβολα !, ?, !!, ??, !?, ± και σχεδίασε βέλη που αποθηκεύονται σε στάνταρ PGN.',
        },
        {
          tag: 'Φινάλε & Θεωρία',
          title: '7-piece Syzygy & τοπική αναφορά ανοιγμάτων',
          text: 'Συνδύασε την αξιολόγηση της μηχανής με προαιρετικούς πίνακες φινάλε 7 κομματιών Syzygy και ζωντανά στατιστικά από τη βάση αναφοράς σου.',
        },
      ],
      compareEyebrow: 'Γιατί desktop ανάλυση',
      compareTitle: 'Ανάλυση στον browser vs. Ruru Chess στα Windows',
      compareCols: ['Δυνατότητα', 'Ανάλυση σε browser', 'Ruru Chess (Windows)'],
      compareRows: [
        ['Απεριόριστη ανάλυση παρτίδων & ακρίβεια', 'Συχνά με ημερήσιο όριο ή συνδρομή', 'Απεριόριστα, δωρεάν & offline'],
        ['Πλήρης ταχύτητα επεξεργαστή', 'Περιορισμένη από browser WASM / ουρά', 'Εγγενές Stockfish σε πλήρη τοπική ταχύτητα'],
        ['Δύο μηχανές ταυτόχρονα', 'Σπάνια διαθέσιμο', 'Υποστηρίζεται εγγενώς (Stockfish + Lc0 / Maia)'],
        ['Σχολιασμένα PGN & τοπικές βάσεις', 'Δεμένα με ένα site', 'Στο PC σου, στάνταρ PGN + .cbh/.cbv/.si4'],
        ['Ιδιωτικότητα & χρήση offline', 'Θέλει ίντερνετ & λογαριασμό', '100% offline, χωρίς διαφημίσεις ή tracking'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την offline ανάλυση & το Stockfish GUI',
      faq: [
        [
          'Ρυθμίζει το Ruru Chess το Stockfish αυτόματα;',
          'Κατά την εγκατάσταση επιλέγεις αν θέλεις να κατέβει αυτόματα το Stockfish στην πρώτη εκκίνηση. Μπορείς επίσης να προσθέσεις όποια άλλη μηχανή UCI έχεις ήδη.',
        ],
        [
          'Μπορώ να τρέξω Leela Chess Zero (Lc0) και Maia στο Ruru Chess;',
          'Ναι. Υποστηρίζει Leela Chess Zero και τα νευρωνικά δίκτυα Maia (1100 έως 1900) τόσο για ανάλυση όσο και για παιχνίδι με bots ανθρώπινου στιλ.',
        ],
        [
          'Είναι όντως απεριόριστη η ανάλυση παρτίδων;',
          'Ναι. Όλα τρέχουν τοπικά στον επεξεργαστή σου χωρίς ημερήσια όρια, χωρίς λογαριασμό και χωρίς συνδρομή.',
        ],
        [
          'Τρέχει το Ruru Chess και σε Mac και Linux;',
          'Ναι. Από την 4.0.0 υπάρχουν εγγενείς εκδόσεις για macOS (Apple Silicon και Intel) και Linux (x64 και arm64). Το Stockfish κατεβαίνει κι εκεί με ένα κλικ, ενώ το Lc0 και το Maia δουλεύουν μέσω εγκατεστημένου Lc0 στο σύστημα (π.χ. από Homebrew στο macOS).',
        ],
        [
          'Μπορώ να εξάγω την ανάλυση και τα σχόλιά μου σε PGN;',
          'Ναι. Βαριάντες, αξιολογήσεις, σύμβολα NAG, σχόλια και βέλη αποθηκεύονται καθαρά σε στάνταρ αρχεία PGN.',
        ],
      ],
      ctaTitle: 'Έλεγξε απεριόριστες παρτίδες offline σε ένα καθαρό περιβάλλον Windows.',
      ctaLead: 'Δωρεάν, ανοιχτού κώδικα εφαρμογή (Windows, macOS και Linux) με Stockfish, Lc0, Maia, Πλήρη Ανάλυση, βάσεις και ζωντανή κοινή μελέτη.',
    },
  },

  {
    slug: 'pdf-chess-book-to-pgn',
    img: 'book',
    insetImg: 'bookpage.webp',
    homeSection: 'books',
    ctaDownloads: true,
    demoUrl: 'https://youtu.be/92ygwaQ056g',
    en: {
      navLabel: 'PDF Chess Book to PGN',
      title: 'Convert Chess PDF & EPUB Books to PGN Free (Offline) | Ruru Chess',
      description:
        'Convert digital or scanned PDF and DRM-free EPUB chess books you own into playable games and PGN, free and 100% offline on Windows, macOS and Linux. Extract games, variations, notes and diagrams, or study next to the board.',
      keywords:
        'convert chess PDF to PGN free, PDF chess book to PGN, EPUB chess book to PGN, scanned chess book OCR, chess book PDF reader, study chess PDF next to the board, chess PDF to database, chess book reader Mac Linux, interactive chess book viewer',
      eyebrow: 'PDF & EPUB Chess Book Importer · Free & Offline',
      h1: 'Convert PDF &amp; EPUB chess books into playable games &amp; PGN.',
      lead: 'Stop flipping back and forth between a PDF reader and a chessboard. Open a digital or scanned PDF or DRM-free EPUB chess book you own in <strong>Ruru Chess</strong> to extract games, variations, commentary, and diagrams onto an interactive board, or study it side by side with the board. Completely offline on Windows, macOS and Linux, with easy editing and PGN export.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows, macOS & Linux · 100% Offline',
      imgAlt: 'Chess game extracted from a PDF chess book into Ruru Chess with variations and commentary',
      insetAlt: 'Original PDF chess book page converted into a playable game in Ruru Chess',
      pdfTag: 'PDF Page',
      stepsEyebrow: 'How it works',
      stepsTitle: 'From PDF or EPUB chess book to playable board in 4 steps',
      steps: [
        [
          'Open a PDF or EPUB chess book',
          'Import a PDF or DRM-free EPUB chess book you own, or open it with “Study a PDF” to read it right next to the board (EPUB books open there too). Nothing is ever uploaded to a server.',
        ],
        [
          'Automatic notation & diagram parsing',
          'Ruru reads algebraic, figurine, Greek and German piece notation, main lines, variations, author notes, and board diagrams straight from the pages. One click on a diagram sets up the full position (FEN) on the board.',
        ],
        [
          'Review, edit & study with Stockfish',
          'Step through every line on an interactive board, fix any tricky layout spot in seconds, check claims with Stockfish, or solve exercise books in hidden-solution mode.',
        ],
        [
          'Save locally or export to PGN',
          'Keep your imported book as a searchable local database inside Ruru Chess or export clean standard PGN files.',
        ],
      ],
      featuresEyebrow: 'Practical & transparent',
      featuresTitle: 'Designed to save hours of manual move entry',
      featuresLead:
        'Clean digital chess PDFs and EPUB books give the best results; complex multi-column layouts or scans may still need quick touch-ups right on the board.',
      cards: [
        {
          tag: 'Notation & Variations',
          title: 'Main lines, variations & commentary',
          text: 'Captures move trees, annotations (!, ?, !!, ??), and prose comments so you can follow the author’s ideas while stepping through positions interactively.',
        },
        {
          tag: 'Exercise Books',
          title: 'Training mode without spoilers',
          text: 'Exercise books open in training mode, hiding the solution moves until you try finding them on the board yourself.',
        },
        {
          tag: 'Diagrams & Scans',
          title: 'Digital PDFs & EPUB first, plus local OCR on Win, Mac & Linux',
          text: 'Works cleanest on digital PDFs and DRM-free EPUB books on every system. For scanned pages, Ruru Chess includes native macOS Vision OCR and an optional free in-app Scan Pack (PP-OCR, ONNX figurine classifier, and diagram recognition) for Windows, Linux (x64 & arm64), and Apple Silicon macOS.',
        },
        {
          tag: 'Private & Offline',
          title: '100% local, free & open source',
          text: 'Your books never leave your computer. No page limits, no subscriptions, and full editing plus PGN export under GPL/AGPL open-source licensing.',
        },
      ],
      compareEyebrow: 'Why Ruru Chess',
      compareTitle: 'Reading a chess PDF manually vs. importing into Ruru Chess',
      compareCols: ['Capability', 'Standard PDF reader', 'Ruru Chess (Free)'],
      compareRows: [
        ['Play through variations & sub-variations', 'Manual setup on a separate board', 'Interactive board & editable move tree'],
        ['Set up a diagram position', 'Place every piece by hand', 'One click on the diagram in Study a PDF'],
        ['Check author claims with Stockfish', 'Re-enter positions by hand', 'Built-in Stockfish, Lc0 & Maia analysis'],
        ['Solve exercises without spoilers', 'Answers sit right below the diagram', 'Training mode hides solutions until solved'],
        ['Read EPUB chess books', 'Separate e-reader, no board', 'DRM-free EPUB in the same side-by-side panel'],
        ['Export book games to standard PGN', 'Not possible', 'Direct export to clean .pgn or local DB'],
        ['Privacy & cost', 'Free but static', 'Free, open source & 100% offline'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'PDF & EPUB chess book import FAQ',
      faq: [
        [
          'How accurate is the PDF chess book importer?',
          'Clean digital (text-based) chess PDFs import cleanly and save hours of manual typing. Unusual layouts, older fonts, or scanned pages can require quick manual fixes directly in Ruru’s board editor.',
        ],
        [
          'Can I read the PDF right next to the board?',
          'Yes. In the Books tab, “Study a PDF” opens the book in a panel next to the board, fully offline. One click on a diagram sets up its position, “Import pages” brings up to 20 pages of moves to the board, and “Snip” turns the text you select into moves. Every PDF keeps its own study database and named bookmarks, and EPUB books open in the same panel.',
        ],
        [
          'Does it support EPUB chess books?',
          'Yes. “Book to database” reads DRM-free EPUB files as well as PDFs, with games, variations and comments, and EPUB books also open in the side-by-side study panel.',
        ],
        [
          'Does the book importer work on Mac and Linux?',
          'Yes. Digital PDFs, DRM-free EPUB books, “Study a PDF”, diagram clicks, “Import pages”, and Global Screen Snip work on Windows, macOS, and Linux. Since v4.1.0, macOS also includes native Apple Vision OCR, and the optional in-app Scan Pack for scanned books is available on Windows, Linux (x64 and arm64), and Apple Silicon macOS.',
        ],
        [
          'Is converting PDF chess books to PGN completely free?',
          'Yes. Ruru Chess is 100% free and open source (GPL / AGPL) with no page caps and no paid pro tier.',
        ],
        [
          'Are my PDF chess books uploaded to any server?',
          'No. All PDF parsing, diagram reading, and indexing run locally on your computer, completely offline.',
        ],
        [
          'Does it work with scanned PDF chess books?',
          'Digital text-based PDFs give the cleanest results. For scanned books, Ruru Chess supports Windows OCR, native macOS Vision OCR, and the optional in-app Scan Pack (local PP-OCR and ONNX figurine classifier) on Windows, Linux (x64 & arm64), and Apple Silicon macOS. Results still depend on scan quality and may need quick touch-ups on the board.',
        ],
        [
          'Can I edit and export the imported book to standard PGN?',
          'Yes. You can edit moves, comments, or variations right inside Ruru Chess, analyze with Stockfish, and export standard PGN files anytime.',
        ],
        [
          'Can I share the databases I make from books?',
          'Use Ruru Chess with books you own, for your own study. The text and annotations of a book belong to its author and publisher, so do not share the converted database unless you have the right to.',
        ],
      ],
      ctaTitle: 'Study your digital PDF and EPUB chess books on a live board.',
      ctaLead: 'Free, open source, and 100% offline on Windows, macOS and Linux, along with databases, Stockfish, opponent prep, and live shared study.',
    },
    el: {
      navLabel: 'Μετατροπή βιβλίου PDF σε PGN',
      title: 'Μετατροπή Σκακιστικού Βιβλίου PDF & EPUB σε PGN και Βάση, Δωρεάν | Ruru Chess',
      description:
        'Κάνε ψηφιακά σκακιστικά βιβλία PDF και EPUB (χωρίς DRM) που έχεις ζωντανή βάση και PGN, δωρεάν και 100% offline σε Windows, macOS και Linux. Παρτίδες, βαριάντες, σχόλια και ασκήσεις, ή μελέτη του βιβλίου δίπλα στη σκακιέρα.',
      keywords:
        'μετατροπή βιβλίου σκακιού PDF σε PGN, σκακιστικό βιβλίο PDF σε βάση, σκακιστικό βιβλίο EPUB, μελέτη PDF δίπλα στη σκακιέρα, διάβασμα σκακιστικού βιβλίου PDF, δωρεάν πρόγραμμα σκακιού Windows Mac Linux, Ruru Chess',
      eyebrow: 'Εισαγωγή Βιβλίων PDF & EPUB · Δωρεάν & Offline',
      h1: 'Κάνε σκακιστικά βιβλία PDF &amp; EPUB ζωντανή βάση &amp; PGN.',
      lead: 'Τέλος το μπρος-πίσω ανάμεσα στο PDF και τη σκακιέρα. Άνοιξε ένα ψηφιακό σκακιστικό βιβλίο PDF ή EPUB (χωρίς DRM) που έχεις στο <strong>Ruru Chess</strong> για να περάσεις παρτίδες, βαριάντες, σχόλια και διαγράμματα σε διαδραστική σκακιέρα, ή μελέτησέ το δίπλα στη σκακιέρα. Εντελώς τοπικά σε Windows, macOS και Linux, με εύκολη διόρθωση και εξαγωγή PGN.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Windows, macOS & Linux · 100% Offline',
      imgAlt: 'Παρτίδα που εξήχθη από σκακιστικό βιβλίο PDF μέσα στο Ruru Chess με βαριάντες και σχόλια',
      insetAlt: 'Αρχική σελίδα σκακιστικού βιβλίου PDF που μετατράπηκε σε ζωντανή παρτίδα στο Ruru Chess',
      pdfTag: 'Σελίδα PDF',
      stepsEyebrow: 'Πώς λειτουργεί',
      stepsTitle: 'Από βιβλίο PDF ή EPUB σε ζωντανή σκακιέρα σε 4 βήματα',
      steps: [
        [
          'Άνοιξε ένα σκακιστικό βιβλίο PDF ή EPUB',
          'Επίλεξε ένα σκακιστικό βιβλίο PDF ή EPUB (χωρίς DRM) από τον υπολογιστή σου, ή άνοιξέ το με τη «Μελέτη με PDF» για να το διαβάζεις δίπλα στη σκακιέρα (εκεί ανοίγουν και τα EPUB). Το αρχείο δεν ανεβαίνει ποτέ σε server.',
        ],
        [
          'Αυτόματη ανάγνωση κινήσεων & διαγραμμάτων',
          'Το Ruru διαβάζει σημειογραφία με σύμβολα, αγγλικά, ελληνικά ή γερμανικά γράμματα, κύριες γραμμές, βαριάντες, σχόλια του συγγραφέα και διαγράμματα. Ένα κλικ σε διάγραμμα στήνει ολόκληρη τη θέση (FEN) στη σκακιέρα.',
        ],
        [
          'Έλεγχος, διόρθωση & μελέτη με Stockfish',
          'Παίξε κάθε γραμμή στη σκακιέρα, διόρθωσε εύκολα όποιο σημείο χρειαστεί, έλεγξε θέσεις με Stockfish ή λύσε ασκήσεις χωρίς να βλέπεις τη λύση.',
        ],
        [
          'Αποθήκευση σε βάση ή εξαγωγή PGN',
          'Κράτα το βιβλίο ως γρήγορη τοπική βάση στο Ruru Chess ή κάνε εξαγωγή σε καθαρό στάνταρ αρχείο PGN.',
        ],
      ],
      featuresEyebrow: 'Πρακτικό & ειλικρινές',
      featuresTitle: 'Γλιτώνει ώρες χειροκίνητης πληκτρολόγησης',
      featuresLead:
        'Αποδίδει καλύτερα σε καθαρά ψηφιακά PDF και EPUB· σε σύνθετες σελίδες ή σκαναρισμένα βιβλία μπορεί να χρειαστούν μικρές διορθώσεις πάνω στη σκακιέρα.',
      cards: [
        {
          tag: 'Σημειογραφία & Βαριάντες',
          title: 'Κύριες γραμμές, βαριάντες & σχόλια',
          text: 'Διατηρεί δέντρα κινήσεων, σύμβολα (!, ?, !!, ??) και σχόλια κειμένου, ώστε να διαβάζεις τις εξηγήσεις του συγγραφέα ενώ κινείς τα κομμάτια.',
        },
        {
          tag: 'Βιβλία Ασκήσεων',
          title: 'Λειτουργία εκπαίδευσης χωρίς spoilers',
          text: 'Τα βιβλία ασκήσεων ανοίγουν σε λειτουργία εκπαίδευσης, κρύβοντας τη λύση μέχρι να δοκιμάσεις να τη βρεις μόνος σου.',
        },
        {
          tag: 'Ψηφιακά PDF, EPUB & OCR',
          title: 'Ψηφιακά PDF & EPUB, συν τοπικό OCR σε Windows, Mac & Linux',
          text: 'Δουλεύει πιο καθαρά σε ψηφιακά PDF και EPUB χωρίς DRM, σε κάθε σύστημα. Για σκαναρισμένες σελίδες, το Ruru Chess διαθέτει εγγενές macOS Vision OCR και προαιρετικό δωρεάν Scan Pack μέσα από την εφαρμογή (PP-OCR, ONNX ταξινομητή φιγουρινιών και αναγνώριση διαγραμμάτων) για Windows, Linux (x64 & arm64) και Apple Silicon macOS.',
        },
        {
          tag: 'Ιδιωτικότητα & Ελευθερία',
          title: '100% τοπικά, δωρεάν & ανοιχτός κώδικας',
          text: 'Τα βιβλία σου μένουν στον υπολογιστή σου. Χωρίς όριο σελίδων, χωρίς συνδρομές και με πλήρη επεξεργασία και εξαγωγή PGN.',
        },
      ],
      compareEyebrow: 'Γιατί Ruru Chess',
      compareTitle: 'Απλό PDF reader vs. εισαγωγή στο Ruru Chess',
      compareCols: ['Δυνατότητα', 'Απλό PDF reader', 'Ruru Chess (Δωρεάν)'],
      compareRows: [
        ['Παίξιμο βαριάντων & υποβαριάντων', 'Στήσιμο με το χέρι σε άλλη σκακιέρα', 'Διαδραστική σκακιέρα & εύκολη επεξεργασία'],
        ['Στήσιμο θέσης από διάγραμμα', 'Κάθε κομμάτι με το χέρι', 'Ένα κλικ στο διάγραμμα στη «Μελέτη με PDF»'],
        ['Έλεγχος ανάλυσης με Stockfish', 'Αντιγραφή θέσης με το χέρι', 'Ενσωματωμένα Stockfish, Lc0 & Maia'],
        ['Λύση ασκήσεων χωρίς να δεις την απάντηση', 'Η λύση φαίνεται κάτω από το διάγραμμα', 'Λειτουργία εκπαίδευσης που κρύβει τη λύση'],
        ['Βιβλία EPUB', 'Ξεχωριστό e-reader χωρίς σκακιέρα', 'EPUB χωρίς DRM στο ίδιο πάνελ μελέτης'],
        ['Εξαγωγή παρτίδων σε στάνταρ PGN', 'Δεν γίνεται', 'Άμεση εξαγωγή σε .pgn ή τοπική βάση'],
        ['Ιδιωτικότητα & κόστος', 'Δωρεάν αλλά στατικό', 'Δωρεάν, open source & 100% offline'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την εισαγωγή σκακιστικών PDF & EPUB',
      faq: [
        [
          'Πόσο ακριβής είναι η μετατροπή από PDF;',
          'Σε καθαρά ψηφιακά (text-based) σκακιστικά PDF η μετατροπή είναι πολύ πρακτική και γλιτώνει ώρες πληκτρολόγησης. Σε δύσκολες σελίδες, παλιές γραμματοσειρές ή σκαναρισμένα PDF μπορεί να χρειαστούν γρήγορες διορθώσεις απευθείας στη σκακιέρα.',
        ],
        [
          'Μπορώ να διαβάζω το PDF δίπλα στη σκακιέρα;',
          'Ναι. Στην καρτέλα «Βιβλία», η «Μελέτη με PDF» ανοίγει το βιβλίο σε πάνελ δίπλα στη σκακιέρα, εντελώς offline. Ένα κλικ σε διάγραμμα στήνει τη θέση του, η «Εισαγωγή σελίδων» φέρνει τις κινήσεις έως 20 σελίδων στη σκακιέρα, και το «Απόκομμα» κάνει κινήσεις το κείμενο που διαλέγεις. Κάθε PDF έχει τη δική του βάση μελέτης και σελιδοδείκτες με όνομα, και στο ίδιο πάνελ ανοίγουν και τα βιβλία EPUB.',
        ],
        [
          'Υποστηρίζει σκακιστικά βιβλία EPUB;',
          'Ναι. Το «Βιβλίο σε βάση» διαβάζει αρχεία EPUB χωρίς DRM, εκτός από PDF, με παρτίδες, βαριάντες και σχόλια, και τα EPUB ανοίγουν επίσης στο πάνελ μελέτης δίπλα στη σκακιέρα.',
        ],
        [
          'Δουλεύει η εισαγωγή βιβλίων σε Mac και Linux;',
          'Ναι. Ψηφιακά PDF, EPUB χωρίς DRM, «Μελέτη με PDF», κλικ σε διαγράμματα, «Εισαγωγή σελίδων» και το Παγκόσμιο Απόκομμα Οθόνης δουλεύουν σε Windows, macOS και Linux. Από την v4.1.0 το macOS έχει και εγγενές Apple Vision OCR, ενώ το προαιρετικό Scan Pack για σκαναρισμένα βιβλία διατίθεται μέσα στην εφαρμογή σε Windows, Linux (x64 και arm64) και Apple Silicon macOS.',
        ],
        [
          'Είναι εντελώς δωρεάν η μετατροπή βιβλίων PDF σε PGN;',
          'Ναι. Το Ruru Chess είναι 100% δωρεάν και ανοιχτού κώδικα (GPL / AGPL), χωρίς όριο σελίδων και χωρίς πληρωμένη έκδοση.',
        ],
        [
          'Ανεβαίνουν τα PDF βιβλία μου σε κάποιον server;',
          'Όχι. Όλη η ανάγνωση και η δημιουργία της βάσης γίνονται τοπικά στον υπολογιστή σου, εντελώς offline.',
        ],
        [
          'Δουλεύει με σκαναρισμένα σκακιστικά βιβλία PDF;',
          'Τα ψηφιακά PDF με κείμενο δίνουν τα πιο καθαρά αποτελέσματα. Για σκαναρισμένα βιβλία, το Ruru Chess υποστηρίζει Windows OCR, εγγενές macOS Vision OCR και το προαιρετικό Scan Pack μέσα στην εφαρμογή (τοπικό PP-OCR και ταξινομητή φιγουρινιών ONNX) σε Windows, Linux (x64 & arm64) και Apple Silicon macOS. Το αποτέλεσμα εξαρτάται από την ποιότητα της σάρωσης και μπορεί να θέλει γρήγορες διορθώσεις στη σκακιέρα.',
        ],
        [
          'Μπορώ να διορθώσω και να εξάγω το βιβλίο σε στάνταρ PGN;',
          'Ναι. Μπορείς να επεξεργαστείς κινήσεις, σχόλια και βαριάντες μέσα στο Ruru Chess, να αναλύσεις με Stockfish και να εξάγεις σε στάνταρ PGN.',
        ],
        [
          'Μπορώ να μοιραστώ τις βάσεις που φτιάχνω από βιβλία;',
          'Χρησιμοποίησε το Ruru Chess με βιβλία που σου ανήκουν, για τη δική σου μελέτη. Το κείμενο και τα σχόλια ενός βιβλίου ανήκουν στον συγγραφέα και στον εκδότη του, γι’ αυτό μη μοιράζεσαι τη βάση που προκύπτει, εκτός αν έχεις το δικαίωμα.',
        ],
      ],
      ctaTitle: 'Μελέτησε τα ψηφιακά σκακιστικά σου βιβλία PDF και EPUB πάνω σε ζωντανή σκακιέρα.',
      ctaLead: 'Δωρεάν, ανοιχτού κώδικα και 100% offline σε Windows, macOS και Linux, μαζί με βάσεις, Stockfish, προετοιμασία και κοινή ανάλυση.',
    },
  },

  {
    slug: 'chessbase-alternative-mac-linux',
    img: 'annotate',
    homeSection: 'analysis',
    ctaDownloads: true,
    en: {
      navLabel: 'ChessBase Alternative for Mac & Linux',
      title: 'Free ChessBase Alternative for Mac & Linux: Open .cbh, .cbv & .si4 | Ruru Chess',
      description:
        'A free, open-source chess database for macOS and Linux that opens .cbh, .cbv, .si4 and PGN files. Native .dmg, .AppImage and .deb packages, local SQLite, Stockfish, Lc0 and Maia, zero telemetry. Not affiliated with ChessBase GmbH.',
      keywords:
        'free ChessBase alternative Mac, ChessBase alternative Linux, open cbh file on Mac, open cbv file on Linux, chess database for macOS, chess database for Linux, Scid si4 Mac, open source chess database Mac Linux',
      eyebrow: 'Native on macOS & Linux · Free & Open Source',
      h1: 'A free chess database for Mac &amp; Linux that opens .cbh, .cbv &amp; .si4.',
      lead: 'Looking for a free alternative to ChessBase on a Mac or a Linux PC? <strong>Ruru Chess</strong> runs natively on macOS (Apple Silicon and Intel) and Linux (x64 and arm64) and opens your <code>.cbh</code>, <code>.cbv</code>, Scid <code>.si4</code> and <code>.pgn</code> databases directly, with no virtual machine or Wine. Your games stay on your own computer in fast SQLite indexes, with Stockfish, Lc0 and Maia analysis and zero telemetry.',
      cta: 'Get Ruru Chess for Mac & Linux',
      ctaSub: 'v{version} · macOS .dmg · Linux .AppImage & .deb · Windows too',
      imgAlt: 'Fischer vs Spassky 1972 Game 6 annotated in Ruru Chess with comments, symbols, variations, coloured arrows and highlighted squares',
      stepsEyebrow: 'Up and running on macOS or Linux',
      stepsTitle: 'Open your ChessBase files on a Mac or Linux PC in 4 steps',
      steps: [
        [
          'Download the right package',
          'macOS: the .dmg for Apple Silicon or for Intel. Linux: the .AppImage (most distributions) or the .deb (Debian, Ubuntu and derivatives), for x64 or arm64.',
        ],
        [
          'Install and open it',
          'Drag Ruru Chess to Applications on macOS, or make the .AppImage executable (or install the .deb) on Linux. The app is not yet Apple-notarized: if Gatekeeper blocks it, run the one-line xattr command from the FAQ below once.',
        ],
        [
          'Open .cbh, .cbv, .si4 or PGN',
          'Choose your existing databases directly, even inside .7z or .zip archives. Ruru reads them without changing the originals and indexes the games locally in SQLite.',
        ],
        [
          'Search, analyze and export',
          'Filter by player, Elo, ECO or exact position, analyze with Stockfish (one-click download) or a system Lc0 / Maia install, and export clean standard PGN anytime.',
        ],
      ],
      featuresEyebrow: 'Built for macOS & Linux too',
      featuresTitle: 'The same full app on every system, not a stripped-down port',
      featuresLead:
        'On macOS and Linux, Ruru Chess has the same databases, analysis, Full Game Review, OTB tournaments, digital and scanned book import (with native macOS Vision OCR plus in-app Scan Packs on Linux x64/arm64 and Apple Silicon), Global Desktop Screen Snip, and live shared study as on Windows, with native menus, file dialogs and folders.',
      cards: [
        {
          tag: 'Native Packages',
          title: '.dmg, .AppImage & .deb, Intel and ARM',
          text: 'Native macOS packages for Apple Silicon and Intel, and Linux .AppImage and .deb packages for x64 and arm64, with Node.js and Electron bundled. No virtual machine, Wine or separate runtime needed.',
        },
        {
          tag: 'Your Existing Files',
          title: 'Reads .cbh, .cbv, .si4 & PGN',
          text: 'Open ChessBase .cbh databases (with comments, variations, symbols and arrows), .cbv archives, Scid .si4 databases and PGN, including inside .7z and .zip. Originals are never modified.',
        },
        {
          tag: 'Engines',
          title: 'Stockfish, Lc0 & Maia',
          text: 'Download Stockfish in one click or use any UCI engine. Leela Chess Zero and the human-like Maia networks work through a system Lc0 install (for example from Homebrew on macOS or your distribution’s packages on Linux).',
        },
        {
          tag: 'Privacy',
          title: 'Local SQLite, zero telemetry',
          text: 'Your games live in local SQLite indexes on your own disk (XDG folders on Linux). No account, no ads, no analytics and no telemetry. Online features only send what is documented.',
        },
      ],
      compareEyebrow: 'Honest comparison',
      compareTitle: 'A Windows-only chess program on Mac or Linux vs. Ruru Chess',
      compareCols: ['What you need', 'Windows-only program via VM or Wine', 'Ruru Chess (native)'],
      compareRows: [
        ['Install', 'Windows licence, virtual machine or compatibility layer', 'Native .dmg, .AppImage or .deb'],
        ['Open .cbh, .cbv & .si4 files', 'Depends on the program and setup', 'Read-only, originals untouched'],
        ['Speed & battery', 'Extra VM or translation overhead', 'Native Apple Silicon, Intel, x64 & arm64 builds'],
        ['Engines', 'Windows engine binaries', 'Stockfish in one click, system Lc0 / Maia'],
        ['Cost', 'Often a paid licence, plus Windows', 'Free and open source (GPL / AGPL)'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'ChessBase alternative for Mac & Linux FAQ',
      faq: [
        [
          'Is Ruru Chess affiliated with ChessBase?',
          'No. Ruru Chess is an independent open-source project and is not affiliated with, endorsed by or sponsored by ChessBase GmbH. ChessBase is a trademark of its owner, and the name is used here only to describe file compatibility.',
        ],
        [
          'Can I open .cbh and .cbv files on macOS and Linux?',
          'Yes. Ruru Chess reads .cbh databases (with comments, variations, symbols and arrows), .cbv archives and Scid .si4 databases natively on macOS and Linux, read-only, so your original files are never modified. See also <a href="../open-cbh-cbv-files/">how to open .cbh and .cbv files</a>.',
        ],
        [
          'Is Ruru Chess a full replacement for ChessBase?',
          'Not for everything, and we prefer to say so clearly. Ruru reads ChessBase files but does not write back to .cbh, does not open password-protected .cbz archives yet, and does not include commercial databases or online services from other vendors. It saves to its own local database and to standard PGN. For organizing, searching, analyzing and preparing with your own games, it covers a lot, for free.',
        ],
        [
          'macOS says the app is damaged or cannot be opened. What do I do?',
          'Ruru Chess is not yet Apple-notarized, so Gatekeeper may block the first launch. Move the app to Applications, then run this once in Terminal: <code>xattr -cr "/Applications/Ruru Chess.app"</code>. After that it opens normally.',
        ],
        [
          'Which Linux package should I choose?',
          'The .AppImage runs on most distributions without installing (make it executable first). The .deb installs on Debian, Ubuntu and derivatives. Both are available for x64 and arm64.',
        ],
        [
          'Does it send any data or require an account?',
          'No account is needed and there is no telemetry. Your databases stay on your computer. Online features (downloads, shared analysis links, Watch Live, Lichess / Chess.com / FIDE lookups, update checks) only send what the <a href="../privacy">privacy policy</a> describes.',
        ],
      ],
      ctaTitle: 'Bring your chess databases to your Mac or Linux PC, for free.',
      ctaLead: 'Native, open-source chess database for macOS and Linux (and Windows) with .cbh, .cbv, .si4 and PGN support, Stockfish, and zero telemetry.',
    },
    el: {
      navLabel: 'Εναλλακτική του ChessBase για Mac & Linux',
      title: 'Δωρεάν Εναλλακτική του ChessBase για Mac & Linux: Άνοιγμα .cbh, .cbv & .si4 | Ruru Chess',
      description:
        'Δωρεάν βάση σκακιού ανοιχτού κώδικα για macOS και Linux που ανοίγει αρχεία .cbh, .cbv, .si4 και PGN. Εγγενή πακέτα .dmg, .AppImage και .deb, τοπικό SQLite, Stockfish, Lc0 και Maia, χωρίς τηλεμετρία. Δεν σχετίζεται με την ChessBase GmbH.',
      keywords:
        'δωρεάν εναλλακτική ChessBase Mac, εναλλακτική ChessBase Linux, άνοιγμα cbh σε Mac, άνοιγμα cbv σε Linux, βάση σκακιού macOS, βάση σκακιού Linux, δωρεάν πρόγραμμα σκακιού Mac',
      eyebrow: 'Εγγενές σε macOS & Linux · Δωρεάν & Ανοιχτός Κώδικας',
      h1: 'Δωρεάν βάση σκακιού για Mac &amp; Linux που ανοίγει .cbh, .cbv &amp; .si4.',
      lead: 'Ψάχνεις δωρεάν εναλλακτική του ChessBase σε Mac ή σε υπολογιστή με Linux; Το <strong>Ruru Chess</strong> τρέχει εγγενώς σε macOS (Apple Silicon και Intel) και Linux (x64 και arm64) και ανοίγει απευθείας τις βάσεις σου <code>.cbh</code>, <code>.cbv</code>, Scid <code>.si4</code> και <code>.pgn</code>, χωρίς εικονική μηχανή ή Wine. Οι παρτίδες σου μένουν στον υπολογιστή σου σε γρήγορα ευρετήρια SQLite, με ανάλυση Stockfish, Lc0 και Maia και χωρίς τηλεμετρία.',
      cta: 'Κατέβασε για Mac & Linux',
      ctaSub: 'v{version} · macOS .dmg · Linux .AppImage & .deb · και για Windows',
      imgAlt: 'Fischer εναντίον Spassky 1972 παρτίδα 6 σχολιασμένη στο Ruru Chess με βέλη, χρωματιστά τετράγωνα, βαριάντες και σχόλια',
      stepsEyebrow: 'Έτοιμο σε macOS ή Linux',
      stepsTitle: 'Άνοιξε τα αρχεία ChessBase σε Mac ή Linux σε 4 βήματα',
      steps: [
        [
          'Κατέβασε το σωστό πακέτο',
          'macOS: το .dmg για Apple Silicon ή για Intel. Linux: το .AppImage (για τις περισσότερες διανομές) ή το .deb (Debian, Ubuntu και παράγωγα), για x64 ή arm64.',
        ],
        [
          'Εγκατάσταση και άνοιγμα',
          'Σύρε το Ruru Chess στις Εφαρμογές στο macOS, ή κάνε εκτελέσιμο το .AppImage (ή εγκατέστησε το .deb) στο Linux. Η εφαρμογή δεν έχει ακόμη Apple notarization: αν το Gatekeeper την μπλοκάρει, τρέξε μία φορά την εντολή xattr από τις ερωτήσεις πιο κάτω.',
        ],
        [
          'Άνοιξε .cbh, .cbv, .si4 ή PGN',
          'Διάλεξε απευθείας τις βάσεις σου, ακόμα και μέσα από .7z ή .zip. Το Ruru τις διαβάζει χωρίς να αλλάξει τα πρωτότυπα και ευρετηριάζει τις παρτίδες τοπικά σε SQLite.',
        ],
        [
          'Αναζήτηση, ανάλυση και εξαγωγή',
          'Φιλτράρισε κατά παίκτη, Elo, ECO ή ακριβή θέση, ανάλυσε με Stockfish (λήψη με ένα κλικ) ή με εγκατεστημένο Lc0 / Maia και κάνε εξαγωγή σε καθαρό PGN όποτε θες.',
        ],
      ],
      featuresEyebrow: 'Φτιαγμένο και για macOS & Linux',
      featuresTitle: 'Η ίδια πλήρης εφαρμογή σε κάθε σύστημα, όχι «κομμένη» έκδοση',
      featuresLead:
        'Σε macOS και Linux το Ruru Chess έχει τις ίδιες βάσεις, ανάλυση, Πλήρη Ανάλυση παρτίδας, OTB τουρνουά, εισαγωγή ψηφιακών και σκαναρισμένων βιβλίων (με εγγενές macOS Vision OCR και Scan Pack σε Linux x64/arm64 και Apple Silicon), Παγκόσμιο Απόκομμα Οθόνης και κοινή ζωντανή μελέτη με τα Windows, με εγγενή μενού, διαλόγους αρχείων και φακέλους.',
      cards: [
        {
          tag: 'Εγγενή Πακέτα',
          title: '.dmg, .AppImage & .deb, Intel και ARM',
          text: 'Εγγενή πακέτα macOS για Apple Silicon και Intel, και πακέτα Linux .AppImage και .deb για x64 και arm64, με ενσωματωμένα Node.js και Electron. Χωρίς εικονική μηχανή, Wine ή ξεχωριστό runtime.',
        },
        {
          tag: 'Τα Αρχεία σου',
          title: 'Διαβάζει .cbh, .cbv, .si4 & PGN',
          text: 'Άνοιξε βάσεις ChessBase .cbh (με σχόλια, βαριάντες, σύμβολα και βέλη), αρχεία .cbv, βάσεις Scid .si4 και PGN, ακόμα και μέσα από .7z και .zip. Τα πρωτότυπα δεν αλλάζουν ποτέ.',
        },
        {
          tag: 'Μηχανές',
          title: 'Stockfish, Lc0 & Maia',
          text: 'Κατέβασε το Stockfish με ένα κλικ ή χρησιμοποίησε όποια μηχανή UCI θέλεις. Το Leela Chess Zero και τα ανθρώπινα δίκτυα Maia δουλεύουν μέσω εγκατεστημένου Lc0 στο σύστημα (π.χ. από Homebrew στο macOS ή από τα πακέτα της διανομής σου στο Linux).',
        },
        {
          tag: 'Απόρρητο',
          title: 'Τοπικό SQLite, χωρίς τηλεμετρία',
          text: 'Οι παρτίδες σου μένουν σε τοπικά ευρετήρια SQLite στον δίσκο σου (φάκελοι XDG στο Linux). Χωρίς λογαριασμό, διαφημίσεις, analytics ή τηλεμετρία. Οι online λειτουργίες στέλνουν μόνο όσα περιγράφονται.',
        },
      ],
      compareEyebrow: 'Ειλικρινής σύγκριση',
      compareTitle: 'Πρόγραμμα μόνο για Windows σε Mac ή Linux vs. Ruru Chess',
      compareCols: ['Τι χρειάζεσαι', 'Πρόγραμμα Windows μέσω VM ή Wine', 'Ruru Chess (εγγενές)'],
      compareRows: [
        ['Εγκατάσταση', 'Άδεια Windows, εικονική μηχανή ή επίπεδο συμβατότητας', 'Εγγενές .dmg, .AppImage ή .deb'],
        ['Άνοιγμα .cbh, .cbv & .si4', 'Εξαρτάται από το πρόγραμμα και τη ρύθμιση', 'Μόνο ανάγνωση, τα πρωτότυπα μένουν άθικτα'],
        ['Ταχύτητα & μπαταρία', 'Επιπλέον φόρτος από VM ή μετάφραση', 'Εγγενείς εκδόσεις για Apple Silicon, Intel, x64 & arm64'],
        ['Μηχανές', 'Εκτελέσιμα μηχανών για Windows', 'Stockfish με ένα κλικ, Lc0 / Maia του συστήματος'],
        ['Κόστος', 'Συχνά πληρωμένη άδεια, συν Windows', 'Δωρεάν και ανοιχτός κώδικας (GPL / AGPL)'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την εναλλακτική του ChessBase σε Mac & Linux',
      faq: [
        [
          'Σχετίζεται το Ruru Chess με την ChessBase;',
          'Όχι. Το Ruru Chess είναι ανεξάρτητο έργο ανοιχτού κώδικα και δεν σχετίζεται με την ChessBase GmbH, ούτε έχει την έγκριση ή τη χορηγία της. Το ChessBase είναι εμπορικό σήμα του κατόχου του και αναφέρεται εδώ μόνο για να περιγράψει τη συμβατότητα αρχείων.',
        ],
        [
          'Ανοίγουν τα αρχεία .cbh και .cbv σε macOS και Linux;',
          'Ναι. Το Ruru Chess διαβάζει βάσεις .cbh (με σχόλια, βαριάντες, σύμβολα και βέλη), αρχεία .cbv και βάσεις Scid .si4 εγγενώς σε macOS και Linux, μόνο για ανάγνωση, ώστε τα πρωτότυπα να μην αλλάζουν ποτέ. Δες και τον οδηγό <a href="../open-cbh-cbv-files/">για αρχεία .cbh και .cbv</a>.',
        ],
        [
          'Αντικαθιστά πλήρως το ChessBase;',
          'Όχι σε όλα, και προτιμάμε να το λέμε καθαρά. Το Ruru διαβάζει αρχεία ChessBase αλλά δεν γράφει πίσω σε .cbh, δεν ανοίγει ακόμη κλειδωμένα με κωδικό αρχεία .cbz και δεν περιλαμβάνει εμπορικές βάσεις ή online υπηρεσίες άλλων εταιρειών. Αποθηκεύει στη δική του τοπική βάση και σε στάνταρ PGN. Για οργάνωση, αναζήτηση, ανάλυση και προετοιμασία με τις δικές σου παρτίδες καλύπτει πολλά, δωρεάν.',
        ],
        [
          'Το macOS λέει ότι η εφαρμογή είναι κατεστραμμένη ή δεν ανοίγει. Τι κάνω;',
          'Το Ruru Chess δεν έχει ακόμη Apple notarization, οπότε το Gatekeeper μπορεί να μπλοκάρει την πρώτη εκκίνηση. Μετάφερε την εφαρμογή στις Εφαρμογές και τρέξε μία φορά στο Terminal: <code>xattr -cr "/Applications/Ruru Chess.app"</code>. Μετά ανοίγει κανονικά.',
        ],
        [
          'Ποιο πακέτο Linux να διαλέξω;',
          'Το .AppImage τρέχει στις περισσότερες διανομές χωρίς εγκατάσταση (κάν’ το πρώτα εκτελέσιμο). Το .deb εγκαθίσταται σε Debian, Ubuntu και παράγωγα. Και τα δύο υπάρχουν για x64 και arm64.',
        ],
        [
          'Στέλνει δεδομένα ή χρειάζεται λογαριασμό;',
          'Δεν χρειάζεται λογαριασμός και δεν υπάρχει τηλεμετρία. Οι βάσεις σου μένουν στον υπολογιστή σου. Οι online λειτουργίες (λήψεις, links κοινής ανάλυσης, Ζωντανά, αναζητήσεις Lichess / Chess.com / FIDE, έλεγχος ενημερώσεων) στέλνουν μόνο όσα περιγράφει η <a href="../privacy">πολιτική απορρήτου</a>.',
        ],
      ],
      ctaTitle: 'Φέρε τις σκακιστικές σου βάσεις στο Mac ή στο Linux, δωρεάν.',
      ctaLead: 'Εγγενής, ανοιχτού κώδικα βάση σκακιού για macOS και Linux (και Windows) με .cbh, .cbv, .si4 και PGN, Stockfish και καμία τηλεμετρία.',
    },
  },

  {
    slug: 'free-chess-game-review',
    img: 'blunder',
    homeSection: 'analysis',
    en: {
      navLabel: 'Free Chess Game Review & Coach',
      title: 'Free Offline Chess Game Review & Coach, No Subscription | Ruru Chess',
      description:
        'Review your chess games free and offline with Stockfish and the local Ruru Coach: two-pass parallel analysis, accuracy and ACPL, Game Story, only-move badges and “Practise my mistakes”. No subscription, on Windows, macOS and Linux.',
      keywords:
        'free chess game review, offline chess game review, chess game review no subscription, Chess.com game review alternative, free chess coach app, chess accuracy ACPL, Stockfish game analysis free',
      eyebrow: 'Full Game Review · Ruru Coach · 100% Local',
      h1: 'Free, offline chess game review with a coach that explains every key move.',
      lead: 'Get a complete review of any game you played, online or over the board, without a subscription and without uploading anything. <strong>Ruru Chess</strong> runs a two-pass parallel Stockfish review on your own computer, then the local <strong>Ruru Coach</strong> explains the key moments in plain language, with every claim checked on the board. Accuracy, ACPL, a Game Story recap and “Practise my mistakes” are included, free on Windows, macOS and Linux.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows installer · {setupMB} MB · Unlimited reviews',
      imgAlt: 'Full game review in Ruru Chess with evaluation graph and annotated moves',
      stepsEyebrow: 'From game to lesson',
      stepsTitle: 'Review a chess game offline in 4 steps',
      steps: [
        [
          'Open or sync your game',
          'Paste a PGN, open a game from any database, or sync your Lichess and Chess.com games into “My Games” with one click.',
        ],
        [
          'Run Full Analysis',
          'Pick Fast, Balanced or Deep. A parallel Stockfish pool checks every move, then a deeper second pass revisits the critical moments, up to 4x faster than a single engine.',
        ],
        [
          'Read the Coach and the Game Story',
          'Ruru Coach explains each key move (forks, pins, hanging pieces, ignored threats and more), and the Game Story sums up turnarounds, lost advantages and the costliest error.',
        ],
        [
          'Practise your own mistakes',
          'One click on “Practise my mistakes” takes you back to the positions where you went wrong, so you can find the better move yourself.',
        ],
      ],
      featuresEyebrow: 'What the review shows',
      featuresTitle: 'Clear explanations, not just numbers',
      featuresLead:
        'Ruru Coach is deterministic: every explanation comes from rules checked on the actual board, with no AI language model involved, so it never invents moves or tactics.',
      cards: [
        {
          tag: 'Two-Pass Parallel Engine',
          title: 'Up to 4x faster full reviews',
          text: 'A pool of Stockfish processes analyzes the game in parallel, and a deeper second pass focuses on the key moments. Choose Fast, Balanced or Deep, review one side or both, and stop at any time.',
        },
        {
          tag: 'Ruru Coach',
          title: 'Board-verified explanations',
          text: 'Mates, forks, pins, skewers, hanging pieces, open files, the 7th rank, passed pawns and ignored threats are detected on the board and explained in English or Greek, next to the best line.',
        },
        {
          tag: 'Summary & Game Story',
          title: 'Accuracy, ACPL & quality badges',
          text: 'Per-phase accuracy (opening, middlegame, endgame), average centipawn loss, clickable move-class counters and board badges from !! to ??, including the teal □ only-move badge.',
        },
        {
          tag: 'Train & Spar',
          title: 'Practise mistakes, then play bots',
          text: 'Go back over your errors with one click, then test yourself against 10 human-like bots from about 800 to full engine strength, or optional Maia networks that play like 1100 to 1900 rated humans.',
        },
      ],
      compareEyebrow: 'Why review offline',
      compareTitle: 'Online game review services vs. Ruru Chess',
      compareCols: ['Feature', 'Typical online game review', 'Ruru Chess (Free)'],
      compareRows: [
        ['Number of full reviews', 'Often limited on free plans', 'Unlimited, on your own computer'],
        ['Explanations', 'Vary by service and plan', 'Ruru Coach, checked on the board, no AI language model'],
        ['Where your games are analyzed', 'Online, usually with an account', 'Locally, and they stay on your computer'],
        ['Over-the-board games', 'Usually imported one by one', 'Paste PGN or open any local database'],
        ['Practise your mistakes', 'Varies by service', 'One click, from your own games'],
        ['Cost', 'Often a subscription for full features', 'Free and open source (GPL / AGPL)'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Free chess game review FAQ',
      faq: [
        [
          'Is this a free alternative to Chess.com Game Review?',
          'It is an independent, free and offline alternative. Ruru Chess is not affiliated with Chess.com. You can review games from Chess.com, Lichess or over-the-board play as often as you like, with no subscription and no daily limit.',
        ],
        [
          'Does Ruru Coach use AI or a language model?',
          'No. Ruru Coach is deterministic: it uses Stockfish evaluations plus rules that check each tactic or idea on the real board before mentioning it. There is no AI language model involved, so it does not hallucinate moves or invent tactics.',
        ],
        [
          'What do accuracy and ACPL mean?',
          'Accuracy is a score from 0 to 100 for how close your moves were to the engine’s choices. ACPL (average centipawn loss) is how much evaluation you gave away per move, on average. Ruru shows both for each side and each phase of the game.',
        ],
        [
          'What does the □ badge mean?',
          'The teal □ badge marks an only move: the single move that holds the position, where every alternative would lose significant value.',
        ],
        [
          'Do I need an internet connection or an account?',
          'No. The review, the Coach, the Game Story and mistake practice all run locally. Internet is only needed to download Stockfish the first time or to sync your Lichess and Chess.com games.',
        ],
        [
          'Can I go over the review with a friend or coach?',
          'Yes. Open the game in a <a href="../live-chess-analysis/">Shared Live Analysis</a> room and step through the key moments together, with voice and the host’s engine lines.',
        ],
        [
          'Can I also analyze freely with two engines?',
          'Yes. Outside the review you can run Stockfish, Lc0 and Maia side by side with multi-PV arrows. See the <a href="../stockfish-gui-windows/">offline analysis and Stockfish GUI guide</a>.',
        ],
      ],
      ctaTitle: 'Turn every game you play into a lesson, for free.',
      ctaLead: 'Unlimited offline game reviews with Stockfish and Ruru Coach on Windows, macOS and Linux, plus databases, bots and live shared study.',
    },
    el: {
      navLabel: 'Δωρεάν Ανάλυση Παρτίδας & Coach',
      title: 'Δωρεάν Offline Ανάλυση Παρτίδας Σκακιού με Προπονητή, Χωρίς Συνδρομή | Ruru Chess',
      description:
        'Ανάλυσε τις παρτίδες σου δωρεάν και offline με Stockfish και τον τοπικό Ruru Coach: παράλληλη ανάλυση δύο περασμάτων, ακρίβεια και ACPL, Ιστορία της παρτίδας, σήμα μόνης κίνησης και «Εξάσκηση στα λάθη μου». Χωρίς συνδρομή, σε Windows, macOS και Linux.',
      keywords:
        'δωρεάν ανάλυση παρτίδας σκακιού, ανάλυση παρτίδας offline, game review σκάκι χωρίς συνδρομή, εναλλακτική του Chess.com Game Review, εφαρμογή προπονητή σκακιού, ακρίβεια ACPL σκάκι, ανάλυση Stockfish δωρεάν',
      eyebrow: 'Πλήρης Ανάλυση · Ruru Coach · 100% Τοπικά',
      h1: 'Δωρεάν offline ανάλυση παρτίδας, με προπονητή που εξηγεί κάθε κρίσιμη κίνηση.',
      lead: 'Πάρε πλήρη ανάλυση για κάθε παρτίδα που έπαιξες, online ή σε τουρνουά, χωρίς συνδρομή και χωρίς να ανεβάσεις τίποτα. Το <strong>Ruru Chess</strong> τρέχει παράλληλη ανάλυση Stockfish δύο περασμάτων στον υπολογιστή σου και ο τοπικός <strong>Ruru Coach</strong> εξηγεί τις κρίσιμες στιγμές με απλά λόγια, με κάθε ισχυρισμό ελεγμένο πάνω στη σκακιέρα. Ακρίβεια, ACPL, «Ιστορία της παρτίδας» και «Εξάσκηση στα λάθη μου» περιλαμβάνονται, δωρεάν σε Windows, macOS και Linux.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Εγκαταστάτης Windows · {setupMB} MB · Απεριόριστες αναλύσεις',
      imgAlt: 'Πλήρης ανάλυση παρτίδας στο Ruru Chess με γράφημα αξιολόγησης και σημάδια στις κινήσεις',
      stepsEyebrow: 'Από την παρτίδα στο μάθημα',
      stepsTitle: 'Ανάλυσε μια παρτίδα σκακιού offline σε 4 βήματα',
      steps: [
        [
          'Άνοιξε ή συγχρόνισε την παρτίδα σου',
          'Επικόλλησε PGN, άνοιξε παρτίδα από οποιαδήποτε βάση ή συγχρόνισε τις παρτίδες σου από Lichess και Chess.com στις «Οι παρτίδες μου» με ένα κλικ.',
        ],
        [
          'Τρέξε την Πλήρη Ανάλυση',
          'Διάλεξε Γρήγορη, Ισορροπημένη ή Βαθιά. Παράλληλες διεργασίες Stockfish ελέγχουν κάθε κίνηση και ένα δεύτερο, βαθύτερο πέρασμα ξαναβλέπει τις κρίσιμες στιγμές, έως 4 φορές πιο γρήγορα από μία μηχανή.',
        ],
        [
          'Διάβασε τον Coach και την Ιστορία της παρτίδας',
          'Ο Ruru Coach εξηγεί κάθε κρίσιμη κίνηση (πιρούνια, καρφώματα, κρεμασμένα κομμάτια, απειλές που αγνοήθηκαν κ.ά.) και η «Ιστορία της παρτίδας» συνοψίζει ανατροπές, χαμένα πλεονεκτήματα και το πιο ακριβό λάθος.',
        ],
        [
          'Εξασκήσου στα δικά σου λάθη',
          'Με ένα κλικ στην «Εξάσκηση στα λάθη μου» γυρνάς στις θέσεις όπου έκανες λάθος, για να βρεις μόνος σου την καλύτερη κίνηση.',
        ],
      ],
      featuresEyebrow: 'Τι δείχνει η ανάλυση',
      featuresTitle: 'Καθαρές εξηγήσεις, όχι μόνο αριθμοί',
      featuresLead:
        'Ο Ruru Coach είναι ντετερμινιστικός: κάθε εξήγηση βγαίνει από κανόνες που ελέγχονται στην πραγματική σκακιέρα, χωρίς γλωσσικό μοντέλο τεχνητής νοημοσύνης, οπότε δεν επινοεί ποτέ κινήσεις ή τακτικά.',
      cards: [
        {
          tag: 'Παράλληλη Μηχανή 2 Περασμάτων',
          title: 'Έως 4× πιο γρήγορη πλήρης ανάλυση',
          text: 'Πολλές διεργασίες Stockfish αναλύουν την παρτίδα παράλληλα και ένα δεύτερο, βαθύτερο πέρασμα εστιάζει στις κρίσιμες στιγμές. Διάλεξε Γρήγορη, Ισορροπημένη ή Βαθιά, ανάλυσε τη μία πλευρά ή και τις δύο και σταμάτα όποτε θες.',
        },
        {
          tag: 'Ruru Coach',
          title: 'Εξηγήσεις ελεγμένες στη σκακιέρα',
          text: 'Ματ, πιρούνια, καρφώματα, σουβλάκια, κρεμασμένα κομμάτια, ανοιχτές στήλες, 7η γραμμή, περαστά πιόνια και απειλές που αγνοήθηκαν εντοπίζονται στη σκακιέρα και εξηγούνται στα ελληνικά ή στα αγγλικά, δίπλα στην καλύτερη γραμμή.',
        },
        {
          tag: 'Σύνοψη & Ιστορία Παρτίδας',
          title: 'Ακρίβεια, ACPL & σήματα ποιότητας',
          text: 'Ακρίβεια ανά φάση (άνοιγμα, μέσο, φινάλε), μέση απώλεια centipawn, μετρητές κατηγοριών κινήσεων με κλικ και σήματα στη σκακιέρα από !! ως ??, μαζί με το τιρκουάζ □ της μόνης κίνησης.',
        },
        {
          tag: 'Εξάσκηση & Bots',
          title: 'Εξάσκηση στα λάθη, μετά παιχνίδι με bots',
          text: 'Ξαναδές τα λάθη σου με ένα κλικ και μετά δοκιμάσου απέναντι σε 10 bots ανθρώπινου στιλ, από περίπου 800 ως την πλήρη δύναμη της μηχανής, ή στα προαιρετικά δίκτυα Maia που παίζουν σαν παίκτες 1100 έως 1900.',
        },
      ],
      compareEyebrow: 'Γιατί ανάλυση offline',
      compareTitle: 'Online υπηρεσίες ανάλυσης vs. Ruru Chess',
      compareCols: ['Δυνατότητα', 'Συνήθης online ανάλυση', 'Ruru Chess (Δωρεάν)'],
      compareRows: [
        ['Πλήθος πλήρων αναλύσεων', 'Συχνά περιορισμένο στα δωρεάν πακέτα', 'Απεριόριστο, στον υπολογιστή σου'],
        ['Εξηγήσεις', 'Διαφέρουν ανά υπηρεσία και πακέτο', 'Ruru Coach, ελεγμένος στη σκακιέρα, χωρίς γλωσσικό μοντέλο'],
        ['Πού αναλύονται οι παρτίδες σου', 'Online, συνήθως με λογαριασμό', 'Τοπικά, και μένουν στον υπολογιστή σου'],
        ['Παρτίδες τουρνουά (OTB)', 'Συνήθως εισαγωγή μία προς μία', 'Επικόλληση PGN ή οποιαδήποτε τοπική βάση'],
        ['Εξάσκηση στα λάθη σου', 'Διαφέρει ανά υπηρεσία', 'Με ένα κλικ, από τις δικές σου παρτίδες'],
        ['Κόστος', 'Συχνά συνδρομή για όλες τις λειτουργίες', 'Δωρεάν και ανοιχτός κώδικας (GPL / AGPL)'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για τη δωρεάν ανάλυση παρτίδας',
      faq: [
        [
          'Είναι δωρεάν εναλλακτική του Game Review του Chess.com;',
          'Είναι ανεξάρτητη, δωρεάν και offline εναλλακτική. Το Ruru Chess δεν σχετίζεται με το Chess.com. Μπορείς να αναλύεις παρτίδες από Chess.com, Lichess ή τουρνουά όσες φορές θες, χωρίς συνδρομή και χωρίς ημερήσιο όριο.',
        ],
        [
          'Χρησιμοποιεί ο Ruru Coach τεχνητή νοημοσύνη ή γλωσσικό μοντέλο;',
          'Όχι. Ο Ruru Coach είναι ντετερμινιστικός: χρησιμοποιεί τις αξιολογήσεις του Stockfish και κανόνες που ελέγχουν κάθε τακτικό ή ιδέα πάνω στην πραγματική σκακιέρα πριν την αναφέρουν. Δεν υπάρχει γλωσσικό μοντέλο, οπότε δεν «φαντάζεται» κινήσεις ούτε επινοεί τακτικά.',
        ],
        [
          'Τι σημαίνουν ακρίβεια και ACPL;',
          'Η ακρίβεια είναι βαθμός από 0 έως 100 για το πόσο κοντά ήταν οι κινήσεις σου στις επιλογές της μηχανής. Το ACPL (μέση απώλεια centipawn) δείχνει πόση αξιολόγηση έδωσες κατά μέσο όρο ανά κίνηση. Το Ruru τα δείχνει για κάθε πλευρά και κάθε φάση της παρτίδας.',
        ],
        [
          'Τι σημαίνει το σήμα □;',
          'Το τιρκουάζ □ σημειώνει τη μόνη κίνηση: τη μοναδική κίνηση που κρατά τη θέση, ενώ κάθε άλλη επιλογή χάνει σημαντικά.',
        ],
        [
          'Χρειάζομαι internet ή λογαριασμό;',
          'Όχι. Η ανάλυση, ο Coach, η Ιστορία της παρτίδας και η εξάσκηση στα λάθη τρέχουν τοπικά. Internet χρειάζεται μόνο για την πρώτη λήψη του Stockfish ή για συγχρονισμό των παρτίδων σου από Lichess και Chess.com.',
        ],
        [
          'Μπορώ να δω την ανάλυση μαζί με φίλο ή προπονητή;',
          'Ναι. Άνοιξε την παρτίδα σε δωμάτιο <a href="../live-chess-analysis/">Κοινής Ζωντανής Ανάλυσης</a> και περάστε μαζί τις κρίσιμες στιγμές, με φωνή και τις γραμμές μηχανής του οικοδεσπότη.',
        ],
        [
          'Μπορώ να αναλύσω ελεύθερα και με δύο μηχανές;',
          'Ναι. Εκτός από την Πλήρη Ανάλυση μπορείς να τρέξεις Stockfish, Lc0 και Maia ταυτόχρονα με βέλη πολλών γραμμών. Δες τον οδηγό <a href="../stockfish-gui-windows/">Offline ανάλυση και Stockfish GUI</a>.',
        ],
      ],
      ctaTitle: 'Κάνε κάθε παρτίδα που παίζεις μάθημα, δωρεάν.',
      ctaLead: 'Απεριόριστη offline ανάλυση παρτίδων με Stockfish και Ruru Coach σε Windows, macOS και Linux, μαζί με βάσεις, bots και κοινή ζωντανή μελέτη.',
    },
  },

  {
    slug: 'otb-chess-tournaments',
    img: 'otb',
    homeSection: 'study',
    demoUrl: 'https://youtu.be/kjeWCzy4kdY',
    en: {
      navLabel: 'OTB Chess Tournament Finder',
      title: 'OTB Chess Tournament Finder (Europe): Entry Fees, Offers & Calendar | Ruru Chess',
      description:
        'Find over-the-board chess tournaments, starting with Europe. See your personal entry fee with early-bird deadlines, “Offers for me” (free stay, hotel discounts, women’s prizes), 79 currencies, .ics export and Chess-Results .xlsx scouting. Free.',
      keywords:
        'OTB chess tournaments, chess tournament finder Europe, FIDE rated chess tournaments, chess tournament entry fee calculator, chess tournament calendar ics, Chess-Results starting list scouting, open chess tournaments',
      eyebrow: 'OTB Tournaments · Live Catalog · Europe First',
      h1: 'Find your next over-the-board chess tournament, with your real entry fee.',
      lead: '<strong>Ruru Chess</strong> brings a live catalog of OTB chess tournaments, currently focused on Europe, into the same app as your games. Set your Elo, title, age and gender once in a local-only profile, and every tournament shows <strong>your</strong> entry fee with early-bird deadlines, the sections and prizes that fit you, and an “Offers for me” filter. Free on Windows, macOS and Linux.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows installer · {setupMB} MB · No account needed',
      imgAlt: 'OTB Tournaments tab in Ruru Chess showing live events, personal entry fee for a WIM 2250 profile, early-bird deadlines, currency conversion and section breakdown',
      stepsEyebrow: 'From search to round one',
      stepsTitle: 'Plan your next OTB tournament in 4 steps',
      steps: [
        [
          'Set your local profile',
          'Enter your Elo, FIDE title, age and gender. They stay only on your computer and are used to calculate your personal entry fee and the prizes that match you.',
        ],
        [
          'Filter the live catalog',
          'Search by country or region, month or dates, time control, FIDE rating, maximum entry fee, prizes, norms or short events, with prices converted into any of 79 currencies.',
        ],
        [
          'Check offers and save dates',
          'Use “Offers for me” for free entry, free stay or hotel discounts, bookmark favourites, and export an .ics calendar file with a reminder before the registration deadline.',
        ],
        [
          'Scout the field and prepare',
          'Load the Chess-Results starting list (.xlsx) to see the ratings and titles in the field, then open any player in Opponent Prep with one click.',
        ],
      ],
      featuresEyebrow: 'Made for travelling players',
      featuresTitle: 'Every tournament, priced for you',
      featuresLead:
        'Brochures list many fees and discounts. Ruru turns them into one clear card per tournament and works out which ones apply to you. Always confirm the details in the official brochure before you register or book travel.',
      cards: [
        {
          tag: 'Personal Entry Fee',
          title: 'Your fee, with early-bird deadlines',
          text: 'Each card calculates the fee that applies to you from your rating, title, age and gender, including early-bird prices and their deadlines, and shows the sections and prizes you can actually compete for.',
        },
        {
          tag: 'Offers for Me',
          title: 'Free stay, hotel discounts, women’s prizes',
          text: 'Filter and sort by the offers that fit your profile: free entry, free accommodation (with a note when places are limited), hotel discounts and women’s prizes.',
        },
        {
          tag: '79 Currencies & Calendar',
          title: 'Prices in your currency, dates in your calendar',
          text: 'Convert entry fees and prizes into any of 79 currencies, bookmark tournaments, and export .ics calendar files with deadline reminders. The brochure, a map and Chess-Results are one click away.',
        },
        {
          tag: 'Local Scouting',
          title: 'Chess-Results .xlsx, read on your computer',
          text: 'Load a starting list (.xlsx) to see the Elo spread, titles and averages of the field. One click on a player opens <a href="../chess-opponent-preparation/">Opponent Prep</a>. The file is never uploaded.',
        },
      ],
      compareEyebrow: 'Why use Ruru',
      compareTitle: 'Searching tournament sites by hand vs. Ruru OTB Tournaments',
      compareCols: ['Task', 'Browsing sites and brochures', 'Ruru Chess (Free)'],
      compareRows: [
        ['Find tournaments across countries', 'Many federation sites and calendars', 'One live catalog with filters, focused on Europe'],
        ['Work out your entry fee', 'Read each brochure’s fee table', 'Calculated from your local profile'],
        ['Spot free stay or hotel offers', 'Easy to miss in long brochures', '“Offers for me” filter and sort'],
        ['Compare prices from abroad', 'Convert currencies yourself', '79 currencies built in'],
        ['Prepare for the field', 'Look up players one by one', 'Chess-Results .xlsx scouting, one click to prep'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'OTB chess tournament finder FAQ',
      faq: [
        [
          'Which countries does the tournament catalog cover?',
          'The live catalog currently focuses on Europe, with some events elsewhere, and is refreshed regularly. You can filter by country or by region.',
        ],
        [
          'Is my profile (Elo, age, gender) sent anywhere?',
          'No. Your profile is stored only on your computer and is used locally to calculate fees, sections and offers. It is never uploaded.',
        ],
        [
          'Can I rely on the entry fees and offers shown?',
          'Use them as a fast guide, not as the final word. Fees, discounts, deadlines and accommodation offers are read from tournament brochures and can change or contain mistakes. Always check the official brochure and the organizer before you register or book travel.',
        ],
        [
          'How does Chess-Results scouting work?',
          'Download the starting list from Chess-Results as .xlsx and load it in Ruru. You get instant field statistics (ratings, titles, averages), and one click on a player opens their dossier in <a href="../chess-opponent-preparation/">Opponent Preparation</a>. Everything happens locally.',
        ],
        [
          'Can I add tournaments to my calendar?',
          'Yes. Export any tournament as an .ics file with a reminder before the registration deadline, and open it in Google Calendar, Apple Calendar, Outlook or any other calendar app.',
        ],
        [
          'Is the tournament finder free?',
          'Yes. Like the rest of Ruru Chess, it is free and open source, with no account and no subscription, on Windows, macOS and Linux.',
        ],
      ],
      ctaTitle: 'Find your next tournament and arrive prepared.',
      ctaLead: 'Free OTB tournament finder with personal entry fees, offers, 79 currencies and Chess-Results scouting, on Windows, macOS and Linux.',
    },
    el: {
      navLabel: 'Εύρεση Τουρνουά Σκακιού OTB',
      title: 'Τουρνουά Σκακιού OTB (Ευρώπη): Παράβολα, Προσφορές & Ημερολόγιο | Ruru Chess',
      description:
        'Βρες τουρνουά σκακιού OTB, ξεκινώντας από την Ευρώπη. Δες το δικό σου παράβολο με early-bird προθεσμίες, «Προσφορές για μένα» (δωρεάν διαμονή, εκπτώσεις ξενοδοχείου, έπαθλα γυναικών), 79 νομίσματα, εξαγωγή .ics και scouting από Chess-Results (.xlsx). Δωρεάν.',
      keywords:
        'τουρνουά σκακιού OTB, τουρνουά σκακιού Ευρώπη, τουρνουά σκακιού FIDE rated, παράβολο τουρνουά σκακιού, ημερολόγιο τουρνουά σκακιού ics, λίστα εκκίνησης Chess-Results, ανοιχτά τουρνουά σκακιού',
      eyebrow: 'OTB Τουρνουά · Ζωντανός Κατάλογος · Πρώτα η Ευρώπη',
      h1: 'Βρες το επόμενο τουρνουά σκακιού OTB, με το πραγματικό σου παράβολο.',
      lead: 'Το <strong>Ruru Chess</strong> φέρνει έναν ζωντανό κατάλογο τουρνουά σκακιού OTB, προς το παρόν κυρίως στην Ευρώπη, στην ίδια εφαρμογή με τις παρτίδες σου. Βάλε μία φορά Elo, τίτλο, ηλικία και φύλο σε ένα προφίλ που μένει μόνο στον υπολογιστή σου, και κάθε τουρνουά δείχνει το <strong>δικό σου</strong> παράβολο με early-bird προθεσμίες, τα τμήματα και τα έπαθλα που σου ταιριάζουν και φίλτρο «Προσφορές για μένα». Δωρεάν σε Windows, macOS και Linux.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Εγκαταστάτης Windows · {setupMB} MB · Χωρίς λογαριασμό',
      imgAlt: 'Καρτέλα Τουρνουά OTB στο Ruru Chess με ζωντανό κατάλογο, προσωπικό παράβολο για προφίλ WIM 2250, early-bird προθεσμίες, μετατροπή νομισμάτων και ομίλους',
      stepsEyebrow: 'Από την αναζήτηση στον πρώτο γύρο',
      stepsTitle: 'Οργάνωσε το επόμενο τουρνουά OTB σε 4 βήματα',
      steps: [
        [
          'Φτιάξε το τοπικό σου προφίλ',
          'Βάλε Elo, τίτλο FIDE, ηλικία και φύλο. Μένουν μόνο στον υπολογιστή σου και χρησιμοποιούνται για να υπολογιστεί το παράβολό σου και τα έπαθλα που σου ταιριάζουν.',
        ],
        [
          'Φιλτράρισε τον ζωντανό κατάλογο',
          'Αναζήτηση ανά χώρα ή ήπειρο, μήνα ή ημερομηνίες, ρυθμό χρόνου, FIDE rated, μέγιστο παράβολο, έπαθλα, νόρμες ή σύντομα τουρνουά, με τιμές σε οποιοδήποτε από 79 νομίσματα.',
        ],
        [
          'Δες προσφορές και κράτα ημερομηνίες',
          'Με τις «Προσφορές για μένα» βρίσκεις δωρεάν συμμετοχή, δωρεάν διαμονή ή εκπτώσεις ξενοδοχείου, κρατάς αγαπημένα και εξάγεις αρχείο ημερολογίου .ics με υπενθύμιση πριν από την προθεσμία εγγραφής.',
        ],
        [
          'Δες τους αντιπάλους και προετοιμάσου',
          'Φόρτωσε τη λίστα εκκίνησης από το Chess-Results (.xlsx) για να δεις Elo και τίτλους των συμμετεχόντων, και άνοιξε οποιονδήποτε παίκτη στην Προετοιμασία με ένα κλικ.',
        ],
      ],
      featuresEyebrow: 'Για σκακιστές που ταξιδεύουν',
      featuresTitle: 'Κάθε τουρνουά, με τιμή για σένα',
      featuresLead:
        'Οι προκηρύξεις γράφουν πολλά παράβολα και εκπτώσεις. Το Ruru τα μαζεύει σε μια καθαρή κάρτα ανά τουρνουά και βρίσκει ποια ισχύουν για σένα. Έλεγχε πάντα τις λεπτομέρειες στην επίσημη προκήρυξη πριν κάνεις εγγραφή ή κλείσεις ταξίδι.',
      cards: [
        {
          tag: 'Παράβολο για Μένα',
          title: 'Το δικό σου παράβολο, με early-bird προθεσμίες',
          text: 'Κάθε κάρτα υπολογίζει το παράβολο που ισχύει για σένα από το Elo, τον τίτλο, την ηλικία και το φύλο σου, μαζί με τιμές early-bird και τις προθεσμίες τους, και δείχνει τα τμήματα και τα έπαθλα που πραγματικά σε αφορούν.',
        },
        {
          tag: 'Προσφορές για Μένα',
          title: 'Δωρεάν διαμονή, εκπτώσεις ξενοδοχείου, έπαθλα γυναικών',
          text: 'Φιλτράρισε και ταξινόμησε με τις προσφορές που ταιριάζουν στο προφίλ σου: δωρεάν συμμετοχή, δωρεάν διαμονή (με σημείωση όταν οι θέσεις είναι περιορισμένες), εκπτώσεις ξενοδοχείου και έπαθλα γυναικών.',
        },
        {
          tag: '79 Νομίσματα & Ημερολόγιο',
          title: 'Τιμές στο νόμισμά σου, ημερομηνίες στο ημερολόγιό σου',
          text: 'Μετάτρεψε παράβολα και έπαθλα σε οποιοδήποτε από 79 νομίσματα, κράτα αγαπημένα τουρνουά και εξήγαγε αρχεία .ics με υπενθύμιση προθεσμίας. Η προκήρυξη, ο χάρτης και το Chess-Results είναι ένα κλικ μακριά.',
        },
        {
          tag: 'Τοπικό Scouting',
          title: 'Chess-Results .xlsx, στον υπολογιστή σου',
          text: 'Φόρτωσε μια λίστα εκκίνησης (.xlsx) για να δεις κατανομή Elo, τίτλους και μέσους όρους. Ένα κλικ σε παίκτη ανοίγει την <a href="../chess-opponent-preparation/">Προετοιμασία Αντιπάλου</a>. Το αρχείο δεν ανεβαίνει ποτέ.',
        },
      ],
      compareEyebrow: 'Γιατί Ruru',
      compareTitle: 'Αναζήτηση με το χέρι vs. OTB Τουρνουά στο Ruru',
      compareCols: ['Εργασία', 'Sites και προκηρύξεις με το χέρι', 'Ruru Chess (Δωρεάν)'],
      compareRows: [
        ['Τουρνουά σε πολλές χώρες', 'Πολλά sites ομοσπονδιών και ημερολόγια', 'Ένας ζωντανός κατάλογος με φίλτρα, κυρίως Ευρώπη'],
        ['Υπολογισμός παραβόλου', 'Ανάγνωση κάθε πίνακα τιμών', 'Υπολογίζεται από το τοπικό σου προφίλ'],
        ['Δωρεάν διαμονή ή εκπτώσεις', 'Χάνονται εύκολα σε μεγάλες προκηρύξεις', 'Φίλτρο και ταξινόμηση «Προσφορές για μένα»'],
        ['Σύγκριση τιμών από το εξωτερικό', 'Μετατροπή νομισμάτων μόνος σου', '79 νομίσματα ενσωματωμένα'],
        ['Προετοιμασία για τους αντιπάλους', 'Αναζήτηση παικτών έναν προς έναν', 'Scouting από Chess-Results .xlsx, ένα κλικ ως την προετοιμασία'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για την εύρεση τουρνουά OTB',
      faq: [
        [
          'Ποιες χώρες καλύπτει ο κατάλογος τουρνουά;',
          'Ο ζωντανός κατάλογος εστιάζει προς το παρόν στην Ευρώπη, με κάποια τουρνουά και εκτός Ευρώπης, και ανανεώνεται τακτικά. Μπορείς να φιλτράρεις ανά χώρα ή ήπειρο.',
        ],
        [
          'Στέλνεται κάπου το προφίλ μου (Elo, ηλικία, φύλο);',
          'Όχι. Το προφίλ σου μένει μόνο στον υπολογιστή σου και χρησιμοποιείται τοπικά για τον υπολογισμό παραβόλων, τμημάτων και προσφορών. Δεν ανεβαίνει ποτέ.',
        ],
        [
          'Μπορώ να βασιστώ στα παράβολα και τις προσφορές που βλέπω;',
          'Χρησιμοποίησέ τα ως γρήγορο οδηγό, όχι ως την τελική λέξη. Παράβολα, εκπτώσεις, προθεσμίες και προσφορές διαμονής διαβάζονται από τις προκηρύξεις και μπορεί να αλλάξουν ή να έχουν λάθη. Έλεγχε πάντα την επίσημη προκήρυξη και τον διοργανωτή πριν κάνεις εγγραφή ή κλείσεις ταξίδι.',
        ],
        [
          'Πώς δουλεύει το scouting από το Chess-Results;',
          'Κατέβασε τη λίστα εκκίνησης από το Chess-Results ως .xlsx και φόρτωσέ τη στο Ruru. Βλέπεις αμέσως στατιστικά (Elo, τίτλους, μέσους όρους) και ένα κλικ σε παίκτη ανοίγει τον φάκελό του στην <a href="../chess-opponent-preparation/">Προετοιμασία Αντιπάλου</a>. Όλα γίνονται τοπικά.',
        ],
        [
          'Μπορώ να βάλω τα τουρνουά στο ημερολόγιό μου;',
          'Ναι. Εξήγαγε οποιοδήποτε τουρνουά ως αρχείο .ics με υπενθύμιση πριν από την προθεσμία εγγραφής και άνοιξέ το στο Google Calendar, στο Apple Calendar, στο Outlook ή σε όποια άλλη εφαρμογή ημερολογίου χρησιμοποιείς.',
        ],
        [
          'Είναι δωρεάν η εύρεση τουρνουά;',
          'Ναι. Όπως όλο το Ruru Chess, είναι δωρεάν και ανοιχτού κώδικα, χωρίς λογαριασμό και χωρίς συνδρομή, σε Windows, macOS και Linux.',
        ],
      ],
      ctaTitle: 'Βρες το επόμενο τουρνουά και φτάσε στον πρώτο γύρο με προετοιμασία.',
      ctaLead: 'Δωρεάν εύρεση τουρνουά OTB με προσωπικό παράβολο, προσφορές, 79 νομίσματα και scouting από Chess-Results, σε Windows, macOS και Linux.',
    },
  },

  {
    slug: 'best-free-chess-database-comparison',
    img: 'analysis',
    homeSection: 'analysis',
    ctaDownloads: true,
    en: {
      navLabel: 'Ruru vs En Croissant vs Scid vs ChessX',
      title: 'Best Free Chess Databases Compared (2026): Ruru Chess vs En Croissant vs Scid vs ChessX',
      description:
        'An honest side-by-side comparison of free, open-source chess databases for Windows, macOS and Linux: Ruru Chess, En Croissant, Scid vs. PC and ChessX. Formats (.cbh, .cbv, .si4, PGN), engines, books, game review and live study.',
      keywords:
        'best free chess database, open source chess database comparison, Ruru Chess vs En Croissant, Ruru Chess vs Scid, En Croissant vs Scid vs PC, ChessX alternative, free ChessBase alternative Windows Mac Linux',
      eyebrow: 'Honest Comparison · Windows, macOS & Linux',
      h1: 'Free open-source chess databases compared: Ruru Chess, En Croissant, Scid &amp; ChessX.',
      lead: 'Looking for the best free desktop chess database in 2026? <strong>Ruru Chess</strong>, <strong>En Croissant</strong>, <strong>Scid vs. PC</strong> and <strong>ChessX</strong> are all free, open-source and run on Windows, macOS and Linux, but each one shines at something different. Here is a fair, feature-by-feature comparison so you can pick the right tool (or combine them with standard PGN).',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows, macOS & Linux · GPL / AGPL',
      imgAlt: 'Ruru Chess desktop workspace with multi-line Stockfish analysis, evaluation bar, board arrows and figurine notation',
      stepsEyebrow: 'Overview',
      stepsTitle: 'How the four free desktop chess databases differ',
      steps: [
        [
          'Ruru Chess: all-in-one local study workspace',
          'Reads .cbh, .cbv, .si4 and PGN (even inside .7z/.zip), adds live shared analysis in any browser with voice/camera/video, PDF & EPUB chess books with Global Screen Snip, offline Game Review Coach and OTB tournaments.',
        ],
        [
          'Scid vs. PC: traditional .si4 database',
          'Focused on native read/write .si4 databases, search filters and FICS play, using a classic Tk interface without built-in browser study rooms, PDF/EPUB tools or OTB tournament catalogs.',
        ],
        [
          'En Croissant: solo repertoire and SQLite GUI',
          'Focused on solo study with SQLite databases, Lichess/Chess.com sync, repertoire drilling and game reports, without .cbh/.cbv reading, live WebRTC study rooms, PDF/EPUB books or OTB scouting.',
        ],
        [
          'ChessX: minimal PGN viewer and editor',
          'A straightforward Qt viewer for opening PGN files, browsing an opening tree and running basic UCI engine checks, without .cbh/.cbv support, book tools or collaborative analysis.',
        ],
      ],
      featuresEyebrow: 'Side-by-side summary',
      featuresTitle: 'Four free open-source tools, different scopes',
      featuresLead:
        'All four are free open-source desktop tools that export standard PGN, so your games always stay portable. Ruru Chess is an independent project and is not affiliated with En Croissant, Scid vs. PC, ChessX or ChessBase GmbH.',
      cards: [
        {
          tag: 'Ruru Chess 4.1',
          title: 'Full local database plus live study, books, Screen Snip, Coach & OTB',
          text: 'Combines local SQLite databases and read-only <a href="../open-cbh-cbv-files/">.cbh, .cbv and .si4</a> support with <a href="../live-chess-analysis/">live shared analysis</a> (voice, camera, synced video), <a href="../pdf-chess-book-to-pgn/">PDF &amp; EPUB books</a>, <a href="../chess-screen-scanner-fen-pgn/">Global Screen Snip</a>, <a href="../free-chess-game-review/">offline Ruru Coach</a> and <a href="../otb-chess-tournaments/">OTB tournament scouting</a>.',
        },
        {
          tag: 'Scid vs. PC',
          title: 'Traditional Tk interface for native .si4 databases',
          text: 'Focuses on native .si4 read/write collections, search filters and FICS play with a small memory footprint. Does not include built-in live browser study rooms, PDF/EPUB book tools, Screen Snip or OTB tournament catalogs.',
        },
        {
          tag: 'En Croissant',
          title: 'Rust/Tauri interface for solo games & repertoires',
          text: 'Focuses on solo study with SQLite databases, engine downloads, repertoire drills and game reports. Does not include .cbh/.cbv reading, live shared WebRTC rooms, PDF/EPUB book conversion or OTB scouting.',
        },
        {
          tag: 'ChessX',
          title: 'Basic cross-platform PGN viewer',
          text: 'A classic Qt interface for opening PGN collections, annotating games and running basic Stockfish lines. Narrower in scope and does not open ChessBase .cbh/.cbv archives or run live study sessions.',
        },
      ],
      compareEyebrow: 'Feature Matrix',
      compareTitle: 'Ruru Chess, En Croissant, Scid vs. PC & ChessX',
      compareCols: ['Feature', 'Scid vs. PC', 'En Croissant', 'ChessX', 'Ruru Chess 4.1'],
      compareRows: [
        ['Platforms', 'Windows, macOS, Linux', 'Windows, macOS, Linux', 'Windows, macOS, Linux', 'Windows, macOS (ARM/Intel), Linux (.AppImage/.deb)'],
        ['Price & License', 'Free (GPL-2.0)', 'Free (GPL-3.0)', 'Free (GPL-2.0)', 'Free (GPL-3.0 / AGPL-3.0), zero telemetry'],
        ['Database Formats', 'Native .si4 (read/write), PGN', 'SQLite (.db3), PGN', 'PGN', 'Local SQLite + read-only .pgn, .cbh, .cbv, .si4 (.7z/.zip) + PGN export'],
        ['UCI Engines & Tablebases', 'Stockfish, UCI, Syzygy', 'Stockfish, Lc0, UCI', 'Stockfish, UCI', 'Stockfish, Lc0, Maia, 2nd engine, 7-piece Syzygy'],
        ['Live Shared Analysis (Browser, Voice & Video)', 'Not built in', 'Not built in', 'Not built in', 'Built in (no guest account, arrows, WebRTC voice/camera, synced video)'],
        ['PDF/EPUB Books & Global Screen Snip', 'Not built in', 'Not built in', 'Not built in', 'Side-by-side PDF & DRM-free EPUB, Book to DB, local OCR/Scan Packs (Win/Mac/Linux) & multi-page Screen Snip'],
        ['Offline Full Game Review & Coach', 'Engine annotation & blunder check', 'Game report & accuracy graph', 'Engine game analysis', 'Two-pass parallel Stockfish, board-verified non-LLM Coach, Game Story, mistake practice'],
        ['OTB Tournaments & Chess-Results .xlsx', 'Not built in', 'Not built in', 'Not built in', 'Live catalog (mostly Europe), personal fees/offers, 79 currencies, .ics & local .xlsx scouting'],
        ['Opponent Prep, Training & Bots', 'Tactics, tree stats, play vs engine', 'Repertoire SRS, puzzles, Lichess/Chess.com sync', 'Opening tree, basic training', 'FIDE + Lichess/Chess.com Prep, Glicko-2 tactics, 86 lessons, 10 bots + Maia, Watch Live'],
      ],
      faqEyebrow: 'Frequently Asked Questions',
      faqTitle: 'Choosing between Ruru Chess, En Croissant, Scid and ChessX',
      faq: [
        [
          'How does Ruru Chess compare to En Croissant?',
          'Both are free, open-source, cross-platform desktop apps with modern interfaces, local SQLite databases, Stockfish analysis and Lichess/Chess.com integration. Ruru Chess additionally opens ChessBase (.cbh, .cbv) and Scid (.si4) files directly, includes live browser-based shared analysis with voice, camera and synced video, studies and imports PDF and DRM-free EPUB chess books locally, offers a deterministic board-verified Game Review Coach with "Practise my mistakes", and includes an OTB tournament finder with Chess-Results .xlsx scouting.',
        ],
        [
          'How does Ruru Chess compare to Scid vs. PC?',
          'Scid vs. PC focuses on native read/write editing of .si4 files inside a traditional Tk interface. Ruru Chess reads .si4 files alongside .cbh, .cbv and PGN in a modern UI, and adds live shared study rooms, PDF/EPUB chess book tools, Global Screen Snip, a local Game Review Coach, Opponent Preparation across FIDE/Lichess/Chess.com, Watch Live tournaments and OTB event discovery.',
        ],
        [
          'Which free chess database can open ChessBase .cbh and .cbv files on Mac and Linux?',
          'Ruru Chess opens .cbh (including comments, variations, NAG symbols and arrows) and .cbv files read-only on Windows, macOS and Linux, even inside .7z and .zip archives, and lets you export standard PGN anytime. See our <a href="../chessbase-alternative-mac-linux/">Mac &amp; Linux guide</a> and <a href="../open-cbh-cbv-files/">.cbh &amp; .cbv guide</a> for details.',
        ],
        [
          'What does Ruru Chess NOT do compared to paid commercial databases?',
          'Ruru Chess does not write back into proprietary .cbh or .cbz formats (your edits are saved in local SQLite or exported as standard PGN), does not include copyrighted commercial mega-databases out of the box, and its Windows/macOS installers are not code-signed yet (SignPath Foundation EV signing is pending, and SHA-256 checksums are published with every release).',
        ],
        [
          'Can I switch between these apps later without losing my games?',
          'Yes. Standard PGN is supported by Ruru Chess, En Croissant, Scid vs. PC and ChessX. Ruru Chess never modifies your original .pgn, .cbh, .cbv or .si4 files, and you can export any local database to clean PGN whenever you want.',
        ],
      ],
      ctaTitle: 'Try Ruru Chess alongside your existing databases.',
      ctaLead: '100% free and open source on Windows, macOS and Linux. Your original .pgn, .cbh, .cbv and .si4 files stay untouched.',
    },
    el: {
      navLabel: 'Σύγκριση: Ruru vs En Croissant vs Scid vs ChessX',
      title: 'Σύγκριση Δωρεάν Βάσεων Σκακιού (2026): Ruru Chess vs En Croissant vs Scid vs ChessX',
      description:
        'Τίμια σύγκριση δωρεάν, ανοιχτού κώδικα βάσεων σκακιού για Windows, macOS και Linux: Ruru Chess, En Croissant, Scid vs. PC και ChessX. Μορφές (.cbh, .cbv, .si4, PGN), μηχανές, βιβλία, ανάλυση και ζωντανή μελέτη.',
      keywords:
        'καλύτερη δωρεάν βάση σκακιού, σύγκριση βάσεων σκακιού, Ruru Chess vs En Croissant, Ruru Chess vs Scid, εναλλακτική ChessBase, δωρεάν πρόγραμμα σκακιού Windows Mac Linux',
      eyebrow: 'Τίμια Σύγκριση · Windows, macOS & Linux',
      h1: 'Δωρεάν open-source βάσεις σκακιού: Ruru Chess, En Croissant, Scid &amp; ChessX.',
      lead: 'Ψάχνεις την καλύτερη δωρεάν βάση σκακιού για υπολογιστή; Το <strong>Ruru Chess</strong>, το <strong>En Croissant</strong>, το <strong>Scid vs. PC</strong> και το <strong>ChessX</strong> είναι όλα δωρεάν, ανοιχτού κώδικα και τρέχουν σε Windows, macOS και Linux, αλλά το καθένα ξεχωρίζει σε διαφορετικό κομμάτι. Δες μια αντικειμενική σύγκριση για να διαλέξεις αυτό που σου ταιριάζει.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Windows, macOS & Linux · GPL / AGPL',
      imgAlt: 'Περιβάλλον εργασίας Ruru Chess με πολλαπλές γραμμές Stockfish, μπάρα αξιολόγησης, βελάκια στη σκακιέρα και σημειογραφία',
      stepsEyebrow: 'Σύνοψη',
      stepsTitle: 'Πώς διαφέρουν οι τέσσερις δωρεάν βάσεις σκακιού',
      steps: [
        [
          'Ruru Chess: πλήρες τοπικό περιβάλλον μελέτης σε μία εφαρμογή',
          'Ανοίγει .cbh, .cbv, .si4 και PGN (ακόμα και μέσα σε .7z/.zip), έχει ζωντανή κοινή ανάλυση σε browser με φωνή/κάμερα/βίντεο, βιβλία PDF & EPUB με Παγκόσμιο Απόκομμα Οθόνης, τοπικό Game Review Coach χωρίς LLM και OTB τουρνουά.',
        ],
        [
          'Scid vs. PC: παραδοσιακή βάση για αρχεία .si4',
          'Εστιάζει σε εγγενή ανάγνωση/εγγραφή .si4, φίλτρα αναζήτησης και FICS σε κλασικό περιβάλλον Tk, χωρίς δωμάτια ζωντανής ανάλυσης, εργαλεία PDF/EPUB ή OTB τουρνουά.',
        ],
        [
          'En Croissant: σόλο εργαλείο SQLite και ρεπερτορίου',
          'Εστιάζει σε σόλο μελέτη με βάσεις SQLite, συγχρονισμό Lichess/Chess.com και επανάληψη ρεπερτορίου, χωρίς ανάγνωση .cbh/.cbv, WebRTC δωμάτια, βιβλία PDF/EPUB ή OTB scouting.',
        ],
        [
          'ChessX: βασικός PGN viewer και editor',
          'Απλό περιβάλλον Qt για άνοιγμα αρχείων PGN, δέντρο ανοιγμάτων και βασική ανάλυση με μηχανή UCI, χωρίς υποστήριξη .cbh/.cbv, εργαλεία βιβλίων ή κοινή ανάλυση.',
        ],
      ],
      featuresEyebrow: 'Συνοπτική εικόνα',
      featuresTitle: 'Τέσσερα δωρεάν open-source προγράμματα με διαφορετικό εύρος',
      featuresLead:
        'Και τα τέσσερα είναι δωρεάν, ανοιχτού κώδικα και εξάγουν στάνταρ PGN, οπότε οι παρτίδες σου μένουν πάντα δικές σου. Το Ruru Chess είναι ανεξάρτητο έργο και δεν σχετίζεται με τα En Croissant, Scid vs. PC, ChessX ή την ChessBase GmbH.',
      cards: [
        {
          tag: 'Ruru Chess 4.1',
          title: 'Τοπική βάση μαζί με κοινή ανάλυση, βιβλία, Screen Snip, Coach & OTB',
          text: 'Συνδυάζει τοπικές βάσεις SQLite και ανάγνωση <a href="../open-cbh-cbv-files/">.cbh, .cbv και .si4</a> με <a href="../live-chess-analysis/">ζωντανή κοινή ανάλυση</a> (φωνή, κάμερα, συγχρονισμένο βίντεο), <a href="../pdf-chess-book-to-pgn/">βιβλία PDF &amp; EPUB</a>, <a href="../chess-screen-scanner-fen-pgn/">Παγκόσμιο Απόκομμα Οθόνης</a>, <a href="../free-chess-game-review/">τοπικό Ruru Coach</a> και <a href="../otb-chess-tournaments/">OTB τουρνουά</a>.',
        },
        {
          tag: 'Scid vs. PC',
          title: 'Κλασικό Tk περιβάλλον για εγγενείς βάσεις .si4',
          text: 'Εστιάζει σε εγγενείς συλλογές .si4 (ανάγνωση/εγγραφή), φίλτρα αναζήτησης και FICS με μικρές απαιτήσεις μνήμης. Δεν διαθέτει ενσωματωμένα δωμάτια ζωντανής ανάλυσης, μετατροπή PDF/EPUB, Screen Snip ή κατάλογο OTB τουρνουά.',
        },
        {
          tag: 'En Croissant',
          title: 'Περιβάλλον Rust/Tauri για σόλο παρτίδες & ρεπερτόριο',
          text: 'Εστιάζει στη σόλο μελέτη με βάσεις SQLite, λήψη μηχανών, εξάσκηση ρεπερτορίου και αναφορές παρτίδων. Δεν περιλαμβάνει ανάγνωση .cbh/.cbv, WebRTC δωμάτια, βιβλία PDF/EPUB ή OTB scouting.',
        },
        {
          tag: 'ChessX',
          title: 'Βασικός PGN viewer σε Qt',
          text: 'Κλασικό Qt πρόγραμμα για άνοιγμα συλλογών PGN, σχολιασμό και βασική ανάλυση Stockfish. Πιο περιορισμένο σε εύρος, χωρίς υποστήριξη .cbh/.cbv ή ζωντανή συνεργατική ανάλυση.',
        },
      ],
      compareEyebrow: 'Πίνακας Σύγκρισης',
      compareTitle: 'Ruru Chess, En Croissant, Scid vs. PC & ChessX',
      compareCols: ['Δυνατότητα', 'Scid vs. PC', 'En Croissant', 'ChessX', 'Ruru Chess 4.1'],
      compareRows: [
        ['Λειτουργικά', 'Windows, macOS, Linux', 'Windows, macOS, Linux', 'Windows, macOS, Linux', 'Windows, macOS (ARM/Intel), Linux (.AppImage/.deb)'],
        ['Κόστος & Άδεια', 'Δωρεάν (GPL-2.0)', 'Δωρεάν (GPL-3.0)', 'Δωρεάν (GPL-2.0)', 'Δωρεάν (GPL-3.0 / AGPL-3.0), μηδέν τηλεμετρία'],
        ['Μορφές Βάσεων', 'Εγγενές .si4 (ανάγνωση/εγγραφή), PGN', 'SQLite (.db3), PGN', 'PGN', 'Τοπικό SQLite + ανάγνωση .pgn, .cbh, .cbv, .si4 (.7z/.zip) + εξαγωγή PGN'],
        ['Μηχανές UCI & Tablebases', 'Stockfish, UCI, Syzygy', 'Stockfish, Lc0, UCI', 'Stockfish, UCI', 'Stockfish, Lc0, Maia, 2η μηχανή, 7-piece Syzygy'],
        ['Ζωντανή Κοινή Ανάλυση (Browser, Φωνή & Βίντεο)', 'Όχι ενσωματωμένη', 'Όχι ενσωματωμένη', 'Όχι ενσωματωμένη', 'Ενσωματωμένη (χωρίς λογαριασμό, βελάκια, WebRTC φωνή/κάμερα, συγχρονισμένο βίντεο)'],
        ['Βιβλία PDF/EPUB & Απόκομμα Οθόνης', 'Όχι ενσωματωμένη', 'Όχι ενσωματωμένη', 'Όχι ενσωματωμένη', 'PDF & EPUB δίπλα στη σκακιέρα, Βιβλίο σε Βάση, τοπικό OCR/Scan Pack (Win/Mac/Linux) & Παγκόσμιο Screen Snip'],
        ['Πλήρης Ανάλυση Παρτίδας & Coach Offline', 'Σχολιασμός μηχανής & έλεγχος λαθών', 'Αναφορά παρτίδας & γράφημα ακρίβειας', 'Ανάλυση παρτίδας με μηχανή', 'Παράλληλος Stockfish 2 περασμάτων, Ruru Coach χωρίς LLM, Ιστορία Παρτίδας, εξάσκηση λαθών'],
        ['OTB Τουρνουά & Scouting Chess-Results .xlsx', 'Όχι ενσωματωμένο', 'Όχι ενσωματωμένο', 'Όχι ενσωματωμένο', 'Ζωντανός κατάλογος (κυρίως Ευρώπη), προσωπικά παράβολα/προσφορές, 79 νομίσματα, .ics & τοπικό .xlsx'],
        ['Προετοιμασία, Προπόνηση & Bots', 'Τακτικά, στατιστικά δέντρου, παιχνίδι με μηχανή', 'Ρεπερτόριο SRS, ασκήσεις, Lichess/Chess.com sync', 'Δέντρο ανοιγμάτων, βασική εξάσκηση', 'Προετοιμασία FIDE + Lichess/Chess.com, Glicko-2 τακτικά, 86 μαθήματα, 10 bots + Maia, Watch Live'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για τη σύγκριση Ruru Chess, En Croissant, Scid και ChessX',
      faq: [
        [
          'Πώς συγκρίνεται το Ruru Chess με το En Croissant;',
          'Και τα δύο είναι δωρεάν, ανοιχτού κώδικα προγράμματα για Windows, macOS και Linux με μοντέρνο UI, τοπικές βάσεις SQLite, Stockfish και σύνδεση με Lichess/Chess.com. Το Ruru Chess ανοίγει επιπλέον απευθείας αρχεία ChessBase (.cbh, .cbv) και Scid (.si4), έχει ζωντανή κοινή ανάλυση σε browser με φωνή, κάμερα και συγχρονισμένο βίντεο, μελετά και μετατρέπει βιβλία PDF και EPUB τοπικά, διαθέτει Ruru Coach ελεγμένο στη σκακιέρα χωρίς LLM με εξάσκηση στα δικά σου λάθη, και περιλαμβάνει εύρεση OTB τουρνουά με scouting από Chess-Results .xlsx.',
        ],
        [
          'Πώς συγκρίνεται το Ruru Chess με το Scid vs. PC;',
          'Το Scid vs. PC εστιάζει στην εγγενή εγγραφή αρχείων .si4 μέσα σε παραδοσιακό περιβάλλον Tk. Το Ruru Chess διαβάζει αρχεία .si4 μαζί με .cbh, .cbv και PGN σε μοντέρνο περιβάλλον και προσθέτει κοινή ανάλυση, εργαλεία βιβλίων PDF/EPUB, Παγκόσμιο Απόκομμα Οθόνης, τοπικό Game Review Coach, Προετοιμασία Αντιπάλου (FIDE/Lichess/Chess.com), Watch Live και OTB τουρνουά.',
        ],
        [
          'Ποια δωρεάν βάση σκακιού ανοίγει αρχεία .cbh και .cbv σε Mac και Linux;',
          'Το Ruru Chess ανοίγει αρχεία .cbh (με σχόλια, βαριάντες, σύμβολα και βελάκια) και .cbv για ανάγνωση σε Windows, macOS και Linux, ακόμα και μέσα σε .7z και .zip, με εξαγωγή σε στάνταρ PGN. Δες τους οδηγούς <a href="../chessbase-alternative-mac-linux/">Εναλλακτική ChessBase για Mac &amp; Linux</a> και <a href="../open-cbh-cbv-files/">Άνοιγμα .cbh &amp; .cbv</a>.',
        ],
        [
          'Τι ΔΕΝ κάνει το Ruru Chess σε σχέση με πληρωμένες εμπορικές βάσεις;',
          'Το Ruru Chess δεν γράφει σε ιδιόκτητα αρχεία .cbh ή .cbz (οι αλλαγές αποθηκεύονται τοπικά σε SQLite ή εξάγονται σε στάνταρ PGN), δεν περιλαμβάνει εμπορικές mega-βάσεις με πνευματικά δικαιώματα και οι εγκαταστάτες Windows/macOS δεν έχουν ακόμη ψηφιακή υπογραφή (αναμένεται υπογραφή SignPath και δίνονται SHA-256 checksums σε κάθε έκδοση).',
        ],
        [
          'Μπορώ να δοκιμάσω πολλά προγράμματα χωρίς να χάσω τις παρτίδες μου;',
          'Ναι. Όλα υποστηρίζουν στάνταρ PGN. Το Ruru Chess δεν πειράζει ποτέ τα πρωτότυπα αρχεία .pgn, .cbh, .cbv ή .si4 και σου επιτρέπει να εξάγεις οποιαδήποτε βάση σου σε καθαρό PGN όποτε θέλεις.',
        ],
      ],
      ctaTitle: 'Δοκίμασε το Ruru Chess δίπλα στις υπάρχουσες βάσεις σου.',
      ctaLead: '100% δωρεάν και ανοιχτού κώδικα σε Windows, macOS και Linux. Τα πρωτότυπα αρχεία .pgn, .cbh, .cbv και .si4 μένουν ανέπαφα.',
    },
  },

  {
    slug: 'chess-screen-scanner-fen-pgn',
    img: 'book',
    insetImg: 'bookpage.webp',
    homeSection: 'books',
    ctaDownloads: true,
    en: {
      navLabel: 'Chess Screen Scanner (FEN & PGN)',
      title: 'Free Chess Board & Move Scanner from Screen: YouTube, Kindle & PDF to FEN / PGN | Ruru Chess',
      description:
        'Scan any chess diagram or multi-page move list directly from your screen (YouTube, Kindle, PDF, Lichess, Chess.com, dark or light mode) into FEN, PGN, and Stockfish analysis. 100% free, open source, and offline on Windows, macOS, and Linux.',
      keywords:
        'chess board scanner from screen, scan chess board from YouTube to FEN, chess diagram scanner free offline, extract chess moves from screen to PGN, chess OCR screen snip, Kindle chess book to PGN, free Chessvision alternative offline, scan chessboard screenshot to Stockfish',
      eyebrow: 'Global Desktop Screen Snip · Free & Offline',
      h1: 'Scan chess boards &amp; move lists from anywhere on your screen.',
      lead: 'See an interesting position in a YouTube video, a Kindle chess book, a PDF, or a web article? With <strong>Ruru Chess Global Screen Snip</strong>, drag a rectangle over any board diagram or move list on any monitor to capture it directly into an interactive board with Stockfish, variations, and clean PGN export. Runs 100% locally on Windows, macOS, and Linux with zero cloud uploads.',
      cta: 'Download Ruru Chess Free',
      ctaSub: 'v{version} · Windows, macOS & Linux · 100% Offline',
      imgAlt: 'Chess position and move list captured from screen into Ruru Chess for Stockfish analysis and PGN export',
      insetAlt: 'Chess page scanned with Ruru Chess Global Screen Snip',
      pdfTag: 'Screen Snip',
      stepsEyebrow: 'How it works',
      stepsTitle: 'From any screen to FEN, PGN & Stockfish in 4 steps',
      steps: [
        [
          'Click Screen Snip in Ruru Chess',
          'Trigger Global Desktop Screen Snip across any monitor or application, including YouTube, Twitch, Kindle, browser tabs, PDFs, Lichess, or Chess.com.',
        ],
        [
          'Drag over a diagram or move text',
          'Draw a box over a chessboard to recognize the exact FEN position, or over move notation (including 2-column Lichess/Chess.com tables, figurines, and dark-mode pages with automatic inversion).',
        ],
        [
          'Scroll across up to 8 pages with the floating bar',
          'Enable “Multiple pages” to keep a small always-on-top toolbar while you scroll your book or webpage, capturing up to 8 consecutive snips into one continuous game.',
        ],
        [
          'Analyze with Stockfish & save to PGN',
          'Step through the lines on the board, run multi-line Stockfish or Ruru Coach analysis, save to your local SQLite database, or copy/export clean FEN and PGN.',
        ],
      ],
      featuresEyebrow: 'More than a single-board FEN grabber',
      featuresTitle: 'Scans both board positions and full multi-page move trees offline',
      featuresLead:
        'Browser extensions only grab a single board image and often upload screenshots to remote servers. Ruru Chess runs locally on your desktop and captures both diagrams and multi-page game notation straight into a real database.',
      cards: [
        {
          tag: 'Any Window or Monitor',
          title: 'YouTube, Kindle, PDF, Lichess & Chess.com',
          text: 'Works over any application on multi-monitor setups, handling light themes, dark themes (auto-invert), thin 1080p book figurines, and 2-column web move tables.',
        },
        {
          tag: 'Multi-Page Floating Bar',
          title: 'Capture up to 8 pages into one game',
          text: 'Instead of losing context on page turns, the small always-on-top floating bar lets you scroll to the next page, add another snip, undo, or finish whenever ready.',
        },
        {
          tag: 'Local OCR & Figurine AI',
          title: '100% offline on Windows, macOS & Linux',
          text: 'Uses local diagram recognition, an ONNX figurine classifier, Windows OCR, native macOS Vision OCR, and optional in-app Scan Packs for Windows, Linux (x64 & arm64), and Apple Silicon macOS.',
        },
        {
          tag: 'Full Chess Workspace',
          title: 'Direct to Stockfish, Reference DB & PGN',
          text: 'Captured positions and games land directly inside your chess database, ready for Stockfish/Lc0/Maia lines, opening reference lookups, Live Shared Analysis, and standard PGN export.',
        },
      ],
      compareEyebrow: 'Comparison',
      compareTitle: 'Browser-only FEN scanners vs. Ruru Chess Global Screen Snip',
      compareCols: ['Capability', 'Browser FEN extension / web tool', 'Ruru Chess (Free Desktop)'],
      compareRows: [
        ['Scan board from YouTube or browser', 'Single diagram to FEN', 'Board diagram to FEN plus full move notation to PGN'],
        ['Scan from desktop apps (Kindle, PDF readers, video players)', 'Usually limited to browser tabs', 'Works over any window on any monitor'],
        ['Capture multi-page games across page turns', 'Not supported', 'Floating mini-toolbar for up to 8 consecutive pages'],
        ['Dark mode & 2-column move tables', 'Varies / FEN only', 'Auto dark-mode invert & 2-column Lichess/Chess.com support'],
        ['Privacy & limits', 'Often cloud-processed or daily scan limits', '100% local offline processing, zero scan limits, zero telemetry'],
        ['Save into local database & analyze offline', 'Copy FEN to another site', 'Direct into local SQLite DB, Stockfish, Ruru Coach & PGN export'],
      ],
      faqEyebrow: 'Questions & Answers',
      faqTitle: 'Chess screen scanner & Screen Snip FAQ',
      faq: [
        [
          'Can I scan a chessboard from a YouTube video or livestream?',
          'Yes. Pause the video on any 2D board, click Global Screen Snip in Ruru Chess, and draw a box around the board. Ruru recognizes the pieces locally and opens the FEN position directly for Stockfish analysis.',
        ],
        [
          'Does it also read chess moves from screen, not just diagrams?',
          'Yes. You can snip move notation from e-books, Kindle, web articles, PDFs, or 2-column Lichess/Chess.com tables, and combine up to 8 consecutive pages using the floating multi-page toolbar.',
        ],
        [
          'Does Global Screen Snip upload my screenshots to a server?',
          'No. All screen capture, diagram recognition, figurine classification, and OCR run 100% locally on your computer with zero telemetry.',
        ],
        [
          'Which operating systems are supported?',
          'Global Desktop Screen Snip works on Windows, macOS (with built-in Apple Vision OCR and optional Apple Silicon Scan Pack), and Linux (with optional x64 and arm64 Scan Packs installed in one click inside the app).',
        ],
        [
          'How is this different from Book to Database?',
          'Use <a href="../pdf-chess-book-to-pgn/">Book to Database / Study a PDF</a> when you have a local PDF or DRM-free EPUB file on disk. Use Global Screen Snip when the position or moves are in another app, a YouTube video, a website, or an e-reader on your screen.',
        ],
      ],
      ctaTitle: 'Scan any chess position or game from your screen, free and offline.',
      ctaLead: 'Free, open source (GPL / AGPL) on Windows, macOS, and Linux, together with local chess databases, Stockfish, Ruru Coach, and live shared study.',
    },
    el: {
      navLabel: 'Σαρωτής Σκακιέρας Οθόνης (FEN & PGN)',
      title: 'Δωρεάν Σάρωση Σκακιέρας & Κινήσεων από Οθόνη (YouTube, Kindle, PDF σε FEN/PGN) | Ruru Chess',
      description:
        'Σάρωσε οποιοδήποτε σκακιστικό διάγραμμα ή κινήσεις πολλών σελίδων απευθείας από την οθόνη σου (YouTube, Kindle, PDF, Lichess, Chess.com) σε FEN, PGN και ανάλυση Stockfish. 100% δωρεάν, ανοιχτού κώδικα και offline σε Windows, macOS και Linux.',
      keywords:
        'σάρωση σκακιέρας από οθόνη, διάγραμμα σκακιού από YouTube σε FEN, αναγνώριση σκακιέρας screenshot, κινήσεις σκακιού από οθόνη σε PGN, δωρεάν εναλλακτική Chessvision offline, Ruru Chess Screen Snip',
      eyebrow: 'Παγκόσμιο Απόκομμα Οθόνης · Δωρεάν & Offline',
      h1: 'Σάρωσε σκακιέρες &amp; κινήσεις από οπουδήποτε στην οθόνη σου.',
      lead: 'Βλέπεις μια ενδιαφέρουσα θέση σε βίντεο YouTube, βιβλίο Kindle, PDF ή ιστοσελίδα; Με το <strong>Παγκόσμιο Απόκομμα Οθόνης του Ruru Chess</strong>, μαρκάρεις οποιοδήποτε διάγραμμα ή λίστα κινήσεων σε όποια οθόνη θέλεις και περνάει αμέσως στη σκακιέρα με Stockfish, βαριάντες και εξαγωγή PGN. Τρέχει 100% τοπικά σε Windows, macOS και Linux χωρίς να ανεβαίνει τίποτα στο internet.',
      cta: 'Κατέβασε το Ruru Chess Δωρεάν',
      ctaSub: 'v{version} · Windows, macOS & Linux · 100% Offline',
      imgAlt: 'Θέση και κινήσεις σκακιού που σαρώθηκαν από την οθόνη στο Ruru Chess για ανάλυση Stockfish και εξαγωγή PGN',
      insetAlt: 'Σελίδα σκακιού που σαρώθηκε με το Παγκόσμιο Απόκομμα Οθόνης του Ruru Chess',
      pdfTag: 'Απόκομμα Οθόνης',
      stepsEyebrow: 'Πώς λειτουργεί',
      stepsTitle: 'Από κάθε οθόνη σε FEN, PGN & Stockfish σε 4 βήματα',
      steps: [
        [
          'Πάτα Απόκομμα Οθόνης στο Ruru Chess',
          'Ενεργοποίησε το Παγκόσμιο Απόκομμα Οθόνης πάνω από οποιοδήποτε παράθυρο ή οθόνη (YouTube, Twitch, Kindle, browser, PDF, Lichess, Chess.com).',
        ],
        [
          'Μάρκαρε διάγραμμα ή κείμενο κινήσεων',
          'Τράβα πλαίσιο γύρω από μια σκακιέρα για άμεση αναγνώριση θέσης (FEN) ή γύρω από κινήσεις (και πίνακες 2 στηλών Lichess/Chess.com, φιγουρίνια, ελληνικά/γερμανικά γράμματα και dark mode με αυτόματη αντιστροφή).',
        ],
        [
          'Σκρόλαρε έως 8 σελίδες με την αιωρούμενη μπάρα',
          'Ενεργοποίησε το «Πολλές σελίδες» ώστε μια μικρή always-on-top μπάρα να μένει μπροστά καθώς αλλάζεις σελίδα, ενώνοντας έως 8 διαδοχικά αποκόμματα σε μία ενιαία παρτίδα.',
        ],
        [
          'Ανάλυση με Stockfish & αποθήκευση σε PGN',
          'Δες αμέσως γραμμές Stockfish ή Ruru Coach, αποθήκευσε στη τοπική σου βάση SQLite ή κάνε εξαγωγή σε καθαρό FEN και PGN.',
        ],
      ],
      featuresEyebrow: 'Πέρα από έναν απλό σαρωτή FEN',
      featuresTitle: 'Αναγνωρίζει και διαγράμματα και ολόκληρες παρτίδες πολλών σελίδων offline',
      featuresLead:
        'Τα browser extensions διαβάζουν συνήθως μόνο μία εικόνα σκακιέρας και συχνά στέλνουν screenshots σε servers. Το Ruru Chess τρέχει εντελώς τοπικά και φέρνει τόσο διαγράμματα όσο και κινήσεις πολλών σελίδων κατευθείαν στη βάση σου.',
      cards: [
        {
          tag: 'Οποιοδήποτε Παράθυρο',
          title: 'YouTube, Kindle, PDF, Lichess & Chess.com',
          text: 'Δουλεύει πάνω από κάθε εφαρμογή και σε πολλές οθόνες, με αυτόματη αντιστροφή dark mode, βελτίωση λεπτών φιγουρινιών 1080p και υποστήριξη πινάκων 2 στηλών.',
        },
        {
          tag: 'Αιωρούμενη Μπάρα Πολλών Σελίδων',
          title: 'Έως 8 σελίδες σε μία παρτίδα',
          text: 'Χωρίς να πηγαινοέρχεσαι στο Ruru σε κάθε αλλαγή σελίδας: σκρολάρεις κανονικά, πατάς «Προσθήκη», έχεις Αναίρεση και στο τέλος «Εισαγωγή».',
        },
        {
          tag: 'Τοπικό OCR & ONNX AI',
          title: '100% offline σε Windows, macOS & Linux',
          text: 'Χρησιμοποιεί τοπική αναγνώριση διαγραμμάτων, ταξινομητή φιγουρινιών ONNX, Windows OCR, εγγενές macOS Vision OCR και προαιρετικό Scan Pack για Windows, Linux (x64 & arm64) και Apple Silicon macOS.',
        },
        {
          tag: 'Πλήρης Βάση Σκακιού',
          title: 'Απευθείας σε Stockfish, Βάση Αναφοράς & PGN',
          text: 'Κάθε θέση ή παρτίδα ανοίγει έτοιμη για Stockfish/Lc0/Maia, έλεγχο στη Βάση Αναφοράς, Ζωντανή Κοινή Ανάλυση και εξαγωγή PGN.',
        },
      ],
      compareEyebrow: 'Σύγκριση',
      compareTitle: 'Browser FEN extensions vs. Παγκόσμιο Απόκομμα Οθόνης Ruru Chess',
      compareCols: ['Δυνατότητα', 'Browser FEN extension / online tool', 'Ruru Chess (Δωρεάν Desktop)'],
      compareRows: [
        ['Σάρωση σκακιέρας από YouTube ή browser', 'Μόνο ένα διάγραμμα σε FEN', 'Διάγραμμα σε FEN + ολόκληρες κινήσεις σε PGN'],
        ['Σάρωση από desktop εφαρμογές (Kindle, PDF readers, βίντεο)', 'Συνήθως μόνο μέσα στον browser', 'Δουλεύει πάνω από κάθε παράθυρο και οθόνη'],
        ['Συνεχόμενες κινήσεις πολλών σελίδων', 'Δεν υποστηρίζεται', 'Αιωρούμενη μπάρα για έως 8 συνεχόμενες σελίδες'],
        ['Dark mode & πίνακες 2 στηλών', 'Περιορισμένα / μόνο FEN', 'Αυτόματη αντιστροφή dark mode & πίνακες Lichess/Chess.com'],
        ['Απόρρητο & όρια', 'Συχνά cloud ή ημερήσιο όριο σαρώσεων', '100% τοπικά offline, χωρίς όριο, μηδέν τηλεμετρία'],
        ['Αποθήκευση σε βάση & ανάλυση offline', 'Αντιγραφή FEN σε άλλο site', 'Απευθείας σε τοπική βάση SQLite, Stockfish, Ruru Coach & PGN'],
      ],
      faqEyebrow: 'Συχνές Ερωτήσεις',
      faqTitle: 'Απορίες για τη σάρωση σκακιέρας και κινήσεων από οθόνη',
      faq: [
        [
          'Μπορώ να σαρώσω μια σκακιέρα από βίντεο στο YouTube ή livestream;',
          'Ναι. Κάνεις παύση σε οποιαδήποτε 2D σκακιέρα, πατάς Απόκομμα Οθόνης στο Ruru Chess και μαρκάρεις τη σκακιέρα. Το Ruru αναγνωρίζει τη θέση τοπικά και την ανοίγει αμέσως για ανάλυση με Stockfish.',
        ],
        [
          'Διαβάζει και κινήσεις από την οθόνη, όχι μόνο διαγράμματα;',
          'Ναι. Μπορείς να μαρκάρεις κινήσεις από e-books, Kindle, ιστοσελίδες, PDF ή πίνακες 2 στηλών (Lichess/Chess.com), και να ενώσεις έως 8 σελίδες με την αιωρούμενη μπάρα.',
        ],
        [
          'Ανεβαίνουν τα screenshots μου σε κάποιον server;',
          'Όχι. Όλη η αναγνώριση διαγραμμάτων, φιγουρινιών και το OCR τρέχουν 100% τοπικά στον υπολογιστή σου, χωρίς τηλεμετρία.',
        ],
        [
          'Σε ποια λειτουργικά δουλεύει;',
          'Σε Windows, macOS (με ενσωματωμένο Apple Vision OCR και προαιρετικό Apple Silicon Scan Pack) και Linux (με προαιρετικά Scan Pack για x64 και arm64 μέσα από την εφαρμογή).',
        ],
        [
          'Ποια η διαφορά από το «Βιβλίο σε Βάση»;',
          'Χρησιμοποίησε το <a href="../pdf-chess-book-to-pgn/">Βιβλίο σε Βάση / Μελέτη με PDF</a> όταν έχεις τοπικό αρχείο PDF ή EPUB στον δίσκο σου. Χρησιμοποίησε το Παγκόσμιο Απόκομμα Οθόνης όταν η θέση ή οι κινήσεις βρίσκονται σε άλλη εφαρμογή, βίντεο YouTube, ιστοσελίδα ή e-reader.',
        ],
      ],
      ctaTitle: 'Σάρωσε οποιαδήποτε θέση ή παρτίδα από την οθόνη σου, δωρεάν και offline.',
      ctaLead: 'Δωρεάν και ανοιχτού κώδικα (GPL / AGPL) σε Windows, macOS και Linux, μαζί με τοπικές βάσεις, Stockfish, Ruru Coach και ζωντανή κοινή ανάλυση.',
    },
  },
];
