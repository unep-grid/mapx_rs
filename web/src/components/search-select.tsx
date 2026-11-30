// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * SearchSelect: single-value searchable combobox (ARIA 1.2) for long or
 * dynamic option lists (e.g. view attributes with hundreds of columns, source
 * layers, countries). Renders its listbox in the document flow so a
 * FloatingWindow never clips it, and matches the MapX field grammar.
 */
import { ChevronDown, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';

import { focusRing, itemHighlight } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface SearchSelectOption {
  value: string;
  label: string;
  meta?: string;
}

export interface SearchSelectProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SearchSelectOption[];
  placeholder?: string;
  emptyText?: string;
  clearLabel?: string;
  clearable?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
}

export function SearchSelect({
  id: givenId,
  label,
  value,
  onChange,
  options,
  placeholder = '',
  emptyText = 'No matching options',
  clearLabel = 'Clear selection',
  clearable = true,
  hint,
  error,
  disabled = false,
  className,
}: SearchSelectProps) {
  const autoId = useId();
  const id = givenId ?? autoId;
  const listId = `${id}-list`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.meta?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  const safeActive = filtered.length > 0 ? Math.min(active, filtered.length - 1) : -1;

  const pick = (opt: SearchSelectOption) => {
    onChange(opt.value);
    setQuery('');
    setOpen(false);
  };

  const clear = () => {
    onChange('');
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
      } else if (filtered.length > 0) {
        setActive((i) => (i + 1) % filtered.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && filtered.length > 0) {
        setActive((i) => (i - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === 'Enter' && open && safeActive >= 0) {
      const opt = filtered[safeActive];
      if (opt) {
        e.preventDefault();
        pick(opt);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setQuery('');
    }
  };

  const displayValue = open ? query : (selected?.label ?? value);

  return (
    <div data-slot="search-select" className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      <div
        className={cn(
          'relative flex h-9 items-center rounded-[5px] border bg-background text-body text-foreground',
          error ? 'border-destructive' : 'border-input',
          disabled && 'opacity-50',
        )}
        onBlur={(e) => {
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) {
            setOpen(false);
            setQuery('');
          }
        }}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && safeActive >= 0 ? `${listId}-opt-${safeActive}` : undefined
          }
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          placeholder={selected ? selected.label : placeholder}
          value={displayValue}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setQuery('');
              setActive(0);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent px-2 text-body text-foreground outline-hidden placeholder:text-muted-foreground',
            focusRing,
          )}
        />
        {clearable && value && !disabled && (
          <button
            type="button"
            aria-label={clearLabel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className={cn(
              'me-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground',
              focusRing,
            )}>
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}
        <span aria-hidden="true" className="pointer-events-none pe-2 text-muted-foreground">
          <ChevronDown className="size-4" />
        </span>
      </div>

      {open && !disabled && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="max-h-52 overflow-y-auto rounded-[5px] border border-input bg-popover p-1 text-small shadow-sm">
          {filtered.length === 0 ? (
            <li role="status" className="px-2 py-1.5 text-muted-foreground">
              {emptyText}
            </li>
          ) : (
            filtered.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === safeActive;
              return (
                <li
                  key={opt.value}
                  id={`${listId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(opt);
                  }}
                  onMouseEnter={() => setActive(idx)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5',
                    isActive && itemHighlight,
                    isSelected && 'text-link',
                  )}>
                  <span className="truncate">{opt.label}</span>
                  {opt.meta && (
                    <span className="shrink-0 font-mono text-meta text-muted-foreground">
                      {opt.meta}
                    </span>
                  )}
                </li>
              );
            })
          )}
        </ul>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-small text-destructive">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-small text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
