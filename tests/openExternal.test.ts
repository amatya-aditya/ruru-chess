/**
 * External links: with Electron, Electron opens them itself (it is in front, so the browser comes to the front too);
 * from the background server, the page used to open behind the app. Without Electron: OS
 * command (desktop.ts), only for http / https. Mocked node:child_process: no real process or window.
 */
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn((..._args: unknown[]) => Object.assign(new EventEmitter(), { unref: () => {} })));
vi.mock('node:child_process', async (original) => ({ ...(await original<object>()), spawn }));
// without browser control channel (DevToolsActivePort) and without system browser
vi.mock('../src/server/browser.ts', () => ({ browserArgs: () => ['--user-data-dir=PROFILE'], connectBrowser: vi.fn() }));
vi.mock('../src/server/desktop.ts', async (original) => ({ ...(await original<object>()), findChromium: vi.fn(() => null) }));
// (watch.ts reads the Lichess account: not the user's token)
vi.mock('../src/server/paths.ts', async (original) => ({ ...(await original<object>()), APP_DIR: path.join(os.tmpdir(), `ruru-openexternal-${process.pid}`) }));

delete process.env.RURU_ELECTRON;
const { openAppWindow, openExternal, setWindowDelegate } = await import('../src/server/window.ts');
const { findChromium, openUrlCommand } = await import('../src/server/desktop.ts');
const { connectBrowser } = await import('../src/server/browser.ts');
const { registerWatch } = await import('../src/server/watch.ts');
type HostMessage = import('../src/server/window.ts').HostMessage;

afterEach(() => {
  spawn.mockClear();
  vi.mocked(connectBrowser).mockClear();
});

it('με συνδεδεμένο Electron ο σύνδεσμος πάει σε αυτό, όχι στον browser από τον server', () => {
  const got: HostMessage[] = [];
  const detach = setWindowDelegate((m) => {
    got.push(m);
    return true;
  });
  openExternal('https://github.com/RuruChess/ruru-chess');
  detach();
  expect(got).toEqual([{ type: 'open-link', url: 'https://github.com/RuruChess/ruru-chess' }]);
  expect(spawn).not.toHaveBeenCalled();
});

describe('χωρίς Electron', () => {
  it('σύνδεσμος: η εντολή του λειτουργικού, με το URL ακέραιο ως ένα όρισμα', () => {
    const url = 'https://calendar.fide.com/calendar.php?country=GRE&month=12&year=2026';
    openExternal(url);
    const open = openUrlCommand(url)!;
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith(open.cmd, open.args, expect.objectContaining({ detached: true, stdio: 'ignore' }));
    expect(open.args.at(-1)).toBe(url);
  });

  it('σύνδεσμος που δεν είναι http / https: τίποτα', () => {
    for (const url of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', '--help']) openExternal(url);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('παράθυρο με Edge / Chrome / Chromium: --app στο προφίλ της εφαρμογής, και κανάλι ελέγχου', () => {
    vi.mocked(findChromium).mockReturnValueOnce('/opt/chromium/chrome').mockReturnValueOnce('/opt/chromium/chrome');
    openAppWindow('http://127.0.0.1:4747/#open=abc', { w: 1500, h: 950 }, undefined, { maximized: true });
    openAppWindow('http://127.0.0.1:4747/#closeprompt=xyz', { w: 540, h: 330 }, { x: 10, y: 20 });
    expect(spawn.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ['/opt/chromium/chrome', ['--user-data-dir=PROFILE', '--app=http://127.0.0.1:4747/#open=abc', '--start-maximized']],
      ['/opt/chromium/chrome', ['--user-data-dir=PROFILE', '--app=http://127.0.0.1:4747/#closeprompt=xyz', '--window-size=540,330', '--window-position=10,20']],
    ]);
    expect(connectBrowser).toHaveBeenCalledTimes(2);
  });

  it('παράθυρο χωρίς browser τύπου Chromium: στον προεπιλεγμένο browser (Windows: cmd start, όπως πριν)', () => {
    const url = 'http://127.0.0.1:4747/#open=abc';
    openAppWindow(url);
    if (process.platform === 'win32') expect(spawn).toHaveBeenCalledWith('cmd', ['/c', 'start', '', url], expect.objectContaining({ detached: true, stdio: 'ignore', windowsHide: true }));
    else expect(spawn).toHaveBeenCalledWith(openUrlCommand(url)!.cmd, [url], expect.objectContaining({ detached: true, stdio: 'ignore' }));
    expect(connectBrowser).not.toHaveBeenCalled();
  });
});

describe('«Σύνδεση με Lichess» (watch.ts)', () => {
  const posts = new Map<string, (req: unknown) => unknown>();
  registerWatch({ get: () => {}, post: (p: string, h: (req: unknown) => unknown) => posts.set(p, h), put: () => {}, del: () => {}, broadcast: () => {} } as never, { settings: { watchLive: true } } as never);
  const login = () => posts.get('/api/watch/login')!({ raw: { socket: { localPort: 4999 } } }) as { url: string };

  it('ο σύνδεσμος OAuth πάει από το openExternal: με Electron στο Electron', () => {
    const got: HostMessage[] = [];
    const detach = setWindowDelegate((m) => {
      got.push(m);
      return true;
    });
    const { url } = login();
    detach();
    expect(url).toMatch(/^https:\/\/lichess\.org\/oauth\?/);
    expect(new URL(url).searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4999/api/watch/callback');
    expect(got).toEqual([{ type: 'open-link', url }]);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('χωρίς Electron: η εντολή του λειτουργικού (Windows: rundll32, όπως πριν)', () => {
    const { url } = login();
    const open = openUrlCommand(url)!;
    expect(spawn).toHaveBeenCalledWith(open.cmd, open.args, expect.objectContaining({ detached: true, stdio: 'ignore' }));
    if (process.platform === 'win32') expect(open).toEqual({ cmd: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] });
  });
});
