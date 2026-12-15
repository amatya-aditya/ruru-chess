/**
 * "OTB Tournaments" tab (lazy-loaded via React.lazy + visited guard):
 * - Zero startup overhead: no network requests or JSON parsing until clicked.
 * - Clean single-row search bar (Country, Search, collapsible "Filters" panel, "Search" button)
 *   without jumping the list on every keystroke.
 * - Indicative foreign currency conversion to Euros (≈ €) showing the original amount,
 *   clean chess time-control formatting, "Translate ↗" button, and local Chess-Results .xlsx Scout.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  BadgePercent,
  BedDouble,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Flag,
  FolderOpen,
  Gift,
  Globe,
  Languages,
  ListChecks,
  Lock,
  MapPin,
  MoreHorizontal,
  Plane,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Ticket,
  Train,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_OTB_FILTERS,
  OFFER_FILTER_KEYS,
  OTB_TITLES,
  buildChessResultsParticipantsUrl,
  buildReportErrorUrl,
  buildSuggestTournamentUrl,
  buildTournamentIcs,
  buildTournamentTranslateUrl,
  convertToEur,
  countActiveAdvancedFilters,
  countryContinent,
  countryCounts,
  countryDisplayName,
  earlyBirdActive,
  filterOtbTournaments,
  filtersEqual,
  formatEloRange,
  formatTimeControlShort,
  freeAccommodationMatch,
  freeAccommodationRequirements,
  freeEntryMatch,
  hasPersonalFeeContext,
  hasWomenPrizes,
  isSafeHttpUrl,
  isSkeletalTournament,
  isTournamentOngoing,
  isTournamentPast,
  isTournamentStarted,
  isWomenOnly,
  localIsoDate,
  myCardPrizeSummary,
  myEntryFee,
  normalizeBrochureUrl,
  offerRulesFor,
  offerRulesText,
  parseOtbTitle,
  personalOfferCounts,
  matchingSectionsForUser,
  sectionAgeRule,
  sectionFeeDisplay,
  sectionSideKind,
  summarizeCountrySelection,
  tournamentFeeRangeEur,
  tournamentPrizeEur,
  upcomingDeadlines,
  type OtbAgeGroup,
  type OtbCatalogPayload,
  type OtbFilters,
  type OtbFreeMatch,
  type OtbFreeReason,
  type OtbMyFee,
  type OtbProfile,
  type OtbSection,
  type OtbSort,
  type OtbTournament,
  type TimeControlCategory,
  type XlsxScoutResult,
} from '../../core/otb.ts';
import type { AppLang } from '../../core/lang.ts';
import { api } from '../api.ts';
import { L, fmtNum, language } from '../i18n.ts';
import { reportError, useApp } from '../store.ts';
import { OtbCountryPicker, continentLabel } from './OtbCountryPicker.tsx';
import { OtbXlsxScout } from './OtbXlsxScout.tsx';
import { loadOtbFavorites, loadOtbProfile, saveOtbFavorites, saveOtbProfile } from './otbStorage.ts';
import './otb.css';

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const CHESS_RESULTS_URL = 'https://chess-results.com/';

function openOtbExternal(url: string | null): void {
  if (!url || !isSafeHttpUrl(url)) return;
  // In Electron, window.open is intercepted by setWindowOpenHandler -> shell.openExternal(url) (once);
  // in a regular browser it opens a new tab immediately without breaking on URLs containing '&'.
  window.open(url.trim(), '_blank', 'noopener,noreferrer');
}

function fmtEur(v: number | null, approx = false): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const rounded = Math.round(v);
  return `${approx ? '≈ ' : ''}€${fmtNum(rounded)}`;
}

/** "€200" or "≈ €750 (300.000 HUF)" for inline amounts in text. */
function fmtPrizeInline(eur: number | null, raw: number | null, currency: string | null): string {
  const foreign = currency && currency !== 'EUR' && raw !== null ? `${fmtNum(Math.round(raw))} ${currency}` : null;
  const e = eur ?? convertToEur(raw, currency)?.eur ?? null;
  if (e === null) return raw !== null ? `${fmtNum(Math.round(raw))} ${currency ?? ''}`.trim() : '—';
  return foreign ? `${fmtEur(e, true)} (${foreign})` : fmtEur(e);
}

/** "€45", "≈ €40-€50", or "-". */
function fmtEurRange(min: number | null, max: number | null, approx: boolean): string {
  if (min === null || max === null) return '—';
  const prefix = approx ? '≈ ' : '';
  return min === max
    ? `${prefix}€${fmtNum(Math.round(min))}`
    : `${prefix}€${fmtNum(Math.round(min))}–€${fmtNum(Math.round(max))}`;
}

function fmtFeeSummary(fee: ReturnType<typeof tournamentFeeRangeEur>): string {
  return fee.isFree ? L('Δωρεάν', 'Free') : fmtEurRange(fee.min, fee.max, fee.approximate);
}

/**
 * Card and detail entry fee: "Free for you", "For you: €45" (matching sections)
 * or generic "Entry fee: €20-€150"; `discount`: tooltip when a discount category matches (no amount).
 */
function myFeeView(my: OtbMyFee, p: OtbProfile): { label: string; value: string; title?: string; tone: 'free' | 'mine' | null; discount: string | null } {
  const general = fmtFeeSummary(my.general);
  const discount = my.discounts.length
    ? L(
        `Μπορεί να δικαιούσαι έκπτωση (${my.discounts.map(discountLabel).join(', ')}) — το ποσό στην προκήρυξη`,
        `You may qualify for a discount (${my.discounts.map(discountLabel).join(', ')}) — amount in the brochure`,
      )
    : null;
  if (my.kind === 'free' && my.freeReason && my.freeReason !== 'all') {
    const regular = my.general.min !== null && !my.general.isFree ? L(`κανονικό παράβολο ${general}`, `regular fee ${general}`) : null;
    return {
      label: '',
      value: my.freeLimited ? L('Πιθανώς δωρεάν (περιορισμένες θέσεις)', 'Possibly free (limited spots)') : L('Δωρεάν για εσένα', 'Free for you'),
      title: [freeReasonText(my.freeReason, p), my.freeLimited ? limitedText(my.freeNote) : null, regular].filter(Boolean).join(' · '),
      tone: 'free',
      discount: null,
    };
  }
  if (my.kind === 'mine') {
    return {
      label: L('Για εσένα:', 'For you:'),
      value: fmtEurRange(my.min, my.max, my.approximate),
      title: L(`Το παράβολο των ομίλων που σου ταιριάζουν · όλοι οι όμιλοι: ${general}`, `Fee of the sections that match you · all sections: ${general}`),
      tone: 'mine',
      discount,
    };
  }
  return { label: L('Παράβολο:', 'Fee:'), value: general, tone: null, discount };
}

function renderSectionFee(s: OtbSection) {
  const fd = sectionFeeDisplay(s);
  if (fd.eurMin !== null && fd.eurMax !== null) {
    if (fd.eurMin === 0 && fd.eurMax === 0) return <span>{L('Δωρεάν', 'Free')}</span>;
    const prefix = fd.approximate ? '≈ ' : '';
    const main =
      fd.eurMin === fd.eurMax
        ? `${prefix}€${fmtNum(fd.eurMin)}`
        : `${prefix}€${fmtNum(fd.eurMin)}–€${fmtNum(fd.eurMax)}`;
    return (
      <span
        className="otb-money-cell"
        title={
          fd.original
            ? L(`Ενδεικτική μετατροπή από ${fd.original}`, `Approx. conversion from ${fd.original}`)
            : undefined
        }
      >
        <span>{main}</span>
        {fd.original && <small className="otb-money-orig">{fd.original}</small>}
      </span>
    );
  }
  if (fd.original) return <span>{fd.original}</span>;
  return <span className="muted">—</span>;
}

function renderSectionPrize(eur: number | null, rawAmount: number | null, currency: string | null) {
  const cur = currency?.trim().toUpperCase() || null;
  const orig = cur && cur !== 'EUR' && rawAmount !== null ? `${fmtNum(Math.round(rawAmount))} ${cur}` : null;
  if (eur !== null) {
    return (
      <span
        className="otb-money-cell"
        title={orig ? L(`Ενδεικτική μετατροπή από ${orig}`, `Approx. conversion from ${orig}`) : undefined}
      >
        <span>{fmtEur(eur, Boolean(orig))}</span>
        {orig && <small className="otb-money-orig">{orig}</small>}
      </span>
    );
  }
  if (rawAmount !== null) {
    const conv = convertToEur(rawAmount, cur);
    if (conv) {
      return (
        <span
          className="otb-money-cell"
          title={orig ? L(`Ενδεικτική μετατροπή από ${orig}`, `Approx. conversion from ${orig}`) : undefined}
        >
          <span>{fmtEur(conv.eur, conv.approximate)}</span>
          {orig && <small className="otb-money-orig">{orig}</small>}
        </span>
      );
    }
    return <span>{`${fmtNum(Math.round(rawAmount))} ${cur ?? ''}`.trim()}</span>;
  }
  return <span className="muted">—</span>;
}

function fmtDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return L('Αναμένεται ημερομηνία', 'Date TBA');
  const fmtOne = (iso: string) => {
    // month-only ("2027-07"): "Ιουλ 2027" / "Jul 2027", without inventing a day
    const ym = /^(\d{4})-(\d{2})$/.exec(iso);
    if (ym) {
      const d = new Date(Date.UTC(Number(ym[1]), Number(ym[2]) - 1, 1));
      return d.toLocaleDateString(L('el-GR', 'en-GB'), { month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return iso;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString(L('el-GR', 'en-GB'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };
  if (start && (!end || start === end)) return fmtOne(start);
  if (!start && end) return fmtOne(end);
  const ms = /^(\d{4})-(\d{2})-(\d{2})/.exec(start!);
  const me = /^(\d{4})-(\d{2})-(\d{2})/.exec(end!);
  if (ms && me && ms[1] === me[1] && ms[2] === me[2]) {
    const d = new Date(Date.UTC(Number(ms[1]), Number(ms[2]) - 1, Number(ms[3])));
    const monthYear = d.toLocaleDateString(L('el-GR', 'en-GB'), { month: 'short', year: 'numeric', timeZone: 'UTC' });
    return `${Number(ms[3])}–${Number(me[3])} ${monthYear}`;
  }
  return `${fmtOne(start!)} – ${fmtOne(end!)}`;
}

function fmtTimestamp(isoOrMs: string | number | null): string {
  if (!isoOrMs) return '';
  const d = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(L('el-GR', 'en-GB'), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function tcLabel(cat: TimeControlCategory): string {
  switch (cat) {
    case 'classical':
      return L('Κλασικό', 'Classical');
    case 'rapid':
      return 'Rapid';
    case 'blitz':
      return 'Blitz';
    case 'mixed':
      return L('Μικτό', 'Mixed');
    default:
      return L('Άγνωστο', 'Unknown');
  }
}

function ageGroupLabel(g: OtbAgeGroup): string {
  switch (g) {
    case 'adult':
      return L('Ενήλικες / Ανοιχτό', 'Adults / Open');
    case 'u12':
      return 'U12';
    case 'u16':
      return 'U16';
    case 'u18':
      return 'U18';
    case 'u20':
      return 'U20';
    case 's50':
      return L('Βετεράνοι 50+', 'Seniors 50+');
    case 's65':
      return L('Βετεράνοι 65+', 'Seniors 65+');
    default:
      return L('Όλες οι ηλικίες', 'All ages');
  }
}

function restrictionSummary(t: OtbTournament): string | null {
  const parts: string[] = [];
  if (t.eligibility.age_restriction) parts.push(t.eligibility.age_restriction);
  if (isWomenOnly(t)) {
    parts.push(L('Μόνο γυναίκες', 'Women only'));
  } else if (t.eligibility.gender_restriction && t.eligibility.gender_restriction.toLowerCase() !== 'all') {
    parts.push(t.eligibility.gender_restriction);
  }
  if (t.eligibility.federation_restriction) parts.push(t.eligibility.federation_restriction);
  return parts.length ? parts.join(' · ') : null;
}

function offerFilterLabel(key: (typeof OFFER_FILTER_KEYS)[number]): string {
  switch (key) {
    case 'freeForMe':
      return L('Δωρεάν παράβολο για εμένα', 'Free entry for me');
    case 'freeAccommodationForMe':
      return L('Δωρεάν διαμονή για εμένα', 'Free accommodation for me');
    case 'offersForMe':
      return L('Προσφορές για εμένα', 'Offers for me');
    case 'hotelDiscountsForAll':
      return L('Έκπτωση ξενοδοχείου (για όλους)', 'Hotel discount (for everyone)');
    case 'feeDiscounts':
      return L('Εκπτώσεις παραβόλου', 'Entry fee discounts');
    case 'womenPrizes':
      return L('Γυναικεία έπαθλα', "Women's prizes");
    case 'normsOnly':
      return L('Ευκαιρία για νόρμες', 'Norm chances');
    case 'eloCategoryPrizes':
      return L('Έπαθλα κατηγορίας Elo', 'Rating-category prizes');
    case 'shortOnly':
      return L('Σύντομο / Σαββατοκύριακου (≤ 3 ημέρες)', 'Short / weekend (≤ 3 days)');
  }
}

/** Short tooltip explanation for easily confused "Offers & prizes" filters. */
function offerFilterHint(key: (typeof OFFER_FILTER_KEYS)[number]): string | undefined {
  switch (key) {
    case 'freeForMe':
      return L(
        'Δωρεάν για όλους ή για τον τίτλο, το Elo ή το «Γυναίκα παίκτρια» του προφίλ σου.',
        'Free for everyone, or for the title, rating or “Woman player” setting in your profile.',
      );
    case 'freeAccommodationForMe':
      return L(
        'Δωρεάν διαμονή με βάση τον τίτλο, το Elo ή το «Γυναίκα παίκτρια» του προφίλ σου.',
        'Free accommodation based on the title, rating or “Woman player” setting in your profile.',
      );
    case 'offersForMe':
      return L(
        'Τουρνουά με παροχή για το προφίλ σου: δωρεάν διαμονή, δωρεάν συμμετοχή ή έκπτωση που σου ταιριάζει (τίτλος, Elo, γυναίκα, ηλικιακή κατηγορία). Η έκπτωση ξενοδοχείου για όλους και το early-bird δεν μετρούν εδώ· ανεβάζουν μόνο τη σειρά στο «Καλύτερες προσφορές για εμένα».',
        'Events with a benefit for your profile: free accommodation, free entry or a discount that fits you (title, rating, woman, age group). Hotel discounts for everyone and early-bird do not count here; they only raise the order in “Best offers for me”.',
      );
    case 'hotelDiscountsForAll':
      return L(
        'Ειδικές (εκπτωτικές) τιμές ξενοδοχείου για όλους τους συμμετέχοντες — όχι δωρεάν διαμονή.',
        'Special (discounted) hotel rates for all participants — not free accommodation.',
      );
    case 'feeDiscounts':
      return L(
        'Τουρνουά με εκπτώσεις παραβόλου: έγκαιρη εγγραφή (early-bird), νέοι, βετεράνοι, γυναίκες, τιτλούχοι ή υψηλό Elo.',
        'Events with entry fee discounts: early-bird, youth, seniors, women, titled players or high rating.',
      );
    default:
      return undefined;
  }
}

/** `personal`: with a player profile or section filters, sorting by entry fee uses the personalized fee. */
function sortLabel(s: OtbSort, personal = false): string {
  switch (s) {
    case 'prizes':
      return personal ? L('Μεγαλύτερα έπαθλα (για εμένα)', 'Highest prize fund (for me)') : L('Μεγαλύτερα έπαθλα', 'Highest prize fund');
    case 'firstPrize':
      return personal ? L('Υψηλότερο 1ο έπαθλο (για εμένα)', 'Highest 1st prize (for me)') : L('Υψηλότερο 1ο έπαθλο', 'Highest 1st prize');
    case 'womenPrizes':
      return L('Υψηλότερα γυναικεία έπαθλα', "Highest women's prizes");
    case 'fee':
      return personal ? L('Χαμηλότερο παράβολο (για εμένα)', 'Lowest entry fee (for me)') : L('Χαμηλότερο παράβολο', 'Lowest entry fee');
    case 'bestOffers':
      return L('Καλύτερες προσφορές για εμένα', 'Best offers for me');
    default:
      return L('Συντομότερα πρώτα', 'Soonest first');
  }
}

function discountLabel(cat: string): string {
  switch (cat) {
    case 'youth':
      return L('νέοι', 'youth');
    case 'women':
      return L('γυναίκες', 'women');
    case 'senior':
      return L('βετεράνοι', 'seniors');
    case 'disabled':
      return L('ΑμεΑ', 'players with disabilities');
    case 'titled':
      return L('τιτλούχοι', 'titled players');
    case 'early_bird':
      return L('έγκαιρη εγγραφή', 'early registration');
    case 'high_elo':
      return L('υψηλό Elo', 'high rating');
    default:
      return cat;
  }
}

function freeReasonText(reason: OtbFreeReason, p: OtbProfile): string {
  switch (reason) {
    case 'all':
      return L('Δωρεάν για όλους', 'Free for everyone');
    case 'title':
      return L(`με τον τίτλο ${p.myTitle}`, `with your ${p.myTitle} title`);
    case 'titleElo':
      return L(`με τον τίτλο ${p.myTitle} και Elo ${p.myElo}`, `with your ${p.myTitle} title and ${p.myElo} rating`);
    case 'elo':
      return L(`με Elo ${p.myElo}`, `with your ${p.myElo} rating`);
    case 'womenElo':
      return L(`ως παίκτρια με Elo ${p.myElo}`, `as a woman player rated ${p.myElo}`);
    case 'women':
      return L('ως παίκτρια', 'as a woman player');
  }
}

/**
 * Limited spots: "limited spots: first 5 - confirm with organizer"; without `withLabel`, just
 * "first 5 - confirm..." (when the heading already says "limited spots").
 */
function limitedText(note: string | null, withLabel = true): string {
  const head = withLabel ? L(`περιορισμένες θέσεις${note ? `: ${note}` : ''}`, `limited spots${note ? `: ${note}` : ''}`) : note;
  return [head, L('επιβεβαίωσε με τον διοργανωτή', 'confirm with the organiser')].filter(Boolean).join(' — ');
}

/** Tooltip / text for a free perk: the reason and, if spots are limited, the cap. */
function freeMatchTitle(m: OtbFreeMatch, p: OtbProfile, withLabel = true): string {
  return [freeReasonText(m.reason, p), m.limited ? limitedText(m.note, withLabel) : null].filter(Boolean).join(' · ');
}

function daysLeftText(n: number): string {
  if (n === 0) return L('σήμερα', 'today');
  if (n === 1) return L('αύριο', 'tomorrow');
  return L(`σε ${n} ημ.`, `in ${n} days`);
}

function downloadTournamentIcs(t: OtbTournament, lang: AppLang): void {
  const ics = buildTournamentIcs(t, { lang });
  if (!ics) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = `${t.id}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function parseOptionalNum(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseOptionalAge(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 4 && n <= 120 ? Math.floor(n) : null;
}

function OtbWindow({ active }: { active: boolean }) {
  const toast = useApp((s) => s.toast);
  const lang = language();
  const localJsonInputRef = useRef<HTMLInputElement>(null);
  const scoutSectionRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const [catalog, setCatalog] = useState<OtbCatalogPayload | null>(null);
  const [loading, setLoading] = useState(false);

  // Separate draft (user edits) vs applied (committed via the "Search" button).
  // Profile (Elo, title, female) is loaded from localStorage and saved on every apply.
  const [initialFilters] = useState<OtbFilters>(() => ({ ...DEFAULT_OTB_FILTERS, ...loadOtbProfile() }));
  const [draft, setDraft] = useState<OtbFilters>(initialFilters);
  const [applied, setApplied] = useState<OtbFilters>(initialFilters);
  const [eloText, setEloText] = useState(initialFilters.myElo !== null ? String(initialFilters.myElo) : '');
  const [ageText, setAgeText] = useState(initialFilters.myAge !== null ? String(initialFilters.myAge) : '');
  const [favorites, setFavorites] = useState<Set<string>>(loadOtbFavorites);
  const [maxFeeText, setMaxFeeText] = useState('');
  const [minPrizeText, setMinPrizeText] = useState('');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scoutResult, setScoutResult] = useState<XlsxScoutResult | null>(null);
  const [showStandaloneScout, setShowStandaloneScout] = useState(false);

  // Close the ⋯ menu on outside click or Escape
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const lastAutoFetchAt = useRef(0);
  const catalogRef = useRef<OtbCatalogPayload | null>(null);
  catalogRef.current = catalog;

  const fetchCatalog = useCallback(
    async (opts: { refresh?: boolean; source?: 'auto' | 'remote' } = {}) => {
      lastAutoFetchAt.current = Date.now();
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (opts.refresh) params.set('refresh', '1');
        if (opts.source === 'remote') params.set('source', 'remote');
        const qs = params.toString();
        const data = await api.get<OtbCatalogPayload>(`/api/otb/tournaments${qs ? `?${qs}` : ''}`);
        const nowDay = localIsoDate();
        setToday(nowDay);
        setCatalog(data);
        if (opts.refresh && !data.error) {
          const upcomingCount = data.tournaments.filter((t) => Boolean(t.dates.start_date) && !isTournamentStarted(t, nowDay)).length;
          toast(
            L(`Ενημερώθηκε ο κατάλογος (${upcomingCount} επερχόμενα τουρνουά).`, `Catalog refreshed (${upcomingCount} upcoming tournaments).`),
            'ok',
          );
        }
      } catch (e) {
        reportError(e);
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  const [today, setToday] = useState(() => localIsoDate());
  const [showOngoing, setShowOngoing] = useState(false);

  // Load only the first time the tab becomes active (zero startup impact) + silent refresh if >6 hours have passed (remote/cache only, with a 5-min cooldown so it never loops)
  const loadedOnce = useRef(false);
  useEffect(() => {
    if (!active) return;
    const nowDay = localIsoDate();
    setToday((prev) => (prev === nowDay ? prev : nowDay));
    if (!loadedOnce.current) {
      loadedOnce.current = true;
      void fetchCatalog();
      return;
    }
    const c = catalogRef.current;
    if (c && c.source !== 'local' && Date.now() - c.fetchedAt >= 6 * 3600_000 && Date.now() - lastAutoFetchAt.current >= 5 * 60_000) {
      void fetchCatalog();
    }
  }, [active, fetchCatalog]);

  const handleLoadLocalJson = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setMoreOpen(false);
    try {
      const base64 = bufferToBase64(await file.arrayBuffer());
      const data = await api.post<OtbCatalogPayload>('/api/otb/load-local', {
        fileName: file.name,
        base64,
      });
      setCatalog(data);
      toast(
        L(`Φορτώθηκαν ${data.tournaments.length} τουρνουά από ${data.sourceLabel}.`, `Loaded ${data.tournaments.length} tournaments from ${data.sourceLabel}.`),
        'ok',
      );
    } catch (e) {
      reportError(e);
    } finally {
      setLoading(false);
      if (localJsonInputRef.current) localJsonInputRef.current.value = '';
    }
  };

  const rawTournaments = catalog?.tournaments ?? [];
  // Live-hide expired events (end_date < today), undated ones, and, by default, those already started
  const activeNotPast = useMemo(
    () => rawTournaments.filter((t) => Boolean(t.dates.start_date) && !isTournamentPast(t, today)),
    [rawTournaments, today],
  );
  const hiddenOngoingCount = useMemo(
    () => (showOngoing ? 0 : activeNotPast.filter((t) => isTournamentStarted(t, today)).length),
    [activeNotPast, showOngoing, today],
  );
  const allTournaments = useMemo(
    () => (showOngoing ? activeNotPast : activeNotPast.filter((t) => !isTournamentStarted(t, today))),
    [activeNotPast, showOngoing, today],
  );

  // Country counts for the dropdown (based on current draft.openOnly so the user sees how many exist)
  const countriesForDropdown = useMemo(() => {
    const base = draft.openOnly ? allTournaments.filter((t) => t.eligibility.open_to_public === true) : allTournaments;
    return { items: countryCounts(base) };
  }, [allTournaments, draft.openOnly]);

  const availableCountryCodes = useMemo(() => countriesForDropdown.items.map((c) => c.code), [countriesForDropdown]);

  const filtered = useMemo(
    () => filterOtbTournaments(allTournaments, applied, favorites, today),
    [allTournaments, applied, favorites, today],
  );
  // "· N" counts for personal filters with the current profile (draft): what would match if checked
  const offerCounts = useMemo(
    () => personalOfferCounts(allTournaments, draft, favorites, today),
    [allTournaments, draft, favorites, today],
  );
  const stayRequirements = useMemo(() => freeAccommodationRequirements(allTournaments), [allTournaments]);
  const stayTerms = offerRulesText(stayRequirements, lang);
  const stayDeadHint = L(
    `Καμία δωρεάν διαμονή για το προφίλ σου με τα τρέχοντα φίλτρα.${stayTerms ? ` Οι προσφορές του καταλόγου ζητούν: ${stayTerms}.` : ''}`,
    `No free accommodation for your profile with the current filters.${stayTerms ? ` Catalogue offers require: ${stayTerms}.` : ''}`,
  );
  // with deals sorting or filter active, the card also shows early-bird deadlines more than 14 days away
  const offersMode = applied.sort === 'bestOffers' || applied.offersForMe;

  const hiddenClosedCount = useMemo(
    () => (applied.openOnly ? allTournaments.filter((t) => t.eligibility.open_to_public !== true).length : 0),
    [allTournaments, applied.openOnly],
  );

  // Auto-select the first tournament when applied results change
  const selected = useMemo(() => {
    if (!filtered.length) return null;
    return filtered.find((t) => t.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const hasPendingChanges = !filtersEqual(draft, applied);
  const draftAdvancedCount = countActiveAdvancedFilters(draft);
  // "Reset" keeps the profile (Elo, age, title, female); only what differs from it counts as a "filter"
  const defaultsKeepingProfile = (f: OtbFilters): OtbFilters => ({
    ...DEFAULT_OTB_FILTERS,
    myElo: f.myElo,
    myAge: f.myAge,
    myTitle: f.myTitle,
    isWoman: f.isWoman,
  });
  const hasAppliedCustomFilters = !filtersEqual(applied, defaultsKeepingProfile(applied));
  const appliedCountrySummary = summarizeCountrySelection(applied.countries, availableCountryCodes);

  const applyFilters = (next: OtbFilters) => {
    setDraft(next);
    setApplied(next);
    saveOtbProfile(next);
  };

  const commitSearch = (e?: FormEvent) => {
    e?.preventDefault();
    applyFilters({ ...draft });
    setFiltersOpen(false);
  };

  /** Change applied immediately (chips, ⭐), without losing pending draft edits. */
  const patchBoth = (patch: Partial<OtbFilters>) => {
    const next = { ...applied, ...patch };
    setApplied(next);
    setDraft((d) => ({ ...d, ...patch }));
    saveOtbProfile(next);
    if ('myElo' in patch) setEloText(patch.myElo !== null && patch.myElo !== undefined ? String(patch.myElo) : '');
    if ('myAge' in patch) setAgeText(patch.myAge !== null && patch.myAge !== undefined ? String(patch.myAge) : '');
    if ('maxFeeEur' in patch) setMaxFeeText(patch.maxFeeEur !== null && patch.maxFeeEur !== undefined ? String(patch.maxFeeEur) : '');
    if ('minPrizeEur' in patch) setMinPrizeText(patch.minPrizeEur !== null && patch.minPrizeEur !== undefined ? String(patch.minPrizeEur) : '');
  };

  const resetFilters = () => {
    applyFilters(defaultsKeepingProfile(applied));
    setShowOngoing(false);
    setEloText(applied.myElo !== null ? String(applied.myElo) : '');
    setAgeText(applied.myAge !== null ? String(applied.myAge) : '');
    setMaxFeeText('');
    setMinPrizeText('');
    setFiltersOpen(false);
  };

  const toggleFavorite = (id: string) => {
    const next = new Set(favorites);
    if (!next.delete(id)) next.add(id);
    setFavorites(next);
    saveOtbFavorites(next);
  };

  const openScoutPanel = () => {
    if (selected && scoutSectionRef.current) {
      scoutSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      setShowStandaloneScout((v) => !v);
    }
  };

  const normalizedBrochure = normalizeBrochureUrl(selected?.links.brochure_url);
  const normalizedSource = normalizeBrochureUrl(selected?.links.official_source_url);
  const primaryBrochureUrl = normalizedBrochure ?? normalizedSource ?? null;
  const secondarySourceUrl =
    normalizedBrochure && normalizedSource && normalizedBrochure !== normalizedSource
      ? normalizedSource
      : null;
  const translateUrl = selected ? buildTournamentTranslateUrl(selected, lang) : null;
  const participantsUrl = selected ? buildChessResultsParticipantsUrl(selected) : CHESS_RESULTS_URL;
  const hasDirectChessResults = Boolean(
    selected?.links.live_list_url && /chess-results\.com/i.test(selected.links.live_list_url),
  );
  const otherLiveListUrl =
    selected?.links.live_list_url && !hasDirectChessResults ? selected.links.live_list_url : null;
  const shortTc = selected ? formatTimeControlShort(selected.dates) : null;
  const selectedFee = selected ? myFeeView(myEntryFee(selected, applied), applied) : null;
  // with Elo: my sections that have their own prizes (so the Masters prize isn't confused with Open B)
  const selectedMatchedSections = useMemo(
    () => (selected ? new Set(matchingSectionsForUser(selected, applied)) : new Set<OtbSection>()),
    [selected, applied],
  );
  const hasAnySectionFilter =
    applied.myElo !== null ||
    applied.myAge !== null ||
    applied.maxFeeEur !== null ||
    applied.minPrizeEur !== null ||
    applied.ageGroup !== 'all' ||
    applied.fideOnly;
  const myPrizeSections =
    selected && hasAnySectionFilter && selected.sections.length >= 2
      ? selected.sections.filter(
          (s) =>
            selectedMatchedSections.has(s) &&
            (s.prize_total_amount !== null || s.prize_first_place_amount !== null || s.prize_total_eur !== null || s.prize_first_place_eur !== null),
        )
      : [];

  const selectedOffers = (() => {
    if (!selected) return null;
    const o = selected.offers;
    const entryTerms = offerRulesText(offerRulesFor(o, 'free_entry'), lang);
    const accommodationTerms = offerRulesText(offerRulesFor(o, 'free_accommodation'), lang);
    const discounts =
      [
        o.discount_categories.map(discountLabel).join(', ') || null,
        o.discount_min_elo !== null ? `Elo ≥ ${o.discount_min_elo}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || null;
    const any =
      entryTerms ||
      accommodationTerms ||
      discounts ||
      o.has_hotel_discounts_for_all === true ||
      o.has_accommodation_offers === true ||
      o.has_travel_stipend === true ||
      o.summary ||
      o.original_text;
    if (!any) return null;
    const free = freeEntryMatch(selected, applied);
    return {
      freeEntry: free && free.reason !== 'all' ? free : null,
      freeAccommodation: freeAccommodationMatch(selected, applied),
      entryTerms,
      accommodationTerms,
      discounts,
    };
  })();

  const selectedSpecialPrizes = (() => {
    if (!selected) return null;
    const p = selected.prizes_summary;
    const other = [
      p.has_youth_prizes === true ? L('νέοι', 'youth') : null,
      p.has_senior_prizes === true ? L('βετεράνοι', 'seniors') : null,
      p.has_elo_category_prizes === true ? L('κατηγορίες Elo', 'rating categories') : null,
    ]
      .filter(Boolean)
      .join(' · ');
    if (!hasWomenPrizes(selected) && !isWomenOnly(selected) && !other) return null;
    const cur = p.currency?.trim().toUpperCase() || null;
    const women = [
      p.women_first_prize_eur !== null || p.women_first_prize_amount !== null
        ? `${L('1ο', '1st')} ${fmtPrizeInline(p.women_first_prize_eur, p.women_first_prize_amount, cur)}`
        : null,
      p.women_prizes_total_eur !== null || p.women_prizes_total_amount !== null
        ? `${L('σύνολο', 'total')} ${fmtPrizeInline(p.women_prizes_total_eur, p.women_prizes_total_amount, cur)}`
        : null,
      p.women_itemized_amounts.length > 1
        ? `${L('κλίμακα', 'scale')}: ${p.women_itemized_amounts.map((n) => fmtNum(n)).join(' / ')} ${cur ?? ''}`.trim()
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return { women, other };
  })();

  const updatedLabel = fmtTimestamp(catalog?.generatedAt ?? catalog?.fetchedAt ?? null);

  return (
    <div className="otb-root">
      {/* Header: clean and spacious */}
      <div className="otb-topbar">
        <div className="otb-topbar-left">
          <div className="otb-heading">
            <Trophy size={18} className="otb-heading-icon" />
            <h1 data-guide="otb">{L('Τουρνουά OTB', 'OTB Tournaments')}</h1>
            {catalog && (
              <span className="otb-count-badge">
                {filtered.length} / {allTournaments.length}
              </span>
            )}
          </div>
          {catalog && (
            <div className="otb-source-meta">
              <span className={`otb-source-tag ${catalog.source}`}>
                {catalog.source === 'local'
                  ? L(`Τοπικό: ${catalog.sourceLabel}`, `Local: ${catalog.sourceLabel}`)
                  : catalog.stale
                    ? L('Offline cache', 'Offline cache')
                    : catalog.source === 'cache'
                      ? L('Cache καταλόγου', 'Cached index')
                      : L('Ενημερωμένος κατάλογος', 'Live index')}
              </span>
              {updatedLabel && (
                <span className="otb-updated">
                  {L('Ενημέρωση:', 'Updated:')} {updatedLabel}
                </span>
              )}
              {catalog.stale && catalog.error && (
                <span className="otb-warn-inline" title={catalog.error}>
                  {L('Εκτός σύνδεσης — αποθηκευμένα δεδομένα', 'Offline — cached data')}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="otb-topbar-actions">
          <input
            ref={localJsonInputRef}
            type="file"
            accept=".json,.gz,application/json,application/gzip"
            style={{ display: 'none' }}
            onChange={(e) => void handleLoadLocalJson(e.target.files?.[0])}
          />
          <button
            onClick={() => void fetchCatalog({ refresh: true, source: catalog?.source === 'local' ? 'auto' : 'remote' })}
            disabled={loading}
            title={L('Έλεγχος για ενημερώσεις καταλόγου', 'Check for catalog updates')}
          >
            <RefreshCw size={14} className={loading ? 'otb-spin' : ''} />
            {L('Ανανέωση', 'Refresh')}
          </button>
          <button
            onClick={openScoutPanel}
            className={showStandaloneScout && !selected ? 'otb-btn-active' : ''}
            title={L('Ανάλυση λίστας παικτών .xlsx από το Chess-Results', 'Scout a local Chess-Results .xlsx participant list')}
          >
            <FileSpreadsheet size={14} />
            {L('Λίστα .xlsx', 'Scout .xlsx')}
          </button>
          <button
            onClick={() => openOtbExternal(CHESS_RESULTS_URL)}
            title={L('Άνοιγμα του Chess-Results στον browser σου', 'Open Chess-Results in your browser')}
          >
            Chess-Results
            <ExternalLink size={12} />
          </button>
          <div className="otb-more-wrap" ref={moreMenuRef}>
            <button
              className={`otb-more-btn${moreOpen ? ' active' : ''}`}
              onClick={() => setMoreOpen((v) => !v)}
              title={L('Περισσότερες ενέργειες', 'More actions')}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
            >
              <MoreHorizontal size={16} />
            </button>
            {moreOpen && (
              <div className="otb-more-menu" role="menu">
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    localJsonInputRef.current?.click();
                  }}
                >
                  <FolderOpen size={14} />
                  {L('Φόρτωση τοπικού JSON…', 'Load local JSON…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    openOtbExternal(buildSuggestTournamentUrl());
                  }}
                >
                  <PlusCircle size={14} />
                  {L('Πρόταση τουρνουά (GitHub)', 'Suggest Tournament (GitHub)')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clean 1-line search bar with Country dropdown, collapsible Filters Panel & "Search" button */}
      <form className="otb-searchbar-wrap" onSubmit={commitSearch}>
        <div className="otb-searchbar">
          <OtbCountryPicker
            items={countriesForDropdown.items}
            selected={draft.countries}
            lang={lang}
            onChange={(countries) => setDraft((f) => ({ ...f, countries }))}
            onApply={(countries) => applyFilters({ ...draft, countries })}
          />

          <div className="otb-search-wrap">
            <Search size={15} />
            <input
              type="text"
              value={draft.query}
              onChange={(e) => setDraft((f) => ({ ...f, query: e.target.value }))}
              placeholder={L('Αναζήτηση τίτλου, πόλης, χώρου…', 'Search title, city, venue…')}
              aria-label={L('Αναζήτηση τουρνουά', 'Search tournaments')}
            />
            {draft.query && (
              <button
                type="button"
                className="otb-clear-x"
                onClick={() => setDraft((f) => ({ ...f, query: '' }))}
                aria-label={L('Καθαρισμός', 'Clear')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`otb-filters-btn${filtersOpen || draftAdvancedCount > 0 ? ' active' : ''}`}
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal size={14} />
            <span>{L('Φίλτρα', 'Filters')}</span>
            {draftAdvancedCount > 0 && <span className="otb-filters-count">{draftAdvancedCount}</span>}
            {filtersOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          <button
            type="button"
            className={`otb-fav-filter${applied.favoritesOnly ? ' active' : ''}`}
            onClick={() => patchBoth({ favoritesOnly: !applied.favoritesOnly })}
            aria-pressed={applied.favoritesOnly}
            title={L('Μόνο αγαπημένα', 'Favourites only')}
          >
            <Star size={14} fill={applied.favoritesOnly ? 'currentColor' : 'none'} />
            <span>{favorites.size}</span>
          </button>

          <button
            type="submit"
            className={`otb-search-submit primary${hasPendingChanges ? ' pending' : ''}`}
          >
            <Search size={14} />
            <span>{L('Αναζήτηση', 'Search')}</span>
            {hasPendingChanges && <span className="otb-pending-dot" aria-hidden="true" />}
          </button>
        </div>

        {/* Spacious collapsible Filters Panel */}
        {filtersOpen && (
          <div className="otb-filter-panel">
            <div className="otb-profile-row">
              <div className="otb-profile-title">
                <strong>{L('Το προφίλ μου', 'My profile')}</strong>
                <span>{L('Μένει μόνο σε αυτόν τον υπολογιστή', 'Stays on this computer only')}</span>
              </div>
              <label className="otb-field">
                <span>{L('Το Elo μου', 'My Elo')}</span>
                <input
                  type="number"
                  min={0}
                  max={3000}
                  step={50}
                  inputMode="numeric"
                  value={eloText}
                  onChange={(e) => {
                    setEloText(e.target.value);
                    setDraft((f) => ({ ...f, myElo: parseOptionalNum(e.target.value) }));
                  }}
                  placeholder={L('π.χ. 1950', 'e.g. 1950')}
                />
              </label>
              <label className="otb-field otb-field-compact">
                <span>{L('Ηλικία', 'My age')}</span>
                <input
                  type="number"
                  min={4}
                  max={120}
                  step={1}
                  inputMode="numeric"
                  value={ageText}
                  onChange={(e) => {
                    setAgeText(e.target.value);
                    setDraft((f) => ({ ...f, myAge: parseOptionalAge(e.target.value) }));
                  }}
                  placeholder={L('π.χ. 28', 'e.g. 28')}
                />
              </label>
              <label className="otb-field">
                <span>{L('Τίτλος', 'Title')}</span>
                <select
                  value={draft.myTitle ?? ''}
                  onChange={(e) => {
                    const myTitle = parseOtbTitle(e.target.value);
                    // a W-title implies a female player
                    setDraft((f) => ({ ...f, myTitle, isWoman: f.isWoman || Boolean(myTitle?.startsWith('W')) }));
                  }}
                >
                  <option value="">{L('Κανένας', 'None')}</option>
                  {OTB_TITLES.map((ti) => (
                    <option key={ti} value={ti}>
                      {ti}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`otb-toggle-chip${draft.isWoman ? ' on' : ''}`}>
                <input
                  type="checkbox"
                  checked={draft.isWoman}
                  onChange={(e) => setDraft((f) => ({ ...f, isWoman: e.target.checked }))}
                />
                <span>{L('Γυναίκα παίκτρια', 'Woman player')}</span>
              </label>
            </div>

            <div className="otb-filter-grid">
              <label className="otb-field">
                <span>{L('Ρυθμός χρόνου', 'Time control')}</span>
                <select
                  value={draft.timeControl}
                  onChange={(e) =>
                    setDraft((f) => ({ ...f, timeControl: e.target.value as OtbFilters['timeControl'] }))
                  }
                >
                  <option value="all">{L('Όλοι οι ρυθμοί', 'All time controls')}</option>
                  <option value="classical">{L('Κλασικό', 'Classical')}</option>
                  <option value="rapid">Rapid</option>
                  <option value="blitz">Blitz</option>
                  <option value="mixed">{L('Μικτό (Rapid & Blitz κ.ά.)', 'Mixed')}</option>
                </select>
              </label>

              <label className="otb-field">
                <span>{L('Ταξινόμηση', 'Sort by')}</span>
                <select
                  value={draft.sort}
                  onChange={(e) => setDraft((f) => ({ ...f, sort: e.target.value as OtbSort }))}
                >
                  {(['soonest', 'prizes', 'firstPrize', 'womenPrizes', 'fee', 'bestOffers'] as const).map((s) => (
                    <option key={s} value={s}>
                      {sortLabel(s, hasPersonalFeeContext(draft))}
                    </option>
                  ))}
                </select>
              </label>

              <label className="otb-field">
                <span>{L('Μέγιστο παράβολο (€)', 'Max entry fee (€)')}</span>
                <input
                  type="number"
                  min={0}
                  step={10}
                  inputMode="numeric"
                  value={maxFeeText}
                  onChange={(e) => {
                    setMaxFeeText(e.target.value);
                    setDraft((f) => ({ ...f, maxFeeEur: parseOptionalNum(e.target.value) }));
                  }}
                  placeholder={L('π.χ. 50', 'e.g. 50')}
                />
              </label>

              <label className="otb-field">
                <span>{L('Ελάχιστα έπαθλα (€)', 'Min prize pool (€)')}</span>
                <input
                  type="number"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  value={minPrizeText}
                  onChange={(e) => {
                    setMinPrizeText(e.target.value);
                    setDraft((f) => ({ ...f, minPrizeEur: parseOptionalNum(e.target.value) }));
                  }}
                  placeholder={L('π.χ. 1000', 'e.g. 1000')}
                />
              </label>

              <label className="otb-field">
                <span>{L('Ηλικιακή κατηγορία', 'Age group')}</span>
                <select
                  value={draft.ageGroup}
                  onChange={(e) => setDraft((f) => ({ ...f, ageGroup: e.target.value as OtbAgeGroup }))}
                >
                  <option value="all">{L('Όλες οι ηλικίες', 'All ages')}</option>
                  <option value="adult">{L('Ενήλικες / Ανοιχτό (όχι U18 / 50+)', 'Adults / Open (no youth/senior-only)')}</option>
                  <option value="u12">{L('Κάτω των 12 (U12)', 'Under 12 (U12)')}</option>
                  <option value="u16">{L('Κάτω των 16 (U16)', 'Under 16 (U16)')}</option>
                  <option value="u18">{L('Κάτω των 18 (U18)', 'Under 18 (U18)')}</option>
                  <option value="u20">{L('Νέοι / U20', 'Juniors / U20')}</option>
                  <option value="s50">{L('Βετεράνοι 50+', 'Seniors 50+')}</option>
                  <option value="s65">{L('Βετεράνοι 65+', 'Seniors 65+')}</option>
                </select>
              </label>

              <div className="otb-field otb-field-dates">
                <span>{L('Χρονική περίοδος (Από – Έως)', 'Date range (From – To)')}</span>
                <div className="otb-date-range">
                  <input
                    type="date"
                    value={draft.dateFrom}
                    onChange={(e) => setDraft((f) => ({ ...f, dateFrom: e.target.value }))}
                    aria-label={L('Από ημερομηνία', 'From date')}
                  />
                  <span className="otb-date-sep">–</span>
                  <input
                    type="date"
                    value={draft.dateTo}
                    onChange={(e) => setDraft((f) => ({ ...f, dateTo: e.target.value }))}
                    aria-label={L('Έως ημερομηνία', 'To date')}
                  />
                </div>
              </div>

              <div className="otb-field otb-field-checks">
                <span>{L('Επιλεξιμότητα & Αξιολόγηση', 'Eligibility & Rating')}</span>
                <div className="otb-checks-row">
                  <label className={`otb-toggle-chip${draft.openOnly ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={draft.openOnly}
                      onChange={(e) => setDraft((f) => ({ ...f, openOnly: e.target.checked }))}
                    />
                    <span>{L('Μόνο Ανοιχτά (Open)', 'Open Only')}</span>
                  </label>
                  <label className={`otb-toggle-chip${draft.fideOnly ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={draft.fideOnly}
                      onChange={(e) => setDraft((f) => ({ ...f, fideOnly: e.target.checked }))}
                    />
                    <span>{L('Μόνο FIDE', 'FIDE Rated')}</span>
                  </label>
                </div>
              </div>

              <div className="otb-field otb-field-checks otb-field-wide">
                <span>{L('Προσφορές & έπαθλα', 'Offers & prizes')}</span>
                <div className="otb-checks-row">
                  {OFFER_FILTER_KEYS.map((key) => {
                    const count = (offerCounts as Partial<Record<string, number>>)[key] ?? null;
                    // disabled when it matches nothing, but never auto-unchecked (Elo changes on every keystroke: 2 → 24 → 2450)
                    const dead = key === 'freeAccommodationForMe' && count === 0 && !draft[key];
                    return (
                      <label
                        key={key}
                        className={`otb-toggle-chip${draft[key] ? ' on' : ''}${dead ? ' disabled' : ''}`}
                        title={dead ? stayDeadHint : offerFilterHint(key)}
                      >
                        <input
                          type="checkbox"
                          checked={draft[key]}
                          disabled={dead}
                          onChange={(e) => setDraft((f) => ({ ...f, [key]: e.target.checked }))}
                        />
                        <span>{offerFilterLabel(key)}</span>
                        {count !== null && <span className="otb-chip-count">· {count}</span>}
                      </label>
                    );
                  })}
                </div>
                {(draft.freeForMe || draft.freeAccommodationForMe || draft.offersForMe) && draft.myElo === null && !draft.myTitle && !draft.isWoman && (
                  <small className="otb-field-hint">
                    {L(
                      'Συμπλήρωσε Elo ή τίτλο στο προφίλ σου· χωρίς αυτά βρίσκονται μόνο όσα είναι δωρεάν για όλους.',
                      'Add your Elo or title to the profile; without them only free-for-everyone offers match.',
                    )}
                  </small>
                )}
              </div>
            </div>

            <div className="otb-filter-panel-foot">
              <button type="button" className="otb-btn-ghost" onClick={resetFilters}>
                <RotateCcw size={13} />
                {L('Επαναφορά φίλτρων', 'Reset filters')}
              </button>
              <div className="otb-filter-panel-foot-right">
                <button type="button" onClick={() => setFiltersOpen(false)}>
                  {L('Κλείσιμο', 'Close')}
                </button>
                <button type="submit" className="primary otb-search-submit">
                  <Search size={14} />
                  {L('Εφαρμογή & Αναζήτηση', 'Apply & Search')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Summary bar of active filters (only when something is active or closed/ongoing events are hidden) */}
        {(hasAppliedCustomFilters || showOngoing || hiddenClosedCount > 0 || hiddenOngoingCount > 0) && (
          <div className="otb-active-bar">
            {appliedCountrySummary.continents.map((c) => (
              <button
                key={c}
                type="button"
                className="otb-chip"
                onClick={() => patchBoth({ countries: applied.countries.filter((code) => countryContinent(code) !== c) })}
              >
                <Globe size={11} />
                {continentLabel(c)} <X size={11} />
              </button>
            ))}
            {appliedCountrySummary.countries.map((code) => (
              <button
                key={code}
                type="button"
                className="otb-chip"
                onClick={() => patchBoth({ countries: applied.countries.filter((x) => x !== code) })}
              >
                {countryDisplayName(code, lang)} ({code}) <X size={11} />
              </button>
            ))}
            {applied.query && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ query: '' })}>
                “{applied.query}” <X size={11} />
              </button>
            )}
            {!applied.openOnly && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ openOnly: true })}>
                {L('Και κλειστά/εθνικά', 'Including closed')} <X size={11} />
              </button>
            )}
            {showOngoing && (
              <button type="button" className="otb-chip" onClick={() => setShowOngoing(false)}>
                {L('Και σε εξέλιξη', 'Including ongoing')} <X size={11} />
              </button>
            )}
            {applied.fideOnly && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ fideOnly: false })}>
                FIDE ✓ <X size={11} />
              </button>
            )}
            {applied.timeControl !== 'all' && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ timeControl: 'all' })}>
                {tcLabel(applied.timeControl)} <X size={11} />
              </button>
            )}
            {applied.myElo !== null && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ myElo: null })}>
                Elo {applied.myElo} <X size={11} />
              </button>
            )}
            {applied.myAge !== null && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ myAge: null })}>
                {L(`Ηλικία ${applied.myAge}`, `Age ${applied.myAge}`)} <X size={11} />
              </button>
            )}
            {applied.maxFeeEur !== null && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ maxFeeEur: null })}>
                {L(`Έως €${applied.maxFeeEur}`, `Max €${applied.maxFeeEur}`)} <X size={11} />
              </button>
            )}
            {applied.minPrizeEur !== null && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ minPrizeEur: null })}>
                {L(`Έπαθλα ≥ €${applied.minPrizeEur}`, `Prize ≥ €${applied.minPrizeEur}`)} <X size={11} />
              </button>
            )}
            {applied.ageGroup !== 'all' && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ ageGroup: 'all' })}>
                {ageGroupLabel(applied.ageGroup)} <X size={11} />
              </button>
            )}
            {(applied.dateFrom || applied.dateTo) && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ dateFrom: '', dateTo: '' })}>
                {fmtDateRange(applied.dateFrom || null, applied.dateTo || null)} <X size={11} />
              </button>
            )}
            {OFFER_FILTER_KEYS.filter((key) => applied[key]).map((key) => (
              <button key={key} type="button" className="otb-chip" onClick={() => patchBoth({ [key]: false })}>
                {offerFilterLabel(key)} <X size={11} />
              </button>
            ))}
            {applied.favoritesOnly && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ favoritesOnly: false })}>
                <Star size={11} fill="currentColor" />
                {L('Μόνο αγαπημένα', 'Favourites only')} <X size={11} />
              </button>
            )}
            {applied.sort !== 'soonest' && (
              <button type="button" className="otb-chip" onClick={() => patchBoth({ sort: 'soonest' })}>
                {sortLabel(applied.sort, hasPersonalFeeContext(applied))} <X size={11} />
              </button>
            )}
            {hasAppliedCustomFilters && (
              <button type="button" className="otb-reset-link" onClick={resetFilters}>
                {L('Καθαρισμός όλων', 'Clear all')}
              </button>
            )}
            {hiddenOngoingCount > 0 && (
              <button
                type="button"
                className="otb-closed-hint"
                onClick={() => setShowOngoing(true)}
                title={L('Τουρνουά που έχουν ήδη ξεκινήσει (κλικ για εμφάνιση)', 'Tournaments that have already started (click to show)')}
              >
                {L(
                  `+${hiddenOngoingCount} σε εξέλιξη κρυμμένα`,
                  `+${hiddenOngoingCount} ongoing hidden`,
                )}
              </button>
            )}
            {hiddenClosedCount > 0 && (
              <button
                type="button"
                className="otb-closed-hint"
                onClick={() => patchBoth({ openOnly: false })}
              >
                {L(
                  `+${hiddenClosedCount} κλειστά/εθνικά κρυμμένα`,
                  `+${hiddenClosedCount} closed/restricted hidden`,
                )}
              </button>
            )}
          </div>
        )}
      </form>

      <div className="otb-disclaimer" role="note">
        <AlertTriangle size={16} aria-hidden="true" />
        <span>
          <strong>{L('Σημαντική σημείωση:', 'Important notice:')}</strong>{' '}
          {L(
            'Τα στοιχεία των τουρνουά εξάγονται αυτόματα και ενδέχεται να περιέχουν λάθη ή παλιές πληροφορίες. Επιβεβαιώνετε πάντα ημερομηνίες, παράβολα, έπαθλα και όρους στην επίσημη προκήρυξη πριν από εγγραφή ή κράτηση.',
            'Tournament data is extracted automatically and may contain mistakes or outdated details. Always verify dates, entry fees, prizes, and conditions in the official brochure before registering or booking travel.',
          )}
        </span>
      </div>

      {/* Standalone .xlsx Scout when opened without a selected tournament */}
      {showStandaloneScout && !selected && (
        <div className="otb-standalone-scout">
          <OtbXlsxScout result={scoutResult} onResult={setScoutResult} onOpenExternal={openOtbExternal} />
        </div>
      )}

      {/* Main Master-Detail Layout */}
      {loading && !catalog ? (
        <div className="otb-empty">
          <RefreshCw size={22} className="otb-spin" />
          <p>{L('Φόρτωση καταλόγου τουρνουά OTB…', 'Loading OTB tournaments catalog…')}</p>
        </div>
      ) : allTournaments.length === 0 ? (
        <div className="otb-empty">
          <Trophy size={28} />
          <h3>{L('Δεν φορτώθηκε κατάλογος τουρνουά', 'No tournament catalog loaded')}</h3>
          <p>
            {catalog?.error
              ? L(
                  `Δεν ήταν δυνατή η λήψη του απομακρυσμένου καταλόγου (${catalog.error}). Μπορείς να φορτώσεις ένα τοπικό tournaments.json για άμεση δοκιμή.`,
                  `Could not reach the remote catalog (${catalog.error}). You can load a local tournaments.json file right away.`,
                )
              : L(
                  'Ο κατάλογος είναι κενός. Δοκίμασε ανανέωση ή φόρτωσε ένα τοπικό αρχείο tournaments.json.',
                  'The catalog is empty. Try refreshing or load a local tournaments.json file.',
                )}
          </p>
          <div className="otb-empty-actions">
            <button className="primary" onClick={() => localJsonInputRef.current?.click()}>
              <FolderOpen size={14} />
              {L('Φόρτωση τοπικού JSON', 'Load local JSON')}
            </button>
            <button onClick={() => void fetchCatalog({ refresh: true, source: 'remote' })}>
              <RefreshCw size={14} />
              {L('Δοκιμή ξανά', 'Retry')}
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="otb-empty">
          <Search size={26} />
          <h3>{L('Κανένα τουρνουά με αυτά τα φίλτρα', 'No tournaments match these filters')}</h3>
          <p>
            {applied.favoritesOnly && favorites.size === 0
              ? L(
                  'Δεν έχεις ακόμη αγαπημένα. Πάτησε το ☆ σε ένα τουρνουά για να το κρατήσεις εδώ.',
                  'No favourites yet. Click ☆ on a tournament to keep it here.',
                )
              : hiddenClosedCount > 0
              ? L(
                  `Υπάρχουν ${hiddenClosedCount} κλειστά/εθνικά τουρνουά κρυμμένα από το «Μόνο Ανοιχτά».`,
                  `There are ${hiddenClosedCount} closed/restricted events hidden by “Open Only”.`,
                )
              : L('Δοκίμασε να χαλαρώσεις κάποιο φίλτρο ή να καθαρίσεις την αναζήτηση.', 'Try relaxing a filter or clearing the search box.')}
          </p>
          <div className="otb-empty-actions">
            {hiddenOngoingCount > 0 && (
              <button
                type="button"
                className="otb-closed-hint"
                onClick={() => setShowOngoing(true)}
                title={L('Τουρνουά που έχουν ήδη ξεκινήσει (κλικ για εμφάνιση)', 'Tournaments that have already started (click to show)')}
              >
                {L(
                  `+${hiddenOngoingCount} σε εξέλιξη κρυμμένα`,
                  `+${hiddenOngoingCount} ongoing hidden`,
                )}
              </button>
            )}
            {hiddenClosedCount > 0 && (
              <button className="primary" onClick={() => patchBoth({ openOnly: false })}>
                {L('Εμφάνιση και κλειστών', 'Show closed events too')}
              </button>
            )}
            <button onClick={resetFilters}>
              <RotateCcw size={14} />
              {L('Επαναφορά φίλτρων', 'Reset filters')}
            </button>
          </div>
        </div>
      ) : (
        <div className="otb-split">
          {/* Left column: Tournament cards list */}
          <div className="otb-list" role="listbox" aria-label={L('Λίστα τουρνουά', 'Tournament list')}>
            {filtered.map((t) => {
              const isSelected = selected?.id === t.id;
              const prize = myCardPrizeSummary(t, applied);
              const fee = myFeeView(myEntryFee(t, applied), applied);
              const freeStay = freeAccommodationMatch(t, applied);
              const isOpen = t.eligibility.open_to_public === true;
              const isClosed = t.eligibility.open_to_public === false;
              const restr = restrictionSummary(t);
              const countryLabel = t.location.country_code
                ? `${countryDisplayName(t.location.country_code, lang)}`
                : null;
              const cityLine = [t.location.city, t.location.venue].filter(Boolean).join(' · ');
              const cardTc = formatTimeControlShort(t.dates);
              const freeEntry = freeEntryMatch(t, applied);
              const deadlines = upcomingDeadlines(t, today);
              const womenPrize = t.prizes_summary.women_first_prize_eur ?? t.prizes_summary.women_prizes_total_eur;
              const isFav = favorites.has(t.id);
              const isOngoing = isTournamentOngoing(t, today);
              const hotelTip = t.accommodation_summary?.trim() || null;
              const hasHotelInfo = t.offers.has_accommodation_offers === true || Boolean(hotelTip);

              return (
                <div
                  key={t.id}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={0}
                  className={`otb-card${isSelected ? ' selected' : ''}`}
                  onClick={() => setSelectedId(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(t.id);
                    }
                  }}
                >
                  <button
                    type="button"
                    className={`otb-star${isFav ? ' on' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(t.id);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    aria-pressed={isFav}
                    title={isFav ? L('Αφαίρεση από τα αγαπημένα', 'Remove from favourites') : L('Προσθήκη στα αγαπημένα', 'Add to favourites')}
                  >
                    <Star size={15} fill={isFav ? 'currentColor' : 'none'} />
                  </button>
                  <div className="otb-card-badges">
                    {countryLabel && (
                      <span className="otb-badge otb-badge-country" title={t.location.country_code ?? undefined}>
                        {countryLabel}
                      </span>
                    )}
                    {isOngoing && (
                      <span className="otb-badge otb-badge-live">
                        <span className="otb-live-dot" aria-hidden="true" />
                        {L('Σε εξέλιξη', 'Ongoing')}
                      </span>
                    )}
                    {isOpen ? (
                      <span className="otb-badge otb-badge-open">OPEN</span>
                    ) : isClosed ? (
                      <span className="otb-badge otb-badge-closed">
                        <Lock size={10} />
                        {L('ΚΛΕΙΣΤΟ', 'CLOSED')}
                      </span>
                    ) : null}
                    {t.dates.time_control_category !== 'unknown' && (
                      <span className="otb-badge otb-badge-tc">{tcLabel(t.dates.time_control_category)}</span>
                    )}
                    {t.rating.fide_rated === true && <span className="otb-badge otb-badge-fide">FIDE✓</span>}
                    {t.rating.norms_possible === true && (
                      <span className="otb-badge otb-badge-norms">{L('Νόρμες✓', 'Norms✓')}</span>
                    )}
                    {freeEntry && freeEntry.reason !== 'all' && (
                      <span
                        className={`otb-badge ${freeEntry.limited ? 'otb-badge-limited' : 'otb-badge-free'}`}
                        title={freeMatchTitle(freeEntry, applied)}
                      >
                        <Gift size={10} />
                        {freeEntry.limited
                          ? L('Πιθανή δωρεάν συμμετοχή (περιορισμένες θέσεις)', 'Free entry (limited spots)')
                          : L('Δωρεάν για εσένα', 'Free for you')}
                        {freeEntry.limited && freeEntry.note && <span className="otb-badge-note">· {freeEntry.note}</span>}
                      </span>
                    )}
                    {/* when "For you" accommodation applies (freeStay or discount for all), it is shown clearly at the bottom of the card; only the neutral badge remains here for general hotel info */}
                    {!freeStay && t.offers.has_hotel_discounts_for_all !== true && hasHotelInfo && (
                      <span
                        className="otb-badge otb-badge-hotel"
                        title={hotelTip ?? L('Πληροφορίες / παροχές διαμονής στην προκήρυξη', 'Accommodation details in brochure')}
                      >
                        <BedDouble size={10} />
                        {L('Διαμονή', 'Hotel info')}
                      </span>
                    )}
                    {t.offers.has_travel_stipend === true && (
                      <span
                        className="otb-badge otb-badge-offer"
                        title={L('Κάλυψη ή επιδότηση ταξιδιωτικών εξόδων', 'Travel expenses covered or subsidised')}
                      >
                        <Plane size={10} />
                        {L('Ταξιδιωτικά', 'Travel stipend')}
                      </span>
                    )}
                    {t.prizes_summary.has_elo_category_prizes === true && (
                      <span
                        className="otb-badge otb-badge-elo"
                        title={L('Έπαθλα κατηγοριών Elo', 'Rating category prizes')}
                      >
                        {L('Κατ. Elo', 'Rating prizes')}
                      </span>
                    )}
                    {hasWomenPrizes(t) && (
                      <span
                        className="otb-badge otb-badge-women"
                        title={[
                          L('Γυναικεία έπαθλα', "Women's prizes"),
                          t.prizes_summary.women_first_prize_eur !== null
                            ? `${L('1ο', '1st')} ${fmtEur(t.prizes_summary.women_first_prize_eur)}`
                            : null,
                          t.prizes_summary.women_prizes_total_eur !== null
                            ? `${L('σύνολο', 'total')} ${fmtEur(t.prizes_summary.women_prizes_total_eur)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        ♀{womenPrize !== null ? ` ${fmtEur(womenPrize)}` : ''}
                      </span>
                    )}
                    {deadlines.earlyBirdDays !== null &&
                    (deadlines.registrationDays === null || deadlines.earlyBirdDays < deadlines.registrationDays) ? (
                      <span className="otb-badge otb-badge-deadline" title={L('Λήξη έγκαιρης (φθηνότερης) εγγραφής', 'Early-bird (cheaper) registration ends')}>
                        <Clock size={10} />
                        Early-bird {daysLeftText(deadlines.earlyBirdDays)}
                      </span>
                    ) : (
                      deadlines.registrationDays !== null && (
                        <span className="otb-badge otb-badge-deadline">
                          <Clock size={10} />
                          {L('Η εγγραφή λήγει', 'Registration closes')} {daysLeftText(deadlines.registrationDays)}
                        </span>
                      )
                    )}
                    {offersMode && deadlines.earlyBirdDays === null && earlyBirdActive(t, today) && (
                      <span className="otb-badge otb-badge-deadline" title={L('Φθηνότερη έγκαιρη εγγραφή', 'Cheaper early registration')}>
                        <Clock size={10} />
                        {L('Early-bird έως', 'Early-bird until')} {fmtDateRange(t.entry_fee_summary.early_bird_deadline, null)}
                      </span>
                    )}
                    {t.verification.status === 'needs_review' && (
                      <span
                        className="otb-badge otb-badge-review"
                        title={L(
                          'Ο αυτόματος έλεγχος δεν επιβεβαίωσε όλα τα στοιχεία — δες την επίσημη προκήρυξη.',
                          'The automatic check could not confirm every detail — see the official brochure.',
                        )}
                      >
                        <AlertTriangle size={10} />
                        {L('Προς έλεγχο', 'Unverified')}
                      </span>
                    )}
                  </div>

                  <div className="otb-card-title">{t.title}</div>
                  {t.title_en && t.title_en !== t.title && <div className="otb-card-subtitle">{t.title_en}</div>}

                  {restr && <div className="otb-card-restr">{restr}</div>}

                  <div className="otb-card-meta">
                    <span>
                      <Calendar size={12} />
                      {fmtDateRange(t.dates.start_date, t.dates.end_date)}
                      {t.dates.rounds ? ` · ${t.dates.rounds}R` : ''}
                      {cardTc ? ` · ${cardTc}` : ''}
                    </span>
                    {cityLine && (
                      <span className="otb-truncate">
                        <MapPin size={12} />
                        {cityLine}
                      </span>
                    )}
                  </div>

                  <div className="otb-card-foot">
                    {isSkeletalTournament(t) ? (
                      <span className="otb-card-pending">
                        <FileText size={11} />
                        {L('Αναμένεται προκήρυξη', 'Brochure pending')}
                      </span>
                    ) : (
                      <span className={`otb-card-fee${fee.tone ? ` ${fee.tone}` : ''}`} title={fee.title}>
                        {fee.label && `${fee.label} `}
                        <strong>{fee.value}</strong>
                        {fee.discount && (
                          <small className="otb-fee-discount" title={fee.discount}>
                            {L('(−έκπτωση)', '(−discount)')}
                          </small>
                        )}
                      </span>
                    )}
                    {prize && (
                      prize.totalEur !== null ? (
                        <span
                          className="otb-card-prize"
                          title={[
                            prize.isSectionScoped
                              ? L('Έπαθλα του ομίλου που σου ταιριάζει:', 'Prizes of your matching section:')
                              : L('Συνολικά έπαθλα:', 'Total prizes:'),
                            fmtEur(prize.totalEur),
                            prize.firstEur !== null ? `· ${L('1ο', '1st')} ${fmtEur(prize.firstEur)}` : null,
                            prize.isSectionScoped && prize.overallTotalEur !== null && prize.overallTotalEur > prize.totalEur
                              ? L(`(όλοι οι όμιλοι: ${fmtEur(prize.overallTotalEur)})`, `(all sections: ${fmtEur(prize.overallTotalEur)})`)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          <Trophy size={12} />
                          <strong>{fmtEur(prize.totalEur)}</strong>
                          {prize.firstEur !== null && (
                            <span className="otb-card-prize-first">
                              · {L('1ο', '1st')} {fmtEur(prize.firstEur)}
                            </span>
                          )}
                        </span>
                      ) : prize.firstEur !== null ? (
                        <span
                          className="otb-card-prize"
                          title={[
                            prize.isSectionScoped
                              ? L(`1ο έπαθλο του ομίλου σου ${fmtEur(prize.firstEur)}`, `1st prize of your section ${fmtEur(prize.firstEur)}`)
                              : L(`1ο έπαθλο ${fmtEur(prize.firstEur)}`, `1st prize ${fmtEur(prize.firstEur)}`),
                            prize.isSectionScoped && prize.overallTotalEur !== null
                              ? L(`(όλοι οι όμιλοι: ${fmtEur(prize.overallTotalEur)})`, `(all sections: ${fmtEur(prize.overallTotalEur)})`)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          <Trophy size={12} />
                          <strong>
                            {L('1ο', '1st')} {fmtEur(prize.firstEur)}
                          </strong>
                        </span>
                      ) : (
                        <span className="otb-card-prize non-cash" title={prize.nonCash ?? undefined}>
                          <Award size={12} />
                          <span>{L('Κύπελλα/Δώρα', 'Trophies/Prizes')}</span>
                        </span>
                      )
                    )}
                  </div>

                  {(freeStay || t.offers.has_hotel_discounts_for_all === true) && (
                    <div
                      className={`otb-card-stay ${freeStay ? (freeStay.limited ? 'limited' : 'free') : 'offer'}`}
                      title={
                        freeStay
                          ? [freeMatchTitle(freeStay, applied), hotelTip].filter(Boolean).join(' — ')
                          : (hotelTip ?? L('Ειδικές τιμές ξενοδοχείου για όλους τους συμμετέχοντες', 'Special hotel rates for all participants'))
                      }
                    >
                      <BedDouble size={12} />
                      <span>
                        {freeStay ? (
                          <>
                            {L('Για εσένα:', 'For you:')}{' '}
                            <strong>
                              {freeStay.limited
                                ? L('Πιθανή δωρεάν διαμονή', 'Free stay (limited)')
                                : L('Δωρεάν διαμονή', 'Free stay')}
                            </strong>
                            {freeStay.limited && freeStay.note && (
                              <span className="otb-stay-note"> · {freeStay.note}</span>
                            )}
                          </>
                        ) : (
                          <>
                            {L('Για εσένα:', 'For you:')}{' '}
                            <strong>{L('Έκπτωση ξενοδοχείου (για όλους)', 'Hotel discount (all players)')}</strong>
                          </>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right column: Detailed view of selected tournament */}
          {selected && (
            <div className="otb-detail">
              <div className="otb-detail-head">
                <div className="otb-detail-badges">
                  {selected.location.country_code && (
                    <span className="otb-badge otb-badge-country">
                      {countryDisplayName(selected.location.country_code, lang)} ({selected.location.country_code})
                    </span>
                  )}
                  {isTournamentOngoing(selected, today) && (
                    <span className="otb-badge otb-badge-live">
                      <span className="otb-live-dot" aria-hidden="true" />
                      {L('Σε εξέλιξη', 'Ongoing')}
                    </span>
                  )}
                  {selected.eligibility.open_to_public === true ? (
                    <span className="otb-badge otb-badge-open">
                      <CheckCircle2 size={11} />
                      {L('Ανοιχτό στο κοινό (OPEN)', 'Open to Public')}
                    </span>
                  ) : selected.eligibility.open_to_public === false ? (
                    <span className="otb-badge otb-badge-closed">
                      <Lock size={11} />
                      {L('Κλειστό / Με περιορισμούς', 'Closed / Restricted')}
                    </span>
                  ) : null}
                  {selected.dates.time_control_category !== 'unknown' && (
                    <span className="otb-badge otb-badge-tc">{tcLabel(selected.dates.time_control_category)}</span>
                  )}
                  {selected.rating.fide_rated === true && <span className="otb-badge otb-badge-fide">FIDE Rated ✓</span>}
                  {selected.rating.norms_possible === true && (
                    <span className="otb-badge otb-badge-norms">
                      <Award size={11} />
                      {L('Δυνατότητα Νορμών', 'Norms Possible')}
                    </span>
                  )}
                </div>

                <div className="otb-detail-titlerow">
                  <div>
                    <h2>{selected.title}</h2>
                    {selected.title_en && selected.title_en !== selected.title && (
                      <div className="otb-detail-subtitle">{selected.title_en}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`otb-star otb-star-lg${favorites.has(selected.id) ? ' on' : ''}`}
                    onClick={() => toggleFavorite(selected.id)}
                    aria-pressed={favorites.has(selected.id)}
                    title={
                      favorites.has(selected.id)
                        ? L('Αφαίρεση από τα αγαπημένα', 'Remove from favourites')
                        : L('Προσθήκη στα αγαπημένα', 'Add to favourites')
                    }
                  >
                    <Star size={18} fill={favorites.has(selected.id) ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <div className="otb-detail-facts">
                  <div className="otb-fact">
                    <Calendar size={14} />
                    <div>
                      <strong>{fmtDateRange(selected.dates.start_date, selected.dates.end_date)}</strong>
                      <span>
                        {[
                          selected.dates.rounds ? L(`${selected.dates.rounds} γύροι`, `${selected.dates.rounds} rounds`) : null,
                          selected.dates.max_rounds_per_day
                            ? L(`έως ${selected.dates.max_rounds_per_day}/ημέρα`, `max ${selected.dates.max_rounds_per_day}/day`)
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || L('Πρόγραμμα στην προκήρυξη', 'See brochure for schedule')}
                      </span>
                    </div>
                  </div>

                  {(selected.location.city || selected.location.venue) && (
                    <div className="otb-fact">
                      <MapPin size={14} />
                      <div>
                        <strong>
                          {[
                            selected.location.city,
                            selected.location.country_code ? countryDisplayName(selected.location.country_code, lang) : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </strong>
                        <span>{selected.location.venue || L('Χώρος αγώνων στην προκήρυξη', 'Venue in brochure')}</span>
                      </div>
                    </div>
                  )}

                  {shortTc && (
                    <div className="otb-fact">
                      <Clock size={14} />
                      <div>
                        <strong>{L('Ρυθμός χρόνου', 'Time control')}</strong>
                        <span>{shortTc}</span>
                      </div>
                    </div>
                  )}

                  {selectedFee && selectedFee.value !== '—' && (
                    <div className="otb-fact">
                      <Ticket size={14} />
                      <div>
                        <strong className={selectedFee.tone ? `otb-fee-${selectedFee.tone}` : undefined}>
                          {selectedFee.label ? `${selectedFee.label} ${selectedFee.value}` : selectedFee.value}
                        </strong>
                        {(selectedFee.title || selectedFee.discount) && (
                          <span>{[selectedFee.title, selectedFee.discount].filter(Boolean).join(' · ')}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {(selected.eligibility.registration_deadline || selected.eligibility.max_participants !== null) && (
                    <div className="otb-fact">
                      <Users size={14} />
                      <div>
                        <strong>
                          {selected.eligibility.registration_deadline
                            ? L(`Δηλώσεις έως ${fmtDateRange(selected.eligibility.registration_deadline, null)}`, `Register by ${fmtDateRange(selected.eligibility.registration_deadline, null)}`)
                            : L('Συμμετοχή', 'Participation')}
                        </strong>
                        <span>
                          {[
                            selected.eligibility.max_participants !== null
                              ? L(`Όριο: ${selected.eligibility.max_participants}`, `Max: ${selected.eligibility.max_participants}`)
                              : null,
                            selected.eligibility.on_site_registration_allowed === true
                              ? L('Εγγραφή και επί τόπου', 'On-site registration allowed')
                              : selected.eligibility.on_site_registration_allowed === false
                                ? L('Όχι εγγραφή επί τόπου', 'No on-site registration')
                                : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {isSkeletalTournament(selected) && (
                  <div className="otb-skeletal-note">
                    <FileText size={13} />
                    <span>
                      {L(
                        'Βασική καταχώριση ημερολογίου — ο διοργανωτής δεν έχει δημοσιεύσει ακόμη αναλυτική προκήρυξη με παράβολα και έπαθλα.',
                        'Basic calendar listing — the organizer has not published a full brochure with entry fees and prizes yet.',
                      )}
                    </span>
                  </div>
                )}

                {restrictionSummary(selected) && (
                  <div className="otb-elig-note">
                    <Lock size={13} />
                    <span>{restrictionSummary(selected)}</span>
                  </div>
                )}

                {selected.verification.status === 'needs_review' && (
                  <div className="otb-elig-note otb-review-note">
                    <AlertTriangle size={13} />
                    <span>
                      {L(
                        'Ο αυτόματος έλεγχος δεν επιβεβαίωσε όλα τα στοιχεία αυτής της κάρτας — έλεγξε ποσά και ημερομηνίες στην επίσημη προκήρυξη.',
                        'The automatic check could not confirm every detail on this card — check amounts and dates in the official brochure.',
                      )}
                      {selected.verification.flags.includes('currency:prizes_assumed_local') &&
                        L(
                          ' Το νόμισμα των επάθλων θεωρήθηκε τοπικό, γιατί η προκήρυξη δεν το γράφει.',
                          ' The prize currency was assumed to be local, as the brochure does not state it.',
                        )}
                    </span>
                  </div>
                )}

                {/* Verification & External Link Buttons */}
                <div className="otb-links-bar">
                  {primaryBrochureUrl && (
                    <button className="primary" onClick={() => openOtbExternal(primaryBrochureUrl)}>
                      <FileText size={14} />
                      {L('Επίσημη Προκήρυξη / Πηγή', 'Official Brochure / Source')}
                      <ExternalLink size={12} />
                    </button>
                  )}
                  <button
                    onClick={() => openOtbExternal(participantsUrl)}
                    title={
                      hasDirectChessResults
                        ? L('Άνοιγμα λίστας συμμετεχόντων στο Chess-Results', 'Open participant list on Chess-Results')
                        : L('Αναζήτηση τουρνουά στο Chess-Results', 'Find tournament participants on Chess-Results')
                    }
                  >
                    <Users size={14} />
                    {L('Συμμετέχοντες', 'Participants')}
                    <ExternalLink size={12} />
                  </button>
                  {translateUrl && (
                    <button
                      onClick={() => openOtbExternal(translateUrl)}
                      title={L('Άνοιγμα της προκήρυξης μεταφρασμένης στα Ελληνικά (Google Translate)', 'Open translated brochure in Google Translate')}
                    >
                      <Languages size={14} />
                      {L('Μετάφραση', 'Translate')}
                      <ExternalLink size={12} />
                    </button>
                  )}
                  {secondarySourceUrl && (
                    <button onClick={() => openOtbExternal(secondarySourceUrl)}>
                      <Globe size={14} />
                      {L('Επίσημη σελίδα', 'Official Page')}
                      <ExternalLink size={12} />
                    </button>
                  )}
                  {selected.links.registration_url && (
                    <button onClick={() => openOtbExternal(selected.links.registration_url)}>
                      <ListChecks size={14} />
                      {L('Εγγραφή', 'Register')}
                      <ExternalLink size={12} />
                    </button>
                  )}
                  <button
                    onClick={() => downloadTournamentIcs(selected, lang)}
                    disabled={!/^\d{4}-\d{2}-\d{2}/.test(selected.dates.start_date ?? '')}
                    title={L(
                      'Αρχείο ημερολογίου με τις ημερομηνίες, τον χώρο, τον σύνδεσμο και υπενθύμιση προθεσμίας εγγραφής',
                      'Calendar file with the dates, venue, link and a registration-deadline reminder',
                    )}
                  >
                    <CalendarPlus size={14} />
                    {L('Ημερολόγιο (.ics)', 'Calendar (.ics)')}
                  </button>
                  {selected.location.google_maps_url && (
                    <button onClick={() => openOtbExternal(selected.location.google_maps_url)}>
                      <MapPin size={14} />
                      Google Maps
                      <ExternalLink size={12} />
                    </button>
                  )}
                  {otherLiveListUrl && (
                    <button
                      onClick={() => openOtbExternal(otherLiveListUrl)}
                      title={otherLiveListUrl}
                    >
                      <Globe size={14} />
                      {/chessmanager\.com/i.test(otherLiveListUrl)
                        ? 'ChessManager'
                        : /chessarbiter\.com/i.test(otherLiveListUrl)
                          ? 'ChessArbiter'
                          : L('Εξωτερική Λίστα', 'External List')}
                      <ExternalLink size={12} />
                    </button>
                  )}
                  <button
                    className="otb-btn-ghost otb-report-btn"
                    onClick={() => openOtbExternal(buildReportErrorUrl(selected))}
                    title={L('Αναφορά λάθους στοιχείων στο GitHub', 'Report a data error on GitHub')}
                  >
                    <Flag size={13} />
                    {L('Αναφορά λάθους', 'Report Error')}
                  </button>
                </div>
              </div>

              {/* Sections Table */}
              {selected.sections.length > 0 && (
                <section className="otb-box">
                  <div className="otb-box-head">
                    <h3>{L('Όμιλοι / Κατηγορίες', 'Sections')}</h3>
                    {hasAnySectionFilter && (
                      <span className="otb-elo-legend">
                        {[
                          applied.myElo !== null ? `Elo ${applied.myElo}` : null,
                          applied.myAge !== null ? L(`Ηλικία ${applied.myAge}`, `Age ${applied.myAge}`) : null,
                          applied.maxFeeEur !== null ? `≤ €${applied.maxFeeEur}` : null,
                          applied.minPrizeEur !== null ? `≥ €${applied.minPrizeEur}` : null,
                          applied.ageGroup !== 'all' ? ageGroupLabel(applied.ageGroup) : null,
                          applied.fideOnly ? 'FIDE' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                  <div className="otb-table-scroll">
                    <table className="otb-table">
                      <thead>
                        <tr>
                          <th>{L('Όμιλος', 'Section')}</th>
                          <th>Elo</th>
                          <th className="num">{L('Γύροι', 'Rds')}</th>
                          <th>FIDE</th>
                          <th className="num">{L('Παράβολο (€)', 'Std Fee (€)')}</th>
                          <th title={L('Δωρεάν συμμετοχή τιτλούχων', 'Free entry for titled players')}>
                            {L('Τιτλούχοι', 'Titled Free')}
                          </th>
                          <th className="num" title={L('Σύνολο επάθλων ομίλου', 'Section total prizes')}>
                            {L('Έπαθλα (€)', 'Section prizes')}
                          </th>
                          <th className="num" title={L('1ο έπαθλο ομίλου', 'Section 1st prize')}>
                            {L('1η θέση', 'Section 1st')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.sections.map((s, idx) => {
                          const matchesSection = hasAnySectionFilter && selectedMatchedSections.has(s);
                          const prizeCls = matchesSection ? 'num otb-prize-mine' : 'num';
                          const secAge = sectionAgeRule(s);
                          const sideKind = sectionSideKind(s, selected);
                          const sideLabel =
                            sideKind === 'closed'
                              ? L('Κλειστό', 'Closed')
                              : sideKind === 'rapid'
                                ? 'Rapid'
                                : sideKind === 'blitz'
                                  ? 'Blitz'
                                  : sideKind === 'side'
                                    ? L('Παράλληλο', 'Side')
                                    : null;
                          const sideTip =
                            sideKind === 'closed'
                              ? L(
                                  'Κλειστό τουρνουά νόρμας (δεν περιλαμβάνεται στο εύρος παραβόλων του Open)',
                                  'Closed norm round-robin (excluded from Open fee range)',
                                )
                              : sideKind
                                ? L('Παράλληλο side-event (δεν περιλαμβάνεται στο κλασικό Open)', 'Parallel side-event (excluded from classical Open)')
                                : undefined;
                          const secTip = [s.age_restriction, s.rating_basis, sideTip].filter(Boolean).join(' · ') || undefined;
                          return (
                            <tr key={`${s.name}-${idx}`} className={matchesSection ? 'otb-row-match' : ''}>
                              <td title={secTip}>
                                <strong>{s.name}</strong>
                                {sideLabel && (
                                  <span className={`otb-side-pill${sideKind === 'closed' ? ' closed' : ''}`} title={sideTip}>
                                    {sideLabel}
                                  </span>
                                )}
                                {secAge.label && (
                                  <span className="otb-age-pill" title={secTip}>
                                    {secAge.label}
                                  </span>
                                )}
                                {matchesSection && (
                                  <span className="otb-match-pill">{L('Ταιριάζει', 'Match')}</span>
                                )}
                              </td>
                              <td className="mono">{formatEloRange(s, L('Ανοιχτό', 'Open'))}</td>
                              <td className="num">{s.rounds ?? selected.dates.rounds ?? '—'}</td>
                              <td>
                                {s.fide_rated === true ? (
                                  <span className="otb-ok-mark">✓</span>
                                ) : s.fide_rated === false ? (
                                  <span className="muted">✕</span>
                                ) : (
                                  <span className="muted">—</span>
                                )}
                              </td>
                              <td className="num">{renderSectionFee(s)}</td>
                              <td className="otb-col-titled" title={s.titled_free_from ?? undefined}>
                                {s.titled_free_from ?? '—'}
                              </td>
                              <td className={prizeCls}>
                                {renderSectionPrize(s.prize_total_eur, s.prize_total_amount, s.prize_currency)}
                              </td>
                              <td className={prizeCls}>
                                {renderSectionPrize(s.prize_first_place_eur, s.prize_first_place_amount, s.prize_currency)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {myPrizeSections.length > 0 && (
                    <div className="otb-my-prizes">
                      <Trophy size={13} />
                      <span>
                        <strong>{L('Έπαθλα του ομίλου σου', 'Prizes of your section')}</strong> —{' '}
                        {myPrizeSections
                          .map((s) => {
                            const parts = [
                              s.prize_total_amount !== null || s.prize_total_eur !== null
                                ? `${L('σύνολο', 'total')} ${fmtPrizeInline(s.prize_total_eur, s.prize_total_amount, s.prize_currency)}`
                                : null,
                              s.prize_first_place_amount !== null || s.prize_first_place_eur !== null
                                ? `${L('1ο', '1st')} ${fmtPrizeInline(s.prize_first_place_eur, s.prize_first_place_amount, s.prize_currency)}`
                                : null,
                            ].filter(Boolean);
                            return `${s.name}: ${parts.join(' · ')}`;
                          })
                          .join('; ')}
                        {tournamentPrizeEur(selected) !== null &&
                          L(
                            `. Το γενικό σύνολο ${fmtEur(tournamentPrizeEur(selected))} αφορά όλους τους ομίλους.`,
                            `. The overall ${fmtEur(tournamentPrizeEur(selected))} covers all sections.`,
                          )}
                      </span>
                    </div>
                  )}

                  {/* Additional entry fee & prize notes */}
                  {(selected.entry_fee_summary.titled_conditions ||
                    selected.entry_fee_summary.early_bird_deadline ||
                    selected.prizes_summary.non_cash_prizes ||
                    selected.prizes_summary.conditional_on_entries ||
                    selected.prizes_summary.tax_note) && (
                    <div className="otb-notes-grid">
                      {selected.entry_fee_summary.early_bird_deadline && (
                        <div>
                          <strong>{L('Έγκαιρη συμμετοχή έως:', 'Early bird deadline:')}</strong>{' '}
                          {fmtDateRange(selected.entry_fee_summary.early_bird_deadline, null)}
                        </div>
                      )}
                      {selected.entry_fee_summary.titled_conditions && (
                        <div>
                          <strong>{L('Εκπτώσεις / Τιτλούχοι:', 'Discounts / Titled:')}</strong>{' '}
                          {selected.entry_fee_summary.titled_conditions}
                        </div>
                      )}
                      {selected.prizes_summary.non_cash_prizes && (
                        <div>
                          <strong>{L('Μη χρηματικά έπαθλα:', 'Non-cash prizes:')}</strong>{' '}
                          {selected.prizes_summary.non_cash_prizes}
                        </div>
                      )}
                      {selected.prizes_summary.conditional_on_entries && (
                        <div className="otb-warn-inline">
                          {L(
                            'Τα έπαθλα ενδέχεται να εξαρτώνται από τον αριθμό συμμετοχών (δες προκήρυξη).',
                            'Prizes may be conditional on participant count (check brochure).',
                          )}
                        </div>
                      )}
                      {selected.prizes_summary.tax_note && (
                        <div>
                          <strong>{L('Φορολογία επάθλων:', 'Prize tax note:')}</strong> {selected.prizes_summary.tax_note}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Offers & perks (schema 2.4) */}
              {selectedOffers && (
                <section className="otb-box">
                  <div className="otb-box-head">
                    <h3>{L('Προσφορές & παροχές', 'Offers & benefits')}</h3>
                    <span className="otb-elo-legend">
                      {L('τιτλούχοι · Elo · διαμονή · εκπτώσεις', 'titled · rating · accommodation · discounts')}
                    </span>
                  </div>
                  <div className="otb-offer-body">
                    {selectedOffers.freeEntry && (
                      <div className={`otb-for-you${selectedOffers.freeEntry.limited ? ' limited' : ''}`}>
                        <CheckCircle2 size={14} />
                        <span>
                          <strong>
                            {selectedOffers.freeEntry.limited
                              ? L('Πιθανή δωρεάν συμμετοχή (περιορισμένες θέσεις)', 'Free entry (limited spots)')
                              : L('Δωρεάν συμμετοχή για εσένα', 'Free entry for you')}
                          </strong>{' '}
                          — {freeMatchTitle(selectedOffers.freeEntry, applied, false)}
                        </span>
                      </div>
                    )}
                    {selectedOffers.freeAccommodation && (
                      <div className={`otb-for-you${selectedOffers.freeAccommodation.limited ? ' limited' : ''}`}>
                        <CheckCircle2 size={14} />
                        <span>
                          <strong>
                            {selectedOffers.freeAccommodation.limited
                              ? L('Πιθανή δωρεάν διαμονή (περιορισμένες θέσεις)', 'Free stay (limited spots)')
                              : L('Δωρεάν διαμονή για εσένα', 'Free accommodation for you')}
                          </strong>{' '}
                          — {freeMatchTitle(selectedOffers.freeAccommodation, applied, false)}
                        </span>
                      </div>
                    )}
                    <dl className="otb-offer-list">
                      {selectedOffers.entryTerms && (
                        <>
                          <dt>
                            <Gift size={13} />
                            {L('Δωρεάν συμμετοχή', 'Free entry')}
                          </dt>
                          <dd>{selectedOffers.entryTerms}</dd>
                        </>
                      )}
                      {selectedOffers.accommodationTerms && (
                        <>
                          <dt>
                            <BedDouble size={13} />
                            {L('Δωρεάν διαμονή', 'Free accommodation')}
                          </dt>
                          <dd>{selectedOffers.accommodationTerms}</dd>
                        </>
                      )}
                      {selectedOffers.discounts && (
                        <>
                          <dt>
                            <BadgePercent size={13} />
                            {L('Εκπτώσεις παραβόλου', 'Entry fee discounts')}
                          </dt>
                          <dd>{selectedOffers.discounts}</dd>
                        </>
                      )}
                      {(selected.offers.has_hotel_discounts_for_all === true ||
                        selected.offers.has_accommodation_offers === true) && (
                        <>
                          <dt>
                            <BedDouble size={13} />
                            {L('Ξενοδοχείο', 'Hotel')}
                          </dt>
                          <dd>
                            {selected.offers.has_hotel_discounts_for_all === true
                              ? L('Ειδικές τιμές για όλους τους συμμετέχοντες', 'Special rates for all participants')
                              : L('Προσφορές διαμονής (όροι στην προκήρυξη)', 'Accommodation offers (terms in the brochure)')}
                          </dd>
                        </>
                      )}
                      {selected.offers.has_travel_stipend === true && (
                        <>
                          <dt>
                            <Train size={13} />
                            {L('Μετακίνηση', 'Travel')}
                          </dt>
                          <dd>{L('Κάλυψη ή επίδομα εξόδων ταξιδιού (όροι στην προκήρυξη)', 'Travel expenses or stipend (terms in the brochure)')}</dd>
                        </>
                      )}
                    </dl>
                    {selectedOffers.entryTerms && applied.myElo === null && !applied.myTitle && !applied.isWoman && (
                      <small className="otb-field-hint">
                        {L(
                          'Συμπλήρωσε Elo ή τίτλο στο «Το προφίλ μου» (Φίλτρα) για να δεις αν δικαιούσαι δωρεάν συμμετοχή.',
                          'Add your Elo or title under “My profile” (Filters) to see whether you qualify for free entry.',
                        )}
                      </small>
                    )}
                    {selected.offers.summary && <p className="otb-offer-summary">{selected.offers.summary}</p>}
                    {selected.offers.original_text && (
                      <details className="otb-offer-quote">
                        <summary>{L('Πρωτότυπο κείμενο προκήρυξης', 'Original text from brochure')}</summary>
                        <blockquote>{selected.offers.original_text}</blockquote>
                      </details>
                    )}
                  </div>
                </section>
              )}

              {/* Women's & special prizes */}
              {selectedSpecialPrizes && (
                <section className="otb-box">
                  <div className="otb-box-head">
                    <h3>{L('Γυναικεία & ειδικά έπαθλα', "Women's & special prizes")}</h3>
                  </div>
                  <div className="otb-offer-body">
                    <dl className="otb-offer-list">
                      {isWomenOnly(selected) && (
                        <>
                          <dt>♀ {L('Τουρνουά γυναικών', "Women's event")}</dt>
                          <dd>{L('Μόνο για γυναίκες', 'Women only')}</dd>
                        </>
                      )}
                      {hasWomenPrizes(selected) && (
                        <>
                          <dt>♀ {L('Γυναικεία έπαθλα', "Women's prizes")}</dt>
                          <dd>{selectedSpecialPrizes.women || L('Ναι (ποσά στην προκήρυξη)', 'Yes (amounts in the brochure)')}</dd>
                        </>
                      )}
                      {selectedSpecialPrizes.other && (
                        <>
                          <dt>
                            <Award size={13} />
                            {L('Ειδικά έπαθλα', 'Special prizes')}
                          </dt>
                          <dd>{selectedSpecialPrizes.other}</dd>
                        </>
                      )}
                    </dl>
                  </div>
                </section>
              )}

              {/* Accommodation & Access */}
              {(selected.accommodation_summary || selected.location.transit_note) && (
                <section className="otb-box">
                  <div className="otb-box-head">
                    <h3>{L('Διαμονή & Μετακίνηση', 'Accommodation & Transit')}</h3>
                  </div>
                  <div className="otb-info-stack">
                    {selected.accommodation_summary && (
                      <div className="otb-info-line">
                        <BedDouble size={15} />
                        <p>{selected.accommodation_summary}</p>
                      </div>
                    )}
                    {selected.location.transit_note && (
                      <div className="otb-info-line">
                        <Train size={15} />
                        <p>{selected.location.transit_note}</p>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Collapsible Sources & Warnings */}
              {(selected.warnings.length > 0 ||
                selected.entry_fee_summary.original_text ||
                selected.prizes_summary.original_text) && (
                <details className="otb-box otb-quotes">
                  <summary>
                    <AlertTriangle size={14} />
                    <span>
                      {L('Αποσπάσματα Πηγής & Προειδοποιήσεις', 'Source Quotes & Warnings')}
                      {selected.warnings.length > 0 ? ` (${selected.warnings.length})` : ''}
                    </span>
                  </summary>
                  <div className="otb-quotes-body">
                    {selected.warnings.length > 0 && (
                      <div className="otb-quote-block">
                        <strong>{L('Προειδοποιήσεις εξαγωγής', 'Extraction warnings')}</strong>
                        <ul>
                          {selected.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {selected.entry_fee_summary.original_text && (
                      <div className="otb-quote-block">
                        <strong>{L('Κείμενο παραβόλων (προκήρυξη)', 'Entry fee quote (brochure)')}</strong>
                        <blockquote>{selected.entry_fee_summary.original_text}</blockquote>
                      </div>
                    )}
                    {selected.prizes_summary.original_text && (
                      <div className="otb-quote-block">
                        <strong>{L('Κείμενο επάθλων (προκήρυξη)', 'Prizes quote (brochure)')}</strong>
                        <blockquote>{selected.prizes_summary.original_text}</blockquote>
                      </div>
                    )}
                  </div>
                </details>
              )}

              {/* Chess-Results .xlsx Participant Scout */}
              <div ref={scoutSectionRef}>
                <OtbXlsxScout
                  result={scoutResult}
                  onResult={setScoutResult}
                  chessResultsUrl={participantsUrl}
                  onOpenExternal={openOtbExternal}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(OtbWindow);
