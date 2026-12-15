/**
 * In-app feedback (top-right button) sent to the relay (`POST /api/feedback`). Shared validation runs in both
 * the form and the relay. Maintainers read submissions via `node admin.mjs feedback` and in the Control Center.
 */
import { normalizeLang, type AppLang } from './lang.ts';

export const FEEDBACK_KINDS = ['bug', 'idea', 'other'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_MIN = 3;
export const FEEDBACK_MAX = 4000;
/** days a message is retained on the relay, along with its email (if provided) */
export const FEEDBACK_DAYS = 365;
/** messages per IP per hour (IP is purged after one hour) */
export const FEEDBACK_PER_HOUR = 5;

export interface FeedbackIn {
  kind: FeedbackKind;
  text: string;
  /** optional, for replies only; empty if not provided */
  email: string;
  version: string;
  lang: AppLang;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

export const validEmail = (s: string) => s.length <= 254 && EMAIL_RE.test(s);

/** Normalized message to store, or null if invalid (text too short/long, invalid email). */
export function cleanFeedback(v: unknown): FeedbackIn | null {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const text = typeof o.text === 'string' ? o.text.trim() : '';
  if (text.length < FEEDBACK_MIN || text.length > FEEDBACK_MAX) return null;
  const email = typeof o.email === 'string' ? o.email.trim() : '';
  if (email && !validEmail(email)) return null;
  return {
    kind: FEEDBACK_KINDS.includes(o.kind as FeedbackKind) ? (o.kind as FeedbackKind) : 'other',
    text,
    email,
    version: typeof o.version === 'string' && /^[0-9A-Za-z.+-]{1,32}$/.test(o.version) ? o.version : '',
    lang: normalizeLang(o.lang, 'el'),
  };
}
