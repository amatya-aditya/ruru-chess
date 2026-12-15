import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OTB_FILTERS,
  ageRuleMatchesAge,
  buildChessResultsParticipantsUrl,
  buildReportErrorUrl,
  buildSuggestTournamentUrl,
  buildTournamentTranslateUrl,
  buildTranslateUrl,
  cardPrizeSummary,
  convertToEur,
  countActiveAdvancedFilters,
  countryCounts,
  countryDisplayName,
  extractAgeRule,
  filterOtbTournaments,
  filtersEqual,
  formatEloRange,
  formatTimeControlShort,
  isSafeHttpUrl,
  isSkeletalTournament,
  isTournamentOngoing,
  isTournamentPast,
  isTournamentStarted,
  matchingSectionsForUser,
  normalizeBrochureUrl,
  parseOtbCatalog,
  sectionFeeDisplay,
  sectionMatchesElo,
  sectionMatchesFilters,
  sectionSideKind,
  tournamentFeeRangeEur,
  buildTournamentIcs,
  countryContinent,
  daysUntil,
  earlyBirdActive,
  effectiveFirstPrizeEur,
  effectivePrizeEur,
  freeAccommodationMatch,
  freeAccommodationReason,
  freeAccommodationRequirements,
  freeEntryMatch,
  freeEntryReason,
  hasPersonalFeeContext,
  myCardPrizeSummary,
  myDiscountCategories,
  myEntryFee,
  myOffers,
  offerRulesFor,
  offerRulesText,
  personalOfferCounts,
  profileIsWoman,
  tournamentWomenPrizeEur,
  summarizeCountrySelection,
  titleQualifies,
  tournamentDurationDays,
  upcomingDeadlines,
  type OtbDates,
  type OtbFilters,
  type OtbProfile,
  type OtbSection,
} from '../src/core/otb.ts';
import { parseChessResultsXlsx } from '../src/server/otbXlsx.ts';

/** Builds a minimal valid ZIP (.xlsx) file in memory for testing the parser. */
function makeMinimalZip(files: Array<{ name: string; content: string; deflate?: boolean }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.content, 'utf8');
    const data = f.deflate ? zlib.deflateRawSync(raw) : raw;
    const method = f.deflate ? 8 : 0;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    locals.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + data.length;
  }

  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, cdBuf, eocd]);
}

const SAMPLE_RAW = [
  {
    id: 'pl-wroclaw-2026',
    title: 'Wrocławski Festiwal Szachowy 2026',
    source_adapter: 'community',
    source_url: 'https://bonabancochess.com/',
    is_tournament_announcement: true,
    eligibility: { open_to_public: true, gender_restriction: 'all' },
    location: {
      country_code: 'PL',
      city: 'Wrocław',
      venue: 'Park Hotel Diament',
      google_maps_url: 'https://www.google.com/maps/search/?api=1&query=Wroclaw',
    },
    dates: {
      start_date: '2026-12-12',
      end_date: '2026-12-20',
      rounds: 9,
      time_control_category: 'classical',
      time_control_text: "90'+30\"",
    },
    rating: { fide_rated: true, national_systems: [], norms_possible: true },
    sections: [
      { name: 'OPEN A', elo_min: 2100, elo_max: null, rounds: 9, fide_rated: true, fee_standard_eur: 60, titled_free_from: 'GM', prize_total_eur: 8601, prize_first_place_eur: 2350 },
      { name: 'OPEN B', elo_min: null, elo_max: 2099, rounds: 9, fide_rated: true, fee_standard_eur: 45, titled_free_from: null, prize_total_eur: 2127, prize_first_place_eur: 705 },
    ],
    prizes_summary: { total_eur: 10728, first_place_eur: 2350 },
    entry_fee_summary: { is_free_for_all: false, min_eur: 45, max_eur: 60 },
    links: {
      brochure_url: 'https://bonabancochess.com/brochure.pdf',
      registration_url: 'javascript:alert(1)',
      live_list_url: 'https://chess-results.com/tnr123.aspx',
    },
    warnings: ['Test warning'],
  },
  {
    id: 'gr-white-tower-2026',
    title: 'White Tower Rapid & Blitz Θεσσαλονίκη',
    source_adapter: 'html_int_fide',
    source_url: 'https://calendar.fide.com/calendar_server.php?id=21911',
    is_tournament_announcement: true,
    eligibility: { open_to_public: true },
    location: { country_code: 'GR', city: 'Θεσσαλονίκη', venue: 'ΔΕΘ' },
    dates: { start_date: '2026-12-05', end_date: '2026-12-06', rounds: 9, time_control_category: 'mixed' },
    rating: { fide_rated: true, national_systems: [], norms_possible: false },
    sections: [{ name: 'Rapid', elo_min: null, elo_max: null, rounds: 9, fide_rated: true, fee_standard_eur: 20, prize_total_eur: 700, prize_first_place_eur: 300 }],
    prizes_summary: { total_eur: 1200 },
    entry_fee_summary: { is_free_for_all: false, min_eur: 15, max_eur: 20 },
    links: { brochure_url: 'file:///C:/Windows/win.ini' },
    warnings: [],
  },
  {
    id: 'gr-closed-final-2026',
    title: '18ο Πανελλήνιο Ομαδικό (Κλειστή Τελική Φάση)',
    source_adapter: 'rss_gr_eso',
    is_tournament_announcement: true,
    eligibility: { open_to_public: false, federation_restriction: 'Μόνο προκριμένες ομάδες' },
    location: { country_code: 'GR', city: 'Λόγγο Αχαΐας', venue: 'Long Beach' },
    dates: { start_date: '2026-11-26', end_date: '2026-11-29', rounds: 6, time_control_category: 'classical' },
    rating: { fide_rated: null, national_systems: [], norms_possible: null },
    sections: [{ name: 'Τελική Φάση', elo_min: null, elo_max: null, rounds: 6, fee_standard_eur: 250 }],
    entry_fee_summary: { is_free_for_all: false, min_eur: 250, max_eur: 250 },
    links: {},
    warnings: [],
  },
  // Corrupted / hidden entries that must be skipped without crashing
  { id: 'non-tourn', title: 'Είδηση νικητή', is_tournament_announcement: false },
  { id: 'hidden-tourn', title: 'Opted-out event', hidden: true },
  { id: 'no-title' },
  null,
];

