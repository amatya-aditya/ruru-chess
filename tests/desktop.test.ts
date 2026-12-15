/**
 * Without Electron (dev / portable): which Chromium-based browser opens windows and EPUB -> PDF, which command
 * opens a link per OS, and that a missing executable does not crash the server. Without real
 * spawns (mocked node:child_process) and, except for one Linux / macOS only test, without disk I/O.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (original) => ({ ...(await original<object>()), spawn }));

const { chromiumCandidates, findChromium, openUrlCommand, spawnDetached } = await import('../src/server/desktop.ts');

const fakeChild = () => Object.assign(new EventEmitter(), { unref: vi.fn() });

afterEach(() => {
  spawn.mockReset();
  vi.restoreAllMocks();
});

describe('browser τύπου Chromium', () => {
  const WIN_ENV = { 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' };

  it('Windows: οι 3 πρώτοι ίδιοι με τον παλιό κατάλογο του window.ts, μετά Chrome x86 και Chrome ανά χρήστη', () => {
    const before = [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ].map((p) => path.win32.normalize(p));
    const list = chromiumCandidates('win32', WIN_ENV, 'C:\\Users\\u');
    expect(list.slice(0, 3)).toEqual(before);
    expect(list.slice(3)).toEqual(['C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe']);
    // without env vars: the same defaults, without per-user Chrome
    expect(chromiumCandidates('win32', {}, 'C:\\Users\\u').slice(0, 3)).toEqual(before);
    expect(chromiumCandidates('win32', {}, 'C:\\Users\\u')).toHaveLength(4);
  });

  it('Windows: ο πρώτος που υπάρχει, αλλιώς null', () => {
    const chrome = 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
    expect(findChromium('win32', { env: WIN_ENV, usable: (f) => f === chrome })).toBe(chrome);
    expect(findChromium('win32', { env: WIN_ENV, usable: () => false })).toBeNull();
  });

  it('macOS: Edge, Chrome, Chromium σε /Applications και ~/Applications', () => {
    const list = chromiumCandidates('darwin', {}, '/Users/u');
    expect(list).toEqual([
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Users/u/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Users/u/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Users/u/Applications/Chromium.app/Contents/MacOS/Chromium',
    ]);
    const mine = '/Users/u/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    expect(findChromium('darwin', { home: '/Users/u', usable: (f) => f === mine })).toBe(mine);
  });

  it('Linux: ονόματα στο PATH (μόνο απόλυτοι φάκελοι, χωρίς διπλά), τα snap στο τέλος', () => {
    const env = { PATH: '/snap/bin:/usr/local/bin:.:relative/bin::/usr/bin:/usr/bin' };
    const list = chromiumCandidates('linux', env, '/home/u');
    expect(list.slice(0, 4)).toEqual(['/usr/local/bin/microsoft-edge', '/usr/bin/microsoft-edge', '/usr/local/bin/microsoft-edge-stable', '/usr/bin/microsoft-edge-stable']);
    expect(list).toHaveLength(18);
    expect(list.slice(12)).toEqual(list.filter((p) => p.startsWith('/snap/')));
    expect(list.slice(0, 12).some((p) => p.startsWith('/snap/') || p.includes('relative'))).toBe(false);
    // Edge before Chrome, and a native Chromium before its snap (even if /snap/bin comes first in PATH)
    const has = (...files: string[]) => ({ env, usable: (f: string) => files.includes(f) });
    expect(findChromium('linux', has('/usr/bin/google-chrome', '/usr/local/bin/microsoft-edge'))).toBe('/usr/local/bin/microsoft-edge');
    expect(findChromium('linux', has('/snap/bin/chromium', '/usr/bin/chromium-browser'))).toBe('/usr/bin/chromium-browser');
    expect(findChromium('linux', has('/snap/bin/chromium'))).toBe('/snap/bin/chromium');
    expect(findChromium('linux', { env: { PATH: '' }, usable: () => true })).toBeNull();
  });

  it.runIf(process.platform !== 'win32')('Linux / macOS: χωρίς δικαίωμα εκτέλεσης δεν μετρά', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruru-chromium-'));
    try {
      const exe = path.join(dir, 'chromium');
      fs.writeFileSync(exe, '#!/bin/sh\n');
      fs.chmodSync(exe, 0o644);
      expect(findChromium('linux', { env: { PATH: dir } })).toBeNull();
      fs.chmodSync(exe, 0o755);
      expect(findChromium('linux', { env: { PATH: dir } })).toBe(exe);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('openUrlCommand', () => {
  it('ανά λειτουργικό· το URL (με & ? = , και ελληνικά) μένει ακέραιο, ένα όρισμα', () => {
    const url = 'https://www.google.com/maps/search/?api=1&query=Αθήνα&ll=37.98,23.72';
    expect(openUrlCommand(url, 'win32')).toEqual({ cmd: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] });
    expect(openUrlCommand(url, 'darwin')).toEqual({ cmd: 'open', args: [url] });
    expect(openUrlCommand(url, 'linux')).toEqual({ cmd: 'xdg-open', args: [url] });
    expect(openUrlCommand('http://127.0.0.1:4747/api/watch/callback?code=a&state=b', 'linux')?.args).toEqual(['http://127.0.0.1:4747/api/watch/callback?code=a&state=b']);
    expect(openUrlCommand('HTTPS://LICHESS.ORG/', 'darwin')?.args).toEqual(['HTTPS://LICHESS.ORG/']);
  });

  it('μόνο http / https: όχι file:, javascript:, «-διακόπτες», κενά ή χαρακτήρες ελέγχου', () => {
    const bad = [
      'file:///etc/passwd',
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'mailto:a@b.c',
      'ftp://example.com/',
      'smb://host/share',
      '-x',
      '--help',
      '-https://example.com',
      ' https://example.com',
      'https://example.com/\nrm -rf ~',
      'https://example.com/\x07',
      'https:/example.com',
      'https://',
      'not a url',
      '',
      'C:\\Windows\\System32\\calc.exe',
      '/usr/bin/xcalc',
    ];
    for (const platform of ['win32', 'darwin', 'linux'] as const) for (const url of bad) expect(openUrlCommand(url, platform), `${platform}: ${JSON.stringify(url)}`).toBeNull();
  });
});

describe('spawnDetached', () => {
  it('ανεξάρτητο από τον server (detached, χωρίς stdio, unref), με τις επιπλέον επιλογές', () => {
    const child = fakeChild();
    spawn.mockReturnValueOnce(child);
    expect(spawnDetached('cmd', ['/c', 'start', '', 'http://127.0.0.1:4747/'], { windowsHide: true })).toBe(child);
    expect(spawn).toHaveBeenCalledWith('cmd', ['/c', 'start', '', 'http://127.0.0.1:4747/'], { detached: true, stdio: 'ignore', windowsHide: true });
    expect(child.unref).toHaveBeenCalled();
  });

  it('πρόγραμμα που λείπει (ENOENT, π.χ. χωρίς xdg-open): γράφεται στο log, ο server δεν πέφτει', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const child = fakeChild();
    spawn.mockReturnValueOnce(child);
    spawnDetached('xdg-open', ['https://lichess.org/']);
    // without a handler, emit('error') would throw (and on the server, would crash it)
    expect(() => child.emit('error', Object.assign(new Error('spawn xdg-open ENOENT'), { code: 'ENOENT' }))).not.toThrow();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('xdg-open'));
  });

  it('σφάλμα ήδη στην κλήση του spawn: null, χωρίς εξαίρεση', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    spawn.mockImplementationOnce(() => {
      throw new TypeError('The argument must be a string without null bytes');
    });
    expect(spawnDetached('open', ['x'])).toBeNull();
  });
});
