// SPDX-License-Identifier: GPL-3.0-or-later
// Field / display controls of a 4D cube view: opacity, vibrance, log scale and
// fixed colour range. Applies to both raster fields and vector particles.
import { SliderField, SwitchRow, TextField } from '@/components/form-fields';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import type { ZartiglStyle } from '../../zartigl/runtime';
import { type RangeIssue, type StyleOverride, withRaster } from '../../zartigl/style';
import { OpacityRow } from '../style/OpacityRow';

const RANGE_ISSUE: Record<RangeIssue, MessageKey> = {
  number: 'app_raster_issue_number',
  order: 'app_raster_issue_order',
};

export interface DisplaySectionProps {
  shown: ZartiglStyle;
  draft: StyleOverride;
  range: { min: string; max: string } | null;
  rangeIssues: { min?: RangeIssue; max?: RangeIssue } | null;
  legendRange: readonly [number, number];
  unit: string;
  formatNumber: (v: number) => string;
  onChange: (next: StyleOverride) => void;
  onRangeChange: (next: { min: string; max: string } | null) => void;
}

export function DisplaySection({
  shown,
  draft,
  range,
  rangeIssues,
  legendRange,
  unit,
  formatNumber,
  onChange,
  onRangeChange,
}: DisplaySectionProps) {
  const { t } = useI18n();
  const domain = shown.raster.colorDomain;
  const fixed = range !== null || domain !== null;
  return (
    <div className="flex flex-col gap-3">
      <OpacityRow
        value={shown.raster.opacity}
        onChange={(opacity) => onChange(withRaster(draft, { opacity }))}
      />
      <SliderField
        label={t('app_zartigl_vibrance')}
        value={Math.round(shown.raster.vibrance * 100)}
        min={-100}
        max={100}
        step={1}
        format={(v) => `${v} %`}
        onChange={(v) => onChange(withRaster(draft, { vibrance: v / 100 }))}
      />
      <SwitchRow
        label={t('app_raster_log')}
        hint={t('app_raster_log_hint')}
        checked={shown.raster.logScale}
        onChange={(logScale) => onChange(withRaster(draft, { logScale }))}
      />
      <SwitchRow
        label={t('app_zartigl_range_fixed')}
        hint={t('app_zartigl_range_hint')}
        checked={fixed}
        onChange={(on) => {
          if (on) {
            const [lo, hi] = domain ?? legendRange;
            onRangeChange({ min: formatNumber(lo), max: formatNumber(hi) });
          } else {
            onRangeChange(null);
            onChange(withRaster(draft, { colorDomain: null }));
          }
        }}
      />
      {fixed && (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={`${t('app_raster_min')}${unit}`}
            inputMode="decimal"
            value={range?.min ?? formatNumber(domain?.[0] ?? 0)}
            onChange={(min) =>
              onRangeChange({ min, max: range?.max ?? formatNumber(domain?.[1] ?? 1) })
            }
            error={rangeIssues?.min ? t(RANGE_ISSUE[rangeIssues.min]) : undefined}
          />
          <TextField
            label={`${t('app_raster_max')}${unit}`}
            inputMode="decimal"
            value={range?.max ?? formatNumber(domain?.[1] ?? 1)}
            onChange={(max) =>
              onRangeChange({ min: range?.min ?? formatNumber(domain?.[0] ?? 0), max })
            }
            error={rangeIssues?.max ? t(RANGE_ISSUE[rangeIssues.max]) : undefined}
          />
        </div>
      )}
    </div>
  );
}
