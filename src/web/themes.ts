/**
 * UI themes (light, dark, and 6 pattern themes including Christmas),
 * subtle background snow, and board frame.
 */

export type PatternTheme = 'velvet' | 'baroque' | 'chesterfield' | 'tartan' | 'argyle' | 'christmas';
export type UiTheme = 'light' | 'dark' | PatternTheme;
export type BoardFrame = 'none' | 'wood' | 'evergreen';

export const PATTERN_THEMES: readonly PatternTheme[] = ['velvet', 'baroque', 'chesterfield', 'tartan', 'argyle', 'christmas'];

const VALID_THEMES = new Set<string>(['light', 'dark', ...PATTERN_THEMES]);
const VALID_FRAMES = new Set<string>(['none', 'wood', 'evergreen']);

export function themeOf(ui?: Record<string, unknown>): UiTheme {
  const v = ui?.theme;
  return typeof v === 'string' && VALID_THEMES.has(v) ? (v as UiTheme) : 'light';
}

export function isPatternTheme(theme: UiTheme): theme is PatternTheme {
  return (PATTERN_THEMES as readonly string[]).includes(theme);
}

export function isDarkUiTheme(theme: UiTheme): boolean {
  return theme !== 'light';
}

export function boardFrameOf(ui?: Record<string, unknown>): BoardFrame {
  const v = ui?.boardFrame;
  if (typeof v === 'string' && VALID_FRAMES.has(v)) return v as BoardFrame;
  // in the Christmas theme, the fir-green frame is default (unless the user chose another)
  if (v === undefined && themeOf(ui) === 'christmas') return 'evergreen';
  return 'none';
}

/** Subtle background snow: enabled by default in the Christmas theme (can be toggled freely in Settings). */
export function snowOf(ui?: Record<string, unknown>): boolean {
  if (typeof ui?.snow === 'boolean') return ui.snow;
  return themeOf(ui) === 'christmas';
}