describe('OTB Tournaments core logic', () => {
  it('places OTB tab strictly to the left of Patch Notes', async () => {
    vi.stubGlobal('location', { hash: '', origin: 'http://127.0.0.1:4747' });
    const { FIXED_TABS, useApp } = await import('../src/web/store.ts');
    vi.unstubAllGlobals();
    const otbIdx = FIXED_TABS.indexOf('otb');
    const notesIdx = FIXED_TABS.indexOf('notes');
    expect(otbIdx).toBeGreaterThan(-1);
    expect(notesIdx).toBe(otbIdx + 1);
    const tabIds = useApp.getState().tabs.map((t) => t.id);
    expect(tabIds.indexOf('notes')).toBe(tabIds.indexOf('otb') + 1);
  });

  it('validates external URLs strictly to http/https only', () => {
    expect(isSafeHttpUrl('https://chessfed.gr/archives/20671')).toBe(true);
    expect(isSafeHttpUrl('http://chessarbiter.com/turnieje.php')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('mailto:test@example.com')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
  });

  it('defensively parses schema v2.3 arrays, skips invalid/hidden records, and strips unsafe links', () => {
    const parsed = parseOtbCatalog(SAMPLE_RAW);
    expect(parsed.tournaments.map((t) => t.id)).toEqual([
      'pl-wroclaw-2026',
      'gr-white-tower-2026',
      'gr-closed-final-2026',
    ]);
    expect(parsed.skippedInvalid).toBe(4);
    expect(parsed.tournaments[0].links.registration_url).toBeNull();
    expect(parsed.tournaments[0].links.official_source_url).toBe('https://bonabancochess.com/');
    expect(parsed.tournaments[1].links.brochure_url).toBeNull();
  });

  it('filters locally with Open Only default, accent-insensitive search, Elo, Fee, Prizes, and sorting', () => {
    const { tournaments } = parseOtbCatalog(SAMPLE_RAW);

    // Default Open Only = true hides the closed GR championship and sorts soonest first
    const openDefault = filterOtbTournaments(tournaments, DEFAULT_OTB_FILTERS);
    expect(openDefault.map((t) => t.id)).toEqual(['gr-white-tower-2026', 'pl-wroclaw-2026']);

    // Accent-insensitive Polish & Greek search
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, query: 'wroclaw' }).map((t) => t.id)).toEqual(['pl-wroclaw-2026']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, openOnly: false, query: 'λογγο' }).map((t) => t.id)).toEqual(['gr-closed-final-2026']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, query: 'θεσσαλονικη' }).map((t) => t.id)).toEqual(['gr-white-tower-2026']);

    // Country counts & filter
    expect(countryCounts(tournaments)).toEqual([
      { code: 'GR', count: 2 },
      { code: 'PL', count: 1 },
    ]);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, countries: ['PL'] }).map((t) => t.id)).toEqual(['pl-wroclaw-2026']);

    // Max fee & min prize & sorting
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, maxFeeEur: 30 }).map((t) => t.id)).toEqual(['gr-white-tower-2026']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, minPrizeEur: 5000 }).map((t) => t.id)).toEqual(['pl-wroclaw-2026']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, sort: 'prizes' }).map((t) => t.id)).toEqual(['pl-wroclaw-2026', 'gr-white-tower-2026']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, sort: 'fee' }).map((t) => t.id)).toEqual(['gr-white-tower-2026', 'pl-wroclaw-2026']);

    // Section Elo matching & formatting
    const secA = tournaments[0].sections[0];
    const secB = tournaments[0].sections[1];
    expect(sectionMatchesElo(secA, 2150)).toBe(true);
    expect(sectionMatchesElo(secA, 2050)).toBe(false);
    expect(sectionMatchesElo(secB, 2050)).toBe(true);
    expect(formatEloRange(secA)).toBe('≥2100');
    expect(formatEloRange(secB)).toBe('≤2099');
    expect(formatEloRange({ elo_min: 1400, elo_max: 2000 } as OtbSection)).toBe('1400–2000');
    expect(formatEloRange({ elo_min: null, elo_max: null } as OtbSection)).toBe('Open');

    // GitHub issue & Translate URL builders are safe https URLs
    expect(isSafeHttpUrl(buildReportErrorUrl(tournaments[0]))).toBe(true);
    expect(isSafeHttpUrl(buildSuggestTournamentUrl())).toBe(true);
    expect(buildTranslateUrl('https://bonabancochess.com/', 'el')).toContain('translate.google.com/translate');
    expect(buildTranslateUrl('javascript:alert(1)', 'el')).toBeNull();
    // Prefers HTML official source over raw PDF for Google Translate
    expect(buildTournamentTranslateUrl(tournaments[0], 'el')).toContain('bonabancochess.com');
    expect(buildTournamentTranslateUrl(tournaments[0], 'el')).not.toContain('brochure.pdf');
    // Participants URL uses direct chess-results link when present, else smart site:chess-results.com search
    expect(buildChessResultsParticipantsUrl(tournaments[0])).toBe('https://chess-results.com/tnr123.aspx');
    expect(buildChessResultsParticipantsUrl(tournaments[1])).toContain('google.com/search');
    expect(buildChessResultsParticipantsUrl(tournaments[1])).toContain('chess-results.com');
  });

  it('converts foreign currencies to approx EUR, formats country names and time control, and tracks filter diffs', () => {
    expect(convertToEur(100, 'EUR')).toEqual({ eur: 100, approximate: false });
    expect(convertToEur(140, 'PLN')).toEqual({ eur: 33, approximate: true });
    expect(convertToEur(390, 'PLN')).toEqual({ eur: 92, approximate: true });
    expect(convertToEur(100, 'XYZ')).toBeNull();
    // same table as the pipeline: all European currencies, BGN/BAM with exact peg
    expect(convertToEur(1000, 'CHF')).toEqual({ eur: 1070, approximate: true });
    expect(convertToEur(10000, 'CZK')).toEqual({ eur: 405, approximate: true });
    expect(convertToEur(100000, 'HUF')).toEqual({ eur: 250, approximate: true });
    expect(convertToEur(100000, 'RSD')).toEqual({ eur: 853, approximate: true });
    expect(convertToEur(1955.83, 'BGN')).toEqual({ eur: 1000, approximate: true });
    for (const code of ['GBP', 'RON', 'SEK', 'NOK', 'DKK', 'TRY', 'BAM', 'MKD', 'USD']) {
      expect(convertToEur(100, code)?.eur).toBeGreaterThan(0);
    }
    // global currencies (Phase D): same rates as the pipeline, CFA franc with exact peg
    expect(convertToEur(100, 'CAD')).toEqual({ eur: 63, approximate: true });
    expect(convertToEur(655957, 'XOF')).toEqual({ eur: 1000, approximate: true });
    for (const code of ['AUD', 'NZD', 'INR', 'AED', 'BRL', 'ARS', 'MXN', 'CNY', 'JPY', 'KRW', 'SGD', 'ZAR', 'KZT', 'ILS']) {
      expect(convertToEur(100000, code)?.eur).toBeGreaterThan(0);
    }

    const plnSec = {
      name: 'OPEN A',
      fee_standard_eur: null,
      fee_standard_amount: null,
      fee_min_amount: 140,
      fee_late_amount: 390,
      fee_currency: 'PLN',
    } as OtbSection;
    expect(sectionFeeDisplay(plnSec)).toEqual({
      eurMin: 33,
      eurMax: 92,
      approximate: true,
      original: '140–390 PLN',
    });

    expect(countryDisplayName('GR', 'en')).toBe('Greece');
    expect(countryDisplayName('PL', 'en')).toBe('Poland');
    expect(countryDisplayName('GR', 'el')).toMatch(/Ελλάδα/);
    expect(countryDisplayName('PL', 'el')).toMatch(/Πολωνία/);

    expect(
      formatTimeControlShort({
        base_minutes: 90,
        increment_seconds: 30,
        time_control_text: '90 minut + 30 sekund',
      } as OtbDates),
    ).toBe("90' + 30\"");

    expect(countActiveAdvancedFilters(DEFAULT_OTB_FILTERS)).toBe(0);
    expect(countActiveAdvancedFilters({ ...DEFAULT_OTB_FILTERS, fideOnly: true, myElo: 2100 })).toBe(2);
    expect(filtersEqual(DEFAULT_OTB_FILTERS, { ...DEFAULT_OTB_FILTERS })).toBe(true);
    expect(filtersEqual(DEFAULT_OTB_FILTERS, { ...DEFAULT_OTB_FILTERS, countries: ['PL'] })).toBe(false);
  });

  it('requires the SAME section to match both My Elo and Max Fee and ignores GM-free 0€ on paid events', () => {
    const { tournaments } = parseOtbCatalog([
      {
        id: 'gr-vardaris-regression',
        title: '10th Vardaris Test',
        is_tournament_announcement: true,
        eligibility: { open_to_public: true },
        location: { country_code: 'GR', city: 'Thessaloniki' },
        dates: { start_date: '2027-03-11', time_control_category: 'classical' },
        rating: { fide_rated: true },
        entry_fee_summary: { is_free_for_all: false, min_eur: 0, max_eur: 100 },
        sections: [
          { name: 'Group A', elo_min: 1900, elo_max: null, fee_min_amount: 0, fee_standard_amount: 100, fee_standard_eur: 100, titled_free_from: 'GM' },
          { name: 'Group B', elo_min: 1700, elo_max: 2100, fee_standard_amount: 70, fee_standard_eur: 70 },
          { name: 'Group C', elo_min: 0, elo_max: 1699, fee_standard_amount: 60, fee_standard_eur: 60 },
        ],
      },
    ]);
    const t = tournaments[0];

    // Ignores 0€ from GM-free in min fee
    expect(tournamentFeeRangeEur(t).min).toBe(60);

    // Elo 1900 + Max fee 60: Group A (€100) and Group B (€70) exceed €60, Group C (≤1699) fails Elo → excluded!
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 60 })).toHaveLength(0);
    expect(sectionMatchesFilters(t.sections[0], t, { myElo: 1900, maxFeeEur: 60, ageGroup: 'all' })).toBe(false);
    expect(sectionMatchesFilters(t.sections[1], t, { myElo: 1900, maxFeeEur: 60, ageGroup: 'all' })).toBe(false);
    expect(sectionMatchesFilters(t.sections[2], t, { myElo: 1900, maxFeeEur: 60, ageGroup: 'all' })).toBe(false);

    // Elo 1900 + Max fee 70: Group B matches BOTH Elo 1900 and €70!
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 70 })).toHaveLength(1);
    expect(sectionMatchesFilters(t.sections[0], t, { myElo: 1900, maxFeeEur: 70, ageGroup: 'all' })).toBe(false);
    expect(sectionMatchesFilters(t.sections[1], t, { myElo: 1900, maxFeeEur: 70, ageGroup: 'all' })).toBe(true);
  });

  it('extracts age rules without misreading Elo limits and filters by age group and date range', () => {
    expect(extractAgeRule('Group D U12 (born after 2015)')).toEqual({ maxAge: 12, minAge: null, label: 'U12' });
    expect(extractAgeRule('Ομαδικό Κ16')).toEqual({ maxAge: 16, minAge: null, label: 'U16' });
    expect(extractAgeRule('Βετεράνων +50')).toEqual({ maxAge: null, minAge: 50, label: '50+' });
    // Must NEVER confuse Elo limits U-2000 or 2300+ with age!
    expect(extractAgeRule('OPEN B U-2000 ELO')).toEqual({ maxAge: null, minAge: null, label: null });
    expect(extractAgeRule('FIDE Standard Rating 2300+')).toEqual({ maxAge: null, minAge: null, label: null });
    // Children / youth keywords without explicit U-number
    expect(extractAgeRule('Group C (for young children)')).toEqual({ maxAge: 14, minAge: null, label: 'Children' });
    expect(extractAgeRule('Παιδικό τουρνουά')).toEqual({ maxAge: 14, minAge: null, label: 'Children' });
    expect(extractAgeRule('Junior / Youth Open')).toEqual({ maxAge: 18, minAge: null, label: 'Youth' });
    // Combined Open + senior category is NOT senior-only
    expect(extractAgeRule('Open / 50+ / 65+')).toEqual({ maxAge: null, minAge: null, label: null });

    const { tournaments: pafosLike } = parseOtbCatalog([
      {
        id: 'pafos-like',
        title: 'Pafos Open',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-04-25' },
        rating: { fide_rated: true },
        sections: [
          { name: 'Group A', elo_min: 1801, fide_rated: true, fee_standard_eur: 70 },
          { name: 'Group C', age_restriction: 'young children', fide_rated: false, fee_standard_eur: 40 },
        ],
      },
      {
        id: 'senior-only',
        title: 'European Senior Open',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-05-01' },
        sections: [
          { name: 'Senior 50+', fee_standard_eur: 80 },
          { name: 'Senior 65+', fee_standard_eur: 60 },
        ],
      },
    ]);
    const pf = pafosLike[0];
    const sen = pafosLike[1];
    // adult excludes children side-event via section.age_restriction
    expect(sectionMatchesFilters(pf.sections[0], pf, { myElo: 2000, maxFeeEur: null, ageGroup: 'adult' })).toBe(true);
    expect(sectionMatchesFilters(pf.sections[1], pf, { myElo: 2000, maxFeeEur: null, ageGroup: 'adult' })).toBe(false);
    // fideOnly excludes explicitly unrated section even when ageGroup is 'all'
    expect(sectionMatchesFilters(pf.sections[1], pf, { myElo: 2000, maxFeeEur: null, ageGroup: 'all', fideOnly: true })).toBe(false);
    // Even with ONLY myElo=2000 (ageGroup='all', fideOnly=false), matchingSectionsForUser prefers open-age Group A over Children side-event
    expect(matchingSectionsForUser(pf, { myElo: 2000, maxFeeEur: null, ageGroup: 'all' }).map((s) => s.name)).toEqual(['Group A']);
    expect(myEntryFee(pf, { ...DEFAULT_OTB_FILTERS, myElo: 2000 })).toMatchObject({ kind: 'mine', min: 70, max: 70 });
    // Explicit youth ageGroup STILL includes Group C
    expect(matchingSectionsForUser(pf, { myElo: 2000, maxFeeEur: null, ageGroup: 'u12' }).map((s) => s.name)).toEqual(['Group A', 'Group C']);
    // Senior-only tournament (no open-age sections) still returns its sections when ageGroup is 'all'
    expect(matchingSectionsForUser(sen, { myElo: 2000, maxFeeEur: null, ageGroup: 'all' }).map((s) => s.name)).toEqual(['Senior 50+', 'Senior 65+']);
    expect(myEntryFee(pf, { ...DEFAULT_OTB_FILTERS, myElo: 2000, fideOnly: true })).toMatchObject({ kind: 'mine', min: 70, max: 70 });
    expect(myEntryFee(pf, { ...DEFAULT_OTB_FILTERS, myElo: 2000, ageGroup: 'adult' })).toMatchObject({ kind: 'mine', min: 70, max: 70 });

    const { tournaments } = parseOtbCatalog([
      {
        id: 'vardaris-age',
        title: '10th Vardaris',
        is_tournament_announcement: true,
        eligibility: { open_to_public: true },
        location: { country_code: 'GR', city: 'Thessaloniki' },
        dates: { start_date: '2027-03-11', end_date: '2027-03-17', time_control_category: 'classical' },
        sections: [
          { name: 'Group A', elo_min: 1900, fee_standard_eur: 100 },
          { name: 'Group B', elo_min: 1700, elo_max: 2100, fee_standard_eur: 70 },
          { name: 'Group D', rating_basis: 'U12 (Players born after 1/1/2015)', fee_standard_eur: 50 },
        ],
      },
      {
        id: 'dec-event',
        title: 'Christmas Open',
        is_tournament_announcement: true,
        eligibility: { open_to_public: true },
        location: { country_code: 'GR', city: 'Athens' },
        dates: { start_date: '2026-12-26', end_date: '2027-01-03', time_control_category: 'classical' },
        sections: [{ name: 'Open', fee_standard_eur: 40 }],
      },
    ]);

    // Adult (1900, max fee 60): Group D is U12 so adult CANNOT play Group D → Vardaris excluded!
    expect(
      filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 60, ageGroup: 'adult' }).map((x) => x.id),
    ).toEqual(['dec-event']);

    // Even with default ageGroup='all' (Elo 1900, max fee 60): Group D (U12 €50) must NEVER sneak Vardaris in!
    expect(
      filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 60, ageGroup: 'all' }).map((x) => x.id),
    ).toEqual(['dec-event']);

    // Classical open with cheap Blitz/Rapid/Lightning side-events: side-event fees must NOT match Classical Max €20 or pollute fee range
    const { tournaments: sideTc } = parseOtbCatalog([
      {
        id: 'roquetas-like',
        title: 'Roquetas Classical Open',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-01-02', time_control_category: 'classical' },
        entry_fee_summary: { min_eur: 8, max_eur: 70 },
        sections: [
          { name: 'Abierto Internacional', fee_standard_eur: 70 },
          { name: 'Sub 2150', elo_max: 2149, fee_standard_eur: 50 },
          { name: 'Torneo Blitz', fee_standard_eur: 10 },
          { name: 'Otevřený bleskový turnaj', fee_standard_eur: 8 },
          { name: 'Open Lightning', fee_standard_eur: 11 },
        ],
      },
      {
        id: 'mitropa-women-sec',
        title: 'Mixed Open with Women Section',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-04-30', time_control_category: 'classical' },
        sections: [
          { name: 'Open Section', fee_standard_eur: 80 },
          { name: 'Women Section', fee_standard_eur: 40 },
        ],
      },
      {
        id: 'prague-28plus',
        title: 'Prague Festival with 28+ side section',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-02-16', time_control_category: 'classical' },
        sections: [
          { name: 'Open master tournament', fee_standard_eur: 213 },
          { name: 'Rating tournaments', elo_max: 1999, fee_standard_eur: 123.5 },
          { name: 'Open tournament 28+', fee_standard_eur: 64 },
        ],
      },
    ]);
    expect(tournamentFeeRangeEur(sideTc[0]).min).toBe(50);
    expect(filterOtbTournaments([sideTc[0]], { ...DEFAULT_OTB_FILTERS, timeControl: 'classical', myElo: 1900, maxFeeEur: 20 })).toHaveLength(0);
    expect(myEntryFee(sideTc[0], { ...DEFAULT_OTB_FILTERS, myElo: 1900 })).toMatchObject({ kind: 'mine', min: 50, max: 70 });
    // Non-woman user does not match Women Section when an Open Section exists; woman user matches both
    expect(matchingSectionsForUser(sideTc[1], { ...DEFAULT_OTB_FILTERS, myElo: 1900 }).map((s) => s.name)).toEqual(['Open Section']);
    expect(filterOtbTournaments([sideTc[1]], { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 50 })).toHaveLength(0);
    expect(matchingSectionsForUser(sideTc[1], { ...DEFAULT_OTB_FILTERS, myElo: 1900, isWoman: true, maxFeeEur: 50 }).map((s) => s.name)).toEqual(['Women Section']);
    // 28+ side section (Prague) must not sneak into Max €70 under ageGroup='all', but matches 50+ players
    expect(extractAgeRule('Open tournament 28+')).toEqual({ maxAge: null, minAge: 28, label: '28+' });
    expect(extractAgeRule("30+30 classical")).toEqual({ maxAge: null, minAge: null, label: null });
    expect(filterOtbTournaments([sideTc[2]], { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 70, ageGroup: 'all' })).toHaveLength(0);
    expect(matchingSectionsForUser(sideTc[2], { ...DEFAULT_OTB_FILTERS, myElo: 1900, maxFeeEur: 70, ageGroup: 's50' }).map((s) => s.name)).toEqual(['Open tournament 28+']);

    // Exact numeric myAge profile matching (29 matches 28+, excludes U12 & 50+; 11 matches U12 + youth discount; 55 matches 50+ + senior discount)
    expect(ageRuleMatchesAge({ maxAge: 12, minAge: null, label: 'U12' }, 11)).toBe(true);
    expect(ageRuleMatchesAge({ maxAge: 12, minAge: null, label: 'U12' }, 29)).toBe(false);
    expect(ageRuleMatchesAge({ maxAge: null, minAge: 28, label: '28+' }, 29)).toBe(true);
    expect(ageRuleMatchesAge({ maxAge: null, minAge: 30, label: '30+' }, 29)).toBe(false);
    expect(matchingSectionsForUser(sideTc[2], { ...DEFAULT_OTB_FILTERS, myElo: 1900, myAge: 29, maxFeeEur: 70 }).map((s) => s.name)).toEqual(['Open tournament 28+']);
    expect(matchingSectionsForUser(sideTc[2], { ...DEFAULT_OTB_FILTERS, myElo: 1900, myAge: 25, maxFeeEur: 70 })).toHaveLength(0);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myElo: 1900, myAge: 29, maxFeeEur: 60 }).map((x) => x.id)).toEqual(['dec-event']);
    expect(filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, myAge: 11, maxFeeEur: 60 }).map((x) => x.id)).toEqual(['dec-event', 'vardaris-age']);
    expect(hasPersonalFeeContext({ ...DEFAULT_OTB_FILTERS, myAge: 29 })).toBe(true);
    expect(countActiveAdvancedFilters({ ...DEFAULT_OTB_FILTERS, myAge: 29 })).toBe(1);

    // Closed GM/IM norm round-robins & Rapid/Blitz side-events inside Czech Open (Plzeň-style):
    // must not inflate headline fee range (€93–€527 -> €93) and must get clean Closed/Rapid/Blitz side pills
    const { tournaments: plzenList } = parseOtbCatalog([
      {
        id: 'cz-plzen-closed-rr',
        title: '15. Open Plzeň 2027',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-03-21', time_control_category: 'classical' },
        entry_fee_summary: { min_eur: 8.1, max_eur: 526.5 },
        offers: { discount_categories: ['youth', 'senior'] },
        sections: [
          { name: 'A) uzavřený velmistrovský turnaj', elo_min: 2350, fee_standard_eur: 526.5, rating_basis: '9-round round-robin' },
          { name: 'B) uzavřený mistrovský turnaj', elo_min: 2200, fee_standard_eur: 445.5, rating_basis: '9-round round-robin' },
          { name: 'C) Open Plzeň', fee_standard_eur: 93.15, rating_basis: '9-round Swiss system' },
          { name: 'D) Otevřený turnaj v rapid šachu', fee_standard_eur: 8.1 },
          { name: 'E) Otevřený bleskový turnaj', fee_standard_eur: 8.1 },
        ],
      },
      {
        id: 'gr-senior-50plus',
        title: 'Greek Senior +50 Open',
        eligibility: { open_to_public: true, age_restriction: '50+' },
        dates: { start_date: '2027-01-10', time_control_category: 'classical' },
        sections: [{ name: 'Main', fee_standard_eur: 40 }],
      },
    ]);
    const plzen = plzenList[0];
    expect(tournamentFeeRangeEur(plzen)).toMatchObject({ min: 93.15, max: 93.15 });
    expect(plzen.sections.map((s) => sectionSideKind(s, plzen))).toEqual(['closed', 'closed', null, 'rapid', 'blitz']);
    expect(matchingSectionsForUser(plzen, { ...DEFAULT_OTB_FILTERS, myElo: 2400 }).map((s) => s.name)).toEqual(['C) Open Plzeň']);
    expect(myDiscountCategories(plzen, { ...DEFAULT_OTB_FILTERS, myAge: 16 })).toEqual(['youth']);
    expect(myDiscountCategories(plzen, { ...DEFAULT_OTB_FILTERS, myAge: 55 })).toEqual(['senior']);
    expect(myDiscountCategories(plzen, { ...DEFAULT_OTB_FILTERS, myAge: 29 })).toEqual([]);
    // Dedicated 50+ tournament excluded when myAge=29, included when myAge=55
    expect(filterOtbTournaments([plzenList[1]], { ...DEFAULT_OTB_FILTERS, myAge: 29 })).toHaveLength(0);
    expect(filterOtbTournaments([plzenList[1]], { ...DEFAULT_OTB_FILTERS, myAge: 55 })).toHaveLength(1);

    // Section-scoped prizes (Groningen / Graz / Pafos bugfix):
    // when user only matches cheap side/lower sections (Compact €625, Vierkampen €40),
    // Prize >= €3000 MUST exclude Groningen (not pass via Open A €8000!),
    // card must show €625 · 1st €300 (not €8000 · 1st €2500), and Prize >= €500 narrows to Compact (€55) only!
    const { tournaments: prizeScoped } = parseOtbCatalog([
      {
        id: 'nl-groningen',
        title: 'Chessfestival Groningen',
        eligibility: { open_to_public: true },
        dates: { start_date: '2026-12-19', time_control_category: 'classical' },
        prizes_summary: { total_eur: 8000, first_place_eur: 2500 },
        sections: [
          { name: 'Open A (>2100)', elo_min: 2101, fee_standard_eur: 100, prize_total_eur: 8000, prize_first_place_eur: 2500 },
          { name: 'Open B (1800-2150)', elo_min: 1800, elo_max: 2150, fee_standard_eur: 95, prize_total_eur: 1150, prize_first_place_eur: 600 },
          { name: 'Vierkampen', fee_standard_eur: 30, prize_total_eur: 40, prize_first_place_eur: 40 },
          { name: 'Compact', fee_standard_eur: 55, prize_total_eur: 625, prize_first_place_eur: 300 },
        ],
      },
      {
        id: 'es-santander',
        title: 'Santander Single-Section Open',
        eligibility: { open_to_public: true },
        dates: { start_date: '2026-12-27', time_control_category: 'classical' },
        prizes_summary: { total_eur: 4000, first_place_eur: 800 },
        sections: [{ name: 'General', fee_standard_eur: 30, prize_total_eur: 4000, prize_first_place_eur: 800 }],
      },
      {
        id: 'kw-arabic-rapid-blitz',
        title: '2nd Kuwait Open',
        eligibility: { open_to_public: true },
        dates: { start_date: '2027-01-10', time_control_category: 'classical' },
        sections: [
          { name: 'الماستر', fee_standard_eur: 129, prize_total_eur: 9460 },
          { name: 'الشطرنج السريع', fee_standard_eur: 43, prize_total_eur: 860 },
          { name: 'الشطرنج الخاطف', fee_standard_eur: 43, prize_total_eur: 860 },
        ],
      },
    ]);
    const groningen = prizeScoped[0];
    const f1900Max60 = { ...DEFAULT_OTB_FILTERS, timeControl: 'classical' as const, myElo: 1900, myAge: 23, maxFeeEur: 60 };
    expect(filterOtbTournaments(prizeScoped, { ...f1900Max60, minPrizeEur: 3000 }).map((t) => t.id)).toEqual(['es-santander']);
    expect(myCardPrizeSummary(groningen, f1900Max60)).toEqual({
      totalEur: 625,
      firstEur: 300,
      nonCash: null,
      isSectionScoped: true,
      overallTotalEur: 8000,
    });
    expect(effectivePrizeEur(groningen, f1900Max60)).toBe(625);
    expect(effectiveFirstPrizeEur(groningen, f1900Max60)).toBe(300);
    // With Prize >= €500, Vierkampen (€40) is dropped -> only Compact (€55) matches!
    expect(matchingSectionsForUser(groningen, { ...f1900Max60, minPrizeEur: 500 }).map((s) => s.name)).toEqual(['Compact']);
    expect(myEntryFee(groningen, { ...f1900Max60, minPrizeEur: 500 })).toMatchObject({ kind: 'mine', min: 55, max: 55 });
    // Sorting by prizes with user profile ranks Santander (€4000) ABOVE Groningen (€625 for user, despite €8000 Open A!)
    expect(filterOtbTournaments(prizeScoped.slice(0, 2), { ...f1900Max60, sort: 'prizes' }).map((t) => t.id)).toEqual([
      'es-santander',
      'nl-groningen',
    ]);
    // Arabic Rapid/Blitz side-events in Kuwait are excluded from classical Open
    expect(prizeScoped[2].sections.map((s) => sectionSideKind(s, prizeScoped[2]))).toEqual([null, 'rapid', 'blitz']);
    expect(filterOtbTournaments([prizeScoped[2]], f1900Max60)).toHaveLength(0);

    // U12 player (max fee 60): CAN play Group D (€50) → both match!
    expect(
      filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, maxFeeEur: 60, ageGroup: 'u12' }).map((x) => x.id),
    ).toEqual(['dec-event', 'vardaris-age']);

    // Date range filter (trip in March 2027)
    expect(
      filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, dateFrom: '2027-03-01', dateTo: '2027-03-31' }).map((x) => x.id),
    ).toEqual(['vardaris-age']);

    // Date range overlap (trip Dec 30 – Jan 5 overlaps Dec 26 – Jan 3!)
    expect(
      filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, dateFrom: '2026-12-30', dateTo: '2027-01-05' }).map((x) => x.id),
    ).toEqual(['dec-event']);
  });

  it('handles month-only dates (YYYY-MM) in date filters and sorting, and open_to_public null with Open Only', () => {
    const base = { is_tournament_announcement: true, location: { country_code: 'PL', city: 'X' }, rating: { fide_rated: true } };
    const { tournaments } = parseOtbCatalog([
      { ...base, id: 'month-july', title: 'Senior Championship', eligibility: { open_to_public: true }, dates: { start_date: '2027-07', end_date: '2027-07' } },
      { ...base, id: 'june-10', title: 'June Open', eligibility: { open_to_public: true }, dates: { start_date: '2027-06-10' } },
      { ...base, id: 'july-20', title: 'July Open', eligibility: { open_to_public: null }, dates: { start_date: '2027-07-20' } },
      { ...base, id: 'closed', title: 'GM Round Robin', eligibility: { open_to_public: false }, dates: { start_date: '2027-07-05' } },
    ]);
    const all = { ...DEFAULT_OTB_FILTERS, openOnly: false, sort: 'soonest' as const };
    // month only = all of July: matches a 25-31/7 trip and sorts at the start of the month
    expect(filterOtbTournaments(tournaments, { ...all, dateFrom: '2027-07-25', dateTo: '2027-07-31' }).map((t) => t.id)).toEqual(['month-july']);
    expect(filterOtbTournaments(tournaments, { ...all, dateFrom: '2027-08-01', dateTo: '2027-08-31' })).toHaveLength(0);
    expect(filterOtbTournaments(tournaments, all).map((t) => t.id)).toEqual(['june-10', 'month-july', 'closed', 'july-20']);
    // "Open only": only true (not false, not null)
    expect(filterOtbTournaments(tournaments, { ...all, openOnly: true }).map((t) => t.id)).toEqual(['june-10', 'month-july']);
  });
});

