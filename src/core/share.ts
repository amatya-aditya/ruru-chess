/**
 * Live shared analysis: messages between participants and the server (relay/, AnalysisRoom), and the
 * address of a tree node as a sequence of UCI moves from the start (identical across all browsers).
 * The server holds the latest PGN (with variations, comments, symbols, arrows) and the chat; whoever changes something
 * sends the new PGN and everyone else receives it.
 */
import { Position } from './chess.ts';
import type { OwlEmoteId } from './emotes.ts';
import type { Game, GameNode } from './game.ts';

/** Participant ID inside the room: "h" for the host, "g1", "g2"… for guests. */
export type Pid = string;

export interface ChatMsg {
  by: Pid;
  name: string;
  text: string;
  at: number;
}

/** The host's top engine lines for a position. */
export interface EngineInfo {
  fen: string;
  depth: number;
  lines: Array<{ cp: number | null; mate: number | null; san: string[] }>;
}

/** Live game state (Watch Live) shared by the host with the room. */
export interface ShareLiveInfo {
  status: 'connecting' | 'live' | 'ended' | 'error';
  w: number | null;
  b: number | null;
  turn: 'w' | 'b';
  at: number;
  plies: number;
}

/** Shared YouTube video sync state (play/pause + timestamp in seconds). */
export interface VideoSyncState {
  id: string;
  time: number;
  playing: boolean;
  at: number;
  by?: Pid;
}

export interface Presence {
  online: Pid[];
  names: Record<Pid, string>;
}

/**
 * Host permissions (rooms from KnightBase ≥ 2.4.0; absent in older rooms where anyone can edit):
 * which guests can edit the analysis and whose mic is muted for everyone.
 */
export interface ShareRules {
  editors: Pid[];
  silenced: Pid[];
  /** which guests may turn on their camera (absent in rooms created before camera support) */
  cams?: Pid[];
  /** locked: no new guests can join. Locks automatically on kick, otherwise the kicked guest could rejoin via the link */
  locked?: boolean;
  /** host hides the notation from viewers (board only) */
  hideMoves?: boolean;
}

/**
 * Someone in voice: `sid` changes on every rejoin (e.g. page refresh) so the connection is re-established.
 * `cam`: their camera is on; `watch`: legacy single camera watched; `watches`: multi-camera list watched (only peers in list send video).
 */
export interface VoiceState {
  sid: string;
  mic: boolean;
  deaf: boolean;
  cam?: boolean;
  watch?: Pid;
  watches?: Pid[];
}

/** Peer-to-peer WebRTC signal (the relay simply forwards it). `gen`: incrementing attempt number (avoids ICE collision on retry). */
export type RtcSignal =
  | { sid: string; gen?: number; sdp: { type: 'offer' | 'answer'; sdp: string } }
  | { sid: string; gen?: number; ice: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } };

export type ShareClientMsg =
  | { t: 'pgn'; pgn: string }
  | { t: 'cursor'; path: string[] }
  | { t: 'chat'; text: string }
  | { t: 'emote'; id: OwlEmoteId }
  | { t: 'hand'; up: boolean }
  | { t: 'lowerHand'; pid: Pid | '*' }
  | { t: 'engine'; info: EngineInfo | null }
  | { t: 'live'; info: ShareLiveInfo | null }
  | { t: 'video'; id: string | null }
  | { t: 'videoSync'; sync: { id: string; time: number; playing: boolean } }
  | { t: 'name'; name: string }
  | { t: 'voice'; state: VoiceState | null }
  | { t: 'rtc'; to: Pid; data: RtcSignal }
  | { t: 'perm'; pid: Pid | '*'; edit: boolean }
  | { t: 'silence'; pid: Pid; on: boolean }
  /** host grants or revokes camera permission */
  | { t: 'cam'; pid: Pid; on: boolean }
  | { t: 'kick'; pid: Pid }
  | { t: 'lock'; on: boolean }
  /** host hides or reveals the notation for viewers */
  | { t: 'hideMoves'; on: boolean }
  /** host transfers the host role to another participant */
  | { t: 'transfer'; pid: Pid }
  /** host leaves (transfers the role to the longest-present active participant) */
  | { t: 'leave' }
  /** host ends the session for everyone */
  | { t: 'end' }
  | { t: 'ping' };

