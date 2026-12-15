/**
 * Per-OS data directories (rename.ts / paths.ts): Windows as usual (LOCALAPPDATA, OneDrive, Greek names),
 * macOS `~/Library/Application Support`, Linux XDG (including Greek `user-dirs.dirs`). Mock home directories, not
 * the user's own; the OS is passed as an argument, so tests run identically on any system.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-platform-dirs-'));
// before loading paths.ts (picks directories at load time): the process "user" is also mocked
const proc = path.join(root, 'proc');
const env0 = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA };
Object.assign(process.env, { USERPROFILE: proc, HOME: proc, LOCALAPPDATA: path.join(proc, 'Local'), APPDATA: path.join(proc, 'Roaming') });
fs.mkdirSync(proc);

const { documentsDir, localAppDataDir, xdgUserDir } = await import('../src/server/rename.ts');
const { APP_DIR, migrateAppDir, quickFolders } = await import('../src/server/paths.ts');

afterAll(() => {
  for (const [k, v] of Object.entries(env0)) if (v === undefined) delete process.env[k];
  else process.env[k] = v;
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
/** New home directory with these subdirectories. */
function mkHome(...dirs: string[]): string {
  const home = path.join(root, `home${n++}`);
  for (const d of ['', ...dirs]) fs.mkdirSync(path.join(home, d), { recursive: true });
  return home;
}
function writeUserDirs(dir: string, text: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'user-dirs.dirs'), text);
}
/** As written by xdg-user-dirs-update on a Greek installation. */
const GREEK = [
  '# This file is written by xdg-user-dirs-update',
  '# If you want to change or add directories, just edit the line you\'re',
  '# interested in. All local changes will be retained on the next run.',
  'XDG_DESKTOP_DIR="$HOME/Επιφάνεια εργασίας"',
  'XDG_DOWNLOAD_DIR="$HOME/Λήψεις"',
  'XDG_DOCUMENTS_DIR="$HOME/Έγγραφα"',
  'XDG_MUSIC_DIR="$HOME/Μουσική"',
  '',
].join('\n');

