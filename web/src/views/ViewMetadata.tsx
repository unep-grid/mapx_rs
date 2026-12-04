// SPDX-License-Identifier: GPL-3.0-or-later
// Metadata window of a view (docs/views.md, "Metadata"), legacy
// `viewToMetaModal`: a floating window over the map with the view's record,
// the metadata of its source (a join: each part), the description of its
// attributes and, for a vector view, the values of its styled attribute
// (the source summary). Opened from the metadata badge of a view card.
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { FloatingWindow, WindowBody } from '@/components/floating-window';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import { isMessageKey } from '@/i18n/translate';
import { htmlToText } from '@/lib/html-text';

import { type SourceDoc, type ViewMetadata as Meta, viewMetadata } from './metadata';
import { resolveText } from './model';
import { parseMetaKey, useViews } from './store';
import { viewSummary, type ViewSummary } from './summary';
import type { I18nText } from './types';
import { vectorStyled } from './view-types';

/** The open metadata windows: one per view, several at once (docs/design.md, "Windows"). */
export function ViewMetadataWindow() {
  const { views, metadata } = useViews();
  const open = useSyncExternalStore(metadata.subscribe, metadata.getSnapshot);
  return open.map(({ key, request }) => {
    const at = parseMetaKey(key);
    if (!at) return null;
    const known = views?.find((v) => v.id === at.view)?.title ?? null;
    return (
      <MetaWindow
        key={key}
        project={at.project}
        view={at.view}
        knownTitle={known}
        focusRequest={request}
        onClose={() => metadata.close(key)}
      />
    );
  });
}

function MetaWindow({
  project,
  view,
  knownTitle,
  focusRequest,
  onClose,
}: {
  project: string;
  view: string;
  knownTitle: I18nText | null;
  focusRequest: number;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [meta, setMeta] = useState<Meta | null | 'loading'>('loading');
  const [summary, setSummary] = useState<ViewSummary | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    void viewMetadata(project, view, abort.signal).then((m) => {
      if (abort.signal.aborted) return;
      setMeta(m);
      // A vector view: the values of its styled attribute.
      if (m && vectorStyled(m.view.type))
        void viewSummary(project, view, abort.signal).then(
          (s) => !abort.signal.aborted && setSummary(s),
        );
    });
    return () => abort.abort();
  }, [project, view]);

  const loaded = meta === 'loading' ? null : meta;
  const title = resolveText(loaded?.view.title ?? knownTitle ?? {}, language).text || view;
  const vw = typeof window === 'undefined' ? 1600 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 1000 : window.innerHeight;
  return (
    <FloatingWindow
      data-slot="view-metadata"
      focusRequest={focusRequest}
      title={
        <>
          {t('meta_view_modal_title')} <span className="text-muted-foreground italic">{title}</span>
        </>
      }
      onClose={onClose}
      initial={{
        x: Math.max(15, Math.round(vw * 0.32)),
        y: 60,
        width: Math.min(720, vw - 30),
        height: Math.round(vh * 0.75),
      }}
      footer={<Button onClick={onClose}>{t('btn_close')}</Button>}>
      <WindowBody
        role="region"
        className="text-small"
        tabIndex={0}
        aria-label={t('meta_view_modal_title')}>
        {meta === 'loading' && <p role="status">{t('search_results_loading')}</p>}
        {meta === null && (
          <p role="alert" className="text-destructive">
            {t('app_meta_error')}
          </p>
        )}
        {meta && meta !== 'loading' && (
          <div className="flex flex-col gap-6">
            <ViewSection meta={meta} />
            {meta.sources.map((s) => (
              <SourceSection key={s.part} doc={s} joined={s.part > 0} />
            ))}
            {summary && <SummarySection summary={summary} />}
          </div>
        )}
      </WindowBody>
    </FloatingWindow>
  );
}

