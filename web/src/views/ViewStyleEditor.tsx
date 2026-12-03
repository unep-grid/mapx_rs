// SPDX-License-Identifier: GPL-3.0-or-later
// Vector style window (TODO M5 #1; legacy `view_edit_style.R` and
// `auto_style/`): edits `data.style` of a vector view (`vt`) in its own
// window, one scroll of sections with a rail: rules, missing values, legend,
// outline, zoom, custom layer. The attribute styled is chosen in the header
// (saved with the style). Edits show at once on the map and in the legend.
import { Copy, Languages, Plus, Trash2, Wand2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { ColourField } from '@/components/colour-field';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { I18nField, SwitchRow } from '@/components/form-fields';
import { type Section, SectionedBody } from '@/components/section-nav';
import { RowMenu, SortableList } from '@/components/sortable-list';
import type { SymbolOption } from '@/components/symbol-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { assetBase } from '@/map/config';
import { SWATCH_ROWS } from '@/map/palettes';
import {
  createEmptyRule,
  decodeStyleDraft,
  draftToVectorSpec,
  encodeStyleDraft,
  loadSpriteIndex,
  makeRuleId,
  type SpriteEntry,
  type StyleDraft,
  type StyleRuleDraft,
  symbolOptions,
  validateStyleDraft,
} from '@/map/style-draft';
import { decodeVector, type GeometryKind, type VectorSpec } from '@/map/vector-style';
import { notify } from '@/notifications';

import { type Classes, type LoadClasses, loadClasses as defaultLoadClasses } from './classes';
import {
  createViewEditApi,
  type EditForm,
  hostedBody,
  hostedColumns,
  sourceBody,
  type SourceInfo,
  styleBody,
  type ViewEditApi,
} from './edit';
import { resolveText } from './model';
import { parseMetaKey, useViews } from './store';
import { vectorStyled, viewType } from './view-types';
import { RasterStyleWindow } from './RasterStyleWindow';
import { AutoStyleWindow } from './style/AutoStyleWindow';
import { OpacityRow } from './style/OpacityRow';
import { hasSize, RuleHeader, RuleRow } from './style/RuleRow';
import { ZartiglStyleWindow } from './ZartiglStyleWindow';

const CodeEditor = lazy(() =>
  import('@/components/code-editor').then((m) => ({ default: m.CodeEditor })),
);

const defaultApi = createViewEditApi();

const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_style: 'app_style_bad_style',
  bad_custom_json: 'app_style_bad_custom_json',
};

/** All open style windows (one per view): vector, raster for hosted rasters, 4D cube for zartigl views. */
export function ViewStyleEditorWindows({ api = defaultApi }: { api?: ViewEditApi }) {
  const { views, styleEditors } = useViews();
  const { language } = useI18n();
  const open = useSyncExternalStore(styleEditors.subscribe, styleEditors.getSnapshot);
  return open.map(({ key, request }) => {
    const at = parseMetaKey(key);
    if (!at) return null;
    const view = views?.find((v) => v.id === at.view);
    const known = view?.title;
    const title = known ? resolveText(known, language).text || at.view : at.view;
    if (view && viewType(view.type).zartiglStyle)
      return (
        <ZartiglStyleWindow
          key={key}
          project={at.project}
          viewId={at.view}
          title={title}
          focusRequest={request}
          onClose={() => styleEditors.close(key)}
          api={api}
        />
      );
    if (view && viewType(view.type).rasterStyle)
      return (
        <RasterStyleWindow
          key={key}
          project={at.project}
          viewId={at.view}
          title={title}
          focusRequest={request}
          onClose={() => styleEditors.close(key)}
          api={api}
        />
      );
    return (
      <StyleWindow
        key={key}
        project={at.project}
        viewId={at.view}
        title={title}
        focusRequest={request}
        onClose={() => styleEditors.close(key)}
        api={api}
      />
    );
  });
}

type Loading =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; form: EditForm; baseSpec: VectorSpec };

export interface StyleWindowProps {
  project: string;
  viewId: string;
  title: string;
  focusRequest?: number;
  onClose: () => void;
  api?: ViewEditApi;
  loadClasses?: LoadClasses;
  loadSprites?: () => Promise<SpriteEntry[]>;
  /** Pause before the map shows an edit (ms); 0: at once. */
  previewDelay?: number;
}

