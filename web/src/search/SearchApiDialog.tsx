// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbox "Get search API key and configuration" (docs/search.md, legacy
// `search_api_config`): the public search host, its search-only key, the
// index of each language and a request example, for aggregators querying
// the catalog directly.
import { useEffect, useId, useState } from 'react';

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
import { useI18n } from '@/i18n/context';
import { roundButtonClass } from '@/lib/form';
import { notify } from '@/notifications';

export interface SearchConfig {
  url: string;
  key: string;
  /** Index name with `{language}`. */
  index: string;
  languages: string[];
}

export function decodeSearchConfig(body: unknown): SearchConfig | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const languages = Array.isArray(b.languages)
    ? b.languages.filter((l): l is string => typeof l === 'string')
    : [];
  return s(b.url) && s(b.key) && s(b.index)
    ? { url: s(b.url), key: s(b.key), index: s(b.index), languages }
    : null;
}

/** A request an aggregator can run as is: a search of the English index. */
export function requestExample(c: SearchConfig, lang: string): string {
  const index = c.index.replace('{language}', c.languages.includes(lang) ? lang : 'en');
  return `curl -X POST '${c.url}/indexes/${index}/search' \\\n  -H 'Authorization: Bearer ${c.key}' \\\n  -H 'Content-Type: application/json' \\\n  --data '{"q": "water", "limit": 5}'`;
}

export function SearchApiDialog({
  open,
  onOpenChange,
  fetchFn = (...a) => fetch(...a),
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  fetchFn?: typeof fetch;
}) {
  const { t, language } = useI18n();
  const ids = { host: useId(), key: useId(), index: useId(), example: useId() };
  const [config, setConfig] = useState<SearchConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    fetchFn('/api/search/config', { credentials: 'same-origin', signal: abort.signal })
      .then(async (res) => (res.ok ? decodeSearchConfig(await res.json()) : null))
      .then(
        (c) => {
          setConfig(c);
          setFailed(c === null);
        },
        () => !abort.signal.aborted && setFailed(true),
      );
    return () => abort.abort();
  }, [open, fetchFn]);

  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => notify({ title: t('app_copied'), history: false }),
      () => undefined,
    );
  const field = (id: string, label: string, value: string) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small text-muted-foreground">
        {label}
      </label>
      <div className="flex gap-1.5">
        <Input
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 font-mono text-small"
        />
        <button
          type="button"
          className={roundButtonClass}
          onClick={() => copy(value)}
          aria-label={t('app_copy_named', { name: label })}>
          {t('app_copy')}
        </button>
      </div>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader className="text-start">
          <DialogTitle className="text-title">{t('search_show_api_config')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {config ? (
            <>
              <p className="text-body text-muted-foreground">{t('app_search_api_intro')}</p>
              {field(ids.host, t('search_api_host'), config.url)}
              {field(ids.key, t('search_api_key'), config.key)}
              {field(ids.index, t('app_search_api_index'), config.index)}
              <div className="flex flex-col gap-1">
                <span id={ids.example} className="text-small text-muted-foreground">
                  {t('search_api_request_examples')}
                </span>
                <pre
                  aria-labelledby={ids.example}
                  className="overflow-x-auto rounded-sm bg-surface-contrast p-2 text-small"
                  tabIndex={0}>
                  {requestExample(config, language)}
                </pre>
              </div>
            </>
          ) : (
            <p role="status" className="text-body text-muted-foreground">
              {failed ? t('app_search_api_unavailable') : t('search_results_loading')}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose className={roundButtonClass}>{t('btn_close')}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
