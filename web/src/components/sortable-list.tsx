// SPDX-License-Identifier: GPL-3.0-or-later
import { ArrowDown, ArrowUp, Ellipsis, GripVertical, type LucideIcon } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import type * as React from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/i18n/context';
import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

export interface RowAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface SortableListProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  /** Name of an item, for its handle and menu ("Rule 2, Forest"). */
  itemLabel: (item: T, index: number) => string;
  /** Moves the item at `from` to `to` (indexes of the list after the move). */
  onMove: (from: number, to: number) => void;
  /** Actions of a row's menu, after Move up and Move down (duplicate, delete…). */
  actions?: (item: T, index: number) => RowAction[];
  /** The content of a row, between its handle and its menu. */
  children: (item: T, index: number) => React.ReactNode;
  'aria-label': string;
  className?: string;
}

/** The gap (0…n) under `y` among rows whose vertical middles are `middles`. */
export const gapAt = (middles: readonly number[], y: number): number =>
  middles.filter((m) => m < y).length;

/** The index an item moved from `from` takes when dropped in gap `gap`. */
export const indexForGap = (from: number, gap: number): number => (gap > from ? gap - 1 : gap);

/**
 * An ordered list whose rows move by a drag handle (pointer), by the arrow
 * keys on the handle, or from the row's menu (Move up, Move down, then the
 * row's own actions): one quiet row each, no button strip. Moves are
 * announced in a live region.
 */
export function SortableList<T>({
  items,
  getKey,
  itemLabel,
  onMove,
  actions,
  children,
  className,
  'aria-label': label,
}: SortableListProps<T>) {
  const { t } = useI18n();
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; gap: number } | null>(null);
  const [said, setSaid] = useState('');

  const move = (from: number, to: number, focus = false) => {
    if (to < 0 || to >= items.length || to === from) return;
    const item = items[from];
    onMove(from, to);
    if (item !== undefined) {
      setSaid(
        t('ui_sort_moved', {
          item: itemLabel(item, to),
          position: String(to + 1),
          total: String(items.length),
        }),
      );
      if (focus) {
        const key = getKey(item);
        // The handle follows its row once React placed it.
        requestAnimationFrame(() =>
          list.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(key)}"]`)?.focus(),
        );
      }
    }
  };

  const middles = () =>
    Array.from(list.current?.querySelectorAll<HTMLElement>(':scope > li') ?? []).map((li) => {
      const r = li.getBoundingClientRect();
      return r.top + r.height / 2;
    });

  const onPointerDown = (from: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ from, gap: from });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const gap = gapAt(middles(), e.clientY);
    if (gap !== drag.gap) setDrag({ ...drag, gap });
  };
  const onPointerUp = () => {
    if (!drag) return;
    setDrag(null);
    move(drag.from, indexForGap(drag.from, drag.gap));
  };

  const lineAt = (i: number) =>
    drag && drag.gap === i && drag.gap !== drag.from && drag.gap !== drag.from + 1;

  return (
    <>
      <ol
        ref={list}
        aria-label={label}
        data-slot="sortable-list"
        className={cn('flex flex-col', drag && 'cursor-grabbing select-none', className)}>
        {items.map((item, index) => {
          const key = getKey(item);
          const name = itemLabel(item, index);
          const extra = actions?.(item, index) ?? [];
          return (
            <li
              key={key}
              data-slot="sortable-row"
              data-dragging={drag?.from === index || undefined}
              className={cn(
                'group/row relative flex items-center gap-1.5 rounded-[6px] py-1 ps-0.5 pe-1 transition-colors',
                'hover:bg-surface-faded focus-within:bg-surface-faded',
                drag?.from === index && 'opacity-50',
              )}>
              {lineAt(index) && <DropLine edge="top" />}
              {index === items.length - 1 && lineAt(items.length) && <DropLine edge="bottom" />}
              <button
                type="button"
                data-handle={key}
                aria-label={t('ui_sort_handle', { item: name })}
                aria-keyshortcuts="ArrowUp ArrowDown"
                onPointerDown={onPointerDown(index)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && drag) {
                    e.preventDefault();
                    setDrag(null);
                  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    move(index, index + (e.key === 'ArrowUp' ? -1 : 1), true);
                  }
                }}
                className={cn(
                  'flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground',
                  'opacity-60 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100',
                  focusRing,
                )}>
                <GripVertical aria-hidden="true" className="size-4" />
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-2">{children(item, index)}</div>
              <RowMenu
                label={t('ui_row_actions', { item: name })}
                groups={[
                  [
                    {
                      id: 'up',
                      label: t('ui_sort_up'),
                      icon: ArrowUp,
                      disabled: index === 0,
                      onSelect: () => move(index, index - 1),
                    },
                    {
                      id: 'down',
                      label: t('ui_sort_down'),
                      icon: ArrowDown,
                      disabled: index === items.length - 1,
                      onSelect: () => move(index, index + 1),
                    },
                  ],
                  extra,
                ]}
              />
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </>
  );
}

function DropLine({ edge }: { edge: 'top' | 'bottom' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-ring',
        edge === 'top' ? '-top-px' : '-bottom-px',
      )}
    />
  );
}

/**
 * The quiet `⋯` menu at the end of a row (a sortable row, or a lone row in
 * line with them): its actions in groups, separated.
 */
export function RowMenu({ label, groups }: { label: string; groups: RowAction[][] }) {
  const shown = groups.filter((g) => g.length > 0);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          aria-label={label}
          className="size-7 border-transparent bg-transparent opacity-60 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100">
          <Ellipsis aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {shown.map((group, i) => (
          <Fragment key={group[0]?.id ?? i}>
            {i > 0 && <DropdownMenuSeparator />}
            {group.map(({ id, label: text, icon: Icon, destructive, disabled, onSelect }) => (
              <DropdownMenuItem
                key={id}
                disabled={disabled}
                variant={destructive ? 'destructive' : 'default'}
                onSelect={onSelect}>
                {Icon && <Icon aria-hidden="true" />}
                {text}
              </DropdownMenuItem>
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
