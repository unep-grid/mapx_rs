// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbox tab (board 04; a full legacy project, docs/design.md "Toolbox"):
// every group and tool of MapX, always listed, so everyone sees where each
// tool lives. A tool is active, or unavailable with its reason as a tag:
// the role or project it needs ("Publishers", "Admins", "Root", "Sign in")
// or "Soon" (a later milestone). Legacy rules: `tools_project_main.R`,
// `tools_project_sources_views.R`.
import { useContext, useState, useSyncExternalStore } from 'react';

import { SessionContext } from '@/auth/session';
import { panelIcons, toolIcons } from '@/components/icons';
import { ListButton, ListGroup } from '@/components/list-button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { getTheme, THEME_IDS } from '@/mapx-style/themes';
import { CreateProjectDialog } from '@/projects/CreateProjectDialog';
import { InviteDialog } from '@/projects/InviteDialog';
import { MembersDialog } from '@/projects/MembersDialog';
import { ProjectSettingsDialog } from '@/projects/ProjectSettingsDialog';
import { useOptionalProjects, useOptionalProjectStore } from '@/projects/store';
import { isPreference } from '@/theme/controller';
import { UsersWindow } from '@/auth/UsersWindow';
import { SearchApiDialog } from '@/search/SearchApiDialog';
import { useTheme } from '@/theme/useTheme';
import { SaveListStateDialog } from '@/views/SaveListStateDialog';
import { metaKey, ViewsContext } from '@/views/store';
import { NewViewDialog } from '@/views/ViewLifecycleDialogs';
import { AddLocalFilesButton } from '@/local-views/AddLocalFilesButton';
import { SourcePickerWindow } from '@/sources/SourcePicker';
import { sourceEditorStore } from '@/sources/store';
import { uploadManager } from '@/uploads/manager';

export interface ToolboxTabProps {
  /** Puts the panels back to their default sizes. */
  onResetLayout: () => void;
}

const VERSION = '2.0.0-dev';

/** Who may use a tool. */
type Need = 'anyone' | 'signedIn' | 'creator' | 'publisher' | 'admin' | 'root';

/** What the caller may do here: their session and their role in the project. */
function useAccess(): { may: (need: Need) => boolean; inProject: boolean } {
  const session = useContext(SessionContext);
  const state = useSyncExternalStore(
    session?.subscribe ?? noSubscribe,
    () => session?.getSnapshot() ?? null,
  );
  const { current } = useOptionalProjects();
  const user = state?.status === 'signed_in' ? state.user : null;
  const role = current?.role ?? 'guest';
  const may = (need: Need): boolean => {
    if (need === 'anyone') return true;
    if (!user) return false;
    if (need === 'signedIn') return true;
    if (need === 'creator') return user.isRoot === true || user.isProjectCreator === true;
    // Project tools need an open project, root included.
    if (!current) return false;
    if (user.isRoot) return true;
    switch (need) {
      case 'publisher':
        return role === 'publisher' || role === 'admin';
      case 'admin':
        return role === 'admin';
      default:
        return false;
    }
  };
  return { may, inProject: current !== null && current !== undefined };
}

