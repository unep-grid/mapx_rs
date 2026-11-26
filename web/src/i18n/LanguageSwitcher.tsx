// SPDX-License-Identifier: GPL-3.0-or-later
import { useId } from 'react';

import { useI18n } from './context';
import { LANGUAGES, LANGUAGE_NAMES, isLanguage, isRtl } from './languages';

export function LanguageSwitcher() {
  const { requestedLanguage, setLanguage, t } = useI18n();
  const id = useId();
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={id}>{t('btn_language')}</label>
      <select
        id={id}
        className="rounded-md border bg-background px-2 py-1"
        value={requestedLanguage}
        onChange={(e) => {
          if (isLanguage(e.target.value)) void setLanguage(e.target.value);
        }}
      >
        {LANGUAGES.map((lang) => (
          <option key={lang} value={lang} lang={lang} dir={isRtl(lang) ? 'rtl' : 'ltr'}>
            {LANGUAGE_NAMES[lang]}
          </option>
        ))}
      </select>
    </div>
  );
}
