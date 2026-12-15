/**
 * "Opponent Prep" triggered from elsewhere (e.g. Databases search): pre-fills the opponent in the
 * tab form. The tab may not be open yet, so the request stays here until consumed.
 */
export interface PrepRequest {
  /** player name from a database (e.g. "Carlsen, Magnus") */
  name: string;
}

let pending: PrepRequest | null = null;

export function requestPrep(r: PrepRequest): void {
  pending = r;
  window.dispatchEvent(new CustomEvent('knightbase:prep'));
}

export function takePrep(): PrepRequest | null {
  const r = pending;
  pending = null;
  return r;
}
