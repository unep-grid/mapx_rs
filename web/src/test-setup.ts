// SPDX-License-Identifier: GPL-3.0-or-later
import '@testing-library/jest-dom/vitest';

// jsdom lacks a few browser APIs that Radix primitives call (popper sizing,
// slider and select pointer handling, keyboard scrolling). Inert stand-ins.
if (typeof window !== 'undefined') {
  if (!(window as { ResizeObserver?: unknown }).ResizeObserver) {
    class ResizeObserverStub {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    window.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  }
  const proto = window.Element.prototype;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
}

// jsdom does not lay text out: ranges have no rectangles. CodeMirror (the
// code editor) measures with them; empty ones keep it working in tests.
if (typeof Range !== 'undefined') {
  const range = Range.prototype as Partial<Range>;
  range.getClientRects ??= () => {
    const list = [] as unknown as DOMRectList;
    Object.assign(list, { item: () => null });
    return list;
  };
  range.getBoundingClientRect ??= () => new DOMRect();
}
