/**
 * Dialogs and "Show in folder" via Electron (window.ts + /api/window/host): over IPC when Electron started
 * the server, otherwise via the /api/window/host stream and POST /api/window/host/reply, only if the host declared
 * support (an older Electron won't reply, falling back to the OS dialog). If the stream drops, return [] (never
 * hang). Local server on 127.0.0.1 (port 0) using the same router and guard as the app; mock IPC.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Router } from '../src/server/http.ts';
import { registerWindowHost } from '../src/server/api.ts';
import { askHost, askHostScreenSnip, hasHostCap, normalizeZoomFactor, resolveHostReply, resolveHostSnipReply, setHostZoom, setWindowDelegate, showItem, type FileDialogRequest, type HostMessage, type ScreenSnipRequest } from '../src/server/window.ts';

delete process.env.RURU_ELECTRON;

const REQ: Omit<FileDialogRequest, 'id'> = { type: 'file-dialog', mode: 'open', multi: true, filters: [{ name: 'PGN (*.pgn)', extensions: ['pgn'] }], defaultPath: '/home/u/Σκάκι' };

describe('μέσω delegate (χωρίς HTTP)', () => {
  let detach: (() => void) | null = null;
  afterEach(() => {
    detach?.();
    detach = null;
  });

  it('χωρίς host: null / false (ο διάλογος του λειτουργικού)', () => {
    expect(askHost(REQ)).toBeNull();
    expect(showItem('/home/u/a.pgn')).toBe(false);
    expect(setHostZoom(1.25)).toBe(false);
    expect(hasHostCap('set-zoom')).toBe(false);
  });

  it('host χωρίς δηλωμένες δυνατότητες (παλιό Electron): null / false, και δεν του στέλνεται τίποτα', () => {
    const got: HostMessage[] = [];
    detach = setWindowDelegate((m) => (got.push(m), true));
    expect(askHost(REQ)).toBeNull();
    expect(showItem('/home/u/a.pgn')).toBe(false);
    expect(setHostZoom(1.25)).toBe(false);
    expect(got).toEqual([]);
  });

  it('setHostZoom & normalizeZoomFactor', () => {
    expect(normalizeZoomFactor(undefined)).toBe(1);
    expect(normalizeZoomFactor(125)).toBe(1.25);
    expect(normalizeZoomFactor(50)).toBe(0.8);
    expect(normalizeZoomFactor(250)).toBe(1.6);
    const got: HostMessage[] = [];
    detach = setWindowDelegate((m) => (got.push(m), true), ['set-zoom']);
    expect(hasHostCap('set-zoom')).toBe(true);
    expect(setHostZoom(1.4)).toBe(true);
    expect(setHostZoom(2.5)).toBe(true);
    expect(got).toEqual([
      { type: 'set-zoom', factor: 1.4 },
      { type: 'set-zoom', factor: 1.6 },
    ]);
  });

  it('host με δυνατότητες: ο διάλογος πάει σε αυτόν και η απάντηση λύνει το αίτημα (μία φορά)', async () => {
    const got: HostMessage[] = [];
    detach = setWindowDelegate((m) => (got.push(m), true), ['file-dialog', 'show-item']);
    const answer = askHost(REQ)!;
    expect(answer).toBeInstanceOf(Promise);
    const sent = got[0] as FileDialogRequest;
    expect(sent).toEqual({ ...REQ, id: expect.any(String) });
    // invalid replies: nothing (the request is still pending)
    expect(resolveHostReply('άγνωστο', ['/x'])).toBe(false);
    expect(resolveHostReply(sent.id, '/x')).toBe(false);
    expect(resolveHostReply(sent.id, [1])).toBe(false);
    expect(resolveHostReply(sent.id, ['/home/u/Σκάκι/α β.pgn', '/home/u/Σκάκι/-rf.pgn'])).toBe(true);
    await expect(answer).resolves.toEqual(['/home/u/Σκάκι/α β.pgn', '/home/u/Σκάκι/-rf.pgn']);
    expect(resolveHostReply(sent.id, [])).toBe(false);
    // "Show in folder"
    expect(showItem('/home/u/Σκάκι/α β.pgn')).toBe(true);
    expect(got[1]).toEqual({ type: 'show-item', path: '/home/u/Σκάκι/α β.pgn' });
  });

  it('αποσύνδεση του host: ό,τι περίμενε από αυτόν λύνεται σε [] (όχι όμως του νέου host)', async () => {
    const old = setWindowDelegate(() => true, ['file-dialog']);
    const fromOld = askHost(REQ)!;
    const sent: HostMessage[] = [];
    detach = setWindowDelegate((m) => (sent.push(m), true), ['file-dialog']);
    const fromNew = askHost(REQ)!;
    old();
    await expect(fromOld).resolves.toEqual([]);
    expect(resolveHostReply((sent[0] as FileDialogRequest).id, ['/a.pgn'])).toBe(true);
    await expect(fromNew).resolves.toEqual(['/a.pgn']);
  });

  it('η ροή του host έκλεισε μόλις τώρα (delegate → false): null, χωρίς εκκρεμότητα', () => {
    const sent: HostMessage[] = [];
    detach = setWindowDelegate((m) => (sent.push(m), false), ['file-dialog', 'show-item']);
    expect(askHost(REQ)).toBeNull();
    expect(resolveHostReply((sent[0] as FileDialogRequest).id, [])).toBe(false);
    expect(showItem('/a.pgn')).toBe(false);
  });

  it('screen-snip μέσω delegate: απάντηση, σφάλμα, ακύρωση και αποσύνδεση', async () => {
    expect(askHostScreenSnip('el')).toBeNull();
    const got: HostMessage[] = [];
    detach = setWindowDelegate((m) => (got.push(m), true), ['screen-snip']);
    expect(hasHostCap('screen-snip')).toBe(true);
    const p = askHostScreenSnip('el')!;
    const req = got[0] as ScreenSnipRequest;
    expect(req).toEqual({ type: 'screen-snip', id: expect.any(String), lang: 'el' });
    expect(resolveHostSnipReply(req.id, { png: '' })).toBe(false);
    expect(resolveHostSnipReply(req.id, { png: 'iVBORw0KGgo=', width: 320, height: 240, dpi: 180 })).toBe(true);
    await expect(p).resolves.toEqual({ png: 'iVBORw0KGgo=', width: 320, height: 240, dpi: 180 });
    expect(resolveHostSnipReply(req.id, { cancelled: true })).toBe(false);

    const p2 = askHostScreenSnip('en')!;
    detach();
    detach = null;
    await expect(p2).resolves.toEqual({ cancelled: true });
  });

  it('screen-snip πολλαπλών σελίδων: waitFirst/existingCount/maxSnips και απάντηση snips[]', async () => {
    const got: HostMessage[] = [];
    detach = setWindowDelegate((m) => (got.push(m), true), ['screen-snip']);
    const p = askHostScreenSnip('el', { waitFirst: true, existingCount: 1, maxSnips: 8 })!;
    const req = got[0] as ScreenSnipRequest;
    expect(req).toEqual({ type: 'screen-snip', id: expect.any(String), lang: 'el', waitFirst: true, existingCount: 1, maxSnips: 8 });
    expect(resolveHostSnipReply(req.id, { snips: [] })).toBe(false);
    expect(
      resolveHostSnipReply(req.id, {
        snips: [
          { png: 'AAA=', width: 300, height: 200, dpi: 144 },
          { png: 'BBB=', width: 320, height: 240, dpi: 180 },
        ],
      }),
    ).toBe(true);
    await expect(p).resolves.toEqual({
      snips: [
        { png: 'AAA=', width: 300, height: 200, dpi: 144 },
        { png: 'BBB=', width: 320, height: 240, dpi: 180 },
      ],
    });
  });
});

describe('μέσω IPC (το Electron ξεκίνησε τον server)', () => {
  const saved = { send: process.send, connected: Object.getOwnPropertyDescriptor(process, 'connected') };
  const sent: unknown[] = [];
  /** listeners added by askHost (called directly: not process.emit, which would also reach vitest's channel) */
  const added = (event: 'message' | 'disconnect', before: Function[]) => process.listeners(event).filter((l) => !before.includes(l)) as Array<(m?: unknown) => void>;

  beforeAll(() => {
    process.env.RURU_ELECTRON = '1';
    // only our own messages are intercepted; everything else (vitest's own channel) passes through normally
    const ours = (m: unknown) => ['file-dialog', 'show-item', 'set-zoom', 'screen-snip'].includes((m as { type?: string } | null)?.type ?? '');
    process.send = vi.fn((m: unknown, ...rest: unknown[]) => (ours(m) ? (sent.push(m), true) : (saved.send as (...a: unknown[]) => boolean).call(process, m, ...rest))) as unknown as typeof process.send;
    Object.defineProperty(process, 'connected', { value: true, configurable: true, writable: true });
  });
  afterAll(() => {
    delete process.env.RURU_ELECTRON;
    process.send = saved.send;
    if (saved.connected) Object.defineProperty(process, 'connected', saved.connected);
    else delete (process as { connected?: boolean }).connected;
  });

  it('απάντηση {type: host-reply, id, paths}: λύνει μόνο το δικό της αίτημα και καθαρίζει τους listeners', async () => {
    const msgBefore = process.listeners('message');
    const discBefore = process.listeners('disconnect');
    const answer = askHost(REQ)!;
    const req = sent.at(-1) as FileDialogRequest;
    expect(req).toEqual({ ...REQ, id: expect.any(String) });
    const [onMessage] = added('message', msgBefore);
    onMessage({ type: 'host-reply', id: 'άλλο', paths: ['/x'] });
    onMessage({ type: 'print-pdf-done', id: req.id, ok: true });
    onMessage({ type: 'host-reply', id: req.id, paths: ['/home/u/Σκάκι/α β.pgn'] });
    await expect(answer).resolves.toEqual(['/home/u/Σκάκι/α β.pgn']);
    expect(process.listeners('message')).toEqual(msgBefore);
    expect(process.listeners('disconnect')).toEqual(discBefore);
  });

  it('άκυρα paths: []· αποσύνδεση του Electron: [] (ποτέ κρέμασμα)', async () => {
    const msgBefore = process.listeners('message');
    const discBefore = process.listeners('disconnect');
    const bad = askHost(REQ)!;
    added('message', msgBefore)[0]({ type: 'host-reply', id: (sent.at(-1) as FileDialogRequest).id, paths: 'C:\\Windows' });
    await expect(bad).resolves.toEqual([]);

    const gone = askHost(REQ)!;
    added('disconnect', discBefore)[0]();
    await expect(gone).resolves.toEqual([]);
    expect(process.listeners('message')).toEqual(msgBefore);
    expect(process.listeners('disconnect')).toEqual(discBefore);
  });

  it('«Εμφάνιση στον φάκελο», zoom και screen-snip με IPC', async () => {
    expect(showItem('/home/u/a.pgn')).toBe(true);
    expect(sent.at(-1)).toEqual({ type: 'show-item', path: '/home/u/a.pgn' });
    expect(hasHostCap('set-zoom')).toBe(true);
    expect(setHostZoom(1.25)).toBe(true);
    expect(sent.at(-1)).toEqual({ type: 'set-zoom', factor: 1.25 });

    const msgBefore = process.listeners('message');
    const snipPromise = askHostScreenSnip('en')!;
    const req = sent.at(-1) as ScreenSnipRequest;
    expect(req).toEqual({ type: 'screen-snip', id: expect.any(String), lang: 'en' });
    added('message', msgBefore)[0]({ type: 'host-reply', id: req.id, snip: { png: 'AAAA', width: 200, height: 200, dpi: 144 } });
    await expect(snipPromise).resolves.toEqual({ png: 'AAAA', width: 200, height: 200, dpi: 144 });
  });
});

