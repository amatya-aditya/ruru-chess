/**
 * Release notes (Release Notes / Patch Notes) in Greek and English, written clearly for
 * chess players using the app. Latest version always first.
 */

export type Localized = { el: string; en: string };
export type NoteKind = 'new' | 'improved' | 'fix';
export type NoteCategory = 'share' | 'social' | 'db' | 'prep' | 'training' | 'app';

export interface ReleaseHighlight {
  icon: NoteCategory;
  title: Localized;
  desc: Localized;
}

export interface ReleaseItem {
  kind: NoteKind;
  title: Localized;
  desc: Localized;
  /** came from user feedback (Reddit, Feedback, etc.): "From your feedback" badge */
  fromUsers?: boolean;
}

export interface ReleaseSection {
  category: NoteCategory;
  title: Localized;
  items: ReleaseItem[];
}

export interface ReleaseNote {
  version: string;
  date: Localized;
  headline: Localized;
  subtitle: Localized;
  /** author's note at the top of the release (paragraphs) */
  devNote?: Localized[];
  highlights: ReleaseHighlight[];
  sections: ReleaseSection[];
}

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: '4.2.0',
    date: { el: 'Δεκέμβριος 2026', en: 'December 2026' },
    headline: {
      el: 'Ruru Chess 4.2: 10 Γλώσσες, Scid 5, AI Διάταξη Σελίδας, Νέος Coach & Εκπαίδευση Ανοιγμάτων',
      en: 'Ruru Chess 4.2: 10 Languages, Scid 5, AI Page Layout, Upgraded Coach & Opening Trainer',
    },
    subtitle: {
      el: '10 γλώσσες διεπαφής, υποστήριξη Scid 5 (.si5), AI διάταξη σελίδας και 35+ βελτιώσεις βιβλίων με Header Snip, αναβαθμισμένος Ruru Coach και νέα καρτέλα Ανοίγματα με εισαγωγή Μελέτης Lichess, Play a Friend με takeback, chat, Owl Emotes και αποθήκευση σε βάση, και πολλές κάμερες με Raise Hand και απόκρυψη παρτιτούρας στην Κοινή Ανάλυση.',
      en: '10 interface languages, Scid 5 (.si5) support, AI page layout and 35+ book improvements with Header Snip, upgraded Ruru Coach and a new Openings tab with Lichess Study import, Play a Friend with takeback, chat, Owl Emotes and save to database, plus multi-camera, Raise Hand and hide notation in Shared Analysis.',
    },
    devNote: [
      {
        el: 'Γεια σε όλους. Πριν μοιραστώ τις σκέψεις μου για αυτή την έκδοση, αν θέλετε να στηρίξετε το Ruru Chess, ένα σχόλιο με τη γνώμη σας στο Reddit, ένα αστεράκι στο GitHub ή μια ματιά στο κανάλι μου στο YouTube όπου ανεβάζω σύντομους οδηγούς βοηθούν πραγματικά πολύ.',
        en: 'Hello everyone. Before I share my thoughts on this update, if you want to support Ruru Chess, leaving a comment or sharing your thoughts on Reddit, starring the project on GitHub, or checking out my YouTube channel where I post short tutorials truly helps a lot.',
      },
      {
        el: 'Αυτή η ενημέρωση είναι πραγματικά τεράστια. Πρώτα από όλα, η ανάγνωση βιβλίων βελτιώθηκε σημαντικά και όσοι έχετε ήδη εγκαταστήσει παλαιότερο Scan Pack σας προτείνω να κατεβάσετε το μικρό πακέτο διάταξης σελίδας 4,7 MB μέσα από την καρτέλα «Βιβλία» (όσοι δεν έχετε ακόμα το Scan Pack, περιλαμβάνεται ήδη στην εγκατάστασή του). Υπάρχουν επίσης μεγάλες βελτιώσεις στον Ruru Coach, 10 γλώσσες διεπαφής, υποστήριξη Scid 5 (.si5), και νέα χαρακτηριστικά στην Κοινή Ανάλυση και στο Παίξε με Φίλο όπως το «Χεράκι» (Raise Hand), πολλές κάμερες, απόκρυψη παρτιτούρας από τους θεατές, Owl Emotes και αποθήκευση των παρτίδων με φίλους σε βάση.',
        en: 'This update is really huge. First, the book parser got significantly improved, and if you already have an earlier Scan Pack installed I recommend downloading the small 4.7 MB page layout model inside the Books tab (if you do not have the Scan Pack yet, it is already included when you install it). There are also big improvements to the Ruru Coach, 10 interface languages, Scid 5 (.si5) support, and new features in Shared Analysis and Play a Friend like Raise Hand, multiple cameras, hiding notation for viewers, Owl Emotes, and saving the games you play with friends to a database.',
      },
      {
        el: 'Επίσης, η ενότητα «Βελτίωση» και ειδικά τα «Ανοίγματα» αποδείχθηκαν πολύ πιο δύσκολα από όσο νόμιζα για να χτιστούν από το μηδέν. Γι’ αυτό ήταν πολύ καλή ιδέα να μπορούν οι Μελέτες του Lichess να μετατρέπονται κατευθείαν σε τοπικές βάσεις. Για τα Ανοίγματα, προς το παρόν έβαλα ένα Opening Trainer (Εκπαίδευση Ρεπερτορίου) και θα ήθελα πολύ να μου πείτε τη γνώμη σας, γιατί δεν έχω ξαναδοκιμάσει opening trainer.',
        en: 'Also, expanding the Improve section and especially Openings turned out to be much harder than I expected to build from scratch. That is why turning Lichess studies straight into local databases was such a good idea. For Openings, I added an Opening Trainer for now and I would really like to hear what you think of it, since I have never tried an opening trainer before.',
      },
      {
        el: 'Ένα μεγάλο ευχαριστώ στους @DarcioAlberico και @amatya-aditya για τη συμβολή τους στον κώδικα αυτής της έκδοσης, και σε όλους σας για τις ιδέες, το feedback και τη στήριξη στο Ruru Chess.',
        en: 'A big thank you to @DarcioAlberico and @amatya-aditya for their code contributions in this release, and to everyone for the ideas, feedback, and support for Ruru Chess.',
      },
    ],
    highlights: [
      {
        icon: 'app',
        title: { el: '10 Γλώσσες Διεπαφής & Νέα Διάταξη', en: '10 Interface Languages & New Layout' },
        desc: {
          el: 'Ελληνικά, Αγγλικά, Γαλλικά, Γερμανικά, Ισπανικά, Ρωσικά, Ουκρανικά, Τουρκικά, Ουζμπεκικά και Κινέζικα (Απλοποιημένα), κινήσεις κάτω από τη σκακιέρα και αθόρυβη ενημέρωση Windows.',
          en: 'Greek, English, French, German, Spanish, Russian, Ukrainian, Turkish, Uzbek, and Simplified Chinese, moves below the board layout, and silent Windows updates.',
        },
      },
      {
        icon: 'db',
        title: { el: 'Scid 5, Μελέτες Lichess & AI Διάταξη Βιβλίων', en: 'Scid 5, Lichess Studies & AI Book Layout' },
        desc: {
          el: 'Ανάγνωση .si5/.sn5/.sg5, 1-click εισαγωγή Μελέτης Lichess και ιστορικού παρτίδων, μαζικός Name Editor, AI μοντέλο PP-DocLayout-S (4,7 MB), Header Snip και 35+ βελτιώσεις βιβλίων.',
          en: 'Read .si5/.sn5/.sg5 databases, 1-click Lichess Study and game history import, bulk Name Editor, PP-DocLayout-S (4.7 MB) layout AI, Header Snip, and 35+ book-parsing upgrades.',
        },
      },
      {
        icon: 'training',
        title: { el: 'Αναβαθμισμένος Coach, Ανοίγματα & Συντεταγμένες', en: 'Upgraded Coach, Openings & Coordinates' },
        desc: {
          el: 'Έλεγχος Ruru Coach σε 314 παρτίδες με σύμβολο □, νέα καρτέλα Ανοίγματα με λειτουργίες Τυχαία/Βαριάντες/Επανάληψη και Εκπαιδευτής Συντεταγμένων μέσα στα Τακτικά.',
          en: '314-game Ruru Coach audit with □ only-move badges, new Openings tab with Random/Branches/Review modes, and Coordinate Trainer built into Tactics.',
        },
      },
      {
        icon: 'share',
        title: { el: 'Play a Friend & Πολλές Κάμερες στην Κοινή Ανάλυση', en: 'Play a Friend & Multi-Camera Shared Analysis' },
        desc: {
          el: 'Takeback, chat, premove, 8 τοπικά Owl Emotes και αποθήκευση σε βάση στο Play a Friend, καθώς και πλέγμα πολλών καμερών με Spotlight Pin, Raise Hand και απόκρυψη παρτιτούρας στην Κοινή Ανάλυση.',
          en: 'Takeback, chat, premove, 8 local Owl Emotes, and save to database in Play a Friend, plus multi-camera grid with Spotlight Pin, Raise Hand, and hide notation in Shared Analysis.',
        },
      },
    ],
    sections: [
      {
        category: 'db',
        title: { el: 'Βάσεις, Μορφές & Συγχρονισμός', en: 'Databases, Formats & Sync' },
        items: [
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Υποστήριξη Scid 5 (.si5 / .sn5 / .sg5, και σε .7z / .zip)', en: 'Scid 5 support (.si5 / .sn5 / .sg5, including .7z / .zip)' },
            desc: {
              el: 'Άνοιγμα και εισαγωγή βάσεων Scid 5 απευθείας ή μέσα από συμπιεσμένα αρχεία .7z και .zip, με πλήρη υποστήριξη κεφαλίδων, σχολίων, βαριάντων και Chess960.',
              en: 'Open and import Scid 5 databases directly or from .7z and .zip archives, with full support for headers, comments, variations, and Chess960.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Εισαγωγή Μελέτης Lichess (1-click) (@amatya-aditya)', en: '1-click Lichess Study import (@amatya-aditya)' },
            desc: {
              el: 'Επικόλλησε σύνδεσμο ή 8-ψήφιο ID μελέτης Lichess για άμεση δημιουργία βάσης με όλα τα κεφάλαια, σχόλια, βαριάντες και βέλη, με υποστήριξη και ιδιωτικών μελετών μέσω συνδεδεμένου λογαριασμού Lichess.',
              en: 'Paste a Lichess study link or 8-character ID to create a database with all chapters, comments, variations, and arrows, including private studies when connected to Lichess.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Ιστορικό παρτίδων Lichess & Chess.com και βελτιώσεις «Οι παρτίδες μου»', en: 'Lichess & Chess.com game history import and My Games upgrades' },
            desc: {
              el: 'Νέο παράθυρο εισαγωγής παλαιότερων παρτίδων με επιλογή περιόδου (1, 3, 6, 12 μήνες, προσαρμοσμένοι μήνες ή όλες), κουμπί Διακοπή και αποφυγή διπλοτύπων. Εμφάνιση συνδεδεμένων λογαριασμών απευθείας στη Βιβλιοθήκη, inline ρύθμιση, διόρθωση κολλημένου spinner συγχρονισμού και καθαρή διαγραφή της βάσης «Οι παρτίδες μου».',
              en: 'New history import dialog with selectable date range (1, 3, 6, 12 months, custom months, or all games), Stop button, and duplicate prevention. Connected usernames are now visible right in the Library with inline setup, a stuck-spinner fix, and clean removal of My Games.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Autofill στοιχείων παρτίδας, κουμπί «Σήμερα» & μαζικός Name Editor', en: 'Game info autofill, Today button & bulk Name Editor' },
            desc: {
              el: 'Αυτόματη συμπλήρωση παικτών, τουρνουά, τόπων και σχολιαστών κατά την επεξεργασία στοιχείων παρτίδας, κουμπί «Σήμερα» για την ημερομηνία και νέο εργαλείο Name Editor για μαζική μετονομασία ή συγχώνευση ονομάτων σε όλη τη βάση.',
              en: 'Autocomplete for players, events, sites, and annotators while editing game headers, a Today date button, and a new Name Editor tool to rename or merge names across an entire database.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'AI διάταξη σελίδας (PP-DocLayout-S), Header Snip & 35+ βελτιώσεις Βιβλίων (@DarcioAlberico)', en: 'AI page layout (PP-DocLayout-S), Header Snip & 35+ Book Parser upgrades (@DarcioAlberico)' },
            desc: {
              el: 'Προαιρετικό τοπικό μοντέλο διάταξης σελίδας 4,7 MB (PP-DocLayout-S) για σκαναρισμένα PDF, νέο Header Snip με ενσωματωμένο τοπικό λεξικό 34.217 σκακιστών (Wikidata CC0) για αυτόματη αναγνώριση κεφαλίδων παρτίδων, καλύτερη ανάγνωση περιγραφικής (P-K4) και μακράς αλγεβρικής σημειογραφίας, ανίχνευση του τριγώνου σειράς κίνησης σε σκαναρισμένα διαγράμματα, και πάνω από 35 διορθώσεις στην ανάλυση βιβλίων.',
              en: 'Optional 4.7 MB local page-layout model (PP-DocLayout-S) for scanned PDFs, new Header Snip with a built-in 34,217-player local dictionary (Wikidata CC0) for automatic game header recognition, improved descriptive (P-K4) and long algebraic notation parsing, side-to-move triangle detection above scanned diagrams, and over 35 Book Parser fixes.',
            },
          },
        ],
      },
      {
        category: 'share',
        title: { el: 'Κοινή Ανάλυση & Παίξε με Φίλο', en: 'Shared Analysis & Play a Friend' },
        items: [
          {
            kind: 'new',
            title: { el: 'Play a Friend: Takeback, Chat, Premove & 8 τοπικά Owl Emotes', en: 'Play a Friend: Takeback, Chat, Premove & 8 local Owl Emotes' },
            desc: {
              el: 'Πλήρης υποστήριξη αιτήματος takeback, live chat, premove με ακύρωση, 1-click μετάβαση σε Κοινή Ανάλυση ή αποθήκευση της παρτίδας σε βάση, απενεργοποίηση τυχαίου one-click move κατά τη διάρκεια ζωντανής παρτίδας και 8 custom τοπικά διανυσματικά Owl Emotes με κουμπί σίγασης.',
              en: 'Full takeback requests, live chat, cancellable premove, 1-click handoff to Shared Analysis or saving the game to a database, accidental one-click move disabled during live play, and 8 custom local vector Owl Emotes with a mute toggle.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Κοινή Ανάλυση: Πολλές κάμερες, «Χεράκι» & Απόκρυψη παρτιτούρας', en: 'Shared Analysis: Multi-camera, Raise Hand & Hide notation' },
            desc: {
              el: 'Ταυτόχρονη προβολή πολλών καμερών σε πλέγμα με Spotlight Pin και έξυπνη προσαρμογή bandwidth, κουμπί «Χεράκι» (Raise Hand) σε σειρά FIFO και επιλογή οικοδεσπότη για απόκρυψη παρτιτούρας από θεατές (μόνο σκακιέρα) για οργανωμένα μαθήματα και ομαδική μελέτη.',
              en: 'View multiple participant cameras at once in a grid with Spotlight Pin and adaptive bandwidth scaling, a FIFO Raise Hand queue, and a host toggle to hide notation from viewers (board only) for structured lessons and group study.',
            },
          },
        ],
      },
      {
        category: 'training',
        title: { el: 'Ανάλυση, Ανοίγματα & Βελτίωση', en: 'Analysis, Openings & Training' },
        items: [
          {
            kind: 'improved',
            title: { el: 'Πλήρης Ανάλυση & Ruru Coach (έλεγχος σε 314 παρτίδες)', en: 'Full Analysis & Ruru Coach (314-game audit)' },
            desc: {
              el: 'Μεγάλος έλεγχος σε 314 παρτίδες με λιγότερα ψευδή σχόλια υλικού, πιρουνιών και ματ, νέους ανιχνευτές, σύμβολο μοναδικής κίνησης □ (NAG 7), 1-click Καθαρισμό ανάλυσης με Αναίρεση, επιλογή συμβόλων αξιολόγησης, βελτιωμένο «Δες αναλυτικά» με κουμπί κλεισίματος και διόρθωση διάταξης ώστε η κάρτα του Coach να μην κόβεται ποτέ.',
              en: 'Deep audit across 314 games reducing false material, fork, and mate comments, new tactical detectors, only-move symbol □ (NAG 7), 1-click Clear analysis with Undo, annotation symbols toggle, improved See details with a close button, and layout fixes so the Coach card is never clipped.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Νέα καρτέλα Ανοίγματα (Εκπαίδευση Ρεπερτορίου)', en: 'New Openings tab (Repertoire Training)' },
            desc: {
              el: 'Ενσωματωμένη προπόνηση ανοιγμάτων στο «Βελτίωση» με 3 ξεκάθαρες λειτουργίες (Τυχαία, Βαριάντες με συστηματικό backtracking στις υποβαριάντες και Επανάληψη με Spaced Repetition), επιλογή βάθους σε κινήσεις, εμφανή κάρτα σχολίων με toggle, εμφάνιση συμβόλων NAG και βελών PGN, και 1-click εισαγωγή από αρχείο ή Μελέτη Lichess.',
              en: 'Built-in opening repertoire training inside Improve with 3 clear modes (Random, Branches with systematic subvariation backtracking, and Spaced Repetition Review), saved depth in moves, visible comment card with toggle, PGN NAGs and arrows, plus 1-click import from file or Lichess Study.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Εκπαιδευτής Συντεταγμένων μέσα στα Τακτικά (@amatya-aditya)', en: 'Coordinate Trainer inside Tactics (@amatya-aditya)' },
            desc: {
              el: 'Εξάσκηση γρήγορης αναγνώρισης τετραγώνων με χάρτη θερμότητας 64 τετραγώνων, λειτουργία «Πρώτα τα αδύναμα» και ρυθμιζόμενη διάρκεια, διαθέσιμος ακόμα και χωρίς εγκατεστημένα πακέτα τακτικών.',
              en: 'Practice fast square recognition with a 64-square accuracy heatmap, Weakest first mode, and configurable timer, available even without puzzle packs installed.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Προετοιμασία Αντιπάλου & Εφαρμογή', en: 'Opponent Prep & App' },
        items: [
          {
            kind: 'improved',
            title: { el: 'Διαδραστική μικρή σκακιέρα στην Προετοιμασία Αντιπάλου', en: 'Interactive mini-board in Prepare for Opponent' },
            desc: {
              el: 'Πλήρης χειρισμός με drag-and-drop, κλικ και one-click και για τις δύο πλευρές, βελάκια και χρωματισμοί με δεξί κλικ, κουμπί αναστροφής σκακιέρας, πλοήγηση με ροδέλα ποντικιού και διατήρηση ιστορικού γραμμής.',
              en: 'Full drag-and-drop, click, and one-click move input for both sides, right-click arrows and highlights, board flip button, mouse wheel navigation, and preserved line history.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: '10 γλώσσες διεπαφής (εφαρμογή & browser)', en: '10 interface languages (desktop app & browser)' },
            desc: {
              el: 'Πλήρης μετάφραση της εφαρμογής και των σελίδων καλεσμένων στο play.ruruchess.com σε Ελληνικά, Αγγλικά, Γαλλικά, Γερμανικά, Ισπανικά, Ρωσικά, Ουκρανικά, Τουρκικά, Ουζμπεκικά και Κινέζικα (Απλοποιημένα), με άμεση φόρτωση χωρίς επιβάρυνση εκκίνησης.',
              en: 'Full translation of both the desktop app and browser guest pages on play.ruruchess.com in Greek, English, French, German, Spanish, Russian, Ukrainian, Turkish, Uzbek, and Simplified Chinese, with instant switching and zero startup overhead.',
            },
          },
          {
            kind: 'improved',
            fromUsers: true,
            title: { el: 'Κινήσεις κάτω από τη σκακιέρα, ροδέλα ποντικιού & αθόρυβη ενημέρωση Windows', en: 'Moves below the board, board scroll wheel & silent Windows updater' },
            desc: {
              el: 'Νέα διάταξη παρτιτούρας κάτω από τη σκακιέρα (και στοιβαγμένη προβολή για PDF Study), επιλογή απόκρυψης κεφαλίδας παρτίδας για μεγαλύτερη σκακιέρα, πλοήγηση κινήσεων με τη ροδέλα του ποντικιού πάνω στη σκακιέρα, 1-click διαγραφή σχολίου κίνησης, ανανεωμένος οδηγός γνωριμίας και αθόρυβη ενημέρωση Windows στο κλείσιμο με branded παράθυρο προόδου.',
              en: 'New moves-below-the-board layout (including stacked view for PDF Study), optional hide game header toggle for a larger board, mouse wheel move navigation over the board, 1-click move comment deletion, refreshed welcome guide, and silent Windows updates on exit with a branded update progress window.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '4.1.0',
    date: { el: 'Δεκέμβριος 2026', en: 'December 2026' },
    headline: {
      el: 'Ruru Chess 4.1: Παγκόσμιο Screen Snip, macOS/Linux Scan Packs, UI Zoom & Βελτιώσεις Βιβλίων',
      en: 'Ruru Chess 4.1: Global Screen Snip, macOS/Linux Scan Packs, UI Zoom & Book Reader Upgrades',
    },
    subtitle: {
      el: 'Κόψε διαγράμματα ή κινήσεις από οπουδήποτε στην οθόνη (ακόμα και σε πολλές σελίδες), κατέβασε το Scan Pack και σε Linux ή Apple Silicon, ρύθμισε το UI Zoom, την παρτιτούρα, τις καρτέλες και το βάθος ευρετηρίου θέσεων.',
      en: 'Snip chess diagrams or moves from anywhere on your screen (including across multiple pages), install the Scan Pack on Linux and Apple Silicon, customize UI Zoom, notation styling, top tabs, and position index depth.',
    },
    devNote: [
      {
        el: 'Γεια σε όλους! Πήρα πάρα πολύ feedback τις τελευταίες μέρες, οπότε αποφάσισα να διορθώσω αρκετά πράγματα και να προσθέσω νέες λειτουργίες που κάνουν την εμπειρία σας ακόμα καλύτερη. Σε αυτή την ενημέρωση θα βρείτε το νέο παγκόσμιο Screen Snip (με αιωρούμενη μπάρα για πολλές σελίδες), ανανεωμένες Ρυθμίσεις οργανωμένες σε καθαρές κατηγορίες, UI Zoom και μορφοποίηση παρτιτούρας, επιλογή ορατών καρτελών, ξεχωριστές ρυθμίσεις παραθύρων για βάσεις και παρτίδες, επιλογή βάθους ευρετηρίου θέσεων και διορθώσεις για Linux Wayland/COSMIC.',
        en: 'Hello all! I got a lot of feedback in the last few days, so I decided to fix a few things and add some new features that make your experience better. In this update you get the new Global Screen Snip (with a floating multi-page bar so you can scroll between pages), reorganized Settings split into clear categories, UI Zoom and custom notation styling, cleaner top tabs, separate window settings for databases and games, a position index depth selector, and Linux Wayland/COSMIC fixes.',
      },
      {
        el: 'Επίσης, πολλοί από εσάς σε Linux και macOS δείξατε μεγάλο ενδιαφέρον για την ανάγνωση σκαναρισμένων βιβλίων και διαγραμμάτων, οπότε αυτή η ενημέρωση δεν μπορούσε να περιμένει. Το Scan Pack είναι πλέον διαθέσιμο και για Linux (x64 & arm64) και για Apple Silicon Mac (απλώς πατήστε πρώτα το κουμπί εγκατάστασης στην καρτέλα «Βιβλία»), μαζί με το εγγενές macOS Vision OCR και τη γερμανική σημειογραφία χάρη στον R. L., καθώς και 17 διορθώσεις βιβλίων και OCR από τον @DarcioAlberico.',
        en: 'Also, many of you on Linux and macOS were really interested in the Book to Database reader for scanned books and diagrams, so this update could not wait. I brought the Scan Pack to Linux (x64 & arm64) and Apple Silicon Macs as well (you just need to click the install button inside the Books tab first), alongside built-in native macOS Vision OCR and German piece notation thanks to R. L., plus 17 book and OCR fixes from @DarcioAlberico.',
      },
      {
        el: 'Ευχαριστώ πολύ όλους για το feedback και όσους επιλέξατε το Ruru Chess. Αν θέλετε να στηρίξετε το έργο, ένα αστεράκι στο GitHub και μια εγγραφή στο κανάλι στο YouTube (όπου ανεβαίνουν σύντομοι οδηγοί, μαζί με το Part 4 για Opponent Prep και OTB Τουρνουά) βοηθούν πραγματικά πολύ!',
        en: 'Thank you so much for all the feedback and to everyone who chose Ruru Chess. If you want to support the project, a star on GitHub or subscribing to the YouTube channel (where I post short guides, including Part 4 on Opponent Prep and OTB Tournaments) really helps!',
      },
    ],
    highlights: [
      {
        icon: 'db',
        title: { el: 'Παγκόσμιο Screen Snip (πολλές σελίδες)', en: 'Global Screen Snip (multi-page)' },
        desc: {
          el: 'Κόψε διαγράμματα ή κινήσεις από browser, YouTube, Lichess, Chess.com, Kindle ή PDF, με μικρή αιωρούμενη μπάρα για scroll σε έως 8 σελίδες.',
          en: 'Capture diagrams or moves from your browser, YouTube, Lichess, Chess.com, Kindle, or any PDF, with a floating mini-bar to scroll across up to 8 pages.',
        },
      },
      {
        icon: 'db',
        title: { el: 'macOS Vision OCR, Linux/Mac Scan Packs & Βιβλία', en: 'macOS Vision OCR, Linux/Mac Scan Packs & Books' },
        desc: {
          el: 'Εγγενές macOS Vision OCR, νέα Scan Packs για Linux (x64/arm64) και Apple Silicon, γερμανική σημειογραφία και 17+ βελτιώσεις στον Book Parser.',
          en: 'Native macOS Vision OCR, new Scan Packs for Linux (x64/arm64) and Apple Silicon, German piece notation, and 17+ Book Parser and OCR improvements.',
        },
      },
      {
        icon: 'app',
        title: { el: 'UI Zoom, Παρτιτούρα & Καθαρές Καρτέλες', en: 'UI Zoom, Notation Styling & Cleaner Tabs' },
        desc: {
          el: 'Κλίμακα 90% έως 150% (Ctrl/Cmd + / - / 0), γραμματοσειρά/χρώμα σχολίων, επιλογή ορατών καρτελών και ξεχωριστή ρύθμιση παραθύρων για βάσεις vs παρτίδες.',
          en: '90% to 150% interface scaling (Ctrl/Cmd + / - / 0), custom comment font/size/color, top tab visibility controls, and separate window settings for databases vs games.',
        },
      },
      {
        icon: 'db',
        title: { el: 'Βάθος Ευρετηρίου Θέσεων & Linux Fixes', en: 'Position Index Depth & Linux Fixes' },
        desc: {
          el: 'Επιλογή βάθους ευρετηρίου ανά βάση (έως ολόκληρη παρτίδα) με εκτίμηση χώρου δίσκου, συν ομαλό άνοιγμα και καθαρό κλείσιμο παραθύρων σε Linux Wayland/COSMIC.',
          en: 'Choose position index depth per database (up to full games) with a live disk size estimate, plus smooth window opening and clean shutdown on Linux Wayland/COSMIC.',
        },
      },
    ],
    sections: [
      {
        category: 'db',
        title: { el: 'Βιβλία, OCR & Παγκόσμιο Screen Snip', en: 'Books, OCR & Global Screen Snip' },
        items: [
          {
            kind: 'new',
            title: { el: 'Παγκόσμιο απόκομμα οθόνης (Screen Snip) με πολλαπλές σελίδες', en: 'Global Desktop Screen Snip with multi-page bar' },
            desc: {
              el: 'Πάτησε το εικονίδιο αποκόμματος στην πάνω μπάρα ή στη σκακιέρα για να κόψεις διάγραμμα ή κινήσεις από οποιοδήποτε παράθυρο. Περιλαμβάνει διακόπτη «Πολλές σελίδες» με αιωρούμενη μπάρα για ελεύθερο scroll (έως 8 αποκόμματα), αυτόματη αντιστροφή dark mode, ανάγνωση πινάκων 2 στηλών (Lichess, Chess.com, broadcasts) και ενίσχυση λεπτών φιγουρινιών σε οθόνες 1080p.',
              en: 'Click the Screen Snip icon in the top bar or board toolbar to snip diagrams or moves from any window. Includes a Multi-page toggle with a compact floating bar so you can scroll freely (up to 8 snips), dark-mode auto-invert, 2-column move-table support (Lichess, Chess.com, live broadcasts), and thin-figurine contrast boost for 1080p screens.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Scan Pack για Linux (x64 & arm64) και Apple Silicon (macOS arm64)', en: 'Scan Pack for Linux (x64 & arm64) and Apple Silicon (macOS arm64)' },
            desc: {
              el: 'Το προαιρετικό πακέτο σκαναρισμένων βιβλίων και αναγνώρισης διαγραμμάτων-εικόνων είναι πλέον διαθέσιμο για λήψη μέσα από την εφαρμογή και σε Linux x64/arm64 και macOS Apple Silicon (εκτός από Windows).',
              en: 'The optional scanned-book and diagram-recognition Scan Pack is now available to download inside the app on Linux x64/arm64 and macOS Apple Silicon as well as Windows.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Εγγενές macOS Vision OCR & Γερμανική σημειογραφία (R. L.)', en: 'Native macOS Vision OCR & German piece notation (R. L.)' },
            desc: {
              el: 'Ενσωματωμένο εγγενές OCR στο macOS μέσω Apple Vision/PDFKit για σκαναρισμένα PDF χωρίς έξτρα λήψεις, καθώς και αναγνώριση γερμανικών γραμμάτων κομματιών (K, D, T, L, S) σε PDF και EPUB.',
              en: 'Built-in native macOS OCR via Apple Vision/PDFKit for scanned PDFs with no extra downloads, plus German piece notation (K, D, T, L, S) in PDFs and EPUBs.',
            },
          },
          {
            kind: 'improved',
            fromUsers: true,
            title: { el: 'Καλύτερος διαχωρισμός παρτίδων στον Book Parser', en: 'Better game splitting in Book to Database' },
            desc: {
              el: 'Αναγνωρίζει πλέον αριθμημένες κεφαλίδες («GAME ONE» κ.λπ.), αρχικά παικτών και στις δύο πλευρές, μορφές «vs.» σε 3 γραμμές, βιβλία τύπου New In Chess («Game:», «HISTORICAL PARALLEL»), μεγαλύτερες εισαγωγές πριν το 1. και πίνακες 2 στηλών χωρίς τελείες.',
              en: 'Now recognizes spelled-out game headers ("GAME ONE", etc.), player initials on both sides, 3-line "vs." headers, New In Chess style headers ("Game:", "HISTORICAL PARALLEL"), longer introductions before move 1, and dotless 2-column move tables.',
            },
          },
          {
            kind: 'fix',
            title: { el: '17 βελτιώσεις OCR και ανάλυσης βιβλίων (@DarcioAlberico)', en: '17 OCR and book-parsing fixes (@DarcioAlberico)' },
            desc: {
              el: 'Πιο αξιόπιστη ανάγνωση σπασμένων κινήσεων ανάμεσα σε γραμμές ή παραγράφους, στήλες σκαναρισμένων σελίδων, λεζάντες και συντεταγμένες διαγραμμάτων, μικτό ροκέ (0-O), σύμβολα αξιολόγησης (□, ⊙, +−/−+), προαγωγές και αμφίσημες κινήσεις με φιγουρίνια.',
              en: 'More reliable handling of moves split across lines or paragraphs, scanned multi-column pages, diagram captions and coordinates, mixed castling (0-O), evaluation symbols (□, ⊙, +−/−+), promotions, and disambiguated figurine moves.',
            },
          },
        ],
      },
      {
        category: 'db',
        title: { el: 'Βάσεις Δεδομένων & Αναφορά', en: 'Databases & Reference' },
        items: [
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Επιλογή βάθους ευρετηρίου θέσεων (12 έως ολόκληρη παρτίδα)', en: 'Position index depth selector (12 moves to full game)' },
            desc: {
              el: 'Ρύθμισε πόσες κινήσεις ευρετηριάζει κάθε βάση (12, 20, 30, 40, 60 κινήσεις ή ολόκληρη παρτίδα) με ζωντανή εκτίμηση μεγέθους δίσκου, από το κουμπί «Ευρετήριο» στη βάση, το δεξί κλικ στη Βιβλιοθήκη ή απευθείας από την καρτέλα «Αναφορά».',
              en: 'Choose how deep each database position index goes (12, 20, 30, 40, 60 moves, or whole game) with a live disk size estimate, directly from the Index button in a database, right-click in Library, or the Reference tab header.',
            },
          },
          {
            kind: 'fix',
            fromUsers: true,
            title: { el: 'Διόρθωση ενικού/πληθυντικού («1 παρτίδα» / «1 game»)', en: 'Singular/plural game count fix ("1 game")' },
            desc: {
              el: 'Σωστή εμφάνιση του μετρητή όταν μια βάση ή αναζήτηση έχει ακριβώς 1 παρτίδα.',
              en: 'Displays "1 game" cleanly instead of "1 games" when a database or search result has a single game.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Εμφάνιση, Προσβασιμότητα & Πλατφόρμες', en: 'UI, Accessibility & Platforms' },
        items: [
          {
            kind: 'improved',
            title: { el: 'Ανανεωμένες Ρυθμίσεις σε καθαρές κατηγορίες', en: 'Reorganized Settings with clear categories' },
            desc: {
              el: 'Οι Ρυθμίσεις χωρίστηκαν σε 9 ξεκάθαρες ενότητες με πλευρικό μενού γρήγορης πλοήγησης (Εμφάνιση & Γλώσσα, Παρτιτούρα, Σκακιέρα, Παράθυρα & Καρτέλες, Ήχος, Βάσεις & Online, Μηχανές, Σύστημα, Σχετικά) και διορθώθηκε η ευθυγράμμιση των checkboxes και της διάταξης.',
              en: 'Settings are now organized into 9 clear sections with a quick-jump sidebar (Appearance & Language, Notation, Board, Windows & Tabs, Sound, Databases & Online, Engines, System, About), alongside balanced 2-column layout and checkbox sizing fixes.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'UI Zoom (90% έως 150%) & Συντομεύσεις', en: 'UI Zoom (90% to 150%) & Shortcuts' },
            desc: {
              el: 'Μεγέθυνε ή μίκρυνε όλη τη διεπαφή από τις Ρυθμίσεις ή άμεσα με Ctrl/Cmd + / - / 0 για πιο άνετη ανάγνωση.',
              en: 'Scale the entire interface from Settings or on the fly with Ctrl/Cmd + / - / 0 for easier reading.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Μορφοποίηση σχολίων παρτιτούρας', en: 'Notation & comment styling' },
            desc: {
              el: 'Επιλογή γραμματοσειράς, μεγέθους και χρώματος για τα σχόλια στην παρτιτούρα μέσα από τις Ρυθμίσεις.',
              en: 'Customize the font family, size, and color of move comments in Settings.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Επιλογή ορατών καρτελών & Ξεχωριστές ρυθμίσεις παραθύρων', en: 'Top tab visibility & Split window settings' },
            desc: {
              el: 'Κρύψε όποιες μόνιμες καρτέλες της πάνω γραμμής δεν χρησιμοποιείς (τα Patch Notes εξακολουθούν να εμφανίζονται 1 φορά σε κάθε νέα ενημέρωση με κουμπί κλεισίματος), και διάλεξε ξεχωριστά αν οι βάσεις και οι παρτίδες ανοίγουν σε καρτέλες ή νέο παράθυρο.',
              en: 'Hide unused permanent tabs from the top bar (Patch Notes still show once after each update with a quick close button), and choose separately whether databases and games open in tabs or new windows.',
            },
          },
          {
            kind: 'fix',
            fromUsers: true,
            title: { el: 'Διορθώσεις Linux Wayland/COSMIC & διαγνωστικά Windows', en: 'Linux Wayland/COSMIC fixes & Windows diagnostics' },
            desc: {
              el: 'Τα νέα παράθυρα στο Linux (Fedora COSMIC / Wayland) εμφανίζονται αμέσως χωρίς να μένουν κρυμμένα και η εφαρμογή κλείνει καθαρά χωρίς διεργασίες στο παρασκήνιο. Προστέθηκε επίσης καταγραφή σφαλμάτων (errors.log) και επιλογή απενεργοποίησης GPU στις Ρυθμίσεις.',
              en: 'New windows on Linux (Fedora COSMIC / Wayland) now show immediately instead of staying hidden, and the app shuts down cleanly with no background processes left behind. Added crash logging (errors.log) and a Disable GPU acceleration toggle in Settings.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '4.0.0',
    date: { el: 'Δεκέμβριος 2026', en: 'December 2026' },
    headline: {
      el: 'Ruru Chess 4.0: OTB Τουρνουά, Πλήρης Ανάλυση με Προπονητή & macOS / Linux',
      en: 'Ruru Chess 4.0: OTB Tournaments, Full Game Review with Coach & macOS / Linux',
    },
    subtitle: {
      el: 'Βρες τουρνουά OTB με εξατομικευμένα παράβολα και προσφορές, ανέλυσε ολόκληρες παρτίδες με τον Ruru Coach, μελέτησε βιβλία EPUB δίπλα στη σκακιέρα, απόλαυσε πιο ομαλή σκακιέρα με νέα θέματα (και το Χριστουγεννιάτικο) και τρέξε το Ruru και σε macOS & Linux.',
      en: 'Find OTB tournaments with personalised entry fees and offers, review full games with Ruru Coach, study EPUB books side by side with the board, enjoy a smoother GPU-accelerated board with new themes (including Christmas), and run Ruru on macOS & Linux too.',
    },
    devNote: [
      {
        el: 'Γεια σε όλους! Πέρασε λίγος καιρός. Την προηγούμενη εβδομάδα έβγαλα πολλές ενημερώσεις στη σειρά, οπότε ήθελα να σας δώσω λίγο χρόνο να χαλαρώσετε και να χαρείτε την εφαρμογή. Κάπως έτσι θα συνεχίσουμε λογικά και από εδώ και πέρα, όσο δεν υπάρχουν επείγοντα bugs που πρέπει να φτιαχτούν άμεσα.',
        en: 'Hello everyone! It’s been a little while. Last week I pushed several updates in a row, so I wanted to give you some time to relax and enjoy the app. That’s likely the pace I’ll keep going forward as long as there are no urgent bugs that need fixing.',
      },
      {
        el: 'Σε αυτή την έκδοση 4.0, το Ruru Chess είναι πλέον διαθέσιμο και για macOS και Linux χάρη στο μεγάλο ενδιαφέρον που δείξατε, μαζί με αρκετές διορθώσεις και βελτιώσεις (ειδικά στα εργαλεία των Βιβλίων, που σας προτείνω πραγματικά να δοκιμάσετε). Βελτιώθηκε επίσης πολύ η Πλήρης Ανάλυση (που πλέον βρίσκεται δίπλα στην Αναφορά στο πάνελ ανάλυσης) για να αναλύετε τις παρτίδες σας τοπικά με καθαρές εξηγήσεις, γιατί ξέρω ότι πολλοί δεν θέλετε απλώς να διαβάζετε ξερές κινήσεις μηχανής. Έδωσα επίσης μεγάλη προσοχή στην εμφάνιση: στις Ρυθμίσεις θα βρείτε νέα, καθαρά θέματα, νέα ξύλινη σκακιέρα, καθώς και ένα προαιρετικό Χριστουγεννιάτικο θέμα. Μπορείτε επίσης να ενεργοποιήσετε απαλό χιόνι από τις Ρυθμίσεις (και να το ανοιγοκλείνετε όποτε θέλετε από τη νιφάδα πάνω δεξιά όσο είναι ενεργό). Πέρα από αυτά, προστέθηκε η νέα καρτέλα «OTB Τουρνουά» για να βρίσκουν οι παίκτες τα κατάλληλα τουρνουά με φίλτρα για παράβολα, εκπτώσεις ξενοδοχείου, early-bird, τίτλους, ημερομηνίες, χώρες και πολλά ακόμη. Προς το παρόν καλύπτει κυρίως ευρωπαϊκές χώρες, αλλά με τον καιρό θα επεκτείνεται.',
        en: 'In this 4.0 release, Ruru Chess is now available for macOS and Linux in response to all the interest you’ve shown, along with plenty of bug fixes and improvements (especially in the Books tools, which I really recommend trying). I also upgraded Full Analysis (now right next to Reference in the analysis panel) so you can review your games locally with clear explanations instead of just reading raw engine lines. On the visual side, I gave the UI a lot of care: you’ll find several new clean themes in Settings, a new default wood board, plus an optional Christmas theme. You can also turn on gentle falling snow from Settings (and toggle it anytime from the snowflake icon near the top right while it’s active). On top of all that, there is a brand-new OTB Tournaments tab to help OTB players find the right events by entry fees, hotel discounts, early-bird deadlines, titles, dates, countries, and more. Right now it mainly covers European countries, and it will keep expanding over time.',
      },
      {
        el: 'Αν θέλετε να στηρίξετε το Ruru Chess, ο καλύτερος τρόπος να βοηθήσετε αυτή τη στιγμή είναι ένα αστεράκι στο GitHub και μια εγγραφή στο κανάλι μας στο YouTube (όπου ανεβάζω σύντομα βίντεο-οδηγούς για το πώς δουλεύουν όλα). Κάθε αστεράκι, εγγραφή και κοινοποίηση βοηθάει πραγματικά να φτάσει το Ruru σε περισσότερους σκακιστές!',
        en: 'If you’d like to support Ruru Chess, the best way to help right now is to star the repository on GitHub and subscribe to our YouTube channel (where I post short video guides showing how everything works). Every star, sub, and share genuinely helps reach more chess players!',
      },
    ],
    highlights: [
      {
        icon: 'prep',
        title: { el: 'OTB Τουρνουά & Scouting', en: 'OTB Tournaments & Scouting' },
        desc: {
          el: 'Ζωντανός κατάλογος τουρνουά με το δικό σου παράβολο, φίλτρο «Προσφορές για μένα» (διαμονή, εκπτώσεις, έπαθλα γυναικών), εξαγωγή ημερολογίου .ics και τοπικό scouting από .xlsx του Chess-Results.',
          en: 'Live tournament catalog with your personal entry fee, “Offers for me” filter (free stay, hotel discounts, women’s prizes), .ics calendar export, and local scouting from Chess-Results .xlsx files.',
        },
      },
      {
        icon: 'training',
        title: { el: 'Πλήρης Ανάλυση & Ruru Coach', en: 'Full Game Review & Ruru Coach' },
        desc: {
          el: 'Παράλληλη ανάλυση παρτίδας δύο περασμάτων με γράφημα αξιολόγησης, κάρτα Ruru Coach, «Ιστορία παρτίδας», σήματα ποιότητας στη σκακιέρα και εξάσκηση στα δικά σου λάθη.',
          en: 'Two-pass parallel game review with live evaluation graph, Ruru Coach card, Game Story summary, board quality badges, and practice from your own mistakes.',
        },
      },
      {
        icon: 'app',
        title: { el: 'macOS & Linux', en: 'macOS & Linux' },
        desc: {
          el: 'Το Ruru Chess βγαίνει πλέον πέρα από τα Windows: εγγενές πακέτο macOS (.dmg) με ενσωματωμένο Node 24 και πλήρης υποστήριξη Linux (φάκελοι XDG, Stockfish, Lc0, εγγενείς διάλογοι).',
          en: 'Ruru Chess now goes beyond Windows: native macOS package (.dmg) with bundled Node 24, plus full Linux support (XDG folders, Stockfish, Lc0, native file dialogs).',
        },
      },
      {
        icon: 'db',
        title: { el: 'Μελέτη EPUB & καλύτερο OCR', en: 'Study EPUB books & sharper OCR' },
        desc: {
          el: 'Άνοιξε βιβλία EPUB (χωρίς DRM) απευθείας δίπλα στη σκακιέρα, μαζί με νέο τοπικό ταξινομητή συμβόλων κομματιών (ONNX) και πολύ καλύτερη ανάγνωση σκαναρισμένων βιβλίων.',
          en: 'Open DRM-free EPUB books directly next to the board, alongside a new local ONNX figurine classifier and much better scanned-book reading.',
        },
      },
    ],
    sections: [
      {
        category: 'prep',
        title: { el: 'OTB Τουρνουά', en: 'OTB Tournaments' },
        items: [
          {
            kind: 'new',
            title: { el: 'Νέα καρτέλα «OTB Τουρνουά»', en: 'New “OTB Tournaments” tab' },
            desc: {
              el: 'Ζωντανός κατάλογος σκακιστικών τουρνουά OTB με αναζήτηση χωρίς τόνους, επιλογέα χωρών και ηπείρων, φίλτρα μήνα/ημερομηνίας, ρυθμού χρόνου, FIDE rated, μέγιστου παραβόλου, ελάχιστων επάθλων, 1ου επάθλου, νόρμας, κατηγοριών Elo/ηλικίας, σύντομων τουρνουά (έως 3 μέρες) και μετατροπή σε 79 νομίσματα. Τα ολοκληρωμένα και ήδη ξεκινήσαντα τουρνουά κρύβονται έξυπνα από προεπιλογή, ενώ τα εν εξελίξει έχουν δική τους σήμανση.',
              en: 'Live OTB chess tournament catalog with accent-insensitive search, country and region picker, filters for month or date, time control, FIDE rated, max entry fee, minimum prizes, 1st prize, norms, rating and age categories, short events (up to 3 days), and conversion across 79 currencies. Finished and already-started events are hidden cleanly by default, while ongoing events are clearly marked.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Τοπικό προφίλ, παράβολο για μένα & «Προσφορές για μένα»', en: 'Local profile, personal entry fee & “Offers for me”' },
            desc: {
              el: 'Βάλε τοπικά το Elo, τον τίτλο FIDE, την ηλικία και το φύλο σου (μένουν μόνο στον υπολογιστή σου): κάθε κάρτα υπολογίζει αυτόματα το δικό σου παράβολο (με early-bird προθεσμίες), τα τμήματα και τα έπαθλα που σου ταιριάζουν (εξαιρώντας τμήματα άλλης ηλικίας/φύλου, blitz/rapid παράλληλα ή κλειστά νόρμας), καθώς και φίλτρο/ταξινόμηση «Προσφορές για μένα» (δωρεάν συμμετοχή, δωρεάν διαμονή με όρια θέσεων, εκπτώσεις ξενοδοχείου και έπαθλα γυναικών).',
              en: 'Set your Elo, FIDE title, age, and gender locally (nothing leaves your device): each card automatically calculates your personal entry fee (including early-bird deadlines), matching sections and prizes (excluding unrelated age, women-only, side blitz/rapid, or closed norm sections), plus an “Offers for me” filter and sort (free entry, free accommodation with limited-spot notes, hotel discounts, and women’s prizes).',
            },
          },
          {
            kind: 'new',
            title: { el: 'Αγαπημένα, ημερολόγιο (.ics) & προκηρύξεις', en: 'Favourites, calendar export (.ics) & brochures' },
            desc: {
              el: 'Κράτησε αγαπημένα τουρνουά, εξήγαγε αρχείο ημερολογίου .ics με υπενθύμιση προθεσμίας, άνοιξε γρήγορα την προκήρυξη, μετάφραση Google, χάρτη ή Chess-Results, και δες το πρωτότυπο απόσπασμα της προκήρυξης μέσα στην κάρτα του τουρνουά.',
              en: 'Bookmark favourite tournaments, export .ics calendar files with deadline reminders, jump straight to the brochure, Google Translate, map, or Chess-Results, and read the original brochure excerpt inside the tournament details.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Τοπικό Scouting από Chess-Results (.xlsx)', en: 'Local Chess-Results (.xlsx) scouting' },
            desc: {
              el: 'Φόρτωσε τοπικά το αρχείο λίστας εκκίνησης (.xlsx) από το Chess-Results για να δεις αμέσως στατιστικά τουρνουά (κατανομή Elo, τίτλων, μέσο όρο) και να προετοιμαστείς εναντίον αντιπάλων χωρίς να ανεβαίνουν δεδομένα πουθενά.',
              en: 'Load a Chess-Results starting list (.xlsx) locally to see instant field statistics (Elo distribution, titles, averages) and scout opponents with zero data leaving your computer.',
            },
          },
        ],
      },
      {
        category: 'training',
        title: { el: 'Πλήρης Ανάλυση & Ruru Coach', en: 'Full Game Review & Ruru Coach' },
        items: [
          {
            kind: 'new',
            title: { el: 'Νέο πάνελ Πλήρους Ανάλυσης με παράλληλη μηχανή 2 περασμάτων', en: 'New Full Analysis panel with two-pass parallel engine' },
            desc: {
              el: 'Η Πλήρης Ανάλυση μεταφέρθηκε σε δικό της πάνελ δίπλα στην «Αναφορά» και τρέχει έως και 4× πιο γρήγορα με παράλληλες διεργασίες μηχανής και 2ο βαθύτερο πέρασμα στις κρίσιμες κινήσεις. Διαλέγεις Γρήγορη, Ισορροπημένη ή Βαθιά ανάλυση (και πλευρά), με άμεση διακοπή (Stop) και καθαρή σημειογραφία.',
              en: 'Full Analysis now lives in its own panel right next to Reference and runs up to 4× faster using a parallel engine pool with a deeper second pass on key moments. Choose Fast, Balanced, or Deep presets (and side), with instant Stop and clean notation.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Ζωντανός Ruru Coach (100% τοπικά, επαληθευμένα σχόλια)', en: 'Live Ruru Coach (100% local, verified comments)' },
            desc: {
              el: 'Νέα προβολή «Προπονητής» που σε ακολουθεί σε κάθε κίνηση της παρτίδας με καθαρές εξηγήσεις σε Ελληνικά και Αγγλικά βασισμένες σε στοιχεία που ελέγχονται πάνω στη σκακιέρα (ματ, πιρούνι, κάρφωμα, σουβλάκι, εκτεθειμένο κομμάτι, ανοιχτή στήλη, 7η γραμμή, περασμένο πιόνι, χαμένες απειλές κ.ά.), μαζί με «Επόμενη κρίσιμη» και «Δες τη γραμμή / + Βαριάντα».',
              en: 'New Coach view that follows every main-line move with clear Greek and English explanations verified directly on the board (mate, fork, pin, skewer, hanging piece, open file, 7th rank, passed pawn, ignored threats, and more), alongside “Next critical” and “Show line / + Variation”.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Σύνοψη, Ιστορία Παρτίδας, ζωντανό γράφημα & Εξάσκηση στα λάθη μου', en: 'Summary, Game Story, live eval graph & Mistake practice' },
            desc: {
              el: 'Προβολή «Σύνοψη» με ακρίβεια ανά φάση (άνοιγμα, μέσο, φινάλε), ACPL, μετρητές συμβόλων με κλικ, «Ιστορία της παρτίδας» (ανατροπές, χαμένο πλεονέκτημα, κρίσιμο λάθος), κάρτα Ruru, ζωντανό γράφημα αξιολόγησης με διαχωριστικά φάσεων και κουμπί «Εξάσκηση στα λάθη μου».',
              en: 'Summary view with per-phase accuracy (opening, middlegame, endgame), ACPL, clickable move-class counters, a Game Story recap (turnarounds, lost advantage, costliest error), Ruru summary card, a live evaluation graph with phase dividers, and one-click “Practise my mistakes”.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Νέα σήματα στη σκακιέρα, βέλη ανάλυσης & χρωματιστές κινήσεις', en: 'Board quality badges, analysis arrows & coloured moves' },
            desc: {
              el: 'Διακριτά εικονίδια κλάσης πάνω στη σκακιέρα (!!, !, ★, βιβλίο, ?!, ?, ??, χαμένη νίκη, και το νέο τιρκουάζ □ για τη μόνη κίνηση) μαζί με βέλη ανάλυσης (πράσινο καλύτερη κίνηση, πορτοκαλί απειλή, τιρκουάζ καλή κίνηση) που ανοιγοκλείνουν από το μενού «Προβολή». Στη σημειογραφία οι κινήσεις έχουν διακριτό χρωματισμό ευανάγνωστο σε όλα τα θέματα.',
              en: 'Distinct move-class tiles on the board (!!, !, ★, book, ?!, ?, ??, missed win, and the new teal □ only-move badge) plus analysis arrows (green best move, orange threat, teal good move), both toggleable from View. Notation moves feature readable tinted badges across light, dark, and patterned themes.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Χρόνοι ρολογιού & αξιολογήσεις στη σημειογραφία', en: 'Clock times & evaluations in notation' },
            desc: {
              el: 'Εμφάνισε ή κρύψε τους χρόνους ρολογιού ([%clk]) και τις αξιολογήσεις ([%eval]) από το μενού «Προβολή», τις Ρυθμίσεις ή το κουμπί ρολογιού (το γράφημα και τα tooltips συνεχίζουν να δουλεύουν κανονικά), ή αφαίρεσέ τους οριστικά από την παρτίδα με Undo.',
              en: 'Show or hide clock times ([%clk]) and evaluations ([%eval]) from View, Settings, or the clock button (tooltips and the eval graph keep working), or strip them cleanly from the game with Undo.',
            },
          },
        ],
      },
      {
        category: 'db',
        title: { el: 'Βιβλία & Βάσεις', en: 'Books & Databases' },
        items: [
          {
            kind: 'new',
            title: { el: 'Μελέτη βιβλίων EPUB δίπλα στη σκακιέρα', en: 'Study EPUB books next to the board' },
            desc: {
              el: 'Τα βιβλία EPUB (χωρίς DRM) ανοίγουν πλέον απευθείας στο πάνελ μελέτης δίπλα στη σκακιέρα: μετατρέπονται 100% τοπικά σε σελιδοποιημένο PDF με disk cache, ώστε να έχεις γρήγορο ξανάνοιγμα, σελιδοδείκτες, διαγράμματα και Απόκομμα όπως στα PDF.',
              en: 'DRM-free EPUB books now open directly in the side-by-side study panel: they are converted 100% locally into a cached paginated PDF so you get fast reopening, bookmarks, diagram clicks, and Snip just like PDFs.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Νέος τοπικός ταξινομητής συμβόλων κομματιών (ONNX) & ελληνικά γράμματα', en: 'New local ONNX figurine classifier & Greek piece letters' },
            desc: {
              el: 'Ενσωματωμένο τοπικό μοντέλο ONNX αναγνωρίζει σύμβολα κομματιών από εικόνες και γραμματοσειρές χωρίς Unicode. Υποστηρίζονται επίσης ελληνικά γράμματα κομματιών (Ρ, Β, Π, Α, Ι) στα βιβλία, καθώς και πλήρες FEN (ροκέ, en passant, αριθμός κίνησης) για το «Από τη θέση της σκακιέρας».',
              en: 'A bundled local ONNX model identifies piece figurines from scans and non-Unicode fonts. Greek piece letters (Ρ, Β, Π, Α, Ι) are now parsed in books, and “From current board position” preserves full FEN (castling, en passant, move number).',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Μεγάλο άλμα στο OCR σκαναρισμένων βιβλίων & στο Απόκομμα (Snip)', en: 'Major scanned-book OCR & Snip upgrades' },
            desc: {
              el: 'Πολύ καλύτερη ανίχνευση έντονων κινήσεων, διπλών/τετραπλών στηλών, κεφαλίδων παρτίδων και πλέγματος διαγραμμάτων, διόρθωση λαθών OCR, επανένωση παρτίδων που σπάνε από διαγράμματα, αυτόματη εναλλακτική από εικόνα στο Snip όταν το κείμενο του PDF έχει αδιάβαστα figurines, και πιο καθαρό κουμπί λήψης του πακέτου σκαναρισμένων.',
              en: 'Sharper detection of bold mainlines, multi-column spreads, game headers, and diagram grids, stronger OCR move recovery, rejoining of games split by diagrams, automatic image fallback in Snip when PDF text has unreadable figurines, and a clearer download CTA for the scanned-book reader pack.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Χειροκίνητος συγχρονισμός «Οι παρτίδες μου»', en: 'Manual sync for “My Games”' },
            desc: {
              el: 'Νέο κουμπί «Συγχρονισμός Lichess / Chess.com» στη Βιβλιοθήκη, μέσα στη βάση «Οι παρτίδες μου» και στις Ρυθμίσεις (έως 1 φορά το λεπτό, με αντίστροφη μέτρηση), που ανανεώνει αμέσως όλα τα ανοιχτά παράθυρα.',
              en: 'New “Sync Lichess / Chess.com” button in the Library card, inside “My Games”, and in Settings (up to once per minute, with countdown), refreshing every open window automatically.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'macOS & Linux', en: 'macOS & Linux' },
        items: [
          {
            kind: 'new',
            title: { el: 'Επίσημη υποστήριξη macOS (Apple Silicon & Intel)', en: 'Official macOS support (Apple Silicon & Intel)' },
            desc: {
              el: 'Εγγενές πακέτο Ruru Chess.app / .dmg με ενσωματωμένο Node 24, λήψη Stockfish με ένα κλικ, χρήση εγκατεστημένου Lc0 (Homebrew / σύστημα), εγγενές μενού (Cmd+W, Cmd+M, Dock), εγγενείς διάλογους αρχείων και Finder, και σωστό .dmg στις ειδοποιήσεις ενημέρωσης.',
              en: 'Native Ruru Chess.app / .dmg package with bundled Node 24, one-click Stockfish download, system Lc0 support (Homebrew / PATH), native macOS menu (Cmd+W, Cmd+M, Dock), native file dialogs and Finder reveal, and per-platform update downloads.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Υποστήριξη Linux', en: 'Linux support' },
            desc: {
              el: 'Πλήρης συμβατότητα με φακέλους XDG (και ελληνικά ονόματα φακέλων), λήψη Stockfish για Linux, χρήση εγκατεστημένου Lc0, διάλογοι αρχείων μέσω Electron / zenity / kdialog, εκτελέσιμο 7za και καθαρό μήνυμα για σκαναρισμένα PDF εκτός Windows.',
              en: 'Full support for XDG folders (including localized folder names), Linux Stockfish downloads, system Lc0 discovery, native file dialogs via Electron / zenity / kdialog, executable 7za, and clear non-Windows messages for scanned PDFs.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Εμφάνιση, Ταχύτητα & Διορθώσεις', en: 'Appearance, Speed & Fixes' },
        items: [
          {
            kind: 'new',
            title: { el: '5 νέα pattern θέματα & νέα προεπιλεγμένη ξύλινη σκακιέρα', en: '5 new pattern themes & new default wood board' },
            desc: {
              el: 'Πέντε κλασικά pattern θέματα (Velvet, Baroque, Chesterfield, Tartan, Argyle) που καλύπτουν ομοιόμορφα όλες τις καρτέλες και υπο-οθόνες, νέα προεπιλεγμένη ξύλινη σκακιέρα με ισορροπημένο φωτισμό, καθαρότερες συντεταγμένες και προαιρετικό ξύλινο κάδρο (η παλιά μετονομάστηκε σε «Παλιό Ruru»), και ζωντανός συγχρονισμός ρυθμίσεων ανάμεσα στα παράθυρα.',
              en: 'Five classic pattern themes (Velvet, Baroque, Chesterfield, Tartan, Argyle) applied consistently across all tabs and views, a new default textured wood board with balanced brightness, sharper coordinates, and optional wood frame (the previous default is now “Old Ruru”), plus live settings sync across open windows.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Προαιρετικό Χριστουγεννιάτικο θέμα (Χειμωνιάτικη Νύχτα)', en: 'Optional Christmas theme (Winter Night)' },
            desc: {
              el: 'Χειροποίητο χειμωνιάτικο φόντο, ελατένιο γιορτινό κάδρο στη σκακιέρα και απαλό χιόνι σε ελαφρύ WebP + μονό canvas για ομαλή απόδοση, με κουμπί νιφάδας πάνω δεξιά για παύση ή επανέναρξη του χιονιού όποτε θέλεις.',
              en: 'Handcrafted winter night backdrop, evergreen board garland frame, and gentle falling snow rendered with lightweight WebP and a single canvas for smooth performance, plus a top-right snowflake button to pause or resume snow anytime.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Πολύ πιο ομαλή σκακιέρα (GPU) & ταχύτερη Βιβλιοθήκη', en: 'Silky-smooth GPU board & faster Library' },
            desc: {
              el: 'Οι κινήσεις και το σύρσιμο κομματιών τρέχουν πλέον με hardware-accelerated GPU animations (Web Animations API) και μηδενικά άσκοπα re-renders σε drag/hover. Η Βιβλιοθήκη ανοίγει πολύ πιο γρήγορα ακόμη και με 100+ βάσεις, και κόπηκαν οι περιττές επανασχεδιάσεις σε Βελτίωση, Σκακιέρα και OTB.',
              en: 'Piece slides and dragging now run on hardware-accelerated GPU animations (Web Animations API) with zero unnecessary re-renders on drag or hover. The Library renders smoothly even with 100+ databases, and wasted re-renders in Improve, Board, and OTB were eliminated.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Πιο ασφαλείς μηχανές & πιο σταθερό Watch Live', en: 'Safer engine installs & steadier Watch Live' },
            desc: {
              el: 'Γρήγορος έλεγχος μηχανής πριν την εγκατάσταση (αν κρασάρει ασύμβατη έκδοση, η παλιά μένει ανέπαφη), άμεση ανίχνευση κρασαρίσματος (SIGILL) και εμφάνιση του build του Stockfish (π.χ. BMI2 / AVX2) στις Ρυθμίσεις. Στο Watch Live προστέθηκε watchdog αδράνειας, πιο έξυπνες επανασυνδέσεις χωρίς να μηδενίζεται η παρτίδα και κουμπί «Ανανέωση».',
              en: 'Pre-install search checks ensure incompatible engine builds never overwrite a working engine, crashes (SIGILL) fail fast with clear errors, and Settings displays the Stockfish build (e.g. BMI2 / AVX2). Watch Live gains an idle watchdog, healthier reconnects that never wipe the live line, and a manual Refresh button.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Πλοήγηση με ↑ / ↓, μαθήματα φινάλε, εξωτερικοί σύνδεσμοι & OTB', en: 'Up/Down notation navigation, endgame lessons, external links & OTB fixes' },
            desc: {
              el: 'Τα βελάκια ↑ και ↓ κινούνται πλέον οπτικά ακριβώς στην από πάνω ή από κάτω κίνηση της σημειογραφίας (σε κύρια γραμμή και βαριάντες, ενώ αρχή/τέλος παρτίδας μένουν στα Home / End). Στα μαθήματα φινάλε το κείμενο έχει πλέον σταθερό ύψος δίπλα στη σκακιέρα ώστε το «Επόμενο» να μην μετακινείται. Διορθώθηκαν εξωτερικοί σύνδεσμοι με «&» στα Windows (χάρτες, Google Translate, FIDE Calendar) και σταμάτησε η συνεχής ανανέωση του OTB σε παλιό κατάλογο.',
              en: 'The Up and Down arrows now move visually straight to the move directly above or below in the notation (across mainline rows and variations, while Home / End jump to start and end of game). Endgame lessons now keep a fixed box height beside the board so “Next” never jumps around. Fixed external URLs containing “&” on Windows (Maps, Google Translate, FIDE Calendar) and stopped the OTB auto-refresh loop on stale catalogs.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '3.3.0',
    date: { el: 'Νοέμβριος 2026', en: 'November 2026' },
    headline: { el: 'Ruru Chess 3.3 — Η νέα καρτέλα «Βιβλία»', en: 'Ruru Chess 3.3 — The new Books tab' },
    subtitle: {
      el: 'Μελέτησε τα σκακιστικά σου βιβλία σε PDF δίπλα στη σκακιέρα, κάνε βάση βιβλία PDF και EPUB, ένωσε πολλές παρτίδες σε μία και ξεχώρισε με μια ματιά τις καλές και τις κακές κινήσεις από το χρώμα τους.',
      en: 'Study your chess books in PDF right next to the board, turn PDF and EPUB books into databases, merge many games into one, and tell good moves from bad ones at a glance by their colour.',
    },
    devNote: [
      {
        el: 'Πριν δεις τι νέο φέρνει η 3.3.0, μια ειλικρινής σκέψη: αφιέρωσα πολύ χρόνο και κόπο στην εισαγωγή βιβλίων, και όταν είδα πόσο πολύ την ξεχωρίσατε ενώ στην πράξη δεν ήταν ακόμα αρκετά καλή, με στεναχώρησε λίγο — ειδικά όσο υπάρχουν και οι υπόλοιπες λειτουργίες της εφαρμογής (βάσεις, προετοιμασία αντιπάλων, κοινή μελέτη με φίλους, εκπαίδευση, ανάλυση). Για να το ανταποδώσω, η ανάγνωση βιβλίων βελτιώθηκε πάρα πολύ (και με προσθήκη EPUB) και πρόσθεσα τη νέα «Μελέτη με PDF» δίπλα στη σκακιέρα, μαζί με διορθώσεις για αρκετά bugs που μου στείλατε. Χωρίς το feedback σας δεν θα είχε γίνει τίποτα από όλα αυτά — ένα μεγάλο ευχαριστώ σε όλους!',
        en: 'Before checking out what’s new in 3.3.0, an honest note: I put a lot of time and effort into the book importer, and seeing how many of you singled it out while it still wasn’t good enough really was a bit sad — especially alongside everything else in the app (databases, opponent prep, live shared study, training, analysis). To make up for it, book import has been dramatically improved (now with EPUB support too), and I built the brand-new side-by-side PDF Study mode, alongside fixes for several bugs you reported. None of this would have happened without your feedback — thank you all so much!',
      },
      {
        el: 'Αν θέλεις να στηρίξεις το Ruru, το καλύτερο που μπορείς να κάνεις για τώρα είναι να του βάλεις ένα αστεράκι στο GitHub. Και αν θέλεις να δεις πώς γίνονται τα πράγματα, ανεβάζω μικρά βίντεο-οδηγούς στο κανάλι μας στο YouTube.',
        en: 'If you want to support Ruru, the best thing you can do for now is to give it a star on GitHub. And if you want to see how things work, I post short tutorial videos on our YouTube channel.',
      },
    ],
    highlights: [
      {
        icon: 'db',
        title: { el: 'Μελέτη με PDF', en: 'Study a PDF' },
        desc: {
          el: 'Το βιβλίο ανοίγει σε πάνελ δίπλα στη σκακιέρα. Ένα κλικ σε διάγραμμα στήνει τη θέση του, και οι κινήσεις των σελίδων έρχονται κατευθείαν στη σκακιέρα. Όλα γίνονται στον υπολογιστή σου, χωρίς internet.',
          en: 'The book opens in a panel next to the board. One click on a diagram sets up its position, and the moves on the pages come straight to the board. Everything happens on your PC, with no internet.',
        },
      },
      {
        icon: 'db',
        title: { el: 'Βιβλία EPUB', en: 'EPUB books' },
        desc: {
          el: 'Το «Βιβλίο σε βάση» διαβάζει πια και βιβλία EPUB (χωρίς DRM): όλο το βιβλίο γίνεται βάση, κάθε παρτίδα με τις βαριάντες και τα σχόλιά της.',
          en: '“Book to database” now also reads EPUB books (without DRM): the whole book becomes a database, every game with its variations and comments.',
        },
      },
      {
        icon: 'db',
        title: { el: 'Συγχώνευση παρτίδων', en: 'Merge games' },
        desc: {
          el: 'Ένωσε πολλές παρτίδες σε μία, με όλες τις βαριάντες τους. Ιδανικό για κεφάλαια βιβλίων που χωρίστηκαν σε πολλές παρτίδες.',
          en: 'Combine many games into one, with all their variations. Ideal for book chapters that were split into many games.',
        },
      },
    ],
    sections: [
      {
        category: 'db',
        title: { el: 'Βιβλία', en: 'Books' },
        items: [
          {
            kind: 'new',
            title: { el: 'Νέα καρτέλα «Βιβλία»', en: 'New “Books” tab' },
            desc: {
              el: 'Τα σκακιστικά σου βιβλία έχουν πια δική τους καρτέλα στο κύριο παράθυρο, με δύο εργαλεία: «Μελέτη με PDF» και «Βιβλίο σε βάση (PDF / EPUB)».',
              en: 'Your chess books now have their own tab in the main window, with two tools: “Study a PDF” and “Book to database (PDF / EPUB)”.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Μελέτη με PDF', en: 'Study a PDF' },
            desc: {
              el: 'Το PDF ανοίγει σε πάνελ αριστερά από τη σκακιέρα, ψηφιακό ή σκαναρισμένο, και δουλεύει 100% offline. Με ένα κλικ βρίσκονται τα διαγράμματα της σελίδας, και ένα κλικ σε καθένα στήνει τη θέση του στη σκακιέρα. Αν κάποιο δεν βρεθεί, το κόβεις μόνος σου με το «Κόψε».',
              en: 'The PDF opens in a panel to the left of the board, digital or scanned, and works 100% offline. One click finds the diagrams on the page, and one click on any of them sets up its position on the board. If one is missed, cut it out yourself with “Crop”.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Εισαγωγή σελίδων', en: 'Import pages' },
            desc: {
              el: 'Οι κινήσεις μίας ή περισσότερων σελίδων (έως 20) έρχονται κατευθείαν στη σκακιέρα, ως παρτίδα με τις βαριάντες και τα σχόλιά της.',
              en: 'The moves of one or more pages (up to 20) come straight to the board, as a game with its variations and comments.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Απόκομμα', en: 'Snip' },
            desc: {
              el: 'Σύρε ορθογώνια γύρω από το κείμενο που θέλεις, ακόμη και σε διαδοχικές σελίδες, και φέρ’ το στη σκακιέρα. Το ψηφιακό κείμενο διαβάζεται όπως είναι, και όπου χρειάζεται η σελίδα διαβάζεται με OCR σε υψηλή ανάλυση (300 DPI). Με το «Από τη θέση της σκακιέρας» οι κινήσεις συνεχίζουν από τη θέση που έχεις ήδη στη σκακιέρα, π.χ. από ένα διάγραμμα.',
              en: 'Drag rectangles around the text you want, even across consecutive pages, and bring it to the board. Digital text is read as it is, and where needed the page is read with high-resolution OCR (300 DPI). With “From current board position”, the moves continue from the position already on the board, e.g. from a diagram.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Μόνο κινήσεις (χωρίς σχόλια)', en: 'Moves only (no comments)' },
            desc: {
              el: 'Στην «Εισαγωγή σελίδων» και στο «Απόκομμα» μπορείς να φέρεις μόνο τις κινήσεις, χωρίς τα σχόλια του βιβλίου.',
              en: 'In “Import pages” and “Snip” you can bring just the moves, without the book’s comments.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Σελιδοδείκτες με όνομα', en: 'Named bookmarks' },
            desc: {
              el: 'Βάλε όσους σελιδοδείκτες θέλεις («Ασκήσεις», «Λύσεις», «Κεφ. 3»…). Όταν πηγαίνεις σε έναν, το «← σ. X» σε γυρίζει στη σελίδα από όπου ήρθες.',
              en: 'Add as many bookmarks as you like (“Exercises”, “Solutions”, “Ch. 3”…). When you jump to one, “← p. X” takes you back to the page you came from.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Βάση μελέτης', en: 'Study database' },
            desc: {
              el: 'Κάθε PDF έχει τη δική του βάση. Το «Αποθήκευση & Νέα» γράφει εκεί την παρτίδα ή τη θέση της σκακιέρας και σου δίνει καθαρή σκακιέρα για την επόμενη, το «Αποθήκευση όλων» κρατά με μιας όλα τα διαγράμματα της σελίδας, και με τα ◀ ▶ ξαναβλέπεις όσα έχεις αποθηκεύσει.',
              en: 'Every PDF has its own database. “Save & New” writes the game or position on the board there and gives you a clean board for the next one, “Save all” keeps every diagram on the page in one go, and ◀ ▶ step through everything you have saved.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Βιβλία EPUB', en: 'EPUB books' },
            desc: {
              el: 'Το «Βιβλίο σε βάση» διαβάζει και αρχεία EPUB χωρίς DRM, εκτός από PDF.',
              en: '“Book to database” reads EPUB files without DRM, as well as PDFs.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Καλύτερη ανάγνωση σκαναρισμένων PDF', en: 'Better reading of scanned PDFs' },
            desc: {
              el: 'Τα σκαναρισμένα βιβλία διαβάζονται πιο σωστά, και τα διαγράμματα φινάλε δεν γυρίζουν πια κατά λάθος ανάποδα.',
              en: 'Scanned books are read more accurately, and endgame diagrams are no longer turned upside down by mistake.',
            },
          },
        ],
      },
      {
        category: 'db',
        title: { el: 'Βάσεις & Ανάλυση', en: 'Databases & Analysis' },
        items: [
          {
            kind: 'new',
            title: { el: 'Συγχώνευση παρτίδων', en: 'Merge games' },
            desc: {
              el: 'Διάλεξε παρτίδες στη λίστα και πάτα «Συγχώνευση παρτίδων…». Γίνονται μία νέα παρτίδα στην ίδια βάση: η πρώτη δίνει την κύρια γραμμή και οι άλλες μπαίνουν ως βαριάντες και υπο-βαριάντες. Οι αρχικές παρτίδες μένουν όπως ήταν.',
              en: 'Select games in the list and choose “Merge games…”. They become one new game in the same database: the first gives the main line and the others go in as variations and sub-variations. The original games stay as they were.',
            },
          },
          {
            kind: 'improved',
            fromUsers: true,
            title: { el: 'Καρτέλα «Ανοίγματα» της βάσης', en: 'The database “Openings” tab' },
            desc: {
              el: 'Κουμπί αναστροφής σκακιέρας, διπλό κλικ σε παρτίδα για να ανοίξει, και προαιρετική μηχανή. Η γραμμή και η αναστροφή μένουν όπως τις άφησες όταν πας στις «Παρτίδες» και γυρίσεις.',
              en: 'A flip-board button, double-click on a game to open it, and an optional engine. Your line and the board’s orientation stay as you left them when you go to “Games” and come back.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Δεξί κλικ στη λίστα παρτίδων', en: 'Right-click in the game list' },
            desc: {
              el: 'Διαγραφή, Επαναφορά, Αντιγραφή, Εξαγωγή και Αποστολή από το δεξί κλικ γίνονται πια αμέσως, με ένα κλικ, και πάντα στη σωστή παρτίδα.',
              en: 'Delete, Restore, Copy, Export and Send from the right-click menu now act straight away, with one click, and always on the right game.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Σκακιέρα & Σημειογραφία', en: 'Board & Notation' },
        items: [
          {
            kind: 'new',
            title: { el: 'Χρώματα στις αξιολογήσεις κινήσεων', en: 'Colours for move annotations' },
            desc: {
              el: 'Στη σημειογραφία τα σύμβολα έχουν χρώμα: !! χρυσό, ! πράσινο, !? μπλε, ?! κεχριμπαρί, ? πορτοκαλί, ?? κόκκινο. Στη σκακιέρα ένα μικρό σήμα δείχνει την αξιολόγηση της κίνησης (κρύβεται στην «Εκπαίδευση», για να μη μαρτυρά τη λύση).',
              en: 'In the notation the symbols are coloured: !! gold, ! green, !? blue, ?! amber, ? orange, ?? red. On the board a small badge shows the move’s annotation (hidden in “Training”, so it doesn’t give the answer away).',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Αναστροφή στο «Στήσε θέση»', en: 'Flip in “Set up position”' },
            desc: {
              el: 'Το «Στήσε θέση» έχει πια κουμπί για να γυρίσεις τη σκακιέρα και να στήσεις τη θέση από την πλευρά των μαύρων.',
              en: '“Set up position” now has a button to flip the board and set up the position from Black’s side.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '3.2.1',
    date: { el: 'Νοέμβριος 2026', en: 'November 2026' },
    headline: { el: 'Ruru Chess 3.2.1 — Ενημερώσεις με ένα κλικ', en: 'Ruru Chess 3.2.1 — One-click updates' },
    subtitle: {
      el: 'Οι νέες εκδόσεις κατεβαίνουν πλέον μόνες τους και μπαίνουν με ένα κλικ, χωρίς να ψάχνεις αρχεία στο GitHub. Αν έρχεσαι από την 3.1, θα βρεις παρακάτω και όσα έφερε η 3.2: σκαναρισμένα βιβλία, νέοι ήχοι και Feedback.',
      en: 'New versions now download by themselves and install with one click, with no hunting for files on GitHub. If you are coming from 3.1, you will find below everything 3.2 brought: scanned books, new sounds and Feedback.',
    },
    highlights: [
      {
        icon: 'app',
        title: { el: 'Ενημέρωση με ένα κλικ', en: 'One-click update' },
        desc: {
          el: 'Όταν βγαίνει νέα έκδοση, κατεβαίνει μόνη της στο παρασκήνιο. Πατάς «Εγκατάσταση τώρα» όποτε θέλεις: το Ruru κλείνει και ανοίγει ξανά ενημερωμένο.',
          en: 'When a new version comes out, it downloads by itself in the background. Press “Install now” whenever you like: Ruru closes and reopens updated.',
        },
      },
      {
        icon: 'app',
        title: { el: 'Εσύ αποφασίζεις', en: 'You decide' },
        desc: {
          el: 'Η εγκατάσταση γίνεται μόνο με το κλικ σου, ποτέ στη μέση μιας παρτίδας. Αν δεν θέλεις αυτόματη λήψη (περίπου 130 MB), κλείσ’ την στις Ρυθμίσεις.',
          en: 'Installing only happens with your click, never in the middle of a game. If you don’t want automatic downloads (about 130 MB), turn them off in Settings.',
        },
      },
    ],
    sections: [
      {
        category: 'app',
        title: { el: 'Εφαρμογή', en: 'App' },
        items: [
          {
            kind: 'new',
            title: { el: 'Ενημέρωση με ένα κλικ', en: 'One-click update' },
            desc: {
              el: 'Η νέα έκδοση κατεβαίνει από τη σελίδα εκδόσεων του Ruru στο GitHub και ελέγχεται ότι είναι το σωστό αρχείο πριν μπει. Χωρίς αυτόματη λήψη, το κουμπί «Ενημέρωση» κατεβάζει και εγκαθιστά με ένα κλικ.',
              en: 'The new version is downloaded from Ruru’s releases page on GitHub and checked to be the right file before it is installed. Without automatic downloads, the “Update” button downloads and installs with one click.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Φορητή έκδοση: λήψη κατευθείαν', en: 'Portable version: direct download' },
            desc: {
              el: 'Στη φορητή έκδοση το κουμπί της νέας έκδοσης κατεβάζει κατευθείαν το νέο zip, χωρίς τη σελίδα του GitHub.',
              en: 'In the portable version, the new-version button downloads the new zip directly, without the GitHub page.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Η ρύθμιση «Έλεγχος για νέα έκδοση» κρατιέται', en: 'The “Check for a new version” setting is kept' },
            desc: {
              el: 'Αν την έκλεινες στις Ρυθμίσεις, ξανάνοιγε μόνη της. Τώρα αποθηκεύεται.',
              en: 'If you turned it off in Settings, it switched itself back on. Now it is saved.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '3.2.0',
    date: { el: 'Νοέμβριος 2026', en: 'November 2026' },
    headline: { el: 'Ruru Chess 3.2 — Σκαναρισμένα βιβλία, νέοι ήχοι & Feedback', en: 'Ruru Chess 3.2 — Scanned Books, New Sounds & Feedback' },
    subtitle: {
      el: 'Βελτιωμένη ανάγνωση σκαναρισμένων βιβλίων, νέο σετ ήχων με ήχο ματ και δικοί σου ήχοι, κουμπί Feedback, η καλύτερη κίνηση δίπλα στο σκορ και πολλές διορθώσεις από τα σχόλιά σας.',
      en: 'Improved reading of scanned books, a new sound set with a mate sound and your own sounds, a Feedback button, the best move next to the engine score, and many fixes from your comments.',
    },
    devNote: [
      {
        el: 'Σας ευχαριστώ πολύ για την ανταπόκριση. Τα σχόλιά σας βοήθησαν πραγματικά: πολλές αλλαγές αυτής της έκδοσης ήρθαν από εσάς και έχουν το σήμα «Από τα σχόλιά σας». Γι’ αυτό γράφω τώρα αυτό το σημείωμα. Συνεχίστε να μου γράφετε, πλέον και από το κουμπί Feedback.',
        en: 'Thank you so much for the response. Your feedback really helped: many changes in this version came from you and carry the “From your feedback” badge. That is why I am writing this note now. Keep writing to me, now also through the Feedback button.',
      },
      {
        el: 'Ήθελα να βγάλω μια μεγαλύτερη ενημέρωση, αλλά κάποια bugs και οι λανθασμένες προειδοποιήσεις από antivirus έπρεπε να διορθωθούν τώρα. Πολλοί από εσάς χρησιμοποιείτε το Ruru για να βλέπετε το Παγκόσμιο Πρωτάθλημα, και ήθελα όλα να δουλεύουν τέλεια.',
        en: 'I wanted to ship a bigger update, but some bugs and the false antivirus warnings had to be fixed now. Many of you use Ruru to follow the World Championship, and I wanted everything to work perfectly.',
      },
      {
        el: 'Για τη βελτιωμένη ανάγνωση σκαναρισμένων βιβλίων δίσταζα, γιατί είναι βαριά για πιο αδύναμους υπολογιστές, και ήθελα να τη βγάλω μαζί με μια ελαφρύτερη εκδοχή. Προς το παρόν είναι προαιρετική λήψη, με τις απαιτήσεις γραμμένες δίπλα στο κουμπί. Αν ο υπολογιστής σου δυσκολεύεται, το OCR των Windows δουλεύει όπως πριν.',
        en: 'I hesitated about the improved reading of scanned books, because it is heavy for weaker computers, and I wanted to release it together with a lighter version. For now it is an optional download, with its requirements written next to the button. If your PC struggles, Windows OCR works just as before.',
      },
      {
        el: 'Τον νέο ήχο τον έφτιαξα μόνος μου, ηχογραφώντας μια σκακιέρα, γιατί είναι δύσκολο να βρεις καλό ήχο με άδεια που να επιτρέπει να τον χρησιμοποιήσουμε. Αν δεν σου αρέσει, άλλαξέ τον από το κουμπί του ήχου: ο παλιός υπάρχει ως «Προηγούμενος ήχος».',
        en: 'I made the new sound myself by recording a chessboard, because it is hard to find a good sound with a license that lets us use it. If you don’t like it, change it from the sound button: the old one is still there as “Previous sound”.',
      },
      {
        el: 'Αν θέλεις να στηρίξεις το Ruru, το καλύτερο που μπορείς να κάνεις για τώρα είναι να του βάλεις ένα αστεράκι στο GitHub. Και αν θέλεις να δεις πώς γίνονται τα πράγματα, ανεβάζω μικρά βίντεο-οδηγούς στο κανάλι μας στο YouTube.',
        en: 'If you want to support Ruru, the best thing you can do for now is to give it a star on GitHub. And if you want to see how things work, I post short tutorial videos on our YouTube channel.',
      },
    ],
    highlights: [
      {
        icon: 'db',
        title: { el: 'Βελτιωμένη ανάγνωση σκαναρισμένων', en: 'Improved reading of scanned books' },
        desc: {
          el: 'Στο «Βιβλίο σε βάση» μπορείς να κατεβάσεις δωρεάν έναν καλύτερο αναγνώστη για σκαναρισμένα PDF. Τρέχει τοπικά στον υπολογιστή σου.',
          en: 'In “Book to database” you can download a better reader for scanned PDFs for free. It runs locally on your PC.',
        },
      },
      {
        icon: 'app',
        title: { el: 'Νέοι ήχοι & δικοί σου ήχοι', en: 'New sounds & your own sounds' },
        desc: {
          el: 'Νέο σετ ήχων «Ruru» με ξεχωριστό ήχο για το ματ, και «Δικοί μου ήχοι» για να βάλεις τα δικά σου αρχεία ήχου.',
          en: 'A new “Ruru” sound set with its own mate sound, plus “My sounds” to use your own audio files.',
        },
      },
      {
        icon: 'app',
        title: { el: 'Κουμπί Feedback', en: 'Feedback button' },
        desc: {
          el: 'Στείλε μας πρόβλημα, ιδέα ή ό,τι άλλο θέλεις κατευθείαν από την εφαρμογή, με το κουμπί πάνω δεξιά.',
          en: 'Send us a problem, an idea or anything else straight from the app, with the button at the top right.',
        },
      },
    ],
    sections: [
      {
        category: 'training',
        title: { el: 'Βελτίωση & Τακτικά', en: 'Improve & Tactics' },
        items: [
          {
            kind: 'fix',
            fromUsers: true,
            title: { el: 'Η σκακιέρα γυρίζει σε κάθε γρίφο', en: 'The board turns for every puzzle' },
            desc: {
              el: 'Στους γύρους με σερί, χρόνο και 3 λάθη η σκακιέρα γυρίζει πια προς την πλευρά που παίζει σε κάθε γρίφο, και υπάρχει κουμπί για να τη γυρίσεις μόνος σου.',
              en: 'In streak, timed and 3-mistake runs the board now turns to the side to move in every puzzle, and a Flip button lets you turn it yourself.',
            },
          },
          {
            kind: 'improved',
            fromUsers: true,
            title: { el: 'Ο γύρος σου δεν χάνεται', en: 'Your run is kept' },
            desc: {
              el: 'Αν πας σε άλλο τρόπο εξάσκησης και γυρίσεις, ο γύρος συνεχίζει από εκεί που τον άφησες.',
              en: 'If you switch to another training mode and come back, your run continues where you left it.',
            },
          },
        ],
      },
      {
        category: 'db',
        title: { el: 'Βάσεις, Ανάλυση & Βιβλία', en: 'Databases, Analysis & Books' },
        items: [
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Η καλύτερη κίνηση δίπλα στο σκορ', en: 'Best move next to the score' },
            desc: {
              el: 'Η μηχανή δείχνει την καλύτερη κίνηση δίπλα στην αξιολόγηση, και οι γραμμές της δεν «χοροπηδούν» πια σε κάθε νέα κίνηση.',
              en: 'The engine shows its best move next to the evaluation, and its lines no longer jump around with every new move.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Σύμπτυξη βαριαντών', en: 'Collapse variations' },
            desc: {
              el: 'Στη σημειογραφία μπορείς να κλείσεις μια βαριάντα για να βλέπεις καθαρά την κύρια γραμμή.',
              en: 'In the notation you can collapse a variation to keep the main line clear.',
            },
          },
          {
            kind: 'improved',
            fromUsers: true,
            title: { el: '←/→ στη λίστα παρτίδων', en: '←/→ in the game list' },
            desc: {
              el: 'Με τα βελάκια ←/→ περνάς τις κινήσεις της παρτίδας στην προεπισκόπηση χωρίς να την ανοίξεις.',
              en: 'The ←/→ arrow keys step through the moves of the game in the preview without opening it.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Βιβλίο ανοιγμάτων μέσα στο δέντρο', en: 'Opening book inside the tree' },
            desc: {
              el: 'Το βιβλίο Polyglot (.bin) το διαλέγεις, το αλλάζεις ή το αφαιρείς πια κατευθείαν από την καρτέλα «Βιβλίο» του δέντρου ανοιγμάτων, με μια σύντομη εξήγηση. Έφυγε από τις Ρυθμίσεις.',
              en: 'You now choose, change or remove the Polyglot book (.bin) right from the “Book” tab of the opening tree, with a short explanation. It is no longer in Settings.',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Οριστική διαγραφή παρτίδων', en: 'Permanent game deletion' },
            desc: {
              el: 'Η διαγραφή παρτίδων (Del, κάδος ή «Διαγραφή…») τις σβήνει πια οριστικά, αφού πρώτα σε ρωτήσει. Η «Εύρεση διπλών» εξακολουθεί να τις σημαδεύει, με δυνατότητα επαναφοράς.',
              en: 'Deleting games (Del, the bin or “Delete…”) now removes them permanently, after asking you first. “Find duplicates” still only marks them, so you can restore them.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Βελτιωμένη ανάγνωση σκαναρισμένων βιβλίων', en: 'Improved reading of scanned books' },
            desc: {
              el: 'Προαιρετική λήψη μέσα από το «Βιβλίο σε βάση». Διαβάζει τα σκαναρισμένα PDF καλύτερα από το OCR των Windows. Θέλει περίπου 1 GB μνήμης και είναι πιο αργή (λίγα δευτερόλεπτα ανά σελίδα). Τα σκαναρισμένα βιβλία παραμένουν λιγότερο αξιόπιστα από τα ψηφιακά PDF.',
              en: 'An optional download inside “Book to database”. It reads scanned PDFs better than Windows OCR. It needs about 1 GB of memory and is slower (a few seconds per page). Scanned books remain less reliable than digital PDFs.',
            },
          },
        ],
      },
      {
        category: 'prep',
        title: { el: 'Προετοιμασία', en: 'Preparation' },
        items: [
          {
            kind: 'improved',
            title: { el: 'Καθαρότερη λίστα προετοιμασιών', en: 'A tidier preparation list' },
            desc: {
              el: 'Κάθε προετοιμασία έχει X για να τη βγάλεις από τη λίστα, και μια νέα προετοιμασία για τον ίδιο αντίπαλο με τα ίδια φίλτρα ενημερώνει την παλιά αντί να φτιάχνει δεύτερη.',
              en: 'Every preparation has an X to remove it from the list, and preparing again for the same opponent with the same filters updates the old one instead of creating a second.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Σκακιέρα, Ήχοι & Εφαρμογή', en: 'Board, Sounds & App' },
        items: [
          {
            kind: 'new',
            fromUsers: true,
            title: { el: '«Δικοί μου ήχοι»', en: '“My sounds”' },
            desc: {
              el: 'Ανέβασε δικά σου αρχεία ήχου για κίνηση, φάγωμα, σαχ και ματ.',
              en: 'Upload your own audio files for move, capture, check and mate.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Σετ ήχων «Ruru»', en: '“Ruru” sound set' },
            desc: {
              el: 'Νέο προεπιλεγμένο σετ ήχων, με ξεχωριστό ήχο για το ματ.',
              en: 'A new default sound set, with its own mate sound.',
            },
          },
          {
            kind: 'new',
            fromUsers: true,
            title: { el: 'Επιλογές σκακιέρας', en: 'Board options' },
            desc: {
              el: 'Στις Ρυθμίσεις μπορείς να κλείσεις το χρώμα στην τελευταία κίνηση και τις κουκκίδες στις νόμιμες κινήσεις.',
              en: 'In Settings you can turn off the last-move highlight and the legal-move dots.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Κουμπί Feedback', en: 'Feedback button' },
            desc: {
              el: 'Στείλε πρόβλημα, ιδέα ή σχόλιο από το κουμπί πάνω δεξιά. Το email είναι προαιρετικό. Λεπτομέρειες στην Πολιτική Απορρήτου.',
              en: 'Send a problem, an idea or a comment from the button at the top right. Email is optional. Details are in the Privacy Policy.',
            },
          },
          {
            kind: 'fix',
            fromUsers: true,
            title: { el: 'Ruru.exe χωρίς ξεχωριστό πρόγραμμα εκκίνησης', en: 'Ruru.exe without a separate launcher' },
            desc: {
              el: 'Το Ruru.exe είναι πια η ίδια η εφαρμογή, χωρίς το μικρό πρόγραμμα εκκίνησης που κάποια antivirus έβλεπαν λανθασμένα ως ύποπτο. Στη Διαχείριση Εργασιών φαίνεται ως «Ruru Chess».',
              en: 'Ruru.exe is now the app itself, without the small launcher that some antivirus programs wrongly flagged as suspicious. Task Manager shows it as “Ruru Chess”.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Πολλά παράθυρα ανοιχτά', en: 'Many windows open' },
            desc: {
              el: 'Με 6 ή περισσότερα παράθυρα ανοιχτά (βάσεις, παρτίδες, Ρυθμίσεις), ένα νέο παράθυρο μπορούσε να μείνει για πάντα στο «Ruru…». Τώρα ανοίγει κανονικά, όσα παράθυρα κι αν έχεις.',
              en: 'With 6 or more windows open (databases, games, Settings), a new window could get stuck on “Ruru…” forever. Now it opens normally, however many windows you have.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '3.1.0',
    date: { el: 'Νοέμβριος 2026', en: 'November 2026' },
    headline: { el: 'Ruru Chess 3.1 — Καλύτερη Κοινή Ανάλυση, Βίντεο & Εκδόσεις', en: 'Ruru Chess 3.1 — Better Shared Analysis, Video & Patch Notes' },
    subtitle: {
      el: 'Συγχρονισμένο YouTube βίντεο στην Κοινή Ανάλυση, έξυπνη αποχώρηση & παράδοση Host, επιλογές «Ξανά» και «Περιήγηση» στα Στρατηγικά μαθήματα, νέα καρτέλα Εκδόσεις και σημαντικές διορθώσεις UI.',
      en: 'Synced YouTube video in Shared Analysis, smart Host leave & role transfer, “Again” and “Review” modes in Strategy lessons, the new Patch Notes tab, and key UI fixes.',
    },
    highlights: [
      {
        icon: 'share',
        title: { el: 'Συγχρονισμός YouTube & ελεύθερη προβολή', en: 'YouTube Sync & flexible viewing' },
        desc: {
          el: 'Προαιρετικός συγχρονισμός play/pause και λεπτού για YouTube, συν δυνατότητα να κλείσεις του host και να ανοίξεις δικό σου βίντεο.',
          en: 'Optional play/pause and timestamp sync for YouTube, plus guests can hide the room video and open their own.',
        },
      },
      {
        icon: 'share',
        title: { el: 'Αποχώρηση vs Τερματισμός Host', en: 'Host Leave vs End Session' },
        desc: {
          el: 'Ο host διαλέγει αποχώρηση (αυτόματη μεταφορά στον παλαιότερο), χειροκίνητη παράδοση host ή τερματισμό για όλους.',
          en: 'The host can leave (auto-transferring host to the oldest member), hand off host manually, or end the session for everyone.',
        },
      },
      {
        icon: 'training',
        title: { el: 'Στρατηγικά: «Ξανά» & «Περιήγηση»', en: 'Strategy: “Again” & “Review”' },
        desc: {
          el: 'Ξαναπαίξε ένα μάθημα από την αρχή με όλες τις ασκήσεις ή άνοιξέ το σε ελεύθερη περιήγηση μόλις τις ολοκληρώσεις.',
          en: 'Replay a lesson from move 1 with all exercises fresh, or browse it freely in Review mode once all exercises are completed.',
        },
      },
      {
        icon: 'app',
        title: { el: 'Καρτέλα Εκδόσεις (Patch Notes)', en: 'Patch Notes Tab' },
        desc: {
          el: 'Δες καθαρά τι νέο υπάρχει σε κάθε έκδοση στα Ελληνικά & Αγγλικά — ανοίγει αυτόματα 1 φορά μετά από αναβάθμιση.',
          en: 'See every update clearly in English & Greek — opens automatically once after updating.',
        },
      },
    ],
    sections: [
      {
        category: 'share',
        title: { el: 'Κοινή Ανάλυση & Βίντεο', en: 'Shared Analysis & Video' },
        items: [
          {
            kind: 'new',
            title: { el: 'Συγχρονισμός YouTube (play/pause & λεπτό)', en: 'YouTube sync (play/pause & timestamp)' },
            desc: {
              el: 'Στα κοινά YouTube βίντεο το κουμπί «Συγχρονισμός / Sync» κρατά όλους στο ίδιο σημείο — και όποιος θέλει να πάει μόνος του το απενεργοποιεί με ένα κλικ.',
              en: 'A “Sync” toggle on shared YouTube videos keeps everyone on the same second — turn it off anytime to pause or scrub on your own.',
            },
          },
          {
            kind: 'new',
            title: { el: '2 επιλογές αποχώρησης Host & χειροκίνητη παράδοση', en: 'Host leave options & manual transfer' },
            desc: {
              el: 'Όταν φεύγει ο host επιλέγει «Αποχώρηση» (μεταφορά host στον παλαιότερο συμμετέχοντα) ή «Τερματισμός για όλους» (κλείνει το δωμάτιο και επιστρέφει όλους στην αρχή). Προστέθηκε και «Κάνε host» στο μενού (⋮) κάθε μέλους.',
              en: 'When leaving, the host chooses “Leave session” (auto-transferring host to the oldest member) or “End session for everyone” (closes the room and returns everyone to the start screen). Also adds “Make host” in each member’s menu (⋮).',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Κουμπί «Προβολή» & δικό σου βίντεο για καλεσμένους', en: 'Visible “Watch” button & guest local video' },
            desc: {
              el: 'Διορθώθηκε το λευκό-σε-λευκό κουμπί «Προβολή / Watch» και πλέον όταν ένας καλεσμένος κλείσει (×) το κοινό βίντεο μπορεί να ανοίξει δικό του τοπικό βίντεο ή να επαναφέρει το κοινό.',
              en: 'Fixed the white-on-white “Watch” button, and guests who close (×) the room video can now open their own local video or restore the room video.',
            },
          },
        ],
      },
      {
        category: 'training',
        title: { el: 'Στρατηγικά Μαθήματα', en: 'Strategy Lessons' },
        items: [
          {
            kind: 'new',
            title: { el: 'Ξεχωριστά κουμπιά «Ξανά» και «Περιήγηση»', en: 'Separate “Again” and “Review” buttons' },
            desc: {
              el: 'Το «Ξανά / Again» ξεκινά την παρτίδα από την αρχή με όλες τις ασκήσεις ξανά σαν να μην την έκανες ποτέ, ενώ το «Περιήγηση / Review» εμφανίζεται δίπλα μόλις ολοκληρώσεις όλες τις ασκήσεις για ελεύθερη μελέτη.',
              en: '“Again” restarts the game from the beginning with all exercises fresh, while “Review” appears beside it once all exercises have been completed for free browsing.',
            },
          },
        ],
      },
      {
        category: 'social',
        title: { el: 'Φίλοι & Αποστολή PGN', en: 'Friends & PGN Sharing' },
        items: [
          {
            kind: 'fix',
            title: { el: 'Αυτόματο καθάρισμα ειδοποίησης αιτήματος φιλίας', en: 'Friend request notice auto-cleanup' },
            desc: {
              el: 'Το πράσινο μήνυμα «Στάλθηκε αίτημα φιλίας…» σβήνει πλέον αυτόματα μόλις γίνει αποδοχή/απόρριψη ή μετά από λίγα δευτερόλεπτα αντί να μένει κολλημένο.',
              en: 'The green “Friend request sent…” notice now clears automatically on accept/decline or after a few seconds instead of staying stuck.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Καθαρά checkboxes στην αποστολή βάσεων PGN', en: 'Crisp checkboxes in PGN send dialog' },
            desc: {
              el: 'Διορθώθηκε το μικροσκοπικό checkbox πνευματικών δικαιωμάτων στο παράθυρο αποστολής PGN σε φίλο ή ομάδα — πλέον είναι ευδιάκριτο, με σωστό μέγεθος και hover/checked πλαίσιο.',
              en: 'Fixed the tiny copyright checkbox in the Send PGN dialog so both checkboxes are crisp, properly sized, and clearly clickable.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Εφαρμογή & Διεπαφή', en: 'App & Interface' },
        items: [
          {
            kind: 'new',
            title: { el: 'Νέα καρτέλα «Εκδόσεις / Patch Notes»', en: 'New “Patch Notes” tab' },
            desc: {
              el: 'Παρουσιάζει καθαρά όλες τις αλλαγές ανά έκδοση στα Ελληνικά & Αγγλικά, με κουκκίδα ειδοποίησης και αυτόματο άνοιγμα 1 φορά μετά από αναβάθμιση.',
              en: 'Shows every release’s changes clearly in English & Greek, with an unread dot and one-time auto-open after updating.',
            },
          },
          {
            kind: 'fix',
            title: { el: 'Καλύτερη προσαρμογή της γραμμής εργαλείων σκακιέρας', en: 'Improved board toolbar responsiveness' },
            desc: {
              el: 'Διορθώθηκε το κόψιμο του κουμπιού «Περισσότερα» στα Ελληνικά σε οθόνες 1920×1080.',
              en: 'Fixed right-edge clipping of the “More” toolbar button on Greek 1920×1080 screens.',
            },
          },
        ],
      },
    ],
  },
  {
    version: '3.0.0',
    date: { el: 'Νοέμβριος 2026', en: 'November 2026' },
    headline: { el: 'Καλώς ήρθες στο Ruru Chess 3.0', en: 'Welcome to Ruru Chess 3.0' },
    subtitle: {
      el: 'Η μεγάλη έκδοση: αυτόνομη desktop εφαρμογή για Windows, ζωντανή Κοινή Ανάλυση με φωνή/κάμερα/βίντεο, Φίλοι & Ομάδες μελέτης, Προετοιμασία αντιπάλου και Watch Live.',
      en: 'The flagship release: standalone Windows desktop app, Live Shared Analysis with voice/camera/video, Friends & Study Teams, Opponent Preparation, and Watch Live.',
    },
    highlights: [
      {
        icon: 'share',
        title: { el: 'Κοινή Ανάλυση & Βίντεο', en: 'Shared Analysis & Video' },
        desc: {
          el: 'Αναλύστε ζωντανά με link, κρυπτογραφημένη φωνή/κάμερα και ενσωματωμένο YouTube, Twitch ή Kick.',
          en: 'Analyze together live via link with encrypted voice/camera and embedded YouTube, Twitch, or Kick.',
        },
      },
      {
        icon: 'social',
        title: { el: 'Φίλοι & Ομάδες Μελέτης', en: 'Friends & Study Teams' },
        desc: {
          el: 'Λίστα φίλων, chat, ομάδες με ρόλους, προσκλήσεις με ένα κλικ και αποστολή PGN βάσεων.',
          en: 'Friends list, chat, teams with roles, one-click invites, and direct PGN database sharing.',
        },
      },
      {
        icon: 'prep',
        title: { el: 'Προετοιμασία & Ζωντανά', en: 'Opponent Prep & Watch Live' },
        desc: {
          el: 'Φάκελος αντιπάλου από τοπικές βάσεις + Lichess/Chess.com και παρακολούθηση live τουρνουά.',
          en: 'Opponent dossier from local databases + Lichess/Chess.com, plus live tournament broadcasts.',
        },
      },
      {
        icon: 'app',
        title: { el: 'Αυτόνομη Εφαρμογή Windows', en: 'Standalone Windows App' },
        desc: {
          el: 'Δικό της παράθυρο χωρίς browser, Light & Dark θέμα, Ελληνικά & Αγγλικά, χωρίς διαφημίσεις.',
          en: 'Native desktop window without browser chrome, Light & Dark themes, English & Greek, zero ads.',
        },
      },
    ],
    sections: [
      {
        category: 'share',
        title: { el: 'Κοινή Ανάλυση & Ενσωματωμένο Βίντεο', en: 'Shared Live Analysis & Video' },
        items: [
          {
            kind: 'new',
            title: { el: 'Ζωντανή ανάλυση με link', en: 'Live analysis via link' },
            desc: {
              el: 'Μοιράσου οποιαδήποτε παρτίδα με ένα link — οι καλεσμένοι μπαίνουν κατευθείαν από τον browser χωρίς λογαριασμό και βλέπουν κινήσεις, βαριάντες, βέλη, σχόλια και τη μηχανή σου σε πραγματικό χρόνο.',
              en: 'Share any game with a link — guests join right from their browser with no account and see moves, variations, arrows, comments, and your engine in real time.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Φωνή, κάμερα & δικαιώματα host', en: 'Voice, camera & host controls' },
            desc: {
              el: 'Κρυπτογραφημένη φωνή και κάμερα με ένταση ανά άτομο, καρφίτσωμα κάμερας, κλείδωμα δωματίου και έλεγχο ποιος κάνει αλλαγές ή ανοίγει κάμερα.',
              en: 'End-to-end encrypted voice and camera with per-person volume, camera pinning, room lock, and controls for who can edit or use camera.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Πάνελ βίντεο YouTube, Twitch & Kick', en: 'YouTube, Twitch & Kick video panel' },
            desc: {
              el: 'Άνοιξε βίντεο ή live μετάδοση δίπλα στη σκακιέρα σε απλές παρτίδες ή στην Κοινή Ανάλυση («Για όλους» ή «Μόνο για μένα»).',
              en: 'Watch broadcasts or lessons right next to the board in solo games or Shared Analysis (“For everyone” or “Only for me”).',
            },
          },
          {
            kind: 'new',
            title: { el: 'Σύνδεση Ζωντανών (Watch Live) ↔ Κοινή Ανάλυση', en: 'Watch Live ↔ Shared Analysis' },
            desc: {
              el: 'Διάλεξε οποιαδήποτε live παρτίδα τουρνουά και άνοιξέ την κατευθείαν σε Κοινή Ανάλυση με συγχρονισμένα ζωντανά ρολόγια.',
              en: 'Pick any live tournament game and open it directly in Shared Analysis with synchronized live clocks.',
            },
          },
        ],
      },
      {
        category: 'social',
        title: { el: 'Φίλοι & Ομάδες Μελέτης', en: 'Friends & Study Teams' },
        items: [
          {
            kind: 'new',
            title: { el: 'Προαιρετικός λογαριασμός Φίλων (16+)', en: 'Optional Friends account (16+)' },
            desc: {
              el: 'Χωρίς email ή κωδικό (μόνο κωδικός ανάκτησης), με μόνιμη λίστα φίλων, live κατάσταση, άμεσο chat και προσκλήσεις με ένα κλικ σε παρτίδα ή κοινή ανάλυση.',
              en: 'No email or password (recovery code only), with a permanent friends list, live presence, direct chat, and one-click invites to play or analyze.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Ομάδες μελέτης & αποστολή PGN', en: 'Study teams & PGN file sharing' },
            desc: {
              el: 'Φτιάξε ομάδες με ρόλους (ιδιοκτήτης, προπονητής, μέλος), ομαδικό chat, κοινή ανάλυση ομάδας και αποστολή βάσεων ή επιλεγμένων παρτίδων ως PGN με εισαγωγή με ένα κλικ.',
              en: 'Create teams with roles (owner, coach, member), team chat, team shared analysis, and send databases or selected games as PGN with one-click import.',
            },
          },
        ],
      },
      {
        category: 'db',
        title: { el: 'Βάσεις Δεδομένων & Ανάλυση με Μηχανή', en: 'Databases & Engine Analysis' },
        items: [
          {
            kind: 'new',
            title: { el: 'Άνοιγμα .cbh, .cbv, .si4 & .pgn (και σε .7z/.zip)', en: 'Open .cbh, .cbv, .si4 & .pgn (even in .7z/.zip)' },
            desc: {
              el: 'Διάβασε βάσεις PGN, ChessBase και Scid τοπικά χωρίς να αλλάζουν τα αρχικά αρχεία, με γρήγορα ευρετήρια για εκατομμύρια παρτίδες και εξαγωγή PGN όποτε θέλεις.',
              en: 'Read PGN, ChessBase, and Scid files locally without altering originals, with fast indexes for millions of games and standard PGN export anytime.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Προχωρημένη αναζήτηση & καθάρισμα βάσεων', en: 'Advanced search & database cleanup' },
            desc: {
              el: 'Αναζήτηση με παίκτη, Elo, ECO, έτος, ακριβή θέση, δομή πιονιών, υλικό ή ελιγμούς κομματιών, εντοπισμός διπλών παρτίδων και ενοποίηση ονομάτων.',
              en: 'Search by player, Elo, ECO, year, exact position, pawn structure, material balance, or piece maneuvers, plus duplicate detection and name cleanup.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Πλήρης ανάλυση UCI (Stockfish, Lc0, Maia)', en: 'Full UCI analysis (Stockfish, Lc0, Maia)' },
            desc: {
              el: 'Πολλές γραμμές ανάλυσης, δεύτερη μηχανή, μπάρα αξιολόγησης, βέλη στη σκακιέρα, αυτόματο blunder check με ακρίβεια & γράφημα, δέντρο ανοιγμάτων, εύρεση καινοτομίας και Syzygy 7 κομματιών.',
              en: 'Multi-line analysis, second engine, evaluation bar, board arrows, full-game blunder check with accuracy & graph, opening reference tree, novelty finder, and 7-piece Syzygy tablebases.',
            },
          },
        ],
      },
      {
        category: 'prep',
        title: { el: 'Προετοιμασία Αντιπάλου, Ζωντανά & Βιβλία PDF', en: 'Opponent Prep, Watch Live & PDF Books' },
        items: [
          {
            kind: 'new',
            title: { el: 'Προετοιμασία για αντίπαλο', en: 'Prepare for opponent' },
            desc: {
              el: 'Συνδύασε τις τοπικές σου βάσεις με δημόσια προφίλ Lichess και Chess.com σε έναν ενιαίο φάκελο με ποσοστά Λευκών/Μαύρων, γράφημα Elo και διαδραστικό δέντρο ανοιγμάτων.',
              en: 'Combine local databases with public Lichess and Chess.com accounts into one dossier with White/Black scores, Elo chart, and an interactive opening repertoire tree.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Ζωντανά τουρνουά (Watch Live) & Παίξε με φίλο', en: 'Watch Live tournaments & Play a friend' },
            desc: {
              el: 'Παρακολούθησε live παρτίδες μεγάλων τουρνουά με πραγματικά ρολόγια, άνοιξέ τες με ένα κλικ σε ανάλυση ή Κοινή Ανάλυση, ή προκάλεσε φίλο με link από οποιονδήποτε browser.',
              en: 'Follow major live tournaments with real clocks, open any game into Stockfish or Shared Analysis in one click, or challenge a friend by link in any browser.',
            },
          },
          {
            kind: 'new',
            title: { el: 'Βιβλίο σε βάση (PDF σε παρτίδες)', en: 'Book to database (PDF importer)' },
            desc: {
              el: 'Μετάτρεψε τα ψηφιακά σου σκακιστικά PDF (και βασικό OCR για σκαναρισμένες σελίδες) σε βάσεις με βαριάντες, σχόλια και λειτουργία ασκήσεων — 100% τοπικά.',
              en: 'Turn your digital chess PDF books (plus basic OCR for scanned pages) into playable databases with variations, commentary, and exercise mode — 100% locally.',
            },
          },
        ],
      },
      {
        category: 'training',
        title: { el: 'Βελτίωση, Μαθήματα & Bots', en: 'Training, Lessons & Bots' },
        items: [
          {
            kind: 'new',
            title: { el: 'Τακτική, Στρατηγική & Φινάλε', en: 'Tactics, Strategy & Endgames' },
            desc: {
              el: 'Προσαρμοστική τακτική Glicko-2 (επανάληψη, χρονομετρημένα, streak, ημερήσιο puzzle), 50 διαδραστικά μαθήματα στρατηγικής και 36 μαθήματα φινάλε με drills.',
              en: 'Adaptive Glicko-2 tactics (spaced repetition, timed runs, streaks, daily puzzle), 50 interactive strategy lessons, and 36 endgame lessons & drills.',
            },
          },
          {
            kind: 'new',
            title: { el: '10 Bots & εκπαίδευση ρεπερτορίου', en: '10 Bots & opening repertoire trainer' },
            desc: {
              el: 'Παίξε με 10 ανθρώπινα bots (και προαιρετικά δίκτυα Maia) ή εξάσκησε το δικό σου ρεπερτόριο ανοιγμάτων από οποιαδήποτε βάση σου.',
              en: 'Play against 10 human-like bots (plus optional Maia networks) or drill your own opening repertoire from any of your databases.',
            },
          },
        ],
      },
      {
        category: 'app',
        title: { el: 'Εφαρμογή & Εμπειρία Χρήσης', en: 'Desktop App & Experience' },
        items: [
          {
            kind: 'improved',
            title: { el: 'Αυτόνομο παράθυρο Windows, θέματα & γλώσσες', en: 'Standalone Windows app, themes & languages' },
            desc: {
              el: 'Καθαρό desktop παράθυρο (καρτέλες ή ξεχωριστά παράθυρα), Light & Dark θέμα, Ελληνικά & Αγγλικά, επιλογή σημειογραφίας, μενού Προβολή, Οδηγός νέου χρήστη και συντομεύσεις (?).',
              en: 'Clean native desktop window (tabs or separate windows), Light & Dark themes, English & Greek UI and notation, customizable View menu, Getting Started Guide, and shortcuts menu (?).',
            },
          },
          {
            kind: 'improved',
            title: { el: 'Δωρεάν, ανοιχτού κώδικα & με σεβασμό στο απόρρητο', en: 'Free, open-source & privacy-first' },
            desc: {
              el: 'Χωρίς διαφημίσεις, συνδρομές ή τηλεμετρία. Οι βάσεις σου μένουν τοπικά στον υπολογιστή σου.',
              en: 'No ads, subscriptions, or telemetry. Your databases stay locally on your computer.',
            },
          },
        ],
      },
    ],
  },
];

/** The latest version listed in the release notes. */
export const latestReleaseVersion = (): string => RELEASE_NOTES[0]?.version ?? '';

/** a > b (major.minor.patch numbers only) */
function newerVersion(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

/**
 * After an upgrade: releases between the one the user last saw (`seen`) and the current one, newest first,
 * to display beneath the current release (e.g., 3.1.0 to 3.2.1 shows 3.2.0). Without `seen`: all releases in the same series (3.2.x).
 */
export function notesSince(current: string, seen?: string | null): ReleaseNote[] {
  const cur = current.split('-')[0];
  const series = cur.split('.').slice(0, 2).join('.') + '.';
  return RELEASE_NOTES.filter((r) => newerVersion(cur, r.version) && (seen ? newerVersion(r.version, seen.split('-')[0]) : r.version.startsWith(series)));
}

/** Finds the entry for a specific version (or returns the latest). */
export function findReleaseNote(version?: string | null): ReleaseNote {
  if (version) {
    const clean = version.split('-')[0];
    const hit = RELEASE_NOTES.find((r) => r.version === version || r.version === clean);
    if (hit) return hit;
  }
  return RELEASE_NOTES[0];
}

/**
 * When the "What's New" window should open automatically (once):
 * - Never in secondary windows (`isPopup`) or if disabled (`off`).
 * - Never if the user has already seen the current version (`seenVersion === latest`).
 * - Always on upgrade (when an older `seenVersion` exists).
 * - On first run without `seenVersion`: only if the user has already completed the initial Guide (to avoid clashing with the new-user welcome dialog).
 */
export function shouldAutoShowReleaseNotes(opts: {
  appVersion: string | null | undefined;
  seenVersion: string | null | undefined;
  isPopup: boolean;
  off?: boolean;
  guideWelcomeDone: boolean;
}): boolean {
  if (opts.isPopup || opts.off) return false;
  const current = opts.appVersion?.split('-')[0]?.trim();
  const latest = latestReleaseVersion();
  if (!current || !latest) return false;
  // if the installed version has already been seen, do not reopen
  if (opts.seenVersion === current || opts.seenVersion === latest) return false;
  // upgrade from an older version that recorded seenVersion: show immediately
  if (opts.seenVersion) return true;
  // first time the feature is present: show only after the initial Guide is finished/closed
  return opts.guideWelcomeDone;
}
