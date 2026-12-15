/**
 * File dialogs without Electron (fileDialog.ts): Windows PowerShell output byte-for-byte identical to before (golden, from
 * api.ts at e53c5b5), filters, zenity / kdialog / osascript args with tricky names, save extension,
 * "Show in folder", and the folder list for "Open". Pure arg-builder functions only: no external process or window.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OSASCRIPT,
  dialogFilters,
  ensureExt,
  hostDialogRequest,
  kdialogArgs,
  linuxDialogTool,
  listFolder,
  osascriptArgs,
  parseWinFilter,
  powershellScript,
  revealCommand,
  startDir,
  startPath,
  winFilter,
  zenityArgs,
  type DialogKind,
} from '../src/server/fileDialog.ts';

/** Names that must never become code or shell flags. */
const NASTY = ['a"b\'c $(rm -rf ~) `x`.pgn', '-rf', '--help', 'Νέα βάση με κενά.kbdb', 'x;y|z&w.pgn', 'Ο "Ρούρου" \\ φίλοι.pgn'];
const KINDS: DialogKind[] = ['open', 'save', 'savebook', 'savedb', 'exe', 'book'];

describe('Windows: PowerShell όπως πριν (golden)', () => {
  const HEAD = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$owner.ShowInTaskbar = $false',
    '$owner.StartPosition = "CenterScreen"',
    '$owner.Size = New-Object System.Drawing.Size(1,1)',
    '$owner.Show()',
    '$owner.Activate()',
  ];
  const TAIL = [
    '$r = $d.ShowDialog($owner)',
    '$owner.Close()',
    'if ($r -eq [System.Windows.Forms.DialogResult]::OK) { if ($d.FileNames) { $d.FileNames -join "`n" } else { $d.FileName } }',
  ];
  const GOLDEN: Array<[DialogKind, string, string, string[]]> = [
    [
      'open',
      'C:\\Users\\u\\Έγγραφα\\Ruru',
      '',
      [
        '$d = New-Object System.Windows.Forms.OpenFileDialog',
        "$d.Filter = 'Βάσεις σκακιού (*.pgn;*.cbh;*.cbv;*.si4;*.si5;*.kbdb;*.7z;*.zip)|*.pgn;*.cbh;*.cbv;*.si4;*.si5;*.kbdb;*.skdb;*.7z;*.zip|PGN (*.pgn)|*.pgn|ChessBase (*.cbh;*.cbv)|*.cbh;*.cbv|Scid (*.si4;*.si5)|*.si4;*.si5|Αρχειοθήκες (*.7z;*.zip)|*.7z;*.zip|Όλα τα αρχεία (*.*)|*.*'",
        '$d.Multiselect = $true',
        "$d.InitialDirectory = 'C:\\Users\\u\\Έγγραφα\\Ruru'",
      ],
    ],
    [
      'save',
      'C:\\Σκάκι',
      "Ο 'Ρούρου' & φίλοι $(x) `y`.pgn",
      ['$d = New-Object System.Windows.Forms.SaveFileDialog', "$d.Filter = 'PGN (*.pgn)|*.pgn'", "$d.InitialDirectory = 'C:\\Σκάκι'", "$d.FileName = 'Ο ''Ρούρου'' & φίλοι $(x) `y`.pgn'"],
    ],
    ['savebook', '', 'Greekbase.bin', ['$d = New-Object System.Windows.Forms.SaveFileDialog', "$d.Filter = 'Βιβλία Polyglot (*.bin)|*.bin|Όλα τα αρχεία (*.*)|*.*'", "$d.FileName = 'Greekbase.bin'"]],
    [
      'savedb',
      'D:\\Βάσεις',
      'Νέα βάση.kbdb',
      ['$d = New-Object System.Windows.Forms.SaveFileDialog', "$d.Filter = 'Βάση Ruru (*.kbdb)|*.kbdb'", "$d.InitialDirectory = 'D:\\Βάσεις'", "$d.FileName = 'Νέα βάση.kbdb'"],
    ],
    ['exe', '', '', ['$d = New-Object System.Windows.Forms.OpenFileDialog', "$d.Filter = 'Μηχανές UCI (*.exe)|*.exe|Όλα τα αρχεία (*.*)|*.*'"]],
    ['book', '', '', ['$d = New-Object System.Windows.Forms.OpenFileDialog', "$d.Filter = 'Βιβλία Polyglot (*.bin)|*.bin|Όλα τα αρχεία (*.*)|*.*'"]],
  ];

  it.each(GOLDEN)('%s: ίδιο script με την e53c5b5', (kind, dir, name, middle) => {
    expect(powershellScript(kind, dir, name)).toBe([...HEAD, ...middle, ...TAIL].join('\n'));
  });
});

