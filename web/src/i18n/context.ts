// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, useContext } from 'react';

import { DEFAULT_LANGUAGE, type Language } from './languages';
import { translate, type MessageKey, type Params } from './translate';

export interface I18n {
  /** Language of the rendered texts. */
  language: Language;
  /** Latest choice: equals `language` unless its bundle is still loading. */
  requestedLanguage: Language;
  /** Load the bundle if needed, then switch the UI in place and persist. */
  setLanguage: (lang: Language) => Promise<void>;
  t: (key: MessageKey, params?: Params) => string;
}

/** Without a provider: English, and switching is a no-op. */
export const I18nContext = createContext<I18n>({
  language: DEFAULT_LANGUAGE,
  requestedLanguage: DEFAULT_LANGUAGE,
  setLanguage: async () => {},
  t: (key, params) => translate(key, {}, params),
});

export const useI18n = (): I18n => useContext(I18nContext);
