/**
 * The local server spawns processes (engines, dialogs) and reads files, so it only accepts requests
 * from the app itself and local programs, not arbitrary open browser tabs:
 * - Host: only 127.0.0.1 / localhost on its own port (DNS rebinding)
 * - Origin: if present, must match Host (cross-site requests)
 * - Sec-Fetch-Site: block cross-site requests to /api, which can arrive without Origin (img, link).
 *   Only exception is the Lichess OAuth callback as normal navigation.
 */
import type { IncomingMessage } from 'node:http';

const LOGIN_RETURN = '/api/watch/callback';

export function isOwnRequest(req: IncomingMessage): boolean {
  const h = req.headers;
  const port = req.socket.localPort;
  const host = (h.host ?? '').toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  if (h.origin !== undefined && h.origin.toLowerCase() !== `http://${host}`) return false;
  let path: string;
  try {
    // as parsed by Router, so "/x/../api/…" counts as /api
    path = new URL(req.url ?? '/', 'http://localhost').pathname;
  } catch {
    return false;
  }
  // the page can also be opened from a link; static files are inert
  if (!path.startsWith('/api/')) return true;
  const site = h['sec-fetch-site'];
  if (site === undefined || site === 'same-origin' || site === 'none') return true;
  return req.method === 'GET' && path === LOGIN_RETURN && h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document';
}
