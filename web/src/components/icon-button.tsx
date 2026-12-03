// SPDX-License-Identifier: GPL-3.0-or-later
import type * as React from 'react';
import { createContext, useContext } from 'react';

import { cn } from '@/lib/utils';

import { Button, type ButtonProps } from './ui/button';

const sizes = { sm: 'icon-sm', default: 'icon-sm', lg: 'icon-lg' } as const;

export type IconButtonProps = Omit<
  ButtonProps,
  'size' | 'aria-label' | 'aria-labelledby' | 'children'
> & {
  /** Accessible name: required, since the button shows an icon only. */
  'aria-label': string;
  size?: keyof typeof sizes;
  /** `round` (32 px circle, default) or `square` (24 px compact square for dense table cells). */
  shape?: 'round' | 'square';
  /** The icon (decorative; lucide icons are aria-hidden). */
  children: React.ReactElement;
};

/**
 * Icon buttons drawn without a border (a ControlBar: many buttons, little
 * room). Set by the container, never per button.
 */
export const BareIconButtons = createContext(false);

/**
 * Icon button (`round` 32 px default, or `square` 24 px for dense table cells):
 * the single grammar for window title bars, dialog close buttons, toolbars, and
 * compact cell actions. Its accessible name comes from `aria-label`; toggles
 * expose `aria-pressed`. Inside a ControlBar it has no border: the hover and
 * the pressed state show as a fill, a pressed one also in the ring colour.
 */
export function IconButton({
  size = 'default',
  shape = 'round',
  variant = 'default',
  className,
  ...props
}: IconButtonProps) {
  const bare = useContext(BareIconButtons) && variant === 'default';
  return (
    <Button
      data-slot="icon-button"
      data-shape={shape}
      type="button"
      size={sizes[size]}
      variant={variant}
      className={cn(
        shape === 'square' ? 'size-6 rounded-sm p-0 [&_svg]:size-3.5' : 'rounded-full',
        bare
          ? 'border-transparent bg-transparent aria-pressed:bg-accent aria-pressed:text-ring'
          : 'aria-pressed:border-ring aria-pressed:bg-accent',
        className,
      )}
      {...props}
    />
  );
}
