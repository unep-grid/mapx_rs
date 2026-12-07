// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * PickerField: a form field whose choice is made in a window (D-24). The
 * field shows what is chosen as removable chips and a button; the button
 * opens a `FloatingWindow` (drawn on the page, so no window around the field
 * clips it), where the choice is made; Cancel or Escape leaves it as it was.
 *
 * SearchPicker: a PickerField whose window is a `SearchBrowser`: the one way
 * to pick among thousands (sources, users…), given a resolver.
 */
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';

import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { FloatingWindow } from './floating-window';
import { FieldError } from './form-fields';
import { SearchBrowser, type SearchResolver } from './search-browser';
import { Button } from './ui/button';

/** A chosen item, as its chip reads. */
export interface PickerChip {
  id: string;
  label: string;
  /** Said on hover (an id, an address). */
  detail?: string;
}

export interface PickerFieldProps {
  label: string;
  chips: readonly PickerChip[];
  onRemove: (id: string) => void;
  /** Shown when nothing is chosen. */
  placeholder?: string;
  /** The button that opens the window (default "Choose…"). */
  action?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** Nothing may be added (the caller may not browse the list): chips are only removed. */
  removeOnly?: boolean;
  windowTitle: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The body of the window. */
  children: React.ReactNode;
  /** Its footer actions. */
  footer?: React.ReactNode;
  className?: string;
}

const WIDTH = 640;
const HEIGHT = 520;

/** In the middle of the viewport, as a dialog. */
const centred = () => ({
  x: Math.max(15, Math.round((window.innerWidth - WIDTH) / 2)),
  y: Math.max(15, Math.round((window.innerHeight - HEIGHT) / 2)),
  width: WIDTH,
  height: HEIGHT,
});

