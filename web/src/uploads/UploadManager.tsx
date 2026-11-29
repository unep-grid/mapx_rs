// SPDX-License-Identifier: GPL-3.0-or-later
// The upload manager window (legacy "Add a source layer" uploader, its
// layout in the MapX 2 grammar): datasets as cards (title, files and sizes,
// what is wrong, settings: view and its attribute, WMS, download, the EPSG
// code), each sent or removed on its own or all at once; files dropped on
// the window or added with the picker. Sending goes on when it closes; the
// import's end is in the notification panel.
import { useId, useRef, useState, useSyncExternalStore } from 'react';

import { FloatingWindow } from '@/components/floating-window';
import { uploadIcons } from '@/components/icons';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { MessageKey } from '@/i18n/translate';
import { selectFieldClass } from '@/lib/form';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { EpsgPicker } from './EpsgPicker';
import { formatBytes } from './format';
import type { Issue } from './items';
import { canSend, type Manager, type UploadItem } from './manager';

function OptionRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        className="mt-[3px]"
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-desc`}
        onCheckedChange={(v) => onChange(v === true)}
      />
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-body">
          {label}
        </label>
        <p id={`${id}-desc`} className="text-small text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}

function issueText(issue: Issue, t: ReturnType<typeof useI18n>['t']): string {
  switch (issue.code) {
    case 'missing_part':
      return t('up_issue_missing_dependency', { ext: `.${issue.ext}` });
    case 'too_large':
      return t('up_issue_file_too_big');
    default:
      return t('up_issue_format_not_supported');
  }
}

function ItemCard({
  item,
  manager,
  onSend,
  allowed,
}: {
  item: UploadItem;
  manager: Manager;
  onSend: () => void;
  allowed: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const busy = item.state === 'sending';
  const o = item.options;
  const set = (options: Partial<UploadItem['options']>) => manager.update(item.key, { options });
  const title = item.title.trim() || item.source.filename;
  const percent = item.total > 0 ? Math.round((100 * item.sent) / item.total) : 0;
  return (
    <li
      data-slot="upload-item"
      data-state={item.state}
      className={cn(cardClass, 'flex flex-col gap-2 p-3')}
      // A missing part dropped on its card.
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        manager.addParts(item.key, Array.from(e.dataTransfer.files));
      }}>
      <div className="flex items-center gap-2">
        <IconButton
          aria-label={t('app_up_remove', { title })}
          onClick={() => manager.remove(item.key)}>
          <uploadIcons.remove aria-hidden="true" />
        </IconButton>
        <label htmlFor={`${id}-title`} className="sr-only">
          {t('app_up_title_label')}
        </label>
        <Input
          id={`${id}-title`}
          value={item.title}
          disabled={busy}
          onChange={(e) => manager.update(item.key, { title: e.target.value })}
          className="flex-1"
        />
        {busy ? (
          <IconButton
            aria-label={t('app_up_cancel', { title })}
            onClick={() => manager.cancel(item.key)}>
            <uploadIcons.cancel aria-hidden="true" />
          </IconButton>
        ) : (
          <IconButton
            aria-label={t('app_up_send', { title })}
            disabled={!allowed || !canSend(item)}
            onClick={onSend}>
            <uploadIcons.send aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {item.localView && (
        <p className="text-small text-muted-foreground">
          {t('app_up_local', { title: item.title })}
        </p>
      )}
      <ul className="flex flex-col text-small text-muted-foreground">
        {item.source.files.map((f) => (
          <li key={f.name} className="flex justify-between gap-2">
            <span className="min-w-0 truncate">{f.name}</span>
            <span className="shrink-0 tabular-nums">{formatBytes(f.size)}</span>
          </li>
        ))}
        {item.source.files.length > 1 && (
          <li className="flex justify-between gap-2 text-foreground">
            <span>{t('app_up_total')}</span>
            <span className="tabular-nums">{formatBytes(item.total)}</span>
          </li>
        )}
      </ul>
      {item.source.issues.length > 0 && (
        <ul className="flex flex-col text-small text-destructive">
          {item.source.issues.map((issue) => (
            <li key={issue.code + ('ext' in issue ? issue.ext : '')}>{issueText(issue, t)}</li>
          ))}
        </ul>
      )}
      {busy && (
        <div className="flex flex-col gap-1">
          <div
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="text-small text-muted-foreground">
            {t('app_up_sending', { percent })}
          </span>
        </div>
      )}
      {item.state === 'sent' && <p className="text-small text-success">{t('app_up_sent')}</p>}
      {item.state === 'failed' && item.error && (
        <p className="text-small text-destructive">
          {t(`app_up_send_${item.error}` as MessageKey)}
        </p>
      )}
      <details className="group/settings">
        <summary className="cursor-pointer text-small text-muted-foreground">
          {t('up_settings')}
        </summary>
        <fieldset disabled={busy || item.state === 'sent'} className="mt-2 flex flex-col gap-3">
          {item.source.spatial && (
            <OptionRow
              label={t('up_check_create_view_label')}
              description={t('up_check_create_view_desc')}
              checked={o.createView}
              onChange={(createView) => set({ createView })}
            />
          )}
          {item.source.spatial && o.createView && (
            <div className="flex flex-col gap-1 ps-6">
              <label htmlFor={`${id}-attr`} className="text-small text-muted-foreground">
                {t('app_up_attribute')}
              </label>
              {item.attributes ? (
                <select
                  id={`${id}-attr`}
                  className={selectFieldClass}
                  value={o.attribute ?? ''}
                  onChange={(e) => set({ attribute: e.target.value || null })}
                  aria-describedby={`${id}-attr-hint`}>
                  <option value="">{t('app_up_attribute_auto')}</option>
                  {item.attributes.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id={`${id}-attr`}
                  value={o.attribute ?? ''}
                  placeholder={t('app_up_attribute_auto')}
                  onChange={(e) => set({ attribute: e.target.value || null })}
                  aria-describedby={`${id}-attr-hint`}
                />
              )}
              <p id={`${id}-attr-hint`} className="text-small text-muted-foreground">
                {t('app_up_attribute_hint')}
              </p>
            </div>
          )}
          <OptionRow
            label={t('up_check_enable_wms_label')}
            description={t('up_check_enable_wms_desc')}
            checked={o.enableWms}
            onChange={(enableWms) => set({ enableWms })}
          />
          <OptionRow
            label={t('up_check_allow_download_label')}
            description={t('up_check_allow_download_desc')}
            checked={o.enableDownload}
            onChange={(enableDownload) => set({ enableDownload })}
          />
          {item.source.spatial && !item.localView && (
            <>
              <OptionRow
                label={t('up_check_assign_epsg_label')}
                description={t('up_check_assign_epsg_desc')}
                checked={o.sourceSrs !== null}
                onChange={(on) => set({ sourceSrs: on ? 4326 : null })}
              />
              {o.sourceSrs !== null && (
                <div className="ps-6">
                  <EpsgPicker value={o.sourceSrs} onChange={(sourceSrs) => set({ sourceSrs })} />
                </div>
              )}
            </>
          )}
        </fieldset>
      </details>
    </li>
  );
}

export interface UploadManagerProps {
  manager: Manager;
  /** The project sources go to; null: none open. */
  project: string | null;
  /** The caller publishes in it. */
  canPublish: boolean;
}

export function UploadManager({ manager, project, canPublish }: UploadManagerProps) {
  const { t, language } = useI18n();
  const snap = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  if (!snap.open) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const allowed = project !== null && canPublish;
  const send = (key: string) => {
    if (allowed) void manager.send(key, language);
  };
  const sendable = snap.items.filter(canSend);
  return (
    <FloatingWindow
      data-slot="upload-manager"
      title={t('btn_add_source')}
      aside={snap.items.length > 0 ? `(${snap.items.length})` : undefined}
      onClose={() => manager.setOpen(false)}
      initial={{
        x: Math.max(15, Math.round(vw * 0.34)),
        y: 60,
        width: Math.min(520, vw - 30),
        height: Math.round(vh * 0.75),
      }}
      minWidth={320}
      minHeight={300}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => manager.setOpen(false)}>
              {t('up_button_close')}
            </Button>
            <Button variant="outline" onClick={() => input.current?.click()}>
              {t('up_button_add_files')}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={snap.items.length === 0}
              onClick={() => manager.reset()}>
              {t('up_button_reset')}
            </Button>
            <Button
              disabled={!allowed || sendable.length === 0 || snap.batch}
              onClick={() => void manager.sendAll(language)}>
              {t('up_button_upload')}
            </Button>
          </div>
        </div>
      }>
      <div
        className={cn(
          'flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-2',
          over && 'outline-2 -outline-offset-4 outline-dashed outline-primary',
        )}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) manager.addFiles(Array.from(e.dataTransfer.files));
        }}>
        {!allowed && (
          <p className="rounded-md bg-muted p-2 text-small">{t('app_up_needs_publisher')}</p>
        )}
        {snap.items.length === 0 ? (
          <p className="flex flex-1 items-center justify-center p-8 text-center text-body text-muted-foreground">
            {t('up_drop_or_click')}
          </p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label={t('btn_add_source')}>
            {snap.items.map((item) => (
              <ItemCard
                key={item.key}
                item={item}
                manager={manager}
                allowed={allowed}
                onSend={() => send(item.key)}
              />
            ))}
          </ul>
        )}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          data-slot="upload-input"
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (files.length) manager.addFiles(files);
          }}
        />
      </div>
    </FloatingWindow>
  );
}
