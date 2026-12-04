// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BEAT_MS, createCenter, PAGE } from './center';
import { HISTORY_MAX, memoryNotes } from './db';
import type { Note } from './types';

const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

let clock = 1_000_000;
let ids = 0;
function setup(db = memoryNotes()) {
  const center = createCenter({
    db,
    now: () => clock,
    newId: () => `id-${String(++ids).padStart(6, '0')}`,
  });
  return { center, db, titles: () => center.getSnapshot().notes.map((n) => n.title) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  clock = 1_000_000;
});
afterEach(() => vi.useRealTimers());

describe('notification center', () => {
  it('lists the notes of the open project and of no project, newest first, unread until seen', async () => {
    const { center, titles } = setup();
    center.setScope('u1', 'P');
    center.notify({ title: 'saved' });
    center.notify({ title: 'email changed', project: null });
    center.notify({ title: 'hint', history: false });
    expect(titles()).toEqual(['hint', 'email changed', 'saved']);
    expect(center.getSnapshot().unread).toBe(3);
    center.markRead();
    expect(center.getSnapshot().unread).toBe(0);
    center.setScope('u1', 'Q');
    await flush();
    expect(titles()).toEqual(['email changed']);
    center.setScope('u1', 'P');
    await flush();
    // Kept, seen; not the passing hint.
    expect(titles()).toEqual(['email changed', 'saved']);
    expect(center.getSnapshot().unread).toBe(0);
  });

  it("keeps one user's notes from the next person in the browser", async () => {
    const db = memoryNotes();
    const { center, titles } = setup(db);
    center.setScope('u1', 'P');
    center.notify({ title: 'Your e-mail is now alice@x.org', project: null });
    center.notify({ title: 'secret.geojson added' });
    center.setScope('anon', 'P');
    await flush();
    expect(titles()).toEqual([]);
    const other = setup(db);
    other.center.setScope('u2', 'P');
    await flush();
    expect(other.titles()).toEqual([]);
    // Nothing is made before a scope is set.
    expect(createCenter({ db }).notify({ title: 'x' })).toBe('');
  });

  it('runs a job: progress and lines, written now and then, ended once and new again', async () => {
    const { center, db } = setup();
    center.setScope('u1', 'P');
    const job = center.task({ title: 'Adding 2 files' });
    expect(center.getSnapshot().running).toBe(1);
    center.markRead();
    job.line('a', 'Reading a.geojson', { progress: 40 });
    job.update({ progress: 20 });
    // Progress is no news: still seen.
    expect(center.getSnapshot().unread).toBe(0);
    job.line('a', 'a.geojson: 3 features', { level: 'success' });
    const note = () => center.getSnapshot().notes[0];
    expect(note()?.progress).toBe(20);
    expect(db.all()[0]?.lines).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(db.all()[0]?.lines).toHaveLength(1);
    clock += 5;
    job.done({ title: '1 file added' });
    job.fail({ title: 'too late' });
    expect(note()).toMatchObject({
      title: '1 file added',
      state: 'done',
      level: 'success',
      read: false,
    });
    expect(center.getSnapshot().running).toBe(0);
    expect(db.all()[0]?.state).toBe('done');
  });

  it('opens the panel on new notes and job ends, never on progress, nor for another project', () => {
    const { center } = setup();
    center.setScope('u1', 'A');
    const job = center.task({ title: 'Adding 2 files' });
    const r = () => center.getSnapshot().reveals;
    expect(r()).toBe(1);
    job.update({ progress: 50 });
    expect(r()).toBe(1);
    expect(center.getSnapshot().announcement?.text).toBe('Adding 2 files');
    center.setScope('u1', 'B');
    job.done({ title: '2 files added' });
    expect(r()).toBe(1);
    center.notify({ title: 'Could not save', level: 'error', description: 'try again' });
    expect(r()).toBe(2);
    expect(center.getSnapshot().announcement).toMatchObject({
      text: 'Could not save. try again',
      level: 'error',
    });
    center.notify({ title: 'quiet', reveal: false });
    expect(r()).toBe(2);
  });

  it('takes a job for stopped only when its page has gone quiet (another tab stays live)', async () => {
    const db = memoryNotes();
    const first = setup(db);
    first.center.setScope('u1', 'P');
    first.center.task({ title: 'Adding a big file' });
    const second = setup(db);
    second.center.setScope('u1', 'P');
    await flush();
    expect(second.center.getSnapshot().notes[0]?.state).toBe('running');
    // The first page beats; the second never writes it.
    clock += 2 * BEAT_MS;
    vi.advanceTimersByTime(2 * BEAT_MS);
    expect(db.all()[0]?.beat).toBe(clock);
    // Closed (no more beats), the next page says it stopped, without writing it.
    const dead = memoryNotes();
    await dead.put({ ...(db.all()[0] as Note), beat: clock - 4 * BEAT_MS });
    const third = setup(dead);
    third.center.setScope('u1', 'P');
    await flush();
    expect(third.center.getSnapshot().notes[0]?.state).toBe('interrupted');
    expect(dead.all()[0]?.state).toBe('running');
  });

  it('pages each scope by its own cursor, running jobs aside, and keeps HISTORY_MAX per scope on open', async () => {
    const db = memoryNotes();
    const { center } = setup(db);
    center.setScope('u1', 'P');
    center.task({ title: 'old running job' });
    for (let i = 0; i < 30; i++) {
      clock += 1;
      center.notify({ title: `n${i}` });
    }
    center.setScope('u1', 'Q');
    center.setScope('u1', 'P');
    await flush();
    await center.loadMore();
    expect(center.getSnapshot().notes).toHaveLength(31);
    expect(center.getSnapshot().more).toBe(false);
    for (let i = 0; i < HISTORY_MAX + 10; i++)
      await db.put({
        id: `x${i}`,
        owner: 'u1',
        title: 'x',
        level: 'info',
        at: i,
        changedAt: i,
        project: 'R',
        lines: [],
        source: 'local',
      });
    center.setScope('u1', 'R');
    await flush();
    expect(db.all().filter((n) => n.project === 'R')).toHaveLength(HISTORY_MAX);
  });

  it('counts unread notes beyond the first page, until seen', async () => {
    const db = memoryNotes();
    const writer = setup(db);
    writer.center.setScope('u1', 'P');
    for (let i = 0; i < PAGE + 15; i++) writer.center.notify({ title: `n${i}` });
    const { center } = setup(db);
    center.setScope('u1', 'P');
    await flush();
    expect(center.getSnapshot().notes).toHaveLength(PAGE);
    expect(center.getSnapshot().unread).toBe(PAGE + 15);
    center.markRead();
    const again = setup(db);
    again.center.setScope('u1', 'P');
    await flush();
    expect(again.center.getSnapshot().unread).toBe(0);
  });

  it('clears the history shown, a pending page read included, but not a job still running', async () => {
    const db = memoryNotes();
    const writer = setup(db);
    writer.center.setScope('u1', 'P');
    for (let i = 0; i < PAGE + 5; i++) writer.center.notify({ title: `n${i}` });
    const { center, titles } = setup(db);
    center.setScope('u1', 'P');
    await flush();
    center.task({ title: 'running' });
    const pending = center.loadMore();
    await center.clear();
    await pending;
    expect(titles()).toEqual(['running']);
    expect(db.all().map((n) => n.title)).toEqual(['running']);
  });

  it('shows the server jobs of the open project and opens on their end', () => {
    const { center, titles } = setup();
    center.setScope('u1', 'P');
    const upload = (state: Note['state'], changedAt = 5): Note => ({
      id: 'upload:1',
      owner: 'u1',
      title: 'rivers.gpkg',
      level: 'info',
      at: 5,
      changedAt,
      project: 'P',
      state,
      lines: [],
      source: 'server',
    });
    center.setServerNotes('P', [upload('running')]);
    expect(titles()).toEqual(['rivers.gpkg']);
    const before = center.getSnapshot().reveals;
    center.markRead();
    center.setServerNotes('P', [upload('done', clock + 10)]);
    expect(center.getSnapshot().reveals).toBe(before + 1);
    expect(center.getSnapshot().unread).toBe(1);
    center.setServerNotes('Q', [upload('running')]);
    expect(titles()).toEqual([]);
  });

  it('says what ends together at once, forgets it for the next person, and files late answers under who acted', async () => {
    const { center } = setup();
    center.setScope('u1', 'P');
    const up = (id: string, state: Note['state'], level: Note['level']): Note => ({
      id,
      owner: 'u1',
      title: id,
      level,
      at: 5,
      changedAt: 5,
      project: 'P',
      state,
      lines: [],
      source: 'server',
    });
    center.setServerNotes('P', [up('a.gpkg', 'running', 'info'), up('b.gpkg', 'running', 'info')]);
    center.setServerNotes('P', [up('a.gpkg', 'failed', 'error'), up('b.gpkg', 'done', 'success')]);
    expect(center.getSnapshot().announcement).toMatchObject({
      text: 'a.gpkg · b.gpkg',
      level: 'error',
    });
    const by = center.owner() ?? undefined;
    center.setScope('anon', 'P');
    const reveals = center.getSnapshot().reveals;
    expect(center.getSnapshot().announcement).toBeNull();
    center.notify({ title: 'alice@x.org disabled', owner: by });
    expect(center.getSnapshot().notes).toHaveLength(0);
    expect(center.getSnapshot().reveals).toBe(reveals);
  });

  it('clears finished and failed server notes while keeping running ones, persisted across reload', async () => {
    const db = memoryNotes();
    let t = 1000;
    const center = createCenter({ db, now: () => (t += 10) });
    center.setScope('1', 'P');
    await flush();
    const failed = {
      id: 'srv-failed',
      owner: '1',
      project: 'P',
      source: 'server' as const,
      kind: 'job' as const,
      state: 'failed' as const,
      level: 'error' as const,
      title: 'bad.geojson',
      lines: [],
      at: 900,
      changedAt: 950,
    };
    const running = {
      id: 'srv-run',
      owner: '1',
      project: 'P',
      source: 'server' as const,
      kind: 'job' as const,
      state: 'running' as const,
      level: 'info' as const,
      title: 'big.gpkg',
      lines: [],
      at: 960,
      changedAt: 970,
    };
    center.setServerNotes('P', [running, failed]);
    expect(center.getSnapshot().notes.map((n) => n.id)).toEqual(['srv-run', 'srv-failed']);

    await center.clear();
    expect(center.getSnapshot().notes.map((n) => n.id)).toEqual(['srv-run']);

    // Reloading on the same DB keeps the cleared cutoff.
    const reloaded = createCenter({ db, now: () => (t += 10) });
    reloaded.setScope('1', 'P');
    await flush();
    const newer = { ...failed, id: 'srv-new', at: t + 100, changedAt: t + 100 };
    reloaded.setServerNotes('P', [newer, running, failed]);
    expect(reloaded.getSnapshot().notes.map((n) => n.id)).toEqual(['srv-new', 'srv-run']);
  });
});
