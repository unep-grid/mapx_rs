// SPDX-License-Identifier: GPL-3.0-or-later
import { Languages } from 'lucide-react';
import { useId } from 'react';

import { cn } from '@/lib/utils';

import { useI18n } from './context';
import { LANGUAGES, LANGUAGE_NAMES, isLanguage, isRtl } from './languages';

/**
 * Interface language (board 05: Login and language row). Switching also
 * switches the map labels (docs/map.md). A native select: every platform
 * gives it a keyboard and screen reader behaviour users already know.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { requestedLanguage, setLanguage, t } = useI18n();
  const id = useId();
  return (
    <div className={cn('relative inline-flex items-center gap-1.5 text-control', className)}>
      <Languages aria-hidden="true" className="size-4 shrink-0" />
      <label htmlFor={id} className="sr-only">
        {t('btn_language')}
      </label>
      <select
        id={id}
        // No chevron, like the MapX language button.
        className="cursor-pointer appearance-none rounded-sm border-0 bg-transparent text-[length:inherit] text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
