/**
 * Ruru - "Play with a friend": the lightweight server on Cloudflare.
 *
 *  POST /api/new   → new room {id, token} (called by the host's Ruru client)
 *  GET  /ws/<id>   → room WebSocket (host with their key, friend, spectators)
 *  GET  /g/<id>    → friend's page (static files from dist/, see web/)
 *
 *  Shared analysis: POST /api/analysis/new {name, pgn} → {id, token}, WebSocket /wa/<id>, page /a/<id>.
 *  Friends (social.ts): POST /api/social/register {name}, POST /api/social/recover {key}, WebSocket /social?u=<id>.
 *  Account (key in Authorization): POST /api/social/delete?u=, POST /api/social/export?u=
 *  Admin (only if ADMIN_KEY secret is set): POST /api/admin {action} (see admin.mjs).
 *  In-app feedback: POST /api/feedback {kind, text, email?, version, lang} (src/core/feedback.ts).
 *  Files: POST /api/social/file?u=&to=|team=&name=&games= (plain-text PGN only, up to 1 MB, key in Authorization),
 *          GET /api/social/file/<id>?u= (conversation members only).
 *
 * Each room is a Durable Object: it holds state, validates every move using the rules in
 * src/core/online.ts, and broadcasts it to everyone. Rooms expire automatically one day after the last move.
 */
import { DurableObject } from 'cloudflare:workers';
import { EMOTE_RATE_MS, isOwlEmote } from '../../src/core/emotes.ts';
import {
  ONLINE_CHAT_KEEP,
  ONLINE_MAX_CHAT,
  applyMove,
  checkFlag,
  cleanName,
  colorOf,
  declineDraw,
  declineTakeback,
  newRoom,
  offerDraw,
  offerTakeback,
  randomId,
  requestRematch,
  resign,
  type ClientMsg,
  type Color,
  type OnlineChatMsg,
  type Outcome,
  type RoomState,
  type ServerMsg,
} from '../../src/core/online.ts';
import {
  RTC_MAX,
  SHARE_CHAT_KEEP,
  SHARE_ENDED,
  SHARE_KICKED,
  SHARE_LOCKED,
  SHARE_MAX_CHAT,
  SHARE_MAX_GUESTS,
  SHARE_MAX_PGN,
  VOICE_MAX,
  applyRule,
  canCam,
  canEdit,
  cleanLive,
  cleanVideoId,
  cleanVideoSync,
  cleanVoice,
  pickNextHost,
  videoSyncTime,
  type ChatMsg,
  type EngineInfo,
  type Pid,
  type ShareClientMsg,
  type ShareLiveInfo,
  type ShareRules,
  type ShareServerMsg,
  type VideoSyncState,
  type VoiceState,
} from '../../src/core/share.ts';
import { PGN_MIME, readCapped } from '../../src/core/pgnFile.ts';
import { FILE_DAYS, FILE_MAX, FILE_RE, TEAM_RE, cleanFileName, hashKey, parseNameTag, parseRecovery, USER_RE } from '../../src/core/social.ts';
import { Conversation, Directory, Team, UserHub, type SocialEnv } from './social.ts';
import { FEEDBACK_MAX, cleanFeedback } from '../../src/core/feedback.ts';

export { Conversation, Directory, Team, UserHub };

interface Env extends SocialEnv {
  ROOMS: DurableObjectNamespace<GameRoom>;
  ANALYSIS: DurableObjectNamespace<AnalysisRoom>;
  ASSETS: Fetcher;
  ROOMS_LIMIT: RateLimit;
  SOCIAL_LIMIT: RateLimit;
  /** Admin secret (npx wrangler secret put ADMIN_KEY) */
  ADMIN_KEY?: string;
  /** Cloudflare Realtime TURN (optional secrets: wrangler secret put TURN_KEY_ID / TURN_API_TOKEN) */
  TURN_KEY_ID?: string;
  TURN_API_TOKEN?: string;
}

type Role = 'host' | 'guest' | 'spectator';
interface Tokens {
  host: string;
  guest: string | null;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};
const ROOM_RE = /^[a-z2-9]{8}$/;
const TOKEN_RE = /^[a-z2-9]{24}$/;
const DAY = 24 * 60 * 60 * 1000;
const MAX_MSG = 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
}

export interface CreateRequest {
  name?: unknown;
  color?: unknown;
  /** seconds */
  tc?: { base?: unknown; inc?: unknown } | null;
}

