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

function initialLanguage(): Language {
  const browser = typeof navigator === 'undefined' ? [] : navigator.languages;
  return resolveLanguage([readStoredLanguage(), ...browser]);
}

export function I18nProvider({ children, loadBundle = defaultLoadBundle, fallback = null }: Props) {
  const [wanted] = useState(initialLanguage);
  const [active, setActive] = useState<Active | null>(() =>
    wanted === DEFAULT_LANGUAGE ? { language: DEFAULT_LANGUAGE, messages: {} } : null,
  );
  const cache = useRef(new Map<Language, Messages>());
  const request = useRef(0);

  const switchTo = useCallback(
    async (lang: Language, persist: boolean) => {
      const id = ++request.current;
      let messages = lang === DEFAULT_LANGUAGE ? {} : cache.current.get(lang);
      if (!messages) {
        try {
          messages = await loadBundle(lang);
        } catch {
          messages = {};
        }
        cache.current.set(lang, messages);
      }
      if (id !== request.current) return;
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
      setLanguage: (lang) => switchTo(lang, true),
      t: (key, params) => translate(key, messages, params),
    };
  }, [active, language, switchTo]);

  if (!active) return fallback;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
