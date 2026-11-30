// SPDX-License-Identifier: GPL-3.0-or-later
// The code window of a custom code view (docs/views.md, "Editing a view";
// legacy "Edit custom code" panel, view_edit_custom.R): a large code editor
// for `data.methods` and the external metadata source, for developers
// (`MAPX_DEVELOPER_IDS`). Its own window, one per view, beside the others;
// it saves the code alone with the version it was read at (409 when the
// view was saved meanwhile: said, read again on request), and stays open
// ("Saved at"). Custom code runs on the map in a later version (M6): no
// preview yet.
import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { ChipPicker, type PickerOption } from '@/components/chip-picker';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { notify } from '@/notifications';

import {
  type CodeDraft,
  codeBody,
  createViewEditApi,
  type EditForm,
  type EditSource,
  type ViewEditApi,
} from './edit';
import { resolveText } from './model';
import { parseMetaKey, useViews } from './store';

const CodeEditor = lazy(() =>
  import('@/components/code-editor').then((m) => ({ default: m.CodeEditor })),
);

const defaultApi = createViewEditApi();

const SAVE_ERRORS: Record<string, MessageKey> = {
  stale: 'app_view_edit_stale',
  forbidden: 'app_view_edit_forbidden',
  bad_code: 'app_view_code_bad',
  bad_metadata: 'app_view_edit_bad_metadata',
};

/** The open code windows (one per view). */
export function ViewCodeEditorWindows({ api = defaultApi }: { api?: ViewEditApi }) {
  const { views, codeEditors } = useViews();
  const { language } = useI18n();
  const open = useSyncExternalStore(codeEditors.subscribe, codeEditors.getSnapshot);
  return open.map(({ key, request }) => {
    const at = parseMetaKey(key);
    if (!at) return null;
    const known = views?.find((v) => v.id === at.view)?.title;
    const title = known ? resolveText(known, language).text || at.view : at.view;
    return (
      <CodeWindow
        key={key}
        project={at.project}
        viewId={at.view}
        title={title}
        focusRequest={request}
        onClose={() => codeEditors.close(key)}
        api={api}
      />
    );
  });
}

type Loading = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; form: EditForm };

