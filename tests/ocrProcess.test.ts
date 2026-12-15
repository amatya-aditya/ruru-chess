/**
 * Process tests for `SystemOcr` (contributed by R. L.): per-page/startup timeouts, rejecting late
 * responses after SIGKILL, restarting for the next page, queue cancellation, and launching macOS helper without PowerShell.
 */
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SystemOcr } from '../src/server/books/ocr.ts';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

function helper() {
  const p = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    kill: vi.fn((_signal?: string) => {
      p.exitCode = 1;
      p.emit('exit', 1);
      return true;
    }),
  });
  return p;
}

const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;

beforeEach(() => {
  if (process.platform === 'linux') {
    Object.defineProperty(process, 'platform', { ...origPlatform, value: 'win32' });
  }
});

afterEach(() => {
  Object.defineProperty(process, 'platform', origPlatform);
  vi.useRealTimers();
  vi.mocked(spawn).mockReset();
});

describe('SystemOcr lifecycle & timeouts', () => {
  it('τερματίζει σελίδα που έληξε χρονικά, αγνοεί παλιές απαντήσεις και επανεκκινεί για την επόμενη', async () => {
    vi.useFakeTimers();
    const children: ReturnType<typeof helper>[] = [];
    vi.mocked(spawn).mockImplementation(() => {
      const p = helper();
      children.push(p);
      queueMicrotask(() => p.stdout.write('{"pages":2,"lang":"en-US"}\n'));
      return p as unknown as ReturnType<typeof spawn>;
    });
    const ocr = new SystemOcr(null, 'en-US', { timeoutMs: 100 });
    await ocr.ready;
    const first = ocr.ocr(1, '/tmp/page1.bmp');
    const second = ocr.ocr(2, '/tmp/page2.bmp');
    await vi.advanceTimersByTimeAsync(100);
    expect((await first).error).toMatch(/page 1.*timed out/);
    expect(children[0].kill).toHaveBeenCalledWith('SIGKILL');
    expect(children).toHaveLength(2);
    children[0].stdout.write('{"page":1,"w":999,"h":999,"lines":[]}\n');
    children[0].emit('exit', 1);
    children[1].stdout.write('{"page":2,"w":80,"h":90,"lines":[]}\n');
    expect(await second).toMatchObject({ page: 2, w: 80, h: 90 });
    ocr.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('περιορίζει τον χρόνο εκκίνησης και κλείνει άμεσα χωρίς timers που μένουν ανοιχτοί', async () => {
    vi.useFakeTimers();
    const p = helper();
    vi.mocked(spawn).mockReturnValue(p as unknown as ReturnType<typeof spawn>);
    const ocr = new SystemOcr(null, 'en-US', { startupTimeoutMs: 100 });
    const startup = expect(ocr.ready).rejects.toThrow(/startup.*timed out/);
    await vi.advanceTimersByTimeAsync(100);
    await startup;
    expect(p.kill).toHaveBeenCalledWith('SIGKILL');
    ocr.close();
    expect((await ocr.ocr(1, '/tmp/page1.bmp')).error).toMatch(/closed/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ακυρώνει άμεσα τρέχοντα και αιτήματα στην ουρά με kill()', async () => {
    vi.useFakeTimers();
    const p = helper();
    vi.mocked(spawn).mockReturnValue(p as unknown as ReturnType<typeof spawn>);
    const ocr = new SystemOcr(null);
    p.stdout.write('{"pages":2}\n');
    await ocr.ready;
    const a = ocr.ocr(1, '/tmp/page1.bmp');
    const b = ocr.ocr(2, '/tmp/page2.bmp');
    await vi.advanceTimersByTimeAsync(0);
    ocr.kill();
    expect((await a).error).toMatch(/closed/);
    expect((await b).error).toMatch(/closed/);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('στο macOS ξεκινά τον εγγενή βοηθό macos-ocr, ποτέ PowerShell', async () => {
    Object.defineProperty(process, 'platform', { ...origPlatform, value: 'darwin' });
    const p = helper();
    vi.mocked(spawn).mockReturnValue(p as unknown as ReturnType<typeof spawn>);
    const ocr = new SystemOcr('/tmp/book.pdf', 'en-US');
    p.stdout.write('{"pages":3,"lang":"en-US"}\n');
    expect(await ocr.ready).toEqual({ pages: 3, lang: 'en-US' });
    const [cmd, args] = vi.mocked(spawn).mock.calls[0];
    expect(String(cmd)).toMatch(/macos-ocr/);
    expect(String(cmd)).not.toMatch(/powershell/i);
    expect(args).toEqual(['/tmp/book.pdf', 'en-US']);
    ocr.close();
  });

  it('στο Linux απορρίπτει το SystemOcr (δεν υπάρχει εγγενές OCR)', () => {
    Object.defineProperty(process, 'platform', { ...origPlatform, value: 'linux' });
    expect(() => new SystemOcr(null)).toThrow(/Windows και macOS/);
    expect(spawn).not.toHaveBeenCalled();
  });
});
