// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense } from 'react';

import { Toaster } from '@/components/toaster';
import { Shell } from '@/shell/Shell';

import { AppProviders } from './app-providers';
import { routeFor } from './routes';

// The MapX UI Catalog, its own chunk: never loaded by the app itself.
const Catalog = lazy(() => import('./catalog/Catalog').then((m) => ({ default: m.Catalog })));

export function App({ pathname = window.location.pathname }: { pathname?: string }) {
  return (
    <AppProviders>
      {routeFor(pathname) === 'catalog' ? (
        <Suspense fallback={null}>
          <Catalog />
        </Suspense>
      ) : (
        <Shell />
      )}
      <Toaster />
    </AppProviders>
  );
}
