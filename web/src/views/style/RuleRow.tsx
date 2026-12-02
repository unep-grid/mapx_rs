// SPDX-License-Identifier: GPL-3.0-or-later
// One rule of the style window, inside its sortable row: colour (and
// opacity), value or range, label, size, symbol. The labels in every
// language open from the row menu, anchored on the label field.
import { ColourField } from '@/components/colour-field';
import { I18nField } from '@/components/form-fields';
import { type SymbolOption, SymbolPicker } from '@/components/symbol-picker';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';
import { ruleIssues, type StyleRuleDraft } from '@/map/style-draft';
import type { GeometryKind } from '@/map/vector-style';

export interface RuleRowProps {
  rule: StyleRuleDraft;
  /** Name of the rule for its fields ("rule 2"). */
  name: string;
  numeric: boolean;
  geometry: GeometryKind;
  symbols: readonly SymbolOption[];
  swatches: readonly (readonly string[])[];
  /** Id of the shared datalist of the attribute values, offered while typing a category. */
  hintsList?: string;
  labelsOpen?: boolean;
  onLabelsOpenChange?: (open: boolean) => void;
  onChange: (next: StyleRuleDraft) => void;
  /** The null rule: its value may be empty (no value). */
  nullRule?: boolean;
}

/** Column widths shared by the rows and their header. */
export const ruleColumns = {
  swatch: 'w-9 shrink-0',
  value: 'min-w-14 flex-1',
  to: 'min-w-14 flex-1',
  label: 'min-w-20 flex-[1.6]',
  size: 'w-16 shrink-0',
  symbol: 'w-9 shrink-0',
};

export const hasSize = (g: GeometryKind) => g !== 'polygon';
/** Lines draw no symbol (vector-style.ts). */
export const hasSymbol = (g: GeometryKind) => g !== 'line';

/** The header of the rule columns (decorative: every field is named). */
export function RuleHeader({ numeric, geometry }: { numeric: boolean; geometry: GeometryKind }) {
  const { t } = useI18n();
  const cell = 'truncate text-meta text-muted-foreground';
  return (
    <div aria-hidden="true" className="flex items-center gap-2 ps-7 pe-9">
      {/* The swatch needs no title, and the column is too narrow for one. */}
      <span className={ruleColumns.swatch} />
      <span className={cn(cell, ruleColumns.value)}>
        {numeric ? t('app_style_value_from') : t('app_style_value')}
      </span>
      {numeric && <span className={cn(cell, ruleColumns.to)}>{t('app_style_value_to')}</span>}
      <span className={cn(cell, ruleColumns.label)}>{t('app_style_label')}</span>
      {hasSize(geometry) && (
        <span className={cn(cell, ruleColumns.size)}>{t('app_style_size')}</span>
      )}
      {hasSymbol(geometry) && (
        <span className={cn(cell, ruleColumns.symbol)}>{t('app_style_symbol')}</span>
      )}
    </div>
  );
}

export function RuleRow({
  rule,
  name,
  numeric,
  geometry,
  symbols,
  swatches,
  hintsList,
  labelsOpen = false,
  onLabelsOpenChange,
  onChange,
  nullRule = false,
}: RuleRowProps) {
  const { t, language } = useI18n();
  const issues = nullRule ? { value: false, valueTo: false } : ruleIssues(rule, numeric);
  const label = rule.label[language] ?? rule.label.en ?? '';
  const others = Object.entries(rule.label).filter(([l, v]) => l !== language && v.trim()).length;

  return (
    <>
      <ColourField
        label={t('app_style_color_of', { item: name })}
        value={{ color: rule.color, opacity: rule.opacity }}
        swatches={swatches}
        onChange={({ color, opacity }) =>
          onChange({ ...rule, color, opacity: opacity ?? rule.opacity })
        }
      />
      <Input
        aria-label={`${numeric && !nullRule ? t('app_style_value_from') : t('app_style_value')}, ${name}`}
        aria-invalid={issues.value || undefined}
        placeholder={nullRule ? t('app_style_null_placeholder') : undefined}
        value={rule.value}
        list={numeric ? undefined : hintsList}
        inputMode={numeric ? 'decimal' : undefined}
        onChange={(e) => onChange({ ...rule, value: e.target.value })}
        className={cn('ps-2.5', ruleColumns.value)}
      />
      {numeric && !nullRule && (
        <Input
          aria-label={`${t('app_style_value_to')}, ${name}`}
          aria-invalid={issues.valueTo || undefined}
          value={rule.valueTo}
          inputMode="decimal"
          onChange={(e) => onChange({ ...rule, valueTo: e.target.value })}
          className={cn('ps-2.5', ruleColumns.to)}
        />
      )}
      {numeric && nullRule && <span aria-hidden="true" className={ruleColumns.to} />}
      <Popover open={labelsOpen} onOpenChange={onLabelsOpenChange}>
        <PopoverAnchor asChild>
          <div className={cn('relative', ruleColumns.label)}>
            <Input
              aria-label={`${t('app_style_label')}, ${name}`}
              value={label}
              onChange={(e) =>
                onChange({ ...rule, label: { ...rule.label, [language]: e.target.value } })
              }
              className={cn('ps-2.5', others > 0 && 'pe-9')}
            />
            {others > 0 && (
              <span
                title={t('app_style_labels_count', { count: String(others) })}
                className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-meta text-muted-foreground tabular-nums">
                +{others}
              </span>
            )}
          </div>
        </PopoverAnchor>
        <PopoverContent align="start" className="w-80">
          <I18nField
            label={`${t('app_style_label')}, ${name}`}
            field={`label-${rule.id}`}
            values={rule.label}
            error={() => undefined}
            onChange={(next) => onChange({ ...rule, label: next })}
          />
        </PopoverContent>
      </Popover>
      {hasSize(geometry) && (
        <Input
          type="number"
          aria-label={`${t('app_style_size')}, ${name}`}
          min={0}
          max={500}
          step={1}
          value={rule.size === null ? '' : String(rule.size)}
          onChange={(e) => {
            const raw = e.target.value.trim();
            const n = Number(raw);
            if (!raw) onChange({ ...rule, size: null });
            else if (Number.isFinite(n) && n >= 0) onChange({ ...rule, size: n });
          }}
          className={cn('ps-2.5', ruleColumns.size)}
        />
      )}
      {hasSymbol(geometry) && (
        <SymbolPicker
          label={t('app_style_symbol_of', { item: name })}
          value={rule.sprite}
          symbols={symbols}
          onChange={(sprite) => onChange({ ...rule, sprite })}
        />
      )}
    </>
  );
}
