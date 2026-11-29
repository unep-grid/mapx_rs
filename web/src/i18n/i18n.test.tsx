// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';

import { bundleLoaders } from './bundles';
import { useI18n } from './context';
import { I18nProvider } from './I18nProvider';
import { LANGUAGES, STORAGE_KEY, isRtl, resolveLanguage, type Language } from './languages';
import { LanguageSwitcher } from './LanguageSwitcher';
import { en, translate, type Messages } from './translate';

const fr: Messages = { btn_language: 'Langue', brand: 'MapX' };
const ar: Messages = { btn_language: 'اللغة' };

/** Loader spy: resolves synthetic bundles, records each requested language. */
function fakeLoader() {
  const calls: Language[] = [];
  const load = async (lang: Language): Promise<Messages> => {
    calls.push(lang);
    return lang === 'ar' ? ar : lang === 'fr' ? fr : {};
  };
  return { calls, load };
}

function Probe() {
  const { t, language } = useI18n();
  return (
    <p data-testid="probe" data-lang={language}>
      {t('btn_language')} / {t('app_get_started')}
    </p>
  );
}

function renderApp(load: (lang: Language) => Promise<Messages>) {
  return render(
    <I18nProvider loadBundle={load}>
      <LanguageSwitcher />
      <Probe />
    </I18nProvider>,
  );
}

async function choose(lang: Language) {
  await act(async () => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value: lang } });
  });
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
});

