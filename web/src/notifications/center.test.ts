// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCenter, PAGE } from './center';
import { HISTORY_MAX, memoryNotes } from './db';
import type { Note } from './types';

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function setup(db = memoryNotes()) {
  let t = 1_000_000;
  const previews: Note[] = [];
  const center = createCenter({ db, preview: (n) => previews.push(n), now: () => (t += 1) });
  return { center, db, previews, titles: () => center.getSnapshot().notes.map((n) => n.title) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

describe('notification center', () => {
  it('lists what happened in the open project and in no project, newest first, unread until seen', async () => {
    const { center, previews, titles } = setup();
    center.setProject('P');
    center.notify({ title: 'saved' });
    center.notify({ title: 'email changed', project: null });
    center.notify({ title: 'hint', history: false, preview: true });
    expect(titles()).toEqual(['hint', 'email changed', 'saved']);
    expect(center.getSnapshot().unread).toBe(3);
    expect(previews.map((n) => n.title)).toEqual(['saved', 'email changed', 'hint']);
    center.markRead();
    expect(center.getSnapshot().unread).toBe(0);
    // Another project: its own, and those of no project.
    center.setProject('Q');
    await flush();
    expect(titles()).toEqual(['email changed']);
    center.setProject('P');
    await flush();
    // Kept in the history, read; not the passing hint.
    expect(titles()).toEqual(['email changed', 'saved']);
    expect(center.getSnapshot().unread).toBe(0);
  });

  it('runs a job: progress and lines, written now and then, ended once, previewed at its end', async () => {
    const { center, db, previews } = setup();
    center.setProject('P');
    const job = center.task({ title: 'Adding 2 files' });
    expect(center.getSnapshot().running).toBe(1);
    job.line('a', 'Reading a.geojson', { progress: 40 });
    job.update({ progress: 20 });
    job.line('a', 'a.geojson: 3 features', { level: 'success' });
    job.line('b', 'b.txt: not read', { level: 'error' });
    const note = () => center.getSnapshot().notes[0];
    expect(note()?.lines.map((l) => l.text)).toEqual(['a.geojson: 3 features', 'b.txt: not read']);
    expect(note()?.progress).toBe(20);
    // Progress reaches the history within a second, not at every step.
    expect(db.all()[0]?.lines).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(db.all()[0]?.lines).toHaveLength(2);
    job.done({ title: '1 file added' });
    job.fail({ title: 'too late' });
    expect(note()).toMatchObject({ title: '1 file added', state: 'done', level: 'success', read: false });
    expect(center.getSnapshot().running).toBe(0);
    expect(previews.map((n) => n.title)).toEqual(['1 file added']);
    expect(db.all()[0]?.state).toBe('done');
  });

  it('marks a job left running by a closed page as interrupted', async () => {
    const db = memoryNotes();
    const first = setup(db);
    first.center.setProject('P');
    first.center.task({ title: 'Adding a big file' });
    const second = setup(db);
    second.center.setProject('P');
    await flush();
    expect(second.center.getSnapshot().notes[0]).toMatchObject({ title: 'Adding a big file', state: 'interrupted' });
    expect(second.center.getSnapshot().running).toBe(0);
    expect(db.all()[0]?.state).toBe('interrupted');
  });

  it('shows PAGE notes, then older ones on request, and keeps at most HISTORY_MAX per scope', async () => {
    const db = memoryNotes();
    const { center } = setup(db);
    center.setProject('P');
    for (let i = 0; i < HISTORY_MAX + 25; i++) center.notify({ title: `n${i}`, preview: false });
    await flush();
    expect(db.all().length).toBeLessThanOrEqual(HISTORY_MAX + 20);
    const again = setup(db);
    again.center.setProject('P');
    await flush();
    expect(again.center.getSnapshot().notes).toHaveLength(PAGE);
    expect(again.center.getSnapshot().more).toBe(true);
    expect(again.titles()[0]).toBe(`n${HISTORY_MAX + 24}`);
    await again.center.loadMore();
    expect(again.center.getSnapshot().notes).toHaveLength(2 * PAGE);
    expect(again.titles()[PAGE]).toBe(`n${HISTORY_MAX + 24 - PAGE}`);
  });

  it('clears the history shown, but not a job still running', async () => {
    const { center, db, titles } = setup();
    center.setProject('P');
    center.notify({ title: 'old' });
    center.task({ title: 'running' });
    await center.clear();
    expect(titles()).toEqual(['running']);
    expect(db.all().map((n) => n.title)).toEqual(['running']);
  });

  it('shows the server jobs of the open project, unread again when their state changes', () => {
    const { center, titles } = setup();
    center.setProject('P');
    const upload = (state: Note['state']): Note => ({ id: 'upload:1', title: 'rivers.gpkg', level: 'info', at: 5, project: 'P', state, lines: [], read: false, source: 'server' });
    center.setServerNotes('P', [upload('running')]);
    expect(titles()).toEqual(['rivers.gpkg']);
    center.markRead();
    center.setServerNotes('P', [upload('running')]);
    expect(center.getSnapshot().unread).toBe(0);
    center.setServerNotes('P', [upload('done')]);
    expect(center.getSnapshot().unread).toBe(1);
    // Another project's jobs are not listed.
    center.setServerNotes('Q', [upload('running')]);
    expect(titles()).toEqual([]);
  });

  it('works without a history (no IndexedDB): this page only', () => {
    const center = createCenter({ db: null });
    center.setProject('P');
    center.notify({ title: 'a' });
    expect(center.getSnapshot().notes).toHaveLength(1);
  });
});