describe('φίλτρα', () => {
  it('από τη μία πηγή των Windows: «Όνομα|*.a;*.b», *.* → *', () => {
    expect(parseWinFilter(winFilter('open'))).toEqual([
      { name: 'Βάσεις σκακιού (*.pgn;*.cbh;*.cbv;*.si4;*.si5;*.kbdb;*.7z;*.zip)', extensions: ['pgn', 'cbh', 'cbv', 'si4', 'si5', 'kbdb', 'skdb', '7z', 'zip'] },
      { name: 'PGN (*.pgn)', extensions: ['pgn'] },
      { name: 'ChessBase (*.cbh;*.cbv)', extensions: ['cbh', 'cbv'] },
      { name: 'Scid (*.si4;*.si5)', extensions: ['si4', 'si5'] },
      { name: 'Αρχειοθήκες (*.7z;*.zip)', extensions: ['7z', 'zip'] },
      { name: 'Όλα τα αρχεία (*.*)', extensions: ['*'] },
    ]);
    expect(parseWinFilter(winFilter('savedb'))).toEqual([{ name: 'Βάση Ruru (*.kbdb)', extensions: ['kbdb'] }]);
  });

  it('μηχανές: φίλτρο .exe μόνο στα Windows', () => {
    expect(dialogFilters('exe', 'win32')).toEqual([
      { name: 'Μηχανές UCI (*.exe)', extensions: ['exe'] },
      { name: 'Όλα τα αρχεία (*.*)', extensions: ['*'] },
    ]);
    expect(dialogFilters('exe', 'linux')).toEqual([]);
    expect(dialogFilters('exe', 'darwin')).toEqual([]);
  });

  it('Linux: και με κεφαλαία (διάκριση πεζών-κεφαλαίων)· Windows / macOS όπως είναι', () => {
    expect(dialogFilters('save', 'linux')).toEqual([{ name: 'PGN (*.pgn)', extensions: ['pgn', 'PGN'] }]);
    expect(dialogFilters('book', 'linux')).toEqual([
      { name: 'Βιβλία Polyglot (*.bin)', extensions: ['bin', 'BIN'] },
      { name: 'Όλα τα αρχεία (*.*)', extensions: ['*'] },
    ]);
    expect(dialogFilters('open', 'linux')[4]).toEqual({ name: 'Αρχειοθήκες (*.7z;*.zip)', extensions: ['7z', '7Z', 'zip', 'ZIP'] });
    expect(dialogFilters('save', 'darwin')).toEqual([{ name: 'PGN (*.pgn)', extensions: ['pgn'] }]);
    expect(dialogFilters('save', 'win32')).toEqual([{ name: 'PGN (*.pgn)', extensions: ['pgn'] }]);
  });
});

describe('αίτημα προς το Electron', () => {
  it('τρόπος, πολλαπλή επιλογή, φίλτρα και προεπιλεγμένη διαδρομή', () => {
    expect(hostDialogRequest('open', 'C:\\Βάσεις', '', 'win32')).toEqual({ type: 'file-dialog', mode: 'open', multi: true, filters: dialogFilters('open', 'win32'), defaultPath: 'C:\\Βάσεις' });
    expect(hostDialogRequest('savedb', path.join('x', 'Βάσεις'), 'Νέα βάση.kbdb', 'linux')).toMatchObject({ mode: 'save', multi: false, defaultPath: path.join('x', 'Βάσεις', 'Νέα βάση.kbdb') });
    expect(hostDialogRequest('savebook', '', 'Greekbase.bin', 'darwin')).toMatchObject({ mode: 'save', multi: false, defaultPath: 'Greekbase.bin' });
    expect(hostDialogRequest('exe', '', '', 'linux')).toEqual({ type: 'file-dialog', mode: 'open', multi: false, filters: [], defaultPath: '' });
  });
});

describe('κατάληξη αποθήκευσης (εκτός PowerShell)', () => {
  it('προστίθεται μόνο αν λείπει (χωρίς διάκριση πεζών-κεφαλαίων)', () => {
    expect(ensureExt('save', '/home/u/παρτίδα')).toBe('/home/u/παρτίδα.pgn');
    expect(ensureExt('save', '/home/u/a.PGN')).toBe('/home/u/a.PGN');
    expect(ensureExt('save', '/home/u/a.pgn.txt')).toBe('/home/u/a.pgn.txt.pgn');
    expect(ensureExt('savedb', '/home/u/Νέα βάση')).toBe('/home/u/Νέα βάση.kbdb');
    expect(ensureExt('savebook', '/home/u/book.BIN')).toBe('/home/u/book.BIN');
    for (const kind of ['open', 'exe', 'book'] as const) expect(ensureExt(kind, '/home/u/stockfish')).toBe('/home/u/stockfish');
  });
});