describe('localAppDataDir', () => {
  it('Windows: LOCALAPPDATA, αλλιώς ~/AppData/Local (όπως πριν)', () => {
    const home = mkHome();
    expect(localAppDataDir('win32', { LOCALAPPDATA: 'D:\\Τοπικά' }, home)).toBe('D:\\Τοπικά');
    expect(localAppDataDir('win32', {}, home)).toBe(path.join(home, 'AppData', 'Local'));
    expect(localAppDataDir('win32', { LOCALAPPDATA: '' }, home)).toBe(path.join(home, 'AppData', 'Local'));
  });

  it('macOS: ~/Library/Application Support, ό,τι κι αν λένε LOCALAPPDATA / XDG', () => {
    const home = mkHome();
    expect(localAppDataDir('darwin', { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local', XDG_DATA_HOME: path.join(root, 'xdg') }, home)).toBe(
      path.join(home, 'Library', 'Application Support'),
    );
  });

  it('Linux: απόλυτο XDG_DATA_HOME, αλλιώς ~/.local/share· το LOCALAPPDATA (π.χ. από WSLENV) αγνοείται', () => {
    const home = mkHome();
    const xdg = path.join(root, 'xdg-data');
    expect(localAppDataDir('linux', { XDG_DATA_HOME: xdg, LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, home)).toBe(xdg);
    expect(localAppDataDir('linux', { XDG_DATA_HOME: 'relative/share' }, home)).toBe(path.join(home, '.local', 'share'));
    expect(localAppDataDir('linux', { XDG_DATA_HOME: '' }, home)).toBe(path.join(home, '.local', 'share'));
    expect(localAppDataDir('linux', { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, home)).toBe(path.join(home, '.local', 'share'));
  });
});

describe('xdgUserDir (user-dirs.dirs)', () => {
  it('ελληνική εγκατάσταση: Επιφάνεια εργασίας, Λήψεις, Έγγραφα', () => {
    const home = mkHome();
    writeUserDirs(path.join(home, '.config'), GREEK);
    expect(xdgUserDir('DESKTOP', {}, home)).toBe(path.join(home, 'Επιφάνεια εργασίας'));
    expect(xdgUserDir('DOWNLOAD', {}, home)).toBe(path.join(home, 'Λήψεις'));
    expect(xdgUserDir('DOCUMENTS', {}, home)).toBe(path.join(home, 'Έγγραφα'));
  });

  it('απόλυτο XDG_CONFIG_HOME: διαβάζει από εκεί· σχετικό: αγνοείται (~/.config)', () => {
    const home = mkHome();
    const config = path.join(root, `config${n++}`);
    writeUserDirs(config, 'XDG_DOCUMENTS_DIR="$HOME/Από XDG_CONFIG_HOME"\n');
    writeUserDirs(path.join(home, '.config'), 'XDG_DOCUMENTS_DIR="$HOME/Από .config"\n');
    expect(xdgUserDir('DOCUMENTS', { XDG_CONFIG_HOME: config }, home)).toBe(path.join(home, 'Από XDG_CONFIG_HOME'));
    expect(xdgUserDir('DOCUMENTS', { XDG_CONFIG_HOME: 'relative/config' }, home)).toBe(path.join(home, 'Από .config'));
  });

  it('απενεργοποιημένος ("$HOME/"), σχετική διαδρομή, σχόλιο ή χωρίς αρχείο: undefined', () => {
    const none = mkHome();
    expect(xdgUserDir('DOCUMENTS', {}, none)).toBeUndefined();
    for (const line of ['XDG_DOCUMENTS_DIR="$HOME/"', 'XDG_DOCUMENTS_DIR="$HOME"', 'XDG_DOCUMENTS_DIR="Documents"', '#XDG_DOCUMENTS_DIR="$HOME/Κρυφό"', 'XDG_DOCUMENTS_DIR=$HOME/Χωρίς εισαγωγικά']) {
      const home = mkHome();
      writeUserDirs(path.join(home, '.config'), `${line}\n`);
      expect(xdgUserDir('DOCUMENTS', {}, home), line).toBeUndefined();
    }
  });

  it('απόλυτη διαδρομή, \\" και \\\\ μέσα στα εισαγωγικά, CRLF, η τελευταία γραμμή μετρά', () => {
    const home = mkHome();
    writeUserDirs(
      path.join(home, '.config'),
      ['XDG_DOWNLOAD_DIR="$HOME/Παλιό"', 'XDG_DOWNLOAD_DIR="/mnt/data/Λήψεις"', 'XDG_DOCUMENTS_DIR="$HOME/Τα \\"σκάκια\\" μου"', 'XDG_DESKTOP_DIR="$HOME/a\\\\b"', ''].join('\r\n'),
    );
    expect(xdgUserDir('DOWNLOAD', {}, home)).toBe('/mnt/data/Λήψεις');
    expect(xdgUserDir('DOCUMENTS', {}, home)).toBe(path.join(home, 'Τα "σκάκια" μου'));
    expect(xdgUserDir('DESKTOP', {}, home)).toBe(path.join(home, 'a\\b'));
  });
});

describe('documentsDir', () => {
  it('Windows: Documents → OneDrive\\Documents → OneDrive\\Έγγραφα → προσωπικός φάκελος (όπως πριν)', () => {
    const greek = mkHome(path.join('OneDrive', 'Έγγραφα'));
    expect(documentsDir('win32', {}, greek)).toBe(path.join(greek, 'OneDrive', 'Έγγραφα'));
    const both = mkHome(path.join('OneDrive', 'Έγγραφα'), path.join('OneDrive', 'Documents'));
    expect(documentsDir('win32', {}, both)).toBe(path.join(both, 'OneDrive', 'Documents'));
    const local = mkHome('Documents', path.join('OneDrive', 'Documents'));
    expect(documentsDir('win32', {}, local)).toBe(path.join(local, 'Documents'));
    const none = mkHome();
    expect(documentsDir('win32', {}, none)).toBe(none);
  });

  it('Windows: το user-dirs.dirs δεν παίζει ρόλο', () => {
    const home = mkHome('Έγγραφα');
    writeUserDirs(path.join(home, '.config'), GREEK);
    expect(documentsDir('win32', {}, home)).toBe(home);
  });

  it('Linux: ο φάκελος του xdg-user-dirs (αν υπάρχει) → ~/Documents → προσωπικός φάκελος', () => {
    const greek = mkHome('Έγγραφα', 'Documents');
    writeUserDirs(path.join(greek, '.config'), GREEK);
    expect(documentsDir('linux', {}, greek)).toBe(path.join(greek, 'Έγγραφα'));

    const missing = mkHome('Documents'); // user-dirs points to a directory that does not exist
    writeUserDirs(path.join(missing, '.config'), GREEK);
    expect(documentsDir('linux', {}, missing)).toBe(path.join(missing, 'Documents'));

    const disabled = mkHome('Documents');
    writeUserDirs(path.join(disabled, '.config'), 'XDG_DOCUMENTS_DIR="$HOME/"\n');
    expect(documentsDir('linux', {}, disabled)).toBe(path.join(disabled, 'Documents'));

    const none = mkHome();
    expect(documentsDir('linux', {}, none)).toBe(none);
  });

  it('macOS: ~/Documents, αλλιώς ο προσωπικός φάκελος (όχι OneDrive, όχι XDG)', () => {
    const mac = mkHome('Documents', 'Έγγραφα');
    writeUserDirs(path.join(mac, '.config'), GREEK);
    expect(documentsDir('darwin', {}, mac)).toBe(path.join(mac, 'Documents'));
    const onedrive = mkHome(path.join('OneDrive', 'Έγγραφα'));
    expect(documentsDir('darwin', {}, onedrive)).toBe(onedrive);
  });
});

describe('quickFolders', () => {
  const names = (list: Array<{ name: string; path: string }>) => list.map((f) => [f.name, f.path]);

  it('Windows: Επιφάνεια εργασίας του OneDrive (ελληνικά) με τον φάκελο Σκάκι, Λήψεις, Έγγραφα (όπως πριν)', () => {
    const home = mkHome(path.join('OneDrive', 'Υπολογιστής', 'Σκάκι'), 'Desktop', 'Downloads', 'Documents');
    writeUserDirs(path.join(home, '.config'), GREEK);
    expect(names(quickFolders('win32', {}, home))).toEqual([
      ['Επιφάνεια εργασίας', path.join(home, 'OneDrive', 'Υπολογιστής')],
      ['Σκάκι', path.join(home, 'OneDrive', 'Υπολογιστής', 'Σκάκι')],
      ['Λήψεις', path.join(home, 'Downloads')],
      ['Έγγραφα', path.join(home, 'Documents')],
    ]);
  });

  it('Linux: οι φάκελοι του xdg-user-dirs (ελληνικά ονόματα)', () => {
    const home = mkHome(path.join('Επιφάνεια εργασίας', 'Chess'), 'Λήψεις', 'Έγγραφα', 'Desktop', 'Downloads', 'Documents');
    writeUserDirs(path.join(home, '.config'), GREEK);
    expect(names(quickFolders('linux', {}, home))).toEqual([
      ['Επιφάνεια εργασίας', path.join(home, 'Επιφάνεια εργασίας')],
      ['Chess', path.join(home, 'Επιφάνεια εργασίας', 'Chess')],
      ['Λήψεις', path.join(home, 'Λήψεις')],
      ['Έγγραφα', path.join(home, 'Έγγραφα')],
    ]);
  });

  it('Linux χωρίς user-dirs.dirs και macOS: Desktop, Downloads, Documents (όχι OneDrive)', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const home = mkHome(path.join('OneDrive', 'Υπολογιστής'), 'Desktop', 'Downloads', 'Documents');
      expect(names(quickFolders(platform, {}, home)), platform).toEqual([
        ['Επιφάνεια εργασίας', path.join(home, 'Desktop')],
        ['Λήψεις', path.join(home, 'Downloads')],
        ['Έγγραφα', path.join(home, 'Documents')],
      ]);
    }
  });
});

describe('migrateAppDir (παλιός %APPDATA%\\SkakiBase)', () => {
  it('μόνο στα Windows· αλλού δεν αντιγράφει τίποτα', () => {
    const legacy = path.join(proc, 'Roaming', 'SkakiBase');
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, 'library.json'), '[]');
    for (const platform of ['linux', 'darwin'] as const) {
      migrateAppDir(platform);
      expect(fs.existsSync(path.join(APP_DIR, 'library.json')), platform).toBe(false);
    }
    migrateAppDir('win32');
    expect(fs.readFileSync(path.join(APP_DIR, 'library.json'), 'utf8')).toBe('[]');
  });
});
