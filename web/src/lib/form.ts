// SPDX-License-Identifier: GPL-3.0-or-later
// Form grammar shared by dialogs: text areas styled as the MapX field.
import { focusRing } from './focus';
import { cn } from './utils';

/** A text area: 1 px border, radius 5. */
export const fieldClass = cn(
  'w-full rounded-[5px] border border-border bg-background px-2 text-body text-foreground aria-invalid:border-destructive',
  focusRing,
);
