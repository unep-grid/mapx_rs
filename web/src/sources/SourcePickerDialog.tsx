// SPDX-License-Identifier: GPL-3.0-or-later
// Dialog to pick an editable source in the current project and open its
// multi-user attribute table editor in a floating window.
import { useCallback, useState } from 'react';

import { SearchSelect, type SearchSelectOption } from '@/components/search-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useI18n } from '@/i18n/context';
import { resolveText } from '@/views/model';

import { sourceEditorStore } from './store';
import type { EditableSourceItem } from './types';

export interface SourcePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
}

export function SourcePickerDialog({ open, onOpenChange, projectId }: SourcePickerDialogProps) {
  const { t, language } = useI18n();
  const [selected, setSelected] = useState<SearchSelectOption | null>(null);

  const searchSources = useCallback(
    async (query: string, signal: AbortSignal): Promise<SearchSelectOption[]> => {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('limit', '50');
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/sources?${params.toString()}`,
        { credentials: 'same-origin', signal },
      );
      if (!res.ok) return [];
      const body = (await res.json()) as { sources?: EditableSourceItem[] };
      return (body.sources ?? []).map((s) => {
        const label = resolveText(s.title, language).text || s.id;
        return {
          value: s.id,
          label,
          hint: `${s.id} · ${s.type}`,
        };
      });
    },
    [projectId, language],
  );

  function handleOpen() {
    if (!selected) return;
    sourceEditorStore.open(projectId, selected.value, selected.label);
    setSelected(null);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('btn_edit_source_attributes_table')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <SearchSelect
            label={t('title_tools_sources')}
            placeholder="Search editable sources…"
            value={selected?.value ?? ''}
            onChange={(_val, opt) => setSelected(opt)}
            search={searchSources}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t('btn_cancel')}
          </Button>
          <Button type="button" variant="primary" disabled={!selected} onClick={handleOpen}>
            Open table editor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
