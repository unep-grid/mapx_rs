// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// shadcn/ui-derived files keep their MIT header and provenance line
// (docs/licensing.md); MapX's own components stay outside ui/.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const HEADER = [
  '// SPDX-License-Identifier: MIT',
  '// Adapted from shadcn/ui (https://ui.shadcn.com), Copyright (c) 2023 shadcn; see web/public/THIRD_PARTY_NOTICES.md.',
];

const uiDir = path.join(import.meta.dirname, 'ui');
const files = readdirSync(uiDir).filter((f) => f.endsWith('.tsx'));

describe('shadcn/ui provenance', () => {
  it('finds the ui components', () => {
    expect(files.length).toBeGreaterThanOrEqual(13);
  });

  it.each(files)('ui/%s starts with the MIT header and provenance line', (file) => {
    const lines = readFileSync(path.join(uiDir, file), 'utf8').split('\n');
    expect(lines.slice(0, 2)).toEqual(HEADER);
  });

  it('keeps tests out of the MIT directory', () => {
    expect(readdirSync(uiDir).filter((f) => /\.test\./.test(f))).toEqual([]);
  });
});