describe('Linux / macOS: από πού ξεκινά ο διάλογος', () => {
  it('απόλυτος φάκελος που υπάρχει, αλλιώς τα Έγγραφα', () => {
    expect(startDir('/home/u/Σκάκι', '/home/u/Έγγραφα', () => true)).toBe('/home/u/Σκάκι');
    expect(startDir('/home/u/Σκάκι', '/home/u/Έγγραφα', () => false)).toBe('/home/u/Έγγραφα');
    expect(startDir('Σκάκι', '/home/u/Έγγραφα', () => true)).toBe('/home/u/Έγγραφα');
    expect(startDir('', '/home/u/Έγγραφα', () => true)).toBe('/home/u/Έγγραφα');
  });

  it('χωρίς όνομα «/» στο τέλος (αλλιώς το zenity ανοίγει τον γονικό)· με όνομα μόνο το τελευταίο κομμάτι, πάντα απόλυτη', () => {
    expect(startPath('/home/u/Σκάκι', '')).toBe('/home/u/Σκάκι/');
    expect(startPath('/home/u/Σκάκι/', '')).toBe('/home/u/Σκάκι/');
    expect(startPath('/', '')).toBe('/');
    expect(startPath('/home/u', '-rf')).toBe('/home/u/-rf');
    expect(startPath('/home/u', '../../etc/passwd')).toBe('/home/u/passwd');
    for (const name of NASTY) expect(startPath('/home/u', name).startsWith('/home/u/')).toBe(true);
  });
});

