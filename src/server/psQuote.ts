/**
 * Text as a single-quoted PowerShell literal. PowerShell also treats typographic ‘ ’ ‚ ‛ as single
 * quotes: without doubling them, a name like "O’Brien" closes the literal and the rest gets executed.
 */
export const psQuote = (s: string): string => `'${s.replace(/['‘’‚‛]/g, '$&$&')}'`;
