/** Stack of dialogs and tactics popups: Esc closes only the topmost one, focus stays trapped inside (Tab). */
import { useEffect, useRef } from 'react';
import { DialogStack } from '../../dialogStack.ts';

/** All open dialogs in the window; single listener for Esc (only the topmost closes). */
export const dialogs = new DialogStack();
let escBound = false;
function bindEscape(): void {
  if (escBound) return;
  escBound = true;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (dialogs.escape()) e.preventDefault();
  });
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Cycle Tab and Shift+Tab within the element (dialog focus trap). */
export function trapTab(e: React.KeyboardEvent, root: HTMLElement | null): void {
  if (e.key !== 'Tab' || !root) return;
  const list = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
  if (!list.length) {
    e.preventDefault();
    return;
  }
  const first = list[0];
  const last = list[list.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === root)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Registers a dialog or overlay on the Esc stack. */
export function useDialogStack(ref: React.RefObject<HTMLElement | null>, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    bindEscape();
    const id = dialogs.push({
      close: () => closeRef.current(),
      visible: () => {
        const el = ref.current;
        return Boolean(el && el.isConnected && el.getClientRects().length > 0);
      },
    });
    return () => dialogs.remove(id);
  }, [ref]);
}
