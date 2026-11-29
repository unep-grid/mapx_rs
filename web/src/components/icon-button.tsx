// SPDX-License-Identifier: GPL-3.0-or-later
import type * as React from 'react';

import { Button, type ButtonProps } from './ui/button';

const sizes = { sm: 'icon-sm', default: 'icon', lg: 'icon-lg' } as const;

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

/** Square button showing only an icon; its name comes from `aria-label`. */
export function IconButton({ size = 'default', variant = 'ghost', ...props }: IconButtonProps) {
  return (
    <Button data-slot="icon-button" type="button" size={sizes[size]} variant={variant} {...props} />
  );
}
