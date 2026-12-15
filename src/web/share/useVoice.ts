/**
 * Shared analysis: voice. Audio flows peer-to-peer between browsers (WebRTC mesh, up to 8 people);
 * relay only forwards signaling. Each pair has a single connection with an audio transceiver from the start, so
 * the mic can toggle via `replaceTrack` without renegotiation. Offers are always sent by the same side
 * (smaller pid), avoiding glare. Host mute is enforced on receivers too:
 * nobody plays audio from a muted participant, regardless of what client they run.
 *
 * Camera: each connection also includes a video transceiver upfront (again `replaceTrack`, no renegotiation). Only
 * one camera is shown at a time, and each peer announces whose camera they watch (`watch`): the sender streams
 * video only to viewers, kept lightweight (360p, 20 fps, ~300 kbps). Video without host permission is never displayed.
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { randomId } from '../../core/online.ts';
import { VOICE } from '../../core/features.ts';
import { VOICE_MAX, canCam, isWatching, pickCameras, type Pid, type RtcSignal, type ShareClientMsg, type ShareRules, type VoiceState } from '../../core/share.ts';
import { L } from '../i18n.ts';

export type LinkState = 'connecting' | 'connected' | 'failed';

export interface VoiceConn {
  /** relay and browser support voice */
  supported: boolean;
  joined: boolean;
  mic: boolean;
  deaf: boolean;
  /** host muted our microphone */
  silenced: boolean;
  /** voice room is full */
  full: boolean;
  micError: string | null;
  /** browser blocks audio playback before a user click on the page */
  blocked: boolean;
  speaking: Record<Pid, boolean>;
  links: Record<Pid, LinkState>;
  muted: Record<Pid, boolean>;
  volume: Record<Pid, number>;
  join: () => void;
  leave: () => void;
  toggleMic: () => void;
  toggleDeaf: () => void;
  setMuted: (pid: Pid, on: boolean) => void;
  setVolume: (pid: Pid, v: number) => void;
  unblock: () => void;
  /** relay supports camera (version 3) */
  camSupported: boolean;
  cam: boolean;
  /** permitted to use camera (host always has permission) */
  camAllowed: boolean;
  camError: string | null;
  toggleCam: () => void;
  /** whose camera is shown first (null: none open; kept for compatibility) */
  shown: Pid | null;
  /** all active permitted cameras in display order (grid / spotlight) */
  shownList: Pid[];
  pinned: Pid | null;
  pin: (pid: Pid | null) => void;
  /** camera window is collapsed (no video received) */
  collapsed: boolean;
  setCollapsed: (on: boolean) => void;
  /** participant's video stream (ours: local preview) */
  streamOf: (pid: Pid) => MediaStream | null;
}

interface Peer {
  pid: Pid;
  /** peer's voice session ID that this connection belongs to */
  sid: string;
  /** attempt sequence number (prevents ICE collision across retries) */
  gen: number;
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  /** peer's camera stream (frames arrive only while watching) */
  video: MediaStream | null;
  /** ICE candidates received before the peer's remote description */
  ice: RTCIceCandidateInit[];
  tries: number;
  /** retry timer when ICE stays in `disconnected` */
  discTimer: ReturnType<typeof setTimeout> | null;
  retryScheduled: boolean;
}

// Cloudflare only, already covered in the privacy policy: any STUN/TURN server learns the user's IP
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478'] }];
const MAX_PENDING_ICE = 64;
const MAX_PENDING_KEYS = 32;
const iceKey = (p: Pid, remoteSid: string, gen: number) => `${p}:${remoteSid}:${gen}`;
/** camera: 640x360, 20 fps, ~300 kbps per viewer */
const CAM_H = 360;
const CAM_FPS = 20;
const CAM_BITRATE = 300_000;
const CAM_VIDEO: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: CAM_H }, frameRate: { ideal: CAM_FPS, max: CAM_FPS }, facingMode: 'user' };
const CAM_MIN_KEY = 'kb.cam.min';

/** Audio or video transceiver of a connection (matched by kind, not order). */
const trOf = (pc: RTCPeerConnection, kind: 'audio' | 'video') => pc.getTransceivers().find((t) => t.receiver.track.kind === kind);