describe('OTB Phase D: profile, offers, continents, calendar', () => {
  const base = { is_tournament_announcement: true, eligibility: { open_to_public: true } };
  const RAW_D = [
    {
      ...base,
      id: 'roma',
      title: 'Roma Open',
      eligibility: { open_to_public: true, registration_deadline: '2026-12-04' },
      location: { country_code: 'IT', city: 'Roma', venue: 'Hotel Eurostars' },
      dates: { start_date: '2026-12-06', end_date: '2026-12-13', rounds: 9, base_minutes: 90, increment_seconds: 30, time_control_category: 'classical' },
      rating: { fide_rated: true, norms_possible: true },
      entry_fee_summary: { is_free_for_all: false, min_eur: 150, max_eur: 150, early_bird_deadline: '2026-11-30' },
      prizes_summary: {
        first_place_eur: 2000,
        total_eur: 10000,
        has_women_prizes: true,
        women_first_prize_eur: 200,
        women_prizes_total_eur: 400,
        women_itemized_amounts: [200, 200],
        has_elo_category_prizes: true,
      },
      offers: {
        free_entry_titles: ['gm', 'WIM'],
        free_entry_min_elo: 2400,
        free_entry_women_min_elo: 2300,
        discount_categories: ['youth'],
        has_hotel_discounts_for_all: true,
        summary: 'Δωρεάν για GM',
        original_text: 'GM gratis',
      },
      verification: { status: 'verified', checks_passed: 10, checks_failed: 0, flags: [] },
      links: { brochure_url: 'https://example.org/roma.pdf' },
    },
    {
      ...base,
      id: 'blitz-gr',
      title: 'Blitz, Athens; "Night"',
      location: { country_code: 'GR', city: 'Αθήνα' },
      dates: { start_date: '2026-12-19', end_date: '2026-12-20', time_control_category: 'blitz' },
      entry_fee_summary: { is_free_for_all: true },
      offers: {},
      verification: { status: 'needs_review', flags: ['currency:prizes_assumed_local'] },
    },
    {
      ...base,
      id: 'women-us',
      title: 'US Women Open',
      eligibility: { open_to_public: true, gender_restriction: 'women_only' },
      location: { country_code: 'US' },
      dates: { start_date: '2027-01-10', end_date: '2027-01-15' },
      sections: [{ name: 'Open', prize_first_place_eur: 3000 }],
    },
    { ...base, id: 'month-only', title: 'Summer Festival', location: { country_code: 'HK' }, dates: { start_date: '2027-07', end_date: '2027-07' } },
  ];
  const { tournaments } = parseOtbCatalog(RAW_D);
  const byId = (id: string) => tournaments.find((t) => t.id === id)!;
  const profile = (p: Partial<OtbProfile>): OtbProfile => ({ myElo: null, myTitle: null, isWoman: false, ...p });
  const ids = (f: Partial<OtbFilters>, fav?: Set<string>) =>
    filterOtbTournaments(tournaments, { ...DEFAULT_OTB_FILTERS, ...f }, fav).map((t) => t.id);

  it('parses schema 2.4 offers, verification and women prizes, and stays safe on 2.3 records', () => {
    const roma = byId('roma');
    expect(roma.offers.free_entry_titles).toEqual(['GM', 'WIM']);
    expect(roma.offers.has_hotel_discounts_for_all).toBe(true);
    expect(roma.verification).toEqual({ status: 'verified', flags: [] });
    expect(roma.prizes_summary.women_itemized_amounts).toEqual([200, 200]);
    expect(byId('blitz-gr').verification.status).toBe('needs_review');
    const old = byId('month-only');
    expect(old.verification).toEqual({ status: null, flags: [] });
    expect(old.offers.free_entry_titles).toEqual([]);
    expect(old.offers.has_hotel_discounts_for_all).toBeNull();
    expect(freeAccommodationReason(old, profile({ myTitle: 'GM' }))).toBeNull();
  });

  it('applies the FIDE title hierarchy, women with open titles, and the free-entry reasons', () => {
    // same track: higher title gets everything offered to lower title
    expect(titleQualifies('IM', 'GM', false)).toBe(true);
    expect(titleQualifies('GM', 'IM', false)).toBe(false);
    expect(titleQualifies('CM', 'FM', false)).toBe(true);
    expect(titleQualifies('WIM', 'WGM', true)).toBe(true);
    expect(titleQualifies('WGM', 'WIM', true)).toBe(false);
    // woman with open title: GM >= WGM, IM >= WIM (not WGM); men do not get W-title perks
    expect(titleQualifies('WGM', 'GM', true)).toBe(true);
    expect(titleQualifies('WIM', 'IM', true)).toBe(true);
    expect(titleQualifies('WGM', 'IM', true)).toBe(false);
    expect(titleQualifies('WGM', 'GM', false)).toBe(false);
    // a W-title does not grant open-track perks
    expect(titleQualifies('GM', 'WGM', true)).toBe(false);
    expect(titleQualifies('GM', null, false)).toBe(false);
    expect(profileIsWoman(profile({ myTitle: 'WFM' }))).toBe(true);

    const roma = byId('roma'); // free: GM, WIM, Elo >= 2400, women Elo >= 2300
    expect(freeEntryReason(roma, profile({}))).toBeNull();
    expect(freeEntryReason(roma, profile({ myTitle: 'GM' }))).toBe('title');
    expect(freeEntryReason(roma, profile({ myTitle: 'IM' }))).toBeNull();
    expect(freeEntryReason(roma, profile({ myTitle: 'IM', isWoman: true }))).toBe('title');
    expect(freeEntryReason(roma, profile({ myTitle: 'WGM' }))).toBe('title');
    expect(freeEntryReason(roma, profile({ myElo: 2400 }))).toBe('elo');
    expect(freeEntryReason(roma, profile({ myElo: 2300 }))).toBeNull();
    expect(freeEntryReason(roma, profile({ myElo: 2300, isWoman: true }))).toBe('womenElo');
    expect(freeEntryReason(byId('blitz-gr'), profile({}))).toBe('all');

    expect(ids({ freeForMe: true })).toEqual(['blitz-gr']);
    expect(ids({ freeForMe: true, myElo: 2350, isWoman: true })).toEqual(['roma', 'blitz-gr']);
  });

  it('filters by countries, offers, women prizes, norms, rating-category prizes, short events and favourites', () => {
    expect(ids({ countries: ['GR', 'US'] })).toEqual(['blitz-gr', 'women-us']);
    expect(ids({ hotelDiscountsForAll: true })).toEqual(['roma']);
    expect(ids({ feeDiscounts: true })).toEqual(['roma']);
    expect(ids({ womenPrizes: true })).toEqual(['roma', 'women-us']); // and the women-only tournament
    expect(ids({ normsOnly: true })).toEqual(['roma']);
    expect(ids({ eloCategoryPrizes: true })).toEqual(['roma']);
    expect(tournamentDurationDays(byId('roma'))).toBe(8);
    expect(tournamentDurationDays(byId('month-only'))).toBeNull();
    expect(ids({ shortOnly: true })).toEqual(['blitz-gr']);
    expect(ids({ favoritesOnly: true }, new Set(['women-us']))).toEqual(['women-us']);
    expect(ids({ favoritesOnly: true })).toEqual([]);
    // 1st prize: summary or largest group prize; no-prize ones last, by date
    expect(ids({ sort: 'firstPrize' })).toEqual(['women-us', 'roma', 'blitz-gr', 'month-only']);

    expect(filtersEqual({ ...DEFAULT_OTB_FILTERS, countries: ['GR', 'IT'] }, { ...DEFAULT_OTB_FILTERS, countries: ['IT', 'GR'] })).toBe(true);
    expect(countActiveAdvancedFilters({ ...DEFAULT_OTB_FILTERS, freeForMe: true, shortOnly: true, myTitle: 'GM' })).toBe(2);
  });

  it('maps countries to continents like the index pipeline and summarizes a selection', () => {
    expect(countryContinent('GR')).toBe('EU');
    expect(countryContinent('tr')).toBe('EU');
    expect(countryContinent('IL')).toBe('EU');
    expect(countryContinent('IM')).toBe('EU');
    expect(countryContinent('US')).toBe('NA');
    expect(countryContinent('BR')).toBe('SA');
    expect(countryContinent('HK')).toBe('AS');
    expect(countryContinent('EG')).toBe('AF');
    expect(countryContinent('AU')).toBe('OC');
    expect(countryContinent('XX')).toBeNull();
    const available = ['GR', 'IT', 'US', 'HK'];
    expect(summarizeCountrySelection(['GR', 'IT', 'US'], available)).toEqual({ continents: ['EU', 'NA'], countries: [] });
    expect(summarizeCountrySelection(['GR', 'HK'], available)).toEqual({ continents: ['AS'], countries: ['GR'] });
    expect(summarizeCountrySelection([], available)).toEqual({ continents: [], countries: [] });
  });

  it('flags deadlines within 14 days and builds a valid .ics calendar', () => {
    const roma = byId('roma');
    expect(daysUntil('2026-12-10', '2026-12-05')).toBe(5);
    expect(daysUntil('2027-07', '2026-12-05')).toBeNull();
    expect(upcomingDeadlines(roma, '2026-11-25')).toEqual({ registrationDays: 9, earlyBirdDays: 5 });
    expect(upcomingDeadlines(roma, '2026-12-01')).toEqual({ registrationDays: 3, earlyBirdDays: null });
    expect(upcomingDeadlines(roma, '2026-11-01')).toEqual({ registrationDays: null, earlyBirdDays: null });

    const now = new Date('2026-12-05T10:15:00Z');
    const ics = buildTournamentIcs(roma, { lang: 'en', now })!;
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261206');
    expect(ics).toContain('DTEND;VALUE=DATE:20261214'); // all-day: the day after end date
    expect(ics).toContain('DTSTAMP:20261205T101500Z');
    expect(ics).toContain('UID:roma@otb.ruruchess');
    expect(ics).toContain('LOCATION:Hotel Eurostars\\, Roma\\, Italy');
    expect(ics).toContain('URL:https://example.org/roma.pdf');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3); // tournament + registration deadline + early-bird
    expect(ics.match(/TRIGGER:-P2D/g)).toHaveLength(2);
    expect(ics).toContain('SUMMARY:Registration deadline: Roma Open');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261130');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

    expect(buildTournamentIcs(byId('blitz-gr'), { lang: 'el', now })).toContain(String.raw`SUMMARY:Blitz\, Athens\; "Night"`);
    expect(buildTournamentIcs(byId('month-only'), { lang: 'el', now })).toBeNull();

    // long Greek title: fold every 75 bytes without splitting a character
    const title = 'Ανοιχτό Ατομικό Πρωτάθλημα Αττικής 2027 – Κύπελλο Ακροπόλεως και Φεστιβάλ Γρήγορου Σκακιού';
    const [longT] = parseOtbCatalog([{ ...base, id: 'long', title, dates: { start_date: '2027-01-02' } }]).tournaments;
    const longIcs = buildTournamentIcs(longT, { lang: 'el', now })!;
    for (const line of longIcs.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(longIcs.replace(/\r\n /g, '')).toContain(`SUMMARY:${title}`);
    expect(longIcs).toContain('DTEND;VALUE=DATE:20270103');
  });

  it('detects past and ongoing tournaments relative to today (including month-only dates)', () => {
    const { tournaments } = parseOtbCatalog([
      { id: 'past', title: 'Finished Open', dates: { start_date: '2026-12-01', end_date: '2026-12-06' } },
      { id: 'past-single', title: 'Finished 1-day', dates: { start_date: '2026-12-06' } },
      { id: 'ongoing', title: 'Running Open', dates: { start_date: '2026-12-03', end_date: '2026-12-08' } },
      { id: 'today-only', title: 'Today Blitz', dates: { start_date: '2026-12-07', end_date: '2026-12-07' } },
      { id: 'future', title: 'Next Week', dates: { start_date: '2026-12-10', end_date: '2026-12-15' } },
      { id: 'month-cur', title: 'Dec Month Only', dates: { start_date: '2026-12', end_date: '2026-12' } },
      { id: 'month-past', title: 'Nov Month Only', dates: { start_date: '2026-11', end_date: '2026-11' } },
      { id: 'undated', title: 'TBD Open', dates: {} },
    ]);
    const today = '2026-12-07';
    expect(tournaments.filter((t) => isTournamentPast(t, today)).map((t) => t.id)).toEqual([
      'past',
      'past-single',
      'month-past',
    ]);
    expect(tournaments.filter((t) => isTournamentOngoing(t, today)).map((t) => t.id)).toEqual([
      'ongoing',
      'today-only',
      'month-cur',
    ]);
    // Started hides past + ongoing/starting-today full dates, while keeping future, undated, and month-only current month
    expect(tournaments.filter((t) => isTournamentStarted(t, today)).map((t) => t.id)).toEqual([
      'past',
      'past-single',
      'ongoing',
      'today-only',
      'month-past',
    ]);
    // Normalizes raw FIDE calendar_server.php fragments into styled calendar.php pages
    expect(normalizeBrochureUrl('https://calendar.fide.com/calendar_server.php?id=14762&preview=0')).toBe(
      'https://calendar.fide.com/calendar.php?id=14762',
    );
    expect(normalizeBrochureUrl('https://calendar.fide.com/event_files/22662/Announcement.pdf')).toBe(
      'https://calendar.fide.com/event_files/22662/Announcement.pdf',
    );
    // Skeletal calendar placeholder detection (no fees, prizes, accommodation, or offers)
    const { tournaments: sk } = parseOtbCatalog([
      { id: 'skel', title: 'Save the Date Open', dates: { start_date: '2027-06-01' } },
      { id: 'with-fee', title: 'Fee Open', dates: { start_date: '2027-06-01' }, entry_fee_summary: { min_eur: 40 } },
      { id: 'with-hotel', title: 'Hotel Open', dates: { start_date: '2027-06-01' }, offers: { has_hotel_discounts_for_all: true } },
    ]);
    expect(sk.map((t) => isSkeletalTournament(t))).toEqual([true, false, false]);
  });

  it('builds card prize summaries with total + 1st prize, 1st-only fallback, and non-cash fallback', () => {
    const [totalAndFirst, equalFirst, firstOnly, sectionFirstOnly, nonCashOnly, empty] = parseOtbCatalog([
      {
        ...base,
        id: 'tf',
        title: 'Total and First Open',
        prizes_summary: { total_eur: 10000, first_place_eur: 2000, non_cash_prizes: 'Trophies' },
      },
      {
        ...base,
        id: 'eq',
        title: 'Single Prize Open',
        prizes_summary: { total_eur: 1000, first_place_eur: 1000 },
      },
      {
        ...base,
        id: 'fo',
        title: 'First Only Open',
        prizes_summary: { first_place_eur: 1500 },
      },
      {
        ...base,
        id: 'sfo',
        title: 'Section First Open',
        sections: [
          { name: 'A', prize_first_place_eur: 800 },
          { name: 'B', prize_first_place_eur: 300 },
        ],
      },
      {
        ...base,
        id: 'nc',
        title: 'Trophies Open',
        prizes_summary: { total_eur: 0, first_place_eur: 0, non_cash_prizes: 'Trophies, medals and books' },
      },
      {
        ...base,
        id: 'empty',
        title: 'No Prizes Open',
        prizes_summary: {},
      },
    ]).tournaments;

    expect(cardPrizeSummary(totalAndFirst)).toEqual({ totalEur: 10000, firstEur: 2000, nonCash: null });
    expect(cardPrizeSummary(equalFirst)).toEqual({ totalEur: 1000, firstEur: null, nonCash: null });
    expect(cardPrizeSummary(firstOnly)).toEqual({ totalEur: null, firstEur: 1500, nonCash: null });
    expect(cardPrizeSummary(sectionFirstOnly)).toEqual({ totalEur: null, firstEur: 800, nonCash: null });
    expect(cardPrizeSummary(nonCashOnly)).toEqual({ totalEur: null, firstEur: null, nonCash: 'Trophies, medals and books' });
    expect(cardPrizeSummary(empty)).toBeNull();
  });
});

