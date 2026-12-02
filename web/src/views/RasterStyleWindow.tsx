// SPDX-License-Identifier: GPL-3.0-or-later
// The style window of a hosted raster view (`vr`, docs/hosted.md, "Raster
// style"). A mode says how the raster is drawn — one band through a ramp
// (Colours), three bands as an image (Image), the relief of an elevation
// (Relief, its ramp blended or not) — and the sections follow it, in the
// frame of the vector style window. Every part is kept whatever the mode.
// Edits show on the map as they are made (style previews); Save writes a
// new version (view_edit/raster_style.rs).
import { Image, Mountain, Palette } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import {
  FieldError,
  SelectField,
  SliderField,
  SwitchRow,
  TextField,
} from '@/components/form-fields';
import { Histogram } from '@/components/histogram';
import { PalettePicker } from '@/components/palette-picker';
import { type Section, SectionedBody } from '@/components/section-nav';
import { SegmentedControl } from '@/components/segmented-control';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import {
  autoDomain,
  type CogDraft,
  type CogField,
  type CogIssue,
  cogDraftOf,
  cogStyleOf,
  imageDomain,
  numberText,
  validateCogDraft,
} from '@/map/cog-draft';
import {
  type CogMode,
  type CogStyle,
  decodeCogStyle,
  drawsRamp,
  encodeCogStyle,
} from '@/map/cog-style';
import { paletteColors, rampStops, rasterPaletteOptions, useZartigl } from '@/map/raster-palettes';
import { notify } from '@/notifications';

import {
  type CogBand,
  createViewEditApi,
  type EditForm,
  styleBody,
  type ViewEditApi,
} from './edit';
import { useViews } from './store';
import { OpacityRow } from './style/OpacityRow';

const CodeEditor = lazy(() =>
  import('@/components/code-editor').then((m) => ({ default: m.CodeEditor })),
);

const defaultApi = createViewEditApi();

const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_style: 'app_style_bad_style',
};

const ISSUES: Record<CogIssue, MessageKey> = {
  number: 'app_raster_issue_number',
  order: 'app_raster_issue_order',
  log: 'app_raster_issue_log',
  positive: 'app_raster_issue_positive',
  range: 'app_raster_issue_range',
};

const MODES: Record<CogMode, { label: MessageKey; icon: typeof Palette }> = {
  continuous: { label: 'app_raster_mode_continuous', icon: Palette },
  rgb: { label: 'app_raster_mode_rgb', icon: Image },
  hillshade: { label: 'app_raster_mode_hillshade', icon: Mountain },
};

/** Bands named by their colour interpretation: the band of each, or null. */
const interpreted = (bands: readonly CogBand[], names: readonly string[]) => {
  const found = names.map((n) => bands.findIndex((b) => b.interp === n) + 1);
  return found.every((b) => b > 0) ? (found as [number, number, number]) : null;
};

export interface RasterStyleWindowProps {
  project: string;
  viewId: string;
  title: string;
  focusRequest?: number;
  onClose: () => void;
  api?: ViewEditApi;
  /** Pause before the map shows an edit (ms); 0: at once. */
  previewDelay?: number;
}

type Loading = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; form: EditForm };

