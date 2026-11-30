// SPDX-License-Identifier: GPL-3.0-or-later
// The project browser (docs/projects.md): the MapX "List of projects" modal,
// rebuilt on the app's components. Search, then search tools (scope, role,
// themes, sort) in a popover; one row per project with its avatar and role,
// featured / archived marks, favourite star, views and collaborators.
// A row is one button (the title) stretched over the row; the star is a
// separate button above it.
import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { useSession } from '@/auth/session';
import { panelIcons, projectIcons } from '@/components/icons';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { focusRing } from '@/lib/focus';
import { selectFieldClass } from '@/lib/form';
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';

import { PROJECT_ROLES } from './api';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { setArchived, setFeatured } from './lifecycle';
import { ROLE_LABEL } from './roles';
import {
  type BrowserState,
  DEFAULT_BROWSER_STATE,
  indexProjects,
  PROJECT_SORTS,
  type ProjectEntry,
  type ProjectSort,
  selectProjects,
} from './select';
import { useProjectStore } from './store';

const SORT_LABEL: Record<ProjectSort, MessageKey> = {
  default: 'project_list_sort_default',
  name_asc: 'project_list_sort_name_asc',
  name_desc: 'project_list_sort_name_desc',
  created_desc: 'project_list_sort_created_desc',
  created_asc: 'project_list_sort_created_asc',
  views_desc: 'project_list_sort_views_desc',
  views_asc: 'project_list_sort_views_asc',
  members_desc: 'project_list_sort_collaborators_desc',
  members_asc: 'project_list_sort_collaborators_asc',
};

/** Legacy theme keys (`project_theme_<topic>`), when the dictionary has one. */
const themeKey = (topic: string) => `project_theme_${topic}` as MessageKey;

