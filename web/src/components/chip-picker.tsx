// SPDX-License-Identifier: GPL-3.0-or-later
// A multiple choice that scales (docs/design.md, "Form fields"; legacy
// selectize with remove buttons): the choices made as removable chips in
// the field, then a search box. Typing lists matches from fixed options
// (access groups) and from the server (`search`: projects, users), a few
// at a time, never the whole list. ARIA 1.2 combobox: the input owns a
// listbox (arrows move, Enter picks, Escape closes); Backspace in an empty
// box removes the last chip. The list sits in the flow below the field, so
// a window never clips it.
import { X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';

import { FieldError } from './form-fields';

export interface PickerOption {
  id: string;
  label: string;
  /** A second line (a project id, a group's meaning). */
  hint?: string;
}

export interface ChipPickerProps {
  label: string;
  value: readonly PickerOption[];
  onChange: (value: PickerOption[]) => void;
  /** Fixed options, filtered by the text typed. */
  options?: readonly PickerOption[];
  /** Server options for a text (debounced; `signal` aborts a stale one). */
  search?: (text: string, signal: AbortSignal) => Promise<PickerOption[]>;
  hint?: string;
  error?: string;
  placeholder?: string;
  /** One choice at most: picking replaces it (a source layer). */
  single?: boolean;
  /** At most this many matches listed (a long fixed list: type to narrow). */
  maxShown?: number;
}

const DEBOUNCE_MS = 200;

/** The server's answer, with the text it answers (a newer text makes it stale). */
type Remote = { state: 'idle' } | { state: 'done'; text: string; options: PickerOption[] };

export function ChipPicker({
  label,
  value,
  onChange,
  options = [],
  search,
  hint,
  error,
  placeholder,
  single = false,
  maxShown = 50,
}: ChipPickerProps) {
  const { t, language } = useI18n();
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Remote>({ state: 'idle' });

  // The server is asked once the list is open, after a pause in typing.
  useEffect(() => {
    if (!search || !open) return;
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
  }, [search, open, text]);

  const fresh = remote.state === 'done' && remote.text === text.trim();
  const chosen = useMemo(() => new Set(value.map((v) => v.id)), [value]);
  const allMatches = useMemo(() => {
    const q = text.trim().toLocaleLowerCase(language);
    const fixed = options.filter(
      (o) =>
        !q ||
        o.label.toLocaleLowerCase(language).includes(q) ||
        o.id.toLocaleLowerCase(language).includes(q),
    );
    // Only the answer to the text shown: an older one is never listed nor picked.
    const found = fresh ? remote.options : [];
    const seen = new Set<string>();
    return [...fixed, ...found].filter((o) => {
      if (chosen.has(o.id) || seen.has(o.id)) return false;
      seen.add(o.id);
      return true;
    });
  }, [options, remote, fresh, text, chosen, language]);
  const matches = useMemo(() => allMatches.slice(0, maxShown), [allMatches, maxShown]);
  const current = Math.min(active, Math.max(matches.length - 1, 0));
  const optionId = (i: number) => `${id}-option-${i}`;
  // The active option stays in sight as the arrows move it.
  useEffect(() => {
    if (open) listRef.current?.children.item(current)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, current]);

  const pick = (o: PickerOption) => {
    onChange(single ? [o] : [...value, o]);
    // One choice made: the list closes (nothing moves under the pointer).
    if (single) setOpen(false);
    setText('');
    setActive(0);
    inputRef.current?.focus();
  };
  const remove = (o: PickerOption) => {
    onChange(value.filter((v) => v.id !== o.id));
    inputRef.current?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Keys confirming an input method's candidate are the method's.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const n = matches.length;
      if (n) setActive((current + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      // Never submits the form from the search box.
      e.preventDefault();
      const o = open ? matches[current] : undefined;
      if (o) pick(o);
      else setOpen(true);
    } else if (e.key === 'Escape' && open) {
      // Closes the list, not the window around it.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Backspace' && !text) {
      const last = value.at(-1);
      if (last) remove(last);
    }
  };

  // Searching: the server's answer to this text is not in yet.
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
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className="flex flex-col gap-1"
      data-slot="chip-picker"
      // Focus leaving the picker (input, chips, list) closes its list.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}>
      <label htmlFor={inputId} className="text-small text-muted-foreground">
        {label}
      </label>
      {/* The field: chips, then the search box (a click anywhere focuses it). */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) inputRef.current?.focus();
        }}
        className={cn(
          'flex min-h-9 flex-wrap items-center gap-1 rounded-[5px] border border-input bg-background px-1.5 py-1',
          'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
          error && 'border-destructive',
        )}>
        {value.length > 0 && (
          <ul aria-label={t('app_picker_chosen', { label })} className="contents">
            {value.map((v) => (
              <li
                key={v.id}
                className="inline-flex max-w-full items-center gap-1 rounded-[5px] border border-input bg-surface-faded ps-2 text-control">
                <span dir="auto" className="truncate" title={v.hint ?? v.label}>
                  {v.label}
                </span>
                <button
                  type="button"
                  aria-label={t('app_picker_remove', { label: v.label })}
                  onClick={() => remove(v)}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-muted-foreground hover:bg-surface-contrast hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches.length ? optionId(current) : undefined}
          aria-describedby={described || undefined}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          placeholder={placeholder ?? t('app_picker_type')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 text-control outline-hidden placeholder:text-muted-foreground"
        />
      </div>
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={label}
        hidden={!open || matches.length === 0}
        className="flex max-h-56 flex-col overflow-y-auto rounded-[5px] border border-input bg-background py-1">
        {matches.map((o, i) => (
          <li
            key={o.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === current}
            // Keeps the focus in the box: the click picks.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(o)}
            onPointerMove={() => setActive(i)}
            className={cn(
              'flex cursor-pointer flex-col px-2.5 py-1 text-control',
              i === current && 'bg-surface-contrast',
            )}>
            <span dir="auto">{o.label}</span>
            {o.hint && <span className="text-meta text-muted-foreground">{o.hint}</span>}
          </li>
        ))}
      </ul>
      {/* Said always; shown while searching or when nothing matches (a count needs no eyes). */}
      <p
        role="status"
        className={
          open && (busy || (matches.length === 0 && text.trim() !== ''))
            ? 'text-meta text-muted-foreground'
            : 'sr-only'
        }>
        {status}
      </p>
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
