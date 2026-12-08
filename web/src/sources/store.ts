// SPDX-License-Identifier: GPL-3.0-or-later
// Open source attribute editor windows: one floating window per (project, source),
// several open at once; re-opening an already open source brings it to front.

export interface OpenSourceEditor {
  key: string;
  projectId: string;
  sourceId: string;
  title?: string;
  /** Optional feature gid to filter/focus on open (e.g. from map right-click). */
  focusGid?: number;
  request: number;
}

class SourceEditorStore {
  private openWindows: OpenSourceEditor[] = [];
  private listeners = new Set<() => void>();
  private seq = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): OpenSourceEditor[] => this.openWindows;

  open(projectId: string, sourceId: string, title?: string, focusGid?: number): void {
    const key = `${projectId}:${sourceId}`;
    const request = ++this.seq;
    const existing = this.openWindows.find((w) => w.key === key);
    if (existing) {
      this.openWindows = this.openWindows.map((w) =>
        w.key === key
          ? { ...w, title: title ?? w.title, focusGid: focusGid ?? w.focusGid, request }
          : w,
      );
    } else {
      this.openWindows = [
        ...this.openWindows,
        { key, projectId, sourceId, title, focusGid, request },
      ];
    }
    this.emit();
  }

  close(key: string): void {
    if (!this.openWindows.some((w) => w.key === key)) return;
    this.openWindows = this.openWindows.filter((w) => w.key !== key);
    this.emit();
  }

  closeAllForOtherProject(projectId: string | null): void {
    const next = projectId ? this.openWindows.filter((w) => w.projectId === projectId) : [];
    if (next.length === this.openWindows.length) return;
    this.openWindows = next;
    this.emit();
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}

export const sourceEditorStore = new SourceEditorStore();