describe('OTB UX: women-only events, fee for me, women-prize sort, accommodation split', () => {
  const base = { is_tournament_announcement: true, eligibility: { open_to_public: true }, location: { country_code: 'ES' } };
  const RAW_UX = [
    {
      ...base,
      id: 'women-only',
      title: 'Torneo Femenino',
      eligibility: { open_to_public: true, gender_restriction: 'women_only' },
      dates: { start_date: '2027-02-01', end_date: '2027-02-05' },
      entry_fee_summary: { is_free_for_all: true },
      prizes_summary: { first_place_eur: 600, total_eur: 2000 },
      offers: { free_accommodation_min_elo: 1800 },
    },
    {
      ...base,
      id: 'masters',
      title: 'Masters & Open B',
      dates: { start_date: '2027-03-01', end_date: '2027-03-08' },
      entry_fee_summary: { is_free_for_all: false, min_eur: 40, max_eur: 150 },
      prizes_summary: { total_eur: 10000, first_place_eur: 3000, has_women_prizes: true },
      sections: [
        { name: 'Masters', elo_min: 2200, fee_standard_eur: 150, prize_total_eur: 8000, prize_first_place_eur: 3000 },
        { name: 'Open B', elo_max: 2000, fee_min_amount: 40, fee_late_amount: 50, fee_currency: 'EUR', prize_total_eur: 2000, prize_first_place_eur: 500 },
      ],
      offers: { free_entry_titles: ['GM'], free_accommodation_titles: ['GM'], discount_categories: ['youth', 'women', 'early_bird'], discount_min_elo: 2300 },
    },
    {
      ...base,
      id: 'cheap',
      title: 'Cheap Open',
      dates: { start_date: '2027-01-10', end_date: '2027-01-12' },
      entry_fee_summary: { is_free_for_all: false, min_eur: 30, max_eur: 30 },
      prizes_summary: { women_first_prize_eur: 250 },
      offers: { has_hotel_discounts_for_all: true },
    },
    {
      ...base,
      id: 'plain',
      title: 'Plain Open',
      dates: { start_date: '2027-01-05', end_date: '2027-01-06' },
      entry_fee_summary: { is_free_for_all: false, min_eur: 60, max_eur: 60 },
    },
  ];
  const { tournaments } = parseOtbCatalog(RAW_UX);
  const byId = (id: string) => tournaments.find((t) => t.id === id)!;
  const filters = (f: Partial<OtbFilters>): OtbFilters => ({ ...DEFAULT_OTB_FILTERS, ...f });
  const ids = (f: Partial<OtbFilters>) => filterOtbTournaments(tournaments, filters(f)).map((t) => t.id);

  it('never offers a women-only event as free entry or free stay to a player who is not a woman', () => {
    const w = byId('women-only'); // is_free_for_all + free accommodation from Elo 1800
    expect(freeEntryReason(w, filters({ myElo: 1900 }))).toBeNull();
    expect(freeEntryReason(w, filters({}))).toBeNull();
    expect(freeEntryReason(w, filters({ myElo: 1900, isWoman: true }))).toBe('all');
    expect(freeEntryReason(w, filters({ myTitle: 'WFM' }))).toBe('all'); // W-title = woman
    expect(freeAccommodationReason(w, filters({ myElo: 1900 }))).toBeNull();
    expect(freeAccommodationReason(w, filters({ myElo: 1900, isWoman: true }))).toBe('elo');
    expect(ids({ freeForMe: true, myElo: 1900 })).toEqual([]);
    expect(ids({ freeForMe: true, myElo: 1900, isWoman: true })).toEqual(['women-only']);
  });

  it('computes the entry fee for me from the matching sections, free-for-me and discount hints', () => {
    const m = byId('masters');
    expect(hasPersonalFeeContext(DEFAULT_OTB_FILTERS)).toBe(false);
    expect(hasPersonalFeeContext(filters({ ageGroup: 'u18' }))).toBe(true);
    // without profile: general range
    expect(myEntryFee(m, filters({}))).toMatchObject({ kind: 'general', min: 40, max: 150, discounts: [] });
    // Elo 1900: only Open B (<= 2000)
    expect(myEntryFee(m, filters({ myElo: 1900 }))).toMatchObject({ kind: 'mine', min: 40, max: 50, discounts: [] });
    // Elo 2350: only Masters, and high-Elo discount (>= 2300) without amount
    expect(myEntryFee(m, filters({ myElo: 2350 }))).toMatchObject({ kind: 'mine', min: 150, max: 150, discounts: ['high_elo'] });
    // young female player: youth and women discounts; early-bird is not personal
    expect(myDiscountCategories(m, filters({ myElo: 1900, isWoman: true, ageGroup: 'u18' }))).toEqual(['youth', 'women']);
    // GM: free for me, with general range for tooltip
    const gm = myEntryFee(m, filters({ myTitle: 'GM' }));
    expect(gm).toMatchObject({ kind: 'free', freeReason: 'title', min: 0, max: 0 });
    expect(gm.general).toMatchObject({ min: 40, max: 150 });
    // women-only, when not a woman: general fee, not "for you"
    expect(myEntryFee(byId('women-only'), filters({ myElo: 1900 })).kind).toBe('general');
    expect(myEntryFee(byId('women-only'), filters({ isWoman: true })).kind).toBe('free');

    // "Lowest entry fee": without profile, general minimum
    expect(ids({ sort: 'fee' })).toEqual(['women-only', 'cheap', 'masters', 'plain']);
    // with Elo 2350 my own fee counts (150 for Masters); women-only at the end
    expect(ids({ sort: 'fee', myElo: 2350 })).toEqual(['cheap', 'plain', 'masters', 'women-only']);
    // GM: free-for-me first
    expect(ids({ sort: 'fee', myTitle: 'GM' })).toEqual(['masters', 'cheap', 'plain', 'women-only']);
  });

  it('sorts by the highest women prizes, with women-only events and amount-less women prizes', () => {
    expect(tournamentWomenPrizeEur(byId('women-only'))).toBe(600); // 1st prize of the tournament itself
    expect(tournamentWomenPrizeEur(byId('cheap'))).toBe(250);
    expect(tournamentWomenPrizeEur(byId('masters'))).toBeNull(); // has_women_prizes without amount
    expect(ids({ sort: 'womenPrizes' })).toEqual(['women-only', 'cheap', 'masters', 'plain']);
    // general prizes remain separate
    expect(ids({ sort: 'firstPrize' })).toEqual(['masters', 'women-only', 'plain', 'cheap']);
  });

  it('splits free accommodation for me from hotel discounts for everyone', () => {
    expect('accommodationOffers' in DEFAULT_OTB_FILTERS).toBe(false);
    expect(ids({ freeAccommodationForMe: true, myElo: 1900 })).toEqual([]); // GM-only / women-only
    expect(ids({ freeAccommodationForMe: true, myTitle: 'GM' })).toEqual(['masters']);
    expect(ids({ freeAccommodationForMe: true, myElo: 1900, isWoman: true })).toEqual(['women-only']);
    expect(ids({ hotelDiscountsForAll: true })).toEqual(['cheap']);
    expect(ids({ hotelDiscountsForAll: true, myTitle: 'GM' })).toEqual(['cheap']);
  });
});

