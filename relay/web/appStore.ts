/**
 * Replaces src/web/store.ts on the guest page (see vite.config.ts). The real one opens a connection to
 * /api/events, which only exists in the app: here it would fail and retry every 2s while the page stayed open.
 * The board only reads its UI settings (settings.ui); they do not exist here, so defaults apply.
 */
type AppState = { settings?: { ui?: Record<string, unknown> } };

export function useApp<T>(select: (s: AppState) => T): T {
  return select({});
}
