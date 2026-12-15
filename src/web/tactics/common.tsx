/** Shared tactics trainer parts: board settings, screen shortcuts, theme badges, and result badges. */
import { forwardRef, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleX } from 'lucide-react';
import { intlLocale } from '../../core/lang.ts';
import { L, fmtNum, language } from '../i18n.ts';
import { useApp } from '../store.ts';
import { soundConfig } from '../sounds.ts';
import { dialogs } from '../components/ui/Dialog.tsx';
import type { Command } from '../commands.ts';
import type { ThemeName } from './api.ts';
import { parseTypedMove } from './logic.ts';

/** Board settings for puzzles (theme, pieces, animation, sounds). */
export function useBoardSettings() {
  const settings = useApp((s) => s.settings);
  const ui = (settings?.ui ?? {}) as Record<string, unknown>;
  const reduced = ui.reducedMotion === true || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  return {
    theme: settings?.boardTheme,
    pieceSet: settings?.pieceSet,
    coordinates: settings?.showCoordinates ?? true,
    animationMs: reduced ? 0 : Math.min(settings?.animationMs ?? 200, 260),
    oneClick: ui.oneClick !== false,
    sounds: soundConfig(ui).on,
    // -> at a branch: list of candidate moves (Settings, same as in the game window)
    variationDialog: ui.variationDialog !== false,
  };
}

/** Element where typing enters text or that handles its own keys. */
export function ownsKey(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return true;
  // buttons and links: Enter / Space belong to them
  if ((e.key === 'Enter' || e.key === ' ') && (t.tagName === 'BUTTON' || t.tagName === 'A' || t.getAttribute('role') === 'checkbox' || t.getAttribute('role') === 'switch')) return true;
  return false;
}

/**
 * Keyboard shortcuts for a tactics screen while active: disabled when a dialog, palette,
 * menu, or tour is open, or inside text fields.
 */
export function useScreenKeys(active: boolean, handler: (e: KeyboardEvent) => boolean | void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const fn = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (dialogs.topId() !== null || document.querySelector('.modal-backdrop, .context-menu')) return;
      if (ownsKey(e)) return;
      if (ref.current(e) === true) e.preventDefault();
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [active]);
}

/** Commands of a sub-screen (added to the palette alongside the tab's commands). */
export type CommandsRef = { current: () => Command[] };

/** Theme name in the user's language. */
export const themeLabel = (t: ThemeName): string => L(t.el, t.en);

export function ThemeChips({ themes, max = 8 }: { themes: ThemeName[]; max?: number }) {
  if (!themes.length) return null;
  return (
    <div className="tx-chips" aria-label={L('Θέματα', 'Themes')}>
      {themes.slice(0, max).map((t) => (
        <span key={t.key} className="tag">
          {themeLabel(t)}
        </span>
      ))}
    </div>
  );
}

/** Correct / wrong: always with symbol and label, not color alone. */
export function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CircleCheck : CircleX;
  return (
    <div className={`tx-verdict ${ok ? 'is-ok' : 'is-bad'}`} role="status">
      <Icon className="ic" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/**
 * Keyboard move entry (SAN, UCI, Greek piece letters) with Enter. A move typed
 * while the opponent is replying is played as soon as it is the user's turn.
 */
export const MoveInput = forwardRef<HTMLInputElement, { fen: string; ready: boolean; disabled?: boolean; onMove: (uci: string) => void; resetKey: string }>(function MoveInput({ fen, ready, disabled, onMove, resetKey }, ref) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const pending = useRef<string | null>(null);
  const id = useId();
  useEffect(() => {
    setText('');
    setBad(false);
    pending.current = null;
  }, [resetKey]);
  const play = (t: string) => {
    const uci = parseTypedMove(fen, t);
    if (!uci) {
      setText(t);
      setBad(true);
      return;
    }
    setBad(false);
    onMove(uci);
  };
  useEffect(() => {
    const t = pending.current;
    if (!t || !ready) return;
    pending.current = null;
    play(t);
  }, [ready, fen]);
  return (
    <form
      className="tx-type"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        setText('');
        if (!ready) pending.current = t;
        else play(t);
      }}
    >
      <label className="sr-only" htmlFor={id}>
        {L('Πληκτρολόγηση κίνησης', 'Type a move')}
      </label>
      <input
        id={id}
        ref={ref}
        className="input input-sm"
        value={text}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        placeholder={L('Γράψε κίνηση (π.χ. Bxh7+ ή e2e4) και Enter', 'Type a move (e.g. Bxh7+ or e2e4) and Enter')}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-err` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setText('');
            setBad(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {bad && (
        <span id={`${id}-err`} className="tx-type-err" role="alert">
          {L('Δεν είναι νόμιμη κίνηση εδώ', 'Not a legal move here')}
        </span>
      )}
    </form>
  );
});

/** "1.784" (using the locale's thousands separator). */
export const fmtRating = (r: number): string => fmtNum(Math.round(r));

/** "+12" / "−8" with a proper minus sign. */
export const signed = (n: number): string => (n > 0 ? `+${fmtNum(n)}` : n < 0 ? `−${fmtNum(-n)}` : '±0');

/** Engine evaluation from the solver's perspective: "+3.4" / "mate in 2". */
export function evalText(cp: number | null | undefined, mate: number | null | undefined): string {
  if (mate !== null && mate !== undefined) return mate > 0 ? L(`ματ σε ${mate} για σένα`, `mate in ${mate} for you`) : L(`ματ σε ${-mate} για τον αντίπαλο`, `mate in ${-mate} for the opponent`);
  if (cp === null || cp === undefined) return '';
  const v = (cp / 100).toLocaleString(intlLocale(language()), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return cp > 0 ? `+${v}` : cp < 0 ? `−${v.replace('-', '')}` : '0,0';
}
