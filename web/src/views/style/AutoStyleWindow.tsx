// SPDX-License-Identifier: GPL-3.0-or-later
// Auto style (legacy `auto_style`): classes of the attribute computed by the
// API (view_classes.rs), coloured by a palette or sized from start to end,
// previewed in a table, then applied as the rules of the style window.
import { Palette as PaletteIcon, Ruler } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';

import { ColourField } from '@/components/colour-field';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { SwitchRow } from '@/components/form-fields';
import { PalettePicker } from '@/components/palette-picker';
import { SegmentedControl } from '@/components/segmented-control';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { DEFAULT_PALETTE, PALETTES, SWATCH_ROWS } from '@/map/palettes';
import {
  type AutoStyleOptions,
  type ClassEntry,
  DEFAULT_RULE_COLOR,
  defaultSizeFor,
  rulesFromClasses,
  type StyleRuleDraft,
} from '@/map/style-draft';
import type { GeometryKind } from '@/map/vector-style';

import { type Classes, CLASS_METHODS, type ClassMethod, type LoadClasses } from '../classes';

const METHOD_LABELS: Record<ClassMethod, MessageKey> = {
  jenks: 'app_style_method_jenks',
  quantile: 'app_style_method_quantile',
  equal_interval: 'app_style_method_equal',
  heads_tails: 'app_style_method_heads_tails',
};
const GROUPS: Record<string, MessageKey> = {
  sequential: 'app_style_palette_sequential',
  diverging: 'app_style_palette_diverging',
  qualitative: 'app_style_palette_qualitative',
};

export interface AutoStyleWindowProps {
  project: string;
  viewId: string;
  title: string;
  attribute: string;
  numeric: boolean;
  geometry: GeometryKind;
  current: readonly StyleRuleDraft[];
  loadClasses: LoadClasses;
  onApply: (rules: StyleRuleDraft[]) => void;
  onClose: () => void;
}