describe('Linux: zenity / kdialog', () => {
  it('zenity, άνοιγμα: φάκελος με «/», πολλά αρχεία με αλλαγή γραμμής, φίλτρα', () => {
    const args = zenityArgs('open', startPath('/home/u/Σκάκι', ''));
    expect(args.slice(0, 4)).toEqual(['--file-selection', '--filename=/home/u/Σκάκι/', '--multiple', '--separator=\n']);
    const filters = args.filter((a) => a.startsWith('--file-filter='));
    expect(filters).toHaveLength(6);
    expect(filters[1]).toBe('--file-filter=PGN (*.pgn) | *.pgn *.PGN');
    expect(filters[5]).toBe('--file-filter=Όλα τα αρχεία (*.*) | *');
  });

  it('zenity, αποθήκευση: κάθε όνομα αυτούσιο μέσα σε ένα --filename=…, ποτέ ως χωριστό όρισμα', () => {
    for (const name of NASTY) {
      const args = zenityArgs('save', startPath('/home/u', name));
      expect(args).toEqual(['--file-selection', `--filename=/home/u/${name}`, '--save', '--confirm-overwrite', '--file-filter=PGN (*.pgn) | *.pgn *.PGN']);
      expect(args).not.toContain(name);
    }
    expect(zenityArgs('exe', '/home/u/')).toEqual(['--file-selection', '--filename=/home/u/']);
  });

  it('kdialog: απόλυτη αρχική διαδρομή (ένα «-rf» δεν γίνεται διακόπτης), φίλτρα ένα ανά γραμμή, ένα αρχείο ανά γραμμή', () => {
    const open = kdialogArgs('open', startPath('/home/u/Σκάκι', ''));
    expect(open[0]).toBe('--getopenfilename');
    expect(open[1]).toBe('/home/u/Σκάκι/');
    expect(open[2].split('\n')).toHaveLength(6);
    expect(open[2].split('\n')[5]).toBe('*|Όλα τα αρχεία (*.*)');
    expect(open.slice(3)).toEqual(['--multiple', '--separate-output']);
    for (const name of NASTY) {
      const save = kdialogArgs('savedb', startPath('/home/u', name));
      expect(save).toEqual(['--getsavefilename', `/home/u/${name}`, '*.kbdb *.KBDB|Βάση Ruru (*.kbdb)']);
      expect(save[1].startsWith('/')).toBe(true);
    }
    expect(kdialogArgs('exe', '/home/u/')).toEqual(['--getopenfilename', '/home/u/']);
  });

  it('ποιο πρόγραμμα: στο KDE πρώτα το kdialog, αλλού το zenity· κανένα → null', () => {
    const has = (...tools: string[]) => (t: string) => tools.includes(t);
    expect(linuxDialogTool({ XDG_CURRENT_DESKTOP: 'KDE' }, has('zenity', 'kdialog'))).toBe('kdialog');
    expect(linuxDialogTool({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, has('zenity', 'kdialog'))).toBe('zenity');
    expect(linuxDialogTool({ XDG_CURRENT_DESKTOP: 'KDE' }, has('zenity'))).toBe('zenity');
    expect(linuxDialogTool({}, has('kdialog'))).toBe('kdialog');
    expect(linuxDialogTool({}, has())).toBeNull();
  });
});

describe('macOS: osascript', () => {
  it('το script μένει ίδιο byte προς byte ό,τι κι αν δοθεί· οι τιμές μόνο ως ορίσματα μετά το «ruru»', () => {
    const script = OSASCRIPT.flatMap((line) => ['-e', line]);
    for (const kind of KINDS) {
      for (const name of ['', ...NASTY]) {
        const args = osascriptArgs(kind, '/Users/u/Σκάκι με κενά', name);
        expect(args.slice(0, script.length)).toEqual(script);
        expect(args.slice(script.length)).toEqual(['ruru', kind === 'open' ? 'multi' : kind.startsWith('save') ? 'save' : 'one', '/Users/u/Σκάκι με κενά', name]);
      }
    }
    // no user data inside the script
    for (const name of NASTY) expect(OSASCRIPT.join('\n')).not.toContain(name);
  });
});

describe('«Εμφάνιση στον φάκελο»', () => {
  it('Windows: explorer (όπως πριν)', () => {
    expect(revealCommand('C:\\Βάσεις\\Greekbase.kbdb', false, 'win32')).toEqual({ cmd: 'explorer.exe', args: ['/select,C:\\Βάσεις\\Greekbase.kbdb'] });
    expect(revealCommand('C:\\Βάσεις', true, 'win32')).toEqual({ cmd: 'explorer.exe', args: ['C:\\Βάσεις'] });
  });

  it('macOS: open -R για αρχείο και φάκελο-πακέτο (.app), open για κανονικό φάκελο', () => {
    expect(revealCommand('/Users/u/Ruru/Greekbase.kbdb', false, 'darwin')).toEqual({ cmd: 'open', args: ['-R', '/Users/u/Ruru/Greekbase.kbdb'] });
    expect(revealCommand('/Users/u/Ruru', true, 'darwin')).toEqual({ cmd: 'open', args: ['/Users/u/Ruru'] });
    expect(revealCommand('/Applications/Ruru Chess.app', true, 'darwin')).toEqual({ cmd: 'open', args: ['-R', '/Applications/Ruru Chess.app'] });
    expect(revealCommand('/Applications/Ruru Chess.app/', true, 'darwin')).toEqual({ cmd: 'open', args: ['-R', '/Applications/Ruru Chess.app/'] });
  });

  it('Linux: xdg-open μόνο σε φάκελο, ποτέ στο ίδιο το αρχείο', () => {
    expect(revealCommand('/home/u/Ruru', true, 'linux')).toEqual({ cmd: 'xdg-open', args: ['/home/u/Ruru'] });
    for (const file of ['/home/u/Ruru/Greekbase.kbdb', '/home/u/Desktop/run.desktop', '/home/u/evil.sh', '/home/u/-rf']) {
      const open = revealCommand(file, false, 'linux');
      expect(open).toEqual({ cmd: 'xdg-open', args: [path.posix.dirname(file)] });
      expect(open.args).not.toContain(file);
    }
  });
});

describe('λίστα φακέλων του «Άνοιγμα» (/api/fs/list)', () => {
  it('Linux / macOS χωρίς φάκελο: η ρίζα «/», χωρίς «Πάνω»', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const root = listFolder('', platform);
      expect(root.dir).toBe('/');
      expect(root.parent).toBeNull();
      expect(Array.isArray(root.entries)).toBe(true);
      expect(listFolder('/', platform).parent).toBeNull();
    }
  });

  it('Windows χωρίς φάκελο: οι δίσκοι, χωρίς «Πάνω» (όπως πριν)', () => {
    const drives = listFolder('', 'win32');
    expect(drives.dir).toBe('');
    expect(drives.parent).toBeNull();
    expect(drives.entries.every((e) => /^[C-Z]:\\$/.test(e.path) && e.dir)).toBe(true);
    if (process.platform === 'win32') expect(listFolder('C:\\', 'win32').parent).toBe('');
  });

  it('φάκελος: υποφάκελοι και βάσεις, όχι κρυφά / άλλα αρχεία· «Πάνω» ο γονικός', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-fslist-'));
    try {
      fs.mkdirSync(path.join(dir, 'Σκάκι'));
      fs.mkdirSync(path.join(dir, '.κρυφός'));
      for (const f of ['Greekbase.kbdb', 'παρτίδες.PGN', 'mega.si5', 'σημειώσεις.txt', '.κρυφό.pgn']) fs.writeFileSync(path.join(dir, f), '');
      for (const platform of ['linux', 'win32'] as const) {
        const list = listFolder(dir, platform);
        expect(list.parent).toBe(path.dirname(dir));
        // folders first (name order follows Greek collation)
        expect(list.entries[0]).toMatchObject({ name: 'Σκάκι', dir: true });
        expect(list.entries.slice(1).map((e) => [e.name, e.dir]).sort()).toEqual([
          ['Greekbase.kbdb', false],
          ['mega.si5', false],
          ['παρτίδες.PGN', false],
        ]);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
