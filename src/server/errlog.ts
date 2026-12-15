/**
 * Error log file: Documents\Ruru\.knightbase\errors.log (up to ~1 MB, then rotated to errors.log.old).
 * The app runs without a console, so server errors would otherwise be lost; users send this file when troubleshooting.
 */
import fs from 'node:fs';
import path from 'node:path';
import { APP_DIR } from './paths.ts';

export const ERROR_LOG = path.join(APP_DIR, 'errors.log');

export function logError(err: unknown, where = ''): void {
  console.error('Σφάλμα:', err);
  try {
    if (fs.existsSync(ERROR_LOG) && fs.statSync(ERROR_LOG).size > 1_000_000) fs.renameSync(ERROR_LOG, `${ERROR_LOG}.old`);
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    fs.appendFileSync(ERROR_LOG, `${new Date().toISOString()}${where ? ` ${where}` : ''} ${text}\n`);
  } catch {
    // (missing folder or write permission: console output only)
  }
}
