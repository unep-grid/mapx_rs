// SPDX-License-Identifier: GPL-3.0-or-later
// Whether an element's content is taller than its box: a capped scroll area
// takes a tab stop only then, so keyboard users can scroll it (WCAG 2.1.1).
import { useCallback, useEffect, useState } from 'react';

export function useOverflows<T extends HTMLElement>(): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null);
  const [overflows, setOverflows] = useState(false);
  const ref = useCallback((node: T | null) => setEl(node), []);
  useEffect(() => {
    if (!el) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, overflows];
}
