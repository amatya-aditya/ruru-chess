/**
 * Friends in Ruru: messages between the app and the server (relay/, UserHub) and shared rules
 * (name, TAG, recovery code, limits). Used by both the server and the app (no DOM).
 *
 * Teams (phase 2): named team, members with roles (owner, admin, member), team chat, and shared analysis
 * for the whole team. Joining requires an invitation from an owner or admin.
 *
 * Account: Name#TAG (the 4-digit TAG is assigned by the server). The secret key stays on the user's machine
 * (ui.social), and only its SHA-256 is stored on the server. The recovery code is the same key in groups of 4.
 */

/** What the user is doing: "online" (idle), "away", in a game, in shared analysis, or offline. */
export type Status = 'online' | 'away' | 'game' | 'analysis' | 'offline';

export interface Presence {
  s: Status;
  /** room ID of the game or analysis session (on the same server) */
  room?: string;
  /** the game is still waiting for an opponent */
  open?: boolean;
}

/** Activity sent by the app for itself (null = simply online). */
export interface Activity {
  s: 'away' | 'game' | 'analysis';
  room?: string;
  open?: boolean;
}

export interface Person {
  id: string;
  name: string;
  tag: string;
}

/** friend: friends; in: incoming friend request; out: outgoing friend request. */
export type FriendState = 'friend' | 'in' | 'out';

/** User's usernames on other sites (visible only to friends). */
export interface Accounts {
  lichess?: string;
  chesscom?: string;
}

export interface Friend extends Person {
  state: FriendState;
  p: Presence;
  unread: number;
  /** last message timestamp in the conversation */
  lastAt: number;
  /** Lichess / Chess.com handles (visible only to friends) */
  acc?: Accounts;
}

/** Lichess (2-20) and Chess.com (3-25): Latin letters, digits, _ and -. */
const SITE_USER_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,24}$/;

/** Parses a username from user input (also accepts "@name" or a profile link); null if invalid. */
export function cleanSiteUser(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(lichess\.org\/@\/|chess\.com\/(member|players?)\/)/i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
  return SITE_USER_RE.test(s) ? s : null;
}

/** Sanitizes submitted accounts: keeps only known, validated fields (null if none remain). */
export function cleanAccounts(v: unknown): Accounts | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const acc: Accounts = {};
  const li = cleanSiteUser(o.lichess);
  if (li) acc.lichess = li;
  const cc = cleanSiteUser(o.chesscom);
  if (cc) acc.chesscom = cc;
  return acc.lichess || acc.chesscom ? acc : null;
}

export interface DmMsg {
  id: number;
  from: string;
  kind: 'text' | 'invite' | 'file';
  /** plain text, JSON {kind, room} for an invite, or JSON FileShare for a file */
  text: string;
  at: number;
  /** in team chat: message author (may not be a friend) */
  name?: string;
  tag?: string;
}

export type TeamRole = 'owner' | 'admin' | 'member';

/** A team as shown in the user's list. */
export interface TeamRow {
  id: string;
  name: string;
  role: TeamRole;
  /** member: active member; invited: pending invite awaiting response */
  state: 'member' | 'invited';
  count: number;
  unread: number;
  lastAt: number;
  /** who sent the invite (when invited) */
  by?: string;
}

export interface TeamMember extends Person {
  role: TeamRole;
  p: Presence;
}

export interface TeamInfo {
  id: string;
  name: string;
  members: TeamMember[];
  /** pending invitations */
  invites: Person[];
}

export interface Invite {
  kind: 'game' | 'analysis';
  room: string;
  /** game: time control ("5+3"; '' for untimed) */
  tc?: string;
  /** game: side the invited player plays */
  color?: 'white' | 'black' | 'random';
  /** analysis: which game (e.g. "Banikas - Vysochin") */
  title?: string;
}

const TC_RE = /^\d{1,3}\+\d{1,3}$/;

/** Sanitizes a user-submitted invite: keeps only known, validated fields (shared by server and client). */
export function cleanInvite(v: unknown): Invite | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if ((o.kind !== 'game' && o.kind !== 'analysis') || typeof o.room !== 'string' || !ROOM_ID_RE.test(o.room)) return null;
  const inv: Invite = { kind: o.kind, room: o.room };
  if (o.kind === 'game') {
    if (o.tc === '' || (typeof o.tc === 'string' && TC_RE.test(o.tc))) inv.tc = o.tc;
    if (o.color === 'white' || o.color === 'black' || o.color === 'random') inv.color = o.color;
  } else {
    const title = cleanText(o.title).replace(/\s+/g, ' ').slice(0, 80);
    if (title) inv.title = title;
  }
  return inv;
}

