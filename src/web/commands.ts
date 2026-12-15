/**
 * Application commands: each view registers its own (menus, Ctrl K palette) and the shell
 * registers global ones. Lists are read on demand, so they are always up to date.
 */
import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Menu bar menus, in display order. */
export type MenuId = 'file' | 'edit' | 'analysis' | 'training' | 'export' | 'view';

export interface Command {
  id: string;
  /** title in the user's language */
  title: string;
  /** title in the other language and keywords, for search only */
  extra?: string[];
  /** group in the command palette (e.g. "Analysis") */
  group: string;
  /** target menu (omitted: palette only) */
  menu?: MenuId;
  /** submenu inside the menu (e.g. "Maintenance" for destructive actions) */
  submenu?: string;
  icon?: LucideIcon;
  /** display shortcut (e.g. "Ctrl+Shift+A"); key handling is done by the view */
  keys?: string;
  run: () => void;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
}

type Provider = () => Command[];

/** Command providers per scope (e.g. 'global', or the active tab id). */
const providers = new Map<string, Provider>();

export function registerCommands(scope: string, provider: Provider): () => void {
  providers.set(scope, provider);
  return () => {
    if (providers.get(scope) === provider) providers.delete(scope);
  };
}

/** All current commands: active view first, then global. */
export function allCommands(activeScope: string | null): Command[] {
  const out: Command[] = [];
  if (activeScope) out.push(...(providers.get(activeScope)?.() ?? []));
  for (const [scope, p] of providers) if (scope !== activeScope && scope.startsWith('global')) out.push(...p());
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

/**
 * Registers commands for a view while it is active. The getter may change on each
 * render: the palette always invokes the latest one.
 */
export function useCommandScope(scope: string, active: boolean, build: Provider): void {
  const ref = useRef(build);
  ref.current = build;
  useEffect(() => {
    if (!active) return;
    return registerCommands(scope, () => ref.current());
  }, [scope, active]);
}

/** "Ctrl+Shift+A" → ['Ctrl', 'Shift', 'A'] (for `kbd` elements). */
export function splitKeys(keys: string): string[] {
  if (keys === '+') return ['+'];
  return keys
    .split(/\+(?=.)/)
    .map((k) => k.trim())
    .filter(Boolean);
}

/** Matches a key press against a shortcut like "Ctrl+Shift+A" (Mac Cmd counts as Ctrl). */
export function matchesKeys(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }, keys: string): boolean {
  const parts = splitKeys(keys);
  const want = { ctrl: false, shift: false, alt: false };
  let key = '';
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'ctrl') want.ctrl = true;
    else if (l === 'shift') want.shift = true;
    else if (l === 'alt') want.alt = true;
    else key = p;
  }
  if ((e.ctrlKey || e.metaKey) !== want.ctrl || e.altKey !== want.alt) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const target = key === 'Space' ? ' ' : key.length === 1 ? key.toLowerCase() : key;
  // characters that require Shift to type (?, !) skip the Shift check
  if (key.length === 1 && !/[a-z0-9]/i.test(key)) return k === target;
  return e.shiftKey === want.shift && k === target;
}
