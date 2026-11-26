// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Toast queue outside React: `toast()` can be called from anywhere (event
 * handlers, API callbacks); `<Toaster />` renders the queue with Radix Toast.
 */

export interface ToastAction {
  label: string;
  /** Text read by screen readers instead of the button (Radix `altText`). */
  altText: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: 'default' | 'destructive';
  action?: ToastAction;
  /** Milliseconds before closing on its own; Radix default (5 s) when unset. */
  duration?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
  open: boolean;
}

/** Toasts kept at once; the oldest are dropped first. */
export const TOAST_LIMIT = 3;
/** Time to keep a closed toast mounted for its exit animation. */
export const TOAST_REMOVE_DELAY = 1000;

type Listener = () => void;

let items: readonly ToastItem[] = [];
let counter = 0;
const listeners = new Set<Listener>();

function set(next: readonly ToastItem[]): void {
  items = next;
  for (const listener of listeners) listener();
}

/** Show a toast; returns its id. */
export function toast(options: ToastOptions): string {
  counter += 1;
  const id = `toast-${counter}`;
  set([...items, { ...options, id, open: true }].slice(-TOAST_LIMIT));
  return id;
}

/** Close a toast (or every toast), then unmount it after its exit animation. */
export function dismissToast(id?: string): void {
  const closing = items.filter((t) => t.open && (id === undefined || t.id === id)).map((t) => t.id);
  if (closing.length === 0) return;
  set(items.map((t) => (closing.includes(t.id) ? { ...t, open: false } : t)));
  setTimeout(() => set(items.filter((t) => !closing.includes(t.id))), TOAST_REMOVE_DELAY);
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): readonly ToastItem[] {
  return items;
}
