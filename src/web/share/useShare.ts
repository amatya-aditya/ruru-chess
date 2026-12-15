/**
 * Live shared analysis: connects a GameController to a relay/ room. Changes here (moves,
 * variations, comments, symbols, arrows, headers) are sent as PGN; peer changes arrive and merge into the tree.
 * With "same position" both users view the same move. No dependencies on the rest of Ruru (store, api),
 * so the friend's page can use it too.
 */
import { useEffect, useRef, useState } from 'react';
import type { OwlEmoteId } from '../../core/emotes.ts';
import type { Game } from '../../core/game.ts';
import { parseGames, writeGame } from '../../core/pgn.ts';
import { canEdit, cleanRules, nodeAt, pathOf, samePath, SHARE_ENDED, SHARE_KICKED, SHARE_LOCKED, type ChatMsg, type EngineInfo, type Pid, type Presence, type RtcSignal, type ShareClientMsg, type ShareLiveInfo, type ShareRules, type ShareServerMsg, type VideoSyncState, type VoiceState } from '../../core/share.ts';
import type { GameController } from '../gameModel.ts';
import { socketUrl } from '../online/useRoom.ts';
import { useVoice, type VoiceConn } from './useVoice.ts';

export interface ShareEmote {
  seq: number;
  by: Pid;
  name: string;
  id: OwlEmoteId;
  at: number;
}

export interface ShareConn {
  status: 'connecting' | 'open' | 'retrying' | 'gone' | 'full' | 'kicked' | 'locked' | 'ended';
  pid: Pid | null;
  host: Pid;
  role: 'host' | 'guest' | null;
  isHost: boolean;
  presence: Presence;
  chat: ChatMsg[];
  engine: EngineInfo | null;
  live: ShareLiveInfo | null;
  video: string | null;
  videoSync: VideoSyncState | null;
  cursors: Record<Pid, string[]>;
  follow: boolean;
  setFollow: (on: boolean) => void;
  setHideMoves: (on: boolean) => void;
  send: (m: ShareClientMsg) => void;
  /** relay supports voice and permissions (version 2) */
  v: number;
  /** null: legacy room, everyone can edit */
  rules: ShareRules | null;
  canEdit: boolean;
  /** timestamp of last edit attempt without permission */
  blockedAt: number;
  /** participants currently in voice */
  voices: Record<Pid, VoiceState>;
  voice: VoiceConn;
  /** participants with a raised hand, ordered FIFO */
  hands: Pid[];
  /** whether our own hand is currently raised */
  handUp: boolean;
  toggleHand: () => void;
  lowerHand: (pid: Pid | '*') => void;
  /** latest ephemeral Owl Emote received from the relay */
  lastEmote: ShareEmote | null;
}

/** PGN as serialized by us (single line): consistent format everywhere for comparison. */
export const sharePgn = (g: Game) => writeGame(g, { maxLine: 0 });