export type ShareServerMsg =
  /** `v` 2: the relay supports voice, permissions, and kicks; 3: also camera */
  | { t: 'welcome'; pid: Pid; role: 'host' | 'guest'; token?: string; v?: number }
  | { t: 'init'; pgn: string; seq: number; chat: ChatMsg[]; presence: Presence; cursors: Record<Pid, string[]>; engine: EngineInfo | null; live?: ShareLiveInfo | null; video?: string | null; videoSync?: VideoSyncState | null; host?: Pid; rules?: ShareRules; voice?: Record<Pid, VoiceState>; hands?: Pid[] }
  | { t: 'pgn'; pgn: string; seq: number; by: Pid }
  | { t: 'cursor'; by: Pid; path: string[] }
  | { t: 'chat'; msg: ChatMsg }
  | { t: 'emote'; by: Pid; name: string; id: OwlEmoteId; at: number }
  | { t: 'hands'; hands: Pid[] }
  | { t: 'presence'; presence: Presence }
  | { t: 'engine'; info: EngineInfo | null }
  | { t: 'live'; info: ShareLiveInfo | null }
  | { t: 'video'; id: string | null }
  | { t: 'videoSync'; sync: VideoSyncState | null }
  | { t: 'host'; pid: Pid }
  | { t: 'rules'; rules: ShareRules }
  | { t: 'voice'; by: Pid; state: VoiceState | null }
  | { t: 'rtc'; by: Pid; data: RtcSignal }
  | { t: 'pong' };

/** WebSocket close code when the host kicks someone. */
export const SHARE_KICKED = 4403;
/** …when the host ends the session for everyone. */
export const SHARE_ENDED = 4410;
/** …and when a new guest finds the room locked. */
export const SHARE_LOCKED = 4423;
/** Voice: everyone sends to everyone else, so up to 8 people together. */
export const VOICE_MAX = 8;
export const RTC_MAX = 32_000;

/** Can edit analysis? The host always can; without rules (legacy room), everyone can. */
export const canEdit = (rules: ShareRules | null | undefined, pid: Pid | null | undefined, host: Pid = 'h'): boolean =>
  !rules || (!!pid && (pid === host || rules.editors.includes(pid)));

/** Can enable camera? The host always can, guests with host permission; without rules (legacy room), everyone can. */
export const canCam = (rules: ShareRules | null | undefined, pid: Pid | null | undefined, host: Pid = 'h'): boolean =>
  !rules || (!!pid && (pid === host || !!rules.cams?.includes(pid)));

/** Choosing a new host when the current one leaves: the longest-present active participant. */
export function pickNextHost(online: readonly Pid[], leavingHost: Pid, joinedOrder: readonly Pid[]): Pid | null {
  const alive = new Set(online.filter((p) => p !== leavingHost));
  if (!alive.size) return null;
  for (const p of joinedOrder) if (alive.has(p)) return p;
  return [...alive].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0] ?? null;
}

/** A host action on room rules (`guests`: currently connected guests, used for "all"). */
export function applyRule(
  rules: ShareRules,
  m: { t: 'perm'; pid: Pid | '*'; edit: boolean } | { t: 'silence'; pid: Pid; on: boolean } | { t: 'cam'; pid: Pid; on: boolean } | { t: 'kick'; pid: Pid } | { t: 'lock'; on: boolean } | { t: 'hideMoves'; on: boolean },
  guests: readonly Pid[],
): ShareRules {
  const set = (list: Pid[], pids: readonly Pid[], on: boolean) => (on ? [...new Set([...list, ...pids])] : list.filter((p) => !pids.includes(p)));
  if (m.t === 'lock') return { ...rules, locked: m.on };
  if (m.t === 'hideMoves') return { ...rules, hideMoves: m.on };
  if (m.t === 'perm') return { ...rules, editors: set(rules.editors, m.pid === '*' ? guests : [m.pid], m.edit) };
  if (m.t === 'silence') return { ...rules, silenced: set(rules.silenced, [m.pid], m.on) };
  if (m.t === 'cam') return { ...rules, cams: set(rules.cams ?? [], [m.pid], m.on) };
  return {
    editors: set(rules.editors, [m.pid], false),
    silenced: set(rules.silenced, [m.pid], false),
    cams: set(rules.cams ?? [], [m.pid], false),
    locked: true,
    ...(rules.hideMoves !== undefined ? { hideMoves: rules.hideMoves } : {}),
  };
}

