// SPDX-License-Identifier: GPL-3.0-or-later
// The side panel (board 05, region 1): a floating card at the top left with
// the project title, login and language, and three tabs: Project's views,
// Toolbox, Catalog. User-resizable on desktop; a full sheet on narrow screens.
import { useId, useState } from 'react';

import { LoginButton } from '@/auth/LoginButton';
import { panelIcons } from '@/components/icons';
import { Splitter } from '@/components/splitter';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n } from '@/i18n/context';
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher';
import { focusRing } from '@/lib/focus';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { ProjectBrowser } from '@/projects/ProjectBrowser';
import { ViewsPanel } from '@/views/ViewsPanel';

import { PANEL_MIN } from './layout';
import { CatalogTab } from '@/search/CatalogTab';
import { ToolboxTab } from './ToolboxTab';

export interface MainPanelProps {
  id: string;
  /** Project title, shown upper case (board 02). */
  project: string;
  width: number;
  maxWidth: number;
  onWidthChange: (width: number) => void;
  /** Narrow screens: a full sheet, no resizing. */
  sheet: boolean;
  onResetLayout: () => void;
}

/** Tabs: icon and label side by side; stacked on a panel of 469 px or less (as MapX), smaller below 24 rem, long words broken. */
const tabClass =
  'text-center whitespace-normal [overflow-wrap:anywhere] @max-[470px]:flex-col @max-[470px]:gap-0.5 @max-sm:text-small';

/** Header button (mx_panel.less): rounded 10, contrast on hover. */
const rowButton = cn(
  'inline-flex min-h-9 items-center justify-center gap-2.5 rounded-lg p-[7.5px] text-body text-foreground hover:bg-surface-contrast',
  focusRing,
);

export function MainPanel({
  id,
  project,
  width,
  maxWidth,
  onWidthChange,
  sheet,
  onResetLayout,
}: MainPanelProps) {
  const { t } = useI18n();
  /** The Catalog tab was opened once: kept mounted from then on. */
  const [catalogSeen, setCatalogSeen] = useState(false);
  /** The Toolbox opened once: kept mounted (its windows stay open across tabs). */
  const [toolsSeen, setToolsSeen] = useState(false);
  const titleId = useId();
  const ProjectsIcon = panelIcons.projects;
  const HomeIcon = panelIcons.home;
  const ViewsIcon = panelIcons.views;
  const ToolsIcon = panelIcons.toolbox;
  const CatalogIcon = panelIcons.catalog;

  return (
    // The resize handle straddles the panel's edge, half over the map: it
    // must not cover the panel's own controls (the projects button).
    <div className={cn('relative h-full', sheet ? 'w-full' : 'w-fit')}>
      <section
        id={id}
        aria-labelledby={titleId}
        data-slot="main-panel"
        className={cn(
          cardClass,
          '@container pointer-events-auto relative flex min-h-0 flex-col overflow-hidden',
          sheet ? 'h-full w-full' : 'h-full',
        )}
        style={sheet ? undefined : { width }}>
        <div className="bg-surface-faded">
          <header className="grid grid-cols-[40px_1fr_40px] items-center gap-1 px-1 pt-1">
            {/* The panel handle sits over this corner (Shell). */}
            <span aria-hidden="true" />
            {/* Title underlined from 20 % to 80 % of the panel (mx_panel.less). */}
            <h1
              id={titleId}
              className="relative flex min-w-0 items-center justify-center gap-2.5 py-[7.5px] text-title uppercase after:absolute after:inset-x-[20%] after:bottom-0 after:border-b after:border-border">
              <HomeIcon aria-hidden="true" className="size-5 text-link" />
              <span className="truncate">{project}</span>
            </h1>
            <ProjectBrowser>
              <button
                type="button"
                aria-label={t('project_list')}
                title={t('project_list')}
                className={cn(rowButton, 'justify-center')}>
                <ProjectsIcon aria-hidden="true" className="size-4" />
              </button>
            </ProjectBrowser>
          </header>
          <div className="grid grid-cols-2 items-center gap-2.5 p-[5px]">
            <LoginButton className={rowButton} />
            <LanguageSwitcher className={rowButton} />
          </div>
        </div>
        <Tabs
          defaultValue="views"
          onValueChange={(v) => {
            if (v === 'catalog') setCatalogSeen(true);
            if (v === 'tools') setToolsSeen(true);
          }}
          className="flex min-h-0 flex-1 flex-col gap-0">
          <TabsList aria-label={t('btn_panel_main')}>
            <TabsTrigger value="views" className={tabClass}>
              <ViewsIcon aria-hidden="true" />
              <span data-slot="tab-label">{t('btn_tab_views')}</span>
            </TabsTrigger>
            <TabsTrigger value="tools" className={tabClass}>
              <ToolsIcon aria-hidden="true" />
              <span data-slot="tab-label">{t('btn_tab_tools')}</span>
            </TabsTrigger>
            <TabsTrigger value="catalog" className={tabClass}>
              <CatalogIcon aria-hidden="true" />
              <span data-slot="tab-label">{t('btn_tab_search')}</span>
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="views"
            className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
            <ViewsPanel />
          </TabsContent>
          <TabsContent
            value="tools"
            forceMount={toolsSeen || undefined}
            className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
            <ToolboxTab onResetLayout={onResetLayout} />
          </TabsContent>
          {/* Kept once opened: its query, filters and results stay (legacy). */}
          <TabsContent
            value="catalog"
            forceMount={catalogSeen || undefined}
            className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
            <CatalogTab />
          </TabsContent>
        </Tabs>
      </section>
      {!sheet && (
        <Splitter
          aria-label={t('app_panel_resize', { panel: t('btn_panel_main') })}
          controls={id}
          value={width}
          min={PANEL_MIN}
          max={maxWidth}
          onValueChange={onWidthChange}
          side="start"
          steps={{
            narrower: t('app_panel_narrower', { panel: t('btn_panel_main') }),
            wider: t('app_panel_wider', { panel: t('btn_panel_main') }),
          }}
          className="pointer-events-auto absolute inset-y-0 -end-3"
        />
      )}
    </div>
  );
}
