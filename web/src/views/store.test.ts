// SPDX-License-Identifier: GPL-3.0-or-later
import { fixtureSize } from './source';
import { createActiveViews } from './store';

describe('createActiveViews', () => {
  it('keeps active ids in activation order and notifies on change only', () => {
    const store = createActiveViews();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.toggle('a');
    store.set('b', true);
    const snap = store.getSnapshot();
    expect(snap).toEqual(['a', 'b']);
    store.set('b', true);
    expect(store.getSnapshot()).toBe(snap);
    expect(listener).toHaveBeenCalledTimes(2);
    store.toggle('a');
    expect(store.getSnapshot()).toEqual(['b']);
    off();
    store.toggle('c');
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe('fixtureSize', () => {
  it('reads ?views=N in development only, within bounds', () => {
    expect(fixtureSize('?views=1000', true)).toBe(1000);
    expect(fixtureSize('?a=1&views=50', true)).toBe(50);
    expect(fixtureSize('?views=1000', false)).toBeNull();
    expect(fixtureSize('', true)).toBeNull();
    expect(fixtureSize('?views=abc', true)).toBeNull();
    expect(fixtureSize('?views=0', true)).toBeNull();
    expect(fixtureSize('?views=1e9', true)).toBeNull();
    expect(fixtureSize('?views=20000', true)).toBe(10000);
  });
});
