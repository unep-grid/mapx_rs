// SPDX-License-Identifier: GPL-3.0-or-later
// The view editor (docs/views.md, "Editing a view"; board 08: long forms as
// one scrolling column of labelled fields, footer actions). It opens in the
// view card, below the action bar, from "Edit this view": no window, no
// layout shift above it. It reads the stored view (`GET .../edit`), edits
// its sections and saves them at once with the version it was read at; a
// view saved meanwhile is refused (409) and said, with a way to read it
// again. Saved, the list reads the new version and the editor closes.
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { CheckList, FormSection, I18nField } from '@/components/form-fields';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { roundButtonClass } from '@/lib/form';
import { notify } from '@/notifications';

import {
  ABSTRACT_MAX,
  createViewEditApi,
  EDITOR_GROUPS,
  type EditForm,
  type GeneralDraft,
  generalBody,
  generalErrors,
  READER_GROUPS,
  TITLE_MAX,
  type ViewEditApi,
} from './edit';

const defaultApi = createViewEditApi();

/** Server refusals of a save, as messages. */
const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_projects: 'app_view_edit_bad_projects',
  bad_editors: 'app_view_edit_bad_editors',
  title_required: 'app_view_edit_title_required',
  too_long: 'app_view_edit_too_long',
};

export interface ViewEditorProps {
  /** The project the card is in. */
  project: string;
  viewId: string;
  /** The view's title as the list shows it (messages). */
  title: string;
  /** The id of the editor's region (the Edit button controls it). */
  id: string;
  /** Closes the editor; `saved`: after a save (the list then reads the view again). */
  onClose: (saved: boolean) => void;
  api?: ViewEditApi;
}

type Loading = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; form: EditForm };

export function ViewEditor({
  project,
  viewId,
  title,
  id,
  onClose,
  api = defaultApi,
}: ViewEditorProps) {
  const { t } = useI18n();
  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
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
  return (
    <section
      id={id}
      aria-label={`${t('view_edit_current')}: ${title}`}
      data-slot="view-editor"
      className="flex flex-col gap-3 rounded-[10px] bg-surface-faded p-2">
      {load.state === 'loading' && (
        <p role="status" className="p-2 text-small text-muted-foreground">
          {t('app_view_edit_loading')}
        </p>
      )}
      {load.state === 'failed' && (
        <div className="flex flex-col gap-2 p-2">
          <p role="alert" className="text-small text-destructive">
            {t('app_view_edit_load_failed')}
          </p>
          <div className="flex justify-end gap-2">
            <FooterButton onClick={() => onClose(false)}>{t('btn_cancel')}</FooterButton>
            <FooterButton onClick={readAgain}>{t('app_view_edit_reload')}</FooterButton>
          </div>
        </div>
      )}
      {load.state === 'ready' && (
        <EditorForm
          // A new read starts a new draft.
          key={load.form.versionId}
          form={load.form}
          project={project}
          title={title}
          api={api}
          onClose={onClose}
          onReload={readAgain}
        />
      )}
    </section>
  );
}

