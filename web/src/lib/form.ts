// SPDX-License-Identifier: GPL-3.0-or-later
// Form grammar shared by dialogs: native selects and text areas styled as the MapX field.
import { focusRing } from './focus';
import { cn } from './utils';

/** A native select or a text area: 1 px border, radius 5. */
export const fieldClass = cn(
  'w-full rounded-[5px] border border-input bg-background px-2 text-body text-foreground aria-invalid:border-destructive',
  focusRing,
);

/** A select of the field height. */
export const selectFieldClass = cn(fieldClass, 'h-9');
