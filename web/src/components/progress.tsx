// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Progress bar: determinate (0–100) or indeterminate (`value={null}`).
 * Used by uploads, notifications, and any long-running task.
 */
import { cn } from '@/lib/utils';

export interface ProgressProps {
  /** Percentage 0–100, or `null` while progress is indeterminate. */
  value: number | null;
  /** Accessible name describing what is progressing. */
  label: string;
  className?: string;
}

export function Progress({ value, label, className }: ProgressProps) {
  const known = value !== null;
  const clamped = known ? Math.max(0, Math.min(100, value)) : 0;
  return (
    <div
      data-slot="progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(known ? { 'aria-valuenow': Math.round(clamped) } : {})}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div
        data-slot="progress-indicator"
        className={cn(
          'h-full rounded-full bg-primary',
          known ? 'transition-[width]' : 'w-1/3 animate-pulse motion-reduce:animate-none',
        )}
        style={known ? { width: `${clamped}%` } : undefined}
      />
    </div>
  );
}
