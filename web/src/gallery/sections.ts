// SPDX-License-Identifier: GPL-3.0-or-later

/** Component sections of the gallery, in display order (checked by unit and e2e tests). */
export const GALLERY_SECTIONS = [
  'Button',
  'Icon button',
  'Input',
  'Select',
  'Checkbox',
  'Switch',
  'Slider',
  'Tabs',
  'Badge',
  'Dialog',
  'Popover',
  'Tooltip',
  'Menu',
  'Toast',
  'Panel',
] as const;

export type SectionName = (typeof GALLERY_SECTIONS)[number];
