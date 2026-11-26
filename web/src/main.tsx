// SPDX-License-Identifier: GPL-3.0-or-later
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { I18nProvider } from './i18n/I18nProvider';
// Self-hosted UI fonts (board 02): one weight; unicode-range faces, so the
// browser downloads only the scripts a page shows.
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-armenian/400.css';
import '@fontsource/noto-sans-bengali/400.css';
import '@fontsource/noto-sans-sc/400.css';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root element');

createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
