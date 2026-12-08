// SPDX-License-Identifier: GPL-3.0-or-later
// Dashboard widget showing feature attributes at a clicked map point, one
// sortable DataTable per hit view, with row checkboxes to filter features on
// the map.
import { useMemo, useSyncExternalStore } from 'react';

import { WidgetCard } from '@/components/dashboard';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { IconButton } from '@/components/icon-button';
import { playbackIcons } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n/context';
import {
  featureColumnNames,
  type InspectedFeature,
  type InspectedViewBlock,
} from '@/shell/inspect';
import { inspectStore, type InspectSnapshot } from '@/shell/inspect-store';
import { useViews } from '@/views/store';

function InspectBlockTable({
  block,
  collapsible,
}: {
  block: InspectedViewBlock;
  collapsible: boolean;
}) {
  const { t } = useI18n();
  const { filters } = useViews();
  const allFilters = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const activeFeatureIds = allFilters.get(block.viewId)?.featureIds ?? [];

  const columns = useMemo<DataTableColumn<InspectedFeature>[]>(
    () =>
      featureColumnNames(block.features).map((name) => ({
        id: name,
        header: name,
        accessor: (row) => row.properties[name],
      })),
    [block.features],
  );

  const selectedKeys = useMemo(() => new Set(activeFeatureIds.map(String)), [activeFeatureIds]);

  const idByKey = useMemo(() => {
    const map = new Map<string, string | number>();
    for (const f of block.features) {
      if (f.featureId !== null) map.set(f.key, f.featureId);
    }
    return map;
  }, [block.features]);

  const onSelectionChange = (nextKeys: Set<string>) => {
    const ids: (string | number)[] = [];
    for (const key of nextKeys) {
      const id = idByKey.get(key);
      if (id !== undefined) ids.push(id);
    }
    filters.set(block.viewId, { featureIds: ids });
  };

  const body = block.loading ? (
    <p className="py-2 text-small text-muted-foreground">…</p>
  ) : block.notice ? (
    <p className="py-2 text-small text-muted-foreground">{block.notice}</p>
  ) : block.features.length === 0 ? (
    <p className="py-2 text-small text-muted-foreground">{t('noValue')}</p>
  ) : columns.length === 0 ? (
    <p className="py-2 text-small text-muted-foreground">{t('noValue')}</p>
  ) : (
    <DataTable
      label={block.title}
      columns={columns}
      rows={block.features}
      getRowId={(r) => r.key}
      selectable={block.filterable && idByKey.size > 0}
      selectedIds={selectedKeys}
      onSelectionChange={onSelectionChange}
      density="compact"
      emptyLabel={t('noValue')}
      className="max-h-56"
    />
  );

  if (!collapsible) {
    return (
      <section data-slot="inspect-view-block" className="flex min-w-0 flex-col gap-1.5">
        {body}
      </section>
    );
  }

  return (
    <details
      open
      data-slot="inspect-view-block"
      className="flex min-w-0 flex-col gap-1.5 border-b border-border pb-2 last:border-b-0 last:pb-0">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-small text-foreground">
        <span className="truncate">{block.title}</span>
        {!block.loading && (
          <Badge variant="secondary" className="shrink-0">
            {block.features.length}
          </Badge>
        )}
      </summary>
      <div className="mt-1.5 min-w-0">{body}</div>
    </details>
  );
}

export function FeatureInspectWidgetCard({ snapshot }: { snapshot: InspectSnapshot }) {
  const { t } = useI18n();
  const { filters } = useViews();
  const single = snapshot.blocks.length === 1 ? snapshot.blocks[0] : null;
  const title = single ? single.title : t('app_feature_info');
  const subtitle =
    single && !single.loading && single.features.length > 1
      ? String(single.features.length)
      : undefined;

  const handleClose = () => {
    for (const b of snapshot.blocks) {
      if (filters.get(b.viewId).featureIds.length > 0) {
        filters.set(b.viewId, { featureIds: [] });
      }
    }
    inspectStore.clear();
  };

  const CloseIcon = playbackIcons.close;

  return (
    <WidgetCard
      title={title}
      subtitle={subtitle}
      width="full"
      height="auto"
      actions={
        <IconButton aria-label={t('btn_close')} onClick={handleClose} size="sm">
          <CloseIcon aria-hidden="true" className="size-4" />
        </IconButton>
      }>
      <div className="flex min-w-0 flex-col gap-2.5">
        {snapshot.blocks.map((block) => (
          <InspectBlockTable
            key={block.viewId}
            block={block}
            collapsible={snapshot.blocks.length > 1}
          />
        ))}
      </div>
    </WidgetCard>
  );
}