describe('μέσω HTTP: /api/window/host και /api/window/host/reply', () => {
  let server: http.Server;
  let base = '';

  beforeAll(async () => {
    const r = new Router();
    registerWindowHost(r);
    server = await r.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    return new Promise<void>((done) => void server.close(() => done()));
  });

  /** A mock "Electron" connected to the stream: the messages it receives, one by one. */
  function connectHost(headers: Record<string, string>): Promise<{ status: number; next: () => Promise<HostMessage>; close: () => void }> {
    return new Promise((resolve, reject) => {
      const queue: HostMessage[] = [];
      const waiting: Array<(m: HostMessage) => void> = [];
      let buf = '';
      const req = http.get(`${base}/api/window/host`, { agent: false, headers }, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buf += chunk;
          let i;
          while ((i = buf.indexOf('\n')) !== -1) {
            const m = JSON.parse(buf.slice(0, i)) as HostMessage;
            buf = buf.slice(i + 1);
            const w = waiting.shift();
            if (w) w(m);
            else queue.push(m);
          }
        });
        res.on('error', () => {});
        resolve({
          status: res.statusCode!,
          next: () => new Promise((r) => (queue.length ? r(queue.shift()!) : waiting.push(r))),
          close: () => req.destroy(),
        });
      });
      req.on('error', (e) => (e.message === 'socket hang up' ? undefined : reject(e)));
    });
  }

  /** Like Electron (postHostReply): Node fetch, using the server's same guard (guard.ts). */
  const reply = (body: unknown, headers: Record<string, string> = { 'X-KnightBase': 'electron' }) =>
    fetch(`${base}/api/window/host/reply`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.status);

  it('ροή χωρίς X-KnightBase: 403', async () => {
    const host = await connectHost({});
    expect(host.status).toBe(403);
    host.close();
  });

  it('Electron με δυνατότητες: ο διάλογος πάει από τη ροή, η απάντηση έρχεται στο /reply (403 χωρίς header, 400 για άκυρη)', async () => {
    const host = await connectHost({ 'X-KnightBase': 'electron', 'X-Ruru-Host-Caps': 'file-dialog, show-item' });
    expect(host.status).toBe(200);
    const answer = askHost(REQ)!;
    expect(answer).not.toBeNull();
    const msg = (await host.next()) as FileDialogRequest;
    expect(msg).toEqual({ ...REQ, id: expect.any(String) });

    expect(await reply({ id: msg.id, paths: ['/x'] }, {})).toBe(403);
    expect(await reply({ id: msg.id, paths: ['/x'] }, { 'X-KnightBase': 'quit' })).toBe(403);
    expect(await reply({ id: 'άγνωστο', paths: ['/x'] })).toBe(400);
    expect(await reply({ id: msg.id, paths: '/x' })).toBe(400);
    expect(await reply({ id: msg.id, paths: ['/home/u/Σκάκι/α β.pgn'] })).toBe(200);
    await expect(answer).resolves.toEqual(['/home/u/Σκάκι/α β.pgn']);
    expect(await reply({ id: msg.id, paths: [] })).toBe(400);

    expect(showItem('/home/u/Σκάκι/α β.pgn')).toBe(true);
    expect(await host.next()).toEqual({ type: 'show-item', path: '/home/u/Σκάκι/α β.pgn' });
    host.close();
  });

  it('παλιό Electron (χωρίς X-Ruru-Host-Caps): null / false, ο διάλογος του λειτουργικού', async () => {
    const host = await connectHost({ 'X-KnightBase': 'electron' });
    expect(host.status).toBe(200);
    expect(askHost(REQ)).toBeNull();
    expect(showItem('/home/u/a.pgn')).toBe(false);
    host.close();
  });

  it('η ροή κόβεται ενώ ο διάλογος είναι ανοιχτός: το αίτημα λύνεται σε []', async () => {
    const host = await connectHost({ 'X-KnightBase': 'electron', 'X-Ruru-Host-Caps': 'file-dialog' });
    const answer = askHost(REQ)!;
    const msg = (await host.next()) as FileDialogRequest;
    host.close();
    await expect(answer).resolves.toEqual([]);
    expect(await reply({ id: msg.id, paths: ['/x'] })).toBe(400);
  });

  it('HTTP /api/window/caps & /api/window/screen-snip', async () => {
    const capsNoHost = (await fetch(`${base}/api/window/caps`).then((r) => r.json())) as { caps: string[] };
    expect(capsNoHost.caps).toEqual([]);
    const noHostRes = await fetch(`${base}/api/window/screen-snip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: 'el' }),
    });
    expect(noHostRes.status).toBe(501);

    const host = await connectHost({ 'X-KnightBase': 'electron', 'X-Ruru-Host-Caps': 'screen-snip, set-zoom' });
    const capsWithHost = (await fetch(`${base}/api/window/caps`).then((r) => r.json())) as { caps: string[] };
    expect(capsWithHost.caps).toEqual(['set-zoom', 'screen-snip']);

    const reqPromise = fetch(`${base}/api/window/screen-snip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: 'el' }),
    }).then((r) => r.json());
    const msg = (await host.next()) as ScreenSnipRequest;
    expect(msg.type).toBe('screen-snip');
    expect(msg.lang).toBe('el');
    expect(await reply({ id: msg.id, snip: { png: 'iVBORw0KGgo=', width: 400, height: 400, dpi: 144 } })).toBe(200);
    await expect(reqPromise).resolves.toEqual({ png: 'iVBORw0KGgo=', width: 400, height: 400, dpi: 144 });

    const multiPromise = fetch(`${base}/api/window/screen-snip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: 'el', waitFirst: true, existingCount: 2, maxSnips: 8 }),
    }).then((r) => r.json());
    const multiMsg = (await host.next()) as ScreenSnipRequest;
    expect(multiMsg).toEqual({ type: 'screen-snip', id: expect.any(String), lang: 'el', waitFirst: true, existingCount: 2, maxSnips: 8 });
    expect(
      await reply({
        id: multiMsg.id,
        snip: {
          snips: [
            { png: 'P1==', width: 500, height: 300, dpi: 144 },
            { png: 'P2==', width: 500, height: 320, dpi: 144 },
          ],
        },
      }),
    ).toBe(200);
    await expect(multiPromise).resolves.toEqual({
      snips: [
        { png: 'P1==', width: 500, height: 300, dpi: 144 },
        { png: 'P2==', width: 500, height: 320, dpi: 144 },
      ],
    });
    host.close();
  });
});
