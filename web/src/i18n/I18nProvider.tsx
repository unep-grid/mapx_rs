// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { loadBundle as defaultLoadBundle } from './bundles';
import { I18nContext, type I18n } from './context';
import {
  DEFAULT_LANGUAGE,
  isRtl,
  readStoredLanguage,
  resolveLanguage,
  storeLanguage,
  type Language,
} from './languages';
import { translate, type Messages } from './translate';

interface Props {
  children: ReactNode;
  /** Bundle source; a later API-backed source can return the same shape. */
  loadBundle?: (lang: Language) => Promise<Messages>;
  /** Shown while the first non-English bundle loads. */
  fallback?: ReactNode;
}

interface Active {
  language: Language;
  messages: Messages;
}

const ENGLISH: Active = { language: DEFAULT_LANGUAGE, messages: {} };

function initialLanguage(): Language {
  const browser = typeof navigator === 'undefined' ? [] : navigator.languages;
  return resolveLanguage([readStoredLanguage(), ...browser]);
}

export function I18nProvider({ children, loadBundle = defaultLoadBundle, fallback = null }: Props) {
  const [wanted] = useState(initialLanguage);
  const [active, setActive] = useState<Active | null>(() =>
    wanted === DEFAULT_LANGUAGE ? ENGLISH : null,
  );
  /** Choice whose bundle is still loading, if any. */
  const [pending, setPending] = useState<Language | null>(null);
  /** Successful loads only, so a failed chunk is retried on the next choice. */
  const cache = useRef(new Map<Language, Messages>());
  const request = useRef(0);

  const switchTo = useCallback(
    async (lang: Language, persist: boolean) => {
      // The latest request wins: an older one that resolves later is ignored.
      const id = ++request.current;
      let messages = lang === DEFAULT_LANGUAGE ? {} : cache.current.get(lang);
      if (!messages) {
        setPending(lang);
        try {
          messages = await loadBundle(lang);
          cache.current.set(lang, messages);
        } catch {
          // Keep the current language (English on first load); not persisted.
          if (id === request.current) {
            setPending(null);
            setActive((a) => a ?? ENGLISH);
          }
          return;
        }
      }
      if (id !== request.current) return;
      setPending(null);
      setActive({ language: lang, messages });
      if (persist) storeLanguage(lang);
    },
    [loadBundle],
  );

  useEffect(() => {
    if (wanted !== DEFAULT_LANGUAGE) void switchTo(wanted, false);
  }, [wanted, switchTo]);

  const language = active?.language ?? DEFAULT_LANGUAGE;
  useEffect(() => {
    const html = document.documentElement;
    html.lang = language;
    html.dir = isRtl(language) ? 'rtl' : 'ltr';
  }, [language]);

  const value = useMemo<I18n>(() => {
    const messages = active?.messages ?? {};
    return {
      language,
      requestedLanguage: pending ?? language,
      setLanguage: (lang) => switchTo(lang, true),
      t: (key, params) => translate(key, messages, params),
    };
  }, [active, language, pending, switchTo]);

  if (!active) return fallback;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
