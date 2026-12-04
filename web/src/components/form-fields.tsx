// SPDX-License-Identifier: GPL-3.0-or-later
// Form fields shared by the editors (board 08: long forms run as single
// columns of labelled fields): sections, text, select, checkbox rows, texts
// by language, and a filterable list of checkboxes. Labels above fields,
// hints and errors below, tied by aria-describedby.
import { useId, useState } from 'react';
import type * as React from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { LANGUAGE_NAMES, formLanguages, isLanguage } from '@/i18n/languages';
import { fieldClass } from '@/lib/form';
import { cn } from '@/lib/utils';

/** A titled block of a form, on the solid surface. */
export function FormSection({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn('flex flex-col gap-4 rounded-[10px] bg-background p-4', className)}>
      <h3 id={id} className="text-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-small text-destructive">
      {message}
    </p>
  );
}

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  multiline?: boolean;
  /** Rows of a multiline field (default 3). */
  rows?: number;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  lang?: string;
  required?: boolean;
  readOnly?: boolean;
  maxLength?: number;
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  multiline,
  rows = 3,
  type = 'text',
  inputMode,
  lang,
  required,
  readOnly,
  maxLength,
}: TextFieldProps) {
  const id = useId();
  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    value,
    lang,
    dir: lang ? 'auto' : undefined,
    required,
    readOnly,
    maxLength,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': described,
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      {multiline ? (
        <textarea
          {...common}
          rows={rows}
          className={cn(fieldClass, 'py-1.5')}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={type}
          inputMode={inputMode}
          onChange={(e) => onChange(e.target.value)}
        />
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

const EMPTY_SENTINEL = '__mapx_select_empty__';

export interface SelectFieldOption {
  value: string;
  label: string;
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  error,
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectFieldOption[];
  error?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const encode = (v: string) => (v === '' ? EMPTY_SENTINEL : v);
  const decode = (v: string) => (v === EMPTY_SENTINEL ? '' : v);
  return (
    <div className="flex flex-col gap-1">
      <label id={`${id}-label`} htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      <Select value={encode(value)} disabled={disabled} onValueChange={(v) => onChange(decode(v))}>
        <SelectTrigger
          id={id}
          aria-labelledby={`${id}-label`}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          className="h-9 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={encode(opt.value)} value={encode(opt.value)}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

export function CheckRow({
  label,
  checked,
  onChange,
  error,
  hint,
  disabled,
  invalidBy,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  error?: string;
  hint?: string;
  disabled?: boolean;
  /** Invalid, said by the error of its list (the id of that message). */
  invalidBy?: string;
}) {
  const id = useId();
  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : '', invalidBy ?? '']
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          className="mt-[3px]"
          checked={checked}
          disabled={disabled}
          aria-invalid={error || invalidBy ? true : undefined}
          aria-describedby={described}
          onCheckedChange={(v) => onChange(v === true)}
        />
        <label htmlFor={id} className="text-body">
          {label}
        </label>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="ps-6 text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/**
 * A setting that applies at once (a live preview, a map option): the label
 * and its hint on the start side, the switch on the end side.
 */
export function SwitchRow({
  label,
  checked,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-body">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-meta text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
      <Switch
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** Texts by language: English and the interface language shown, the others folded. */
export function I18nField({
  label,
  field,
  values,
  onChange,
  error,
  multiline,
  required,
  maxLength,
}: {
  label: string;
  field: string;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  error: (field: string) => string | undefined;
  multiline?: boolean;
  /** English is required. */
  required?: boolean;
  maxLength?: number;
}) {
  const { t, language } = useI18n();
  const languages = formLanguages(language);
  // Shown: English, the interface language and every language with a text
  // when the form opened; the empty others are folded (unfolded on an
  // error). Fixed while the form is open, so typing never moves a field.
  // Tags outside the interface languages (legacy documents) stay editable.
  const [withText] = useState(() => {
    const known = [...languages.main, ...languages.other];
    const extra = Object.keys(values).filter((l) => !known.includes(l) && values[l]?.trim());
    return [...languages.other.filter((l) => values[l]?.trim()), ...extra.sort()];
  });
  // The interface language may be one shown for its text: listed once.
  const main = [...new Set([...languages.main, ...withText])];
  const other = languages.other.filter((l) => !main.includes(l));
  const otherOpen = other.some((l) => error(`${field}.${l}`));
  const name = (l: string) => (isLanguage(l) ? LANGUAGE_NAMES[l] : l);
  const one = (l: string) => (
    <TextField
      key={l}
      label={`${label} (${name(l)})`}
      lang={l}
      multiline={multiline}
      required={required && l === 'en'}
      maxLength={maxLength}
      value={values[l] ?? ''}
      onChange={(v) => onChange({ ...values, [l]: v })}
      error={error(`${field}.${l}`)}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {main.map(one)}
      {other.length > 0 && (
        <details
          open={otherOpen || undefined}
          className="rounded-[5px] border border-border px-3 py-2">
          <summary className="cursor-pointer text-small text-muted-foreground">
            {label}: {t('app_languages_other')}
          </summary>
          <div className="mt-3 flex flex-col gap-3">{other.map(one)}</div>
        </details>
      )}
    </div>
  );
}

/**
 * A number chosen on a slider: the label on the start side, the value as
 * read (`format`) on the end side, the slider below. Applies as it moves.
 */
export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  format = String,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** The value as shown (a unit: 45°, 70 %). */
  format?: (value: number) => string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <div className="flex items-center justify-between text-small">
        <span id={id}>{label}</span>
        <span className="text-muted-foreground tabular-nums">{format(value)}</span>
      </div>
      <Slider
        aria-labelledby={id}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([v = min]) => onChange(v)}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