export function CodeWindow({
  project,
  viewId,
  title,
  focusRequest,
  onClose,
  api = defaultApi,
}: {
  project: string;
  viewId: string;
  title: string;
  focusRequest?: number;
  onClose: () => void;
  api?: ViewEditApi;
}) {
  const { t, language } = useI18n();
  const { reload } = useViews();
  const [load, setLoad] = useState<Loading>({ state: 'loading' });
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<CodeDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  // The version saves are made from (it advances with each save, without a read).
  const [version, setVersion] = useState<string | null>(null);
  // The code as saved last (or read): changes since are not saved.
  const [baseline, setBaseline] = useState<CodeDraft | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const readAgain = () => {
    setLoad({ state: 'loading' });
    setReads((n) => n + 1);
  };
  useEffect(() => {
    const abort = new AbortController();
    void api.load(project, viewId, abort.signal).then((form) => {
      if (abort.signal.aborted) return;
      setLoad(form?.code ? { state: 'ready', form } : { state: 'failed' });
      setDraft(form?.code ?? null);
      setBaseline(form?.code ?? null);
      setVersion(form?.versionId ?? null);
      setRefusal(null);
    });
    return () => abort.abort();
  }, [api, project, viewId, reads]);

  const option = useCallback(
    (s: EditSource): PickerOption => {
      const text = resolveText(s.title, language).text;
      return { id: s.id, label: text || s.id, hint: text ? s.id : undefined };
    },
    [language],
  );
  const search = useCallback(
    async (text: string, signal: AbortSignal) =>
      (await api.searchSources(project, viewId, text, signal, 'external')).map(option),
    [api, project, viewId, option],
  );

  const form = load.state === 'ready' ? load.form : null;
  const canWrite = Boolean(form?.writeCode);
  const dirty = Boolean(draft && baseline) && JSON.stringify(draft) !== JSON.stringify(baseline);
  // Every way out (Close, the title bar, Escape) asks first when changes are not saved.
  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());
  const save = async () => {
    if (!form || !draft || !version || saving) return;
    const sent = draft;
    setSaving(true);
    const res = await api.save(project, viewId, codeBody(version, sent));
    setSaving(false);
    if (res.ok) {
      // The window stays on the text as typed: only the version advances.
      setVersion(res.versionId);
      setBaseline(sent);
      setSavedAt(new Date());
      notify({ title: t('app_view_edit_saved', { title }), level: 'success', reveal: false });
      reload();
      return;
    }
    setRefusal(SAVE_ERRORS[res.error] ?? 'app_view_edit_issues');
  };

  const vw = typeof window === 'undefined' ? 1400 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 900 : window.innerHeight;
  return (
    <FloatingWindow
      data-slot="view-code-editor"
      title={
        <>
          {t('btn_opt_edit_custom_code')} : <span className="text-muted-foreground">{title}</span>
        </>
      }
      onClose={requestClose}
      focusRequest={focusRequest}
      // Large: code needs room (beside the side panel, most of the map).
      initial={{
        x: Math.min(500, Math.max(15, vw - 915)),
        y: 40,
        width: Math.min(900, vw - 30),
        height: Math.round(vh * 0.88),
      }}
      minWidth={420}
      minHeight={320}
      footer={
        <div className="flex items-center gap-2">
          <Button onClick={requestClose}>{t('btn_close')}</Button>
          <Button
            variant="primary"
            disabled={!form || !canWrite || saving}
            onClick={() => void save()}>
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
      <WindowBody fixed className="gap-3">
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
        {form && draft && (
          <>
            <div role="alert" className="empty:hidden">
              {refusal && (
                <div className="flex flex-wrap items-center gap-2 rounded-[5px] bg-destructive px-3 py-2 text-small text-background">
                  <p>{t(refusal)}</p>
                </div>
              )}
            </div>
            {refusal === 'app_view_edit_stale' && (
              <div>
                <Button onClick={readAgain}>{t('app_view_edit_reload')}</Button>
              </div>
            )}
            {!canWrite && (
              <p className="text-small text-muted-foreground">{t('app_view_code_read_only')}</p>
            )}
            {/* The metadata link: publishers choose it (pickSources). */}
            <fieldset
              disabled={!canWrite || !form.pickSources || saving}
              className="flex min-w-0 flex-col">
              <ChipPicker
                label={t('app_view_edit_metadata')}
                hint={t('app_view_edit_metadata_hint')}
                single
                value={draft.metadata ? [option(draft.metadata)] : []}
                onChange={(next) => {
                  const o = next[0];
                  setDraft({
                    ...draft,
                    metadata: o
                      ? draft.metadata?.id === o.id
                        ? draft.metadata
                        : { id: o.id, title: o.hint ? { [language]: o.label } : {} }
                      : null,
                  });
                  setRefusal(null);
                }}
                search={search}
                placeholder={t('app_view_edit_search_metadata')}
              />
            </fieldset>
            <div className="flex min-h-0 flex-1 flex-col gap-1">
              <span className="text-small text-muted-foreground">{t('view_dashboard_script')}</span>
              <div className="min-h-0 flex-1 overflow-hidden rounded-[5px] border border-input">
                <Suspense
                  fallback={
                    <p role="status" className="p-2 text-small text-muted-foreground">
                      {t('app_view_edit_loading')}
                    </p>
                  }>
                  <CodeEditor
                    // A new read: a new document (a save keeps it, its history and cursor).
                    key={reads}
                    value={draft.methods}
                    label={t('view_dashboard_script')}
                    readOnly={!canWrite}
                    onChange={(methods) => {
                      setDraft((d) => (d ? { ...d, methods } : d));
                      setRefusal(null);
                    }}
                  />
                </Suspense>
              </div>
              <p className="text-meta text-muted-foreground">{t('app_view_code_later')}</p>
            </div>
          </>
        )}
      </WindowBody>
    </FloatingWindow>
  );
}
