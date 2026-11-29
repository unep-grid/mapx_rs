// SPDX-License-Identifier: GPL-3.0-or-later
// Project settings dialog (docs/projects.md, "Settings"), rebuilt from the
// legacy project configuration: project info, appearance, map settings and
// access, in that order, saved at once by an admin. The API validates; its
// field errors show under the fields, the first one focused.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { loadCountryNames } from '@/i18n/countries';
import { useI18n } from '@/i18n/context';
import { LANGUAGE_NAMES, isLanguage } from '@/i18n/languages';
import type { MessageKey } from '@/i18n/translate';
import { fieldClass, roundButtonClass, selectFieldClass } from '@/lib/form';
import { notificationCenter, notify } from '@/notifications';
import { cn } from '@/lib/utils';
import { useMap } from '@/map/context';
import { getTheme, THEME_IDS } from '@/mapx-style/themes';

import {
  BOUNDARY_TYPES,
  createSettingsApi,
  type Draft,
  errorKey,
  formLanguages,
  localErrors,
  POSITION_KEYS,
  type PositionKey,
  PROJECTIONS,
  type SettingsApi,
  TOPICS,
} from './settings';

export interface ProjectSettingsDialogProps {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After a save: the project (title, access) changed. */
  onSaved?: () => void;
  api?: SettingsApi;
}

