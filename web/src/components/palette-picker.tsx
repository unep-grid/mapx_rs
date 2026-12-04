// SPDX-License-Identifier: GPL-3.0-or-later
import { RadioGroup } from 'radix-ui';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

export interface PaletteOption {
  id: string;
  /** Shown name (palette names are not translated: OrRd, Viridis…). */
  name: string;
  /** Preview colours, in order (map data colours). */
  colors: readonly string[];
  /** Group heading (Sequential, Diverging, Qualitative); consecutive options share it. */
  group?: string;
}

export interface PalettePickerProps {
  'aria-label': string;
  value: string;
  onChange: (id: string) => void;
  palettes: readonly PaletteOption[];
  className?: string;
}

/** A colour ramp, left to right (decorative: the name says it). */
export function PaletteStrip({
  colors,
  className,
}: {
  colors: readonly string[];
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-3.5 overflow-hidden rounded-[3px] forced-color-adjust-none',
        className,
      )}>
      {colors.map((c, i) => (
        <span key={`${c}-${i}`} className="h-full flex-1" style={{ backgroundColor: c }} />
      ))}
    </span>
  );
}

/**
 * One palette among many, each shown as its ramp (legacy auto style list):
 * a scrolling radio group; arrow keys move and choose.
 */
export function PalettePicker({
  value,
  onChange,
  palettes,
  className,
  'aria-label': label,
}: PalettePickerProps) {
  return (
    <RadioGroup.Root
      data-slot="palette-picker"
      aria-label={label}
      value={value}
      onValueChange={onChange}
      className={cn(
        'flex max-h-44 flex-col gap-0.5 overflow-y-auto rounded-[5px] border border-border p-1',
        className,
      )}>
      {palettes.map((p, i) => (
        <div key={p.id} className="contents">
          {p.group && p.group !== palettes[i - 1]?.group && (
            <p aria-hidden="true" className="px-2 pt-2 pb-0.5 text-meta text-muted-foreground">
              {p.group}
            </p>
          )}
          <RadioGroup.Item
            value={p.id}
            aria-label={p.group ? `${p.name}, ${p.group}` : p.name}
            className={cn(
              'flex h-8 shrink-0 items-center gap-3 rounded-sm px-2 text-start text-body hover:bg-accent',
              'data-[state=checked]:bg-accent data-[state=checked]:outline-1 data-[state=checked]:outline-ring',
              focusRing,
            )}>
            <PaletteStrip colors={p.colors} className="w-36 shrink-0" />
            <span className="truncate">{p.name}</span>
          </RadioGroup.Item>
        </div>
      ))}
    </RadioGroup.Root>
  );
}