/** A titled table of label / value rows, as legacy `array_table`; empty values are left out. */
function Rows({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  const id = useId();
  const shown = rows.filter(
    ([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0),
  );
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="border-b border-border pb-0.5 text-body">
        {title}
      </h3>
      <table aria-labelledby={id} className="w-full border-collapse">
        <tbody>
          {shown.map(([label, value]) => (
            <tr key={label} className="border-b border-border align-top last:border-0">
              <th
                scope="row"
                className="w-[34%] py-1.5 pe-3 text-start font-normal text-muted-foreground">
                {label}
              </th>
              <td className="py-1.5 break-words">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function useText() {
  const { language } = useI18n();
  return (text: I18nText) => {
    const r = resolveText(text, language);
    return r.text ? (
      <span lang={r.lang ?? undefined} dir="auto" className="whitespace-pre-line">
        {htmlToText(r.text)}
      </span>
    ) : null;
  };
}

function useDate() {
  const { language } = useI18n();
  return (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(d);
  };
}

const list = (items: React.ReactNode[]) =>
  items.length === 0 ? null : (
    <ul className="flex flex-col gap-0.5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );

/** An external link: a new tab, no referrer. */
const out = (url: string, label: string) => (
  <a
    href={url}
    target="_blank"
    rel="noopener noreferrer"
    referrerPolicy="no-referrer"
    className="text-primary underline-offset-2 hover:underline">
    {label}
  </a>
);

function ViewSection({ meta }: { meta: Meta }) {
  const { t } = useI18n();
  const text = useText();
  const date = useDate();
  const v = meta.view;
  // `self` is the view's author: their e-mail when given, never "myself" (it is not the reader).
  const label = (k: string) =>
    k === 'self' ? (v.author ?? t('app_group_author')) : isMessageKey(k) ? t(k) : k;
  const own = v.projects.find((p) => p.id === v.project);
  return (
    <Rows
      title={t('meta_view_table_summary_title')}
      rows={[
        [t('meta_view_title'), text(v.title)],
        [t('meta_view_id'), <code className="text-small">{v.id}</code>],
        [t('meta_view_type'), label(v.type)],
        [t('meta_view_abstract'), text(v.abstract)],
        [t('meta_view_date_created'), date(v.createdAt)],
        [t('meta_view_date_modified'), date(v.modifiedAt)],
        [t('meta_view_project_title'), own ? (text(own.title) ?? own.id) : null],
        [
          t('meta_view_projects_data'),
          list(v.projects.filter((p) => p.id !== v.project).map((p) => text(p.title) ?? p.id)),
        ],
        [t('meta_view_readers'), v.readers.map(label).join(', ')],
        [t('meta_view_editors'), v.editorGroups.map(label).join(', ')],
        [
          t('meta_view_raster_meta'),
          v.metadataUrl ? out(v.metadataUrl, new URL(v.metadataUrl).hostname) : null,
        ],
      ]}
    />
  );
}

function SourceSection({ doc, joined }: { doc: SourceDoc; joined: boolean }) {
  const { t } = useI18n();
  const text = useText();
  const date = useDate();
  const key = (k: string) => (isMessageKey(k) ? t(k) : k);
  return (
    <>
      <Rows
        title={joined ? t('app_meta_joined') : t('meta_source_table_summary_title')}
        rows={[
          [t('meta_source_title'), text(doc.title)],
          [t('meta_source_id'), <code className="text-small">{doc.id}</code>],
          [t('meta_source_abstract'), text(doc.abstract)],
          [t('meta_source_notes'), text(doc.notes)],
          [t('meta_source_data_attribution'), doc.attribution],
          [t('meta_source_citation'), doc.citation],
          [t('meta_source_keywords'), doc.keywords.join(', ')],
          [t('meta_source_keywords_m49'), doc.keywordsM49.map(key).join(', ')],
          [
            t('meta_source_keywords_gemet'),
            list(
              doc.keywordsGemet.map((id) =>
                out(`https://www.eionet.europa.eu/gemet/en/concept/${encodeURIComponent(id)}`, id),
              ),
            ),
          ],
          [t('meta_source_keywords_topic'), doc.topics.map((k) => key(`topic_${k}`)).join(', ')],
          [t('meta_source_languages'), doc.languages.map(key).join(', ')],
          [
            t('meta_source_contacts'),
            list(
              doc.contacts.map((c) => (
                <span className="flex flex-col">
                  <span>
                    {c.email
                      ? out(`mailto:${encodeURIComponent(c.email)}`, c.name || c.email)
                      : c.name}
                    {c.role && (
                      <span className="text-muted-foreground">
                        {' '}
                        ({key(`contact_function_${c.role}`)})
                      </span>
                    )}
                  </span>
                  {(c.organisation || c.address) && (
                    <span className="text-muted-foreground">
                      {[c.organisation, c.address].filter(Boolean).join(', ')}
                    </span>
                  )}
                </span>
              )),
            ),
          ],
          [
            t('meta_source_licenses'),
            list(
              doc.licenses.map((l) => (
                <span className="flex flex-col">
                  <i>{l.name}</i>
                  <span className="whitespace-pre-line">{l.text}</span>
                </span>
              )),
            ),
          ],
          [
            t('meta_source_homepage'),
            doc.homepage ? out(doc.homepage.url, doc.homepage.label) : null,
          ],
          [t('meta_source_url_download'), list(doc.downloads.map((l) => out(l.url, l.label)))],
          [t('meta_source_url_annexes'), list(doc.annexes.map((l) => out(l.url, l.label)))],
          [t('meta_source_periodicity'), doc.periodicity ? key(doc.periodicity) : null],
          [t('meta_source_released_at'), date(doc.releasedAt || null)],
          [t('meta_source_modified_at'), date(doc.modifiedAt || null)],
          [
            t('meta_source_is_timeless'),
            doc.timeless === null ? null : t(doc.timeless ? 'yes' : 'no'),
          ],
          [t('meta_source_start_at'), date(doc.startAt || null)],
          [t('meta_source_end_at'), date(doc.endAt || null)],
        ]}
      />
      <Rows
        title={t('attributes_desc_title')}
        rows={doc.attributes.map((a) => [
          // As the joined layer names it.
          `${doc.prefix}${a.name}`,
          <span className="flex flex-col">
            {text(a.alias) && <span>{text(a.alias)}</span>}
            {text(a.description) ?? '-'}
          </span>,
        ])}
      />
    </>
  );
}

const LISTED = 30;

function SummarySection({ summary }: { summary: ViewSummary }) {
  const { t } = useI18n();
  const a = summary.attribute;
  /** A date, or null when out of the range a date can hold. */
  const formatTime = (s: number): string | null => {
    const d = new Date(s * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  };
  const from = summary.time ? formatTime(summary.time.min) : null;
  const to = summary.time ? formatTime(summary.time.max) : null;
  const values =
    a?.kind === 'text' ? (
      <span className="flex flex-col gap-1">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className="pe-3 text-start font-normal text-muted-foreground">
                {t('app_meta_value')}
              </th>
              <th scope="col" className="text-end font-normal text-muted-foreground">
                {t('app_meta_count')}
              </th>
            </tr>
          </thead>
          <tbody>
            {a.values.slice(0, LISTED).map((v) => (
              <tr key={v.value}>
                <td className="py-0.5 pe-3" dir="auto">
                  {v.value}
                </td>
                <td className="py-0.5 text-end text-muted-foreground tabular-nums">{v.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(a.truncated || a.values.length > LISTED) && (
          <span className="text-muted-foreground">{t('app_meta_more_values')}</span>
        )}
      </span>
    ) : null;
  return (
    <Rows
      title={t('app_meta_summary')}
      rows={[
        [t('app_meta_range'), a?.kind === 'number' ? `${a.min} – ${a.max}` : null],
        [t('view_filter_by_values'), values],
        [t('app_meta_time'), from && to ? `${from} – ${to}` : null],
      ]}
    />
  );
}
