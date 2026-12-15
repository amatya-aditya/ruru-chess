/**
 * Board sounds: real recordings (see `public/sounds/README.md`). Ruru (default): wooden board,
 * recorded by Ruru's creator; Wood: wooden piece on wooden board by el_boss (CC0); Piano and Retro
 * by Enigmahack (AGPL-3.0-or-later). Move, capture (distinct sound), check and checkmate (where supported by the set), and
 * notification; toggle, set, and volume in Settings and in the top bar speaker icon
 * (`ui.sound`). Files are preloaded on the first user interaction so the first sound plays
 * without delay.
 */

export type SoundTheme = 'ruru' | 'wood' | 'piano' | 'nes' | 'custom';
export type MoveSound = 'move' | 'capture' | 'castle' | 'promote' | 'check' | 'mate' | 'notify' | 'success' | 'error';
/** sounds chosen by the user in "Custom sounds" (on server: /api/sounds/custom/<kind>) */
export type CustomSlot = 'move' | 'capture' | 'check' | 'mate';
export const CUSTOM_SLOTS: CustomSlot[] = ['move', 'capture', 'check', 'mate'];

export interface SoundConfig {
  on: boolean;
  theme: SoundTheme;
  /** 0–100 */
  volume: number;
  /** "Custom sounds": which ones exist (value changes on every new file to bust cache) */
  custom?: Partial<Record<CustomSlot, number>>;
}

export const SOUND_THEMES: SoundTheme[] = ['ruru', 'wood', 'piano', 'nes', 'custom'];
export const DEFAULT_SOUND: SoundConfig = { on: true, theme: 'ruru', volume: 70 };

/** Sound settings from `ui` settings (and legacy `ui.sounds`). */
export function soundConfig(ui: Record<string, unknown> | undefined): SoundConfig {
  const s = (ui?.sound ?? {}) as Partial<SoundConfig>;
  const custom: Partial<Record<CustomSlot, number>> = {};
  for (const k of CUSTOM_SLOTS) {
    const v = (s.custom as Record<string, unknown> | undefined)?.[k];
    if (typeof v === 'number') custom[k] = v;
  }
  return {
    on: typeof s.on === 'boolean' ? s.on : ui?.sounds !== false,
    theme: SOUND_THEMES.includes(s.theme as SoundTheme) ? (s.theme as SoundTheme) : DEFAULT_SOUND.theme,
    volume: typeof s.volume === 'number' && Number.isFinite(s.volume) ? Math.max(0, Math.min(100, Math.round(s.volume))) : DEFAULT_SOUND.volume,
    custom: Object.keys(custom).length ? custom : undefined,
  };
}

/**
 * Files for each set; missing ones (castling, promotion, check in Ruru/Wood) fall back to the move sound, checkmate without its own
 * sound falls back to check, and "error" is silent.
 */
const MUSIC: Partial<Record<MoveSound, string>> = { move: 'Move', capture: 'Capture', check: 'Check', notify: 'GenericNotify', success: 'GenericNotify' };
const SETS: Record<Exclude<SoundTheme, 'custom'>, Partial<Record<MoveSound, string>>> = {
  ruru: { move: 'Move', capture: 'Capture', mate: 'Mate', notify: 'GenericNotify', success: 'GenericNotify' },
  wood: { move: 'Move', capture: 'Capture', notify: 'GenericNotify', success: 'GenericNotify' },
  piano: MUSIC,
  nes: MUSIC,
};

const urlOf = (theme: SoundTheme, file: string) => `/sounds/${theme}/${file}.mp3`;

const woodUrl = (kind: MoveSound) => {
  const f = SETS.wood[kind] ?? SETS.wood.move;
  return f ? urlOf('wood', f) : null;
};

/** File for a sound; in "Custom sounds", anything not chosen by the user falls back to Wood. */
function urlFor(c: SoundConfig, kind: MoveSound): string | null {
  if (kind === 'error') return null;
  if (c.theme === 'custom') {
    // missing sound: closest user sound (checkmate -> check -> move, check -> move), otherwise Wood
    const chain: CustomSlot[] = kind === 'mate' ? ['mate', 'check', 'move'] : kind === 'check' ? ['check', 'move'] : kind === 'capture' ? ['capture'] : kind === 'move' || kind === 'castle' || kind === 'promote' ? ['move'] : [];
    const pick = chain.find((k) => c.custom?.[k]);
    if (pick) return `/api/sounds/custom/${pick}?v=${c.custom![pick]}`;
    return woodUrl(kind);
  }
  const set = SETS[c.theme];
  const f = set[kind] ?? (kind === 'mate' ? set.check : undefined) ?? set.move;
  return f ? urlOf(c.theme, f) : null;
}

