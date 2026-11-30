// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/catalog/entry';

import { FacetGroup, FacetOption } from './facets';

function FacetsExample() {
  // #region facets
  const [on, setOn] = useState<string[]>(['vt']);
  const toggle = (id: string) =>
    setOn((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <FacetGroup legend="Types">
      <FacetOption
        label="Vector"
        count={3}
        checked={on.includes('vt')}
        onToggle={() => toggle('vt')}
      />
      <FacetOption
        label="Custom code"
        count={1}
        checked={on.includes('cc')}
        onToggle={() => toggle('cc')}
      />
      <FacetOption
        label="Raster"
        count={0}
        checked={on.includes('rt')}
        onToggle={() => toggle('rt')}
      />
    </FacetGroup>
  );
  // #endregion
}

export default defineEntry({
  id: 'facets',
  name: 'Facets',
  group: 'Forms',
  status: 'stable',
  file: 'components/facets.tsx',
  board: '04 (advanced filter)',
  purpose: 'Filters with their counts: checkboxes in labelled groups, two columns.',
  use: ['The views advanced filter, the catalog search filters.'],
  dontUse: ['Form options: CheckRow or CheckList.'],
  a11y: ['A fieldset per group with its legend; each option a labelled checkbox with its count.'],
  tokens: ['border (legend rule)', 'muted-foreground (legend, count)'],
  decision: { choice: 'One facet look for every filter.', why: 'Board 04 advanced filter.' },
  exports: ['FacetGroup', 'FacetOption'],
  examples: [{ id: 'facets', title: 'Types, with counts', render: () => <FacetsExample /> }],
});
