/**
 * Custom animated Ruru Owl Emotes (zero external assets, pure local SVGs + CSS animations).
 * Used in both Play a Friend and Shared Analysis.
 */
import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { EMOTE_COOLDOWN_MS, OWL_EMOTES, type OwlEmoteId } from '../../core/emotes.ts';
import { L } from '../i18n.ts';
import { playChime } from '../sounds.ts';
import './owl-emotes.css';

export const EMOTE_MUTE_KEY = 'kb.emotes.muted';

const muteListeners = new Set<(m: boolean) => void>();

function readMuted(): boolean {
  try {
    return localStorage.getItem(EMOTE_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setEmoteMuted(muted: boolean): void {
  try {
    if (muted) localStorage.setItem(EMOTE_MUTE_KEY, '1');
    else localStorage.removeItem(EMOTE_MUTE_KEY);
  } catch {
    // private browsing: keep in-memory state
  }
  for (const fn of muteListeners) fn(muted);
}

/** Persistent mute preference for Owl Emotes, synchronized across components and tabs. */
export function useEmoteMuted(): [boolean, (muted: boolean) => void] {
  const [muted, setMuted] = useState<boolean>(readMuted);
  useEffect(() => {
    const onLocal = (m: boolean) => setMuted(m);
    muteListeners.add(onLocal);
    const onStorage = (e: StorageEvent) => {
      if (e.key === EMOTE_MUTE_KEY) setMuted(e.newValue === '1');
    };
    window.addEventListener('storage', onStorage);
    return () => {
      muteListeners.delete(onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return [muted, setEmoteMuted];
}

export function emoteLabel(id: OwlEmoteId): string {
  const def = OWL_EMOTES.find((e) => e.id === id);
  if (!def) return id;
  return L(def.el, def.en);
}

/** Compact vector owl icon for toolbar / picker trigger buttons. */
export function OwlIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 8.5 4 4l4 2.2a7 7 0 0 1 8 0L20 4l-1 4.5a7 7 0 0 1-14 0Z" />
      <path d="M5.5 11.5c0 4.5 2.7 8 6.5 8s6.5-3.5 6.5-8" />
      <circle cx="9.2" cy="10.2" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="10.2" r="1.4" fill="currentColor" stroke="none" />
      <path d="M10.7 13.2 12 14.8l1.3-1.6" />
    </svg>
  );
}

/** Expressive custom Ruru Owl SVG for one of the 8 emotes. */
export function OwlEmoteSvg({ id, size = 48, className = '' }: { id: OwlEmoteId; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={`owl-svg owl-anim-${id}${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={emoteLabel(id)}
    >
      {/* ear tufts */}
      {id === 'cry' ? (
        <>
          <path d="M16 21 9 18l5 9Z" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M48 21 55 18l-5 9Z" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M16 20 12 9l10 7Z" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M48 20 52 9l-10 7Z" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinejoin="round" />
        </>
      )}

      {/* round owl body */}
      <ellipse cx="32" cy="37" rx="20" ry="21" fill="#9a6130" stroke="#4a2b10" strokeWidth="1.8" />
      {/* belly feathers */}
      <ellipse cx="32" cy="45" rx="12.5" ry="11.5" fill="#f7e7cb" />
      <path d="M25 44q2 2 4 0m3 0q2 2 4 0m-9 4q2 2 4 0m3 0q2 2 4 0" fill="none" stroke="#d5b384" strokeWidth="1.4" strokeLinecap="round" />

      {/* face mask */}
      <circle cx="24" cy="30" r="8.8" fill="#ebd2ad" />
      <circle cx="40" cy="30" r="8.8" fill="#ebd2ad" />

      {/* wings by emote */}
      {id === 'gg' && (
        <>
          <path d="M12 37c-3 4-1 11 4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M50 38c6-4 9-10 7-13-2-2-6 1-9 5" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {id === 'wow' && (
        <>
          <path d="M14 34c-6-4-8-10-5-13 2-2 6 2 8 6" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M50 34c6-4 8-10 5-13-2-2-6 2-8 6" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {id === 'think' && (
        <>
          <path d="M12 38c-2 5 0 11 4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M49 44c-4 3-10 3-14 0-1-3 3-6 7-5" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {id === 'blunder' && (
        <>
          <path d="M15 41c-5-3-6-9-2-12 3-1 6 3 7 7" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M49 41c5-3 6-9 2-12-3-1-6 3-7 7" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {id === 'laugh' && (
        <>
          <path d="M12 36c-4 2-3 9 3 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M52 36c4 2 3 9-3 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {id === 'cool' && (
        <>
          <path d="M12 37c-2 5 0 11 4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M52 37c2 5 0 11-4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {id === 'cry' && (
        <>
          <path d="M13 40c-2 6 0 11 4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M51 40c2 6 0 11-4 12" fill="#7c4c22" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {id === 'clap' && (
        <g className="owl-clap-wings">
          <path d="M14 40c4 5 11 8 16 5 1-3-3-7-8-8" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M50 40c-4 5-11 8-16 5-1-3 3-7 8-8" fill="#8b5528" stroke="#4a2b10" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      {/* eyes & expressions */}
      {id === 'gg' && (
        <>
          <circle cx="24" cy="30" r="6" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="24.5" cy="30" r="3.3" fill="#23180d" />
          <circle cx="25.8" cy="28.6" r="1.2" fill="#fff" />
          <path d="M35.5 30.5q4.5-4.5 9 0" fill="none" stroke="#23180d" strokeWidth="2.4" strokeLinecap="round" />
          <ellipse cx="18.5" cy="35" rx="2.6" ry="1.5" fill="#f08070" opacity="0.6" />
          <ellipse cx="45.5" cy="35" rx="2.6" ry="1.5" fill="#f08070" opacity="0.6" />
        </>
      )}

      {id === 'wow' && (
        <>
          <circle cx="24" cy="30" r="6.8" fill="#fff" stroke="#4a2b10" strokeWidth="1.5" />
          <circle cx="40" cy="30" r="6.8" fill="#fff" stroke="#4a2b10" strokeWidth="1.5" />
          <circle cx="24" cy="30" r="3.8" fill="#1e150c" />
          <circle cx="40" cy="30" r="3.8" fill="#1e150c" />
          <circle cx="25.6" cy="28.2" r="1.5" fill="#fff" />
          <circle cx="41.6" cy="28.2" r="1.5" fill="#fff" />
          <circle cx="22.4" cy="31.5" r="0.8" fill="#fff" />
          <circle cx="38.4" cy="31.5" r="0.8" fill="#fff" />
        </>
      )}

      {id === 'think' && (
        <>
          <circle cx="24" cy="30" r="5.8" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="25.2" cy="28.8" r="2.9" fill="#23180d" />
          <circle cx="26.1" cy="27.8" r="1" fill="#fff" />
          <path d="M18.5 23.2q5.5-2.2 10 1" fill="none" stroke="#4a2b10" strokeWidth="1.8" strokeLinecap="round" />
          {/* golden monocle on right eye */}
          <circle cx="40" cy="30" r="6.4" fill="#e6f5ff" fillOpacity="0.65" stroke="#e2a620" strokeWidth="2" />
          <circle cx="40.8" cy="29.4" r="3.1" fill="#23180d" />
          <circle cx="42" cy="28.2" r="1.1" fill="#fff" />
          <path d="M46.2 31.5q2.5 5 1 11" fill="none" stroke="#e2a620" strokeWidth="1.3" strokeDasharray="2 1.5" />
        </>
      )}

      {id === 'blunder' && (
        <>
          <circle cx="24" cy="30" r="6.5" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="40" cy="30" r="5.4" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="24" cy="30.5" r="2.2" fill="#23180d" />
          <circle cx="40" cy="29.5" r="3.4" fill="#23180d" />
          <circle cx="41.1" cy="28.2" r="1" fill="#fff" />
          {/* sweat drop */}
          <path d="M14 23c0 2.8-2.6 5-2.6 6.8a2.6 2.6 0 0 0 5.2 0C16.6 28 14 25.8 14 23Z" fill="#4db5ff" stroke="#1f76b8" strokeWidth="1" />
        </>
      )}

      {id === 'laugh' && (
        <>
          <path d="M18.5 30.5q5.5-5.5 11 0" fill="none" stroke="#23180d" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M34.5 30.5q5.5-5.5 11 0" fill="none" stroke="#23180d" strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="18" cy="34.5" rx="3" ry="1.8" fill="#f27d72" opacity="0.7" />
          <ellipse cx="46" cy="34.5" rx="3" ry="1.8" fill="#f27d72" opacity="0.7" />
          <path d="M49 31.5c1.8 1.2 3.2 2.7 2.2 4a2 2 0 0 1-3.1-.5Z" fill="#52b8ff" />
        </>
      )}

      {id === 'cool' && (
        <>
          {/* mini crown */}
          <path d="M23 17 25 10l4 4 3-5 3 5 4-4 2 7Z" fill="#f5c036" stroke="#8a5a0a" strokeWidth="1.4" strokeLinejoin="round" />
          {/* sunglasses */}
          <rect x="16" y="25.5" width="14.5" height="9.2" rx="3.2" fill="#1b2230" stroke="#0d1118" strokeWidth="1.3" />
          <rect x="33.5" y="25.5" width="14.5" height="9.2" rx="3.2" fill="#1b2230" stroke="#0d1118" strokeWidth="1.3" />
          <path d="M30.5 29h3" stroke="#0d1118" strokeWidth="2" />
          <path d="M19 32.5 24 27.5m12.5 5 5-5" stroke="#7fd2ff" strokeWidth="1.7" strokeLinecap="round" opacity="0.8" />
        </>
      )}

      {id === 'cry' && (
        <>
          <circle cx="24" cy="30" r="6" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="40" cy="30" r="6" fill="#fff" stroke="#4a2b10" strokeWidth="1.4" />
          <circle cx="24" cy="31.2" r="3.1" fill="#23180d" />
          <circle cx="40" cy="31.2" r="3.1" fill="#23180d" />
          <circle cx="22.8" cy="29.6" r="1.4" fill="#fff" />
          <circle cx="38.8" cy="29.6" r="1.4" fill="#fff" />
          <path d="M18 24.8q4.5-2.2 9-3.4m19 3.4q-4.5-2.2-9-3.4" fill="none" stroke="#4a2b10" strokeWidth="1.7" strokeLinecap="round" />
          {/* teardrops */}
          <path d="M21 36c0 3.5-2.5 5.5-2.5 7.5a2.5 2.5 0 0 0 5 0C23.5 41.5 21 39.5 21 36Z" fill="#52b8ff" stroke="#1f76b8" strokeWidth="0.9" />
          <path d="M43 36c0 3.5-2.5 5.5-2.5 7.5a2.5 2.5 0 0 0 5 0C45.5 41.5 43 39.5 43 36Z" fill="#52b8ff" stroke="#1f76b8" strokeWidth="0.9" />
        </>
      )}

      {id === 'clap' && (
        <>
          <path d="M18.5 30.5q5.5-4.5 11 0" fill="none" stroke="#23180d" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M34.5 30.5q5.5-4.5 11 0" fill="none" stroke="#23180d" strokeWidth="2.3" strokeLinecap="round" />
          <ellipse cx="18.5" cy="34.5" rx="2.6" ry="1.5" fill="#f08070" opacity="0.65" />
          <ellipse cx="45.5" cy="34.5" rx="2.6" ry="1.5" fill="#f08070" opacity="0.65" />
        </>
      )}

      {/* beak */}
      {id === 'laugh' ? (
        <>
          <path d="M28 34.5h8l-4 7.5Z" fill="#d94f3d" stroke="#4a2b10" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M28.5 34.5 32 32l3.5 2.5Z" fill="#f5b02c" stroke="#4a2b10" strokeWidth="1.2" strokeLinejoin="round" />
        </>
      ) : id === 'wow' ? (
        <ellipse cx="32" cy="37.2" rx="3.2" ry="3.8" fill="#f5b02c" stroke="#4a2b10" strokeWidth="1.4" />
      ) : id === 'cry' ? (
        <path d="M28.5 37.2q3.5-3.2 7 0l-3.5 2.6Z" fill="#f5b02c" stroke="#4a2b10" strokeWidth="1.3" strokeLinejoin="round" />
      ) : (
        <path d="M28.5 34.2h7L32 39.5Z" fill="#f5b02c" stroke="#4a2b10" strokeWidth="1.3" strokeLinejoin="round" />
      )}

      {/* feet */}
      <path d="M24 57.5h5m6 0h5" stroke="#e59a24" strokeWidth="2.8" strokeLinecap="round" />

      {/* floating emote badges / sparkles */}
      {id === 'gg' && (
        <g transform="translate(41 4)">
          <rect x="0" y="0" width="21" height="14" rx="5" fill="#2e7d32" stroke="#fff" strokeWidth="1.5" />
          <text x="10.5" y="10.3" textAnchor="middle" fontSize="8.8" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">
            GG
          </text>
        </g>
      )}
      {id === 'wow' && (
        <g transform="translate(43 4)">
          <rect x="0" y="0" width="18" height="15" rx="5" fill="#1565c0" stroke="#fff" strokeWidth="1.5" />
          <text x="9" y="11.2" textAnchor="middle" fontSize="10.2" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">
            !!
          </text>
        </g>
      )}
      {id === 'think' && (
        <g transform="translate(45 3)">
          <circle cx="8" cy="8" r="7.5" fill="#f59f00" stroke="#fff" strokeWidth="1.5" />
          <text x="8" y="11.5" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1c2430" fontFamily="system-ui, sans-serif">
            ?
          </text>
        </g>
      )}
      {id === 'blunder' && (
        <g transform="translate(41 4)">
          <rect x="0" y="0" width="21" height="15" rx="5" fill="#d32f2f" stroke="#fff" strokeWidth="1.5" />
          <text x="10.5" y="11.2" textAnchor="middle" fontSize="9.8" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">
            ??
          </text>
        </g>
      )}
      {id === 'clap' && (
        <g fill="#f5b82e">
          <path d="M10 14 11.4 17.6 15 19l-3.6 1.4L10 24l-1.4-3.6L5 19l3.6-1.4Z" />
          <path d="M54 12 55.2 15.2 58.4 16.4l-3.2 1.2L54 20.8l-1.2-3.2-3.2-1.2 3.2-1.2Z" />
        </g>
      )}
    </svg>
  );
}

/** Clash Royale style Owl Emotes comic dock: speech-bubble trigger + upward-popping 4x2 deck with mute toggle. */
export function OwlEmoteDock({
  onSend,
  disabled = false,
  align = 'left',
}: {
  onSend: (id: OwlEmoteId) => void;
  disabled?: boolean;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [muted, setMuted] = useEmoteMuted();
  const wrapRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id: OwlEmoteId) => {
    if (disabled || cooling) return;
    onSend(id);
    setCooling(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCooling(false), EMOTE_COOLDOWN_MS);
    setOpen(false);
  };

  const muteLabel = muted ? L('Ενεργοποίηση Owl Emotes', 'Unmute Owl Emotes') : L('Σίγαση Owl Emotes', 'Mute Owl Emotes');

  return (
    <div className={`owl-cr-dock align-${align}`} ref={wrapRef}>
      <button
        type="button"
        className={`owl-cr-btn${open ? ' on' : ''}${muted ? ' is-muted' : ''}`}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Owl Emotes"
        title={muted ? muteLabel : 'Owl Emotes'}
        onClick={() => setOpen((o) => !o)}
      >
        <OwlIcon size={20} />
        {muted && (
          <span className="owl-cr-muted-badge" aria-hidden>
            <VolumeX size={10} strokeWidth={2.6} />
          </span>
        )}
      </button>
      {open && (
        <div className={`owl-cr-deck align-${align}`} role="dialog" aria-label="Owl Emotes">
          <div className="owl-cr-head">
            <span className="owl-cr-title">Owl Emotes</span>
            <button
              type="button"
              className={`owl-cr-mute${muted ? ' is-muted' : ''}`}
              aria-pressed={muted}
              aria-label={muteLabel}
              title={muteLabel}
              onClick={() => setMuted(!muted)}
            >
              {muted ? <VolumeX size={17} aria-hidden /> : <Volume2 size={17} aria-hidden />}
            </button>
          </div>
          <div className="owl-cr-grid" role="listbox" aria-label="Owl Emotes">
            {OWL_EMOTES.map((em) => {
              const text = L(em.el, em.en);
              return (
                <button
                  key={em.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="owl-cr-tile"
                  disabled={disabled || cooling}
                  title={text}
                  aria-label={text}
                  onClick={() => pick(em.id)}
                >
                  <OwlEmoteSvg id={em.id} size={46} />
                  <span className="owl-cr-lbl">{text}</span>
                </button>
              );
            })}
          </div>
          <span className="owl-cr-tail" aria-hidden />
        </div>
      )}
    </div>
  );
}

export interface EmoteEvent {
  seq: number;
  id: OwlEmoteId;
  name?: string;
}

const BUBBLE_MS = 2800;

/** Clash Royale style floating speech bubble for an incoming Owl Emote. */
export function OwlEmoteBubble({
  emote,
  side,
  showName = false,
  sound = true,
}: {
  emote: EmoteEvent | null;
  side: 'top' | 'bottom' | 'corner';
  showName?: boolean;
  sound?: boolean;
}) {
  const [muted] = useEmoteMuted();
  const [shown, setShown] = useState<EmoteEvent | null>(null);
  const seenSeq = useRef(0);

  useEffect(() => {
    if (!emote || emote.seq === seenSeq.current) return;
    seenSeq.current = emote.seq;
    if (muted) return;
    setShown(emote);
    if (sound) playChime();
    const t = setTimeout(() => {
      setShown((cur) => (cur?.seq === emote.seq ? null : cur));
    }, BUBBLE_MS);
    return () => clearTimeout(t);
  }, [emote, muted, sound]);

  useEffect(() => {
    if (muted) setShown(null);
  }, [muted]);

  if (muted || !shown) return null;

  return (
    <div key={shown.seq} className={`owl-bubble side-${side}`} role="status" aria-live="polite">
      <div className="owl-bubble-card">
        <OwlEmoteSvg id={shown.id} size={56} />
        <div className="owl-bubble-meta">
          {showName && shown.name && <span className="owl-bubble-name">{shown.name}</span>}
          <span className="owl-bubble-text">{emoteLabel(shown.id)}</span>
        </div>
      </div>
      {side !== 'corner' && <span className="owl-bubble-tail" aria-hidden />}
    </div>
  );
}