let cfg: SoundConfig = DEFAULT_SOUND;
let ctx: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  if (!ctx) {
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
  }
  // browsers only allow audio after a user gesture (click, key): we are inside one here
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function load(a: AudioContext, url: string): Promise<AudioBuffer | null> {
  let p = buffers.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => a.decodeAudioData(b))
      .catch(() => null);
    buffers.set(url, p);
  }
  return p;
}

function preload(c: SoundConfig): void {
  const a = audio();
  if (!a) return;
  const kinds: MoveSound[] = ['move', 'capture', 'check', 'mate', 'notify'];
  for (const u of new Set(kinds.map((k) => urlFor(c, k)))) if (u) void load(a, u);
}

// preload on the first user gesture (before the first move)
if (typeof window !== 'undefined') {
  const first = () => {
    window.removeEventListener('pointerdown', first, true);
    window.removeEventListener('keydown', first, true);
    if (cfg.on) preload(cfg);
  };
  window.addEventListener('pointerdown', first, true);
  window.addEventListener('keydown', first, true);
}

/** Current settings (provided by App from server settings). */
export function setSoundConfig(c: SoundConfig): void {
  const changed = c.theme !== cfg.theme || JSON.stringify(c.custom) !== JSON.stringify(cfg.custom);
  cfg = c;
  if (changed && ctx && c.on) preload(c);
}

export interface SoundOptions {
  /** preview with different settings (e.g. in Settings before saving): plays even when sound is muted */
  preview?: SoundConfig;
}

/** Plays a sound (no-op if sound is muted or the browser blocks audio yet). */
export function playSound(kind: MoveSound, opts: SoundOptions = {}): void {
  const c = opts.preview ?? cfg;
  const url = urlFor(c, kind);
  if ((!c.on && !opts.preview) || !url || c.volume <= 0) return;
  const a = audio();
  if (!a) return;
  // custom sound missing from disk (or unreadable): fall back to Wood instead of silence
  const wood = c.theme === 'custom' ? woodUrl(kind) : null;
  void load(a, url)
    .then((buf) => buf ?? (wood && wood !== url ? load(a, wood) : null))
    .then((buf) => {
      if (!buf) return;
      const src = a.createBufferSource();
      src.buffer = buf;
      const g = a.createGain();
      g.gain.value = (c.volume / 100) ** 1.5;
      src.connect(g).connect(a.destination);
      src.start();
    });
}

/**
 * Soft notification (invite, friend request, database from friend): two gentle sine tones with smooth attack/decay,
 * much quieter than move sounds; silent if sound is muted.
 */
export function playChime(): void {
  if (!cfg.on || cfg.volume <= 0) return;
  const a = audio();
  if (!a) return;
  const peak = 0.09 * (cfg.volume / 100) ** 1.5;
  const t0 = a.currentTime + 0.01;
  // E5 -> A5, second tone slightly quieter
  ([[659.25, 0, 1], [880, 0.13, 0.8]] as const).forEach(([hz, at, k]) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = hz;
    const s = t0 + at;
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(peak * k, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.45);
    o.connect(g).connect(a.destination);
    o.start(s);
    o.stop(s + 0.5);
  });
}

/** Determines which sound a move needs (from SAN): checkmate, check, capture, castling, promotion, or regular move. */
export function moveSoundOf(san: string): MoveSound {
  if (san.includes('#')) return 'mate';
  if (san.includes('+')) return 'check';
  if (san.includes('x')) return 'capture';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('=')) return 'promote';
  return 'move';
}

/** Plays the sound for a move (checkmate in sets without checkmate sound: use check; check in sets without check sound: capture or move). */
export function playMoveSound(san: string, opts: SoundOptions = {}): void {
  const c = opts.preview ?? cfg;
  const has = (k: CustomSlot) => (c.theme === 'custom' ? Boolean(c.custom?.[k]) : Boolean(SETS[c.theme][k]));
  let kind = moveSoundOf(san);
  if (kind === 'mate' && !has('mate')) kind = 'check';
  if (kind === 'check' && !has('check') && san.includes('x')) kind = 'capture';
  playSound(kind, opts);
}
