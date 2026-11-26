// SPDX-License-Identifier: GPL-3.0-or-later
import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** The MapX type scale (index.css, board 02): font sizes, not colours, for the merge. */
export const TEXT_SIZES = ['title', 'body', 'control', 'small', 'attribution', 'meta'] as const;

const twMerge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: [...TEXT_SIZES] }] } },
});

/** Merge class names, resolving Tailwind conflicts (last wins). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