export function RasterStyleWindow({
  project,
  viewId,
  title,
  focusRequest,
  onClose,
  api = defaultApi,
  previewDelay = 150,
}: RasterStyleWindowProps) {
  const { t, language } = useI18n();
  const { active, reload, stylePreviews } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const liveId = useId();
  const zartigl = useZartigl();

  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<CogDraft | null>(null);
  // The style as JSON while typed in Advanced (null: shown from the draft).
  const [json, setJson] = useState<string | null>(null);
  const [baseline, setBaseline] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const readAgain = () => {
    setLoad({ state: 'loading' });
    setReads((n) => n + 1);
  };

  useEffect(() => {
    const abort = new AbortController();
    void api.load(project, viewId, abort.signal).then((form) => {
      if (abort.signal.aborted) return;
      if (!form || form.type !== 'vr') {
        setLoad({ state: 'failed' });
        setDraft(null);
        setVersion(null);
        return;
      }
      // The baseline is the style as the fields read it (numbers rounded as shown).
      const next = cogDraftOf(decodeCogStyle(form.data));
      setLoad({ state: 'ready', form });
      setDraft(next);
      setJson(null);
      setBaseline(JSON.stringify(encodeCogStyle(cogStyleOf(next))));
      setVersion(form.versionId);
      setRefusal(null);
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const form = load.state === 'ready' ? load.form : null;
  const issues = useMemo(() => (draft ? validateCogDraft(draft) : {}), [draft]);
  const badJson = json !== null && parseStyle(json) === null;
  const hasIssues = Object.keys(issues).length > 0 || badJson;
  const style = useMemo(() => (draft ? cogStyleOf(draft) : null), [draft]);
  const encoded = useMemo(() => (style ? JSON.stringify(encodeCogStyle(style)) : ''), [style]);
  const dirty = Boolean(style) && encoded !== baseline;

  // Live map and legend once edited; a draft with issues keeps the last preview.
  useEffect(() => {
    if (!style || hasIssues) return;
    if (!dirty) {
      stylePreviews.clear(viewId);
      return;
    }
    const show = () => stylePreviews.set(viewId, style);
    if (previewDelay <= 0) {
      show();
      return;
    }
    const timer = setTimeout(show, previewDelay);
    return () => clearTimeout(timer);
  }, [style, dirty, hasIssues, stylePreviews, viewId, previewDelay]);
  useEffect(() => () => stylePreviews.clear(viewId), [stylePreviews, viewId]);

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  const save = async () => {
    if (!style || !version || saving || hasIssues) return;
    const body = encodeCogStyle(style);
    setSaving(true);
    setRefusal(null);
    const res = await api.save(project, viewId, styleBody(version, body));
    setSaving(false);
    if (res.ok) {
      setVersion(res.versionId);
      setBaseline(JSON.stringify(body));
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
  const palettes = useMemo(
    () => (zartigl ? rasterPaletteOptions(zartigl, groups, draft?.style.palette) : []),
    [zartigl, groups, draft?.style.palette],
  );
  const n = useMemo(
    () => new Intl.NumberFormat(language, { maximumSignificantDigits: 6 }),
    [language],
  );

  const bands = form?.cog?.bands ?? [];
  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;

  // Every edit from a field: the JSON follows the draft again.
  const edit = (next: CogDraft) => {
    setDraft(next);
    setJson(null);
  };
  const sections =
    draft && style
      ? buildSections({
          draft,
          style,
          bands,
          issues,
          palettes,
          colors: zartigl ? paletteColors(zartigl, style.palette) : [],
          n,
          t,
          liveId,
          edit,
          json: json ?? JSON.stringify(encodeCogStyle(style), null, 2),
          badJson,
          onJson: (text) => {
            setJson(text);
            const parsed = parseStyle(text);
            if (parsed) setDraft(cogDraftOf(decodeCogStyle({ style: parsed })));
          },
        })
      : [];
  const modes = (Object.keys(MODES) as CogMode[]).filter(
    (m) => m !== 'rgb' || bands.length >= 3 || draft?.style.mode === 'rgb',
  );

  return (
    <FloatingWindow
      data-slot="raster-style-editor"
      title={
        <>
          {t('btn_opt_edit_style')} : <span className="text-muted-foreground">{title}</span>
        </>
      }
      onClose={requestClose}
      focusRequest={focusRequest}
      initial={{
        x: Math.min(500, Math.max(15, vw - 820)),
        y: 40,
        width: Math.min(760, vw - 30),
        height: Math.min(760, Math.round(vh * 0.88)),
      }}
      minWidth={420}
      minHeight={380}
      footer={
        <div className="flex items-center gap-2">
          <Button onClick={requestClose}>{t('btn_close')}</Button>
          <Button
            variant="primary"
            disabled={!form || saving || hasIssues || !dirty}
            onClick={() => void save()}>
            {t('btn_save')}
          </Button>
          <p role="status" className="text-small text-muted-foreground">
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
            <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
          </div>
        )}
        {form && draft && (
          <div className="contents" inert={saving}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 pt-4 pb-1">
              <div className="min-w-0 flex-1">
                <SegmentedControl
                  aria-label={t('app_raster_mode')}
                  value={draft.style.mode}
                  onValueChange={(mode) => edit({ ...draft, style: { ...draft.style, mode } })}
                  options={modes.map((m) => ({
                    value: m,
                    label: t(MODES[m].label),
                    icon: MODES[m].icon,
                  }))}
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor={`${liveId}-live`} className="text-small">
                  {t('app_style_live')}
                </label>
                <Switch
                  id={`${liveId}-live`}
                  checked={activeIds.includes(viewId)}
                  onCheckedChange={(on) => active.set(viewId, on)}
                />
              </div>
            </div>
            <div role="alert" className="px-6 empty:hidden">
              {refusal && (
                <div className="mt-2 flex flex-wrap items-center gap-3 rounded-[5px] border border-destructive px-3 py-2 text-small text-destructive">
                  <p>{t(refusal)}</p>
                  {refusal === 'app_view_edit_stale' && (
                    <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
                  )}
                </div>
              )}
            </div>
            <SectionedBody aria-label={t('app_style_sections')} sections={sections} />
          </div>
        )}
      </WindowBody>
    </FloatingWindow>
  );
}

/** A JSON object typed in Advanced, or null. */
function parseStyle(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

interface SectionsInput {
  draft: CogDraft;
  style: CogStyle;
  bands: readonly CogBand[];
  issues: Partial<Record<CogField, CogIssue>>;
  palettes: ReturnType<typeof rasterPaletteOptions>;
  colors: readonly string[];
  n: Intl.NumberFormat;
  t: ReturnType<typeof useI18n>['t'];
  liveId: string;
  edit: (next: CogDraft) => void;
  json: string;
  badJson: boolean;
  onJson: (text: string) => void;
}

/** The sections of a mode, in reading order. */
function buildSections(p: SectionsInput): Section[] {
  const { draft, style, bands, issues, n, t, liveId, edit } = p;
  const s = draft.style;
  const set = (patch: Partial<CogStyle>) => edit({ ...draft, style: { ...s, ...patch } });
  const error = (field: CogField) => {
    const issue = issues[field];
    return issue ? t(ISSUES[issue]) : undefined;
  };
  const bandLabel = (b: CogBand, i: number) =>
    t('app_raster_band_n', {
      n: String(i + 1),
      type: ['Gray', 'Undefined', ''].includes(b.interp) ? b.type : `${b.interp} · ${b.type}`,
    });
  const bandOptions = bands.map((b, i) => ({ value: String(i + 1), label: bandLabel(b, i) }));
  const bandSelect = bands.length > 1 && (
    <SelectField
      label={t('app_raster_band')}
      value={String(s.band)}
      onChange={(v) => set({ band: Number(v) })}
      options={bandOptions}
    />
  );
  const nodataField = (
    <TextField
      label={t('app_raster_nodata')}
      hint={t('app_raster_nodata_hint')}
      value={draft.nodata}
      inputMode="decimal"
      onChange={(nodata) => edit({ ...draft, nodata })}
      error={error('nodata')}
    />
  );
  const band = bands[s.band - 1];
  const stats = band?.stats ?? null;
  const hist = band?.hist ?? null;
  const setDomain = (domain: [number, number] | null) => {
    if (domain) edit({ ...draft, min: numberText(domain[0]), max: numberText(domain[1]) });
  };
  const autoButtons = (onPick: (how: 'stretch' | 'full') => void, range?: string) => (
    <div className="flex flex-wrap items-center gap-2">
      {range && <span className="text-meta text-muted-foreground">{range}</span>}
      <Button onClick={() => onPick('stretch')}>{t('app_raster_auto_stretch')}</Button>
      <Button onClick={() => onPick('full')}>{t('app_raster_auto_full')}</Button>
    </div>
  );

  const values: Section = {
    id: `${liveId}-values`,
    label: t('app_raster_values'),
    children: (
      <div className="flex flex-col gap-4">
        {s.mode !== 'hillshade' && bandSelect}
        {hist && (
          <Histogram
            counts={hist.counts}
            min={hist.min}
            max={hist.max}
            domain={[style.min, style.max]}
            stops={rampStops(p.colors, style)}
            label={t('app_raster_histogram', { n: String(s.band) })}
          />
        )}
        <div className="grid max-w-md grid-cols-2 gap-3">
          <TextField
            label={t('app_raster_min')}
            value={draft.min}
            inputMode="decimal"
            onChange={(min) => edit({ ...draft, min })}
            error={error('min')}
          />
          <TextField
            label={t('app_raster_max')}
            value={draft.max}
            inputMode="decimal"
            onChange={(max) => edit({ ...draft, max })}
            error={error('max')}
          />
        </div>
        {stats &&
          autoButtons(
            (how) => setDomain(autoDomain(stats, how)),
            t('app_style_range', { min: n.format(stats.min), max: n.format(stats.max) }),
          )}
        <SwitchRow
          label={t('app_raster_log')}
          hint={t('app_raster_log_hint')}
          checked={s.log}
          onChange={(log) => set({ log })}
        />
        {s.mode === 'continuous' && nodataField}
      </div>
    ),
  };

  const fade = s.fade ?? { low: 0, high: 0 };
  const setFade = (patch: Partial<typeof fade>) => {
    const next = { ...fade, ...patch };
    set({ fade: next.low === 0 && next.high === 0 ? null : next });
  };
  const colours: Section = {
    id: `${liveId}-colours`,
    label: t('app_raster_colours'),
    children: (
      <div className="flex flex-col gap-4">
        <SwitchRow
          label={t('app_style_auto_reverse')}
          checked={s.reverse}
          onChange={(reverse) => set({ reverse })}
        />
        <OpacityRow
          label={t('app_raster_fade_low')}
          value={fade.low}
          max={0.5}
          onChange={(low) => setFade({ low })}
        />
        <OpacityRow
          label={t('app_raster_fade_high')}
          value={fade.high}
          max={0.5}
          onChange={(high) => setFade({ high })}
        />
        {p.palettes.length > 0 && (
          <PalettePicker
            aria-label={t('app_style_auto_palette')}
            value={s.palette}
            onChange={(palette) => set({ palette })}
            palettes={p.palettes}
          />
        )}
      </div>
    ),
  };

  const trueColour = interpreted(bands, ['Red', 'Green', 'Blue']);
  const falseColour = interpreted(bands, ['NIR', 'Red', 'Green']);
  const channel = (i: 0 | 1 | 2, label: MessageKey) => (
    <SelectField
      label={t(label)}
      value={String(s.rgb.bands[i])}
      onChange={(v) => {
        const next = [...s.rgb.bands] as [number, number, number];
        next[i] = Number(v);
        set({ rgb: { ...s.rgb, bands: next } });
      }}
      options={bandOptions}
    />
  );
  const image: Section[] = [
    {
      id: `${liveId}-bands`,
      label: t('app_raster_bands'),
      actions: (trueColour ?? falseColour) && (
        <div className="flex gap-2">
          {trueColour && (
            <Button onClick={() => set({ rgb: { ...s.rgb, bands: trueColour } })}>
              {t('app_raster_preset_true')}
            </Button>
          )}
          {falseColour && (
            <Button onClick={() => set({ rgb: { ...s.rgb, bands: falseColour } })}>
              {t('app_raster_preset_false')}
            </Button>
          )}
        </div>
      ),
      children: (
        <div className="grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
          {channel(0, 'app_raster_red')}
          {channel(1, 'app_raster_green')}
          {channel(2, 'app_raster_blue')}
        </div>
      ),
    },
    {
      id: `${liveId}-stretch`,
      label: t('app_raster_stretch'),
      hint: t('app_raster_stretch_hint'),
      children: (
        <div className="flex flex-col gap-4">
          <div className="grid max-w-md grid-cols-2 gap-3">
            <TextField
              label={t('app_raster_min')}
              value={draft.rgbMin}
              inputMode="decimal"
              onChange={(rgbMin) => edit({ ...draft, rgbMin })}
              error={error('rgbMin')}
            />
            <TextField
              label={t('app_raster_max')}
              value={draft.rgbMax}
              inputMode="decimal"
              onChange={(rgbMax) => edit({ ...draft, rgbMax })}
              error={error('rgbMax')}
            />
          </div>
          {s.rgb.bands.some((b) => bands[b - 1]?.stats) &&
            autoButtons((how) => {
              const d = imageDomain(
                s.rgb.bands.map((b) => bands[b - 1]?.stats ?? null),
                how,
              );
              if (d) edit({ ...draft, rgbMin: numberText(d[0]), rgbMax: numberText(d[1]) });
            })}
          {nodataField}
        </div>
      ),
    },
  ];

  const h = s.hillshade;
  const setSun = (patch: Partial<CogStyle['hillshade']>) => set({ hillshade: { ...h, ...patch } });
  const light: Section = {
    id: `${liveId}-light`,
    label: t('app_raster_light'),
    hint: t('app_raster_light_hint'),
    children: (
      <div className="flex flex-col gap-4">
        {bandSelect}
        <SliderField
          label={t('app_raster_light_from')}
          hint={t('app_raster_light_from_hint')}
          value={h.azimuth}
          onChange={(azimuth) => setSun({ azimuth })}
          min={0}
          max={360}
          step={5}
          format={(v) => `${v}°`}
        />
        <SliderField
          label={t('app_raster_altitude')}
          value={h.altitude}
          onChange={(altitude) => setSun({ altitude })}
          min={0}
          max={90}
          step={1}
          format={(v) => `${v}°`}
        />
        <div className="max-w-40">
          <TextField
            label={t('app_raster_z')}
            value={draft.z}
            inputMode="decimal"
            onChange={(z) => edit({ ...draft, z })}
            error={error('z')}
          />
        </div>
        <SwitchRow
          label={t('app_raster_multi')}
          hint={t('app_raster_multi_hint')}
          checked={h.multi}
          onChange={(multi) => setSun({ multi })}
        />
        <SwitchRow
          label={t('app_raster_blend')}
          hint={t('app_raster_blend_hint')}
          checked={h.blend}
          onChange={(blend) => setSun({ blend })}
        />
        {nodataField}
      </div>
    ),
  };

  const display: Section = {
    id: `${liveId}-display`,
    label: t('app_raster_display'),
    children: <OpacityRow value={s.opacity} onChange={(opacity) => set({ opacity })} />,
  };
  const advanced: Section = {
    id: `${liveId}-advanced`,
    label: t('app_raster_advanced'),
    hint: t('app_raster_advanced_hint'),
    children: (
      <div className="flex flex-col gap-2">
        {p.badJson && <FieldError message={t('app_raster_bad_json')} />}
        <div className="h-72 overflow-hidden rounded-[5px] border border-border">
          <Suspense fallback={null}>
            <CodeEditor label={t('app_raster_advanced')} value={p.json} onChange={p.onJson} />
          </Suspense>
        </div>
      </div>
    ),
  };

  switch (s.mode) {
    case 'rgb':
      return [...image, display, advanced];
    case 'hillshade':
      return drawsRamp(s)
        ? [light, values, colours, display, advanced]
        : [light, display, advanced];
    default:
      return [values, colours, display, advanced];
  }
}
