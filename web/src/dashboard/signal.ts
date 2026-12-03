// SPDX-License-Identifier: GPL-3.0-or-later
// The widgets a view type declares may change while its view is shown (a
// zartigl layer shows a depth widget once its axes are known): the type
// bumps this signal and the dashboard asks the widgets again.
const listeners = new Set<() => void>();
let version = 0;

export const widgetsChanged = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getVersion: (): number => version,
  bump(): void {
    version += 1;
    for (const l of listeners) l();
  },
};
