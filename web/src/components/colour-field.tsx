// SPDX-License-Identifier: GPL-3.0-or-later
import { Pipette } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#abc` → `#aabbcc`; null when not a hex colour. */
export function hex6(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (!HEX.test(s)) return null;
  if (s.length === 7) return s;
  const [, r = '0', g = '0', b = '0'] = s;
  return `#${r}${r}${g}${g}${b}${b}`;
}

export interface ColourValue {
  /** `#rrggbb`. */
  color: string;
  /** 0 to 1; absent: the field has no opacity. */
  opacity?: number;
}

export interface ColourFieldProps {
  /** Accessible name (the field's label, e.g. "Colour of rule 2"). */
  label: string;
  value: ColourValue;
  onChange: (next: Required<Pick<ColourValue, 'color'>> & Pick<ColourValue, 'opacity'>) => void;
  /** Swatch rows offered (map data colours: palettes). */
  swatches?: readonly (readonly string[])[];
  /** `swatch`: the colour only (dense rows); `field`: the colour, its hex and opacity. */
  variant?: 'swatch' | 'field';
  disabled?: boolean;
  className?: string;
}

/** The colour, its right half at the opacity: both read at a glance. */
function Chip({ color, opacity }: ColourValue) {
  return (
    <span
      aria-hidden="true"
      className="flex size-5 shrink-0 overflow-hidden rounded-[4px] border border-border forced-color-adjust-none">
      <span className="h-full flex-1" style={{ backgroundColor: color }} />
      <span className="h-full flex-1" style={{ backgroundColor: color, opacity: opacity ?? 1 }} />
    </span>
  );
}

/**
 * A map data colour (and its opacity): a swatch that opens a popover with
 * palette swatches, the hex value, the system colour picker and an opacity
 * slider. Changes apply at once (live preview).
 */
export function ColourField({
  label,
  value,
  onChange,
  swatches = [],
  variant = 'swatch',
  disabled,
  className,
}: ColourFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const native = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value.color);
  // The hex field follows outside changes (a swatch, the picker, an undo).
  const [seen, setSeen] = useState(value.color);
  if (seen !== value.color) {
    setSeen(value.color);
    setText(value.color);
  }
  const set = (color: string) => onChange({ color, opacity: value.opacity });
  const percent = value.opacity === undefined ? null : Math.round(value.opacity * 100);
  // Holds the visible text of the field variant (label in name).
  const name = `${label}: ${value.color}${percent === null ? '' : ` ${percent} %`}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="colour-field"
          aria-label={name}
          title={name}
          disabled={disabled}
          className={cn(
            'inline-flex shrink-0 items-center gap-2 rounded-[5px] border border-border bg-background text-control transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
            variant === 'swatch' ? 'size-9 justify-center' : 'h-9 px-2.5',
            focusRing,
            className,
          )}>
          <Chip {...value} />
          {variant === 'field' && (
            <>
              <span className="font-mono text-meta">{value.color}</span>
              {percent !== null && ' '}
              {percent !== null && (
                <span className="text-meta text-muted-foreground">{percent} %</span>
              )}
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-col gap-3 p-3">
        {swatches.length > 0 && (
          <div role="group" aria-label={t('ui_colour_swatches')} className="flex flex-col gap-1">
            {swatches.map((row, r) => (
              <div key={r} className="flex gap-1">
                {row.map((c, i) => (
                  <button
                    key={`${c}-${i}`}
                    type="button"
                    aria-label={c}
                    aria-pressed={c === value.color}
                    onClick={() => set(c)}
                    className={cn(
                      'size-5 rounded-[3px] border border-border forced-color-adjust-none',
                      'aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-foreground',
                      focusRing,
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-hex`} className="sr-only">
            {t('ui_colour_hex')}
          </label>
          <Input
            id={`${id}-hex`}
            value={text}
            spellCheck={false}
            aria-invalid={hex6(text) ? undefined : true}
            onChange={(e) => {
              setText(e.target.value);
              const ok = hex6(e.target.value);
              if (!ok) return;
              // Typed here: the field keeps the text (#123 on the way to #123456).
              setSeen(ok);
              set(ok);
            }}
            onBlur={() => setText(value.color)}
            className="h-8 w-28 font-mono text-meta"
          />
          <IconButton
            aria-label={t('ui_colour_custom')}
            title={t('ui_colour_custom')}
            onClick={() => native.current?.click()}>
            <Pipette aria-hidden="true" />
          </IconButton>
          <input
            ref={native}
            type="color"
            tabIndex={-1}
            aria-hidden="true"
            value={hex6(value.color) ?? ''}
            onChange={(e) => set(e.target.value)}
            className="sr-only"
          />
        </div>
        {percent !== null && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-small">
              <span id={`${id}-opacity`}>{t('ui_opacity')}</span>
              <span className="text-muted-foreground tabular-nums">{percent} %</span>
            </div>
            <Slider
              aria-labelledby={`${id}-opacity`}
              min={0}
              max={100}
              step={5}
              value={[percent]}
              onValueChange={([v = 0]) => onChange({ color: value.color, opacity: v / 100 })}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
