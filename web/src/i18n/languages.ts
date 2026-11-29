// SPDX-License-Identifier: GPL-3.0-or-later
// Supported interface languages (the legacy MapX set), direction and choice.

export const LANGUAGES = ['en', 'fr', 'es', 'ru', 'zh', 'ar', 'de', 'bn', 'fa', 'ps'] as const;
export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'en';

/** Each language in its own name, for the switcher. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  ru: 'Русский',
  zh: '中文',
  ar: 'العربية',
  de: 'Deutsch',
  bn: 'বাংলা',
  fa: 'فارسی',
  ps: 'پښتو',
};

const RTL: ReadonlySet<Language> = new Set<Language>(['ar', 'fa', 'ps']);

export const isRtl = (lang: Language): boolean => RTL.has(lang);

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);

/**
 * First supported language among preferences (stored choice, then browser
 * languages), matching a full tag ("fr") or its primary subtag ("fr-CA");
 * English when none matches.
 */
export function resolveLanguage(prefs: readonly (string | null | undefined)[]): Language {
  for (const pref of prefs) {
    if (!pref) continue;
    const tag = pref.toLowerCase();
    if (isLanguage(tag)) return tag;
    const primary = tag.split('-')[0];
    if (isLanguage(primary)) return primary;
  }
  return DEFAULT_LANGUAGE;
}

export const STORAGE_KEY = 'mapx.language';

export function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeLanguage(lang: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Storage blocked (private mode, policy): the choice lasts for the session.
  }
}

/** Languages in the order a form shows them: English, the interface language, then the others. */
export function formLanguages(current: string): { main: string[]; other: string[] } {
  const main = current === 'en' ? ['en'] : ['en', current];
  return { main, other: LANGUAGES.filter((l) => !main.includes(l)) };
}