function parseCreate(b: CreateRequest): { name: string; color: Color; tc: RoomState['tc'] } | null {
  const color = b.color === 'white' ? 'w' : b.color === 'black' ? 'b' : b.color === 'random' || b.color === undefined ? (Math.random() < 0.5 ? 'w' : 'b') : null;
  if (!color) return null;
  let tc: RoomState['tc'] = null;
  if (b.tc) {
    const base = Number(b.tc.base);
    const inc = Number(b.tc.inc ?? 0);
    if (!Number.isInteger(base) || !Number.isInteger(inc) || base < 15 || base > 3 * 3600 || inc < 0 || inc > 180) return null;
    tc = { base, inc };
  }
  return { name: cleanName(b.name, 'Host'), color, tc };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const limiter =
      url.pathname === '/api/new' || url.pathname === '/api/analysis/new' || url.pathname === '/api/feedback' || /^\/api\/analysis\/[^/]+\/ice$/.test(url.pathname)
        ? env.ROOMS_LIMIT
        : url.pathname === '/social' || url.pathname === '/api/admin' || url.pathname.startsWith('/api/social/')
          ? env.SOCIAL_LIMIT
          : null;
    // GET on room endpoints returns a plain 405 and is not counted
    if (limiter && (req.method === 'POST' || limiter === env.SOCIAL_LIMIT)) {
      const { success } = await limiter.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'local' });
      if (!success) return json({ error: 'rate' }, 429);
    }

    if (url.pathname === '/api/new') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      const body = (await req.json().catch(() => ({}))) as CreateRequest;
      const opts = parseCreate(body ?? {});
      if (!opts) return json({ error: 'bad request' }, 400);
      for (let i = 0; i < 3; i++) {
        const id = randomId(8);
        const token = await env.ROOMS.get(env.ROOMS.idFromName(id)).create(id, opts.name, opts.color, opts.tc);
        if (token) return json({ id, token });
      }
      return json({ error: 'busy' }, 503);
    }

    if (url.pathname === '/api/analysis/new') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      const text = await req.text();
      if (text.length > SHARE_MAX_PGN + 2000) return json({ error: 'too large' }, 413);
      let body: { name?: unknown; pgn?: unknown; rules?: unknown } = {};
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        return json({ error: 'bad request' }, 400);
      }
      const pgn = typeof body.pgn === 'string' ? body.pgn : '';
      for (let i = 0; i < 3; i++) {
        const id = randomId(8);
        const token = await env.ANALYSIS.get(env.ANALYSIS.idFromName(id)).create(id, cleanName(body.name, 'Host'), pgn, body.rules === true);
        if (token) return json({ id, token });
      }
      return json({ error: 'busy' }, 503);
    }

    const iceMatch = /^\/api\/analysis\/([^/]+)\/ice$/.exec(url.pathname);
    if (iceMatch) {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      return analysisIce(req, env, iceMatch[1]);
    }

    if (url.pathname === '/api/social/register' || url.pathname === '/api/social/recover') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      const text = await req.text();
      if (text.length > 1000) return json({ error: 'bad request' }, 400);
      let body: { name?: unknown; key?: unknown; accept?: unknown } = {};
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        return json({ error: 'bad request' }, 400);
      }
      const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));
      if (url.pathname === '/api/social/register') {
        const r = await dir.register(typeof body.name === 'string' ? body.name : '', req.headers.get('CF-Connecting-IP') ?? 'local', body.accept);
        return 'error' in r ? json(r, r.error === 'rate' ? 429 : 400) : json(r);
      }
      const key = typeof body.key === 'string' ? parseRecovery(body.key) : null;
      const p = key ? await dir.recover(await hashKey(key)) : null;
      return p ? json({ userId: p.id, name: p.name, tag: p.tag, key }) : json({ error: 'notfound' }, 404);
    }

    if (url.pathname === '/api/social/delete' || url.pathname === '/api/social/export') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      const u = url.searchParams.get('u') ?? '';
      if (!USER_RE.test(u)) return json({ error: 'bad' }, 400);
      const hub = env.USERS.get(env.USERS.idFromName(u));
      if (url.pathname === '/api/social/delete') return (await hub.deleteAccount(bearer(req))) ? json({ ok: true }) : json({ error: 'auth' }, 401);
      const r = await hub.exportData(bearer(req));
      if ('error' in r) return json(r, r.error === 'rate' ? 429 : 401);
      return new Response(r.json, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', ...CORS } });
    }

    if (url.pathname === '/api/admin') return admin(req, env);

    // in-app feedback (top-right button): read by admin (admin.mjs feedback)
    if (url.pathname === '/api/feedback') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      const text = await req.text();
      if (text.length > FEEDBACK_MAX * 6 + 1000) return json({ error: 'too large' }, 413);
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        return json({ error: 'bad request' }, 400);
      }
      const f = cleanFeedback(body);
      if (!f) return json({ error: 'bad request' }, 400);
      const r = await env.DIRECTORY.get(env.DIRECTORY.idFromName('directory')).addFeedback(f, req.headers.get('CF-Connecting-IP') ?? 'local');
      return 'error' in r ? json(r, r.error === 'rate' ? 429 : 503) : json({ ok: true });
    }

    if (url.pathname === '/api/social/file' && req.method === 'POST') return uploadFile(req, url, env);
    const file = /^\/api\/social\/file\/([a-z2-9]+)$/.exec(url.pathname);
    if (file && req.method === 'GET') return downloadFile(req, url, env, file[1]);

    if (url.pathname === '/social') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const u = url.searchParams.get('u') ?? '';
      if (!USER_RE.test(u)) return new Response('Not found', { status: 404 });
      return env.USERS.get(env.USERS.idFromName(u)).fetch(req);
    }

    const wa = /^\/wa\/([^/]+)$/.exec(url.pathname);
    if (wa) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      if (!ROOM_RE.test(wa[1])) return new Response('Not found', { status: 404 });
      return env.ANALYSIS.get(env.ANALYSIS.idFromName(wa[1])).fetch(req);
    }

    const ws = /^\/ws\/([^/]+)$/.exec(url.pathname);
    if (ws) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      if (!ROOM_RE.test(ws[1])) return new Response('Not found', { status: 404 });
      return env.ROOMS.get(env.ROOMS.idFromName(ws[1])).fetch(req);
    }

    // friend's page (wrangler.jsonc routes everything else directly to static assets)
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------
// Voice & video: Cloudflare Realtime TURN credentials (active room participants only).
// If TURN_KEY_ID / TURN_API_TOKEN secrets are not set, returns only Cloudflare's STUN server.

const STUN_ONLY: Array<{ urls: string[] }> = [{ urls: ['stun:stun.cloudflare.com:3478'] }];

function cleanIceServers(raw: unknown): Array<{ urls: string[]; username?: string; credential?: string }> {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  const out: Array<{ urls: string[]; username?: string; credential?: string }> = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const o = item as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(o.urls) ? o.urls : typeof o.urls === 'string' ? [o.urls] : []).filter(
      // browsers block port 53 (DNS) and delay ICE
      (u): u is string => typeof u === 'string' && !/:53(?:[/?]|$)/.test(u),
    );
    if (!urls.length) continue;
    out.push({
      urls,
      ...(typeof o.username === 'string' ? { username: o.username } : {}),
      ...(typeof o.credential === 'string' ? { credential: o.credential } : {}),
    });
  }
  return out.length ? out : STUN_ONLY;
}

