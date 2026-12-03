// SPDX-License-Identifier: GPL-3.0-or-later
// The style window of a 4D cube view (`vz`, docs/views.md, "Zartigl
// views"): the palette, how a flow is drawn (particles, the field, both),
// the field (opacity, scale, colour range) and the particles (density,
// speed, trails, glow). Only the settings changed here are saved, over the
// layer's own style; the fields read the style drawn, so the view must be on
// the map. Edits show on the map as they are made (style previews → the
// engine drawn); Save writes a new version with the view's settings.
import { useEffect, useId, useMemo, useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { SliderField, SwitchRow, TextField } from '@/components/form-fields';
import { PalettePicker } from '@/components/palette-picker';
import { type Section, SectionedBody } from '@/components/section-nav';
import { SegmentedControl } from '@/components/segmented-control';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { rasterPaletteOptions, useZartigl as useZartiglEngine } from '@/map/raster-palettes';
import { notify } from '@/notifications';

import { useZartigl } from '../dashboard/zartigl/use-zartigl';
import { catalogLayer } from '../zartigl/catalog';
import { encodeZartigl, type ZartiglSpec } from '../zartigl/spec';
import {
  drawsParticles,
  drawsRaster,
  RENDER_MODES,
  type RenderMode,
  readRange,
  sameStyle,
  shownStyle,
  type StyleOverride,
  withParticles,
  withRaster,
} from '../zartigl/style';
import { createViewEditApi, type EditForm, type ViewEditApi } from './edit';
import { useViews } from './store';
import { OpacityRow } from './style/OpacityRow';

const defaultApi = createViewEditApi();

const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_zartigl: 'app_style_bad_style',
};

const MODE_LABEL: Record<RenderMode, MessageKey> = {
  particles: 'app_zartigl_mode_particles',
  raster: 'app_zartigl_mode_raster',
  'raster+particles': 'app_zartigl_mode_both',
};

const RANGE_ISSUE: Record<'number' | 'order', MessageKey> = {
  number: 'app_raster_issue_number',
  order: 'app_raster_issue_order',
};

export interface ZartiglStyleWindowProps {
  project: string;
  viewId: string;
  title: string;
  focusRequest?: number;
  onClose: () => void;
  api?: ViewEditApi;
  /** Pause before the map shows an edit (ms); 0: at once. */
  previewDelay?: number;
}

type Loading =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; form: EditForm; spec: ZartiglSpec };

