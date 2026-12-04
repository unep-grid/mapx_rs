// SPDX-License-Identifier: GPL-3.0-or-later
import { Ban } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type * as React from 'react';

import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface SymbolOption {
  id: string;
  /** Image of the symbol (an SVG of the MapX sprites). */
  src: string;
}

export interface SymbolPickerProps {
  /** Accessible name (e.g. "Symbol of rule 2"). */
  label: string;
  /** Chosen symbol id; empty: none. */
  value: string;
  symbols: readonly SymbolOption[];
  onChange: (id: string) => void;
  disabled?: boolean;
  className?: string;
}

/** Symbols drawn at once in the grid: a search narrows the rest. */
const SHOWN = 240;
const COLUMNS = 8;

const cell = cn(
  'flex size-9 items-center justify-center rounded-[4px] border border-transparent hover:bg-accent',
  'aria-selected:border-ring aria-selected:bg-accent',
  focusRing,
);

/**
 * A map symbol (icon of points, pattern of polygons), or none: a square that
 * opens a searchable grid. The grid is one tab stop; arrow keys, Home and
 * End move in it, Enter or a click chooses (WAI-ARIA grid-like listbox).
 */
export function SymbolPicker({
  label,
  value,
  symbols,
  onChange,
  disabled,
  className,
}: SymbolPickerProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const grid = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? symbols.filter((s) => s.id.toLowerCase().includes(q)) : symbols;
    return list.slice(0, SHOWN);
  }, [symbols, query]);
  // The first cell is "none".
  const ids = useMemo(() => ['', ...shown.map((s) => s.id)], [shown]);
  const current = symbols.find((s) => s.id === value);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  const focusCell = (i: number) => {
    const next = Math.max(0, Math.min(ids.length - 1, i));
    setActive(next);
    grid.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    };
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    if (e.key in moves) {
      e.preventDefault();
      const step = moves[e.key] ?? 0;
      focusCell(active + (rtl && Math.abs(step) === 1 ? -step : step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusCell(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusCell(ids.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(ids[active] ?? '');
    }
  };

  const name = `${label}: ${current ? current.id : t('ui_symbol_none')}`;
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setQuery('');
          setActive(Math.max(0, ids.indexOf(value)));
        }
      }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="symbol-picker"
          aria-label={name}
          title={name}
          disabled={disabled}
          className={cn(
            'inline-flex size-9 shrink-0 items-center justify-center rounded-[5px] border border-border bg-background transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
            focusRing,
            className,
          )}>
          {current ? (
            <img src={current.src} alt="" className="size-5 object-contain" />
          ) : (
            <Ban aria-hidden="true" className="size-4 text-muted-foreground" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-col gap-2 p-3">
        <Input
          aria-label={t('ui_symbol_search')}
          placeholder={t('ui_symbol_search')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              focusCell(active);
            }
          }}
          className="h-8"
        />
        <div
          ref={grid}
          role="listbox"
          aria-label={label}
          onKeyDown={onKey}
          className="grid max-h-64 grid-cols-8 gap-0.5 overflow-y-auto">
          {ids.map((id, i) => {
            const symbol = shown[i - 1];
            return (
              <div
                key={id || 'none'}
                role="option"
                data-index={i}
                aria-selected={id === value}
                aria-label={id || t('ui_symbol_none')}
                title={id || t('ui_symbol_none')}
                tabIndex={i === active ? 0 : -1}
                onClick={() => choose(id)}
                onFocus={() => setActive(i)}
                className={cell}>
                {symbol ? (
                  <img src={symbol.src} alt="" loading="lazy" className="size-5 object-contain" />
                ) : (
                  <Ban aria-hidden="true" className="size-4 text-muted-foreground" />
                )}
              </div>
            );
          })}
        </div>
        {shown.length === 0 && (
          <p className="text-small text-muted-foreground">{t('ui_symbol_no_match')}</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