export function ToolboxTab({ onResetLayout }: ToolboxTabProps) {
  const { t, language } = useI18n();
  const { preference, setPreference } = useTheme();
  const { may, inProject } = useAccess();
  const { current: currentProject } = useOptionalProjects();
  const [apiOpen, setApiOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [sourcePickerFocus, setSourcePickerFocus] = useState(0);
  /**
   * The reason a tool is unavailable, or undefined: first the access it
   * needs, then whether it is built (`ready`).
   */
  const reason = (need: Need, ready = false): string | undefined => {
    if (!may(need)) {
      if (!may('signedIn')) return t('app_tool_need_signin');
      if (!inProject && need !== 'creator') return t('app_tool_need_project');
      return t(
        need === 'creator'
          ? 'app_tool_need_creator'
          : need === 'publisher'
            ? 'app_tool_need_publisher'
            : need === 'admin'
              ? 'app_tool_need_admin'
              : 'app_tool_need_root',
      );
    }
    return ready ? undefined : t('app_soon');
  };
  const usersReason = reason('root', true);
  const I = toolIcons;
  return (
    <div className="flex flex-col gap-6 px-2.5 py-3">
      <ListGroup title={t('title_config_spotlight')}>
        {/* Legacy spotlight controls, listed until the tool lands (soon). */}
        <div className="flex items-center justify-between gap-2 px-1 text-small text-muted-foreground">
          <span>{t('select_spotlight_mode')}</span>
          <Select value="any" disabled>
            <SelectTrigger aria-label={t('select_spotlight_mode')} size="sm" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{t('spotlight_where_any')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <ListButton icon={panelIcons.spotlight} reason={reason('anyone')}>
          {t('btn_overlap_spotlight')}
        </ListButton>
        <label className="flex items-center gap-2 px-1 text-small text-muted-foreground">
          <input type="checkbox" disabled />
          <span>{t('label_check_instant_overlap')}</span>
          <span className="ms-auto rounded-full border border-border px-1.5 text-meta">
            {t('app_soon')}
          </span>
        </label>
      </ListGroup>
      <ListGroup title={t('title_tools_views')}>
        <NewViewTool reason={reason('publisher', true)} />
        <AddLocalFilesButton reason={inProject ? undefined : t('app_tool_need_project')} />
      </ListGroup>
      <ListGroup title={t('title_tools_sources')}>
        <ListButton icon={I.overlap} reason={reason('publisher')}>
          {t('btn_source_overlap_utilities')}
        </ListButton>
        <ListButton icon={I.settings} reason={reason('publisher')}>
          {t('btn_edit_source_settings')}
        </ListButton>
        <ListButton icon={I.metadata} reason={reason('publisher')}>
          {t('btn_edit_source_metadata')}
        </ListButton>
        <ListButton
          icon={I.table}
          reason={reason('publisher', true)}
          onClick={() => {
            // Open already: it comes to the front.
            setSourcePickerOpen(true);
            setSourcePickerFocus((n) => n + 1);
          }}>
          {t('btn_edit_source_attributes_table')}
        </ListButton>
        {currentProject && sourcePickerOpen && (
          <SourcePickerWindow
            project={currentProject.id}
            title={t('btn_edit_source_attributes_table')}
            applyLabel={t('app_source_open_table')}
            capability="edit"
            accept={['vector', 'tabular']}
            focusRequest={sourcePickerFocus}
            onClose={() => setSourcePickerOpen(false)}
            onPick={(source, title) => {
              sourceEditorStore.open(currentProject.id, source.id, title);
              setSourcePickerOpen(false);
            }}
          />
        )}
        <ListButton
          icon={I.upload}
          reason={reason('publisher', true)}
          onClick={() => uploadManager.setOpen(true)}>
          {t('btn_add_source')}
        </ListButton>
        <ListButton icon={I.rebuild} reason={reason('root')}>
          {t('btn_rebuild_geoserver')}
        </ListButton>
        <ListButton icon={I.restyle} reason={reason('root')}>
          {t('btn_rebuild_geoserver_recalc_style')}
        </ListButton>
        <ListButton icon={I.add} reason={reason('root')}>
          {t('btn_join_editor_new')}
        </ListButton>
        <ListButton icon={I.settings} reason={reason('root')}>
          {t('btn_join_editor')}
        </ListButton>
      </ListGroup>
      <ProjectTools reason={reason} />
      <ListGroup title={t('title_utilities')}>
        <ListButton icon={panelIcons.urlMirror} reason={reason('anyone')}>
          {t('tool_mirror_toolbox_btn')}
        </ListButton>
        <ListButton icon={panelIcons.clearCache} reason={reason('anyone')}>
          {t('btn_clear_cache')}
        </ListButton>
        <ListButton icon={panelIcons.resetPanels} onClick={onResetLayout}>
          {t('btn_reset_panel_size')}
        </ListButton>
        <ListButton icon={panelIcons.apiKey} onClick={() => setApiOpen(true)}>
          {t('search_show_api_config')}
        </ListButton>
        <SearchApiDialog open={apiOpen} onOpenChange={setApiOpen} />
        <ListButton icon={panelIcons.users} reason={usersReason} onClick={() => setUsersOpen(true)}>
          {t('app_users_manage')}
        </ListButton>
        {usersOpen && !usersReason && <UsersWindow onClose={() => setUsersOpen(false)} />}
      </ListGroup>
      <section aria-labelledby="mx-toolbox-theme" className="flex flex-col gap-1">
        <h3 id="mx-toolbox-theme" className="text-body">
          {t('title_settings_colors')}
        </h3>
        <div className="flex flex-col gap-1 rounded-sm border border-border bg-muted p-1">
          <div className="flex items-center justify-between gap-2 px-1 text-small">
            <span>{t('app_theme_choose')}</span>
            <Select
              value={preference}
              onValueChange={(v) => {
                if (isPreference(v)) setPreference(v);
              }}>
              <SelectTrigger aria-label={t('app_theme_choose')} size="sm" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">{t('app_theme_follow_system')}</SelectItem>
                {THEME_IDS.map((id) => {
                  const label = getTheme(id).label;
                  return (
                    <SelectItem key={id} value={id}>
                      {label[language] ?? label.en ?? id}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <ListButton icon={panelIcons.themeManager} reason={reason('anyone')}>
            {t('mx_theme_open_manager')}
          </ListButton>
        </div>
      </section>
      <p className="text-meta text-muted-foreground">
        {t('app_version')} <span className="text-primary">{VERSION}</span>
      </p>
    </div>
  );
}

/**
 * Project tools (legacy `tools_project_main.R`): adding a project (project
 * creators), external views (publishers), roles, tile report, invitations,
 * settings and the views list state (admins).
 */
function ProjectTools({ reason }: { reason: (need: Need, ready?: boolean) => string | undefined }) {
  const { t } = useI18n();
  const { current } = useOptionalProjects();
  const store = useOptionalProjectStore();
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [stateOpen, setStateOpen] = useState(false);
  const creating = reason('creator', true);
  const admin = reason('admin', true);
  return (
    <ListGroup title={t('title_tools_admin_project')}>
      <ListButton
        icon={panelIcons.addProject}
        reason={creating}
        onClick={() => setCreateOpen(true)}>
        {t('btn_show_add_project')}
      </ListButton>
      <ListButton icon={panelIcons.externalViews} reason={reason('publisher')}>
        {t('btn_show_project_external_views')}
      </ListButton>
      <ListButton icon={panelIcons.roleManager} reason={admin} onClick={() => setMembersOpen(true)}>
        {t('btn_show_role_manager')}
      </ListButton>
      <ListButton icon={panelIcons.tilesReport} reason={reason('admin')}>
        {t('btn_show_tiles_report')}
      </ListButton>
      <ListButton icon={panelIcons.inviteMember} reason={admin} onClick={() => setInviteOpen(true)}>
        {t('btn_show_invite_member')}
      </ListButton>
      <ListButton
        icon={panelIcons.projectSettings}
        reason={admin}
        onClick={() => setSettingsOpen(true)}>
        {t('btn_show_project_config')}
      </ListButton>
      <ListButton icon={panelIcons.viewsStates} reason={admin} onClick={() => setStateOpen(true)}>
        {t('btn_show_project_views_states')}
      </ListButton>
      {!creating && <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />}
      {!admin && current && (
        <>
          <SaveListStateDialog
            projectId={current.id}
            open={stateOpen}
            onOpenChange={setStateOpen}
          />
          <InviteDialog projectId={current.id} open={inviteOpen} onOpenChange={setInviteOpen} />
          <MembersDialog
            projectId={current.id}
            open={membersOpen}
            onOpenChange={setMembersOpen}
            onSaved={() => void store?.reloadProject(current.id)}
          />
          <ProjectSettingsDialog
            projectId={current.id}
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            onSaved={() => void store?.reloadProject(current.id)}
          />
        </>
      )}
    </ListGroup>
  );
}

const noSubscribe = () => () => {};

/**
 * "Create a new view" (publishers; legacy tools_view_new.R): a type and a
 * title; created, the list reads the project again and the view's editor
 * window opens (docs/views.md, "Creating and deleting views").
 */
function NewViewTool({ reason }: { reason: string | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const views = useContext(ViewsContext);
  const { current } = useOptionalProjects();
  const session = useContext(SessionContext);
  const developer = useSyncExternalStore(session?.subscribe ?? noSubscribe, () => {
    const s = session?.getSnapshot();
    return s?.status === 'signed_in' && s.user.isDeveloper === true;
  });
  return (
    <>
      <ListButton icon={toolIcons.add} reason={reason} onClick={() => setOpen(true)}>
        {t('btn_add_view')}
      </ListButton>
      {current && (
        <NewViewDialog
          project={current.id}
          open={open}
          onOpenChange={setOpen}
          developer={developer}
          onCreated={(id) => {
            views?.reload();
            views?.editors.open(metaKey(current.id, id));
          }}
        />
      )}
    </>
  );
}
