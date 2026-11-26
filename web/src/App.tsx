// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense } from 'react';

import { Toaster } from '@/components/toaster';
import { Shell } from '@/shell/Shell';

import { AppProviders } from './app-providers';
import { routeFor } from './routes';

// Developer page, its own chunk: never loaded by the app itself.
const Gallery = lazy(() => import('./gallery/Gallery').then((m) => ({ default: m.Gallery })));

export function App({ pathname = window.location.pathname }: { pathname?: string }) {
  return (
    <AppProviders>
      {routeFor(pathname) === 'gallery' ? (
        <Suspense fallback={null}>
          <Gallery />
        </Suspense>
      ) : (
        <Shell />
      )}
      <Toaster />
    </AppProviders>
  );
}