/** Lightweight video: adapt bitrate and fps to viewer count, and downscale if camera outputs above 360p. */
async function limitVideo(s: RTCRtpSender, t: MediaStreamTrack, viewers: number): Promise<void> {
  const p = s.getParameters();
  const e = p.encodings?.[0];
  if (!e) return;
  const maxBitrate = viewers <= 1 ? 300_000 : viewers <= 3 ? 220_000 : 160_000;
  const maxFramerate = viewers <= 1 ? 20 : viewers <= 3 ? 18 : 15;
  const scale = Math.max(1, (t.getSettings().height ?? CAM_H) / CAM_H);
  if (e.maxBitrate === maxBitrate && e.maxFramerate === maxFramerate && e.scaleResolutionDownBy === scale) return;
  e.maxBitrate = maxBitrate;
  e.maxFramerate = maxFramerate;
  e.scaleResolutionDownBy = scale;
  await s.setParameters(p).catch(() => {});
}
/** anyone who left voice does not auto-rejoin in the next shared analysis */
const prefsKey = (id: string) => `kb.voice.${id}`;
/** "speaking" threshold (~-40 dB): 0-1 incoming audioLevel and RMS of our own mic */
const SPEAK_LEVEL = 0.01;
const SPEAK_RMS = 0.01;

function loadPrefs(id: string): { muted: Record<Pid, boolean>; volume: Record<Pid, number> } {
  try {
    const p = JSON.parse(localStorage.getItem(prefsKey(id)) ?? 'null') as { muted?: Record<Pid, boolean>; volume?: Record<Pid, number> } | null;
    return { muted: p?.muted ?? {}, volume: p?.volume ?? {} };
  } catch {
    return { muted: {}, volume: {} };
  }
}

function storage(fn: () => void): void {
  try {
    fn();
  } catch {
    // no storage available: simply skip persisting
  }
}