describe('OTB offers for me: personal filter, best-offers sort, counts', () => {
  const base = { is_tournament_announcement: true, eligibility: { open_to_public: true }, location: { country_code: 'ES' } };
  const fee = (eur: number, early_bird_deadline: string | null = null) => ({ is_free_for_all: false, min_eur: eur, max_eur: eur, early_bird_deadline });
  const RAW_OFFERS = [
    {
      ...base,
      id: 'stay-gm',
      title: 'GM Festival',
      dates: { start_date: '2027-03-01', end_date: '2027-03-08' },
      entry_fee_summary: fee(100, '2027-01-15'),
      prizes_summary: { total_eur: 5000 },
      offers: { free_accommodation_titles: ['GM'], free_entry_titles: ['GM'], discount_categories: ['titled', 'early_bird'], has_hotel_discounts_for_all: true },
    },
    {
      ...base,
      id: 'youth-disc',
      title: 'Youth Discount Open',
      dates: { start_date: '2027-02-01', end_date: '2027-02-03' },
      entry_fee_summary: fee(50, '2026-12-01'), // early-bird expired
      offers: { discount_categories: ['youth'] },
    },
    {
      ...base,
      id: 'hotel-eb',
      title: 'Hotel & Early Open',
      dates: { start_date: '2027-01-20', end_date: '2027-01-22' },
      entry_fee_summary: fee(40, '2027-01-10'),
      offers: { has_hotel_discounts_for_all: true },
    },
    {
      ...base,
      id: 'women-x',
      title: 'Women Cup',
      eligibility: { open_to_public: true, gender_restriction: 'women_only' },
      dates: { start_date: '2027-01-25', end_date: '2027-01-27' },
      entry_fee_summary: fee(30),
      offers: { discount_categories: ['women'], has_hotel_discounts_for_all: true },
    },
    {
      ...base,
      id: 'stay-elo',
      title: 'Elo Stay Open',
      dates: { start_date: '2027-04-01', end_date: '2027-04-09' },
      entry_fee_summary: fee(80),
      prizes_summary: { total_eur: 3000 },
      offers: { free_accommodation_titles: ['WGM', 'IM'], free_accommodation_min_elo: 2450, free_accommodation_women_min_elo: 2250 },
    },
    { ...base, id: 'plain', title: 'Plain Open', dates: { start_date: '2027-01-05', end_date: '2027-01-06' }, entry_fee_summary: fee(60) },
  ];
  const today = '2026-12-05';
  const { tournaments } = parseOtbCatalog(RAW_OFFERS);
  const byId = (id: string) => tournaments.find((t) => t.id === id)!;
  const filters = (f: Partial<OtbFilters>): OtbFilters => ({ ...DEFAULT_OTB_FILTERS, ...f });
  const ids = (f: Partial<OtbFilters>) => filterOtbTournaments(tournaments, filters(f), new Set(), today).map((t) => t.id);

  it('treats early-bird as active only with an explicit deadline that has not passed', () => {
    expect(earlyBirdActive(byId('stay-gm'), today)).toBe(true);
    expect(earlyBirdActive(byId('stay-gm'), '2027-01-15')).toBe(true); // still valid on the same day
    expect(earlyBirdActive(byId('stay-gm'), '2027-01-16')).toBe(false);
    expect(earlyBirdActive(byId('youth-disc'), today)).toBe(false);
    expect(earlyBirdActive(byId('plain'), today)).toBe(false);
    const [monthOnly] = parseOtbCatalog([{ ...base, id: 'm', title: 'M', dates: { start_date: '2027-02-01' }, entry_fee_summary: fee(20, '2027-01') }]).tournaments;
    expect(earlyBirdActive(monthOnly, today)).toBe(false);
  });

  it('scores offers without counting the same benefit twice', () => {
    // 1900: only early-bird + hotel for all, no personal perk
    expect(myOffers(byId('stay-gm'), filters({ myElo: 1900 }), today)).toEqual({
      freeStay: null,
      freeEntry: null,
      discounts: [],
      earlyBird: true,
      hotelForAll: true,
      personal: false,
      score: 2,
    });
    // GM: accommodation +4 and entry +3; titled discount, early-bird, and hotel are not counted again
    expect(myOffers(byId('stay-gm'), filters({ myTitle: 'GM' }), today)).toEqual({
      freeStay: 'title',
      freeEntry: 'title',
      discounts: [],
      earlyBird: false,
      hotelForAll: false,
      personal: true,
      score: 7,
    });
    expect(myOffers(byId('stay-elo'), filters({ myTitle: 'GM' }), today)).toMatchObject({ freeStay: 'title', score: 4 });
    expect(myOffers(byId('stay-elo'), filters({ myElo: 2300, isWoman: true }), today)).toMatchObject({ freeStay: 'womenElo', score: 4 });
    expect(myOffers(byId('women-x'), filters({ myElo: 2300, isWoman: true }), today)).toMatchObject({ discounts: ['women'], hotelForAll: true, personal: true, score: 3 });
    // women-only: nothing for non-women, not even hotel
    expect(myOffers(byId('women-x'), filters({ myElo: 1900 }), today)).toMatchObject({ hotelForAll: false, personal: false, score: 0 });
    expect(myOffers(byId('youth-disc'), filters({ myElo: 1900, ageGroup: 'u18' }), today)).toMatchObject({ discounts: ['youth'], earlyBird: false, personal: true, score: 2 });
  });

  it('filters «offers for me» on personal benefits only', () => {
    expect(ids({ offersForMe: true, myElo: 1900 })).toEqual([]); // hotel / early-bird are not enough
    expect(ids({ offersForMe: true, myTitle: 'GM' })).toEqual(['stay-gm', 'stay-elo']);
    expect(ids({ offersForMe: true, myElo: 2300, isWoman: true })).toEqual(['women-x', 'stay-elo']);
    expect(ids({ offersForMe: true, myElo: 1900, ageGroup: 'u18' })).toEqual(['youth-disc']);
  });

  it('sorts by best offers, then my fee, prizes and date', () => {
    // 1900: tied score 2 -> cheapest first; then 0-score by entry fee; women-only last
    expect(ids({ sort: 'bestOffers', myElo: 1900 })).toEqual(['hotel-eb', 'stay-gm', 'youth-disc', 'plain', 'stay-elo', 'women-x']);
    expect(ids({ sort: 'bestOffers', myTitle: 'GM' })).toEqual(['stay-gm', 'stay-elo', 'hotel-eb', 'youth-disc', 'plain', 'women-x']);
    // same score and entry fee: larger prizes first
    const twins = parseOtbCatalog([
      { ...base, id: 'small', title: 'Small', dates: { start_date: '2027-01-01' }, entry_fee_summary: fee(50), prizes_summary: { total_eur: 500 } },
      { ...base, id: 'big', title: 'Big', dates: { start_date: '2027-02-01' }, entry_fee_summary: fee(50), prizes_summary: { total_eur: 900 } },
    ]).tournaments;
    expect(filterOtbTournaments(twins, filters({ sort: 'bestOffers', myElo: 1900 }), new Set(), today).map((t) => t.id)).toEqual(['big', 'small']);
  });

  it('counts what each personal filter would return and lists the free-stay requirements', () => {
    expect(personalOfferCounts(tournaments, filters({ myElo: 1900 }), new Set(), today)).toEqual({ freeForMe: 0, freeAccommodationForMe: 0, offersForMe: 0 });
    expect(personalOfferCounts(tournaments, filters({ myTitle: 'GM' }), new Set(), today)).toEqual({ freeForMe: 1, freeAccommodationForMe: 2, offersForMe: 2 });
    // counters also follow the remaining filters (e.g. countries)
    expect(personalOfferCounts(tournaments, filters({ myTitle: 'GM', countries: ['GR'] }), new Set(), today)).toEqual({ freeForMe: 0, freeAccommodationForMe: 0, offersForMe: 0 });
    // no rules: flat fields as single-condition rules, with the same text as before
    expect(offerRulesText(freeAccommodationRequirements(tournaments), 'el')).toBe('GM, IM, WGM · Elo ≥ 2450 · γυναίκες Elo ≥ 2250');
    expect(offerRulesText(freeAccommodationRequirements(tournaments), 'en')).toBe('GM, IM, WGM · Elo ≥ 2450 · women Elo ≥ 2250');
  });
});

