// SPDX-License-Identifier: GPL-3.0-or-later
import type * as React from 'react';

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
 * Icon button (`round` 32 px default, or `square` 24 px for dense table cells):
 * the single grammar for window title bars, dialog close buttons, toolbars, and
 * compact cell actions. Its accessible name comes from `aria-label`; toggles
 * expose `aria-pressed`.
 */
export function IconButton({
  size = 'default',
  shape = 'round',
  variant = 'default',
  className,
  ...props
}: IconButtonProps) {
  return (
    <Button
      data-slot="icon-button"
      data-shape={shape}
      type="button"
      size={sizes[size]}
      variant={variant}
      className={cn(
        shape === 'square' ? 'size-6 rounded-sm p-0 [&_svg]:size-3.5' : 'rounded-full',
        'aria-pressed:border-ring aria-pressed:bg-accent',
        className,
      )}
      {...props}
    />
  );
}