export function PickerField({
  label,
  chips,
  onRemove,
  placeholder,
  action,
  hint,
  error,
  disabled = false,
  removeOnly = false,
  windowTitle,
  open,
  onOpenChange,
  children,
  footer,
  className,
}: PickerFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const [request, setRequest] = useState(0);
  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div data-slot="picker-field" className={cn('flex flex-col gap-1', className)}>
      <span id={`${id}-label`} className="text-small text-muted-foreground">
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={described}
        className={cn(
          'flex min-h-9 flex-wrap items-center gap-1 rounded-[5px] border bg-background px-1.5 py-1',
          error ? 'border-destructive' : 'border-border',
          disabled && 'opacity-50',
        )}>
        {chips.length > 0 ? (
          <ul aria-label={t('app_picker_chosen', { label })} className="contents">
            {chips.map((c) => (
              <li
                key={c.id}
                className="inline-flex max-w-full items-center gap-1 rounded-[5px] border border-border bg-muted ps-2 text-control">
                <span dir="auto" className="truncate" title={c.detail ?? c.label}>
                  {c.label}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={t('app_picker_remove', { label: c.label })}
                  onClick={() => onRemove(c.id)}
                  className={cn(
                    'inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-muted-foreground hover:bg-accent hover:text-foreground',
                    focusRing,
                  )}>
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <span className="px-1 text-control text-muted-foreground">
            {placeholder ?? t('app_browser_nothing')}
          </span>
        )}
        {!removeOnly && (
          <Button
            type="button"
            className="ms-auto h-7"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-invalid={error ? true : undefined}
            onClick={() => {
              // Open already: its window comes to the front.
              if (open) setRequest((n) => n + 1);
              else onOpenChange(true);
            }}>
            {action ?? t('app_browser_choose')}
          </Button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
      {open &&
        createPortal(
          <FloatingWindow
            data-slot="picker-window"
            title={windowTitle}
            initial={centred()}
            {...searchWindow}
            focusRequest={request}
            onClose={() => onOpenChange(false)}
            footer={footer}>
            {children}
          </FloatingWindow>,
          document.body,
        )}
    </div>
  );
}

/** The window of a search: where it opens, and its minimum. */
const searchWindow = { minWidth: 360, minHeight: 320 } as const;

export interface SearchChoiceProps<T, F = unknown> {
  resolver: SearchResolver<T, F>;
  /** Names the search box and the list. */
  label: string;
  searchPlaceholder?: string;
  /** What is chosen when the window opens. */
  value: readonly T[];
  /** Select, or a double click on a row: the choice, applied. */
  onApply: (value: T[]) => void;
  onCancel: () => void;
  multiple?: boolean;
  /** The apply button (default "Select"; several: with their count). */
  applyLabel?: string;
  /** Nothing may be applied (the field became disabled). */
  disabled?: boolean;
}

/**
 * The choice made in a search window: the browser and its Cancel / Select
 * footer, as two parts for a `FloatingWindow` (`body`, `footer`). The choice
 * is a draft until applied.
 */
function useSearchChoice<T, F>({
  resolver,
  label,
  searchPlaceholder,
  value,
  onApply,
  onCancel,
  multiple = false,
  applyLabel,
  disabled = false,
}: SearchChoiceProps<T, F>) {
  const { t } = useI18n();
  // A draft belongs to the search it was made in: another scope (another
  // project, another source left out) starts again from the value.
  const scope = resolver.search;
  const [made, setMade] = useState<{ in: unknown; items: readonly T[] }>({
    in: scope,
    items: value,
  });
  const draft = made.in === scope ? made.items : value;
  const setDraft = (items: readonly T[]) => setMade({ in: scope, items });
  const idOf = (item: T) => resolver.row(item).id;
  const apply = (items: readonly T[]) => {
    if (!disabled) onApply([...items]);
  };
  const pick = (item: T) => {
    const id = idOf(item);
    if (!multiple) setDraft([item]);
    else if (draft.some((d) => idOf(d) === id)) setDraft(draft.filter((d) => idOf(d) !== id));
    else setDraft([...draft, item]);
  };
  return {
    /** Starts again from a value (the window opens). */
    reset: (items: readonly T[]) => setDraft(items),
    /** Leaves the draft too (a chip removed from the field meanwhile). */
    forget: (id: string) => setDraft(draft.filter((v) => idOf(v) !== id)),
    body: (
      <SearchBrowser
        resolver={resolver}
        label={label}
        placeholder={searchPlaceholder}
        selected={draft.map(idOf)}
        onPick={pick}
        onConfirm={(item) => apply([item])}
        multiple={multiple}
        autoFocus
      />
    ),
    footer: (
      <>
        <Button type="button" onClick={onCancel}>
          {t('btn_cancel')}
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={disabled || (!multiple && draft.length === 0)}
          onClick={() => apply(draft)}>
          {applyLabel ??
            (multiple
              ? t('app_browser_select_count', { count: draft.length })
              : t('app_browser_select'))}
        </Button>
      </>
    ),
  };
}

export interface SearchWindowProps<T, F = unknown> extends SearchChoiceProps<T, F> {
  title: string;
  /** Changed by the opener to bring the window to the front. */
  focusRequest?: number;
}

/**
 * SearchWindow: the search browser in its own window, without a field: for
 * an action that starts by a choice (a tool: "edit the table of…"). Mounted
 * while open; drawn on the page.
 */
export function SearchWindow<T, F = unknown>({
  title,
  focusRequest,
  ...choice
}: SearchWindowProps<T, F>) {
  const { body, footer } = useSearchChoice(choice);
  return createPortal(
    <FloatingWindow
      data-slot="picker-window"
      title={title}
      initial={centred()}
      {...searchWindow}
      focusRequest={focusRequest}
      onClose={choice.onCancel}
      footer={footer}>
      {body}
    </FloatingWindow>,
    document.body,
  );
}

export interface SearchPickerProps<T, F = unknown> {
  label: string;
  resolver: SearchResolver<T, F>;
  /** The chosen items (one at most unless `multiple`). */
  value: readonly T[];
  onChange: (value: T[]) => void;
  multiple?: boolean;
  placeholder?: string;
  /** The placeholder of the search box. */
  searchPlaceholder?: string;
  /** Title of the window (default: the label). */
  windowTitle?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** Nothing may be added (the caller may not search): chips are only removed. */
  removeOnly?: boolean;
  className?: string;
}

export function SearchPicker<T, F = unknown>({
  label,
  resolver,
  value,
  onChange,
  multiple = false,
  placeholder,
  searchPlaceholder,
  windowTitle,
  hint,
  error,
  disabled,
  removeOnly,
  className,
}: SearchPickerProps<T, F>) {
  const [open, setOpen] = useState(false);
  const idOf = (item: T) => resolver.row(item).id;
  const parts = useSearchChoice({
    resolver,
    label,
    searchPlaceholder,
    value,
    multiple,
    disabled,
    onCancel: () => setOpen(false),
    onApply: (items) => {
      onChange(items);
      setOpen(false);
    },
  });
  return (
    <PickerField
      label={label}
      chips={value.map((v) => {
        const row = resolver.row(v);
        return { id: row.id, label: row.title, detail: row.meta?.join(' · ') };
      })}
      onRemove={(id) => {
        onChange(value.filter((v) => idOf(v) !== id));
        parts.forget(id);
      }}
      placeholder={placeholder}
      hint={hint}
      error={error}
      disabled={disabled}
      removeOnly={removeOnly}
      className={className}
      windowTitle={windowTitle ?? label}
      open={open}
      onOpenChange={(next) => {
        // Each opening starts from what is chosen.
        if (next) parts.reset(value);
        setOpen(next);
      }}
      footer={parts.footer}>
      {parts.body}
    </PickerField>
  );
}
