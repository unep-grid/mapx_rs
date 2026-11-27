// SPDX-License-Identifier: GPL-3.0-or-later
// The views filter bar (docs/views.md): one row with the search field, the
// "activated views only" toggle and the Filters button. The button shows how
// many views are shown, with a dot when facets are picked, and opens the
// facets with their counts (facets.ts). On a narrow panel the buttons keep
// their icon and the count only.
import { useId, useRef } from 'react';
import type * as React from 'react';

import { filterIcons } from '@/components/icons';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { ACCESS, type Access, activeFacetCount, type FacetCounts, type Facets, NO_FACETS, toggleFacet } from './facets';
import { VIEW_TYPES, type ViewType } from './types';

export interface ViewsFilterBarProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** Extra keys on the search field (ArrowDown into the list). */
  onQueryKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  /** Id of the list the search filters, when it is shown. */
  controls?: string;
  activeOnly: boolean;
  /** Whether any view is on the map: the toggle is greyed out otherwise (unless pressed). */
  anyActive: boolean;
  onActiveOnlyChange: (on: boolean) => void;
  /** Focus target kept by the panel (focus lands here when the list empties). */
  activeOnlyRef?: React.Ref<HTMLButtonElement>;
  facets: Facets;
  onFacetsChange: (facets: Facets) => void;
  counts: FacetCounts;
  shown: number;
  total: number;
}

/** Round bar button (mockup): 36 px high, bordered, contrast on hover. */
const barButton = cn(
  'relative inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-input bg-background text-body text-foreground hover:bg-surface-contrast',
  focusRing,
);

const ACCESS_LABEL: Record<Access, MessageKey> = { public: 'public', restricted: 'app_filter_restricted' };

export function ViewsFilterBar(props: ViewsFilterBarProps) {
  const { query, onQueryChange, onQueryKeyDown, controls, activeOnly, anyActive, onActiveOnlyChange, activeOnlyRef } = props;
  const { facets, onFacetsChange, counts, shown, total } = props;
  const { t } = useI18n();
  const SearchIcon = filterIcons.search;
  const ActiveIcon = filterIcons.activeOnly;
  const FiltersIcon = filterIcons.filters;
  const OpenIcon = filterIcons.open;
  const picked = activeFacetCount(facets);
  /** Facets in the popover: focus moves to the first one when Clear all disables itself. */
  const facetsRef = useRef<HTMLDivElement>(null);

  return (
    <div data-slot="views-filter-bar" className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          className="rounded-full ps-9"
          aria-label={t('view_filter_input')}
          aria-controls={controls}
          placeholder={t('view_filter_input')}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={onQueryKeyDown}
        />
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={activeOnlyRef}
            type="button"
            aria-pressed={activeOnly}
            disabled={!anyActive && !activeOnly}
            aria-label={t('btn_filter_checked')}
            onClick={() => onActiveOnlyChange(!activeOnly)}
            // Filled when on, like a pressed map control; a thicker border in forced colours.
            className={cn(barButton, 'w-9 disabled:opacity-50 aria-pressed:bg-foreground aria-pressed:text-background forced-colors:aria-pressed:border-[3px]')}
          >
            <ActiveIcon aria-hidden="true" className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{t('btn_filter_checked')}</TooltipContent>
      </Tooltip>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-active={picked > 0 || undefined}
            className={cn(barButton, 'group/filters px-3 data-active:border-ring data-active:border-2')}
          >
            <FiltersIcon aria-hidden="true" className="size-4" />
            {/* An icon is enough; the name stays for screen readers. */}
            <span className="sr-only">{t('app_filters')}</span>{' '}
            {/* Room for "total / total": the button keeps its width as the count changes. */}
            <span
              data-slot="filters-count"
              className="text-center text-muted-foreground tabular-nums"
              dir="ltr"
              style={{ minWidth: `${2 * String(total).length + 3}ch` }}
            >
              {shown} / {total}
            </span>
            {picked > 0 && (
              <>
                <span aria-hidden="true" className="absolute -end-0.5 -top-0.5 size-2.5 rounded-full border-2 border-background bg-ring" />
                <span className="sr-only">{t('app_filter_active')}</span>
              </>
            )}
            <OpenIcon aria-hidden="true" className="size-4 transition-transform group-data-[state=open]/filters:rotate-180 @max-[470px]:hidden" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label={t('app_filters')}
          className="flex max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto rounded-lg p-3"
        >
          <div ref={facetsRef} className="flex flex-col gap-3">
          <FacetGroup legend={t('search_view_type')}>
            {VIEW_TYPES.map((type: ViewType) => (
              <FacetOption
                key={type}
                label={t(type)}
                count={counts.type[type]}
                checked={facets.type.has(type)}
                onToggle={() => onFacetsChange(toggleFacet(facets, 'type', type))}
              />
            ))}
          </FacetGroup>
          <FacetGroup legend={t('vf_group_rights')}>
            {ACCESS.map((access) => (
              <FacetOption
                key={access}
                label={t(ACCESS_LABEL[access])}
                count={counts.access[access]}
                checked={facets.access.has(access)}
                onToggle={() => onFacetsChange(toggleFacet(facets, 'access', access))}
              />
            ))}
          </FacetGroup>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={picked === 0}
              onClick={() => {
                onFacetsChange(NO_FACETS);
                facetsRef.current?.querySelector<HTMLElement>('[role="checkbox"]')?.focus();
              }}
              className={cn('rounded-lg px-2.5 py-1 text-small text-foreground hover:bg-surface-contrast disabled:opacity-50', focusRing)}
            >
              {t('btn_clear_all')}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function FacetGroup({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="mb-1 w-full border-b border-border pb-0.5 text-small text-muted-foreground">{legend}</legend>
      <div className="grid grid-cols-1 gap-x-4 min-[22rem]:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function FacetOption({ label, count, checked, onToggle }: { label: string; count: number; checked: boolean; onToggle: () => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-1 text-body hover:bg-surface-contrast">
      <Checkbox id={id} checked={checked} onCheckedChange={onToggle} />
      <span className="min-w-0 flex-1 break-words">{label}</span>{' '}
      <span className={cn('tabular-nums', count === 0 ? 'text-muted-foreground' : 'text-foreground')}>{count}</span>
    </label>
  );
}