describe('OTB offer rules: AND inside a rule, OR between rules, limited spots', () => {
  const base = { is_tournament_announcement: true, eligibility: { open_to_public: true }, location: { country_code: 'PH' } };
  const RAW_RULES = [
    {
      // free entry for GMs; free hotel only for the first 10 GMs 2550+ and the first 5 WGMs 2250+
      ...base,
      id: 'carla',
      title: 'Carla Lopez Pichay International Chess Championships',
      dates: { start_date: '2026-12-11', end_date: '2026-12-19' },
      entry_fee_summary: { is_free_for_all: false, min_eur: 50, max_eur: 50 },
      offers: {
        // flat fields as written by the legacy export (OR): must not be read when rules exist
        free_entry_titles: ['GM'],
        free_accommodation_titles: ['GM', 'WGM'],
        free_accommodation_min_elo: 2550,
        free_accommodation_women_min_elo: 2250,
        has_accommodation_offers: true,
        rules: [
          { benefit: 'free_entry', title: 'GM', min_elo: null, women_only: false, limited: false, note: null },
          { benefit: 'free_accommodation', title: 'GM', min_elo: 2550, women_only: false, limited: true, note: 'first 10' },
          { benefit: 'free_accommodation', title: 'WGM', min_elo: 2250, women_only: false, limited: true, note: 'first 5' },
        ],
      },
    },
    {
      // free entry for GMs, for anyone 2400+, and for IMs 2300+
      ...base,
      id: 'yerevan',
      title: 'Yerevan Open',
      location: { country_code: 'AM' },
      dates: { start_date: '2027-04-04', end_date: '2027-04-12' },
      entry_fee_summary: { is_free_for_all: false, min_eur: 40, max_eur: 40 },
      offers: {
        free_entry_titles: ['GM'],
        free_entry_min_elo: 2400,
        rules: [
          { benefit: 'free_entry', title: 'GM' },
          { benefit: 'free_entry', min_elo: 2400 },
          { benefit: 'free_entry', title: 'IM', min_elo: 2300 },
        ],
      },
    },
    {
      // two rules match a GM 2600: the one without a limit wins
      ...base,
      id: 'both',
      title: 'Both Open',
      dates: { start_date: '2027-05-01', end_date: '2027-05-05' },
      offers: {
        rules: [
          { benefit: 'free_accommodation', title: 'GM', limited: true, note: 'first 3' },
          { benefit: 'free_accommodation', min_elo: 2500 },
          { benefit: 'free_accommodation', min_elo: 2200, women_only: true, limited: true, note: 'upon request' },
        ],
      },
    },
    {
      ...base,
      id: 'women-rules',
      title: 'Women Rules Cup',
      eligibility: { open_to_public: true, gender_restriction: 'women_only' },
      dates: { start_date: '2027-06-01', end_date: '2027-06-03' },
      offers: { rules: [{ benefit: 'free_entry', min_elo: 1800 }, { benefit: 'free_accommodation', title: 'GM' }] },
    },
  ];
  const { tournaments } = parseOtbCatalog(RAW_RULES);
  const byId = (id: string) => tournaments.find((t) => t.id === id)!;
  const profile = (p: Partial<OtbProfile>): OtbProfile => ({ myElo: null, myTitle: null, isWoman: false, ...p });
  const filters = (f: Partial<OtbFilters>): OtbFilters => ({ ...DEFAULT_OTB_FILTERS, ...f });

  it('Carla Lopez Pichay: free stay only for GM ≥ 2550 or WGM ≥ 2250, both limited', () => {
    const carla = byId('carla');
    expect(freeAccommodationMatch(carla, profile({ myTitle: 'WFM', myElo: 2300 }))).toBeNull();
    expect(freeAccommodationMatch(carla, profile({ myTitle: 'GM', myElo: 2480 }))).toBeNull();
    expect(freeAccommodationMatch(carla, profile({ myTitle: 'WGM', myElo: 2300 }))).toEqual({ reason: 'titleElo', limited: true, note: 'first 5' });
    expect(freeAccommodationMatch(carla, profile({ myTitle: 'GM', myElo: 2560 }))).toEqual({ reason: 'titleElo', limited: true, note: 'first 10' });
    // without Elo in the profile the "title + Elo" rule does not apply; nor does bare Elo without a title
    expect(freeAccommodationMatch(carla, profile({ myTitle: 'GM' }))).toBeNull();
    expect(freeAccommodationMatch(carla, profile({ myElo: 2600 }))).toBeNull();
    expect(freeAccommodationReason(carla, profile({ myTitle: 'GM', myElo: 2560 }))).toBe('titleElo');
    // free entry applies to every GM, with no limit
    expect(freeEntryMatch(carla, profile({ myTitle: 'GM', myElo: 2480 }))).toEqual({ reason: 'title', limited: false, note: null });
    expect(freeEntryReason(carla, profile({ myTitle: 'WGM', myElo: 2300 }))).toBeNull();
    expect(offerRulesText(offerRulesFor(carla.offers, 'free_accommodation'), 'el')).toBe('GM ≥ 2550 (first 10) · WGM ≥ 2250 (first 5)');
    expect(offerRulesText(offerRulesFor(carla.offers, 'free_entry'), 'en')).toBe('GM');
  });

  it('Yerevan: free entry for GM, or anyone 2400+, or IM 2300+', () => {
    const yerevan = byId('yerevan');
    expect(freeEntryMatch(yerevan, profile({ myTitle: 'IM', myElo: 2250 }))).toBeNull();
    expect(freeEntryMatch(yerevan, profile({ myTitle: 'IM', myElo: 2320 }))).toEqual({ reason: 'titleElo', limited: false, note: null });
    expect(freeEntryMatch(yerevan, profile({ myTitle: 'FM', myElo: 2410 }))).toEqual({ reason: 'elo', limited: false, note: null });
    expect(freeEntryReason(yerevan, profile({ myTitle: 'GM', myElo: 2350 }))).toBe('title');
    expect(freeEntryReason(yerevan, profile({ myTitle: 'FM', myElo: 2390 }))).toBeNull();
    expect(offerRulesText(offerRulesFor(yerevan.offers, 'free_entry'), 'el')).toBe('GM · Elo ≥ 2400 · IM ≥ 2300');
    expect(offerRulesFor(yerevan.offers, 'free_accommodation')).toEqual([]);
  });

  it('prefers a rule without a limit, and marks women-only rules in the text', () => {
    const both = byId('both');
    expect(freeAccommodationMatch(both, profile({ myTitle: 'GM', myElo: 2600 }))).toEqual({ reason: 'elo', limited: false, note: null });
    expect(freeAccommodationMatch(both, profile({ myTitle: 'GM', myElo: 2450 }))).toEqual({ reason: 'title', limited: true, note: 'first 3' });
    expect(freeAccommodationMatch(both, profile({ myElo: 2300, isWoman: true }))).toEqual({ reason: 'womenElo', limited: true, note: 'upon request' });
    expect(freeAccommodationMatch(both, profile({ myElo: 2300 }))).toBeNull();
    expect(offerRulesText(offerRulesFor(both.offers, 'free_accommodation'), 'el')).toBe(
      'GM (first 3) · Elo ≥ 2500 · γυναίκες Elo ≥ 2200 (upon request)',
    );
  });

  it('never matches a women-only event for a player who is not a woman', () => {
    const w = byId('women-rules');
    expect(freeEntryMatch(w, profile({ myElo: 2000 }))).toBeNull();
    expect(freeAccommodationMatch(w, profile({ myTitle: 'GM', myElo: 2600 }))).toBeNull();
    expect(freeEntryMatch(w, profile({ myElo: 2000, isWoman: true }))).toEqual({ reason: 'elo', limited: false, note: null });
    expect(freeAccommodationMatch(w, profile({ myTitle: 'GM', isWoman: true }))).toEqual({ reason: 'title', limited: false, note: null });
  });

  it('parses rules defensively: an unreadable rule is dropped, never widened', () => {
    const [t] = parseOtbCatalog([
      {
        ...base,
        id: 'bad',
        title: 'Bad Rules',
        dates: { start_date: '2027-01-01' },
        offers: {
          rules: [
            { benefit: 'free_meals', title: 'GM' },
            { benefit: 'free_entry', title: 'NM', min_elo: 2300 }, // unknown title: not "everyone 2300+"
            { benefit: 'free_entry' }, // no condition: not "everyone"
            { benefit: 'free_entry', min_elo: 0 },
            { benefit: 'free_entry', title: 'im', min_elo: '2300', limited: 'yes', note: 'x'.repeat(80) },
            'GM free',
          ],
        },
      },
    ]).tournaments;
    expect(t.offers.rules).toEqual([{ benefit: 'free_entry', title: 'IM', min_elo: 2300, women_only: false, limited: false, note: 'x'.repeat(60) }]);
    expect(freeEntryReason(t, profile({ myElo: 2400 }))).toBeNull();
    expect(byId('carla').offers.rules).toHaveLength(3);
  });

  it('carries the limit into the fee for me, the filters and the free-stay requirements', () => {
    const carla = byId('carla');
    const fee = myEntryFee(carla, filters({ myTitle: 'GM', myElo: 2400 }));
    expect([fee.kind, fee.freeReason, fee.freeLimited, fee.freeNote]).toEqual(['free', 'title', false, null]);
    const both = myEntryFee(byId('both'), filters({ myTitle: 'GM', myElo: 2450 }));
    expect([both.kind, both.freeLimited]).toEqual(['general', false]); // accommodation, not entry fee
    const ids = (f: Partial<OtbFilters>) => filterOtbTournaments(tournaments, filters(f)).map((t) => t.id);
    expect(ids({ freeAccommodationForMe: true, myTitle: 'WGM', myElo: 2300 })).toEqual(['carla', 'both']);
    expect(ids({ freeAccommodationForMe: true, myTitle: 'GM', myElo: 2480 })).toEqual(['both']);
    // easiest rule per title across the catalog: GM without Elo beats GM ≥ 2550 (carla), and between the
    // two GMs without Elo, the one with no spot limit (women-rules) beats "first 3" (both)
    expect(offerRulesText(freeAccommodationRequirements(tournaments), 'el')).toBe(
      'GM · WGM ≥ 2250 (first 5) · Elo ≥ 2500 · γυναίκες Elo ≥ 2200 (upon request)',
    );
    expect(offerRulesText(freeAccommodationRequirements([carla, byId('both')]), 'el')).toBe(
      'GM (first 3) · WGM ≥ 2250 (first 5) · Elo ≥ 2500 · γυναίκες Elo ≥ 2200 (upon request)',
    );
    expect(offerRulesText(freeAccommodationRequirements([carla]), 'en')).toBe('GM ≥ 2550 (first 10) · WGM ≥ 2250 (first 5)');
  });

  it('lists a W-title once in the free-stay requirements, with or without the women-only mark', () => {
    // one tournament lists WGM "women only" with no limit, another WGM without that flag with a spot limit
    const { tournaments: two } = parseOtbCatalog([
      { ...base, id: 'w-marked', title: 'Marked Open', dates: { start_date: '2027-01-22', end_date: '2027-01-26' },
        offers: { rules: [
          { benefit: 'free_accommodation', title: 'GM' },
          { benefit: 'free_accommodation', title: 'WGM', women_only: true },
        ] } },
      { ...base, id: 'w-plain', title: 'Plain Open', dates: { start_date: '2027-03-11', end_date: '2027-03-17' },
        offers: { rules: [
          { benefit: 'free_accommodation', title: 'IM', limited: true, note: 'up to 4 nights' },
          { benefit: 'free_accommodation', title: 'WGM', limited: true, note: 'up to 4 nights' },
        ] } },
    ]);
    expect(offerRulesText(freeAccommodationRequirements(two), 'el')).toBe('GM, WGM · IM (up to 4 nights)');
    expect(offerRulesText(freeAccommodationRequirements([two[1]]), 'en')).toBe('IM (up to 4 nights) · WGM (up to 4 nights)');
    // open title or bare Elo with "women only" stays a separate key
    expect(offerRulesText(freeAccommodationRequirements([byId('both'), ...two]), 'el')).toBe(
      'GM, WGM · IM (up to 4 nights) · Elo ≥ 2500 · γυναίκες Elo ≥ 2200 (upon request)',
    );
  });
});

