// SPDX-License-Identifier: GPL-3.0-or-later
// Asked before an editor window closes with changes not saved (legacy kept
// drafts of code; here nothing is lost by a stray Escape or click): keep
// editing (focused first), or close without saving. Shown in the window,
// above its fields; Escape on it keeps editing.
import { useEffect, useId, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';

export function DiscardBar({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const { t } = useI18n();
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={id}
      data-slot="discard-bar"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Not the window's Escape: this one keeps editing.
        e.preventDefault();
        e.stopPropagation();
        onKeep();
      }}
      className="flex flex-wrap items-center gap-2 rounded-[5px] border border-destructive bg-background px-3 py-2">
      <p id={id} className="min-w-0 flex-1 text-small">
        {t('app_unsaved_text')}
      </p>
      <Button ref={keep} variant="secondary" size="sm" onClick={onKeep}>
        {t('app_unsaved_keep')}
      </Button>
      <Button variant="secondary" size="sm" onClick={onDiscard}>
        {t('app_unsaved_discard')}
      </Button>
    </div>
  );
}
