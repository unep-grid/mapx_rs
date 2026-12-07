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
            minWidth={360}
            minHeight={320}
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
  className,
}: SearchPickerProps<T, F>) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // The choice in the window, applied by Select only. A chip removed from
  // the field while the window is open leaves it too.
  const [draft, setDraft] = useState<readonly T[]>([]);
  const idOf = (item: T) => resolver.row(item).id;

  const show = (next: boolean) => {
    if (next) setDraft(value);
    setOpen(next);
  };
  const apply = (items: readonly T[]) => {
    if (disabled) return;
    onChange([...items]);
    setOpen(false);
  };
  const pick = (item: T) => {
    const id = idOf(item);
    if (!multiple) setDraft([item]);
    else if (draft.some((d) => idOf(d) === id)) setDraft(draft.filter((d) => idOf(d) !== id));
    else setDraft([...draft, item]);
  };

  return (
    <PickerField
      label={label}
      chips={value.map((v) => {
        const row = resolver.row(v);
        return { id: row.id, label: row.title, detail: row.meta?.join(' · ') };
      })}
      onRemove={(id) => {
        onChange(value.filter((v) => idOf(v) !== id));
        setDraft((d) => d.filter((v) => idOf(v) !== id));
      }}
      placeholder={placeholder}
      hint={hint}
      error={error}
      disabled={disabled}
      className={className}
      windowTitle={windowTitle ?? label}
      open={open}
      onOpenChange={show}
      footer={
        <>
          <Button type="button" onClick={() => setOpen(false)}>
            {t('btn_cancel')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={disabled || (!multiple && draft.length === 0)}
            onClick={() => apply(draft)}>
            {multiple
              ? t('app_browser_select_count', { count: draft.length })
              : t('app_browser_select')}
          </Button>
        </>
      }>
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
    </PickerField>
  );
}
