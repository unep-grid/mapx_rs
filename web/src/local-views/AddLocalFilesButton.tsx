// SPDX-License-Identifier: GPL-3.0-or-later
// The Toolbox way to add files as local views: the keyboard and single-pointer
// alternative to dropping them on the map.
import { useRef } from 'react';

import { toolIcons } from '@/components/icons';
import { ListButton } from '@/components/list-button';
import { useI18n } from '@/i18n/context';

import { useAddLocalFiles } from './useAddLocalFiles';

/** The extensions read in the browser (parse.ts). */
const ACCEPT = '.geojson,.json,.kml,.gpx,.zip';

export function AddLocalFilesButton({ reason }: { reason?: string }) {
  const { t } = useI18n();
  const addFiles = useAddLocalFiles();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <ListButton icon={toolIcons.upload} reason={reason} onClick={() => input.current?.click()}>
        {t('app_local_add_files')}
      </ListButton>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        data-slot="local-files-input"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          // The same file can be picked again.
          e.currentTarget.value = '';
          void addFiles(files);
        }}
      />
    </>
  );
}
