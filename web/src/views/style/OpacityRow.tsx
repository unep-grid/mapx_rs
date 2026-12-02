// SPDX-License-Identifier: GPL-3.0-or-later
import { useId } from 'react';

import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';

/** A share in percent on a slider (opacity by default), steps of 5 %. */
export function OpacityRow({
  value,
  onChange,
  label,
  max = 1,
}: {
  value: number;
  onChange: (v: number) => void;
  label?: string;
  /** Highest value, 0–1. */
  max?: number;
}) {
  const { t } = useI18n();
  const id = useId();
  const percent = Math.round(value * 100);
  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <div className="flex items-center justify-between text-small">
        <span id={id}>{label ?? t('app_style_opacity')}</span>
        <span className="text-muted-foreground tabular-nums">{percent} %</span>
      </div>
      <Slider
        aria-labelledby={id}
        min={0}
        max={Math.round(max * 100)}
        step={5}
        value={[percent]}
        onValueChange={([v = 0]) => onChange(v / 100)}
      />
    </div>
  );
}