const SID_RE = /^[a-z0-9]{6,24}$/;
const PID_RE = /^(?:h|g\d{1,6})$/;
/** Sanitized room rules from the network (or null). */
export function cleanRules(v: unknown): ShareRules | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const pids = (x: unknown): Pid[] =>
    Array.isArray(x) ? [...new Set(x.filter((p): p is Pid => typeof p === 'string' && PID_RE.test(p)))] : [];
  return {
    editors: pids(o.editors),
    silenced: pids(o.silenced),
    ...(Array.isArray(o.cams) ? { cams: pids(o.cams) } : {}),
    ...(o.locked !== undefined ? { locked: Boolean(o.locked) } : {}),
    ...(o.hideMoves !== undefined ? { hideMoves: Boolean(o.hideMoves) } : {}),
  };
}
/** Sanitized voice state from the network (or null). */
export function cleanVoice(v: unknown): VoiceState | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.sid !== 'string' || !SID_RE.test(o.sid)) return null;
  const watches = Array.isArray(o.watches)
    ? [...new Set(o.watches.filter((x): x is Pid => typeof x === 'string' && PID_RE.test(x)))].slice(0, VOICE_MAX)
    : [];
  return {
    sid: o.sid,
    mic: o.mic === true,
    deaf: o.deaf === true,
    cam: o.cam === true,
    ...(typeof o.watch === 'string' && PID_RE.test(o.watch) ? { watch: o.watch } : {}),
    ...(watches.length ? { watches } : {}),
  };
}

const LIVE_STATUS = new Set(['connecting', 'live', 'ended', 'error']);
/** Sanitized Watch Live state from the network (or null). */
export function cleanLive(v: unknown): ShareLiveInfo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.status !== 'string' || !LIVE_STATUS.has(o.status)) return null;
  const ms = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.min(x, 86_400_000) : null);
  return {
    status: o.status as ShareLiveInfo['status'],
    w: ms(o.w),
    b: ms(o.b),
    turn: o.turn === 'b' ? 'b' : 'w',
    at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : Date.now(),
    plies: typeof o.plies === 'number' && Number.isFinite(o.plies) && o.plies >= 0 ? Math.floor(o.plies) : 0,
  };
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const TW_CH_RE = /^[a-z0-9_]{2,32}$/i;
const TW_VOD_RE = /^\d{4,16}$/;
const KICK_CH_RE = /^[a-z0-9_-]{2,32}$/i;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be']);
const TW_HOSTS = new Set(['twitch.tv', 'www.twitch.tv', 'm.twitch.tv', 'player.twitch.tv']);
const KICK_HOSTS = new Set(['kick.com', 'www.kick.com', 'player.kick.com']);
const TW_RESERVED = new Set(['directory', 'downloads', 'jobs', 'p', 'settings', 'subscriptions', 'wallet', 'inventory', 'drops', 'search', 'videos', 'clip', 'moderator', 'u']);
const KICK_RESERVED = new Set(['categories', 'browse', 'following', 'search', 'about', 'terms', 'privacy', 'video', 'videos', 'transactions', 'dashboard']);

export interface VideoInfo {
  provider: 'youtube' | 'twitch' | 'kick';
  label: string;
  embedUrl: string;
  watchUrl: string;
}

