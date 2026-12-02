// SPDX-License-Identifier: GPL-3.0-or-later
// The action bar of a view card (docs/views.md, "View card"), as legacy
// `view_controls.js` builds it for each view type and right.
import { viewActionIcons as I } from '@/components/icons';
import type { ViewAction } from '@/components/view-item';
import type { useI18n } from '@/i18n/context';

import type { ToolsState } from './useViewTools';
import type { ViewItem } from './types';
import { capabilities } from './view-types';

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
 * right: the capabilities of the type (view-types/), then the rights of the
 * caller. Actions of later milestones show disabled, saying so.
 */
export function actionsOf(
  p: ActionsInput,
  settingsId: string,
  t: T,
  signedIn: boolean,
  developer = false,
): ViewAction[] {
  const { view } = p;
  const caps = capabilities(view);
  const later = t('app_coming_soon');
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
  if (caps.has('story')) out.push(soon('story', I.readStory, t('btn_opt_start_story')));
  if (caps.has('editStory') && edit)
    out.push(soon('edit-story', I.editStory, t('btn_opt_edit_story')));
  if (caps.has('zoom'))
    out.push({
      id: 'zoom',
      icon: I.zoomAll,
      label: t('btn_opt_zoom_all'),
      onSelect: () => void p.tools.zoom(view),
    });
  if (caps.has('zoomVisible'))
    out.push(soon('zoom-visible', I.zoomFeatures, t('btn_opt_zoom_visible')));
  if (caps.has('reset'))
    out.push({ id: 'reset', icon: I.reset, label: t('btn_opt_reset'), onSelect: p.onReset });
  if (caps.has('upload') && p.onUploadLocal)
    out.push({ id: 'upload', icon: I.upload, label: t('btn_upload'), onSelect: p.onUploadLocal });
  if (caps.has('removeLocal') && p.onRemoveLocal)
    out.push({
      id: 'remove-local',
      icon: I.remove,
      label: t('app_local_remove'),
      onSelect: p.onRemoveLocal,
    });
  if (caps.has('settings'))
    out.push({
      id: 'settings',
      icon: I.settings,
      label: t('btn_opt_settings'),
      onSelect: p.onSettings,
      expanded: p.settingsOpen,
      controls: p.settingsOpen ? settingsId : undefined,
    });
  if (caps.has('download')) out.push(soon('download', I.download, t('btn_opt_download')));
  if (caps.has('code')) out.push(soon('code', I.code, t('btn_opt_code_integration')));
  if (caps.has('table'))
    out.push({
      id: 'table',
      icon: I.table,
      label: t('btn_opt_attribute_table'),
      onSelect: p.onTable,
    });
  if (caps.has('edit') && edit)
    out.push(
      p.onEdit
        ? { id: 'edit', icon: I.edit, label: t('btn_opt_edit_config'), onSelect: p.onEdit }
        : soon('edit', I.edit, t('btn_opt_edit_config')),
    );
  if (caps.has('dashboard') && edit)
    out.push(soon('dashboard', I.dashboard, t('btn_opt_edit_dashboard')));
  // The code: developers only, as legacy (others do not see the action).
  if (caps.has('editCode') && edit && developer && p.onEditCode)
    out.push({
      id: 'edit-code',
      icon: I.editCode,
      label: t('btn_opt_edit_custom_code'),
      onSelect: p.onEditCode,
    });
  if (caps.has('editStyle') && edit)
    out.push(
      p.onEditStyle
        ? { id: 'style', icon: I.style, label: t('btn_opt_edit_style'), onSelect: p.onEditStyle }
        : soon('style', I.style, t('btn_opt_edit_style')),
    );
  if (caps.has('delete') && edit && p.onDelete)
    out.push({ id: 'delete', icon: I.remove, label: t('btn_opt_delete'), onSelect: p.onDelete });
  if (!caps.has('share')) return out;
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