export function ProjectBrowser({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const store = useProjectStore();
  const [open, setOpen] = useState(false);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void store.loadList();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        className="h-[min(48rem,calc(100dvh-2rem))] overflow-hidden sm:max-w-2xl"
        aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_list')}</DialogTitle>
        </DialogHeader>
        {open && <BrowserBody onOpened={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function BrowserBody({ onOpened }: { onOpened: () => void }) {
  const { t, language } = useI18n();
  const store = useProjectStore();
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const session = useSession();
  const sessionState = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const signedIn = sessionState.status === 'signed_in';
  // Root and creators archive, restore and delete archived projects (never
  // the open one); root features them (legacy).
  const creator =
    sessionState.status === 'signed_in' && sessionState.user.isProjectCreator === true;
  const root = sessionState.status === 'signed_in' && sessionState.user.isRoot === true;
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  /** Why the API refused a change made on a stale list (another root changed it meanwhile). */
  const REFUSED: Record<string, MessageKey> = {
    featured: 'project_legacy_featured_blocked',
    archived: 'project_featured_legacy_blocked',
    default_project: 'app_project_default_not_archived',
  };
  const change = async (
    id: string,
    title: string,
    run: () => Promise<{ ok: boolean; error?: string }>,
    done: MessageKey,
    failed: MessageKey,
  ) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    setBusy((b) => new Set(b).add(id));
    const r = await run();
    setBusy((b) => {
      const next = new Set(b);
      next.delete(id);
      return next;
    });
    if (r.ok) notify({ title: t(done, { title }), project: null, owner: by });
    else
      notify({
        title: t((r.error && REFUSED[r.error]) || failed),
        level: 'error',
        project: null,
        owner: by,
      });
    await store.loadList();
    if (id === store.getSnapshot().current?.id) await store.reloadProject(id);
    // The row may have left the list (a filter): focus goes back to the search box.
    if (!document.activeElement || document.activeElement === document.body)
      searchRef.current?.focus();
  };
  const [deleting, setDeleting] = useState<string | null>(null);
  const [filters, setFilters] = useState<BrowserState>(DEFAULT_BROWSER_STATE);
  const listId = useId();
  const entries = useMemo(
    () => indexProjects(state.list ?? [], language, (topic) => t(themeKey(topic))),
    [state.list, language, t],
  );
  const shown = useMemo(
    () => selectProjects(entries, filters, language),
    [entries, filters, language],
  );
  const topics = useMemo(
    () => [...new Set(entries.flatMap((e) => e.project.topics))].sort(),
    [entries],
  );
  const total = entries.length;
  const SearchIcon = projectIcons.search;

  const openProject = async (id: string) => {
    if (await store.switchTo(id)) onOpened();
  };

  let list: React.ReactNode;
  if (state.listStatus === 'error') list = <Message>{t('project_list_error')}</Message>;
  else if (state.list === null) list = <Message>{t('project_list_loading')}</Message>;
  else if (shown.length === 0) list = <Message>{t('project_list_empty')}</Message>;
  else
    list = (
      <ul id={listId} aria-label={t('project_list')} className="flex flex-col gap-2.5 p-2.5">
        {shown.map((entry) => (
          <ProjectRow
            key={entry.project.id}
            entry={entry}
            current={entry.project.id === state.current?.id}
            favorites={signedIn}
            onOpen={() => void openProject(entry.project.id)}
            actions={
              creator
                ? {
                    root,
                    busy: busy.has(entry.project.id),
                    onArchive: (on) =>
                      void change(
                        entry.project.id,
                        entry.title,
                        () => setArchived(entry.project.id, on),
                        on ? 'app_project_archived' : 'app_project_restored',
                        'project_legacy_error',
                      ),
                    onFeature: (on) =>
                      void change(
                        entry.project.id,
                        entry.title,
                        () => setFeatured(entry.project.id, on),
                        on ? 'app_project_featured' : 'app_project_unfeatured',
                        'project_featured_error',
                      ),
                    onDelete:
                      entry.project.archived && entry.project.id !== state.current?.id
                        ? () => setDeleting(entry.project.id)
                        : undefined,
                  }
                : undefined
            }
            pending={state.pendingFavorites.has(entry.project.id)}
            onFavorite={(on) =>
              void store.setFavorite(entry.project.id, on).then((ok) => {
                if (!ok && !store.getSnapshot().pendingFavorites.has(entry.project.id))
                  notify({ title: t('project_favorite_error'), project: null });
              })
            }
          />
        ))}
      </ul>
    );

  return (
    <>
      <div className="flex items-center gap-2 border-b border-input p-2.5">
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchRef}
            type="search"
            autoFocus
            className="rounded-full ps-9"
            aria-label={t('project_search_values')}
            aria-controls={shown.length > 0 ? listId : undefined}
            placeholder={t('project_search_values')}
            value={filters.search}
            onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          />
        </div>
        <SearchTools filters={filters} onChange={setFilters} topics={topics} />
      </div>
      <DialogBody className="bg-surface-faded p-0">{list}</DialogBody>
      {deleting && (
        <DeleteProjectDialog
          projectId={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(title) => {
            setDeleting(null);
            notify({ title: t('app_project_deleted', { title }), level: 'success', project: null });
            void store.loadList();
          }}
        />
      )}
      <DialogFooter className="justify-between">
        <p aria-live="polite" className="text-small text-muted-foreground">
          {t('app_projects_shown', { count: shown.length, total })}
        </p>
        <DialogClose asChild>
          <Button type="button">{t('btn_close')}</Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex justify-center p-12 text-center text-title text-muted-foreground">
      <span aria-hidden="true">[&nbsp;</span>
      <span>{children}</span>
      <span aria-hidden="true">&nbsp;]</span>
    </p>
  );
}

interface RowProps {
  entry: ProjectEntry;
  current: boolean;
  favorites: boolean;
  /** A favourite change awaits the API: the star waits. */
  pending: boolean;
  onOpen: () => void;
  onFavorite: (on: boolean) => void;
  /** The management menu: root and creators only. */
  actions?: RowActions;
}

interface RowActions {
  /** Root also features. */
  root: boolean;
  /** A change awaits the API. */
  busy: boolean;
  onArchive: (on: boolean) => void;
  onFeature: (on: boolean) => void;
  /** Offered for an archived project, never the open one. */
  onDelete?: () => void;
}

function ProjectRow({ entry, current, favorites, pending, onOpen, onFavorite, actions }: RowProps) {
  const { t } = useI18n();
  const { project: p } = entry;
  const I = projectIcons;
  const roleLabel = `${t('project_list_role')}: ${t(ROLE_LABEL[p.role])}`;
  const themes = p.topics.slice(0, 2).map((topic) => t(themeKey(topic)));
  return (
    <li
      data-project-id={p.id}
      className={cn(
        'relative flex items-center gap-3 rounded-lg bg-background p-2.5 shadow-sm hover:bg-surface-contrast',
        current && 'outline-2 -outline-offset-2 outline-ring',
      )}>
      <span className="relative shrink-0" aria-hidden={p.role === 'guest' || undefined}>
        <span
          aria-hidden="true"
          className="flex size-10 items-center justify-center rounded-full bg-surface-contrast text-body uppercase">
          {Array.from(entry.title)[0] ?? '?'}
        </span>
        {p.role !== 'guest' && (
          <span
            role="img"
            aria-label={roleLabel}
            title={roleLabel}
            className="absolute -end-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-background shadow-xs">
            <I.role aria-hidden="true" className="size-3.5" />
            <span aria-hidden="true" className="absolute text-[0.5rem] leading-none uppercase">
              {t(ROLE_LABEL[p.role]).slice(0, 1)}
            </span>
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5">
          <button
            type="button"
            onClick={onOpen}
            aria-current={current || undefined}
            // Stretched over the row: the whole row opens the project.
            className={cn(
              'min-w-0 text-start text-body break-words after:absolute after:inset-0 after:rounded-lg',
              focusRing,
            )}>
            <span data-slot="project-title" lang={entry.titleLang ?? undefined} dir="auto">
              {entry.title}
            </span>
          </button>
          {p.featuredRank !== null && (
            <Mark icon={I.featured} label={t('project_featured')} filled />
          )}
          {p.archived && <Mark icon={I.archived} label={t('project_legacy')} />}
          {favorites && (
            <button
              type="button"
              aria-pressed={p.isFavorite}
              aria-label={`${t(p.isFavorite ? 'project_favorite_remove' : 'project_favorite_add')}: ${entry.title}`}
              title={t(p.isFavorite ? 'project_favorite_remove' : 'project_favorite_add')}
              aria-busy={pending || undefined}
              disabled={pending}
              onClick={() => onFavorite(!p.isFavorite)}
              className={cn(
                'relative z-10 inline-flex size-7 items-center justify-center rounded-full hover:bg-surface-contrast disabled:opacity-50',
                focusRing,
              )}>
              <I.favorite
                aria-hidden="true"
                className={cn('size-4', p.isFavorite && 'fill-current')}
              />
            </button>
          )}
        </span>
        {entry.description && (
          <span dir="auto" className="line-clamp-2 text-small text-muted-foreground">
            {entry.description}
          </span>
        )}
        {(p.orgName || themes.length > 0) && (
          <span className="truncate text-small">
            {[p.orgName, ...themes].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-3 text-small text-muted-foreground">
        {actions && (
          <RowMenu
            title={entry.title}
            archived={p.archived}
            featured={p.featuredRank !== null}
            isDefault={p.isDefault}
            actions={actions}
          />
        )}
        <Stat icon={I.views} value={p.viewCount} label={t('project_list_views')} />
        <Stat icon={I.members} value={p.memberCount} label={t('project_list_collaborators')} />
        <I.open aria-hidden="true" className="size-4 rtl:rotate-180" />
      </span>
    </li>
  );
}

/**
 * The management menu of a row (legacy project list actions): archive or
 * restore, feature or unfeature (root), delete an archived project. What
 * the project's state forbids shows disabled, saying why.
 */
function RowMenu({
  title,
  archived,
  featured,
  isDefault,
  actions,
}: {
  title: string;
  archived: boolean;
  featured: boolean;
  isDefault: boolean;
  actions: RowActions;
}) {
  const { t } = useI18n();
  const I = projectIcons;
  const id = useId();
  // Why an item is off: read as its description, the item still reached by the arrows.
  const archiveBlock = archived
    ? null
    : featured
      ? t('project_legacy_featured_blocked')
      : isDefault
        ? t('app_project_default_not_archived')
        : null;
  const featureBlock = !featured && archived ? t('project_featured_legacy_blocked') : null;
  const hint = (text: string | null, hintId: string) =>
    text && (
      // Out of the name (from the content); read through aria-describedby.
      <span id={hintId} aria-hidden="true" className="block text-small text-muted-foreground">
        {text}
      </span>
    );
  /** Off (busy, or blocked with a reason): focusable, never chosen. */
  const guard = (off: boolean, run: () => void) => (e: Event) => {
    if (off) e.preventDefault();
    else run();
  };
  const offClass = 'aria-disabled:opacity-60';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${t('app_project_actions')}: ${title}`}
        title={t('app_project_actions')}
        aria-busy={actions.busy || undefined}
        className={cn(
          'relative z-10 inline-flex size-7 items-center justify-center rounded-full hover:bg-surface-contrast',
          focusRing,
        )}>
        <I.actions aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={`${t('app_project_actions')}: ${title}`}>
        <DropdownMenuItem
          aria-disabled={actions.busy || archiveBlock !== null || undefined}
          aria-describedby={archiveBlock ? `${id}-archive` : undefined}
          className={offClass}
          onSelect={guard(actions.busy || archiveBlock !== null, () =>
            actions.onArchive(!archived),
          )}>
          {archived ? <I.restore aria-hidden="true" /> : <I.archive aria-hidden="true" />}
          <span>
            <span>{t(archived ? 'project_legacy_remove' : 'project_legacy_add')}</span>
            {hint(archiveBlock, `${id}-archive`)}
          </span>
        </DropdownMenuItem>
        {actions.root && (
          <DropdownMenuItem
            aria-disabled={actions.busy || featureBlock !== null || undefined}
            aria-describedby={featureBlock ? `${id}-feature` : undefined}
            className={offClass}
            onSelect={guard(actions.busy || featureBlock !== null, () =>
              actions.onFeature(!featured),
            )}>
            {featured ? <I.unfeature aria-hidden="true" /> : <I.featured aria-hidden="true" />}
            <span>
              <span>{t(featured ? 'project_featured_remove' : 'project_featured_add')}</span>
              {hint(featureBlock, `${id}-feature`)}
            </span>
          </DropdownMenuItem>
        )}
        {actions.onDelete && (
          <DropdownMenuItem variant="destructive" onSelect={actions.onDelete}>
            <panelIcons.delete aria-hidden="true" />
            {t('project_delete_action')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Mark({
  icon: Icon,
  label,
  filled,
}: {
  icon: typeof projectIcons.featured;
  label: string;
  filled?: boolean;
}) {
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex">
      <Icon aria-hidden="true" className={cn('size-4', filled && 'fill-current')} />
    </span>
  );
}

function Stat({
  icon: Icon,
  value,
  label,
}: {
  icon: typeof projectIcons.views;
  value: number;
  label: string;
}) {
  const name = `${label}: ${value}`;
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className="inline-flex items-center gap-1 tabular-nums">
      <Icon aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{value}</span>
    </span>
  );
}

interface ToolsProps {
  filters: BrowserState;
  onChange: (update: (f: BrowserState) => BrowserState) => void;
  topics: readonly string[];
}

/** Scope, role, themes and sort (legacy "Search tools"). */
function SearchTools({ filters, onChange, topics }: ToolsProps) {
  const { t } = useI18n();
  const ids = { role: useId(), sort: useId() };
  const active =
    filters.scope !== 'all' ||
    filters.role !== 'any' ||
    filters.topics.length > 0 ||
    filters.sort !== 'default';
  const ToolsIcon = projectIcons.tools;
  const field = selectFieldClass;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton
          aria-label={
            active
              ? `${t('project_list_search_tools')}: ${t('project_list_filters_active')}`
              : t('project_list_search_tools')
          }
          data-active={active || undefined}
          className="relative data-active:border-ring">
          <span className="relative inline-flex items-center justify-center">
            <ToolsIcon aria-hidden="true" className="size-4" />
            {active && (
              <span
                aria-hidden="true"
                className="absolute -end-2.5 -top-2.5 size-2.5 rounded-full border-2 border-background bg-ring"
              />
            )}
          </span>
        </IconButton>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={t('project_list_search_tools')}
        className="flex max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto rounded-lg p-3">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t('project_list_search_tools')}</legend>
          {(['all', 'mine'] as const).map((scope) => (
            <label
              key={scope}
              className="flex grow cursor-pointer items-center justify-center rounded-lg p-[5px] text-body hover:bg-surface-contrast has-checked:bg-surface-contrast has-focus-visible:outline-2 has-focus-visible:outline-ring">
              <input
                type="radio"
                name="project-scope"
                className="sr-only"
                checked={filters.scope === scope}
                onChange={() => onChange((f) => ({ ...f, scope }))}
              />
              {t(scope === 'all' ? 'project_list_all_accessible' : 'project_list_my_projects')}
            </label>
          ))}
        </fieldset>
        <label htmlFor={ids.role} className="flex flex-col gap-1 text-small text-muted-foreground">
          {t('project_list_role')}
          <select
            id={ids.role}
            className={field}
            value={filters.role}
            onChange={(e) => {
              const role = PROJECT_ROLES.find((r) => r === e.target.value) ?? 'any';
              onChange((f) => ({ ...f, role }));
            }}>
            <option value="any">{t('project_list_all_roles')}</option>
            {[...PROJECT_ROLES].reverse().map((role) => (
              <option key={role} value={role}>
                {t(ROLE_LABEL[role])}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={ids.sort} className="flex flex-col gap-1 text-small text-muted-foreground">
          {t('sort_label')}
          <select
            id={ids.sort}
            className={field}
            value={filters.sort}
            onChange={(e) => {
              const sort = PROJECT_SORTS.find((s) => s === e.target.value) ?? 'default';
              onChange((f) => ({ ...f, sort }));
            }}>
            {PROJECT_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {t(SORT_LABEL[sort])}
              </option>
            ))}
          </select>
        </label>
        {topics.length > 0 && (
          <fieldset className="flex flex-col">
            <legend className="mb-1 w-full border-b border-border pb-0.5 text-small text-muted-foreground">
              {t('project_list_all_themes')}
            </legend>
            <div className="grid grid-cols-1 gap-x-4 min-[22rem]:grid-cols-2">
              {topics.map((topic) => (
                <TopicOption
                  key={topic}
                  label={t(themeKey(topic))}
                  checked={filters.topics.includes(topic)}
                  onToggle={(on) =>
                    onChange((f) => ({
                      ...f,
                      topics: on ? [...f.topics, topic] : f.topics.filter((x) => x !== topic),
                    }))
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onChange(() => DEFAULT_BROWSER_STATE)}
            className={cn(
              'rounded-lg px-2.5 py-1 text-small text-foreground hover:bg-surface-contrast',
              focusRing,
            )}>
            {t('project_list_clear')}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TopicOption({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-1 text-body hover:bg-surface-contrast">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onToggle(v === true)} />
      <span className="min-w-0 flex-1 break-words">{label}</span>
    </label>
  );
}
