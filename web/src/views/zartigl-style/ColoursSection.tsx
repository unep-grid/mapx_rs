// SPDX-License-Identifier: GPL-3.0-or-later
// Palette, reversal and transparent ramp ends (alpha fade + curve) for a 4D cube view.
import { SliderField, SwitchRow } from '@/components/form-fields';
import { type PaletteOption, PalettePicker } from '@/components/palette-picker';
import { SegmentedControl } from '@/components/segmented-control';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import type { ZartiglStyle } from '../../zartigl/runtime';
import {
  ALPHA_FADE_CURVES,
  type AlphaFadeCurve,
  type StyleOverride,
  withRaster,
} from '../../zartigl/style';

const CURVE_LABEL: Record<AlphaFadeCurve, MessageKey> = {
  linear: 'app_zartigl_alpha_fade_linear',
  log: 'app_zartigl_alpha_fade_log',
  exp: 'app_zartigl_alpha_fade_exp',
};

export interface ColoursSectionProps {
  shown: ZartiglStyle;
  draft: StyleOverride;
  palettes: readonly PaletteOption[];
  onChange: (next: StyleOverride) => void;
}

export function ColoursSection({ shown, draft, palettes, onChange }: ColoursSectionProps) {
  const { t } = useI18n();
  const low = Math.round(shown.raster.alphaFadeLow * 100);
  const high = Math.round(shown.raster.alphaFadeHigh * 100);
  return (
    <div className="flex flex-col gap-3">
      {palettes.length > 0 && (
        <PalettePicker
          aria-label={t('app_raster_colours')}
          value={shown.palette ?? ''}
          onChange={(palette) => onChange({ ...draft, palette })}
          palettes={palettes}
        />
      )}
      <SwitchRow
        label={t('app_style_auto_reverse')}
        checked={shown.reversePalette}
        onChange={(reversePalette) => onChange({ ...draft, reversePalette })}
      />
      <SliderField
        label={t('app_zartigl_alpha_fade_low')}
        value={low}
        min={0}
        max={100}
        step={1}
        format={(v) => `${v} %`}
        onChange={(v) => onChange(withRaster(draft, { alphaFadeLow: v / 100 }))}
      />
      <SliderField
        label={t('app_zartigl_alpha_fade_high')}
        value={high}
        min={0}
        max={100}
        step={1}
        format={(v) => `${v} %`}
        onChange={(v) => onChange(withRaster(draft, { alphaFadeHigh: v / 100 }))}
      />
      {(low > 0 || high > 0) && (
        <div className="flex flex-col gap-1.5">
          <span className="text-small text-muted-foreground">
            {t('app_zartigl_alpha_fade_curve')}
          </span>
          <SegmentedControl
            aria-label={t('app_zartigl_alpha_fade_curve')}
            value={shown.raster.alphaFadeCurve}
            onValueChange={(alphaFadeCurve) => onChange(withRaster(draft, { alphaFadeCurve }))}
            options={ALPHA_FADE_CURVES.map((c) => ({ value: c, label: t(CURVE_LABEL[c]) }))}
          />
        </div>
      )}
    </div>
  );
}