function defaultLoadSprites(): Promise<SpriteEntry[]> {
  if (typeof window === 'undefined') return Promise.resolve([]);
  return loadSpriteIndex(assetBase(import.meta.env, window.location.origin));
}

const move = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
};

export function StyleWindow({
  project,
  viewId,
  title,
  focusRequest,
  onClose,
  api = defaultApi,
  loadClasses = defaultLoadClasses,
  loadSprites = defaultLoadSprites,
  previewDelay = 150,
}: StyleWindowProps) {
  const { t, language } = useI18n();
  const { active, reload, stylePreviews } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const isOnMap = activeIds.includes(viewId);
  const liveId = useId();

  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<StyleDraft | null>(null);
  const [baseline, setBaseline] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  const [attribute, setAttribute] = useState('');
  // The layer of the archive of a PMTiles view.
  const [archiveLayer, setArchiveLayer] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [columns, setColumns] = useState<SourceInfo['attributes']>([]);
  const [values, setValues] = useState<Classes | null>(null);
  const [sprites, setSprites] = useState<SpriteEntry[]>([]);
  const [autoOpen, setAutoOpen] = useState(false);
  const [labelsFor, setLabelsFor] = useState<string | null>(null);

  const readAgain = () => {
    setLoad({ state: 'loading' });
    setReads((n) => n + 1);
  };

  useEffect(() => {
    const abort = new AbortController();
    void api.load(project, viewId, abort.signal).then((form) => {
      if (abort.signal.aborted) return;
      const baseSpec = form && vectorStyled(form.type) ? decodeVector(form.data) : null;
      if (!form || !baseSpec) {
        setLoad({ state: 'failed' });
        setDraft(null);
        setVersion(null);
        return;
      }
      const next = decodeStyleDraft(form.data, baseSpec.geometry);
      setLoad({ state: 'ready', form, baseSpec });
      setDraft(next);
      setBaseline(JSON.stringify(encodeStyleDraft(next, baseSpec.numeric)));
      setVersion(form.versionId);
      setAttribute(baseSpec.attribute ?? '');
      setArchiveLayer(form.hosted?.layer ?? '');
      setRefusal(null);
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const form = load.state === 'ready' ? load.form : null;
  const baseSpec = load.state === 'ready' ? load.baseSpec : null;
  const layer = form?.source?.layer?.id ?? null;
  // A PMTiles view: its layers and their fields come with the form.
  const hosted = form?.hosted ?? null;
  const canPick = Boolean(form?.pickSources && layer) || hosted !== null;
  const pickColumns = useMemo(
    () => (hosted ? hostedColumns(hosted, archiveLayer) : columns),
    [hosted, archiveLayer, columns],
  );

  // Columns of the source, for the attribute picker (publishers).
  useEffect(() => {
    if (!canPick || !layer) return;
    const abort = new AbortController();
    void api.sourceInfo(project, viewId, layer, abort.signal).then((info) => {
      if (!abort.signal.aborted) setColumns(info?.attributes ?? []);
    });
    return () => abort.abort();
  }, [api, project, viewId, layer, canPick]);

  // Values of the attribute: categories offered while typing, range in the header
  // (counted in the table of a vector view; an archive has none).
  useEffect(() => {
    if (!attribute || !form || hosted) return;
    const abort = new AbortController();
    void loadClasses(
      project,
      viewId,
      { attribute, method: 'equal_interval', bins: 2 },
      abort.signal,
    ).then((c) => {
      if (!abort.signal.aborted) setValues(c);
    });
    return () => abort.abort();
  }, [loadClasses, project, viewId, attribute, form, hosted]);

  useEffect(() => {
    let alive = true;
    void loadSprites().then((list) => {
      if (alive) setSprites(list);
    });
    return () => {
      alive = false;
    };
  }, [loadSprites]);

  const geometry: GeometryKind = baseSpec?.geometry ?? 'point';
  const storedAttribute = baseSpec?.attribute ?? '';
  const layerChanged = hosted !== null && archiveLayer !== (hosted.layer ?? '');
  const attributeChanged = Boolean(baseSpec) && (attribute !== storedAttribute || layerChanged);
  const chosenType = pickColumns.find((c) => c.name === attribute)?.type;
  const numeric = attributeChanged ? chosenType === 'number' : (baseSpec?.numeric ?? false);

  const encoded = useMemo(
    () => (draft ? JSON.stringify(encodeStyleDraft(draft, numeric)) : ''),
    [draft, numeric],
  );
  const dirty = (Boolean(draft) && encoded !== baseline) || attributeChanged;

  // Live map and legend: only once edited (no layer rebuild on open). Tiles
  // carry the stored attribute: another one shows once saved.
  useEffect(() => {
    if (!baseSpec || !draft) return;
    if (!dirty || attributeChanged) {
      stylePreviews.clear(viewId);
      return;
    }
    const show = () => stylePreviews.set(viewId, draftToVectorSpec(baseSpec, draft));
    if (previewDelay <= 0) {
      show();
      return;
    }
    // Typing redraws the layers once it pauses, not at every key.
    const timer = setTimeout(show, previewDelay);
    return () => clearTimeout(timer);
  }, [baseSpec, draft, dirty, attributeChanged, stylePreviews, viewId, previewDelay]);
  useEffect(() => () => stylePreviews.clear(viewId), [stylePreviews, viewId]);

  const issues = useMemo(() => (draft ? validateStyleDraft(draft, numeric) : {}), [draft, numeric]);
  const hasIssues = Object.keys(issues).length > 0;

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  const save = async () => {
    if (!form || !draft || !version || saving || hasIssues) return;
    const styleObj = encodeStyleDraft(draft, numeric);
    const snapshot = JSON.stringify(styleObj);
    // The former attribute stays among the columns of the tiles (popups, tables).
    const source =
      attributeChanged && form.source && !hosted
        ? sourceBody({
            ...form.source,
            attribute,
            attributes: [...new Set([...form.source.attributes, storedAttribute])].filter(Boolean),
          })
        : null;
    setSaving(true);
    setRefusal(null);
    const res = await api.save(project, viewId, {
      ...styleBody(version, styleObj),
      ...(source ? { source } : {}),
      ...(hosted && attributeChanged ? hostedBody(archiveLayer, attribute) : {}),
    });
    setSaving(false);
    if (res.ok) {
      setVersion(res.versionId);
      setBaseline(snapshot);
      setSavedAt(new Date());
      notify({ title: t('app_view_edit_saved', { title }), level: 'success', reveal: false });
      reload();
      // Another attribute: read the view again (its tiles and type changed).
      if (source || (hosted && attributeChanged)) readAgain();
      return;
    }
    setRefusal(SAVE_ERRORS[res.error] ?? 'app_view_edit_issues');
  };

  const assetRoot = useMemo(
    () => (typeof window === 'undefined' ? '' : assetBase(import.meta.env, window.location.origin)),
    [],
  );
  const symbols: SymbolOption[] = useMemo(
    () => symbolOptions(sprites, geometry, assetRoot),
    [sprites, geometry, assetRoot],
  );
  const hints = useMemo(
    () => (values?.kind === 'text' ? values.classes.map((c) => c.value) : []),
    [values],
  );

  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;
  const ruleName = (i: number) => t('app_style_rule_n', { n: String(i + 1) });
  const set = (patch: Partial<StyleDraft>) => draft && setDraft({ ...draft, ...patch });
  const setRule = (index: number, next: StyleRuleDraft) =>
    draft && setDraft({ ...draft, rules: draft.rules.map((r, i) => (i === index ? next : r)) });

  const sections: Section[] = [];
  if (draft) {
    sections.push(
      {
        id: `${liveId}-rules`,
        label: t('app_style_tab_rules'),
        aside: draft.rules.length,
        actions: (
          <Button disabled={!attribute || hosted !== null} onClick={() => setAutoOpen(true)}>
            <Wand2 aria-hidden="true" className="size-3.5" />
            {t('app_style_auto_open')}
          </Button>
        ),
        children: (
          <div className="flex flex-col gap-3">
            {attributeChanged && draft.rules.length > 0 && (
              <p role="status" className="rounded-[5px] bg-surface-faded px-3 py-2 text-small">
                {t('app_style_attribute_changed', { attribute: storedAttribute })}
              </p>
            )}
            {issues.rules && (
              <p role="alert" className="text-small text-destructive">
                {t(issues.rules)}
              </p>
            )}
            {draft.rules.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-[10px] bg-surface-faded p-4">
                <p className="text-small text-muted-foreground">{t('app_style_no_rules')}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <RuleHeader numeric={numeric} geometry={geometry} />
                <SortableList
                  aria-label={t('app_style_tab_rules')}
                  items={draft.rules}
                  getKey={(r) => r.id}
                  itemLabel={(r, i) => {
                    const text = r.label[language] ?? r.label.en ?? r.value;
                    return text ? `${ruleName(i)}, ${text}` : ruleName(i);
                  }}
                  onMove={(from, to) => setDraft({ ...draft, rules: move(draft.rules, from, to) })}
                  actions={(rule, index) => [
                    {
                      id: 'labels',
                      label: t('app_style_labels_all'),
                      icon: Languages,
                      onSelect: () => setLabelsFor(rule.id),
                    },
                    {
                      id: 'duplicate',
                      label: t('app_style_duplicate_rule'),
                      icon: Copy,
                      onSelect: () =>
                        setDraft({
                          ...draft,
                          rules: [
                            ...draft.rules.slice(0, index + 1),
                            { ...rule, id: makeRuleId(), label: { ...rule.label } },
                            ...draft.rules.slice(index + 1),
                          ],
                        }),
                    },
                    {
                      id: 'delete',
                      label: t('app_style_remove_rule'),
                      icon: Trash2,
                      destructive: true,
                      onSelect: () =>
                        setDraft({ ...draft, rules: draft.rules.filter((_, i) => i !== index) }),
                    },
                  ]}>
                  {(rule, index) => (
                    <RuleRow
                      rule={rule}
                      name={ruleName(index)}
                      numeric={numeric}
                      geometry={geometry}
                      symbols={symbols}
                      swatches={SWATCH_ROWS}
                      hintsList={hints.length > 0 ? `${liveId}-values` : undefined}
                      labelsOpen={labelsFor === rule.id}
                      onLabelsOpenChange={(o) => setLabelsFor(o ? rule.id : null)}
                      onChange={(next) => setRule(index, next)}
                    />
                  )}
                </SortableList>
              </div>
            )}
            <div>
              <Button onClick={() => set({ rules: [...draft.rules, createEmptyRule(geometry)] })}>
                <Plus aria-hidden="true" className="size-3.5" />
                {t('app_style_add_rule')}
              </Button>
            </div>
            <div className="mt-2 flex flex-col gap-3">
              {numeric && (
                <SwitchRow
                  label={t('app_style_include_upper')}
                  hint={t('app_style_include_upper_hint')}
                  checked={draft.includeUpperBound}
                  onChange={(includeUpperBound) => set({ includeUpperBound })}
                />
              )}
              <SwitchRow
                label={t('app_style_reverse_layer')}
                hint={t('app_style_reverse_layer_hint')}
                checked={draft.reverseLayer}
                onChange={(reverseLayer) => set({ reverseLayer })}
              />
              {geometry === 'point' && (
                <SwitchRow
                  label={t('app_style_show_symbol_label')}
                  hint={t('app_style_show_symbol_label_hint')}
                  checked={draft.showSymbolLabel}
                  onChange={(showSymbolLabel) => set({ showSymbolLabel })}
                />
              )}
            </div>
          </div>
        ),
      },
      {
        id: `${liveId}-nulls`,
        label: t('app_style_tab_nulls'),
        children: (
          <div className="flex flex-col gap-3">
            <SwitchRow
              label={t('app_style_hide_nulls')}
              hint={t('app_style_hide_nulls_hint')}
              checked={draft.hideNulls}
              onChange={(hideNulls) => set({ hideNulls })}
            />
            {!draft.hideNulls && (
              <div className="flex flex-col gap-1">
                <RuleHeader numeric={numeric} geometry={geometry} />
                {/* In line with the sortable rules: no handle, the same menu. */}
                <div className="group/row flex items-center gap-1.5 py-1 ps-7 pe-1">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <RuleRow
                      nullRule
                      rule={draft.nulls}
                      name={t('app_style_tab_nulls')}
                      numeric={numeric}
                      geometry={geometry}
                      symbols={symbols}
                      swatches={SWATCH_ROWS}
                      labelsOpen={labelsFor === 'nulls'}
                      onLabelsOpenChange={(o) => setLabelsFor(o ? 'nulls' : null)}
                      onChange={(nulls) => set({ nulls })}
                    />
                  </div>
                  <RowMenu
                    label={t('ui_row_actions', { item: t('app_style_tab_nulls') })}
                    groups={[
                      [
                        {
                          id: 'labels',
                          label: t('app_style_labels_all'),
                          icon: Languages,
                          onSelect: () => setLabelsFor('nulls'),
                        },
                      ],
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
        ),
      },
      {
        id: `${liveId}-legend`,
        label: t('fold_view_legend'),
        children: (
          <I18nField
            label={t('schema_style_title_legend')}
            field="titleLegend"
            values={draft.titleLegend}
            error={() => undefined}
            onChange={(titleLegend) => set({ titleLegend })}
          />
        ),
      },
    );
    if (geometry === 'polygon')
      sections.push({
        id: `${liveId}-outline`,
        label: t('app_style_border_title'),
        children: (
          <div className="flex flex-col gap-3">
            <SwitchRow
              label={t('app_style_border_enable')}
              checked={draft.border.enable}
              onChange={(enable) => set({ border: { ...draft.border, enable } })}
            />
            {draft.border.enable && (
              <>
                <SwitchRow
                  label={t('app_style_border_auto')}
                  hint={t('app_style_border_auto_hint')}
                  checked={draft.border.auto}
                  onChange={(auto) => set({ border: { ...draft.border, auto } })}
                />
                {draft.border.auto ? (
                  <OpacityRow
                    value={draft.border.opacity}
                    onChange={(opacity) => set({ border: { ...draft.border, opacity } })}
                  />
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="text-body">{t('app_style_color')}</span>
                    <ColourField
                      variant="field"
                      label={t('app_style_border_title')}
                      value={{ color: draft.border.color, opacity: draft.border.opacity }}
                      swatches={SWATCH_ROWS}
                      onChange={({ color, opacity }) =>
                        set({
                          border: {
                            ...draft.border,
                            color,
                            opacity: opacity ?? draft.border.opacity,
                          },
                        })
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
        ),
      });
    sections.push(
      {
        id: `${liveId}-zoom`,
        label: t('app_style_zoom_title'),
        children: (
          <ZoomFields draft={draft} geometry={geometry} onChange={(zoom) => set({ zoom })} />
        ),
      },
      {
        id: `${liveId}-custom`,
        label: t('app_style_tab_custom'),
        hint: t('app_style_custom_hint'),
        children: (
          <div className="flex flex-col gap-2">
            {issues.customJson && (
              <p role="alert" className="text-small text-destructive">
                {t(issues.customJson)}
              </p>
            )}
            <div className="min-h-[220px] overflow-hidden rounded-[5px] border border-input">
              <Suspense
                fallback={
                  <p className="p-3 text-small text-muted-foreground">
                    {t('app_view_edit_loading')}
                  </p>
                }>
                <CodeEditor
                  label={t('app_style_tab_custom')}
                  value={draft.customJson}
                  onChange={(customJson) => set({ customJson })}
                />
              </Suspense>
            </div>
          </div>
        ),
      },
    );
  }

  return (
    <>
      <FloatingWindow
        data-slot="view-style-editor"
        title={
          <>
            {t('btn_opt_edit_style')} : <span className="text-muted-foreground">{title}</span>
          </>
        }
        onClose={requestClose}
        focusRequest={focusRequest}
        initial={{
          x: Math.min(500, Math.max(15, vw - 900)),
          y: 40,
          width: Math.min(880, vw - 30),
          height: Math.min(780, Math.round(vh * 0.88)),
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
          {draft && baseSpec && (
            // No edit while saving: a new attribute reads the view again after.
            <div className="contents" inert={saving}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 pt-4 pb-1">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="text-small text-muted-foreground">
                    {t('app_style_styled_by')}
                  </span>
                  {hosted && hosted.layers.length > 1 && (
                    <Select
                      value={archiveLayer}
                      onValueChange={(next) => {
                        setArchiveLayer(next);
                        setAttribute('');
                      }}>
                      <SelectTrigger
                        aria-label={t('app_style_archive_layer')}
                        className="h-8 w-auto min-w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {hosted.layers.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            {l.id}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {canPick && pickColumns.length > 0 ? (
                    <Select value={attribute} onValueChange={setAttribute}>
                      <SelectTrigger
                        aria-label={t('app_style_styled_by')}
                        className="h-8 w-auto min-w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {pickColumns.map((c) => (
                          <SelectItem key={c.name} value={c.name}>
                            {c.name}
                            <span className="text-meta text-muted-foreground">
                              {c.type === 'number'
                                ? t('app_style_type_number')
                                : t('app_style_type_text')}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Badge variant="secondary">{attribute || '—'}</Badge>
                  )}
                  <Badge variant="outline">{t(GEOMETRY_LABELS[geometry])}</Badge>
                  <ValuesMeta values={values} attribute={attribute} />
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor={`${liveId}-live`} className="text-small">
                    {t('app_style_live')}
                  </label>
                  <Switch
                    id={`${liveId}-live`}
                    checked={isOnMap}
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
              {/* One list of the values for every category field. */}
              {!numeric && hints.length > 0 && (
                <datalist id={`${liveId}-values`}>
                  {hints.slice(0, 200).map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              )}
            </div>
          )}
        </WindowBody>
      </FloatingWindow>
      {autoOpen && draft && attribute && (
        <AutoStyleWindow
          project={project}
          viewId={viewId}
          title={title}
          attribute={attribute}
          numeric={numeric}
          geometry={geometry}
          current={draft.rules}
          loadClasses={loadClasses}
          onApply={(rules) => setDraft({ ...draft, rules })}
          onClose={() => setAutoOpen(false)}
        />
      )}
    </>
  );
}

const GEOMETRY_LABELS: Record<GeometryKind, MessageKey> = {
  point: 'app_style_geom_point',
  line: 'app_style_geom_line',
  polygon: 'app_style_geom_polygon',
};

/** Range (numbers) or count of values (texts) of the attribute. */
function ValuesMeta({ values, attribute }: { values: Classes | null; attribute: string }) {
  const { t, language } = useI18n();
  if (!values || values.attribute !== attribute) return null;
  const n = new Intl.NumberFormat(language, { maximumSignificantDigits: 6 });
  return (
    <span className="text-meta text-muted-foreground">
      {/* No value at all: no range (the bounds of nothing read 0). */}
      {values.kind === 'number' && values.count > 0
        ? t('app_style_range', { min: n.format(values.min), max: n.format(values.max) })
        : t('app_style_values_count', {
            count:
              values.kind === 'number'
                ? '0'
                : `${values.classes.length}${values.truncated ? '+' : ''}`,
          })}
    </span>
  );
}

/** Zoom range (two thumbs) and, for points and lines, the size scaling. */
function ZoomFields({
  draft,
  geometry,
  onChange,
}: {
  draft: StyleDraft;
  geometry: GeometryKind;
  onChange: (zoom: StyleDraft['zoom']) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const { zoom } = draft;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex max-w-md flex-col gap-1.5">
        <div className="flex items-center justify-between text-small">
          <span id={id}>{t('app_style_zoom_range')}</span>
          <span className="text-muted-foreground tabular-nums">
            {zoom.min} – {zoom.max}
          </span>
        </div>
        <Slider
          aria-labelledby={id}
          min={0}
          max={24}
          step={1}
          minStepsBetweenThumbs={1}
          value={[zoom.min, zoom.max]}
          thumbLabels={[t('app_style_zoom_min'), t('app_style_zoom_max')]}
          onValueChange={([min = 0, max = 22]) => onChange({ ...zoom, min, max })}
        />
      </div>
      {hasSize(geometry) && (
        <div className="grid max-w-md grid-cols-3 gap-3">
          <ZoomNumber
            label={t('app_style_zoom_factor_min')}
            value={zoom.factorMin}
            min={0}
            max={100}
            onChange={(factorMin) => onChange({ ...zoom, factorMin })}
          />
          <ZoomNumber
            label={t('app_style_zoom_factor_max')}
            value={zoom.factorMax}
            min={0}
            max={100}
            onChange={(factorMax) => onChange({ ...zoom, factorMax })}
          />
          <ZoomNumber
            label={t('app_style_zoom_exponent')}
            value={zoom.exponent}
            min={0.01}
            max={10}
            onChange={(exponent) => onChange({ ...zoom, exponent })}
          />
        </div>
      )}
    </div>
  );
}

function ZoomNumber({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={0.1}
        defaultValue={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
      />
    </div>
  );
}
