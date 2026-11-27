// SPDX-License-Identifier: GPL-3.0-or-later
// The context menu of the views list (docs/views.md, "List order"), legacy
// `nested_list` menu: on a group (its settings, a new group inside, removal),
// on a view (a new group holding it), moves among siblings, sorts within a
// group, and the list state (undo, reset to the project's order, groupless
// mode). Right click, the context menu key or Shift+F10 on a row; on the
// empty part of the list, the root.
import { useId, useState } from 'react';
import type * as React from 'react';

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import { roundButtonClass } from '@/lib/form';
import { parseColor } from '@/mapx-style/color';
import { cn } from '@/lib/utils';

import { addGroup, type Move, move, newGroupId, removeGroup, ROOT, sameOrder, type SortBy, sortGroup, type StateEntry, updateGroup } from './list-state';
import type { ListSnapshot, ListStore } from './list-store';
import { resolveText } from './model';
import type { I18nText } from './types';

export type MenuTarget = { type: 'item'; id: string; title: string } | { type: 'group'; id: string; title: string } | { type: 'root' };

export interface ListMenuProps {
  target: MenuTarget;
  store: ListStore;
  snapshot: ListSnapshot;
  /** Text and date of an entry, for sorts. */
  text: (e: StateEntry) => string;
  date: (e: StateEntry) => number;
  /** Says what changed (a live region). */
  announce: (message: string) => void;
  children: React.ReactElement;
}

export function ListMenu({ target, store, snapshot, text, date, announce, children }: ListMenuProps) {
  const { t, language } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const state = snapshot.state;
  const groupOf = target.type === 'root' ? ROOT : target.type === 'group' ? target.id : (state.find((e) => e.id === target.id)?.group ?? ROOT);
  const title = target.type === 'root' ? '' : target.title;
  const moveBy = (where: Move) => {
    if (target.type === 'root') return;
    const next = move(state, target.id, where);
    if (sameOrder(next, state)) return;
    store.apply(() => next);
    announce(t(`app_list_moved_${where}`, { title }));
  };
  const sortBy = (by: SortBy) => {
    // On a view: sorting within its group.
    store.apply((s) => sortGroup(s, groupOf, by, text, date, language));
    announce(t('app_list_sorted'));
  };
  const newGroup = (inside: string, item?: string) => {
    const id = newGroupId();
    store.apply((s) => addGroup(s, inside, id, { [language]: t('app_list_new_group') }, item));
    announce(t('app_list_group_added'));
    setEditing(id);
  };
  const isTarget = target.type !== 'root';
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent aria-label={target.type === 'root' ? t('app_list_menu') : t('app_view_tools', { title })}>
          {target.type === 'group' && (
            <>
              <ContextMenuLabel>{t('app_list_group_settings')}</ContextMenuLabel>
              <ContextMenuItem onSelect={() => setEditing(target.id)}>{t('app_list_group_edit')}</ContextMenuItem>
              <ContextMenuItem onSelect={() => newGroup(target.id)}>{t('app_list_add_group')}</ContextMenuItem>
              <ContextMenuItem
                onSelect={() => {
                  store.apply((s) => removeGroup(s, target.id));
                  announce(t('app_list_group_removed'));
                }}
              >
                {t('app_list_remove_group')}
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          {target.type === 'root' && (
            <>
              <ContextMenuItem onSelect={() => newGroup(ROOT)}>{t('app_list_add_group')}</ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          {isTarget && (
            <>
              <ContextMenuLabel>{t('app_list_sorting_selected')}</ContextMenuLabel>
              {target.type === 'item' && <ContextMenuItem onSelect={() => newGroup(groupOf, target.id)}>{t('app_list_item_new_group')}</ContextMenuItem>}
              <ContextMenuItem onSelect={() => moveBy('top')}>{t('app_list_move_top')}</ContextMenuItem>
              <ContextMenuItem onSelect={() => moveBy('up')}>{t('app_list_move_up')}</ContextMenuItem>
              <ContextMenuItem onSelect={() => moveBy('down')}>{t('app_list_move_down')}</ContextMenuItem>
              <ContextMenuItem onSelect={() => moveBy('bottom')}>{t('app_list_move_bottom')}</ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuLabel>{t('app_list_sorting_group')}</ContextMenuLabel>
          <ContextMenuItem onSelect={() => sortBy('text_asc')}>{t('app_list_sort_text_asc')}</ContextMenuItem>
          <ContextMenuItem onSelect={() => sortBy('text_desc')}>{t('app_list_sort_text_desc')}</ContextMenuItem>
          <ContextMenuItem onSelect={() => sortBy('date_asc')}>{t('app_list_sort_date_asc')}</ContextMenuItem>
          <ContextMenuItem onSelect={() => sortBy('date_desc')}>{t('app_list_sort_date_desc')}</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuLabel>{t('app_list_state')}</ContextMenuLabel>
          <ContextMenuItem disabled={!snapshot.canUndo} onSelect={() => store.undo()}>
            {t('app_list_undo')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!snapshot.local} onSelect={() => store.reset()}>
            {t('app_list_reset')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => store.setGroupless(!snapshot.groupless)}>
            {t(snapshot.groupless ? 'app_list_groupless_off' : 'app_list_groupless_on')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {editing && (
        <GroupDialog
          entry={state.find((e): e is Extract<StateEntry, { type: 'group' }> => e.id === editing && e.type === 'group') ?? null}
          onSave={(patch) => {
            store.apply((s) => updateGroup(s, editing, patch));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** The theme's text colour as `#rrggbb` (what a colour input takes), or empty. */
function textColour(): string {
  const c = parseColor(getComputedStyle(document.documentElement).getPropertyValue('--mx_ui_text'));
  return c ? `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` : '';
}

/** Title (in the interface language) and colour of a group. */
function GroupDialog({
  entry,
  onSave,
  onClose,
}: {
  entry: Extract<StateEntry, { type: 'group' }> | null;
  onSave: (patch: { title: I18nText; color: string | null }) => void;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const id = useId();
  const [title, setTitle] = useState(entry ? resolveText(entry.title, language).text : '');
  // No colour yet: the theme's text colour (legacy default).
  const [color, setColor] = useState(() => entry?.color ?? textColour());
  if (!entry) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('app_list_group_settings')}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = title.trim();
            onSave({ title: text ? { ...entry.title, [language]: text } : entry.title, color });
          }}
        >
          <DialogBody className="flex flex-col gap-1">
            <label htmlFor={`${id}-title`} className="text-small text-muted-foreground">
              {t('app_list_group_name')}
            </label>
            <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
            <label htmlFor={`${id}-color`} className="mt-2 text-small text-muted-foreground">
              {t('app_list_group_color')}
            </label>
            <input id={`${id}-color`} type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-16 rounded-sm border border-input" />
          </DialogBody>
          <DialogFooter>
            <DialogClose type="button" className={roundButtonClass}>
              {t('btn_close')}
            </DialogClose>
            <button type="submit" className={cn(roundButtonClass, 'border-ring')}>
              {t('btn_save')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
