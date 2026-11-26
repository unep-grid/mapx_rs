// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense } from 'react';

import { Toaster } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ThemeToggle } from '@/theme/ThemeToggle';

import { routeFor } from './routes';

// Developer page, its own chunk: never loaded by the app itself.
const Gallery = lazy(() => import('./gallery/Gallery').then((m) => ({ default: m.Gallery })));

function Home() {
  const { t } = useI18n();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-4">
      <LanguageSwitcher />
      <h1 className="text-2xl font-semibold">{t('brand')}</h1>
      <Button type="button">{t('app_get_started')}</Button>
      <ThemeToggle />
    </main>
  );
}

export function App({ pathname = window.location.pathname }: { pathname?: string }) {
  return (
    <ThemeProvider>
      {routeFor(pathname) === 'gallery' ? (
        <Suspense fallback={null}>
          <Gallery />
        </Suspense>
      ) : (
        <Home />
      )}
      <Toaster />
    </ThemeProvider>
  );
}
