// SPDX-License-Identifier: GPL-3.0-or-later
// The EPSG code of a dataset (legacy `select_auto` EPSG list): a search by
// code or name in the coordinate systems of PostGIS (`GET /api/epsg`), the
// matches as choices, the one chosen said in full.
import { useEffect, useId, useState } from 'react';

import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { type Epsg, searchEpsg } from './epsg';

export function EpsgPicker({
  value,
  onChange,
  disabled,
}: {
  value: number | null;
  onChange: (srid: number) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const [q, setQ] = useState(value ? String(value) : '');
  const [codes, setCodes] = useState<Epsg[]>([]);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void searchEpsg(q.trim(), abort.signal).then(setCodes, () => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [q]);
  const chosen = codes.find((c) => c.srid === value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small text-muted-foreground">
        {t('up_select_epsg_code')}
      </label>
      <Input
        id={id}
        type="search"
        value={q}
        placeholder={t('app_up_epsg_search')}
        disabled={disabled}
        onChange={(e) => setQ(e.target.value)}
      />
      {value !== null && chosen && (
        <p className="text-small" aria-live="polite">
          {t('app_up_epsg_chosen', { srid: chosen.srid, name: chosen.name })}
        </p>
      )}
      {codes.length === 0 ? (
        <p className="text-small text-muted-foreground">{t('app_up_epsg_none')}</p>
      ) : (
        <ul
          className="flex max-h-40 flex-col overflow-y-auto rounded-md border border-border"
          aria-label={t('up_select_epsg_code')}>
          {codes.map((c) => (
            <li key={c.srid}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={c.srid === value}
                onClick={() => onChange(c.srid)}
                className={cn(
                  'flex w-full gap-2 px-2 py-1 text-start text-small hover:bg-accent',
                  focusRing,
                  c.srid === value && 'text-primary',
                )}>
                <span className="shrink-0 tabular-nums">{c.srid}</span>
                <span className="min-w-0 truncate text-muted-foreground">{c.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