export function ZartiglStyleWindow({
  project,
  viewId,
  title,
  focusRequest,
  onClose,
  api = defaultApi,
  previewDelay = 150,
}: ZartiglStyleWindowProps) {
  const { t, language } = useI18n();
  const { active, reload, stylePreviews } = useViews();
  const { handle, snapshot } = useZartigl(viewId);
  const engine = useZartiglEngine();
  const liveId = useId();

  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<StyleOverride>({});
  const [baseline, setBaseline] = useState<StyleOverride>({});
  const [version, setVersion] = useState<string | null>(null);
  const [vector, setVector] = useState(false);
  // The colour range as typed (null: shown from the style).
  const [range, setRange] = useState<{ min: string; max: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void api.load(project, viewId, abort.signal).then((form) => {
      if (abort.signal.aborted) return;
      const spec = form?.type === 'vz' ? form.zartigl : null;
      if (!form || !spec?.layer) {
        setLoad({ state: 'failed' });
        setVersion(null);
        return;
      }
      const style = spec.style as StyleOverride;
      setLoad({ state: 'ready', form, spec });
      setDraft(style);
      setBaseline(style);
      setRange(null);
      setVersion(form.versionId);
      setRefusal(null);
      void catalogLayer(spec.layer).then((l) => {
        if (!abort.signal.aborted) setVector(l?.kind === 'vector');
      });
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const spec = load.state === 'ready' ? load.spec : null;
  const typed = useMemo(() => (range ? readRange(range.min, range.max) : null), [range]);
  const rangeIssues = typed && !('range' in typed) ? typed : null;
  const badRange = rangeIssues !== null;
  // The override with the range as typed, when it reads.
  const style = useMemo(
    () => (typed && 'range' in typed ? withRaster(draft, { colorDomain: typed.range }) : draft),
    [draft, typed],
  );
  const dirty = Boolean(spec) && !sameStyle(style, baseline);

  // Live map once edited; a range with issues keeps the last preview.
  useEffect(() => {
    if (!spec || badRange) return;
    if (!dirty) {
      stylePreviews.clear(viewId);
      return;
    }
    const show = () => stylePreviews.set(viewId, { ...spec, style: style as ZartiglSpec['style'] });
    if (previewDelay <= 0) {
      show();
      return;
    }
    const timer = setTimeout(show, previewDelay);
    return () => clearTimeout(timer);
  }, [spec, style, dirty, badRange, stylePreviews, viewId, previewDelay]);
  useEffect(() => () => stylePreviews.clear(viewId), [stylePreviews, viewId]);

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  const save = async () => {
    if (!spec || !version || saving || rangeIssues) return;
    setSaving(true);
    setRefusal(null);
    const res = await api.save(project, viewId, {
      versionId: version,
      zartigl: encodeZartigl({ ...spec, style: style as ZartiglSpec['style'] }),
    });
    setSaving(false);
    if (res.ok) {
      setVersion(res.versionId);
      setBaseline(style);
      setDraft(style);
      setRange(null);
      setSavedAt(new Date());
      notify({ title: t('app_view_edit_saved', { title }), level: 'success', reveal: false });
      reload();
      return;
    }
    setRefusal(SAVE_ERRORS[res.error] ?? 'app_view_edit_issues');
  };

  const groups = useMemo(
    () => ({
      sequential: t('app_style_palette_sequential'),
      diverging: t('app_style_palette_diverging'),
      cyclic: t('app_raster_palette_cyclic'),
      rainbow: t('app_raster_palette_rainbow'),
      isoluminant: t('app_raster_palette_isoluminant'),
      monochrome: t('app_raster_palette_monochrome'),
      other: t('app_raster_palette_other'),
    }),
    [t],
  );
  const drawn = handle?.style() ?? null;
  const shown = drawn ? shownStyle(style, drawn) : null;
  const palettes = useMemo(
    () => (engine ? rasterPaletteOptions(engine, groups, shown?.palette) : []),
    [engine, groups, shown?.palette],
  );
  const legend = snapshot?.legend?.type === 'gradient' ? snapshot.legend : null;
  const unit = legend?.unit ? ` (${legend.unit})` : '';
  const n = new Intl.NumberFormat(language, { maximumSignificantDigits: 6 });
  const numberText = (v: number) => n.format(v).replace(/\s/g, '');

  const sections: Section[] = [];
  if (shown) {
    const mode: RenderMode = vector ? shown.renderMode : 'raster';
    sections.push({
      id: `${liveId}-colours`,
      label: t('app_raster_colours'),
      children: (
        <div className="flex flex-col gap-3">
          {palettes.length > 0 && (
            <PalettePicker
              aria-label={t('app_raster_colours')}
              value={shown.palette ?? ''}
              onChange={(palette) => setDraft({ ...draft, palette })}
              palettes={palettes}
            />
          )}
          <SwitchRow
            label={t('app_style_auto_reverse')}
            checked={shown.reversePalette}
            onChange={(reversePalette) => setDraft({ ...draft, reversePalette })}
          />
        </div>
      ),
    });
    if (vector)
      sections.push({
        id: `${liveId}-mode`,
        label: t('app_raster_mode'),
        hint: t('app_zartigl_mode_hint'),
        children: (
          <SegmentedControl
            aria-label={t('app_raster_mode')}
            value={mode}
            onValueChange={(renderMode) => setDraft({ ...draft, renderMode })}
            options={RENDER_MODES.map((m) => ({ value: m, label: t(MODE_LABEL[m]) }))}
          />
        ),
      });
    if (drawsRaster(mode)) {
      const domain = shown.raster.colorDomain;
      const fixed = range !== null || domain !== null;
      sections.push({
        id: `${liveId}-field`,
        label: t('app_zartigl_field'),
        children: (
          <div className="flex flex-col gap-3">
            <OpacityRow
              value={shown.raster.opacity}
              onChange={(opacity) => setDraft(withRaster(draft, { opacity }))}
            />
            <SwitchRow
              label={t('app_raster_log')}
              hint={t('app_raster_log_hint')}
              checked={shown.raster.logScale}
              onChange={(logScale) => setDraft(withRaster(draft, { logScale }))}
            />
            <SwitchRow
              label={t('app_zartigl_range_fixed')}
              hint={t('app_zartigl_range_hint')}
              checked={fixed}
              onChange={(on) => {
                if (on) {
                  const [lo, hi] = domain ?? [legend?.min ?? 0, legend?.max ?? 1];
                  setRange({ min: numberText(lo), max: numberText(hi) });
                } else {
                  setRange(null);
                  setDraft(withRaster(draft, { colorDomain: null }));
                }
              }}
            />
            {fixed && (
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label={`${t('app_raster_min')}${unit}`}
                  inputMode="decimal"
                  value={range?.min ?? numberText(domain?.[0] ?? 0)}
                  onChange={(min) =>
                    setRange({ min, max: range?.max ?? numberText(domain?.[1] ?? 1) })
                  }
                  error={rangeIssues?.min ? t(RANGE_ISSUE[rangeIssues.min]) : undefined}
                />
                <TextField
                  label={`${t('app_raster_max')}${unit}`}
                  inputMode="decimal"
                  value={range?.max ?? numberText(domain?.[1] ?? 1)}
                  onChange={(max) =>
                    setRange({ min: range?.min ?? numberText(domain?.[0] ?? 0), max })
                  }
                  error={rangeIssues?.max ? t(RANGE_ISSUE[rangeIssues.max]) : undefined}
                />
              </div>
            )}
          </div>
        ),
      });
    }
    if (vector && drawsParticles(mode)) {
      const p = shown.particles;
      const set = (patch: Parameters<typeof withParticles>[1]) =>
        setDraft(withParticles(draft, patch));
      sections.push({
        id: `${liveId}-particles`,
        label: t('app_zartigl_particles'),
        children: (
          <div className="flex flex-col gap-3">
            <SliderField
              label={t('app_zartigl_density')}
              value={p.density}
              min={0.005}
              max={0.2}
              step={0.005}
              format={(v) => n.format(v)}
              onChange={(density) => set({ density })}
            />
            <SliderField
              label={t('app_zartigl_particle_speed')}
              value={p.speed}
              min={0.1}
              max={10}
              step={0.1}
              format={(v) => n.format(v)}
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
          </div>
        ),
      });
    }
  }

  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;
  const empty = Object.keys(style).length === 0;

  return (
    <FloatingWindow
      data-slot="zartigl-style-editor"
      title={
        <>
          {t('btn_opt_edit_style')} : <span className="text-muted-foreground">{title}</span>
        </>
      }
      onClose={requestClose}
      focusRequest={focusRequest}
      initial={{
        x: Math.min(500, Math.max(15, vw - 720)),
        y: 40,
        width: Math.min(640, vw - 30),
        height: Math.min(680, Math.round(vh * 0.85)),
      }}
      minWidth={380}
      minHeight={340}
      footer={
        <div className="flex items-center gap-2">
          <Button onClick={requestClose}>{t('btn_close')}</Button>
          <Button
            variant="primary"
            disabled={!spec || saving || Boolean(rangeIssues) || !dirty}
            onClick={() => void save()}>
            {t('btn_save')}
          </Button>
          <Button
            disabled={!spec || saving || empty}
            onClick={() => {
              setDraft({});
              setRange(null);
            }}>
            {t('app_zartigl_style_reset')}
          </Button>
          <p role="status" className="ms-auto text-small text-muted-foreground">
            {saving
              ? t('app_view_edit_saving')
              : savedAt
                ? t('app_view_edit_saved_at', {
                    time: savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  })
                : ''}
          </p>
        </div>
      }>
      <WindowBody flush fixed>
        <ConfirmDialog
          open={confirmClose}
          onOpenChange={setConfirmClose}
          title={t('app_unsaved_text')}
          description={t('app_unsaved_text')}
          cancelLabel={t('app_unsaved_keep')}
          confirmLabel={t('app_unsaved_discard')}
          destructive
          onConfirm={() => {
            setConfirmClose(false);
            onClose();
          }}
        />
        {load.state === 'loading' && (
          <p role="status" className="px-6 py-5 text-small text-muted-foreground">
            {t('app_view_edit_loading')}
          </p>
        )}
        {load.state === 'failed' && (
          <div className="flex flex-col items-start gap-2 px-6 py-5">
            <p role="alert" className="text-small text-destructive">
              {t('app_view_edit_load_failed')}
            </p>
            <Button
              onClick={() => {
                setLoad({ state: 'loading' });
                setReads((r) => r + 1);
              }}>
              {t('app_view_edit_reload')}
            </Button>
          </div>
        )}
        {spec && !shown && (
          <div className="flex flex-col items-start gap-2 px-6 py-5">
            <p className="max-w-prose text-small text-muted-foreground">
              {handle ? t('app_zartigl_loading') : t('app_zartigl_style_not_drawn')}
            </p>
            {!handle && (
              <Button onClick={() => active.set(viewId, true)}>{t('app_zartigl_show')}</Button>
            )}
          </div>
        )}
        {spec && shown && (
          <div className="contents" inert={saving}>
            {refusal && (
              <p role="alert" className="px-6 pt-4 text-small text-destructive">
                {t(refusal)}
              </p>
            )}
            <SectionedBody aria-label={t('app_style_sections')} sections={sections} />
          </div>
        )}
      </WindowBody>
    </FloatingWindow>
  );
}
