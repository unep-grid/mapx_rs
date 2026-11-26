// SPDX-License-Identifier: GPL-3.0-or-later
// Lazy bundle loaders: each non-English bundle is its own chunk, fetched only
// when that language is chosen. English is built into the app as the base.
import type { Language } from './languages';
import type { Messages } from './translate';

const files = import.meta.glob<Messages>(['./locales/*.json', '!./locales/en.json'], {
  import: 'default',
});

export const bundleLoaders: Partial<Record<Language, () => Promise<Messages>>> = Object.fromEntries(
  Object.entries(files).map(([path, load]) => [path.replace(/^.*\/(\w+)\.json$/, '$1'), load]),
);

export async function loadBundle(lang: Language): Promise<Messages> {
  const load = bundleLoaders[lang];
  return load ? load() : {};
}