function EditorForm({
  form,
  project,
  title,
  api,
  onClose,
  onReload,
}: {
  form: EditForm;
  project: string;
  title: string;
  api: ViewEditApi;
  onClose: (saved: boolean) => void;
  onReload: () => void;
}) {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState<GeneralDraft>(form.draft);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const issuesId = useId();
  const set = <K extends keyof GeneralDraft>(key: K, value: GeneralDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setRefusal(null);
  };
  // Errors show once a save was tried, and follow the draft from then on.
  const [tried, setTried] = useState(false);
  const errors = tried ? generalErrors(draft) : {};
  const error = (field: string) => (errors[field] ? t(errors[field]) : undefined);

  const projectItems = useMemo(
    () =>
      form.projects
        .filter((p) => p.id !== form.projectId)
        .map((p) => ({ id: p.id, label: p.title[language] ?? p.title.en ?? p.id })),
    [form.projects, form.projectId, language],
  );
  const editorItems = useMemo(() => {
    const members = form.members.map((m) => ({ id: m.id, label: m.email }));
    const known = new Set(members.map((m) => m.id));
    // Granted users the caller cannot name (a member editing sees ids only).
    const others = draft.editors
      .filter((id) => !known.has(id))
      .map((id) => ({ id, label: t('app_view_edit_user', { id }) }));
    return [...members, ...others];
    // The list of granted ids is read once: unchecking one keeps its row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.members, t]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    const local = generalErrors(draft);
    if (Object.keys(local).length > 0) {
      // The first field in error takes the focus.
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setSaving(true);
    const res = await api.save(project, form.id, generalBody(form.versionId, draft));
    setSaving(false);
    if (res.ok) {
      notify({ title: t('app_view_edit_saved', { title }), level: 'success', reveal: false });
      onClose(true);
      return;
    }
    const key = SAVE_ERRORS[res.error];
    setRefusal(key ?? 'app_view_edit_issues');
    if (!key)
      notify({ title: t('app_view_edit_failed', { title }), level: 'error', reveal: false });
  };

  const hasIssues = tried && Object.keys(errors).length > 0;
  return (
    <form
      ref={formRef}
      noValidate
      aria-describedby={hasIssues || refusal ? issuesId : undefined}
      onSubmit={(e) => void save(e)}
      className="flex flex-col gap-3">
      <div id={issuesId} role="alert" className="empty:hidden">
        {(hasIssues || refusal) && (
          <p className="rounded-[5px] bg-destructive px-3 py-2 text-small text-background">
            {refusal ? t(refusal) : t('app_view_edit_issues')}
          </p>
        )}
      </div>
      {refusal === 'app_view_edit_stale' && (
        <div className="flex justify-end">
          <FooterButton onClick={onReload}>{t('app_view_edit_reload')}</FooterButton>
        </div>
      )}
      <fieldset disabled={saving} className="flex min-w-0 flex-col gap-3">
        <FormSection title={t('app_view_edit_general')}>
          <I18nField
            label={t('view_title')}
            field="title"
            values={draft.title}
            onChange={(v) => set('title', v)}
            error={error}
            required
            maxLength={TITLE_MAX}
          />
          <I18nField
            label={t('view_abstract')}
            field="abstract"
            multiline
            values={draft.abstract}
            onChange={(v) => set('abstract', v)}
            error={error}
            maxLength={ABSTRACT_MAX}
          />
        </FormSection>
        <FormSection title={t('app_view_edit_access')}>
          {projectItems.length > 0 && (
            <CheckList
              legend={t('view_projects')}
              items={projectItems}
              value={draft.projects}
              onChange={(v) => set('projects', v)}
              searchLabel={t('app_view_edit_search_projects')}
            />
          )}
          <CheckList
            legend={t('view_target_readers')}
            hint={t('app_view_edit_self_reader')}
            items={READER_GROUPS.map((g) => ({ id: g, label: t(g) }))}
            value={draft.readers}
            onChange={(v) => set('readers', v)}
            searchLabel=""
            ordered
          />
          <CheckList
            legend={t('view_target_editors')}
            items={EDITOR_GROUPS.map((g) => ({
              id: g,
              label: g === 'self' ? t('app_view_edit_self_editor') : t(g),
            }))}
            value={draft.editorGroups}
            onChange={(v) => set('editorGroups', v)}
            searchLabel=""
            ordered
          />
          {editorItems.length > 0 && (
            <CheckList
              legend={t('app_view_edit_editors')}
              hint={form.members.length === 0 ? t('app_view_edit_editors_ids') : undefined}
              items={editorItems}
              value={draft.editors}
              onChange={(v) => set('editors', v)}
              searchLabel={t('app_view_edit_search_members')}
            />
          )}
        </FormSection>
      </fieldset>
      {/* Footer actions (board 08). */}
      <div className="flex justify-end gap-2">
        <FooterButton onClick={() => onClose(false)} disabled={saving}>
          {t('btn_cancel')}
        </FooterButton>
        <FooterButton type="submit" disabled={saving}>
          {t('btn_save')}
        </FooterButton>
      </div>
    </form>
  );
}

function FooterButton({
  type = 'button',
  ...p
}: React.ComponentProps<'button'> & { type?: 'button' | 'submit' }) {
  return <button type={type} {...p} className={roundButtonClass} />;
}
