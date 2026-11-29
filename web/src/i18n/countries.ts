// SPDX-License-Identifier: GPL-3.0-or-later
// Country names by ISO 3166 alpha-3 code, per language (the legacy
// dictionary `dict_countries.json`, imported with scripts/i18n-import.mts).
// Each language is its own chunk; missing names fall back to English.
const bundles = import.meta.glob<Record<string, string>>('./countries/names-*.json', {
  import: 'default',
});

async function bundle(lang: string): Promise<Record<string, string>> {
  const load = bundles[`./countries/names-${lang}.json`];
  return load ? load() : {};
}

/** Names of every known country in `lang`, English where a name is missing. */
export async function loadCountryNames(lang: string): Promise<Record<string, string>> {
  const [en, local] = await Promise.all([
    bundle('en'),
    lang === 'en' ? Promise.resolve({}) : bundle(lang),
  ]);
  return { ...en, ...local };
}