export function ProjectSettingsDialog({
  projectId,
  open,
  onOpenChange,
  onSaved,
  api,
}: ProjectSettingsDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[min(52rem,calc(100dvh-2rem))] overflow-hidden sm:max-w-2xl"
        aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('project_settings')}</DialogTitle>
        </DialogHeader>
        {open && (
          <SettingsForm
            key={projectId}
            projectId={projectId}
            onDone={() => onOpenChange(false)}
            onSaved={onSaved}
            api={api}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Status = 'loading' | 'ready' | 'load_error' | 'saving';

const TOPIC_KEY = (topic: string) => `project_theme_${topic}` as MessageKey;
const POSITION_LABEL: Record<PositionKey, MessageKey> = {
  z: 'map_zoom',
  lat: 'map_latitude_center',
  lng: 'map_longitude_center',
  pitch: 'map_pitch',
  bearing: 'map_bearing',
  n: 'map_north_max',
  s: 'map_south_max',
  e: 'map_east_max',
  w: 'map_west_max',
};
const round = (x: number, digits = 3) => Number(x.toFixed(digits));

function SettingsForm({
  projectId,
  onDone,
  onSaved,
  api: given,
}: {
  projectId: string;
  onDone: () => void;
  onSaved?: () => void;
  api?: SettingsApi;
}) {
  const { t, language } = useI18n();
  const [api] = useState(() => given ?? createSettingsApi());
  const [status, setStatus] = useState<Status>('loading');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<MessageKey | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const map = useMap();
  const formId = useId();

  useEffect(() => {
    let current = true;
    void api.get(projectId).then((d) => {
      if (!current) return;
      setDraft(d);
      setStatus(d ? 'ready' : 'load_error');
    });
    return () => {
      current = false;
    };
  }, [api, projectId]);

  // The first field in error takes the focus after a refused save.
  const [focusFirstError, setFocusFirstError] = useState(0);
  useEffect(() => {
    if (focusFirstError === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusFirstError]);

  if (status === 'loading' || !draft) {
    return (
      <DialogBody className="items-center justify-center text-title text-muted-foreground">
        {status === 'load_error' ? t('app_settings_load_error') : t('search_results_loading')}
      </DialogBody>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  const error = (field: string): string | undefined => {
    const code = errors[field];
    return code ? t(errorKey(field, code) as MessageKey) : undefined;
  };

  const save = async (e: React.FormEvent) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    e.preventDefault();
    const local = localErrors(draft);
    if (Object.keys(local).length > 0) {
      setErrors(local);
      setBanner('app_settings_invalid');
      setFocusFirstError((n) => n + 1);
      return;
    }
    setStatus('saving');
    setBanner(null);
    const result = await api.save(projectId, draft, language);
    if (result.ok) {
      setErrors({});
      setDraft(result.settings);
      setStatus('ready');
      notify({ title: t('app_settings_saved'), level: 'success', project: projectId, owner: by });
      onSaved?.();
      onDone();
      return;
    }
    setStatus('ready');
    if (result.error === 'invalid') {
      setErrors(result.fields);
      setBanner('app_settings_invalid');
      setFocusFirstError((n) => n + 1);
    } else {
      setBanner(result.error === 'conflict' ? 'app_settings_conflict' : 'app_settings_save_error');
    }
  };

  const takeMapView = () => {
    if (!map) return;
    const c = map.getCenter();
    const b = map.getBounds();
    set('position', {
      z: String(round(map.getZoom())),
      lat: String(round(c.lat)),
      lng: String(round(c.lng)),
      pitch: String(round(map.getPitch())),
      bearing: String(round(map.getBearing())),
      n: String(round(b.getNorth())),
      s: String(round(b.getSouth())),
      e: String(round(b.getEast())),
      w: String(round(b.getWest())),
    });
  };

  const saving = status === 'saving';
  return (
    <>
      <DialogBody className="gap-6 bg-surface-faded">
        <form id={formId} ref={formRef} noValidate onSubmit={(e) => void save(e)}>
          {/* Nothing changes while the save is on its way: the answer replaces the draft. */}
          <fieldset disabled={saving} className="flex min-w-0 flex-col gap-6">
            <Section title={t('project_basic_info')}>
              <I18nField
                label={t('project_title')}
                field="title"
                values={draft.title}
                onChange={(v) => set('title', v)}
                error={error}
              />
              <I18nField
                label={t('project_description')}
                field="description"
                multiline
                values={draft.description}
                onChange={(v) => set('description', v)}
                error={error}
              />
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 text-body">{t('project_themes')}</legend>
                <p className="text-small text-muted-foreground">{t('project_themes_desc')}</p>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                  {TOPICS.map((topic) => (
                    <CheckRow
                      key={topic}
                      label={t(TOPIC_KEY(topic))}
                      checked={draft.topics.includes(topic)}
                      onChange={(on) =>
                        set(
                          'topics',
                          on ? [...draft.topics, topic] : draft.topics.filter((x) => x !== topic),
                        )
                      }
                    />
                  ))}
                </div>
                <FieldError message={error('topics')} />
              </fieldset>
              <TextField
                label={t('project_alias_name')}
                hint={t('project_alias_name_desc')}
                value={draft.alias}
                onChange={(v) => set('alias', v)}
                error={error('alias')}
              />
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 text-body">{t('project_org_details')}</legend>
                <TextField
                  label={t('project_org_name')}
                  value={draft.orgName}
                  onChange={(v) => set('orgName', v)}
                  error={error('orgName')}
                />
                <TextField
                  label={t('project_contact_name')}
                  value={draft.orgContactName}
                  onChange={(v) => set('orgContactName', v)}
                  error={error('orgContactName')}
                />
                <TextField
                  label={t('project_contact_email')}
                  type="email"
                  value={draft.orgContactEmail}
                  onChange={(v) => set('orgContactEmail', v)}
                  error={error('orgContactEmail')}
                />
              </fieldset>
              <TextField
                label={t('project_terms_of_use')}
                hint={t('project_terms_of_use_desc')}
                multiline
                value={draft.termsOfUse}
                onChange={(v) => set('termsOfUse', v)}
                error={error('termsOfUse')}
              />
            </Section>

            <Section title={t('project_appearance')}>
              <SelectField
                label={t('project_id_theme')}
                value={draft.theme}
                onChange={(v) => set('theme', v)}
                error={error('theme')}>
                <option value="">{t('app_theme_app_default')}</option>
                {THEME_IDS.map((id) => {
                  const label = getTheme(id).label;
                  return (
                    <option key={id} value={id}>
                      {label[language] ?? label.en ?? id}
                    </option>
                  );
                })}
                {draft.theme && !THEME_IDS.some((id) => id === draft.theme) && (
                  <option value={draft.theme}>{t('app_theme_custom', { id: draft.theme })}</option>
                )}
              </SelectField>
            </Section>

            <Section title={t('project_map_settings')}>
              <CountryPicker
                value={draft.countries}
                onChange={(v) => set('countries', v)}
                error={error('countries')}
              />
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-body">{t('project_map_pos_set')}</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {POSITION_KEYS.map((key) => (
                    <TextField
                      key={key}
                      label={t(POSITION_LABEL[key])}
                      inputMode="decimal"
                      value={draft.position[key]}
                      onChange={(v) => set('position', { ...draft.position, [key]: v })}
                      error={error(`mapPosition.${key}`)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className={cn(roundButtonClass, 'self-start')}
                  disabled={!map}
                  onClick={takeMapView}>
                  {t('app_map_pos_use_current')}
                </button>
                <CheckRow
                  label={t('map_fit_to_bounds')}
                  checked={draft.fitToBounds}
                  onChange={(v) => set('fitToBounds', v)}
                />
                <CheckRow
                  label={t('map_use_max_bounds')}
                  checked={draft.useMaxBounds}
                  onChange={(v) => set('useMaxBounds', v)}
                />
              </fieldset>
              <SelectField
                label={t('project_map_projection_type')}
                value={draft.projection}
                onChange={(v) => set('projection', PROJECTIONS.find((p) => p === v) ?? 'mercator')}
                error={error('mapProjection.name')}>
                {PROJECTIONS.map((p) => (
                  <option key={p} value={p}>
                    {t(`project_map_projection_${p}` as MessageKey)}
                  </option>
                ))}
              </SelectField>
              <CheckRow
                label={t('project_disable_globe')}
                checked={draft.disableGlobe}
                onChange={(v) => set('disableGlobe', v)}
              />
              <SelectField
                label={t('project_map_boundary_type')}
                value={draft.boundaryType}
                onChange={(v) => set('boundaryType', BOUNDARY_TYPES.find((b) => b === v) ?? 'un')}
                error={error('mapBoundaryType')}>
                {BOUNDARY_TYPES.map((b) => (
                  <option key={b} value={b}>
                    {t(`project_map_boundary_type_${b}` as MessageKey)}
                  </option>
                ))}
              </SelectField>
            </Section>

            <Section title={t('project_access_settings')}>
              <CheckRow
                label={t('project_enable_public')}
                checked={draft.isPublic}
                onChange={(v) => set('isPublic', v)}
                error={error('isPublic')}
              />
              <CheckRow
                label={t('project_enable_join')}
                checked={draft.allowJoin}
                onChange={(v) => set('allowJoin', v)}
              />
            </Section>
          </fieldset>
        </form>
      </DialogBody>
      <DialogFooter className="items-center justify-between gap-3">
        <p role="status" className="min-w-0 text-small text-destructive">
          {banner ? t(banner) : ''}
        </p>
        <div className="flex shrink-0 gap-2">
          <DialogClose className={roundButtonClass}>{t('btn_cancel')}</DialogClose>
          <button
            type="submit"
            form={formId}
            className={cn(roundButtonClass, 'border-ring')}
            disabled={saving}>
            {t('btn_save')}
          </button>
        </div>
      </DialogFooter>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-[10px] bg-background p-4">
      <h3 id={id} className="text-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-small text-destructive">
      {message}
    </p>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  multiline?: boolean;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  lang?: string;
}

function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  multiline,
  type = 'text',
  inputMode,
  lang,
}: TextFieldProps) {
  const id = useId();
  const described =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    value,
    lang,
    dir: lang ? 'auto' : undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': described,
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      {multiline ? (
        <textarea
          {...common}
          rows={3}
          className={cn(fieldClass, 'py-1.5')}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={type}
          inputMode={inputMode}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-meta text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  error,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        className={selectFieldClass}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  error,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          className="mt-[3px]"
          checked={checked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onCheckedChange={(v) => onChange(v === true)}
        />
        <label htmlFor={id} className="text-body">
          {label}
        </label>
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** Texts by language: English and the interface language shown, the others folded. */
function I18nField({
  label,
  field,
  values,
  onChange,
  error,
  multiline,
}: {
  label: string;
  field: string;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  error: (field: string) => string | undefined;
  multiline?: boolean;
}) {
  const { t, language } = useI18n();
  const languages = formLanguages(language);
  // Shown: English, the interface language and every language with a text
  // when the form opened; the empty others are folded (unfolded on an
  // error). Fixed while the form is open, so typing never moves a field.
  const [withText] = useState(() => languages.other.filter((l) => values[l]?.trim()));
  const main = [...languages.main, ...languages.other.filter((l) => withText.includes(l))];
  const other = languages.other.filter((l) => !main.includes(l));
  const otherOpen = other.some((l) => error(`${field}.${l}`));
  const name = (l: string) => (isLanguage(l) ? LANGUAGE_NAMES[l] : l);
  const one = (l: string) => (
    <TextField
      key={l}
      label={`${label} (${name(l)})`}
      lang={l}
      multiline={multiline}
      value={values[l] ?? ''}
      onChange={(v) => onChange({ ...values, [l]: v })}
      error={error(`${field}.${l}`)}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {main.map(one)}
      {other.length > 0 && (
        <details
          open={otherOpen || undefined}
          className="rounded-[5px] border border-input px-3 py-2">
          <summary className="cursor-pointer text-small text-muted-foreground">
            {label}: {t('app_languages_other')}
          </summary>
          <div className="mt-3 flex flex-col gap-3">{other.map(one)}</div>
        </details>
      )}
    </div>
  );
}

/** Countries to highlight: a filter over the names and a list of checkboxes, selected first. */
function CountryPicker({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (codes: string[]) => void;
  error?: string;
}) {
  const { t, language } = useI18n();
  const [names, setNames] = useState<Record<string, string> | null>(null);
  const [query, setQuery] = useState('');
  const searchId = useId();
  const groupId = useId();

  useEffect(() => {
    let current = true;
    void loadCountryNames(language).then((n) => current && setNames(n));
    return () => {
      current = false;
    };
  }, [language]);

  const collator = useMemo(() => new Intl.Collator(language, { sensitivity: 'base' }), [language]);
  const rows = useMemo(() => {
    const all = new Set([...Object.keys(names ?? {}), ...value]);
    const q = query.trim().toLocaleLowerCase(language);
    return [...all]
      .map((code) => ({ code, name: names?.[code] ?? code }))
      .filter(
        (r) =>
          !q || r.code.toLowerCase().includes(q) || r.name.toLocaleLowerCase(language).includes(q),
      )
      .sort(
        (a, b) =>
          Number(value.includes(b.code)) - Number(value.includes(a.code)) ||
          collator.compare(a.name, b.name),
      );
  }, [names, value, query, language, collator]);

  return (
    <fieldset
      className="flex flex-col gap-1"
      aria-describedby={error ? `${groupId}-error` : undefined}>
      <legend className="mb-1 text-body">{t('project_countries_highlight')}</legend>
      <div className="flex items-center gap-2">
        <Input
          id={searchId}
          type="search"
          aria-label={t('app_countries_search')}
          placeholder={t('app_countries_search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="shrink-0 text-small text-muted-foreground" aria-live="polite">
          {t('app_countries_selected', { count: value.length })}
        </span>
      </div>
      <div
        role="group"
        aria-label={t('project_countries_highlight')}
        tabIndex={-1}
        className="max-h-48 overflow-y-auto rounded-[5px] border border-input p-2"
        aria-invalid={error ? true : undefined}>
        {rows.map((r) => (
          <CheckRow
            key={r.code}
            label={`${r.name} (${r.code})`}
            checked={value.includes(r.code)}
            onChange={(on) => onChange(on ? [...value, r.code] : value.filter((c) => c !== r.code))}
          />
        ))}
      </div>
      <FieldError id={`${groupId}-error`} message={error} />
    </fieldset>
  );
}
