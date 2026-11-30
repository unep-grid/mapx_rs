// SPDX-License-Identifier: GPL-3.0-or-later
import { Check, ChevronRight, Circle, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { defineEntry } from '@/catalog/entry';
import { sid, Specimen } from '@/catalog/parts';
import { cn } from '@/lib/utils';

import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  menuContentClass,
  menuItemClass,
} from '../ui/dropdown-menu';

const indicatorItem = cn(menuItemClass, 'ps-8');
const indicator = 'pointer-events-none absolute start-2 flex size-3.5 items-center justify-center';

function MenuExample() {
  // #region live
  const [legend, setLegend] = useState(true);
  const [unit, setUnit] = useState('km');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" {...sid('menu/trigger')}>
          Open menu
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>View</DropdownMenuLabel>
        <DropdownMenuItem>
          Zoom to layer
          <DropdownMenuShortcut>Z</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled>Export</DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={legend} onCheckedChange={setLegend}>
          Legend
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={unit} onValueChange={setUnit}>
          <DropdownMenuRadioItem value="km">Kilometres</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="mi">Miles</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem>Duplicate</DropdownMenuItem>
            <DropdownMenuItem>Rename</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem variant="destructive">
          <Trash2 aria-hidden="true" />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  // #endregion
}

export default defineEntry({
  id: 'dropdown-menu',
  name: 'Dropdown menu',
  group: 'Overlays',
  status: 'stable',
  file: 'components/ui/dropdown-menu.tsx',
  purpose: 'A list of actions or options behind a button.',
  use: [
    'More actions of an item, list options (sort, state), a checkbox or radio choice in a toolbar.',
  ],
  dontUse: [
    'Picking a value in a form: SelectField or Chip picker.',
    'Primary actions: show them as buttons.',
  ],
  a11y: ['Radix menu: role menu, arrow keys, typeahead, Escape closes, submenus with arrow right.'],
  tokens: ['popover', 'accent (highlighted)', 'destructive'],
  decision: {
    choice: 'One menu look; destructive items in the danger colour, last.',
    why: 'Board 04 grammar; dangerous actions apart.',
  },
  exports: [
    'DropdownMenu',
    'DropdownMenuPortal',
    'DropdownMenuTrigger',
    'menuContentClass',
    'DropdownMenuContent',
    'DropdownMenuGroup',
    'menuItemClass',
    'DropdownMenuItem',
    'DropdownMenuCheckboxItem',
    'DropdownMenuRadioGroup',
    'DropdownMenuRadioItem',
    'DropdownMenuLabel',
    'DropdownMenuSeparator',
    'DropdownMenuShortcut',
    'DropdownMenuSub',
    'DropdownMenuSubTrigger',
    'DropdownMenuSubContent',
  ],
  examples: [
    { id: 'live', title: 'Open on demand', render: () => <MenuExample /> },
    {
      id: 'static',
      title: 'Open (static preview): every item kind and state',
      render: () => (
        // #region static
        <Specimen>
          <div className={cn(menuContentClass, 'w-56')}>
            <div className="px-2 py-1.5 text-small" {...sid('menu/open/label')}>
              View
            </div>
            <div className={menuItemClass} {...sid('menu/open/item')}>
              Zoom to layer
            </div>
            <div className={menuItemClass} data-highlighted="" {...sid('menu/open/highlighted')}>
              Rename
            </div>
            <div className={menuItemClass} data-disabled="" {...sid('menu/open/disabled')}>
              Export
            </div>
            <div className={menuItemClass} {...sid('menu/open/shortcut')}>
              Search
              <span className="ms-auto text-meta tracking-widest text-muted-foreground">S</span>
            </div>
            <div className={indicatorItem} {...sid('menu/open/checkbox-checked')}>
              <span className={indicator}>
                <Check className="size-4" />
              </span>
              Legend
            </div>
            <div className={indicatorItem} {...sid('menu/open/radio-selected')}>
              <span className={indicator}>
                <Circle className="size-2 fill-current" />
              </span>
              Kilometres
            </div>
            <div className={menuItemClass} {...sid('menu/open/sub-trigger')}>
              More
              <ChevronRight className="ms-auto size-4 rtl:rotate-180" />
            </div>
            <div className="-mx-1 my-1 h-px bg-border" {...sid('menu/open/separator')} />
            <div
              className={menuItemClass}
              data-variant="destructive"
              {...sid('menu/open/destructive')}>
              <Trash2 />
              Remove
            </div>
          </div>
        </Specimen>
        // #endregion
      ),
    },
  ],
});