/** Games (plain-text PGN) sent to a friend or team; the file stays on the server for 7 days. */
export interface FileShare {
  id: string;
  name: string;
  games: number;
  /** size of the PGN (bytes) */
  size: number;
  /** expiration timestamp (ms) */
  exp: number;
}

/** Terms of service version (TERMS.md). When it changes, users must re-accept before connecting. */
export const TERMS_VERSION = '2026-11-22';
/** Minimum age required for an account. */
export const MIN_AGE = 16;

/** Acceptance of terms and age confirmation. */
export interface Consent {
  terms: string;
  age16: true;
}

export function validConsent(v: unknown): v is Consent {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return c.terms === TERMS_VERSION && c.age16 === true;
}

export const REPORT_REASONS = ['abuse', 'child', 'illegal', 'copyright', 'impersonation', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_MAX_TEXT = 1000;
/** reports are deleted at most this many days later */
export const REPORT_DAYS = 180;

/** Report target: a user, a team, or a message (`mid`) in a friend chat (`id`) or team chat (`team`). */
export interface ReportTarget {
  id?: string;
  team?: string;
  mid?: number;
}

export type SocialClientMsg =
  | { t: 'auth'; key: string; accept?: Consent }
  | ({ t: 'report'; reason: ReportReason; text: string } & ReportTarget)
  | { t: 'activity'; a: Activity | null }
  /** my Lichess / Chess.com usernames (null: none) */
  | { t: 'accounts'; acc: Accounts | null }
  | { t: 'add'; name: string; tag: string }
  | { t: 'accept'; id: string }
  /** decline request, cancel own request, or remove friend */
  | { t: 'remove'; id: string }
  /** friend, request, past contact, or (with `team`) a member of my team */
  | { t: 'block'; id: string; team?: string }
  | { t: 'unblock'; id: string }
  | { t: 'history'; peer: string; before?: number }
  | { t: 'send'; peer: string; text: string }
  | ({ t: 'invite'; peer: string } & Invite)
  /** response to an invite: yes (join) or not now */
  | { t: 'reply'; peer: string; mid: number; kind: Invite['kind']; ok: boolean }
  | { t: 'read'; peer: string }
  | { t: 'delmsg'; peer: string; mid: number }
  | { t: 'clear'; peer: string }
  // teams
  | { t: 'team_create'; name: string }
  | { t: 'team_get'; team: string }
  | { t: 'team_invite'; team: string; peer: string }
  | { t: 'team_accept'; team: string }
  | { t: 'team_decline'; team: string }
  | { t: 'team_leave'; team: string }
  /** remove member or cancel invite */
  | { t: 'team_kick'; team: string; id: string }
  | { t: 'team_role'; team: string; id: string; role: TeamRole }
  | { t: 'team_rename'; team: string; name: string }
  | { t: 'team_send'; team: string; text: string }
  /** team-wide shared analysis: send "Join" prompt to all members */
  | { t: 'team_analysis'; team: string; room: string; title?: string }
  | { t: 'team_history'; team: string; before?: number }
  | { t: 'team_delmsg'; team: string; mid: number }
  | { t: 'team_clear'; team: string }
  | { t: 'team_read'; team: string }
  | { t: 'ping' };

export type SocialError = 'notfound' | 'self' | 'already' | 'rate' | 'limit' | 'notfriend' | 'blocked' | 'bad' | 'teamname' | 'teams' | 'teamfull' | 'role' | 'notmember';

export type SocialServerMsg =
  | { t: 'hello'; me: Person; acc?: Accounts | null; friends: Friend[]; blocked: Person[]; teams: TeamRow[] }
  /** my usernames changed (from this or another window) */
  | { t: 'accounts'; acc: Accounts | null }
  | { t: 'friend'; f: Friend }
  | { t: 'unfriend'; id: string }
  | { t: 'presence'; id: string; p: Presence }
  | { t: 'blocked'; list: Person[] }
  | { t: 'history'; peer: string; msgs: DmMsg[]; more: boolean; before?: number }
  | { t: 'msg'; peer: string; m: DmMsg; unread: number }
  | { t: 'msgdel'; peer: string; mid: number }
  | { t: 'cleared'; peer: string }
  | { t: 'read'; peer: string }
  | { t: 'added'; name: string; tag: string; friends: boolean }
  | { t: 'reply'; peer: string; mid: number; kind: Invite['kind']; ok: boolean }
  | { t: 'team'; team: TeamRow }
  | { t: 'unteam'; id: string }
  | { t: 'teaminfo'; info: TeamInfo }
  | { t: 'tmsg'; team: string; m: DmMsg; unread: number }
  | { t: 'thistory'; team: string; msgs: DmMsg[]; more: boolean; before?: number }
  | { t: 'tmsgdel'; team: string; mid: number }
  | { t: 'tcleared'; team: string }
  | { t: 'tread'; team: string }
  | { t: 'error'; code: SocialError }
  /** key is valid, but terms and age confirmation are required */
  | { t: 'terms' }
  | { t: 'reported'; id: string }
  /** member account deleted: remove their messages from team chat */
  | { t: 'tforget'; team: string; id: string }
  | { t: 'pong' };

export const SOCIAL_MAX_TEXT = 2000;
export const SOCIAL_MAX_FRIENDS = 200;
export const SOCIAL_HISTORY_PAGE = 50;
/** messages retained per conversation (older ones are deleted) */
export const SOCIAL_KEEP = 5000;

/** members (and invites) per team, teams per user */
export const TEAM_MAX = 50;
export const TEAMS_PER_USER = 20;

/** files: plain-text PGN only (pgnFile.ts), up to 1 MB, kept on server for 7 days */
export const FILE_MAX = 1024 * 1024;
export const FILE_DAYS = 7;
/** more games than this cannot fit in 1 MB, even empty ones (the 7 tags alone take over 100 bytes) */
export const FILE_MAX_GAMES = 10_000;
export const FILE_RE = /^[a-z2-9]{20}$/;

export const USER_RE = /^[a-z2-9]{16}$/;
export const TEAM_RE = /^[a-z2-9]{12}$/;
export const ROOM_ID_RE = /^[a-z2-9]{8}$/;
const KEY_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const KEY_LEN = 24;

/** Name: 3-16 letters, digits, or spaces (not leading or trailing); null if invalid. */
export function cleanSocialName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  return /^[\p{L}\p{N}][\p{L}\p{N} ]{1,14}[\p{L}\p{N}]$/u.test(s) ? s : null;
}

