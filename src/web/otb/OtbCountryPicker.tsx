/**
 * "Countries / Regions" button with popover: country search (Greek, English, ISO, accent-insensitive),
 * bulk selection by continent, and multi-select countries with tournament counts. Empty selection = worldwide.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Globe, Search, X } from 'lucide-react';
import { intlLocale, type AppLang } from '../../core/lang.ts';
import {
  OTB_CONTINENTS,
  countryContinent,
  countryDisplayName,
  normalizeSearchText,
  summarizeCountrySelection,
  type OtbContinent,
} from '../../core/otb.ts';
import { L } from '../i18n.ts';

export function continentLabel(c: OtbContinent | null): string {
  switch (c) {
    case 'EU':
      return L('Ευρώπη', 'Europe');
    case 'NA':
      return L('Β. Αμερική', 'North America');
    case 'SA':
      return L('Ν. Αμερική', 'South America');
    case 'AS':
      return L('Ασία', 'Asia');
    case 'AF':
      return L('Αφρική', 'Africa');
    case 'OC':
      return L('Ωκεανία', 'Oceania');
    default:
      return L('Άλλες', 'Other');
  }
}

/** "Worldwide", "Europe", "Europe + Asia", "Greece", or "4 countries". */
export function countrySelectionLabel(selected: string[], available: string[], lang: AppLang): string {
  if (!selected.length) return L('Όλος ο κόσμος', 'Whole world');
  const { continents, countries } = summarizeCountrySelection(selected, available);
  if (continents.length && !countries.length) return continents.map(continentLabel).join(' + ');
  if (!continents.length && countries.length === 1) return countryDisplayName(countries[0], lang);
  return L(`${selected.length} χώρες`, `${selected.length} countries`);
}

interface Props {
  items: Array<{ code: string; count: number }>;
  selected: string[];
  lang: AppLang;
  onChange: (next: string[]) => void;
  /** applies the selection (along with other filters) and closes */
  onApply: (next: string[]) => void;
}

export function OtbCountryPicker({ items, selected, lang, onChange, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const sel = useMemo(() => new Set(selected), [selected]);
  const available = useMemo(() => items.map((i) => i.code), [items]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const continents = useMemo(
    () =>
      OTB_CONTINENTS.map((c) => {
        const rows = items.filter((i) => countryContinent(i.code) === c);
        return { c, codes: rows.map((r) => r.code), count: rows.reduce((s, r) => s + r.count, 0) };
      }).filter((g) => g.codes.length > 0),
    [items],
  );

  const groups = useMemo(() => {
    const q = normalizeSearchText(query.trim());
    const match = (code: string) =>
      !q ||
      normalizeSearchText(`${countryDisplayName(code, lang)} ${countryDisplayName(code, 'el')} ${countryDisplayName(code, 'en')} ${code}`).includes(q);
    const byName = (a: { code: string }, b: { code: string }) =>
      countryDisplayName(a.code, lang).localeCompare(countryDisplayName(b.code, lang), intlLocale(lang));
    return [...OTB_CONTINENTS, null]
      .map((c) => ({
        c,
        rows: items.filter((i) => countryContinent(i.code) === c && match(i.code)).sort(byName),
      }))
      .filter((g) => g.rows.length > 0);
  }, [items, query, lang]);

  const toggleCodes = (codes: string[]) => {
    const allOn = codes.every((code) => sel.has(code));
    onChange(allOn ? selected.filter((code) => !codes.includes(code)) : [...new Set([...selected, ...codes])]);
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // prevent submitting the search form
    const first = groups[0]?.rows[0];
    if (query.trim() && first) toggleCodes([first.code]);
  };

  const selectedTournaments = items.reduce((s, i) => s + (sel.has(i.code) ? i.count : 0), 0);

  return (
    <div className="otb-region-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`otb-region-btn${selected.length ? ' active' : ''}${open ? ' open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={L('Χώρες / Περιοχές', 'Countries / Regions')}
      >
        <Globe size={15} />
        <span className="otb-region-label">{countrySelectionLabel(selected, available, lang)}</span>
        <ChevronDown size={14} />
      </button>

      {open && (
        <div className="otb-region-pop" role="dialog" aria-label={L('Χώρες / Περιοχές', 'Countries / Regions')}>
          <div className="otb-region-search">
            <Search size={14} />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder={L('Αναζήτηση χώρας (Ελλάδα, Spain, DE…)', 'Search country (Greece, Ελλάδα, DE…)')}
              aria-label={L('Αναζήτηση χώρας', 'Search country')}
            />
            {query && (
              <button type="button" className="otb-clear-x" onClick={() => setQuery('')} aria-label={L('Καθαρισμός', 'Clear')}>
                <X size={13} />
              </button>
            )}
          </div>

          <div className="otb-region-continents">
            {continents.map((g) => {
              const n = g.codes.filter((code) => sel.has(code)).length;
              const state = n === 0 ? '' : n === g.codes.length ? ' on' : ' partial';
              return (
                <button
                  key={g.c}
                  type="button"
                  className={`otb-region-cont${state}`}
                  aria-pressed={n === g.codes.length}
                  onClick={() => toggleCodes(g.codes)}
                  title={L('Επιλογή / αποεπιλογή όλης της ηπείρου', 'Select / clear the whole continent')}
                >
                  {continentLabel(g.c)}
                  <small>{g.count}</small>
                </button>
              );
            })}
          </div>

          <div className="otb-region-list">
            {groups.map((g) => (
              <div key={g.c ?? 'other'} className="otb-region-group">
                <div className="otb-region-group-head">{continentLabel(g.c)}</div>
                {g.rows.map((row) => (
                  <label key={row.code} className={`otb-region-row${sel.has(row.code) ? ' on' : ''}`}>
                    <input type="checkbox" checked={sel.has(row.code)} onChange={() => toggleCodes([row.code])} />
                    <span className="otb-region-name">{countryDisplayName(row.code, lang)}</span>
                    <span className="otb-region-code">{row.code}</span>
                    <span className="otb-region-count">{row.count}</span>
                  </label>
                ))}
              </div>
            ))}
            {groups.length === 0 && <div className="otb-region-empty">{L('Καμία χώρα με αυτό το όνομα', 'No matching country')}</div>}
          </div>

          <div className="otb-region-foot">
            <button
              type="button"
              className="otb-btn-ghost"
              onClick={() => {
                onApply([]);
                setOpen(false);
              }}
            >
              <Globe size={13} />
              {L('Όλος ο κόσμος', 'Whole world')}
            </button>
            <button
              type="button"
              className="otb-btn-ghost"
              disabled={!selected.length && !query}
              onClick={() => {
                onChange([]);
                setQuery('');
              }}
            >
              {L('Καθαρισμός', 'Clear')}
            </button>
            {selected.length > 0 && (
              <span className="otb-region-sum">
                {L(
                  `${selected.length} ${selected.length === 1 ? 'χώρα' : 'χώρες'} · ${selectedTournaments} τουρνουά`,
                  `${selected.length} ${selected.length === 1 ? 'country' : 'countries'} · ${selectedTournaments} events`,
                )}
              </span>
            )}
            <button
              type="button"
              className="primary"
              onClick={() => {
                onApply(selected);
                setOpen(false);
              }}
            >
              {L('Εφαρμογή', 'Apply')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
