// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Floating window (legacy mx-window; board 04 modal grammar): a card over
 * the map, not modal, that the user moves by its title bar and resizes by
 * its corner grip, kept inside the viewport. Title bar centred, scrolling
 * body, footer actions on the left. For tables, metadata and other large
 * readings that sit beside the map.
 *
 * Keyboard and single pointer (WCAG 2.1.1, 2.5.7): the title bar and the
 * grip are buttons that move or resize with the arrow keys (Shift: 50 px);
 * "Maximize" toggles the full map area; Escape closes; focus goes into the
 * window on open and back to the opener on close.
 */
import { Maximize2, Minimize2, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type * as React from 'react';

import { useI18n } from '@/i18n/context';
import { cardClass } from '@/lib/surface';
import { clampRect, type WindowRect } from '@/lib/window-rect';
import { cn } from '@/lib/utils';

export interface FloatingWindowProps {
  /** Title, centred in the title bar; also the window's name. */
  title: React.ReactNode;
  /** Extra text after the title (a count): not part of the name. */
  aside?: React.ReactNode;
  onClose: () => void;
  /** Starting place and size (viewport px); kept inside the viewport. */
  initial: WindowRect;
  minWidth?: number;
  minHeight?: number;
  /** Footer actions (buttons), on the left as legacy. */
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  'data-slot'?: string;
}

const MARGIN = 15;
const STEP = 10;
const BIG_STEP = 50;

const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });

export function FloatingWindow({
  title,
  aside,
  onClose,
  initial,
  minWidth = 320,
  minHeight = 200,
  footer,
  children,
  className,
  'data-slot': slot = 'floating-window',
}: FloatingWindowProps) {
  const { t } = useI18n();
  const id = useId();
  const titleId = `${id}-title`;
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [rect, setRect] = useState<WindowRect>(() => {
    const { vw, vh } = viewport();
    return clampRect(initial, vw, vh, minWidth, minHeight);
  });
  /** The size before "Maximize", to restore. */
  const [restore, setRestore] = useState<WindowRect | null>(null);
  const drag = useRef<{ kind: 'move' | 'resize'; x: number; y: number; start: WindowRect } | null>(null);

  const fit = (r: WindowRect) => {
    const { vw, vh } = viewport();
    return clampRect(r, vw, vh, minWidth, minHeight);
  };

  // Focus into the window on open, back to the opener on close.
  useLayoutEffect(() => {
    opener.current = document.activeElement;
    ref.current?.focus();
    return () => {
      const el = opener.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
    };
  }, []);

  // The viewport shrinks: the window follows.
  useEffect(() => {
    const onResize = () => setRect((r) => fit(r));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fit` reads the viewport only.
  }, [minWidth, minHeight]);

  const begin = (kind: 'move' | 'resize', e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, start: rect };
    setRestore(null);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    setRect(fit(d.kind === 'move' ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy } : { ...d.start, width: d.start.width + dx, height: d.start.height + dy }));
  };
  const end = () => {
    drag.current = null;
  };
  const nudge = (kind: 'move' | 'resize', e: React.KeyboardEvent) => {
    const step = e.shiftKey ? BIG_STEP : STEP;
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    setRestore(null);
    setRect((r) => fit(kind === 'move' ? { ...r, x: r.x + d[0], y: r.y + d[1] } : { ...r, width: r.width + d[0], height: r.height + d[1] }));
  };
  const toggleMax = () => {
    if (restore) {
      setRect(fit(restore));
      setRestore(null);
      return;
    }
    const { vw, vh } = viewport();
    setRestore(rect);
    setRect(fit({ x: MARGIN, y: MARGIN, width: vw, height: vh }));
  };

  const iconButton =
    'inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-faded text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-slot={slot}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation();
          onClose();
        }
      }}
      className={cn(cardClass, 'pointer-events-auto fixed z-30 outline-hidden', className)}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    >
      {/* The content, clipped to the rounded card (clip-path: Chromium can
          paint a long composited scroller past overflow: hidden); the shadow
          stays on the outer box. */}
      <div className="flex h-full flex-col overflow-hidden rounded-lg [clip-path:inset(0_round_10px)]">
      <div className="relative flex min-h-10 items-center gap-2 border-b border-input px-2">
        {/* The title bar moves the window: a button, for the keyboard too. */}
        <button
          type="button"
          aria-label={t('app_window_move')}
          title={t('app_window_move')}
          onPointerDown={(e) => begin('move', e)}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={(e) => nudge('move', e)}
          className="absolute inset-0 cursor-move touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        />
        <h2 id={titleId} className="pointer-events-none relative m-0 min-w-0 flex-1 truncate text-center text-body">
          {title}
        </h2>
        {aside && <span className="pointer-events-none relative text-small text-muted-foreground tabular-nums">{aside}</span>}
        <button type="button" onClick={toggleMax} aria-pressed={restore !== null} className={cn(iconButton, 'relative')}>
          {restore ? <Minimize2 aria-hidden="true" className="size-3.5" /> : <Maximize2 aria-hidden="true" className="size-3.5" />}
          <span className="sr-only">{t('app_window_maximize')}</span>
        </button>
        <button type="button" onClick={onClose} className={cn(iconButton, 'relative')}>
          <X aria-hidden="true" className="size-3.5" />
          <span className="sr-only">{t('btn_close')}</span>
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <div className="relative flex min-h-10 items-center gap-2 border-t border-input px-2 py-1.5 pe-8">
        {footer}
        {/* The grip resizes the window: a button, for the keyboard too. */}
        <button
          type="button"
          aria-label={t('app_window_resize')}
          title={t('app_window_resize')}
          onPointerDown={(e) => begin('resize', e)}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={(e) => nudge('resize', e)}
          data-slot="window-grip"
          className="absolute end-0 bottom-0 size-6 cursor-nwse-resize touch-none rounded-ee-lg text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring rtl:cursor-nesw-resize"
        >
          <svg aria-hidden="true" viewBox="0 0 12 12" className="absolute end-1 bottom-1 size-3 rtl:-scale-x-100">
            <path d="M11 4 4 11M11 8 8 11" stroke="currentColor" strokeWidth="1.2" fill="none" />
          </svg>
        </button>
      </div>
      </div>
    </div>
  );
}
