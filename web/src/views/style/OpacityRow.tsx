// SPDX-License-Identifier: GPL-3.0-or-later
import { SliderField } from '@/components/form-fields';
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
  return (
    <SliderField
      label={label ?? t('app_style_opacity')}
      value={Math.round(value * 100)}
      onChange={(v) => onChange(v / 100)}
      min={0}
      max={Math.round(max * 100)}
      step={5}
      format={(v) => `${v} %`}
    />
  );
}