async function analysisIce(req: Request, env: Env, id: string): Promise<Response> {
  if (!ROOM_RE.test(id)) return json({ error: 'notfound' }, 404);
  const body = (await req.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body?.token === 'string' ? body.token : bearer(req);
  if (!TOKEN_RE.test(token)) return json({ error: 'auth' }, 401);
  if (!(await env.ANALYSIS.get(env.ANALYSIS.idFromName(id)).hasToken(token))) return json({ error: 'forbidden' }, 403);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', ...CORS };
  const keyId = env.TURN_KEY_ID?.trim();
  const apiToken = env.TURN_API_TOKEN?.trim();
  if (!keyId || !apiToken) return new Response(JSON.stringify({ iceServers: STUN_ONLY, turn: false }), { headers });
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 7200 }),
    });
    if (!r.ok) return new Response(JSON.stringify({ iceServers: STUN_ONLY, turn: false }), { headers });
    const data = (await r.json()) as { iceServers?: unknown };
    const iceServers = cleanIceServers(data.iceServers);
    const hasTurn = iceServers.some((s) => s.urls.some((u) => u.startsWith('turn:') || u.startsWith('turns:')));
    return new Response(JSON.stringify({ iceServers, turn: hasTurn }), { headers });
  } catch {
    return new Response(JSON.stringify({ iceServers: STUN_ONLY, turn: false }), { headers });
  }
}

// ---------------------------------------------------------------------------
// Friends: files (plain-text PGN only, up to 1 MB) in Workers KV, auto-deleted after 7 days

const bearer = (req: Request) => /^Bearer\s+(\S+)$/.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';

async function uploadFile(req: Request, url: URL, env: Env): Promise<Response> {
  const u = url.searchParams.get('u') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const team = url.searchParams.get('team') ?? '';
  // filename always ends in .pgn, regardless of what the sender provided
  const name = cleanFileName(url.searchParams.get('name')?.replace(/\.pgn$/i, ''));
  if (!USER_RE.test(u) || !name || (team ? !TEAM_RE.test(team) : !USER_RE.test(to))) return json({ error: 'bad' }, 400);
  if (Number(req.headers.get('Content-Length') ?? 0) > FILE_MAX) return json({ error: 'large' }, 413);
  const hub = env.USERS.get(env.USERS.idFromName(u));
  const id = randomId(20);
  const ok = await hub.fileCheck(bearer(req), to, team, id);
  if ('error' in ok) return json({ error: ok.error }, ok.error === 'auth' ? 401 : ok.error === 'rate' ? 429 : 403);
  const type = (req.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== PGN_MIME || req.headers.has('Content-Encoding')) return json({ error: 'notpgn' }, 415);
  // Content-Length may be missing or inaccurate: count actual received bytes
  const data = await readCapped(req.body, FILE_MAX);
  if (!data) return json({ error: 'large' }, 413);
  // content validation runs in the Durable Object: free-plan Workers only have 10 ms CPU
  const pgn = await hub.fileInspect(data);
  if ('error' in pgn) return json({ error: pgn.error }, pgn.error === 'large' ? 413 : 400);
  const exp = Date.now() + FILE_DAYS * DAY;
  await env.FILES.put(id, data, { expirationTtl: FILE_DAYS * 24 * 3600, metadata: { conv: ok.conv, from: u, pgn: true, exp } });
  if (!(await hub.fileShared(to, team, { id, name: `${name}.pgn`, games: pgn.games, size: data.byteLength, exp }))) {
    await env.FILES.delete(id);
    return json({ error: team ? 'notmember' : 'notfriend' }, 403);
  }
  return json({ id, exp });
}

async function downloadFile(req: Request, url: URL, env: Env, id: string): Promise<Response> {
  const u = url.searchParams.get('u') ?? '';
  if (!USER_RE.test(u) || !FILE_RE.test(id)) return json({ error: 'bad' }, 400);
  if (!(await env.USERS.get(env.USERS.idFromName(u)).verifyKey(bearer(req)))) return json({ error: 'auth' }, 401);
  const got = await env.FILES.getWithMetadata<{ conv: string; from: string; pgn?: boolean; exp?: number }>(id, 'stream');
  if (!got.value || !got.metadata) return json({ error: 'gone' }, 404);
  // conversation members only: the two friends, or the team members
  const conv = got.metadata.conv;
  let allowed = false;
  if (conv.startsWith('dm:')) allowed = conv.split(':').slice(1).includes(u);
  else if (conv.startsWith('team:')) allowed = await env.TEAMS.get(env.TEAMS.idFromName(conv.slice(5))).isMember(u);
  if (!allowed) {
    await got.value.cancel();
    return json({ error: 'forbidden' }, 403);
  }
  // expired, or from an older version (gzip without content validation): refuse and delete
  if (got.metadata.pgn !== true || !(Number(got.metadata.exp) > Date.now())) {
    await got.value.cancel();
    await env.FILES.delete(id);
    return json({ error: 'gone' }, 404);
  }
  return new Response(got.value, {
    headers: {
      'Content-Type': `${PGN_MIME}; charset=utf-8`,
      'Content-Disposition': 'attachment; filename="games.pgn"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      ...CORS,
    },
  });
}

// ---------------------------------------------------------------------------
// Admin: reports, content removal, account deletion on request (relay/admin.mjs)

