// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * SearchSelect: unified searchable combobox (ARIA 1.2) for MapX.
 * Supports single selection (`multiple={false}`, default) and multiple
 * selection with removable chips (`multiple={true}`), backed by either fixed
 * local `options` (capped to `maxShown`) or async server `search` (debounced
 * 200 ms with AbortController). The listbox renders in the document flow so a
 * FloatingWindow never clips it.
 */
import { ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';

import { useI18n } from '@/i18n/context';
import { focusRing, itemHighlight } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { FieldError } from './form-fields';

export interface SearchSelectOption {
  value: string;
  label: string;
  /** Optional secondary detail (column type, project id, ISO code, description). */
  meta?: string;
}

interface SearchSelectBaseProps {
  id?: string;
  label: string;
  /** Fixed local options, filtered as the user types. */
  options?: readonly SearchSelectOption[];
  /** Server options for a query (debounced; `signal` aborts stale requests). */
  search?: (text: string, signal: AbortSignal) => Promise<SearchSelectOption[]>;
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** Maximum matches listed at once (default 50). */
  maxShown?: number;
  className?: string;
}

export interface SingleSearchSelectProps extends SearchSelectBaseProps {
  multiple?: false;
  /** Selected value: either a value string or a full option (for server-backed pickers). */
  value: string | SearchSelectOption | null;
  onChange: (value: string, option: SearchSelectOption | null) => void;
  clearable?: boolean;
  clearLabel?: string;
}

export interface MultiSearchSelectProps extends SearchSelectBaseProps {
  multiple: true;
  value: readonly SearchSelectOption[];
  onChange: (value: SearchSelectOption[]) => void;
}

export type SearchSelectProps = SingleSearchSelectProps | MultiSearchSelectProps;

const DEBOUNCE_MS = 200;

type Remote = { state: 'idle' } | { state: 'done'; text: string; options: SearchSelectOption[] };

export function SearchSelect(props: SearchSelectProps) {
  const {
    id: givenId,
    label,
    options = [],
    search,
    placeholder,
    hint,
    error,
    disabled = false,
    maxShown = 50,
    className,
  } = props;
  const isMulti = props.multiple === true;

  const { t, language } = useI18n();
  const autoId = useId();
  const id = givenId ?? autoId;
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Remote>({ state: 'idle' });

  // Async server search when open, debounced and aborted on newer input.
  useEffect(() => {
    if (!search || !open || disabled) return;
    const abort = new AbortController();
    const asked = text.trim();
    const timer = setTimeout(() => {
      search(asked, abort.signal).then(
        (found) =>
          !abort.signal.aborted && setRemote({ state: 'done', text: asked, options: found }),
        () => !abort.signal.aborted && setRemote({ state: 'done', text: asked, options: [] }),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [search, open, text, disabled]);

  const singleSelected = useMemo<SearchSelectOption | null>(() => {
    if (isMulti) return null;
    const v = props.value;
    if (!v) return null;
    if (typeof v === 'object') return v;
    return options.find((o) => o.value === v) ?? { value: v, label: v };
  }, [isMulti, props.value, options]);

  const multiValues = useMemo<readonly SearchSelectOption[]>(
    () => (isMulti ? props.value : []),
    [isMulti, props.value],
  );

  const chosen = useMemo(() => new Set(multiValues.map((v) => v.value)), [multiValues]);
  const fresh = remote.state === 'done' && remote.text === text.trim();

  const allMatches = useMemo(() => {
    const q = text.trim().toLocaleLowerCase(language);
    const fixed = options.filter(
      (o) =>
        !q ||
        o.label.toLocaleLowerCase(language).includes(q) ||
        o.value.toLocaleLowerCase(language).includes(q) ||
        (o.meta?.toLocaleLowerCase(language).includes(q) ?? false),
    );
    const found = fresh ? remote.options : [];
    const seen = new Set<string>();
    return [...fixed, ...found].filter((o) => {
      if ((isMulti && chosen.has(o.value)) || seen.has(o.value)) return false;
      seen.add(o.value);
      return true;
    });
  }, [options, remote, fresh, text, chosen, isMulti, language]);

  const matches = useMemo(() => allMatches.slice(0, maxShown), [allMatches, maxShown]);
  const current = Math.min(active, Math.max(matches.length - 1, 0));
  const optionId = (i: number) => `${id}-option-${i}`;

  useEffect(() => {
    if (open) listRef.current?.children.item(current)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current]);

  const pick = (opt: SearchSelectOption) => {
    if (props.multiple) {
      props.onChange([...props.value, opt]);
      setText('');
      setActive(0);
    } else {
      props.onChange(opt.value, opt);
      setText('');
      setActive(0);
      setOpen(false);
    }
  };

  const removeChip = (opt: SearchSelectOption) => {
    if (!props.multiple) return;
    props.onChange(props.value.filter((v) => v.value !== opt.value));
    inputRef.current?.focus();
  };

  const clearSingle = () => {
    if (props.multiple) return;
    props.onChange('', null);
    setText('');
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      const n = matches.length;
      if (n) setActive((current + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = open ? matches[current] : undefined;
      if (o) pick(o);
      else setOpen(true);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setText('');
    } else if (e.key === 'Backspace' && !text && props.multiple) {
      const last = props.value.at(-1);
      if (last) removeChip(last);
    }
  };

  const busy = Boolean(search) && open && !fresh;
  const status = !open
    ? ''
    : busy
      ? t('app_picker_searching')
      : allMatches.length > matches.length
        ? t('app_picker_showing', { shown: matches.length, total: allMatches.length })
        : matches.length
          ? t('app_picker_results', { count: matches.length })
          : t('app_picker_none');

  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

  const displayValue = isMulti ? text : open ? text : (singleSelected?.label ?? '');
  const effectivePlaceholder = isMulti
    ? (placeholder ?? t('app_picker_type'))
    : singleSelected
      ? singleSelected.label
      : (placeholder ?? t('app_picker_type'));

  return (
    <div
      data-slot="search-select"
      className={cn('flex flex-col gap-1', className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setText('');
        }
      }}>
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>

      <div
        onClick={(e) => {
          if (!disabled && e.target === e.currentTarget) inputRef.current?.focus();
        }}
        className={cn(
          'flex min-h-9 flex-wrap items-center gap-1 rounded-[5px] border bg-background px-1.5 py-1',
          'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
          error ? 'border-destructive' : 'border-input',
          disabled && 'opacity-50',
        )}>
        {isMulti && multiValues.length > 0 && (
          <ul aria-label={t('app_picker_chosen', { label })} className="contents">
            {multiValues.map((v) => (
              <li
                key={v.value}
                className="inline-flex max-w-full items-center gap-1 rounded-[5px] border border-input bg-surface-faded ps-2 text-control">
                <span dir="auto" className="truncate" title={v.meta ?? v.label}>
                  {v.label}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={t('app_picker_remove', { label: v.label })}
                  onClick={() => removeChip(v)}
                  className={cn(
                    'inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-muted-foreground hover:bg-surface-contrast hover:text-foreground',
                    focusRing,
                  )}>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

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
          aria-activedescendant={open && matches.length ? optionId(current) : undefined}
          aria-describedby={described}
          aria-invalid={error ? true : undefined}
          placeholder={effectivePlaceholder}
          value={displayValue}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setActive(0);
            }
          }}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 text-control text-foreground outline-hidden placeholder:text-muted-foreground"
        />

        {!isMulti && (props.clearable ?? true) && singleSelected && !disabled && (
          <button
            type="button"
            aria-label={props.clearLabel ?? t('app_picker_remove', { label: singleSelected.label })}
            onMouseDown={(e) => e.preventDefault()}
            onClick={clearSingle}
            className={cn(
              'inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground',
              focusRing,
            )}>
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}

        {!isMulti && (
          <span aria-hidden="true" className="pointer-events-none pe-1 text-muted-foreground">
            <ChevronDown className="size-4" />
          </span>
        )}
      </div>

      {open && matches.length > 0 && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          className="flex max-h-56 flex-col overflow-y-auto rounded-[5px] border border-input bg-popover p-1 text-control shadow-sm">
          {matches.map((o, i) => {
            const isSelected = !isMulti && singleSelected?.value === o.value;
            return (
              <li
                key={o.value}
                id={optionId(i)}
                role="option"
                aria-selected={isMulti ? i === current : isSelected}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onPointerMove={() => setActive(i)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5',
                  i === current && itemHighlight,
                  isSelected && 'text-link',
                )}>
                <span dir="auto" className="truncate">
                  {o.label}
                </span>
                {o.meta && (
                  <span className="shrink-0 font-mono text-meta text-muted-foreground">
                    {o.meta}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <p
          role="status"
          className={
            busy || (matches.length === 0 && text.trim() !== '')
              ? 'text-meta text-muted-foreground'
              : 'sr-only'
          }>
          {status}
        </p>
      )}

      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