/** Team name: 3-24 letters, digits, spaces, or - _ . (no leading or trailing space). */
export function cleanTeamName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  return /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,22}[\p{L}\p{N}.]$/u.test(s) ? s : null;
}

export const nameKey = (name: string) => name.normalize('NFC').toLowerCase();

/** "Name#1234" -> {name, tag}. */
export function parseNameTag(v: string): { name: string; tag: string } | null {
  const m = /^(.+?)\s*#\s*(\d{4})$/.exec(v.trim());
  if (!m) return null;
  const name = cleanSocialName(m[1]);
  return name ? { name, tag: m[2] } : null;
}

export function randomKey(): string {
  const bytes = new Uint8Array(KEY_LEN);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += KEY_ABC[b % KEY_ABC.length];
  return s;
}

/** Formats the key for typing or copying: ABCD-EFGH-... */
export const recoveryCode = (key: string) => key.match(/.{1,4}/g)?.join('-') ?? key;

/** Parses user-entered recovery code -> raw key (or null). */
export function parseRecovery(v: string): string | null {
  const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === KEY_LEN && [...s].every((c) => KEY_ABC.includes(c)) ? s : null;
}

export async function hashKey(key: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`knightbase-social:${key}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Canonical conversation key for two friends. */
export const dmId = (a: string, b: string) => (a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`);

export function parseInvite(m: DmMsg): Invite | null {
  if (m.kind !== 'invite') return null;
  try {
    return cleanInvite(JSON.parse(m.text));
  } catch {
    return null;
  }
}

export function parseFile(m: DmMsg): FileShare | null {
  if (m.kind !== 'file') return null;
  try {
    const v = JSON.parse(m.text) as FileShare;
    return FILE_RE.test(v.id) && typeof v.name === 'string' && Number.isFinite(v.size) && Number.isFinite(v.exp) ? { ...v, games: Number(v.games) || 0 } : null;
  } catch {
    return null;
  }
}

/** Sanitizes an outgoing filename: strips invalid filename characters, max 60 chars. */
export function cleanFileName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v
    .replace(/[\u0000-\u001f<>:"/\\|?*]|\p{Bidi_Control}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return s || null;
}

/** Sanitizes message text (strips control characters, max 2,000 chars). */
export function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, SOCIAL_MAX_TEXT) : '';
}