export function useVoice(o: {
  id: string;
  pid: Pid | null;
  host: Pid;
  v: number;
  status: string;
  voices: Record<Pid, VoiceState>;
  rules: ShareRules | null;
  send: (m: ShareClientMsg) => void;
  rtcRef: MutableRefObject<((by: Pid, data: RtcSignal) => void) | null>;
  fetchIceServers?: () => Promise<RTCIceServer[] | null>;
}): VoiceConn {
  const { id, pid, host, v, status, voices, rules } = o;
  const supported = VOICE && v >= 2 && typeof RTCPeerConnection !== 'undefined';
  const [joined, setJoined] = useState(false);
  const [mic, setMic] = useState(false);
  const [deaf, setDeaf] = useState(false);
  const [full, setFull] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [speaking, setSpeaking] = useState<Record<Pid, boolean>>({});
  const [links, setLinks] = useState<Record<Pid, LinkState>>({});
  const [prefs, setPrefs] = useState(() => loadPrefs(id));
  const silenced = !!pid && !!rules?.silenced.includes(pid);
  const camSupported = supported && v >= 3;
  const camAllowed = canCam(rules, pid, host);
  const [cam, setCam] = useState(false);
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [pinned, setPinned] = useState<Pid | null>(null);
  const [collapsed, setCollapsedState] = useState(() => {
    let on = false;
    storage(() => {
      on = localStorage.getItem(CAM_MIN_KEY) === '1';
    });
    return on;
  });
  /** video stream arrived from a peer (triggers window re-render) */
  const [, setVideoTick] = useState(0);

  // which cameras are shown, and whose streams we request (never our own, never while collapsed)
  const mine = pid && voices[pid] ? { ...voices, [pid]: { ...voices[pid], cam } } : voices;
  const order = Object.keys(voices).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const shownList = camSupported && joined ? pickCameras({ me: pid, pinned, voices: mine, rules, order, host }) : [];
  const shown = shownList[0] ?? null;
  const watches = collapsed ? [] : shownList.filter((p) => p !== pid);
  const watchKey = watches.join(',');

  const peers = useRef(new Map<Pid, Peer>());
  /** early ICE candidates (before peer is created from offer or before remoteDescription) */
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const genSeq = useRef(0);
  const iceServers = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const icePromise = useRef<Promise<RTCIceServer[]> | null>(null);
  const sid = useRef('');
  const track = useRef<MediaStreamTrack | null>(null);
  const camTrack = useRef<MediaStreamTrack | null>(null);
  const meter = useRef<{ ctx: AudioContext; an: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null>(null);
  const wasMic = useRef(false);
  const announced = useRef(false);
  // latest state refs for WebRTC callbacks (which live outside React)
  const live = useRef({ joined, deaf, mic, pid, host, voices, rules, prefs, send: o.send, fetchIceServers: o.fetchIceServers });
  live.current = { joined, deaf, mic, pid, host, voices, rules, prefs, send: o.send, fetchIceServers: o.fetchIceServers };

  const ensureIce = (refresh = false): Promise<RTCIceServer[]> => {
    if (!refresh && icePromise.current) return icePromise.current;
    const fn = live.current.fetchIceServers;
    if (!fn) return Promise.resolve(DEFAULT_ICE_SERVERS);
    const p = fn()
      .then((got) => {
        const list = got && got.length ? got : DEFAULT_ICE_SERVERS;
        iceServers.current = list;
        return list;
      })
      .catch(() => DEFAULT_ICE_SERVERS);
    icePromise.current = p;
    return p;
  };

  const setLink = (p: Pid, s: LinkState | null) =>
    setLinks((all) => {
      if ((all[p] ?? null) === s) return all;
      const next = { ...all };
      if (s) next[p] = s;
      else delete next[p];
      return next;
    });

  /** Peer audio: muted if we are deafened, locally muted them, or the host muted them. */
  const applyAudio = (peer: Peer) => {
    const l = live.current;
    peer.audio.muted = l.deaf || !!l.prefs.muted[peer.pid] || !!l.rules?.silenced.includes(peer.pid);
    peer.audio.volume = Math.max(0, Math.min(1, l.prefs.volume[peer.pid] ?? 1));
  };

  const play = (a: HTMLAudioElement) => {
    void a.play().then(
      () => setBlocked(false),
      () => setBlocked(true),
    );
  };

  const closePeer = (p: Pid) => {
    const peer = peers.current.get(p);
    if (!peer) return;
    peers.current.delete(p);
    if (peer.discTimer) clearTimeout(peer.discTimer);
    pendingIce.current.delete(iceKey(p, peer.sid, peer.gen));
    try {
      peer.pc.close();
    } catch {
      // already closed
    }
    peer.audio.srcObject = null;
    peer.video = null;
    setLink(p, null);
  };

  /** Our camera stream to this peer: only sent if they are watching it, scaled by total viewers. */
  const syncVideo = (peer: Peer) => {
    const l = live.current;
    const tr = trOf(peer.pc, 'video');
    if (!tr) return;
    const watching = Boolean(camTrack.current && l.pid && isWatching(l.voices[peer.pid], l.pid));
    const t = watching ? camTrack.current : null;
    if (tr.sender.track !== t) void tr.sender.replaceTrack(t).catch(() => {});
    if (t && l.pid) {
      const viewers = Object.entries(l.voices).filter(([p, v]) => p !== l.pid && isWatching(v, l.pid!)).length;
      void limitVideo(tr.sender, t, viewers);
    }
  };

  const closeAll = () => {
    for (const p of [...peers.current.keys()]) closePeer(p);
    pendingIce.current.clear();
  };

  const createPeer = (p: Pid, remoteSid: string, gen: number, initiator: boolean, tries: number, servers: RTCIceServer[]): Peer => {
    const pc = new RTCPeerConnection({ iceServers: servers });
    const audio = new Audio();
    audio.autoplay = true;
    const peer: Peer = { pid: p, sid: remoteSid, gen, pc, audio, video: null, ice: [], tries, discTimer: null, retryScheduled: false };
    pc.onicecandidate = (e) => {
      const c = e.candidate;
      if (c?.candidate && peers.current.get(p) === peer)
        live.current.send({ t: 'rtc', to: p, data: { sid: sid.current, gen, ice: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } } });
    };
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') {
        peer.video = new MediaStream([e.track]);
        setVideoTick((n) => n + 1);
        return;
      }
      audio.srcObject = new MediaStream([e.track]);
      applyAudio(peer);
      play(audio);
    };
    const scheduleRetry = () => {
      if (!initiator || tries >= 2 || peer.retryScheduled) return;
      peer.retryScheduled = true;
      setTimeout(() => {
        if (peers.current.get(p) !== peer || !live.current.joined) return;
        closePeer(p);
        void offer(p, remoteSid, tries + 1);
      }, 2000);
    };
    const checkState = () => {
      if (peers.current.get(p) !== peer) return;
      const cs = pc.connectionState;
      const is = pc.iceConnectionState;
      if (cs === 'connected' || is === 'connected' || is === 'completed') {
        if (peer.discTimer) {
          clearTimeout(peer.discTimer);
          peer.discTimer = null;
        }
        setLink(p, 'connected');
        return;
      }
      if (cs === 'failed' || is === 'failed') {
        if (peer.discTimer) {
          clearTimeout(peer.discTimer);
          peer.discTimer = null;
        }
        setLink(p, 'failed');
        scheduleRetry();
        return;
      }
      setLink(p, 'connecting');
      if (is === 'disconnected' && initiator && tries < 2 && !peer.discTimer) {
        peer.discTimer = setTimeout(() => {
          peer.discTimer = null;
          if (peers.current.get(p) !== peer || !live.current.joined) return;
          if (pc.iceConnectionState === 'disconnected' || pc.connectionState === 'disconnected') scheduleRetry();
        }, 5000);
      }
    };
    pc.onconnectionstatechange = checkState;
    pc.oniceconnectionstatechange = checkState;
    peers.current.set(p, peer);
    setLink(p, 'connecting');
    return peer;
  };

  const flushIce = async (peer: Peer) => {
    const key = iceKey(peer.pid, peer.sid, peer.gen);
    const early = pendingIce.current.get(key);
    if (early) {
      pendingIce.current.delete(key);
      peer.ice.unshift(...early);
    }
    for (const c of peer.ice.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  };

  async function offer(p: Pid, remoteSid: string, tries = 0): Promise<void> {
    const servers = await ensureIce(tries > 0);
    if (!live.current.joined || live.current.voices[p]?.sid !== remoteSid) return;
    const existing = peers.current.get(p);
    if (existing && existing.sid === remoteSid && tries === 0) return;
    if (existing) closePeer(p);
    const gen = ++genSeq.current;
    const peer = createPeer(p, remoteSid, gen, true, tries, servers);
    try {
      const tr = peer.pc.addTransceiver('audio', { direction: 'sendrecv' });
      if (track.current) await tr.sender.replaceTrack(track.current);
      peer.pc.addTransceiver('video', { direction: 'sendrecv', sendEncodings: [{ maxBitrate: CAM_BITRATE, maxFramerate: CAM_FPS }] });
      syncVideo(peer);
      const desc = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(desc);
      if (peers.current.get(p) !== peer) return;
      live.current.send({ t: 'rtc', to: p, data: { sid: sid.current, gen, sdp: { type: 'offer', sdp: desc.sdp ?? '' } } });
    } catch {
      if (peers.current.get(p) === peer) setLink(p, 'failed');
    }
  }

  async function onSignal(by: Pid, data: RtcSignal): Promise<void> {
    if (!live.current.joined || !data || typeof data.sid !== 'string') return;
    const gen = typeof data.gen === 'number' && Number.isFinite(data.gen) ? data.gen : 0;
    if ('sdp' in data) {
      if (data.sdp.type === 'offer') {
        const servers = await ensureIce(false);
        if (!live.current.joined) return;
        // new offer: new connection (peer just joined or is retrying)
        closePeer(by);
        const peer = createPeer(by, data.sid, gen, false, 0, servers);
        try {
          await peer.pc.setRemoteDescription(data.sdp);
          // audio and (if peer supports it) video, bidirectional
          for (const tr of peer.pc.getTransceivers()) tr.direction = 'sendrecv';
          const tr = trOf(peer.pc, 'audio');
          if (tr && track.current) await tr.sender.replaceTrack(track.current);
          await flushIce(peer);
          const desc = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(desc);
          if (peers.current.get(by) !== peer) return;
          syncVideo(peer);
          live.current.send({ t: 'rtc', to: by, data: { sid: sid.current, gen, sdp: { type: 'answer', sdp: desc.sdp ?? '' } } });
        } catch {
          if (peers.current.get(by) === peer) setLink(by, 'failed');
        }
        return;
      }
      const peer = peers.current.get(by);
      if (!peer || peer.sid !== data.sid || peer.gen !== gen || peer.pc.signalingState !== 'have-local-offer') return;
      try {
        await peer.pc.setRemoteDescription(data.sdp);
        await flushIce(peer);
        syncVideo(peer);
      } catch {
        setLink(by, 'failed');
      }
      return;
    }
    if (!data.ice) return;
    const peer = peers.current.get(by);
    if (peer && peer.sid === data.sid && peer.gen === gen) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.ice).catch(() => {});
      else if (peer.ice.length < MAX_PENDING_ICE) peer.ice.push(data.ice);
      return;
    }
    // early ICE candidate (before offer arrives/completes): buffered until peer is set up
    const key = iceKey(by, data.sid, gen);
    let q = pendingIce.current.get(key);
    if (!q) {
      if (pendingIce.current.size >= MAX_PENDING_KEYS) {
        const oldest = pendingIce.current.keys().next().value;
        if (oldest !== undefined) pendingIce.current.delete(oldest);
      }
      q = [];
      pendingIce.current.set(key, q);
    }
    if (q.length < MAX_PENDING_ICE) q.push(data.ice);
  }
  o.rtcRef.current = (by, data) => void onSignal(by, data);

  const stopMeter = () => {
    void meter.current?.ctx.close().catch(() => {});
    meter.current = null;
  };

  const stopMic = () => {
    track.current?.stop();
    track.current = null;
    for (const peer of peers.current.values()) void trOf(peer.pc, 'audio')?.sender.replaceTrack(null).catch(() => {});
    stopMeter();
    setMic(false);
  };

  const stopCam = () => {
    camTrack.current?.stop();
    camTrack.current = null;
    for (const peer of peers.current.values()) void trOf(peer.pc, 'video')?.sender.replaceTrack(null).catch(() => {});
    setCamStream(null);
    setCam(false);
  };

  const startCam = async () => {
    setCamError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('no media', 'NotSupportedError');
      const stream = await navigator.mediaDevices.getUserMedia({ video: CAM_VIDEO });
      const t = stream.getVideoTracks()[0];
      const l = live.current;
      if (!t || !l.joined || !canCam(l.rules, l.pid, l.host)) {
        for (const x of stream.getTracks()) x.stop();
        return;
      }
      camTrack.current?.stop();
      camTrack.current = t;
      // camera disconnected or claimed by another app
      t.onended = () => camTrack.current === t && stopCam();
      setCamStream(new MediaStream([t]));
      setCam(true);
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setCamError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? L('Ο browser δεν έδωσε την κάμερα. Επίτρεψέ την από το εικονίδιο στη γραμμή διεύθυνσης και πάτα ξανά.', 'The browser did not allow the camera. Allow it from the icon in the address bar and try again.')
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? L('Δεν βρέθηκε κάμερα.', 'No camera found.')
            : L('Η κάμερα δεν άνοιξε (μήπως τη χρησιμοποιεί άλλο πρόγραμμα;).', 'The camera did not open (is another program using it?).'),
      );
    }
  };

  const startMic = async () => {
    setMicError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('no media', 'NotSupportedError');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const t = stream.getAudioTracks()[0];
      if (!t || !live.current.joined || (live.current.pid && live.current.rules?.silenced.includes(live.current.pid))) {
        for (const x of stream.getTracks()) x.stop();
        return;
      }
      track.current?.stop();
      track.current = t;
      for (const peer of peers.current.values()) void trOf(peer.pc, 'audio')?.sender.replaceTrack(t).catch(() => {});
      try {
        const ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(new MediaStream([t])).connect(an);
        stopMeter();
        meter.current = { ctx, an, buf: new Float32Array(an.fftSize) };
      } catch {
        // no meter available: speaking indicator simply stays off
      }
      setMic(true);
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setMicError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? L('Ο browser δεν έδωσε το μικρόφωνο. Επίτρεψέ το από το εικονίδιο στη γραμμή διεύθυνσης και πάτα ξανά.', 'The browser did not allow the microphone. Allow it from the icon in the address bar and try again.')
          : name === 'NotFoundError'
            ? L('Δεν βρέθηκε μικρόφωνο.', 'No microphone found.')
            : L('Το μικρόφωνο δεν άνοιξε (μήπως το χρησιμοποιεί άλλο πρόγραμμα;).', 'The microphone did not open (is another program using it?).'),
      );
    }
  };

  const join = () => {
    if (!supported || live.current.joined) return;
    const others = Object.keys(live.current.voices).filter((p) => p !== live.current.pid).length;
    if (others >= VOICE_MAX) {
      setFull(true);
      return;
    }
    sid.current = randomId(12);
    live.current.joined = true;
    icePromise.current = null;
    void ensureIce(false);
    setFull(false);
    setJoined(true);
  };

  // joins only on click, never automatically: before clicking, user reads that their IP is exposed
  const leave = () => {
    live.current.joined = false;
    icePromise.current = null;
    iceServers.current = DEFAULT_ICE_SERVERS;
    stopMic();
    stopCam();
    closeAll();
    setDeaf(false);
    setJoined(false);
    setSpeaking({});
  };

  // broadcast our state to peers (and again after every reconnect)
  useEffect(() => {
    if (!supported || status !== 'open') return;
    if (!joined && !announced.current) return;
    announced.current = joined;
    o.send({
      t: 'voice',
      state: joined ? { sid: sid.current, mic, deaf, cam, ...(watches[0] ? { watch: watches[0] } : {}), ...(watches.length ? { watches } : {}) } : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported, status, joined, mic, deaf, cam, watchKey]);

  // peer connections for voice participants: open when someone joins (or rejoins), close when they leave
  useEffect(() => {
    if (!joined || !pid) {
      closeAll();
      return;
    }
    for (const [p, st] of Object.entries(voices)) {
      if (p === pid) continue;
      const cur = peers.current.get(p);
      if (cur && cur.sid === st.sid) continue;
      if (cur) closePeer(p);
      if (pid < p) void offer(p, st.sid);
    }
    for (const p of [...peers.current.keys()]) if (!voices[p]) closePeer(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, voices, pid]);

  // deafen, local mute, volume, host mute
  useEffect(() => {
    for (const peer of peers.current.values()) applyAudio(peer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deaf, prefs, rules, links]);

  // host muted our microphone
  useEffect(() => {
    if (silenced && track.current) stopMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [silenced]);

  // host revoked camera permission
  useEffect(() => {
    if (!camAllowed && camTrack.current) stopCam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camAllowed]);

  // send our camera only to peers watching it (and update when someone connects)
  useEffect(() => {
    for (const peer of peers.current.values()) syncVideo(peer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voices, cam, links, pid]);

  // removed from room or room expired
  useEffect(() => {
    if ((status === 'kicked' || status === 'gone') && live.current.joined) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // speaking detection (every 200 ms)
  useEffect(() => {
    if (!joined) return;
    const timer = setInterval(() => {
      const l = live.current;
      const next: Record<Pid, boolean> = {};
      for (const peer of peers.current.values()) {
        const src = trOf(peer.pc, 'audio')?.receiver.getSynchronizationSources?.()[0];
        if (src && (src.audioLevel ?? 0) > SPEAK_LEVEL && l.voices[peer.pid]?.mic && !l.rules?.silenced.includes(peer.pid)) next[peer.pid] = true;
      }
      const m = meter.current;
      if (m && l.pid && l.mic) {
        m.an.getFloatTimeDomainData(m.buf);
        let sum = 0;
        for (const x of m.buf) sum += x * x;
        if (Math.sqrt(sum / m.buf.length) > SPEAK_RMS) next[l.pid] = true;
      }
      setSpeaking((prev) => {
        const a = Object.keys(prev);
        const b = Object.keys(next);
        return a.length === b.length && b.every((k) => prev[k]) ? prev : next;
      });
    }, 200);
    return () => clearInterval(timer);
  }, [joined]);

  // analysis session closed
  useEffect(
    () => () => {
      track.current?.stop();
      track.current = null;
      camTrack.current?.stop();
      camTrack.current = null;
      stopMeter();
      closeAll();
      o.rtcRef.current = null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const savePrefs = (next: typeof prefs) => {
    setPrefs(next);
    storage(() => localStorage.setItem(prefsKey(id), JSON.stringify(next)));
  };

  return {
    supported,
    joined,
    mic,
    deaf,
    silenced,
    full,
    micError,
    blocked,
    speaking,
    links,
    muted: prefs.muted,
    volume: prefs.volume,
    join,
    leave,
    toggleMic: () => {
      if (!joined || silenced) return;
      if (mic) return stopMic();
      setDeaf(false);
      void startMic();
    },
    toggleDeaf: () => {
      if (!joined) return;
      if (!deaf) {
        wasMic.current = mic;
        if (mic) stopMic();
        setDeaf(true);
        return;
      }
      setDeaf(false);
      if (wasMic.current && !silenced) void startMic();
    },
    setMuted: (p, on) => savePrefs({ ...prefs, muted: { ...prefs.muted, [p]: on } }),
    setVolume: (p, vol) => savePrefs({ ...prefs, volume: { ...prefs.volume, [p]: vol } }),
    unblock: () => {
      for (const peer of peers.current.values()) play(peer.audio);
    },
    camSupported,
    cam,
    camAllowed,
    camError,
    toggleCam: () => {
      if (!joined || !camSupported) return;
      if (cam) return stopCam();
      if (camAllowed) void startCam();
    },
    shown,
    shownList,
    pinned,
    pin: setPinned,
    collapsed,
    setCollapsed: (on) => {
      setCollapsedState(on);
      storage(() => (on ? localStorage.setItem(CAM_MIN_KEY, '1') : localStorage.removeItem(CAM_MIN_KEY)));
    },
    streamOf: (p) => (p === pid ? camStream : (peers.current.get(p)?.video ?? null)),
  };
}
