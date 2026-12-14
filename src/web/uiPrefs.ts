/**
 * Προτιμήσεις εμφάνισης (zoom περιβάλλοντος, γραμματοσειρά/χρώμα σχολίων, ορατές καρτέλες, ξεχωριστά παράθυρα).
 */

export const UI_ZOOM_MIN = 80;
export const UI_ZOOM_MAX = 160;
export const UI_ZOOM_OPTIONS = [90, 100, 110, 125, 140, 150] as const;

export function uiZoomOf(ui: Record<string, unknown> | undefined): number {
  const n = Number(ui?.uiZoom);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.round(Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, n)));
}

/** Οι μόνιμες καρτέλες που μπορούν να κρυφτούν από την πάνω γραμμή (οι «Βάσεις» μένουν πάντα ορατές). */
export const HIDEABLE_TABS = ['tactics', 'openings', 'bots', 'books', 'friend', 'share', 'watch', 'prep', 'otb', 'notes'] as const;
export type HideableTabId = (typeof HIDEABLE_TABS)[number];

const HIDEABLE_SET = new Set<string>(HIDEABLE_TABS);

export function hiddenTabsOf(ui: Record<string, unknown> | undefined): Set<string> {
  const raw = ui?.hiddenTabs;
  if (!Array.isArray(raw)) return new Set();
  const out = new Set<string>();
  for (const x of raw) {
    if (typeof x === 'string' && HIDEABLE_SET.has(x)) out.add(x);
  }
  return out;
}

export type NotationFont = 'default' | 'serif' | 'mono';
export type CommentColorPreset = 'default' | 'contrast' | 'blue' | 'green' | 'amber' | 'purple';

export const NOTATION_SIZES = [13, 14.5, 16, 18] as const;

export interface NotationPrefs {
  font: NotationFont;
  size: number;
  commentColor: CommentColorPreset;
}

const VALID_FONTS = new Set<string>(['default', 'serif', 'mono']);
const VALID_COLORS = new Set<string>(['default', 'contrast', 'blue', 'green', 'amber', 'purple']);

export function notationPrefsOf(ui: Record<string, unknown> | undefined): NotationPrefs {
  const rawFont = typeof ui?.notationFont === 'string' ? ui.notationFont : 'default';
  const font: NotationFont = VALID_FONTS.has(rawFont) ? (rawFont as NotationFont) : 'default';

  const rawSize = Number(ui?.notationSize);
  const size = Number.isFinite(rawSize) && rawSize >= 11 && rawSize <= 24 ? rawSize : 14.5;

  const rawColor = typeof ui?.commentColor === 'string' ? ui.commentColor : 'default';
  const commentColor: CommentColorPreset = VALID_COLORS.has(rawColor) ? (rawColor as CommentColorPreset) : 'default';

  return { font, size, commentColor };
}

export function notationFontFamily(font: NotationFont): string | null {
  if (font === 'serif') return "Georgia, 'Times New Roman', serif";
  if (font === 'mono') return "Consolas, 'Cascadia Mono', 'SFMono-Regular', Menlo, monospace";
  return null;
}

const COMMENT_LIGHT: Record<Exclude<CommentColorPreset, 'default'>, string> = {
  contrast: 'var(--text)',
  blue: '#1d4ed8',
  green: '#15803d',
  amber: '#9a3412',
  purple: '#6d28d9',
};

const COMMENT_DARK: Record<Exclude<CommentColorPreset, 'default'>, string> = {
  contrast: 'var(--text)',
  blue: '#93c5fd',
  green: '#86efac',
  amber: '#fdba74',
  purple: '#c4b5fd',
};

export function commentColorValue(preset: CommentColorPreset, dark: boolean): string | null {
  if (preset === 'default') return null;
  return dark ? COMMENT_DARK[preset] : COMMENT_LIGHT[preset];
}

export function applyNotationVars(root: HTMLElement, ui: Record<string, unknown> | undefined, dark: boolean): void {
  const p = notationPrefsOf(ui);
  const family = notationFontFamily(p.font);
  if (family) root.style.setProperty('--notation-font', family);
  else root.style.removeProperty('--notation-font');

  if (p.size !== 14.5) root.style.setProperty('--notation-size', `${p.size}px`);
  else root.style.removeProperty('--notation-size');

  const color = commentColorValue(p.commentColor, dark);
  if (color) root.style.setProperty('--comment-custom', color);
  else root.style.removeProperty('--comment-custom');
}

export interface WindowPrefs {
  /** Κάθε βάση σε δικό της παράθυρο (προεπιλογή: true). */
  db: boolean;
  /** Κάθε παρτίδα σε δικό της παράθυρο (προεπιλογή: true). */
  game: boolean;
}

/**
 * Προτιμήσεις ξεχωριστών παραθύρων για βάσεις και παρτίδες.
 * Κρατά πλήρη συμβατότητα με το παλιό `ui.windows` ('separate' | 'tabs').
 */
export function windowPrefsOf(ui: Record<string, unknown> | undefined): WindowPrefs {
  const legacySeparate = ui?.windows !== 'tabs';
  return {
    db: typeof ui?.windowDb === 'boolean' ? ui.windowDb : legacySeparate,
    game: typeof ui?.windowGame === 'boolean' ? ui.windowGame : legacySeparate,
  };
}

/** Αν μια καρτέλα ανοίγει σε ξεχωριστό παράθυρο ή ως καρτέλα στο τρέχον παράθυρο. */
export function shouldOpenInNewWindow(
  kind: string,
  ui: Record<string, unknown> | undefined,
  inSeparateWindow: boolean,
): boolean {
  if (kind === 'library' && !inSeparateWindow) return false;
  const prefs = windowPrefsOf(ui);
  if (kind === 'db') return prefs.db;
  if (kind === 'game' || kind === 'trainer') return prefs.game;
  return prefs.db || prefs.game;
}
