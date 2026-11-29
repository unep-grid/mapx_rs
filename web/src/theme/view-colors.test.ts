// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { VIEW_COLORS } from './view-colors';

const css = readFileSync(path.join(import.meta.dirname, '../index.css'), 'utf8');

describe('view colours', () => {
  it.each(Object.entries(VIEW_COLORS))(
    '--mx_ui_view_%s in index.css equals the map value',
    (key, value) => {
      expect(css).toContain(`--mx_ui_view_${key}: ${value};`);
    },
  );
});
