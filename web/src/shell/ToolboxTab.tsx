// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbox tab (board 04): grouped list buttons, theme configuration, version.
// Tools arrive with their milestones; until then they are shown, disabled.
import { panelIcons } from '@/components/icons';
import { ListButton, ListGroup } from '@/components/list-button';
import { SplitterButtons } from '@/components/splitter';
import { useI18n } from '@/i18n/context';
import { getTheme, THEME_IDS } from '@/mapx-style/themes';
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