export function useShare(ctrl: GameController, server: string, id: string, token: string | null, opts: { name?: string; onToken?: (t: string) => void } = {}): ShareConn {
  const [status, setStatus] = useState<ShareConn['status']>('connecting');
  const [pid, setPid] = useState<Pid | null>(null);
  const pidRef = useRef<Pid | null>(null);
  const [host, setHost] = useState<Pid>('h');
  const hostRef = useRef<Pid>('h');
  const role: 'host' | 'guest' | null = pid ? (pid === host ? 'host' : 'guest') : null;
  const [presence, setPresence] = useState<Presence>({ online: [], names: {} });
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [live, setLive] = useState<ShareLiveInfo | null>(null);
  const [video, setVideo] = useState<string | null>(null);
  const [videoSync, setVideoSync] = useState<VideoSyncState | null>(null);
  const [cursors, setCursors] = useState<Record<Pid, string[]>>({});
  const [follow, setFollowState] = useState(true);
  const [v, setV] = useState(0);
  const [rules, setRules] = useState<ShareRules | null>(null);
  const [voices, setVoices] = useState<Record<Pid, VoiceState>>({});
  const [hands, setHands] = useState<Pid[]>([]);
  const [blockedAt, setBlockedAt] = useState(0);
  const [lastEmote, setLastEmote] = useState<ShareEmote | null>(null);
  const emoteSeq = useRef(0);
  /** WebRTC signals go directly to voice (bypassing React) */
  const rtcRef = useRef<((by: Pid, data: RtcSignal) => void) | null>(null);
  const followRef = useRef(follow);
  followRef.current = follow;

  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef(token);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  /** last PGN known to be on the server (avoids echoing back incoming updates) */
  const synced = useRef<string | null>(null);
  /** last position sent or received (prevents echo loops) */
  const lastPath = useRef<string[]>([]);
  /** pending peer position (e.g., arrived before the PGN containing the new move) */
  const pendingPath = useRef<string[] | null>(null);

  const send = (m: ShareClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  const goPath = (path: string[]) => {
    const n = nodeAt(ctrl.game, path);
    lastPath.current = pathOf(n);
    pendingPath.current = samePath(lastPath.current, path) ? null : path;
    ctrl.goTo(n);
  };

  const applyPgn = (pgn: string) => {
    if (!pgn.trim()) return;
    const parsed = parseGames(pgn)[0];
    if (!parsed) return;
    const text = sharePgn(parsed.game);
    // update server-known state and current position first so the change is not echoed back
    synced.current = text;
    if (text === sharePgn(ctrl.game)) return;
    const want = followRef.current && pendingPath.current ? pendingPath.current : pathOf(ctrl.node);
    const target = nodeAt(parsed.game, want);
    lastPath.current = pathOf(target);
    if (pendingPath.current && samePath(lastPath.current, pendingPath.current)) pendingPath.current = null;
    ctrl.applyRemote(parsed.game, () => target);
  };

  // connect
  useEffect(() => {
    let alive = true;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    const base = server.replace(/\/+$/, '');
    const connect = () => {
      if (!alive) return;
      const url = socketUrl(base, id, tokenRef.current, optsRef.current.name).replace(`/ws/${id}`, `/wa/${id}`);
      const ws = new WebSocket(url);
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        setStatus('open');
        ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('{"t":"ping"}'), 25_000);
      };
      ws.onmessage = (ev) => {
        let m: ShareServerMsg;
        try {
          m = JSON.parse(String(ev.data)) as ShareServerMsg;
        } catch {
          return;
        }
        switch (m.t) {
          case 'welcome':
            pidRef.current = m.pid;
            setPid(m.pid);
            if (m.role === 'host') {
              hostRef.current = m.pid;
              setHost(m.pid);
            }
            setV(m.v ?? 0);
            if (m.token) {
              tokenRef.current = m.token;
              optsRef.current.onToken?.(m.token);
            }
            break;
          case 'init': {
            const initHost = m.host ?? 'h';
            hostRef.current = initHost;
            setHost(initHost);
            const mine = sharePgn(ctrl.game);
            // if the host already has moves (e.g. from Watch Live) while the room was created empty, keep the host's moves
            const serverEmpty = !m.pgn || !parseGames(m.pgn)[0]?.game.root.children.length;
            const hostHasLive = pidRef.current === initHost && ctrl.game.root.children.length > 0 && serverEmpty;
            if (m.pgn && m.pgn !== mine && !hostHasLive) applyPgn(m.pgn);
            else synced.current = hostHasLive ? '' : m.pgn || mine;
            // reconnected with unsent local changes: send them now
            if (sharePgn(ctrl.game) !== synced.current) {
              synced.current = sharePgn(ctrl.game);
              sendRef.current({ t: 'pgn', pgn: synced.current });
            }
            setChat(m.chat);
            setPresence(m.presence);
            setCursors(m.cursors);
            setEngine(m.engine);
            setLive(m.live ? { ...m.live, at: Date.now() } : null);
            setVideo(m.video ?? null);
            setVideoSync(m.videoSync ? { ...m.videoSync, at: Date.now() } : null);
            setRules(cleanRules(m.rules));
            setVoices(m.voice ?? {});
            setHands(m.hands ?? []);
            // jump to the peer's current position
            const other = leader(m.cursors);
            if (other && followRef.current) goPath(other);
            else sendRef.current({ t: 'cursor', path: pathOf(ctrl.node) });
            break;
          }
          case 'pgn':
            applyPgn(m.pgn);
            break;
          case 'cursor':
            setCursors((c) => ({ ...c, [m.by]: m.path }));
            if (followRef.current) goPath(m.path);
            break;
          case 'chat':
            setChat((c) => [...c, m.msg].slice(-200));
            break;
          case 'emote':
            setLastEmote({ seq: ++emoteSeq.current, by: m.by, name: m.name, id: m.id, at: m.at });
            break;
          case 'hands':
            setHands(m.hands);
            break;
          case 'presence':
            setPresence(m.presence);
            break;
          case 'engine':
            setEngine(m.info);
            break;
          case 'live':
            setLive(m.info ? { ...m.info, at: Date.now() } : null);
            break;
          case 'video':
            setVideo(m.id);
            setVideoSync(null);
            break;
          case 'videoSync':
            setVideoSync(m.sync ? { ...m.sync, at: Date.now() } : null);
            break;
          case 'host':
            hostRef.current = m.pid;
            setHost(m.pid);
            break;
          case 'rules':
            setRules(cleanRules(m.rules));
            break;
          case 'voice':
            setVoices((all) => {
              const next = { ...all };
              if (m.state) next[m.by] = m.state;
              else delete next[m.by];
              return next;
            });
            break;
          case 'rtc':
            rtcRef.current?.(m.by, m.data);
            break;
        }
      };
      ws.onclose = (ev) => {
        clearInterval(ping);
        if (wsRef.current === ws) wsRef.current = null;
        if (!alive) return;
        if (ev.code === 4404) {
          setHands([]);
          return setStatus('gone');
        }
        if (ev.code === 4429) {
          setHands([]);
          return setStatus('full');
        }
        if (ev.code === SHARE_KICKED) {
          setHands([]);
          return setStatus('kicked');
        }
        if (ev.code === SHARE_ENDED) {
          setHands([]);
          return setStatus('ended');
        }
        if (ev.code === SHARE_LOCKED) {
          setHands([]);
          return setStatus('locked');
        }
        setHands([]);
        setStatus('retrying');
        timer = setTimeout(connect, Math.min(10_000, 1000 * 2 ** retry++));
      };
    };
    connect();
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(ping);
      wsRef.current?.close(1000);
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrl, server, id]);

  // local changes: PGN (debounced to batch edits) and position (immediately)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      if (synced.current === null) return;
      const pgn = sharePgn(ctrl.game);
      if (pgn === synced.current) return;
      synced.current = pgn;
      sendRef.current({ t: 'pgn', pgn });
    };
    const off = ctrl.subscribe(() => {
      if (!timer) timer = setTimeout(flush, 60);
      const path = pathOf(ctrl.node);
      if (!samePath(path, lastPath.current)) {
        lastPath.current = path;
        pendingPath.current = null;
        // the new move must arrive before the position that references it
        if (timer) {
          clearTimeout(timer);
          flush();
        }
        sendRef.current({ t: 'cursor', path });
      }
    });
    return () => {
      off();
      if (timer) {
        clearTimeout(timer);
        flush();
      }
    };
  }, [ctrl]);

  // without permission: lock the game locally (navigation only); relay enforces the same
  const editable = canEdit(rules, pid, host);
  useEffect(() => {
    ctrl.locked = !editable;
    ctrl.onLocked = () => setBlockedAt(Date.now());
    ctrl.emit();
    return () => {
      ctrl.locked = false;
      ctrl.onLocked = null;
    };
  }, [ctrl, editable]);

  const setFollow = (on: boolean) => {
    setFollowState(on);
    followRef.current = on;
    if (on) {
      // jump to peer's position
      const other = leader(cursors);
      if (other) goPath(other);
    }
  };

  /** Who to follow: host first, otherwise whoever edits the analysis. */
  function leader(all: Record<Pid, string[]>): string[] | undefined {
    const h = hostRef.current;
    if (pidRef.current !== h && all[h]) return all[h];
    return Object.entries(all).find(([p]) => p !== pidRef.current)?.[1];
  }

  const fetchIceServers = async (): Promise<RTCIceServer[] | null> => {
    const t = tokenRef.current;
    if (!t) return null;
    try {
      const base = server.replace(/\/+$/, '');
      const r = await fetch(`${base}/api/analysis/${encodeURIComponent(id)}/ice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: t }),
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(4000) : undefined,
      });
      if (!r.ok) return null;
      const d = (await r.json()) as { iceServers?: RTCIceServer[] };
      return Array.isArray(d.iceServers) && d.iceServers.length ? d.iceServers : null;
    } catch {
      return null;
    }
  };

  const voice = useVoice({ id, pid, host, v, status, voices, rules, send, rtcRef, fetchIceServers });
  const handUp = Boolean(pid && hands.includes(pid));
  const toggleHand = () => {
    if (status === 'open') send({ t: 'hand', up: !handUp });
  };
  const lowerHand = (target: Pid | '*') => {
    if (status === 'open') send({ t: 'lowerHand', pid: target });
  };
  const setHideMoves = (on: boolean) => send({ t: 'hideMoves', on });

  return { status, pid, host, role, isHost: role === 'host', presence, chat, engine, live, video, videoSync, cursors, follow, setFollow, setHideMoves, send, v, rules, canEdit: editable, blockedAt, voices, voice, hands, handUp, toggleHand, lowerHand, lastEmote };
}
