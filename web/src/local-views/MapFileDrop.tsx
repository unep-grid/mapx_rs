// SPDX-License-Identifier: GPL-3.0-or-later
// Files dropped on the map become local views (legacy `handleMapDrop`). While
// files are dragged over the map, a card says what it reads. Mounted inside
// the map region: it listens on its parent element.
import { useEffect, useRef, useState } from 'react';

import { useI18n } from '@/i18n/context';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { useAddLocalFiles } from './useAddLocalFiles';

const hasFiles = (e: DragEvent): boolean =>
  Array.from(e.dataTransfer?.types ?? []).includes('Files');

export function MapFileDrop() {
  const { t } = useI18n();
  const addFiles = useAddLocalFiles();
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  // The latest handler, read by the listeners attached once.
  const add = useRef(addFiles);
  useEffect(() => {
    add.current = addFiles;
  }, [addFiles]);

  useEffect(() => {
    const region = ref.current?.parentElement;
    if (!region) return;
    // Enter and leave fire for every child: count them.
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setOver(true);
    };
    const overHandler = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      void add.current(Array.from(e.dataTransfer?.files ?? []));
    };
    // A file let go anywhere else (the panel, the controls) must not open in the tab.
    const guard = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    region.addEventListener('dragenter', enter);
    region.addEventListener('dragover', overHandler);
    region.addEventListener('dragleave', leave);
    region.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
      region.removeEventListener('dragenter', enter);
      region.removeEventListener('dragover', overHandler);
      region.removeEventListener('dragleave', leave);
      region.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <div
      ref={ref}
      data-slot="map-file-drop"
      hidden={!over}
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6 outline-2 -outline-offset-8 outline-dashed outline-primary">
      <p className={cn(cardClass, 'text-body max-w-md px-4 py-3 text-center')}>
        {t('app_local_drop_hint')}
      </p>
    </div>
  );
}