describe('Chess-Results local .xlsx parser (zero external deps)', () => {
  it('parses sharedStrings + deflate worksheet, strips footer, and computes objective stats', () => {
    const sharedStrings = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>Starting rank list</t></si>
  <si><t>Rk.</t></si>
  <si><t>Title</t></si>
  <si><t>Name</t></si>
  <si><t>FideID</t></si>
  <si><t>FED</t></si>
  <si><t>Rtg</t></si>
  <si><t>GM</t></si>
  <si><t>Mastrovasilis, Dimitrios</t></si>
  <si><t>GRE</t></si>
  <si><t>IM</t></si>
  <si><t>Kowalski, Jan &amp; Jr</t></si>
  <si><t>POL</t></si>
  <si><t>WGM</t></si>
  <si><t>Παπαδοπούλου, Άννα</t></si>
  <si><t>Unrated Player</t></si>
  <si><t>BUL</t></si>
  <si><t>You find all details to this tournament under http://chess-results.com/tnr123.aspx</t></si>
</sst>`;

    const sheet1 = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c></row>
    <row r="3">
      <c r="A3" t="s"><v>1</v></c>
      <c r="B3" t="s"><v>2</v></c>
      <c r="C3" t="s"><v>3</v></c>
      <c r="D3" t="s"><v>4</v></c>
      <c r="E3" t="s"><v>5</v></c>
      <c r="F3" t="s"><v>6</v></c>
    </row>
    <row r="4">
      <c r="A4"><v>1</v></c>
      <c r="B4" t="s"><v>7</v></c>
      <c r="C4" t="s"><v>8</v></c>
      <c r="D4"><v>4201850</v></c>
      <c r="E4" t="s"><v>9</v></c>
      <c r="F4"><v>2580</v></c>
    </row>
    <row r="5">
      <c r="A5"><v>2</v></c>
      <c r="B5" t="s"><v>10</v></c>
      <c r="C5" t="s"><v>11</v></c>
      <c r="D5"><v>1100999</v></c>
      <c r="E5" t="s"><v>12</v></c>
      <c r="F5"><v>2420</v></c>
    </row>
    <row r="6">
      <c r="A6"><v>3</v></c>
      <c r="B6" t="s"><v>13</v></c>
      <c r="C6" t="s"><v>14</v></c>
      <c r="D6"><v>4209999</v></c>
      <c r="E6" t="s"><v>9</v></c>
      <c r="F6"><v>2300</v></c>
    </row>
    <row r="7">
      <c r="A7"><v>4</v></c>
      <c r="C7" t="s"><v>15</v></c>
      <c r="E7" t="s"><v>16</v></c>
      <c r="F7"><v>0</v></c>
    </row>
    <row r="9">
      <c r="C9" t="s"><v>17</v></c>
    </row>
  </sheetData>
</worksheet>`;

    const zip = makeMinimalZip([
      { name: 'xl/sharedStrings.xml', content: sharedStrings, deflate: true },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1, deflate: true },
    ]);

    const res = parseChessResultsXlsx(zip, 'startlist.xlsx');
    expect(res.players).toHaveLength(4);
    expect(res.players[0]).toEqual({
      rank: 1,
      title: 'GM',
      name: 'Mastrovasilis, Dimitrios',
      fideId: '4201850',
      rating: 2580,
      fed: 'GRE',
    });
    expect(res.players[1].name).toBe('Kowalski, Jan & Jr');
    expect(res.players[2].name).toBe('Παπαδοπούλου, Άννα');
    expect(res.players[3].rating).toBeNull();

    expect(res.stats).toEqual({
      totalPlayers: 4,
      ratedPlayers: 3,
      avgElo: 2433,
      top10AvgElo: 2433,
      titles: { GM: 1, IM: 1, FM: 0, WGM: 1, WIM: 0, CM: 0, WFM: 0, WCM: 0 },
      federations: 3,
    });
  });

  it('gives a clear error on legacy binary .xls files', () => {
    const legacyXls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(() => parseChessResultsXlsx(legacyXls, 'old.xls')).toThrow(/\.xlsx/i);
  });
});
