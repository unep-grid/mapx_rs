// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Feature popup (boards 04, 05): a card at the bottom right after a map
 * click, one block per active view with its attributes, or "[ No value ]".
 */
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

export interface PopupBlock {
  id: string;
  title: string;
  /** Attribute name → value; empty when the click hit nothing of this view. */
  attributes: readonly (readonly [string, string])[];
}

export interface FeaturePopupProps {
  label: string;
  blocks: readonly PopupBlock[];
  /** Text for a view without a value at the clicked point. */
  noValue: string;
  className?: string;
}

export function FeaturePopup({ label, blocks, noValue, className }: FeaturePopupProps) {
  return (
    <section
      aria-label={label}
      data-slot="feature-popup"
      className={cn(
        cardClass,
        'flex max-h-80 w-80 max-w-full flex-col gap-4 overflow-y-auto p-5',
        className,
      )}>
      {blocks.map((b) => (
        <article key={b.id} className="flex flex-col gap-1">
          <h3 className="text-body text-foreground">{b.title}</h3>
          {b.attributes.length === 0 ? (
            <p className="ps-2 text-small text-muted-foreground">{noValue}</p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 ps-2 text-small">
              {b.attributes.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </article>
      ))}
    </section>
  );
}
