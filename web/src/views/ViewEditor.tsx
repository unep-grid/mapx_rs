// SPDX-License-Identifier: GPL-3.0-or-later
// The view editor (docs/views.md, "Editing a view"; legacy "Edit view"
// panel; board 08: one column of labelled fields, footer actions). Each
// view edited has its own window, several at once (window-stack.ts); "Edit
// this view" on a view already open brings its window to the front. It
// reads the stored view (`GET .../edit`), edits its fields and saves them
// at once with the version it was read at; a view saved meanwhile is
// refused (409) and said, with a way to read it again. Saved, the list
// reads the new version and the window stays open on it ("Saved at").
// Choices that can be many (projects, members) are searched as one types.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { SearchSelect, type SearchSelectOption } from '@/components/search-select';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { I18nField } from '@/components/form-fields';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { notify } from '@/notifications';

import type { ZartiglSpec } from '../zartigl/spec';
import {
  createViewEditApi,
  EDITOR_GROUPS,
  type EditForm,
  type EditProject,
  type EditUser,
  type GeneralDraft,
  changedGeneral,
  generalErrors,
  type SourceDraft,
  changedRaster,
  changedZartigl,
  changedSource,
  type RasterDraft,
  rasterErrors,
  sourceErrors,
  READER_GROUPS,
  type ViewEditApi,
} from './edit';
import { resolveText } from './model';
import { RasterSection } from './ViewEditRaster';
import { SourceSection } from './ViewEditSource';
import { ZartiglSection } from './ViewEditZartigl';
import { parseMetaKey, useViews } from './store';

const defaultApi = createViewEditApi();

/** Server refusals of a save, as messages. */
const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_projects: 'app_view_edit_bad_projects',
  bad_editors: 'app_view_edit_bad_editors',
  bad_source: 'app_view_edit_bad_source',
  bad_attribute: 'app_view_edit_bad_attribute',
  no_geometry: 'app_view_edit_no_geometry',
  bad_geometry: 'app_view_edit_bad_geometry',
  bad_tiles: 'app_view_edit_bad_tiles',
  bad_legend: 'app_view_edit_bad_legend',
  bad_metadata: 'app_view_edit_bad_metadata',
  title_required: 'app_view_edit_title_required',
  too_long: 'app_view_edit_too_long',
};

const GROUP_LABEL: Record<string, MessageKey> = {
  // The view's author, whoever edits it (legacy "Myself" misled anyone else):
  // its e-mail when the form gives it.
  self: 'app_group_author',
  public: 'public',
  members: 'members',
  publishers: 'publishers',
  admins: 'admins',
};

/** The open editor windows (one per view), from the views store. */
export function ViewEditorWindows({ api = defaultApi }: { api?: ViewEditApi }) {
  const { views, editors } = useViews();
  const { language } = useI18n();
  const open = useSyncExternalStore(editors.subscribe, editors.getSnapshot);
  return open.map(({ key, request }) => {
    const at = parseMetaKey(key);
    if (!at) return null;
    const known = views?.find((v) => v.id === at.view)?.title;
    const title = known ? resolveText(known, language).text || at.view : at.view;
    return (
      <ViewEditor
        key={key}
        project={at.project}
        viewId={at.view}
        title={title}
        focusRequest={request}
        onClose={() => editors.close(key)}
        api={api}
      />
    );
  });
}

export interface ViewEditorProps {
  project: string;
  viewId: string;
  /** The view's title as the list shows it. */
  title: string;
  focusRequest?: number;
  onClose: () => void;
  api?: ViewEditApi;
}

type Loading = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; form: EditForm };