async function admin(req: Request, env: Env): Promise<Response> {
  const secret = env.ADMIN_KEY ?? '';
  // disabled altogether if no secret is set
  if (secret.length < 32) return json({ error: 'notfound' }, 404);
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  // compare hashes so timing does not leak how close the key was
  if ((await hashKey(bearer(req))) !== (await hashKey(secret))) return json({ error: 'auth' }, 401);
  const body = (await req.json().catch(() => null)) as { action?: unknown; id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  const dir = env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));
  const hub = (u: string) => env.USERS.get(env.USERS.idFromName(u));
  switch (body?.action) {
    case 'reports':
      return json({ reports: await dir.reports() });
    case 'test-accounts':
      return json({ accounts: await dir.testAccounts() });
    case 'close':
      return json({ ok: await dir.closeReport(id) });
    case 'feedback':
      return json({ feedback: await dir.feedback() });
    case 'close-feedback':
      return json({ ok: await dir.closeFeedback(id) });
    case 'remove-message': {
      const r = await dir.reportById(id);
      if (!r?.conv) return json({ error: 'notfound' }, 404);
      if (r.conv.startsWith('team:')) await env.TEAMS.get(env.TEAMS.idFromName(r.conv.slice(5))).removeMsg(r.target, r.mid);
      else {
        const got = await env.CONVS.get(env.CONVS.idFromName(r.conv)).remove(r.target, r.mid);
        if (got.file) await env.FILES.delete(got.file);
        const [a, b] = r.conv.split(':').slice(1);
        if (got.ok) await Promise.all([hub(a).msgDeleted(b, r.mid), hub(b).msgDeleted(a, r.mid)]);
      }
      return json({ ok: true });
    }
    case 'delete-team': {
      if (!TEAM_RE.test(id)) return json({ error: 'bad' }, 400);
      await env.TEAMS.get(env.TEAMS.idFromName(id)).dissolve();
      return json({ ok: true });
    }
    case 'delete-user': {
      const nt = parseNameTag(id);
      const u = nt ? ((await dir.find(nt.name, nt.tag))?.id ?? '') : id;
      if (!USER_RE.test(u)) return json({ error: 'notfound' }, 404);
      return json({ ok: await hub(u).beginDelete() });
    }
    default:
      return json({ error: 'bad' }, 400);
  }
}

export class GameRoom extends DurableObject<Env> {
  private room: RoomState | null = null;
  private tokens: Tokens | null = null;
  private emoteAt = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // respond to browser ping without waking the room
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
    void ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>('room')) ?? null;
      this.tokens = (await ctx.storage.get<Tokens>('tokens')) ?? null;
    });
  }

  /** Create a new room; null if the ID already exists. */
  async create(id: string, name: string, color: Color, tc: RoomState['tc']): Promise<string | null> {
    if (this.room) return null;
    this.room = newRoom({ id, hostName: name, hostColor: color, tc }, Date.now());
    this.tokens = { host: randomId(24), guest: null };
    await this.save();
    return this.tokens.host;
  }

  private async save(): Promise<void> {
    await this.ctx.storage.put({ room: this.room, tokens: this.tokens });
    await this.ctx.storage.setAlarm(Date.now() + DAY);
  }

  /** Cleanup: one day with no moves and no one connected → delete the room. */
  async alarm(): Promise<void> {
    if (this.sockets().length) {
      await this.ctx.storage.setAlarm(Date.now() + DAY);
      return;
    }
    await this.ctx.storage.deleteAll();
    this.room = null;
    this.tokens = null;
  }

  private sockets(tag?: Role): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((w) => w.readyState === WebSocket.OPEN);
  }

  private broadcastMsg(msg: ServerMsg): void {
    const text = JSON.stringify(msg);
    for (const w of this.sockets()) {
      try {
        w.send(text);
      } catch {
        // already closing
      }
    }
  }

  private broadcast(): void {
    if (!this.room) return;
    this.broadcastMsg({
      t: 'state',
      state: this.room,
      online: { host: this.sockets('host').length > 0, guest: this.sockets('guest').length > 0 },
      now: Date.now(),
    });
  }

  private sendTo(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // already closing
    }
  }

  async fetch(req: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    if (!this.room || !this.tokens) {
      this.ctx.acceptWebSocket(server, ['spectator']);
      server.close(4404, 'room not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    const url = new URL(req.url);
    const token = url.searchParams.get('t') ?? '';
    let role: Role = 'spectator';
    let fresh: string | undefined;
    if (token && token === this.tokens.host) role = 'host';
    else if (token && token === this.tokens.guest) role = 'guest';
    else if (!this.tokens.guest) {
      // the first person opening the link without a key is the friend
      role = 'guest';
      // guest may bring their own key (Ruru invite): so even a second connection
      // before welcome arrives is the same person, not a spectator or new guest
      fresh = TOKEN_RE.test(token) ? token : randomId(24);
      this.tokens = { ...this.tokens, guest: fresh };
      this.room = { ...this.room, guestJoined: true, names: { ...this.room.names, guest: cleanName(url.searchParams.get('name'), 'Guest') } };
      await this.save();
    }
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role });
    this.sendTo(server, { t: 'welcome', role, ...(fresh ? { token: fresh } : {}) });
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== 'string' || data.length > MAX_MSG || !this.room) return;
    let m: ClientMsg;
    try {
      m = JSON.parse(data) as ClientMsg;
    } catch {
      return;
    }
    const role = ((ws.deserializeAttachment() as { role?: Role } | null)?.role ?? 'spectator') as Role;
    if (role === 'spectator' || typeof m !== 'object' || !m) return;
    const room = this.room;
    const now = Date.now();
    const me = colorOf(room, role);
    let out: Outcome;
    switch (m.t) {
      case 'move':
        out = applyMove(room, me, m.uci, m.ply, now);
        break;
      case 'resign':
        out = resign(room, me, now);
        break;
      case 'abort':
        out = room.moves.length < 2 ? resign(room, me, now) : { ok: false, error: 'late' };
        break;
      case 'draw':
        out = offerDraw(room, me, now);
        break;
      case 'decline':
        out = declineDraw(room, me);
        break;
      case 'takeback':
        out = offerTakeback(room, me, now);
        break;
      case 'declineTakeback':
        out = declineTakeback(room, me);
        break;
      case 'chat': {
        const text = typeof m.text === 'string' ? m.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, ONLINE_MAX_CHAT) : '';
        if (!text) return;
        const msg: OnlineChatMsg = { by: role, name: room.names[role] || (role === 'host' ? 'Host' : 'Guest'), text, at: now };
        out = { ok: true, state: { ...room, chat: [...(room.chat ?? []), msg].slice(-ONLINE_CHAT_KEEP) } };
        break;
      }
      case 'share': {
        if (typeof m.analysisId !== 'string' || !ROOM_RE.test(m.analysisId)) return;
        out = { ok: true, state: { ...room, analysisId: m.analysisId } };
        break;
      }
      case 'emote': {
        if (!isOwlEmote(m.id)) return;
        const last = this.emoteAt.get(role) ?? 0;
        if (now - last < EMOTE_RATE_MS) return;
        this.emoteAt.set(role, now);
        this.broadcastMsg({ t: 'emote', by: role, name: room.names[role] || (role === 'host' ? 'Host' : 'Guest'), id: m.id, at: now });
        return;
      }
      case 'flag': {
        const s = checkFlag(room, now);
        out = s === room ? { ok: false, error: 'time' } : { ok: true, state: s };
        break;
      }
      case 'rematch':
        out = requestRematch(checkFlag(room, now), role, now);
        break;
      case 'name':
        out = { ok: true, state: { ...room, names: { ...room.names, [role]: cleanName(m.name, room.names[role] || (role === 'host' ? 'Host' : 'Guest')) } } };
        break;
      default:
        return;
    }
    if (!out.ok) {
      this.sendTo(ws, { t: 'error', msg: out.error });
      // browser had stale state (e.g. clock): resend full state
      this.broadcast();
      return;
    }
    this.room = out.state;
    await this.save();
    this.broadcast();
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // already closed
    }
    this.broadcast();
  }

  async webSocketError(): Promise<void> {
    this.broadcast();
  }
}

