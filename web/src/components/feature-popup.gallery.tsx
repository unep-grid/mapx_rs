// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { FeaturePopup } from './feature-popup';

export default defineEntry({
  id: 'feature-popup',
  name: 'Feature popup',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/feature-popup.tsx',
  board: '04, 05',
  purpose:
    'After a map click: one block per active view with the attributes of the features under it.',
  use: ['Map clicks on vector views.'],
  dontUse: ['Browsing all features: the attribute table window.'],
  a11y: ['A named region; empty values read as "[ No value ]".'],
  tokens: ['background', 'muted-foreground (empty)'],
  decision: { choice: 'One block per view, in the view order.', why: 'Board 04 map popup.' },
  exports: ['PopupBlock', 'FeaturePopupProps', 'FeaturePopup'],
  examples: [
    {
      id: 'values',
      title: 'One block per active view',
      render: () => (
        // #region values
        <div {...sid('feature-popup/values')}>
          <FeaturePopup
            label="Feature information"
            noValue="[ No value ]"
            blocks={[
              { id: 'a', title: 'iceland numeric test', attributes: [] },
              {
                id: 'b',
                title: 'bateaux',
                attributes: [
                  ['name', 'Lac Léman'],
                  ['area', '580 km²'],
                ],
              },
              { id: 'c', title: 'two squares', attributes: [] },
            ]}
          />
        </div>
        // #endregion
      ),
    },
  ],
});
