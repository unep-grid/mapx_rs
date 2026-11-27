// SPDX-License-Identifier: GPL-3.0-or-later
// Form grammar shared by dialogs (mx_base.css): native selects and text
// areas styled as the MapX field, round buttons of dialog footers and tools.
import { focusRing } from './focus';
import { cn } from './utils';

/** A native select or a text area: 1 px border, radius 5. */
export const fieldClass = cn(
  'w-full rounded-[5px] border border-input bg-background px-2 text-body text-foreground aria-invalid:border-destructive',
  focusRing,
);

/** A select of the field height. */
export const selectFieldClass = cn(fieldClass, 'h-9');

/** Round button (dialog footers, search tools). */
export const roundButtonClass = cn(
  'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-input bg-background px-3 text-body text-foreground hover:bg-surface-contrast disabled:pointer-events-none disabled:opacity-50',
  focusRing,
);