export function ViewEditor({
  project,
  viewId,
  title,
  focusRequest,
  onClose,
  api = defaultApi,
}: ViewEditorProps) {
  const { t } = useI18n();
  const { reload } = useViews();
  const formId = useId();
  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  // The form has changes not saved: closing asks first (Close, the title bar, Escape).
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());
  const readAgain = () => {
    setLoad({ state: 'loading' });
    setReads((n) => n + 1);
  };
  useEffect(() => {
    const abort = new AbortController();
    void api.load(project, viewId, abort.signal).then((form) => {
      if (!abort.signal.aborted) setLoad(form ? { state: 'ready', form } : { state: 'failed' });
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  return (
    <FloatingWindow
      data-slot="view-editor"
      title={
        <>
          {t('view_edit_current')} : <span className="text-muted-foreground">{title}</span>
        </>
      }
      onClose={requestClose}
      focusRequest={focusRequest}
      // Beside the side panel, tall and narrow as the legacy panel.
      initial={{
        x: Math.min(500, Math.max(15, vw - 495)),
        y: 60,
        width: Math.min(480, vw - 30),
        height: Math.round(vh * 0.85),
      }}
      minWidth={340}
      footer={
        <div className="flex items-center gap-2">
          <Button onClick={requestClose}>{t('btn_close')}</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={load.state !== 'ready' || saving}>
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
      <WindowBody>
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
          <p role="status" className="text-small text-muted-foreground">
            {t('app_view_edit_loading')}
          </p>
        )}
        {load.state === 'failed' && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-small text-destructive">
              {t('app_view_edit_load_failed')}
            </p>
            <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
          </div>
        )}
        {load.state === 'ready' && (
          <GeneralForm
            // A new read starts a new draft.
            key={load.form.versionId}
            id={formId}
            form={load.form}
            project={project}
            title={title}
            api={api}
            saving={saving}
            onSaving={setSaving}
            onDirty={setDirty}
            onSaved={() => {
              setSavedAt(new Date());
              reload();
              readAgain();
            }}
            onReload={readAgain}
          />
        )}
      </WindowBody>
    </FloatingWindow>
  );
}

function GeneralForm({
  id,
  form,
  project,
  title,
  api,
  saving,
  onSaving,
  onDirty,
  onSaved,
  onReload,
}: {
  id: string;
  form: EditForm;
  project: string;
  title: string;
  api: ViewEditApi;
  saving: boolean;
  onSaving: (on: boolean) => void;
  /** Whether the draft differs from what was read. */
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
  onReload: () => void;
}) {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState<GeneralDraft>(form.draft);
  const [source, setSource] = useState<SourceDraft | null>(form.source);
  const [raster, setRaster] = useState<RasterDraft | null>(form.raster);
  const [zartigl, setZartigl] = useState<ZartiglSpec | null>(form.zartigl);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  // Save asked with nothing changed: said, nothing sent.
  const [nothing, setNothing] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const issuesId = useId();
  const set = <K extends keyof GeneralDraft>(key: K, value: GeneralDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setRefusal(null);
    setNothing(false);
  };
  // Errors show once a save was tried, and follow the draft from then on.
  const allErrors = () => ({
    // Each part is checked only when it changed (a legacy view without an English
    // title still saves its source).
    ...(changedGeneral(form.versionId, draft, form.draft) ? generalErrors(draft) : {}),
    // A section is checked only when it changed: a rename never fails on an old source.
    ...(source && (changedSource(source, form.source) || (!source.layer && form.source?.layer))
      ? sourceErrors(source, form.source)
      : {}),
    ...(raster && changedRaster(raster, form.raster) ? rasterErrors(raster, form.raster) : {}),
  });
  const errors = tried ? allErrors() : {};
  const error = (field: string) => (errors[field] ? t(errors[field]) : undefined);

  const projectOption = useCallback(
    (p: EditProject): SearchSelectOption => {
      const text = resolveText(p.title, language).text;
      return { value: p.id, label: text || p.id, meta: text ? p.id : undefined };
    },
    [language],
  );
  const userOption = useCallback(
    (u: EditUser): SearchSelectOption => ({
      value: `user:${u.id}`,
      label: u.email ?? t('app_view_edit_user', { id: u.id }),
    }),
    [t],
  );
  const group = useCallback(
    (g: string): SearchSelectOption => ({
      value: g,
      label:
        g === 'self' && form.author
          ? t('app_group_author_named', { email: form.author })
          : GROUP_LABEL[g]
            ? t(GROUP_LABEL[g])
            : g,
    }),
    [t, form.author],
  );
  const searchProjects = useCallback(
    async (text: string, signal: AbortSignal) =>
      (await api.searchProjects(project, form.id, text, signal)).map(projectOption),
    [api, project, form.id, projectOption],
  );
  const searchMembers = useCallback(
    async (text: string, signal: AbortSignal) =>
      (await api.searchMembers(project, form.id, text, signal)).map(userOption),
    [api, project, form.id, userOption],
  );
  // Edit access, as legacy: groups and members in one field.
  const editAccess = useMemo(
    () => [...draft.editorGroups.map(group), ...draft.editors.map(userOption)],
    [draft.editorGroups, draft.editors, group, userOption],
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setTried(true);
    if (Object.keys(allErrors()).length > 0) {
      // The first field in error takes the focus.
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    // Only the parts that changed: a rename leaves the layer alone, an untouched
    // view is not saved at all.
    const general = changedGeneral(form.versionId, draft, form.draft);
    const chosen = changedSource(source, form.source);
    const tiles = changedRaster(raster, form.raster);
    const cube = changedZartigl(zartigl, form.zartigl);
    if (!general && !chosen && !tiles && !cube) {
      setNothing(true);
      return;
    }
    const body: Record<string, unknown> = general ?? { versionId: form.versionId };
    if (chosen) body.source = chosen;
    if (tiles) body.raster = tiles;
    if (cube) body.zartigl = cube;
    onSaving(true);
    const res = await api.save(project, form.id, body);
    onSaving(false);
    if (res.ok) {
      notify({ title: t('app_view_edit_saved', { title }), level: 'success', reveal: false });
      onSaved();
      return;
    }
    const key = SAVE_ERRORS[res.error];
    setRefusal(key ?? 'app_view_edit_issues');
    if (!key)
      notify({ title: t('app_view_edit_failed', { title }), level: 'error', reveal: false });
  };

  const dirty =
    changedGeneral(form.versionId, draft, form.draft) !== null ||
    changedSource(source, form.source) !== null ||
    (!source?.layer && Boolean(form.source?.layer)) ||
    changedRaster(raster, form.raster) !== null ||
    changedZartigl(zartigl, form.zartigl) !== null;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const hasIssues = tried && Object.keys(errors).length > 0;
  return (
    <form
      id={id}
      ref={formRef}
      noValidate
      aria-describedby={hasIssues || refusal ? issuesId : undefined}
      onSubmit={(e) => void save(e)}
      className="flex flex-col gap-5">
      <div id={issuesId} role="alert" className="empty:hidden">
        {(hasIssues || refusal) && (
          <p className="rounded-[5px] bg-destructive px-3 py-2 text-small text-destructive-foreground">
            {refusal ? t(refusal) : t('app_view_edit_issues')}
          </p>
        )}
      </div>
      {nothing && (
        <p role="status" className="text-small text-muted-foreground">
          {t('app_view_edit_nothing')}
        </p>
      )}
      {refusal === 'app_view_edit_stale' && (
        <div>
          <Button onClick={onReload}>{t('app_view_edit_reload')}</Button>
        </div>
      )}
      <fieldset disabled={saving} className="flex min-w-0 flex-col gap-5">
        <I18nField
          label={t('view_title')}
          field="title"
          values={draft.title}
          onChange={(v) => set('title', v)}
          error={error}
          required
        />
        <I18nField
          label={t('view_abstract')}
          field="abstract"
          multiline
          values={draft.abstract}
          onChange={(v) => set('abstract', v)}
          error={error}
        />
        <SearchSelect
          multiple
          label={t('view_projects')}
          value={draft.projects.map(projectOption)}
          onChange={(next) =>
            set(
              'projects',
              next.map(
                (o) =>
                  draft.projects.find((p) => p.id === o.value) ?? {
                    id: o.value,
                    title: o.meta ? { [language]: o.label } : {},
                  },
              ),
            )
          }
          search={searchProjects}
          placeholder={t('app_view_edit_search_projects')}
        />
        <SearchSelect
          multiple
          label={t('view_target_readers')}
          value={draft.readers.map(group)}
          onChange={(next) =>
            set(
              'readers',
              next.map((o) => o.value),
            )
          }
          options={READER_GROUPS.map(group)}
        />
        <SearchSelect
          multiple
          label={t('view_target_editors')}
          value={editAccess}
          onChange={(next) => {
            const users = new Map(draft.editors.map((u) => [`user:${u.id}`, u]));
            setDraft((d) => ({
              ...d,
              editorGroups: next
                .map((o) => o.value)
                .filter((g) => (EDITOR_GROUPS as readonly string[]).includes(g)),
              editors: next.flatMap((o) =>
                o.value.startsWith('user:')
                  ? [users.get(o.value) ?? { id: o.value.slice('user:'.length), email: o.label }]
                  : [],
              ),
            }));
            setRefusal(null);
          }}
          options={EDITOR_GROUPS.map(group)}
          search={searchMembers}
          placeholder={t('app_view_edit_search_members')}
        />
        {source && (
          // Members who edit see the source; publishers choose it.
          <fieldset disabled={!form.pickSources} className="flex min-w-0 flex-col gap-5">
            <SourceSection
              api={api}
              project={project}
              view={form.id}
              disabled={saving || !form.pickSources}
              draft={source}
              onChange={(next) => {
                setSource(next);
                setRefusal(null);
              }}
              error={error}
            />
          </fieldset>
        )}
        {zartigl && (
          <ZartiglSection
            draft={zartigl}
            onChange={(next) => {
              setZartigl(next);
              setRefusal(null);
              setNothing(false);
            }}
            error={error}
          />
        )}
        {raster && (
          <RasterSection
            pickMetadata={form.pickSources && !saving}
            api={api}
            project={project}
            draft={raster}
            onChange={(next) => {
              setRaster(next);
              setRefusal(null);
              setNothing(false);
            }}
            error={error}
          />
        )}
      </fieldset>
    </form>
  );
}