// ---------------------------------------------------------------------------
// Shared analysis: one room per analysis. Holds latest PGN and chat; each participant's position
// (for "same position") lives on their WebSocket, and the host's engine only in memory.

interface ShareMeta {
  id: string;
  seq: number;
  names: Record<Pid, string>;
  /** key → participant */
  tokens: Record<string, Pid>;
  guests: number;
  /** only in rooms from KnightBase ≥ 2.4.0 (otherwise everyone can edit) */
  rules?: ShareRules;
  /** current host (default `'h'`) */
  host?: Pid;
  /** participant join order (for automatic host transfer to the longest-present) */
  order?: Pid[];
  /** keys of participants kicked by the host */
  kicked?: string[];
}
interface ShareAttach {
  pid: Pid;
  role: 'host' | 'guest';
  cursor?: string[];
  voice?: VoiceState;
  /** timestamp when this participant raised their hand (FIFO queue, hibernation-safe) */
  hand?: number;
}

const UCI_RE = /^(?:[a-h][1-8][a-h][1-8][qrbn]?|0000)$/;
/** each participant's position stays on their WebSocket (up to 2 KB) */
const CURSOR_KEEP = 200;

export class AnalysisRoom extends DurableObject<Env> {
  private meta: ShareMeta | null = null;
  private pgn = '';
  private chat: ChatMsg[] = [];
  private engine: EngineInfo | null = null;
  private live: ShareLiveInfo | null = null;
  private liveAt = 0;
  private video: string | null = null;
  private videoSync: VideoSyncState | null = null;
  private emoteAt = new Map<Pid, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
    void ctx.blockConcurrencyWhile(async () => {
      const got = await ctx.storage.get<unknown>(['meta', 'pgn', 'chat']);
      this.meta = (got.get('meta') as ShareMeta | undefined) ?? null;
      this.pgn = (got.get('pgn') as string | undefined) ?? '';
      this.chat = (got.get('chat') as ChatMsg[] | undefined) ?? [];
    });
  }

  async create(id: string, name: string, pgn: string, rules = false): Promise<string | null> {
    if (this.meta || pgn.length > SHARE_MAX_PGN) return null;
    const token = randomId(24);
    this.meta = { id, seq: 1, names: { h: name }, tokens: { [token]: 'h' }, guests: 0, host: 'h', order: ['h'], ...(rules ? { rules: { editors: [], silenced: [], cams: [] } } : {}) };
    this.pgn = pgn;
    this.chat = [];
    await this.ctx.storage.put({ meta: this.meta, pgn: this.pgn, chat: this.chat });
    await this.ctx.storage.setAlarm(Date.now() + DAY);
    return token;
  }

  /** Does this key belong to an active room participant? (for issuing TURN credentials). */
  async hasToken(token: string): Promise<boolean> {
    return Boolean(this.meta && token && this.meta.tokens[token]);
  }

  private async save(parts: { meta?: boolean; pgn?: boolean; chat?: boolean }): Promise<void> {
    const out: Record<string, unknown> = {};
    if (parts.meta) out.meta = this.meta;
    if (parts.pgn) out.pgn = this.pgn;
    if (parts.chat) out.chat = this.chat;
    await this.ctx.storage.put(out);
    await this.ctx.storage.setAlarm(Date.now() + DAY);
  }

  async alarm(): Promise<void> {
    if (this.open().length) {
      await this.ctx.storage.setAlarm(Date.now() + DAY);
      return;
    }
    await this.ctx.storage.deleteAll();
    this.meta = null;
    this.pgn = '';
    this.chat = [];
    this.engine = null;
  }

  private open(): WebSocket[] {
    return this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN);
  }

  /** Remaining time right now (using the relay's clock, independent of host/guest clock skew). */
  private currentLive(): ShareLiveInfo | null {
    const l = this.live;
    if (!l) return null;
    if (l.status !== 'live' || l.plies < 2 || !this.liveAt) return l;
    const elapsed = Math.max(0, Date.now() - this.liveAt);
    const v = l[l.turn];
    return { ...l, [l.turn]: v === null ? null : Math.max(0, v - elapsed), at: Date.now() };
  }

  /** Current YouTube video sync position (without host/guest clock skew). */
  private currentVideoSync(): VideoSyncState | null {
    const s = this.videoSync;
    if (!s || s.id !== this.video) return null;
    return { ...s, time: Math.round(videoSyncTime(s) * 100) / 100, at: Date.now() };
  }

  private hostPid(): Pid {
    return this.meta?.host ?? 'h';
  }

  private presence(except?: WebSocket) {
    const online = [
      ...new Set(
        this.open()
          .filter((w) => w !== except)
          .map((w) => (w.deserializeAttachment() as ShareAttach | null)?.pid)
          .filter((p): p is Pid => Boolean(p)),
      ),
    ];
    return { online, names: this.meta?.names ?? {} };
  }

  /** Each participant's voice state (from their WebSocket currently in voice). */
  private voices(except?: WebSocket): Record<Pid, VoiceState> {
    const out: Record<Pid, VoiceState> = {};
    for (const w of this.open()) {
      if (w === except) continue;
      const a = w.deserializeAttachment() as ShareAttach | null;
      if (a?.voice) out[a.pid] = a.voice;
    }
    return out;
  }

  /** Participants with a raised hand, ordered FIFO by earliest raise timestamp. */
  private hands(except?: WebSocket): Pid[] {
    const earliest = new Map<Pid, number>();
    for (const w of this.open()) {
      if (w === except) continue;
      const a = w.deserializeAttachment() as ShareAttach | null;
      if (!a?.hand) continue;
      const prev = earliest.get(a.pid);
      if (prev === undefined || a.hand < prev) earliest.set(a.pid, a.hand);
    }
    return [...earliest.entries()]
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([p]) => p);
  }

  private socketsOf(pid: Pid, except?: WebSocket): WebSocket[] {
    return this.open().filter((w) => w !== except && (w.deserializeAttachment() as ShareAttach | null)?.pid === pid);
  }

  /** Updates the role on all open WebSockets after a host change. */
  private syncRoles(): void {
    const host = this.hostPid();
    for (const w of this.open()) {
      const a = w.deserializeAttachment() as ShareAttach | null;
      if (!a) continue;
      const role = a.pid === host ? 'host' : 'guest';
      if (a.role !== role) w.serializeAttachment({ ...a, role } satisfies ShareAttach);
    }
  }

  /** Transfer host role to `next` (manually or automatically on leave). */
  private async transferHost(next: Pid, keepOldAsEditor: boolean, except?: WebSocket): Promise<void> {
    const meta = this.meta;
    if (!meta) return;
    const prev = this.hostPid();
    if (next === prev) return;
    meta.host = next;
    if (meta.rules) {
      const editors = meta.rules.editors.filter((p) => p !== next);
      const cams = (meta.rules.cams ?? []).filter((p) => p !== next);
      const silenced = meta.rules.silenced.filter((p) => p !== next);
      if (keepOldAsEditor) {
        if (!editors.includes(prev)) editors.push(prev);
        if (!cams.includes(prev)) cams.push(prev);
      }
      meta.rules = { ...meta.rules, editors, cams, silenced };
    }
    await this.save({ meta: true });
    this.syncRoles();
    this.broadcast({ t: 'host', pid: next }, except);
    if (meta.rules) this.broadcast({ t: 'rules', rules: meta.rules }, except);
  }

  /** End shared analysis for everyone: deletes the room and closes all sockets. */
  private async endRoom(): Promise<void> {
    const sockets = this.open();
    this.meta = null;
    this.pgn = '';
    this.chat = [];
    this.engine = null;
    this.live = null;
    this.liveAt = 0;
    this.video = null;
    this.videoSync = null;
    await this.ctx.storage.deleteAll();
    for (const w of sockets) {
      try {
        w.close(SHARE_ENDED, 'ended');
      } catch {
        // already closed
      }
    }
  }

  /** Turns off someone's mic or camera (mute or revoked permission) and notifies everyone. */
  private forceOff(pid: Pid, what: 'mic' | 'cam'): void {
    for (const w of this.socketsOf(pid)) {
      const a = w.deserializeAttachment() as ShareAttach;
      if (!a.voice?.[what]) continue;
      a.voice = { ...a.voice, [what]: false };
      w.serializeAttachment(a);
      this.broadcast({ t: 'voice', by: pid, state: a.voice });
    }
  }

  private send(ws: WebSocket, msg: ShareServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // already closing
    }
  }

  private broadcast(msg: ShareServerMsg, except?: WebSocket): void {
    const text = JSON.stringify(msg);
    for (const w of this.open()) {
      if (w === except) continue;
      try {
        w.send(text);
      } catch {
        // already closing
      }
    }
  }

  async fetch(req: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const meta = this.meta;
    if (!meta) {
      this.ctx.acceptWebSocket(server);
      server.close(4404, 'room not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    const url = new URL(req.url);
    const token = url.searchParams.get('t') ?? '';
    if (token && meta.kicked?.includes(token)) {
      this.ctx.acceptWebSocket(server);
      server.close(SHARE_KICKED, 'kicked');
      return new Response(null, { status: 101, webSocket: client });
    }
    let pid: Pid | undefined = token ? meta.tokens[token] : undefined;
    let fresh: string | undefined;
    if (!pid) {
      if (meta.rules?.locked) {
        this.ctx.acceptWebSocket(server);
        server.close(SHARE_LOCKED, 'room locked');
        return new Response(null, { status: 101, webSocket: client });
      }
      if (meta.guests >= SHARE_MAX_GUESTS) {
        this.ctx.acceptWebSocket(server);
        server.close(4429, 'room full');
        return new Response(null, { status: 101, webSocket: client });
      }
      meta.guests++;
      pid = `g${meta.guests}`;
      // guest may bring their own key (Ruru invite): so even a second connection
      // before welcome arrives is the same person, not a spectator or new guest
      fresh = TOKEN_RE.test(token) ? token : randomId(24);
      meta.tokens[fresh] = pid;
      meta.names[pid] = cleanName(url.searchParams.get('name'), 'Guest');
      meta.order = [...(meta.order ?? ['h']).filter((p) => p !== pid), pid];
      await this.save({ meta: true });
    } else if (meta.order && !meta.order.includes(pid)) {
      meta.order = [...meta.order, pid];
      await this.save({ meta: true });
    }
    const host = this.hostPid();
    const role = pid === host ? 'host' : 'guest';
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid, role } satisfies ShareAttach);
    const cursors: Record<Pid, string[]> = {};
    for (const w of this.open()) {
      const a = w.deserializeAttachment() as ShareAttach | null;
      // view-only participants cannot pull others to their position
      if (a?.cursor && canEdit(meta.rules, a.pid, host)) cursors[a.pid] = a.cursor;
    }
    this.send(server, { t: 'welcome', pid, role, v: 3, ...(fresh ? { token: fresh } : {}) });
    const liveInit = this.currentLive();
    const syncInit = this.currentVideoSync();
    this.send(server, { t: 'init', pgn: this.pgn, seq: meta.seq, chat: this.chat, presence: this.presence(), cursors, engine: this.engine, voice: this.voices(), hands: this.hands(), host, ...(liveInit ? { live: liveInit } : {}), ...(this.video ? { video: this.video } : {}), ...(syncInit ? { videoSync: syncInit } : {}), ...(meta.rules ? { rules: meta.rules } : {}) });
    this.broadcast({ t: 'presence', presence: this.presence() }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const meta = this.meta;
    if (typeof data !== 'string' || data.length > SHARE_MAX_PGN + 1000 || !meta) return;
    let m: ShareClientMsg;
    try {
      m = JSON.parse(data) as ShareClientMsg;
    } catch {
      return;
    }
    const at = ws.deserializeAttachment() as ShareAttach | null;
    if (!at || typeof m !== 'object' || !m) return;
    const host = this.hostPid();
    const isHost = at.pid === host;
    switch (m.t) {
      case 'pgn': {
        if (typeof m.pgn !== 'string' || m.pgn.length > SHARE_MAX_PGN || m.pgn === this.pgn) return;
        if (!canEdit(meta.rules, at.pid, host)) {
          // without permission: reject the edit and revert the sender to the current analysis state
          this.send(ws, { t: 'pgn', pgn: this.pgn, seq: meta.seq, by: host });
          return;
        }
        this.pgn = m.pgn;
        meta.seq++;
        await this.save({ meta: true, pgn: true });
        this.broadcast({ t: 'pgn', pgn: this.pgn, seq: meta.seq, by: at.pid }, ws);
        return;
      }
      case 'cursor': {
        const path = m.path;
        if (!Array.isArray(path) || path.length > 2000 || !path.every((x) => typeof x === 'string' && UCI_RE.test(x))) return;
        ws.serializeAttachment({ ...at, cursor: path.length <= CURSOR_KEEP ? path : undefined } satisfies ShareAttach);
        if (canEdit(meta.rules, at.pid, host)) this.broadcast({ t: 'cursor', by: at.pid, path }, ws);
        return;
      }
      case 'chat': {
        const text = typeof m.text === 'string' ? m.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, SHARE_MAX_CHAT) : '';
        if (!text) return;
        const msg: ChatMsg = { by: at.pid, name: meta.names[at.pid] ?? at.pid, text, at: Date.now() };
        this.chat = [...this.chat, msg].slice(-SHARE_CHAT_KEEP);
        await this.save({ chat: true });
        this.broadcast({ t: 'chat', msg });
        return;
      }
      case 'emote': {
        if (!isOwlEmote(m.id)) return;
        const now = Date.now();
        const last = this.emoteAt.get(at.pid) ?? 0;
        if (now - last < EMOTE_RATE_MS) return;
        this.emoteAt.set(at.pid, now);
        this.broadcast({ t: 'emote', by: at.pid, name: meta.names[at.pid] ?? at.pid, id: m.id, at: now });
        return;
      }
      case 'hand': {
        if (typeof m.up !== 'boolean') return;
        const stamp = m.up ? (at.hand ?? Date.now()) : undefined;
        for (const w of this.socketsOf(at.pid)) {
          const a = w.deserializeAttachment() as ShareAttach;
          const next: ShareAttach = { ...a };
          if (stamp !== undefined) next.hand = a.hand ?? stamp;
          else delete next.hand;
          w.serializeAttachment(next);
        }
        this.broadcast({ t: 'hands', hands: this.hands() });
        return;
      }
      case 'lowerHand': {
        if (!isHost) return;
        const targets = m.pid === '*' ? this.open() : typeof m.pid === 'string' ? this.socketsOf(m.pid) : [];
        for (const w of targets) {
          const a = w.deserializeAttachment() as ShareAttach | null;
          if (!a?.hand) continue;
          const next: ShareAttach = { ...a };
          delete next.hand;
          w.serializeAttachment(next);
        }
        this.broadcast({ t: 'hands', hands: this.hands() });
        return;
      }
      case 'engine': {
        if (!isHost) return;
        const info = m.info;
        this.engine = info && typeof info.fen === 'string' && Array.isArray(info.lines) ? { fen: info.fen, depth: Number(info.depth) || 0, lines: info.lines.slice(0, 5) } : null;
        this.broadcast({ t: 'engine', info: this.engine }, ws);
        return;
      }
      case 'live': {
        if (!isHost) return;
        this.live = cleanLive(m.info);
        this.liveAt = this.live ? Date.now() : 0;
        this.broadcast({ t: 'live', info: this.live }, ws);
        return;
      }
      case 'video': {
        if (!canEdit(meta.rules, at.pid, host)) return;
        const next = cleanVideoId(m.id);
        if (next !== this.video) this.videoSync = null;
        this.video = next;
        this.broadcast({ t: 'video', id: this.video });
        return;
      }
      case 'videoSync': {
        if (!canEdit(meta.rules, at.pid, host)) return;
        const sync = cleanVideoSync(m.sync, this.video);
        if (!sync) return;
        this.videoSync = { ...sync, by: at.pid };
        this.broadcast({ t: 'videoSync', sync: this.videoSync }, ws);
        return;
      }
      case 'voice': {
        let state = cleanVoice(m.state);
        if (state && meta.rules?.silenced.includes(at.pid)) state = { ...state, mic: false };
        if (state?.cam && !canCam(meta.rules, at.pid, host)) state = { ...state, cam: false };
        if (state && !at.voice && Object.keys(this.voices(ws)).filter((p) => p !== at.pid).length >= VOICE_MAX) state = null;
        ws.serializeAttachment({ ...at, voice: state ?? undefined } satisfies ShareAttach);
        this.broadcast({ t: 'voice', by: at.pid, state });
        return;
      }
      case 'rtc': {
        if (typeof m.to !== 'string' || m.to === at.pid || !at.voice || !m.data || typeof m.data !== 'object' || JSON.stringify(m.data).length > RTC_MAX) return;
        const out: ShareServerMsg = { t: 'rtc', by: at.pid, data: m.data };
        for (const w of this.socketsOf(m.to)) if ((w.deserializeAttachment() as ShareAttach).voice) this.send(w, out);
        return;
      }
      case 'lock':
      case 'hideMoves': {
        if (!isHost || !meta.rules || typeof m.on !== 'boolean') return;
        meta.rules = applyRule(meta.rules, m, []);
        await this.save({ meta: true });
        this.broadcast({ t: 'rules', rules: meta.rules });
        return;
      }
      case 'transfer': {
        if (!isHost || typeof m.pid !== 'string' || m.pid === host) return;
        if (!this.socketsOf(m.pid).length) return;
        await this.transferHost(m.pid, true);
        return;
      }
      case 'leave': {
        if (meta.order) meta.order = meta.order.filter((p) => p !== at.pid);
        if (isHost && this.socketsOf(at.pid, ws).length === 0) {
          this.engine = null;
          this.live = null;
          this.liveAt = 0;
          this.broadcast({ t: 'engine', info: null }, ws);
          this.broadcast({ t: 'live', info: null }, ws);
          const next = pickNextHost(this.presence(ws).online, host, meta.order ?? []);
          if (next) await this.transferHost(next, false, ws);
          else await this.save({ meta: true });
        } else {
          await this.save({ meta: true });
        }
        try {
          ws.close(1000, 'left');
        } catch {
          // already closed
        }
        await this.left(ws, false);
        return;
      }
      case 'end': {
        if (!isHost) return;
        await this.endRoom();
        return;
      }
      case 'perm':
      case 'silence':
      case 'cam':
      case 'kick': {
        if (!isHost || !meta.rules || typeof m.pid !== 'string' || m.pid === host) return;
        if ((m.t === 'perm' && typeof m.edit !== 'boolean') || ((m.t === 'silence' || m.t === 'cam') && typeof m.on !== 'boolean')) return;
        const guests = this.presence().online.filter((p) => p !== host);
        meta.rules = applyRule(meta.rules, m, guests);
        if (m.t === 'kick') {
          const gone = Object.keys(meta.tokens).filter((k) => meta.tokens[k] === m.pid);
          for (const k of gone) delete meta.tokens[k];
          meta.kicked = [...(meta.kicked ?? []), ...gone].slice(-200);
          if (meta.order) meta.order = meta.order.filter((p) => p !== m.pid);
        }
        await this.save({ meta: true });
        this.broadcast({ t: 'rules', rules: meta.rules });
        if (m.t === 'silence' && m.on) this.forceOff(m.pid, 'mic');
        if (m.t === 'cam' && !m.on) this.forceOff(m.pid, 'cam');
        if (m.t === 'kick') {
          for (const w of this.socketsOf(m.pid)) {
            try {
              w.close(SHARE_KICKED, 'kicked');
            } catch {
              // already closed
            }
          }
          this.broadcast({ t: 'voice', by: m.pid, state: null });
          this.broadcast({ t: 'hands', hands: this.hands() });
          this.broadcast({ t: 'presence', presence: this.presence() });
        }
        return;
      }
      case 'name': {
        meta.names[at.pid] = cleanName(m.name, meta.names[at.pid] ?? 'Guest');
        await this.save({ meta: true });
        this.broadcast({ t: 'presence', presence: this.presence() });
        return;
      }
      default:
        return;
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // already closed
    }
    await this.left(ws, code === 1000);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws, false);
  }

  /** Someone left: remaining participants, their voice state, and automatic host transfer on clean leave. */
  private async left(ws: WebSocket, clean = false): Promise<void> {
    const at = ws.deserializeAttachment() as ShareAttach | null;
    if (at?.voice) this.broadcast({ t: 'voice', by: at.pid, state: this.voices(ws)[at.pid] ?? null }, ws);
    if (at?.hand) this.broadcast({ t: 'hands', hands: this.hands(ws) }, ws);
    const meta = this.meta;
    if (clean && meta && at?.pid === this.hostPid() && this.socketsOf(at.pid, ws).length === 0) {
      if (meta.order) meta.order = meta.order.filter((p) => p !== at.pid);
      this.engine = null;
      this.live = null;
      this.liveAt = 0;
      this.broadcast({ t: 'engine', info: null }, ws);
      this.broadcast({ t: 'live', info: null }, ws);
      const next = pickNextHost(this.presence(ws).online, at.pid, meta.order ?? []);
      if (next) await this.transferHost(next, false, ws);
      else await this.save({ meta: true });
    }
    this.broadcast({ t: 'presence', presence: this.presence(ws) }, ws);
  }
}