/** A number field that keeps what is typed, and reports it when valid. */
function NumberField({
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
        step={1}
        defaultValue={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        className="w-28"
      />
    </div>
  );
}

export function AutoStyleWindow({
  project,
  viewId,
  title,
  attribute,
  numeric,
  geometry,
  current,
  loadClasses,
  onApply,
  onClose,
}: AutoStyleWindowProps) {
  const { t, language } = useI18n();
  const canSize = geometry !== 'polygon';
  const [mode, setMode] = useState<'colors' | 'sizes'>('colors');
  const [method, setMethod] = useState<ClassMethod>('jenks');
  const [bins, setBins] = useState(5);
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const [reverse, setReverse] = useState(false);
  const [opacity, setOpacity] = useState(0.7);
  const [size, setSize] = useState(defaultSizeFor(geometry));
  const [sizeStart, setSizeStart] = useState(5);
  const [sizeEnd, setSizeEnd] = useState(25);
  const [color, setColor] = useState(DEFAULT_RULE_COLOR);
  const [preserveLabels, setPreserveLabels] = useState(false);
  // The answer and the question it answers: another question shows loading.
  const asked = `${attribute}\n${method}\n${bins}`;
  const [answer, setAnswer] = useState<{ asked: string; classes: Classes | null } | null>(null);
  const classes: Classes | null | 'loading' = answer?.asked === asked ? answer.classes : 'loading';
  const [top, setTop] = useState(20);
  const opacityId = useId();

  // Classes of the attribute: asked again when the method or the bins change.
  useEffect(() => {
    const abort = new AbortController();
    const question = asked;
    const timer = setTimeout(() => {
      void loadClasses(project, viewId, { attribute, method, bins }, abort.signal).then((c) => {
        if (!abort.signal.aborted) setAnswer({ asked: question, classes: c });
      });
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [loadClasses, project, viewId, attribute, method, bins, asked]);

  const options: AutoStyleOptions = {
    mode: canSize ? mode : 'colors',
    palette,
    reverse,
    opacity,
    size,
    sizeStart,
    sizeEnd,
    color,
    preserveLabels,
    language,
  };
  const ready = classes !== 'loading' && classes !== null ? classes : null;
  // The classes kept: every range; the most frequent values (`all` is the renderer's catch-all).
  const entries = useMemo<ClassEntry[]>(
    () =>
      !ready
        ? []
        : ready.kind === 'text'
          ? ready.classes.filter((c) => c.value !== 'all').slice(0, top)
          : ready.classes,
    [ready, top],
  );
  const rules = useMemo(
    () => rulesFromClasses(entries, options, current),
    // The options object is rebuilt each render; its fields decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      entries,
      mode,
      palette,
      reverse,
      opacity,
      size,
      sizeStart,
      sizeEnd,
      color,
      preserveLabels,
      current,
    ],
  );
  const paletteOptions = useMemo(
    () =>
      PALETTES.map((p) => ({
        id: p.id,
        name: p.id,
        colors: p.colors(9),
        group: t(GROUPS[p.kind] ?? 'app_style_palette_sequential'),
      })),
    [t],
  );
  const percent = Math.round(opacity * 100);
  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;

  return (
    <FloatingWindow
      data-slot="auto-style"
      title={
        <>
          {t('app_style_auto_title')} : <span className="text-muted-foreground">{title}</span>
        </>
      }
      onClose={onClose}
      initial={{
        x: Math.max(15, Math.min(vw - 560, 140)),
        y: 64,
        width: Math.min(540, vw - 30),
        height: Math.min(780, vh - 90),
      }}
      minWidth={380}
      minHeight={360}
      footer={
        <div className="flex items-center gap-2">
          <Button onClick={onClose}>{t('btn_close')}</Button>
          <Button
            variant="primary"
            disabled={rules.length === 0}
            onClick={() => {
              onApply(rules);
              onClose();
            }}>
            {t('app_style_auto_apply')}
          </Button>
        </div>
      }>
      <WindowBody className="flex flex-col gap-5">
        <p className="text-small text-muted-foreground">{t('app_style_auto_of', { attribute })}</p>
        {canSize && (
          <SegmentedControl
            aria-label={t('app_style_auto_mode')}
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'colors', label: t('app_style_mode_colors'), icon: PaletteIcon },
              { value: 'sizes', label: t('app_style_mode_sizes'), icon: Ruler },
            ]}
          />
        )}
        {numeric && (
          <div className="flex flex-col gap-1.5">
            <span aria-hidden="true" className="text-small">
              {t('app_style_auto_method')}
            </span>
            <SegmentedControl
              aria-label={t('app_style_auto_method')}
              stretch
              value={method}
              onValueChange={setMethod}
              options={CLASS_METHODS.map((m) => ({ value: m, label: t(METHOD_LABELS[m]) }))}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-4">
          {numeric && (
            <NumberField
              label={t('app_style_auto_classes')}
              value={bins}
              min={2}
              max={100}
              onChange={setBins}
            />
          )}
          {!numeric && (
            <NumberField
              label={t('app_style_auto_values')}
              value={top}
              min={1}
              max={500}
              onChange={setTop}
            />
          )}
          {options.mode === 'colors' && canSize && (
            <NumberField
              label={t('app_style_size')}
              value={size}
              min={0}
              max={500}
              onChange={setSize}
            />
          )}
          {options.mode === 'sizes' && (
            <>
              <NumberField
                label={t('app_style_size_start')}
                value={sizeStart}
                min={0}
                max={500}
                onChange={setSizeStart}
              />
              <NumberField
                label={t('app_style_size_end')}
                value={sizeEnd}
                min={0}
                max={500}
                onChange={setSizeEnd}
              />
              <div className="flex flex-col gap-1.5">
                <span className="text-small">{t('app_style_color')}</span>
                <ColourField
                  variant="field"
                  label={t('app_style_color')}
                  value={{ color }}
                  swatches={SWATCH_ROWS}
                  onChange={(c) => setColor(c.color)}
                />
              </div>
            </>
          )}
        </div>
        {options.mode === 'colors' && (
          <div className="flex flex-col gap-2">
            <span className="text-small">{t('app_style_auto_palette')}</span>
            <PalettePicker
              aria-label={t('app_style_auto_palette')}
              value={palette}
              onChange={setPalette}
              palettes={paletteOptions}
            />
            <SwitchRow
              label={t('app_style_auto_reverse')}
              checked={reverse}
              onChange={setReverse}
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-small">
            <span id={opacityId}>{t('app_style_opacity')}</span>
            <span className="text-muted-foreground tabular-nums">{percent} %</span>
          </div>
          <Slider
            aria-labelledby={opacityId}
            min={0}
            max={100}
            step={5}
            value={[percent]}
            onValueChange={([v = 0]) => setOpacity(v / 100)}
          />
        </div>
        <SwitchRow
          label={t('app_style_auto_preserve')}
          hint={t('app_style_auto_preserve_hint')}
          checked={preserveLabels}
          onChange={setPreserveLabels}
        />
        <ClassesTable classes={classes} entries={entries} rules={rules} geometry={geometry} />
      </WindowBody>
    </FloatingWindow>
  );
}

/** The classes and the rules they make: what Apply writes. */
function ClassesTable({
  classes,
  entries,
  rules,
  geometry,
}: {
  classes: Classes | null | 'loading';
  entries: readonly ClassEntry[];
  rules: readonly StyleRuleDraft[];
  geometry: GeometryKind;
}) {
  const { t, language } = useI18n();
  if (classes === 'loading')
    return (
      <p role="status" className="text-small text-muted-foreground">
        {t('app_view_edit_loading')}
      </p>
    );
  if (!classes || classes.classes.length === 0)
    return (
      <p role="alert" className="text-small text-destructive">
        {t('app_style_auto_none')}
      </p>
    );
  const count = new Intl.NumberFormat(language);
  const caption =
    classes.kind === 'number'
      ? t('app_style_auto_caption_number', {
          classes: String(classes.classes.length),
          count: count.format(classes.count),
        })
      : t('app_style_auto_caption_text', { values: String(classes.classes.length) });
  const cell = 'px-2 py-1.5 text-start';
  return (
    <div className="flex flex-col gap-1.5">
      <table className="w-full border-collapse text-small">
        <caption className="pb-1.5 text-start text-small text-muted-foreground">
          {caption}
          {classes.kind === 'text' && classes.truncated && ` ${t('app_style_auto_truncated')}`}
        </caption>
        <thead>
          <tr className="border-b border-border text-meta text-muted-foreground">
            <th scope="col" className={cell}>
              {t('app_style_preview')}
            </th>
            <th scope="col" className={cell}>
              {t('app_style_label')}
            </th>
            <th scope="col" className={`${cell} text-end`}>
              {t('app_style_count')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r, i) => {
            const entry = entries[i];
            const px = Math.max(4, Math.min(28, r.size ?? 8));
            return (
              <tr key={r.id} className="border-b border-border last:border-b-0">
                <td className={cell}>
                  <span
                    aria-hidden="true"
                    className="flex size-7 items-center justify-center forced-color-adjust-none">
                    <span
                      className={geometry === 'point' ? 'rounded-full' : 'rounded-[3px]'}
                      style={{
                        backgroundColor: r.color,
                        opacity: r.opacity,
                        width: geometry === 'point' ? px : 22,
                        height:
                          geometry === 'point'
                            ? px
                            : geometry === 'line'
                              ? Math.max(2, px / 3)
                              : 16,
                      }}
                    />
                  </span>
                </td>
                <td className={cell}>
                  {r.label[language] ?? Object.values(r.label)[0] ?? r.value}
                </td>
                <td className={`${cell} text-end tabular-nums`}>
                  {entry ? count.format(entry.count) : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
