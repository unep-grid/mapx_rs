// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbox tab (board 04): grouped list buttons, theme configuration, version.
// Tools arrive with their milestones; until then they are shown, disabled.
import { useContext, useState, useSyncExternalStore } from 'react';

import { SessionContext } from '@/auth/session';
import { panelIcons } from '@/components/icons';
import { ListButton, ListGroup } from '@/components/list-button';
import { SplitterButtons } from '@/components/splitter';
import { useI18n } from '@/i18n/context';
import { getTheme, THEME_IDS } from '@/mapx-style/themes';
import { CreateProjectDialog } from '@/projects/CreateProjectDialog';
import { InviteDialog } from '@/projects/InviteDialog';
import { MembersDialog } from '@/projects/MembersDialog';
import { ProjectSettingsDialog } from '@/projects/ProjectSettingsDialog';
import { useOptionalProjects, useOptionalProjectStore } from '@/projects/store';
import { isPreference } from '@/theme/controller';
import { useTheme } from '@/theme/useTheme';

export interface PanelResize {
  /** Id of the side panel. */
  controls: string;
  value: number;
  min: number;
  max: number;
  onValueChange: (width: number) => void;
}

export interface ToolboxTabProps {
  /** Puts the panels back to their default sizes. */
  onResetLayout: () => void;
  /** Width buttons: the single-pointer alternative to dragging the panel edge (WCAG 2.5.7); absent on sheets. */
  resize?: PanelResize;
}

const VERSION = '2.0.0-dev';

export function ToolboxTab({ onResetLayout, resize }: ToolboxTabProps) {
  const { t, language } = useI18n();
  const { preference, setPreference } = useTheme();
  return (
    <div className="flex flex-col gap-6 px-2.5 py-3">
      <ProjectTools />
      <ListGroup title={t('title_config_spotlight')}>
        <ListButton icon={panelIcons.spotlight} disabled title={t('app_coming_soon')}>
          {t('title_config_spotlight')}
        </ListButton>
      </ListGroup>
      <ListGroup title={t('title_utilities')}>
        <ListButton icon={panelIcons.urlMirror} disabled title={t('app_coming_soon')}>
          {t('tool_mirror_toolbox_btn')}
        </ListButton>
        <ListButton icon={panelIcons.clearCache} disabled title={t('app_coming_soon')}>
          {t('btn_clear_cache')}
        </ListButton>
        <ListButton icon={panelIcons.resetPanels} onClick={onResetLayout}>
          {t('btn_reset_panel_size')}
        </ListButton>
        {resize && (
          <div className="flex items-center justify-between gap-2 px-2 text-small">
            <span>{t('app_panel_resize', { panel: t('btn_panel_main') })}</span>
            <span className="flex gap-1">
              <SplitterButtons
                {...resize}
                narrowerLabel={t('app_panel_narrower', { panel: t('btn_panel_main') })}
                widerLabel={t('app_panel_wider', { panel: t('btn_panel_main') })}
              />
            </span>
          </div>
        )}
        <ListButton icon={panelIcons.apiKey} disabled title={t('app_coming_soon')}>
          {t('search_show_api_config')}
        </ListButton>
      </ListGroup>
      <section aria-labelledby="mx-toolbox-theme" className="flex flex-col gap-1">
        <h3 id="mx-toolbox-theme" className="text-body">
          {t('title_settings_colors')}
        </h3>
        <div className="flex flex-col gap-1 rounded-sm border border-input bg-surface-faded p-1">
          <label className="flex items-center justify-between gap-2 text-small">
            <span>{t('app_theme_choose')}</span>
            <select
              className="h-7 min-w-0 rounded-sm border border-input bg-background px-1 text-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              value={preference}
              onChange={(e) => {
                if (isPreference(e.target.value)) setPreference(e.target.value);
              }}
            >
              <option value="system">{t('app_theme_follow_system')}</option>
              {THEME_IDS.map((id) => {
                const label = getTheme(id).label;
                return (
                  <option key={id} value={id}>
                    {label[language] ?? label.en ?? id}
                  </option>
                );
              })}
            </select>
          </label>
          <ListButton icon={panelIcons.themeManager} disabled title={t('app_coming_soon')}>
            {t('mx_theme_open_manager')}
          </ListButton>
        </div>
      </section>
      <p className="text-meta text-muted-foreground">
        {t('app_version')} <span className="text-link">{VERSION}</span>
      </p>
    </div>
  );
}

/**
 * Project tools for signed-in users, by role in the current project (legacy
 * `tools_project_main.R`): adding a project, external views (publishers),
 * roles, tile report, invitations, settings and views list state (admins).
 * Tools of later items are shown, disabled.
 */
function ProjectTools() {
  const { t } = useI18n();
  const session = useContext(SessionContext);
  const sessionState = useSyncExternalStore(session?.subscribe ?? noSubscribe, () => session?.getSnapshot() ?? null);
  const signedIn = sessionState?.status === 'signed_in';
  const creator = sessionState?.status === 'signed_in' && sessionState.user.isProjectCreator === true;
  const [createOpen, setCreateOpen] = useState(false);
  const { current } = useOptionalProjects();
  const store = useOptionalProjectStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  if (!signedIn) return null;
  const role = current?.role ?? 'guest';
  const publisher = role === 'publisher' || role === 'admin';
  const admin = role === 'admin';
  const soon = { disabled: true, title: t('app_coming_soon') };
  return (
    <ListGroup title={t('title_tools_admin_project')}>
      {/* Legacy: shown to every signed-in user, disabled for those who may not create. */}
      <ListButton icon={panelIcons.addProject} disabled={!creator} onClick={() => setCreateOpen(true)}>
        {t(creator ? 'btn_show_add_project' : 'btn_show_add_project_disabled')}
      </ListButton>
      {creator && <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />}
      {publisher && (
        <ListButton icon={panelIcons.externalViews} {...soon}>
          {t('btn_show_project_external_views')}
        </ListButton>
      )}
      {admin && current && (
        <>
          <ListButton icon={panelIcons.roleManager} onClick={() => setMembersOpen(true)}>
            {t('btn_show_role_manager')}
          </ListButton>
          <ListButton icon={panelIcons.tilesReport} {...soon}>
            {t('btn_show_tiles_report')}
          </ListButton>
          <ListButton icon={panelIcons.inviteMember} onClick={() => setInviteOpen(true)}>
            {t('btn_show_invite_member')}
          </ListButton>
          <ListButton icon={panelIcons.projectSettings} onClick={() => setSettingsOpen(true)}>
            {t('btn_show_project_config')}
          </ListButton>
          <ListButton icon={panelIcons.viewsStates} {...soon}>
            {t('btn_show_project_views_states')}
          </ListButton>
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
