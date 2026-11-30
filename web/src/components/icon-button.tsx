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
  /** The icon (decorative; lucide icons are aria-hidden). */
  children: React.ReactElement;
};

/**
 * Round icon button (32 px default): the single grammar for window title bars,
 * dialog close buttons, and compact toolbars. Its accessible name comes from
 * `aria-label`; toggles expose `aria-pressed`.
 */
export function IconButton({
  size = 'default',
  variant = 'default',
  className,
  ...props
}: IconButtonProps) {
  return (
    <Button
      data-slot="icon-button"
      type="button"
      size={sizes[size]}
      variant={variant}
      className={cn('rounded-full aria-pressed:border-ring aria-pressed:bg-accent', className)}
      {...props}
    />
  );
}
