// SPDX-License-Identifier: GPL-3.0-or-later
// Particle simulation and trail styling of a vector 4D cube view: density,
// speed, trail length, glow, vibrant grade, and optional backdrop.
import { ColourField } from '@/components/colour-field';
import { SliderField, SwitchRow } from '@/components/form-fields';
import { SegmentedControl } from '@/components/segmented-control';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';

import type { ZartiglStyle } from '../../zartigl/runtime';
import {
  BACKDROP_SOURCES,
  type BackdropSource,
  isVibrantGrade,
  type StyleOverride,
  withBackdrop,
  withGrade,
  withParticles,
} from '../../zartigl/style';

const backdropSourceLabel = (s: BackdropSource): MessageKey =>
  s === 'color' ? 'app_zartigl_backdrop_source_color' : 'app_zartigl_backdrop_source_field';

export interface ParticlesSectionProps {
  shown: ZartiglStyle;
  draft: StyleOverride;
  formatNumber: (v: number) => string;
  onChange: (next: StyleOverride) => void;
}

export function ParticlesSection({ shown, draft, formatNumber, onChange }: ParticlesSectionProps) {
  const { t } = useI18n();
  const p = shown.particles;
  const set = (patch: Parameters<typeof withParticles>[1]) => onChange(withParticles(draft, patch));
  const setBackdrop = (patch: Parameters<typeof withBackdrop>[2]) =>
    onChange(withBackdrop(draft, p.backdrop, patch));

  return (
    <div className="flex flex-col gap-3">
      <SliderField
        label={t('app_zartigl_density')}
        value={p.density}
        min={0.001}
        max={0.2}
        step={0.001}
        format={formatNumber}
        onChange={(density) => set({ density })}
      />
      <SliderField
        label={t('app_zartigl_particle_speed')}
        value={p.speed}
        min={0.1}
        max={10}
        step={0.1}
        format={formatNumber}
        onChange={(speed) => set({ speed })}
      />
      <SliderField
        label={t('app_zartigl_trails')}
        value={Math.round(p.fade * 100)}
        min={0}
        max={100}
        step={1}
        format={(v) => `${v} %`}
        onChange={(v) => set({ fade: v / 100 })}
      />
      <SliderField
        label={t('app_zartigl_glow')}
        value={Math.round(p.glow * 100)}
        min={0}
        max={100}
        step={5}
        format={(v) => `${v} %`}
        onChange={(v) => set({ glow: v / 100 })}
      />
      <SwitchRow
        label={t('app_zartigl_vibrant')}
        checked={isVibrantGrade(p.grade)}
        onChange={(vibrant) => onChange(withGrade(draft, vibrant))}
      />
      <SwitchRow
        label={t('app_zartigl_backdrop')}
        hint={t('app_zartigl_backdrop_hint')}
        checked={p.backdrop.enabled}
        onChange={(enabled) => setBackdrop({ enabled })}
      />
      {p.backdrop.enabled && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-small text-muted-foreground">
              {t('app_zartigl_backdrop_source')}
            </span>
            <SegmentedControl
              aria-label={t('app_zartigl_backdrop_source')}
              value={p.backdrop.source}
              onValueChange={(source) => setBackdrop({ source })}
              options={BACKDROP_SOURCES.map((s) => ({
                value: s,
                label: t(backdropSourceLabel(s)),
              }))}
            />
          </div>
          {p.backdrop.source === 'color' ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-small text-muted-foreground">
                {t('app_zartigl_backdrop_color')}
              </span>
              <ColourField
                variant="field"
                label={t('app_zartigl_backdrop_color')}
                value={{ color: p.backdrop.color, opacity: p.backdrop.opacity }}
                onChange={({ color, opacity }) =>
                  setBackdrop({ color, ...(opacity !== undefined ? { opacity } : {}) })
                }
              />
            </div>
          ) : (
            <SliderField
              label={t('app_zartigl_backdrop_opacity')}
              value={Math.round(p.backdrop.opacity * 100)}
              min={0}
              max={100}
              step={1}
              format={(v) => `${v} %`}
              onChange={(v) => setBackdrop({ opacity: v / 100 })}
            />
          )}
        </div>
      )}
    </div>
  );
}
