// SPDX-License-Identifier: GPL-3.0-or-later
// The notification panel (board 05, region 4; legacy `notif_center`): the
// bell handle with its unread count and, open,
// the notes newest first (PAGE at a time, older ones on scroll), attached
// above the handle. It is the one place notes show: a new note or a job's
// end opens it on that note (brought into view, marked "New"), and says it through a live
// region; opened so, it closes again after AUTO_CLOSE_MS when untouched and
// nothing runs. Open, everything listed counts as seen.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { noteIcons, panelIcons } from '@/components/icons';
import { PanelHandle } from '@/components/panel-handle';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';

import type { Center } from './center';
import type { Note, NoteLine, ShownNote } from './types';

/** An opening of its own closes after this long when untouched. */
export const AUTO_CLOSE_MS = 10_000;

const LEVEL_COLOR: Record<Note['level'], string> = {
  info: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-destructive',
};

function NoteIcon({ note }: { note: Pick<Note, 'level' | 'state'> }) {
  const Icon =
    note.state === 'running'
      ? noteIcons.running
      : note.state === 'interrupted'
        ? noteIcons.interrupted
        : noteIcons[note.level];
  return (
    <Icon
      aria-hidden="true"
      className={cn(
        'mt-0.5 size-4 shrink-0',
        note.state === 'running'
          ? 'animate-spin text-primary motion-reduce:animate-none'
          : LEVEL_COLOR[note.level],
      )}
    />
  );
}

function Progress({ value, label }: { value: number | null | undefined; label: string }) {
  if (value === undefined) return null;
  const known = value !== null;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(known ? { 'aria-valuenow': Math.round(value) } : {})}
      className="h-1 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn(
          'h-full rounded-full bg-primary',
          known ? 'transition-[width]' : 'w-1/3 animate-pulse',
        )}
        style={known ? { width: `${Math.max(0, Math.min(100, value))}%` } : undefined}
      />
    </div>
  );
}

function Line({ line, running }: { line: NoteLine; running: boolean }) {
  return (
    <li className="flex flex-col gap-1">
      <span
        className={cn(
          'whitespace-pre-line',
          line.level === 'error' && 'text-destructive',
          line.level === 'warning' && 'text-warning',
        )}>
        {line.text}
      </span>
      {running && <Progress value={line.progress} label={line.text} />}
    </li>
  );
}

