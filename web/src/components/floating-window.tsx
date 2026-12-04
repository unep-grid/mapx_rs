// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Floating window (legacy mx-window; board 04 modal grammar): a card over
 * the map, not modal, that the user moves by its title bar and resizes by
 * its corner grip, kept inside the viewport; or laid out: the left or the
 * right half of the screen, or the whole of it (pressed again: back to its
 * place). Title bar with the title on the left and the layout buttons on
 * the right; a padded scrolling body (`WindowBody`); footer actions on the
 * left. The one grammar of every editor and large reading of MapX.
 *
 * Keyboard and single pointer (WCAG 2.1.1, 2.5.7): the title bar and the
 * grip are buttons that move or resize with the arrow keys (Shift: 50 px);
 * a click on either (without dragging) shows four step buttons doing the
 * same; the layout buttons are toggles (aria-pressed); Escape closes; focus goes into the
 * window on open and back to the opener on close.
 */
import { Maximize2, Minimize2, PanelLeft, PanelRight, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type * as React from 'react';

import { useI18n } from '@/i18n/context';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { clampRect, type WindowRect } from '@/lib/window-rect';

import { IconButton } from './icon-button';
import { useWindowLayer } from './window-stack';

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
  /** Changed by the opener when the same item is opened again: the window comes to the front, focused. */
  focusRequest?: number;
}

const MARGIN = 15;
const STEP = 10;
const BIG_STEP = 50;

const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight });

/** Free (moved and sized by hand), or laid out on the screen. */
export type WindowLayout = 'free' | 'left' | 'right' | 'max';
type Layout = WindowLayout;

/**
 * The layout tools of a window title bar: left half, right half, maximize
 * (the expand / compact toggle). Each is a toggle (aria-pressed); pressed
 * again, the window goes back to its place.
 */
export function WindowLayoutButtons({
  layout,
  onToggle,
}: {
  layout: WindowLayout;
  onToggle: (layout: Exclude<WindowLayout, 'free'>) => void;
}) {
  const { t } = useI18n();
  const layouts = [
    ['left', PanelLeft, 'app_window_left_half'],
    ['right', PanelRight, 'app_window_right_half'],
    ['max', layout === 'max' ? Minimize2 : Maximize2, 'app_window_maximize'],
  ] as const;
  return (
    <>
      {layouts.map(([key, Icon, label]) => (
        <IconButton
          key={key}
          aria-label={t(label)}
          title={t(label)}
          onClick={() => onToggle(key)}
          aria-pressed={layout === key}
          data-slot="window-layout-button"
          className="relative">
          <Icon aria-hidden="true" className="size-4" />
        </IconButton>
      ))}
    </>
  );
}