/** Sanitized video ID from the network (`yt:…`, `tw:…`, `twv:…`, `kick:…`, or legacy 11-char YouTube ID), or null. */
export function cleanVideoId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  if (YT_ID_RE.test(v)) return `yt:${v}`;
  if (v.startsWith('yt:')) return YT_ID_RE.test(v.slice(3)) ? v : null;
  if (v.startsWith('tw:')) {
    const ch = v.slice(3).toLowerCase();
    return TW_CH_RE.test(ch) && !TW_RESERVED.has(ch) ? `tw:${ch}` : null;
  }
  if (v.startsWith('twv:')) return TW_VOD_RE.test(v.slice(4)) ? v : null;
  if (v.startsWith('kick:')) {
    const ch = v.slice(5).toLowerCase();
    return KICK_CH_RE.test(ch) && !KICK_RESERVED.has(ch) ? `kick:${ch}` : null;
  }
  return null;
}

/** Extracts the 11-character YouTube ID from a URL (watch, youtu.be, live, embed, shorts) or returns null. */
export function parseYouTubeId(raw: string): string | null {
  const ref = parseVideoUrl(raw);
  return ref?.startsWith('yt:') ? ref.slice(3) : null;
}

/** Extracts a sanitized video ID from a YouTube, Twitch (channel or VOD), or Kick link. */
export function parseVideoUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);

  if (YT_HOSTS.has(host)) {
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const id = parts[0] ?? '';
      return YT_ID_RE.test(id) ? `yt:${id}` : null;
    }
    const v = u.searchParams.get('v');
    if (v && YT_ID_RE.test(v)) return `yt:${v}`;
    if (parts.length >= 2 && (parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'shorts') && YT_ID_RE.test(parts[1])) {
      return `yt:${parts[1]}`;
    }
    return null;
  }

  if (TW_HOSTS.has(host)) {
    if (host === 'player.twitch.tv') {
      const ch = (u.searchParams.get('channel') ?? '').toLowerCase();
      if (TW_CH_RE.test(ch) && !TW_RESERVED.has(ch)) return `tw:${ch}`;
      const vid = u.searchParams.get('video') ?? '';
      if (TW_VOD_RE.test(vid)) return `twv:${vid}`;
      return null;
    }
    if (parts[0]?.toLowerCase() === 'videos' && parts[1] && TW_VOD_RE.test(parts[1])) return `twv:${parts[1]}`;
    const ch = (parts[0] ?? '').toLowerCase();
    if (TW_CH_RE.test(ch) && !TW_RESERVED.has(ch)) return `tw:${ch}`;
    return null;
  }

  if (KICK_HOSTS.has(host)) {
    const ch = (parts[0] ?? '').toLowerCase();
    if (KICK_CH_RE.test(ch) && !KICK_RESERVED.has(ch)) return `kick:${ch}`;
    return null;
  }

  return null;
}

