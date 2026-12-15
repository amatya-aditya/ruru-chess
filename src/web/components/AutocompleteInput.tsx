/**
 * Lightweight, theme-aware autocomplete input backed by `/api/db/:id/names`.
 * Supports debounced lookup, Greek accent-insensitive & multi-word matching,
 * keyboard navigation (ArrowUp/ArrowDown/Enter/Escape), and mouse selection.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.ts';

export type DictName = 'players' | 'events' | 'sites' | 'annotators';

export interface NameEntry {
  id: number;
  name: string;
  games?: number;
}

/** Local calendar date in standard PGN format (`YYYY.MM.DD`). */
export function todayPgnDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}.${m}.${day}`;
}

export interface AutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  dbId?: string | null;
  kind?: DictName;
  ariaLabel?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  id?: string;
  onSelectExtra?: (entry: NameEntry) => void;
}

export function AutocompleteInput({
  value,
  onChange,
  placeholder,
  dbId,
  kind,
  ariaLabel,
  autoFocus,
  disabled,
  id,
  onSelectExtra,
}: AutocompleteInputProps) {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NameEntry[]>([]);
  const [idx, setIdx] = useState(-1);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const suppressRef = useRef(false);

  const enabled = Boolean(dbId && kind && !disabled);
  const showMenu = enabled && focused && open && items.length > 0;

  useLayoutEffect(() => {
    if (!showMenu) {
      setPos(null);
      return;
    }
    const update = () => {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 10;
      const above = r.top - 10;
      if (below >= 160 || below >= above) {
        setPos({ left: r.left, width: r.width, top: r.bottom + 2, maxH: Math.max(100, Math.min(220, below)) });
      } else {
        setPos({ left: r.left, width: r.width, bottom: window.innerHeight - r.top + 2, maxH: Math.max(100, Math.min(220, above)) });
      }
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [showMenu, items.length]);

  useEffect(() => {
    if (!enabled || !focused) {
      setOpen(false);
      return;
    }
    if (suppressRef.current) {
      suppressRef.current = false;
      return;
    }
    const reqId = ++seqRef.current;
    const trimmed = value.trim();
    const query = trimmed === '?' || trimmed === '-' ? '' : value;
    const t = setTimeout(() => {
      api
        .get<NameEntry[]>(`/api/db/${dbId}/names?kind=${kind}&q=${encodeURIComponent(query)}&limit=12&recent=1`)
        .then((res) => {
          if (seqRef.current !== reqId) return;
          const list = Array.isArray(res) ? res : [];
          setItems(list);
          setIdx(-1);
          const onlyExact = list.length === 1 && list[0].name === value && query.trim() !== '';
          setOpen(list.length > 0 && !onlyExact);
        })
        .catch(() => {
          if (seqRef.current !== reqId) return;
          setItems([]);
          setOpen(false);
        });
    }, 120);
    return () => clearTimeout(t);
  }, [enabled, focused, dbId, kind, value]);

  const pick = (item: NameEntry) => {
    suppressRef.current = true;
    onChange(item.name);
    onSelectExtra?.(item);
    setOpen(false);
    setIdx(-1);
  };

  return (
    <div className="ac-wrap">
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        disabled={disabled}
        autoComplete="off"
        role={enabled ? 'combobox' : undefined}
        aria-autocomplete={enabled ? 'list' : undefined}
        aria-expanded={enabled ? showMenu : undefined}
        aria-controls={enabled && showMenu ? listId : undefined}
        onFocus={() => {
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          setOpen(false);
          setIdx(-1);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (enabled) setFocused(true);
        }}
        onKeyDown={(e) => {
          if (!enabled) return;
          if (e.key === 'ArrowDown') {
            if (!items.length) return;
            e.preventDefault();
            if (!open) {
              setOpen(true);
              setIdx(0);
            } else {
              setIdx((i) => (i + 1) % items.length);
            }
          } else if (e.key === 'ArrowUp') {
            if (!showMenu) return;
            e.preventDefault();
            setIdx((i) => (i <= 0 ? items.length - 1 : i - 1));
          } else if (e.key === 'Enter' && showMenu && idx >= 0 && idx < items.length) {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopPropagation();
            pick(items[idx]);
          } else if (e.key === 'Escape' && showMenu) {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopPropagation();
            setOpen(false);
            setIdx(-1);
          }
        }}
      />
      {showMenu &&
        pos &&
        createPortal(
          <div
            id={listId}
            className="ac-menu"
            role="listbox"
            style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
          >
            {items.map((item, i) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={i === idx}
                className={`ac-item${i === idx ? ' on' : ''}`}
                onMouseEnter={() => setIdx(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(item);
                }}
              >
                <span className="ac-name">{item.name}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