/** The place of a laid-out window: halves side by side, a margin between. */
function placed(layout: Exclude<Layout, 'free'>, vw: number, vh: number): WindowRect {
  const height = vh - 2 * MARGIN;
  if (layout === 'max') return { x: MARGIN, y: MARGIN, width: vw - 2 * MARGIN, height };
  const width = (vw - 3 * MARGIN) / 2;
  return { x: layout === 'left' ? MARGIN : 2 * MARGIN + width, y: MARGIN, width, height };
}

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
  focusRequest,
}: FloatingWindowProps) {
  const { t } = useI18n();
  const id = useId();
  const layer = useWindowLayer(id);
  const titleId = `${id}-title`;
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [rect, setRect] = useState<WindowRect>(() => {
    const { vw, vh } = viewport();
    const at = { ...initial, x: initial.x + layer.offset, y: initial.y + layer.offset };
    return clampRect(at, vw, vh, minWidth, minHeight);
  });
  const [layout, setLayout] = useState<Layout>('free');
  /** The place before the window was laid out, to go back to. */
  const restore = useRef<WindowRect | null>(null);
  /** Moved or sized by hand: free again, from where it is. */
  const free = () => {
    restore.current = null;
    setLayout('free');
  };
  /** The drag in progress: one pointer only, the one that started it. */
  const drag = useRef<{
    kind: 'move' | 'resize';
    pointer: number;
    x: number;
    y: number;
    start: WindowRect;
    moved: boolean;
  } | null>(null);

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

  // Opened again: to the front, focused (not on mount: the effect above focuses).
  const requests = useRef(focusRequest);
  useEffect(() => {
    if (focusRequest === requests.current) return;
    requests.current = focusRequest;
    layer.raise();
    ref.current?.focus();
  }, [focusRequest, layer]);

  /** A laid-out place, inside the viewport; never wider than its half (no overlap). */
  const lay = (l: Exclude<Layout, 'free'>) => {
    const { vw, vh } = viewport();
    return clampRect(placed(l, vw, vh), vw, vh, 0, 0);
  };

  // The viewport changes: a laid-out window keeps its place, a free one stays
  // inside; a drag in progress ends (its start no longer holds).
  useEffect(() => {
    const onResize = () => {
      drag.current = null;
      setRect((r) => (layout === 'free' ? fit(r) : lay(layout)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fit` and `lay` read the viewport only.
  }, [layout, minWidth, minHeight]);

  /** `base` moved or sized by (dx, dy), inside the viewport. */
  const shifted = (base: WindowRect, kind: 'move' | 'resize', dx: number, dy: number) =>
    fit(
      kind === 'move'
        ? { ...base, x: base.x + dx, y: base.y + dy }
        : { ...base, width: base.width + dx, height: base.height + dy },
    );
  /** Moved or sized by hand: free again, only when it did change. */
  const place = (next: WindowRect) => {
    if (
      next.x === rect.x &&
      next.y === rect.y &&
      next.width === rect.width &&
      next.height === rect.height
    )
      return;
    free();
    setRect(next);
  };

  const begin = (kind: 'move' | 'resize', e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      kind,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: rect,
      moved: false,
    };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    place(shifted(d.start, d.kind, dx, dy));
  };
  const end = (e: React.PointerEvent<HTMLElement>) => {
    if (drag.current?.pointer === e.pointerId) drag.current = null;
  };
  const nudge = (kind: 'move' | 'resize', e: React.KeyboardEvent) => {
    const step = e.shiftKey ? BIG_STEP : STEP;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    place(shifted(rect, kind, d[0], d[1]));
  };
  /** A layout button: on, or off back to the place before any layout. */
  const toggle = (next: Exclude<Layout, 'free'>) => {
    if (layout === next) {
      if (restore.current) setRect(fit(restore.current));
      free();
      return;
    }
    if (layout === 'free') restore.current = rect;
    setLayout(next);
    setRect(lay(next));
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-slot={slot}
      // The window used comes to the front.
      onPointerDownCapture={layer.raise}
      onFocusCapture={layer.raise}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation();
          onClose();
        }
      }}
      className={cn(cardClass, 'pointer-events-auto fixed outline-hidden', className)}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        zIndex: layer.z,
      }}>
      {/* The content, clipped to the rounded card (clip-path: Chromium can
          paint a long composited scroller past overflow: hidden); the shadow
          stays on the outer box. */}
      <div className="flex h-full flex-col overflow-hidden rounded-lg [clip-path:inset(0_round_10px)]">
        <div className="relative flex min-h-13 shrink-0 items-center gap-1.5 border-b border-border ps-4 pe-2.5">
          {/* The title bar moves the window: a button, for the keyboard too. */}
          <button
            type="button"
            aria-label={t('app_window_move')}
            title={t('app_window_move')}
            onPointerDown={(e) => begin('move', e)}
            onPointerMove={onPointerMove}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
            onKeyDown={(e) => nudge('move', e)}
            className="absolute inset-0 cursor-move touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          />
          <h2
            id={titleId}
            className="pointer-events-none relative m-0 min-w-0 flex-1 truncate text-body font-medium">
            {title}
          </h2>
          {aside && (
            <span className="pointer-events-none relative me-2 text-small text-muted-foreground tabular-nums">
              {aside}
            </span>
          )}
          <WindowLayoutButtons layout={layout} onToggle={toggle} />
          <IconButton
            aria-label={t('btn_close')}
            title={t('btn_close')}
            onClick={onClose}
            className="relative ms-1.5">
            <X aria-hidden="true" className="size-4" />
          </IconButton>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        <div className="relative flex min-h-13 shrink-0 items-center gap-2 border-t border-border px-4 py-2 pe-9">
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
            onLostPointerCapture={end}
            onKeyDown={(e) => nudge('resize', e)}
            data-slot="window-grip"
            className="absolute end-0 bottom-0 size-6 cursor-nwse-resize touch-none rounded-ee-lg text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring rtl:cursor-nesw-resize">
            <svg
              aria-hidden="true"
              viewBox="0 0 12 12"
              className="absolute end-1 bottom-1 size-3 rtl:-scale-x-100">
              <path d="M11 4 4 11M11 8 8 11" stroke="currentColor" strokeWidth="1.2" fill="none" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The body of a window: the one padding of every window, scrolling.
 * `flush`: no padding (tables, code: they fill the window); `fixed`: no
 * scroll (the content scrolls its own parts).
 */
export function WindowBody({
  children,
  className,
  flush = false,
  fixed = false,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { flush?: boolean; fixed?: boolean }) {
  return (
    <div
      data-slot="window-body"
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        !fixed && 'overflow-y-auto',
        !flush && 'px-6 py-5',
        className,
      )}
      {...rest}>
      {children}
    </div>
  );
}