/** Sanitized YouTube video sync state from the network (or null). */
export function cleanVideoSync(v: unknown, expectedId: string | null): VideoSyncState | null {
  if (!expectedId || !expectedId.startsWith('yt:') || !v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = cleanVideoId(o.id);
  if (id !== expectedId) return null;
  if (typeof o.time !== 'number' || !Number.isFinite(o.time) || o.time < 0 || o.time > 604_800) return null;
  if (typeof o.playing !== 'boolean') return null;
  return { id, time: Math.round(o.time * 100) / 100, playing: o.playing, at: Date.now() };
}

/** Current playback second from a sync state (advances only while playing). */
export function videoSyncTime(s: VideoSyncState, now = Date.now()): number {
  return s.playing ? s.time + Math.max(0, (now - s.at) / 1000) : s.time;
}

/** Embed and external-open URLs for a valid video ID. */
export function videoInfo(raw: string | null | undefined, parentHost = '127.0.0.1'): VideoInfo | null {
  const ref = cleanVideoId(raw);
  if (!ref) return null;
  if (ref.startsWith('yt:')) {
    const id = ref.slice(3);
    return { provider: 'youtube', label: 'YouTube', embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&enablejsapi=1`, watchUrl: `https://www.youtube.com/watch?v=${id}` };
  }
  const host = /^[a-z0-9.-]+$/i.test(parentHost) ? parentHost : '127.0.0.1';
  if (ref.startsWith('tw:')) {
    const ch = ref.slice(3);
    return { provider: 'twitch', label: 'Twitch', embedUrl: `https://player.twitch.tv/?channel=${ch}&parent=${host}`, watchUrl: `https://www.twitch.tv/${ch}` };
  }
  if (ref.startsWith('twv:')) {
    const id = ref.slice(4);
    return { provider: 'twitch', label: 'Twitch', embedUrl: `https://player.twitch.tv/?video=${id}&parent=${host}`, watchUrl: `https://www.twitch.tv/videos/${id}` };
  }
  const ch = ref.slice(5);
  return { provider: 'kick', label: 'Kick', embedUrl: `https://player.kick.com/${ch}`, watchUrl: `https://kick.com/${ch}` };
}

/**
 * Which camera is shown in the single viewport: pinned participant first, else the host, else the first other peer with
 * camera on, and yours last. Only peers with an active camera and permission count; null: none.
 */
export function pickCamera(o: { me: Pid | null; pinned: Pid | null; voices: Record<Pid, VoiceState>; rules: ShareRules | null; order: readonly Pid[]; host?: Pid }): Pid | null {
  const host = o.host ?? 'h';
  const on = (p: Pid | null): p is Pid => !!p && !!o.voices[p]?.cam && canCam(o.rules, p, host);
  if (on(o.pinned)) return o.pinned;
  if (o.me !== host && on(host)) return host;
  const other = o.order.find((p) => p !== o.me && on(p));
  if (other) return other;
  return on(o.me) ? o.me : null;
}

/**
 * All active permitted cameras in display order: pinned first, then host (when not self),
 * then other active peers in `order`, and self last (for local preview in the grid).
 */
export function pickCameras(o: { me: Pid | null; pinned: Pid | null; voices: Record<Pid, VoiceState>; rules: ShareRules | null; order: readonly Pid[]; host?: Pid }): Pid[] {
  const host = o.host ?? 'h';
  const on = (p: Pid | null | undefined): p is Pid => !!p && !!o.voices[p]?.cam && canCam(o.rules, p, host);
  const out: Pid[] = [];
  const add = (p: Pid | null | undefined) => {
    if (on(p) && !out.includes(p)) out.push(p);
  };
  add(o.pinned);
  if (o.me !== host) add(host);
  for (const p of o.order) if (p !== o.me) add(p);
  add(o.me);
  return out;
}

/** Whether `peerVoice` is currently requesting `target`'s camera stream (multi-cam `watches` or legacy `watch`). */
export function isWatching(peerVoice: VoiceState | undefined, target: Pid): boolean {
  if (!peerVoice) return false;
  if (peerVoice.watches) return peerVoice.watches.includes(target);
  return peerVoice.watch === target;
}

/** Limits: PGN (large annotated games fit easily), chat message, chat history, guests. */
export const SHARE_MAX_PGN = 400_000;
export const SHARE_MAX_CHAT = 500;
export const SHARE_CHAT_KEEP = 200;
export const SHARE_MAX_GUESTS = 30;

/** The node as a sequence of UCI moves from the start. */
export function pathOf(node: GameNode): string[] {
  const out: string[] = [];
  for (let n: GameNode | null = node; n && n.parent; n = n.parent) out.push(Position.fromFen(n.parent.fen).moveToUci(n.move));
  return out.reverse();
}

/** The node at `path` (or the deepest existing node along the path). */
export function nodeAt(game: Game, path: readonly string[]): GameNode {
  let n = game.root;
  for (const uci of path) {
    const p = Position.fromFen(n.fen);
    const m = p.parseUci(uci);
    const c = m ? n.children.find((x) => x.move === m) : undefined;
    if (!c) break;
    n = c;
  }
  return n;
}

export const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
