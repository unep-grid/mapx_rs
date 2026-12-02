// SPDX-License-Identifier: GPL-3.0-or-later
// The action bar of a view card (docs/views.md, "View card"), as legacy
// `view_controls.js` builds it for each view type and right.
import { viewActionIcons as I } from '@/components/icons';
import type { ViewAction } from '@/components/view-item';
import type { useI18n } from '@/i18n/context';

import type { ToolsState } from './useViewTools';
import type { ViewItem } from './types';

export interface ActionsInput {
  view: ViewItem;
  /** The project open in the panel (shared views come from another). */
  project: string | null;
  settingsOpen: boolean;
  onSettings: () => void;
  /** Opens the editor window (editors of the view, in its own project). */
  onEdit?: () => void;
  /** Opens the code window of a custom code view (developers). */
  onEditCode?: () => void;
  /** Opens the style window of a vector view (editors, in its own project). */
  onEditStyle?: () => void;
  /** Asks to delete the view (its editors, in its own project). */
  onDelete?: () => void;
  onReset: () => void;
  /** Opens the attribute table of the view. */
  onTable: () => void;
  /** Takes a temporary view (added from the catalog) out of the list. */
  onRemoveTemporary?: () => void;
  /** Removes a local view (a dropped file) from this browser. */
  onRemoveLocal?: () => void;
  /** Opens the upload manager on a local view (publishers of the project). */
  onUploadLocal?: () => void;
  tools: ToolsState;
}

type T = ReturnType<typeof useI18n>['t'];

/**
 * The action bar, as legacy `view_controls.js` builds it for each type and
 * right. Actions of later milestones show disabled, saying so.
 */
export function actionsOf(
  p: ActionsInput,
  settingsId: string,
  t: T,
  signedIn: boolean,
  developer = false,
): ViewAction[] {
  const { view } = p;
  const later = t('app_coming_soon');
  // A local view (legacy gj): zoom, reset, upload to the project (publishers), removal from this browser.
  if (view.local) {
    const out: ViewAction[] = [
      {
        id: 'zoom',
        icon: I.zoomAll,
        label: t('btn_opt_zoom_all'),
        onSelect: () => void p.tools.zoom(view),
      },
    ];
    out.push({ id: 'reset', icon: I.reset, label: t('btn_opt_reset'), onSelect: p.onReset });
    if (p.onUploadLocal)
      out.push({ id: 'upload', icon: I.upload, label: t('btn_upload'), onSelect: p.onUploadLocal });
    if (p.onRemoveLocal)
      out.push({
        id: 'remove-local',
        icon: I.remove,
        label: t('app_local_remove'),
        onSelect: p.onRemoveLocal,
      });
    return out;
  }
  const vt = view.type === 'vt';
  const rt = view.type === 'rt';
  const cc = view.type === 'cc';
  const sm = view.type === 'sm';
  const vtAttr = vt && Boolean(view.vector?.attribute);
  const vtGeom = vtAttr && Boolean(view.vector?.geometryKnown);
  const rtWms = rt && isWmsUrl(view.raster?.tiles[0]);
  const shared = view.projectId !== null && p.project !== null && view.projectId !== p.project;
  const edit = view.editable && !shared;
  const soon = (id: string, icon: ViewAction['icon'], label: string): ViewAction => ({
    id,
    icon,
    label,
    disabled: true,
    hint: later,
  });
  const out: ViewAction[] = [];
  if (sm) out.push(soon('story', I.readStory, t('btn_opt_start_story')));
  if (sm && edit) out.push(soon('edit-story', I.editStory, t('btn_opt_edit_story')));
  if (vtGeom || rtWms)
    out.push({
      id: 'zoom',
      icon: I.zoomAll,
      label: t('btn_opt_zoom_all'),
      onSelect: () => void p.tools.zoom(view),
    });
  if (vtGeom) out.push(soon('zoom-visible', I.zoomFeatures, t('btn_opt_zoom_visible')));
  if (!sm) out.push({ id: 'reset', icon: I.reset, label: t('btn_opt_reset'), onSelect: p.onReset });
  if (vt || rt) {
    out.push({
      id: 'settings',
      icon: I.settings,
      label: t('btn_opt_settings'),
      onSelect: p.onSettings,
      expanded: p.settingsOpen,
      controls: p.settingsOpen ? settingsId : undefined,
    });
  }
  if (rt || cc || vtAttr) out.push(soon('download', I.download, t('btn_opt_download')));
  if (vtAttr) out.push(soon('code', I.code, t('btn_opt_code_integration')));
  if (vtAttr)
    out.push({
      id: 'table',
      icon: I.table,
      label: t('btn_opt_attribute_table'),
      onSelect: p.onTable,
    });
  if (edit && (vt || rt || cc || sm))
    out.push(
      p.onEdit
        ? {
            id: 'edit',
            icon: I.edit,
            label: t('btn_opt_edit_config'),
            onSelect: p.onEdit,
          }
        : soon('edit', I.edit, t('btn_opt_edit_config')),
    );
  if (edit && (vt || rt || cc))
    out.push(soon('dashboard', I.dashboard, t('btn_opt_edit_dashboard')));
  // The code: developers only, as legacy (others do not see the action).
  if (edit && cc && developer && p.onEditCode)
    out.push({
      id: 'edit-code',
      icon: I.editCode,
      label: t('btn_opt_edit_custom_code'),
      onSelect: p.onEditCode,
    });
  if (edit && vtGeom)
    out.push(
      p.onEditStyle
        ? {
            id: 'style',
            icon: I.style,
            label: t('btn_opt_edit_style'),
            onSelect: p.onEditStyle,
          }
        : soon('style', I.style, t('btn_opt_edit_style')),
    );
  if (edit && p.onDelete)
    out.push({ id: 'delete', icon: I.remove, label: t('btn_opt_delete'), onSelect: p.onDelete });
  if (signedIn) out.push(soon('share', I.share, t('btn_opt_share_to_project')));
  if (shared && !view.temporary) out.push(soon('home', I.home, t('btn_opt_home_project')));
  // A temporary view (legacy): imported as an external view later; unlinked now.
  if (view.temporary && signedIn)
    out.push(soon('import', I.import, t('btn_opt_import_view_linked')));
  if (view.temporary && p.onRemoveTemporary)
    out.push({
      id: 'remove-temporary',
      icon: I.removeTemp,
      label: t('btn_opt_remove_linked'),
      onSelect: p.onRemoveTemporary,
    });
  return out;
}

/** Legacy `isUrlValidWms`: a URL whose `service` parameter names WMS. */
function isWmsUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return /wms/i.test(new URL(url.replace(/\{[^}]*\}/g, '0')).searchParams.get('service') ?? '');
  } catch {
    return false;
  }
}
