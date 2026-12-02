// SPDX-License-Identifier: GPL-3.0-or-later
// The style window of a hosted raster view (`vr`, docs/hosted.md, "Raster
// style"): which band, over which values, through which zartigl palette,
// how transparent. Edits show on the map as they are made (style previews);
// Save writes a new version (view_edit/raster_style.rs).
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { FormSection, SelectField, SwitchRow, TextField } from '@/components/form-fields';
import { PalettePicker } from '@/components/palette-picker';
import { RampLegend } from '@/components/ramp-legend';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import {
  autoDomain,
  type CogDraft,
  type CogIssue,
  cogDraftOf,
  cogStyleOf,
  numberText,
  validateCogDraft,
} from '@/map/cog-draft';
import { decodeCogStyle, encodeCogStyle } from '@/map/cog-style';
import { cogGradient, rasterPaletteOptions, useZartigl } from '@/map/raster-palettes';
import { notify } from '@/notifications';

import { createViewEditApi, type EditForm, styleBody, type ViewEditApi } from './edit';
import { useViews } from './store';
import { OpacityRow } from './style/OpacityRow';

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
};

/** Red, green and blue bytes first: the file can be drawn as an image. */
const isImage = (form: EditForm) => {
  const b = form.cog?.bands ?? [];
  return (
    b.length >= 3 &&
    ['Red', 'Green', 'Blue'].every((c, i) => b[i]?.interp === c && b[i]?.type === 'Byte')
  );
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
      setBaseline(JSON.stringify(encodeCogStyle(cogStyleOf(next))));
      setVersion(form.versionId);
      setRefusal(null);
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const form = load.state === 'ready' ? load.form : null;
  const issues = useMemo(() => (draft ? validateCogDraft(draft) : {}), [draft]);
  const hasIssues = Object.keys(issues).length > 0;
  const style = useMemo(() => (draft ? cogStyleOf(draft) : null), [draft]);
  const encoded = useMemo(() => (style ? JSON.stringify(encodeCogStyle(style)) : ''), [style]);
  const dirty = Boolean(style) && encoded !== baseline;

  // Live map and legend once edited; a draft with issues keeps the last valid numbers.
  useEffect(() => {
    if (!style) return;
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
  }, [style, dirty, stylePreviews, viewId, previewDelay]);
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
  const band = draft ? bands[draft.style.band - 1] : undefined;
  const stats = band?.stats ?? null;
  const setStyle = (patch: Partial<CogDraft['style']>) =>
    draft && setDraft({ ...draft, style: { ...draft.style, ...patch } });
  const setDomain = (domain: [number, number] | null) => {
    if (!draft || !domain) return;
    setDraft({ ...draft, min: numberText(domain[0]), max: numberText(domain[1]) });
  };
  const fade = draft?.style.fade ?? { low: 0, high: 0 };
  const setFade = (patch: Partial<typeof fade>) => {
    const next = { ...fade, ...patch };
    setStyle({ fade: next.low === 0 && next.high === 0 ? null : next });
  };

  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;
  const banded = draft?.style.mode === 'band';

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
        x: Math.min(500, Math.max(15, vw - 620)),
        y: 40,
        width: Math.min(560, vw - 30),
        height: Math.min(760, Math.round(vh * 0.88)),
      }}
      minWidth={380}
      minHeight={360}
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
      <WindowBody className="gap-3">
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
          <p role="status" className="text-small text-muted-foreground">
            {t('app_view_edit_loading')}
          </p>
        )}
        {load.state === 'failed' && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-small text-destructive">
              {t('app_view_edit_load_failed')}
            </p>
            <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
          </div>
        )}
        {form && draft && style && (
          <div className="contents" inert={saving}>
            <div className="flex items-center justify-end gap-2">
              <label htmlFor={`${liveId}-live`} className="text-small">
                {t('app_style_live')}
              </label>
              <Switch
                id={`${liveId}-live`}
                checked={activeIds.includes(viewId)}
                onCheckedChange={(on) => active.set(viewId, on)}
              />
            </div>
            <div role="alert" className="empty:hidden">
              {refusal && (
                <div className="flex flex-wrap items-center gap-3 rounded-[5px] border border-destructive px-3 py-2 text-small text-destructive">
                  <p>{t(refusal)}</p>
                  {refusal === 'app_view_edit_stale' && (
                    <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
                  )}
                </div>
              )}
            </div>
            {isImage(form) && (
              <SelectField
                label={t('app_raster_mode')}
                value={draft.style.mode}
                onChange={(mode) => setStyle({ mode: mode === 'rgb' ? 'rgb' : 'band' })}
                options={[
                  { value: 'rgb', label: t('app_raster_mode_rgb') },
                  { value: 'band', label: t('app_raster_mode_band') },
                ]}
              />
            )}
            {banded && (
              <>
                <FormSection title={t('app_raster_values')}>
                  {bands.length > 1 && (
                    <SelectField
                      label={t('app_raster_band')}
                      value={String(draft.style.band)}
                      onChange={(v) => setStyle({ band: Number(v) })}
                      options={bands.map((b, i) => ({
                        value: String(i + 1),
                        label: t('app_raster_band_n', { n: String(i + 1), type: b.type }),
                      }))}
                    />
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      label={t('app_raster_min')}
                      value={draft.min}
                      inputMode="decimal"
                      onChange={(min) => setDraft({ ...draft, min })}
                      error={issues.min ? t(ISSUES[issues.min]) : undefined}
                    />
                    <TextField
                      label={t('app_raster_max')}
                      value={draft.max}
                      inputMode="decimal"
                      onChange={(max) => setDraft({ ...draft, max })}
                      error={issues.max ? t(ISSUES[issues.max]) : undefined}
                    />
                  </div>
                  {stats && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-meta text-muted-foreground">
                        {t('app_style_range', {
                          min: n.format(stats.min),
                          max: n.format(stats.max),
                        })}
                      </span>
                      <Button onClick={() => setDomain(autoDomain(stats, 'stretch'))}>
                        {t('app_raster_auto_stretch')}
                      </Button>
                      <Button onClick={() => setDomain(autoDomain(stats, 'full'))}>
                        {t('app_raster_auto_full')}
                      </Button>
                    </div>
                  )}
                  <SwitchRow
                    label={t('app_raster_log')}
                    hint={t('app_raster_log_hint')}
                    checked={draft.style.log}
                    onChange={(log) => setStyle({ log })}
                  />
                  <TextField
                    label={t('app_raster_nodata')}
                    hint={t('app_raster_nodata_hint')}
                    value={draft.nodata}
                    inputMode="decimal"
                    onChange={(nodata) => setDraft({ ...draft, nodata })}
                    error={issues.nodata ? t(ISSUES[issues.nodata]) : undefined}
                  />
                </FormSection>
                <FormSection title={t('app_raster_colours')}>
                  {zartigl && (
                    <RampLegend
                      gradient={cogGradient(zartigl, style)}
                      low={n.format(style.min)}
                      high={n.format(style.max)}
                      label={t('app_style_preview')}
                    />
                  )}
                  <SwitchRow
                    label={t('app_style_auto_reverse')}
                    checked={draft.style.reverse}
                    onChange={(reverse) => setStyle({ reverse })}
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
                  {palettes.length > 0 && (
                    <PalettePicker
                      aria-label={t('app_style_auto_palette')}
                      value={draft.style.palette}
                      onChange={(palette) => setStyle({ palette })}
                      palettes={palettes}
                    />
                  )}
                </FormSection>
              </>
            )}
            <FormSection title={t('app_raster_display')}>
              <OpacityRow
                value={draft.style.opacity}
                onChange={(opacity) => setStyle({ opacity })}
              />
            </FormSection>
          </div>
        )}
      </WindowBody>
    </FloatingWindow>
  );
}
