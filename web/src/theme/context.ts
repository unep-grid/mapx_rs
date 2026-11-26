// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext } from 'react';

import type { ThemeController } from './controller';

export const ThemeContext = createContext<ThemeController | null>(null);