function Entry({ note, time, revealed }: { note: ShownNote; time: string; revealed: boolean }) {
  const { t } = useI18n();
  const state = note.state ? t(`app_nc_state_${note.state}`) : null;
  const ref = useRef<HTMLLIElement>(null);
  // Revealed: brought into view (an older job ending below newer notes).
  useEffect(() => {
    if (revealed) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [revealed]);
  return (
    <li
      data-slot="note"
      data-state={note.state}
      data-level={note.level}
      data-revealed={revealed || undefined}
      data-fresh={note.fresh || undefined}
      ref={ref}
      className="flex gap-2 rounded-md p-2 text-small">
      <NoteIcon note={note} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 break-words text-foreground">{note.title}</span>
          {note.fresh && (
            <span
              data-slot="note-new"
              className="shrink-0 rounded-full bg-link-soft px-1.5 text-meta text-link">
              {t('app_nc_new')}
            </span>
          )}
          <time
            className="shrink-0 text-meta text-muted-foreground"
            dateTime={new Date(note.at).toISOString()}>
            {time}
          </time>
        </div>
        {state && <span className="text-meta text-muted-foreground">{state}</span>}
        {/* A job with lines says each one there (its description is the preview's summary of them). */}
        {note.description && note.lines.length === 0 && (
          <p className="whitespace-pre-line break-words text-muted-foreground">
            {note.description}
          </p>
        )}
        {note.state === 'running' && <Progress value={note.progress} label={note.title} />}
        {note.lines.length > 0 && (
          <ul className="flex flex-col gap-1.5 text-muted-foreground">
            {note.lines.map((l) => (
              <Line key={l.key} line={l} running={note.state === 'running'} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export interface NotificationPanelProps {
  center: Center;
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Behind a sheet (narrow screens): it does not open by itself, and nothing counts as seen. */
  covered?: boolean;
}

/**
 * The one way notes are said aloud (errors at once). Mounted outside any
 * inert region: heard even while a sheet covers the panel.
 */
export function NotificationAnnouncer({ center }: { center: Center }) {
  const snap = useSyncExternalStore(center.subscribe, center.getSnapshot, center.getSnapshot);
  const said = snap.announcement;
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" data-slot="notification-status">
        {said && said.level !== 'error' ? said.text : ''}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" data-slot="notification-alert">
        {said && said.level === 'error' ? said.text : ''}
      </div>
    </>
  );
}

export function NotificationPanel({
  center,
  id,
  open,
  onOpenChange,
  covered = false,
}: NotificationPanelProps) {
  const { t, language } = useI18n();
  const snap = useSyncExternalStore(center.subscribe, center.getSnapshot, center.getSnapshot);
  const sentinel = useRef<HTMLLIElement>(null);
  /** Opened by a reveal and not touched since. */
  const [auto, setAuto] = useState(false);
  const [held, setHeld] = useState(false);
  const openRef = useRef(open);
  const coveredRef = useRef(covered);
  useEffect(() => {
    openRef.current = open;
    coveredRef.current = covered;
  }, [open, covered]);

  // A reveal opens the panel on its note (from the center's news, not from rendering).
  useEffect(() => {
    let last = center.getSnapshot().reveals;
    return center.subscribe(() => {
      const now = center.getSnapshot().reveals;
      if (now === last) return;
      last = now;
      if (!openRef.current && !coveredRef.current) {
        setAuto(true);
        onOpenChange(true);
      }
    });
  }, [center, onOpenChange]);
  // Opened by itself: closes when nothing runs and the user is not on it.
  useEffect(() => {
    if (!open || !auto || held || snap.running > 0) return;
    const timer = setTimeout(() => {
      setAuto(false);
      onOpenChange(false);
    }, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open, auto, held, snap.running, snap.reveals, onOpenChange]);

  // Open, what is listed has been seen (new notes while open too); what was unread stays "New" until it closes.
  const visible = open && !covered;
  useEffect(() => {
    center.viewing(visible);
  }, [visible, center]);
  useEffect(() => {
    if (visible) center.markRead();
  }, [visible, snap, center]);

  // Older notes as the end of the list scrolls in.
  useEffect(() => {
    const el = sentinel.current;
    if (!open || !snap.more || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void center.loadMore();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [open, snap.more, snap.notes.length, center]);

  const today = new Date().toDateString();
  const timeFormat = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' });
  const dateFormat = new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' });
  const timeOf = (at: number) =>
    new Date(at).toDateString() === today ? timeFormat.format(at) : dateFormat.format(at);

  return (
    <>
      <PanelHandle
        label={t('nc_button')}
        icon={panelIcons.notifications}
        attached
        above
        count={open ? 0 : snap.unread}
        expanded={open}
        controls={id}
        onClick={() => {
          setAuto(false);
          onOpenChange(!open);
        }}
        className="pointer-events-auto"
      />
      {open && (
        <section
          id={id}
          aria-label={t('nc_button')}
          data-slot="notification-panel"
          // On it, it stays: the user reads or acts.
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => {
            setHeld(true);
            setAuto(false);
          }}
          onPointerDown={() => setAuto(false)}
          className="pointer-events-auto flex max-h-[min(60svh,32rem)] w-[min(22rem,calc(100vw-30px))] flex-col gap-1 rounded-lg rounded-es-none bg-background p-[5px] text-foreground shadow-sm">
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <h2 className="text-body">{t('nc_button')}</h2>
            {snap.notes.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => void center.clear()}>
                <noteIcons.clear aria-hidden="true" className="size-4" />
                {t('app_nc_clear')}
              </Button>
            )}
          </div>
          {snap.notes.length === 0 ? (
            <p className="p-3 text-small text-muted-foreground">{t('app_notifications_empty')}</p>
          ) : (
            <ol className="flex min-h-0 flex-col overflow-y-auto" aria-label={t('nc_button')}>
              {snap.notes.map((n) => (
                <Entry key={n.id} note={n} time={timeOf(n.at)} revealed={n.id === snap.revealed} />
              ))}
              {snap.more && (
                <li ref={sentinel} className="flex justify-center p-1">
                  <Button variant="ghost" size="sm" onClick={() => void center.loadMore()}>
                    {t('app_nc_older')}
                  </Button>
                </li>
              )}
            </ol>
          )}
        </section>
      )}
    </>
  );
}
