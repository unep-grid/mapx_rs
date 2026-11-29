// SPDX-License-Identifier: GPL-3.0-or-later
import { Languages } from 'lucide-react';
import { useId } from 'react';

import { focusRing } from '@/lib/focus';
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
  // The select is the whole button (hover, hit area); the icon is drawn over
  // it. No chevron, like the MapX language button.
  return (
    <div className="relative inline-flex items-center justify-self-center">
      <Languages aria-hidden="true" className="pointer-events-none absolute start-[7.5px] size-4" />
      <label htmlFor={id} className="sr-only">
        {t('btn_language')}
      </label>
      <select
        id={id}
        className={cn(
          'min-h-6 cursor-pointer appearance-none rounded-sm border-0 bg-transparent text-foreground',
          focusRing,
          className,
          'ps-8',
        )}
        value={requestedLanguage}
        onChange={(e) => {
          if (isLanguage(e.target.value)) void setLanguage(e.target.value);
        }}>
        {LANGUAGES.map((lang) => (
          <option key={lang} value={lang} lang={lang} dir={isRtl(lang) ? 'rtl' : 'ltr'}>
            {LANGUAGE_NAMES[lang]}
          </option>
        ))}
      </select>
    </div>
  );
}