describe('typed keys', () => {
  it('rejects unknown keys at typecheck time', () => {
    // @ts-expect-error: 'not_a_key' is not a key of the English bundle.
    expect(translate('not_a_key', {})).toBe('not_a_key');
    expect(translate('brand', {})).toBe('MapX');
  });

  it('keeps every bundle a subset of English with the same placeholders', () => {
    const files = import.meta.glob<Record<string, unknown>>('./locales/*.json', {
      eager: true,
      import: 'default',
    });
    const placeholders = (s: string) =>
      [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
    const names = Object.keys(files).map((f) => f.replace(/^.*\/(\w+)\.json$/, '$1'));
    expect(names.sort()).toEqual([...LANGUAGES].sort());
    for (const [file, bundle] of Object.entries(files)) {
      for (const [key, text] of Object.entries(bundle)) {
        expect(Object.keys(en), `${file}: ${key}`).toContain(key);
        expect(typeof text === 'string' && text.trim() !== '', `${file}: ${key}`).toBe(true);
        expect(text, `${file}: ${key} keeps a legacy printf token`).not.toMatch(/%(?:\d+\$)?[a-z]/);
        expect(placeholders(text as string), `${file}: ${key}`).toEqual(
          placeholders(en[key as keyof typeof en]),
        );
      }
    }
  });
});

describe('fallback chain', () => {
  it('falls back key by key to English and interpolates', () => {
    expect(translate('btn_language', fr)).toBe('Langue');
    expect(translate('app_get_started', fr)).toBe(en.app_get_started);
    expect(translate('brand', {}, { x: 1 })).toBe('MapX');
    expect(translate('brand', { brand: 'Hi {{name}} {{ n }}' }, { name: 'Ana', n: 2 })).toBe(
      'Hi Ana 2',
    );
  });

  it('resolves a language from preferences, ending in English', () => {
    expect(resolveLanguage(['fr-CA'])).toBe('fr');
    expect(resolveLanguage(['xx', 'ZH-hans', 'fr'])).toBe('zh');
    expect(resolveLanguage(['xx', null, undefined])).toBe('en');
    expect(resolveLanguage([])).toBe('en');
  });
});

describe('I18nProvider and LanguageSwitcher', () => {
  it('switches the UI in place, persists the choice and sets html lang', async () => {
    const { calls, load } = fakeLoader();
    renderApp(load);
    expect(screen.getByTestId('probe')).toHaveTextContent('Language / Get started');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');

    await choose('fr');
    expect(screen.getByTestId('probe')).toHaveTextContent('Langue / Get started');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-lang', 'fr');
    expect(document.documentElement).toHaveAttribute('lang', 'fr');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('fr');
    expect(calls).toEqual(['fr']);

    await choose('en');
    expect(screen.getByTestId('probe')).toHaveTextContent('Language / Get started');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en');
    expect(calls).toEqual(['fr']);
  });

  it('renders right-to-left languages with dir=rtl on <html>', async () => {
    const { load } = fakeLoader();
    renderApp(load);
    await choose('ar');
    expect(document.documentElement).toHaveAttribute('lang', 'ar');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(screen.getByTestId('probe')).toHaveTextContent('اللغة / Get started');
    await choose('de');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(['ar', 'fa', 'ps'].every((l) => isRtl(l as Language))).toBe(true);
    expect(isRtl('en')).toBe(false);
  });

  it('starts in the persisted language and loads only that bundle', async () => {
    localStorage.setItem(STORAGE_KEY, 'fr');
    const { calls, load } = fakeLoader();
    await act(async () => {
      renderApp(load);
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('Langue / Get started');
    expect(calls).toEqual(['fr']);
  });

  it('keeps the current language when a bundle fails, and retries on the next choice', async () => {
    let failures = 1;
    const calls: Language[] = [];
    const load = async (lang: Language): Promise<Messages> => {
      calls.push(lang);
      if (failures > 0) {
        failures -= 1;
        throw new Error('chunk failed');
      }
      return ar;
    };
    renderApp(load);
    await choose('ar');
    expect(screen.getByTestId('probe')).toHaveTextContent('Language / Get started');
    expect(screen.getByRole('combobox')).toHaveValue('en');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');

    await choose('ar');
    expect(calls).toEqual(['ar', 'ar']);
    expect(screen.getByTestId('probe')).toHaveTextContent('اللغة / Get started');
    expect(screen.getByRole('combobox')).toHaveValue('ar');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('ar');
    expect(document.documentElement).toHaveAttribute('lang', 'ar');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
  });

  it('falls back to English when the persisted language fails to load', async () => {
    localStorage.setItem(STORAGE_KEY, 'fr');
    const load = async (): Promise<Messages> => {
      throw new Error('offline');
    };
    await act(async () => {
      renderApp(load);
    });
    expect(screen.getByTestId('probe')).toHaveAttribute('data-lang', 'en');
    expect(screen.getByRole('combobox')).toHaveValue('en');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
  });

  it('lets the latest choice win while a bundle is still loading (en, fr, en)', async () => {
    let resolveFr: (m: Messages) => void = () => {};
    const load = (lang: Language): Promise<Messages> =>
      lang === 'fr' ? new Promise((r) => (resolveFr = r)) : Promise.resolve({});
    renderApp(load);
    await choose('fr');
    expect(screen.getByRole('combobox')).toHaveValue('fr');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-lang', 'en');

    await choose('en');
    expect(screen.getByRole('combobox')).toHaveValue('en');
    await act(async () => resolveFr(fr));
    expect(screen.getByTestId('probe')).toHaveTextContent('Language / Get started');
    expect(screen.getByRole('combobox')).toHaveValue('en');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en');
  });

  it('ignores an invalid persisted value', () => {
    localStorage.setItem(STORAGE_KEY, 'klingon');
    const { calls, load } = fakeLoader();
    renderApp(load);
    expect(screen.getByTestId('probe')).toHaveAttribute('data-lang', 'en');
    expect(calls).toEqual([]);
  });
});

describe('bundle loading', () => {
  it('has one lazy loader per non-English language; English is the built-in base', async () => {
    expect(Object.keys(bundleLoaders).sort()).toEqual(LANGUAGES.filter((l) => l !== 'en').sort());
    const messages = await bundleLoaders.fr?.();
    expect(messages?.brand).toBe('MapX');
  });
});
