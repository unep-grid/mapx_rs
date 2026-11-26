// SPDX-License-Identifier: GPL-3.0-or-later
// The side panel (board 05, region 1): a floating card at the top left with
// the project title, login and language, and three tabs: Project's views,
// Toolbox, Catalog. User-resizable on desktop; a full sheet on narrow screens.
import { useId } from 'react';

import { panelIcons } from '@/components/icons';
import { Splitter } from '@/components/splitter';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n } from '@/i18n/context';
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher';
import { focusRing } from '@/lib/focus';
import { cardClass } from '@/lib/surface';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ViewsPanel } from '@/views/ViewsPanel';

import { PANEL_MIN } from './layout';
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

/** Tabs: icon and label side by side; on a narrow panel (container < 24 rem) stacked, smaller, long words broken. */
const tabClass = 'text-center whitespace-normal [overflow-wrap:anywhere] @max-sm:flex-col @max-sm:gap-0.5 @max-sm:text-small';

const rowButton = cn(
  'inline-flex min-h-7 items-center gap-1.5 rounded-sm px-1.5 text-control text-foreground transition-colors hover:bg-accent',
  focusRing,
);

export function MainPanel({ id, project, width, maxWidth, onWidthChange, sheet, onResetLayout }: MainPanelProps) {
  const { t } = useI18n();
  const titleId = useId();
  const later = () => toast({ title: t('app_coming_soon') });
  const ProjectsIcon = panelIcons.projects;
  const HomeIcon = panelIcons.home;
  const LoginIcon = panelIcons.login;
  const ViewsIcon = panelIcons.views;
  const ToolsIcon = panelIcons.toolbox;
  const CatalogIcon = panelIcons.catalog;

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-slot="main-panel"
      className={cn(cardClass, '@container pointer-events-auto relative flex min-h-0 flex-col overflow-hidden', sheet ? 'h-full w-full' : 'h-full')}
      style={sheet ? undefined : { width }}
    >
      <header className="grid grid-cols-[40px_1fr_40px] items-center gap-1 px-1 pt-1">
        {/* The panel handle sits over this corner (Shell). */}
        <span aria-hidden="true" />
        <h1 id={titleId} className="flex items-center justify-center gap-2 text-title uppercase">
          <HomeIcon aria-hidden="true" className="size-5 text-link" />
          {project}
        </h1>
        <button type="button" aria-label={t('ui_project')} title={t('ui_project')} onClick={later} className={cn(rowButton, 'justify-center')}>
          <ProjectsIcon aria-hidden="true" className="size-4" />
        </button>
      </header>
      <div className="grid grid-cols-2 items-center justify-items-center gap-2 px-2 py-1.5">
        <button type="button" className={rowButton} onClick={later}>
          <LoginIcon aria-hidden="true" className="size-4" />
          {t('login_label')}
        </button>
        <LanguageSwitcher />
      </div>
      <Tabs defaultValue="views" className="flex min-h-0 flex-1 flex-col gap-0">
        <TabsList aria-label={t('btn_panel_main')} className="border-b border-input">
          <TabsTrigger value="views" className={tabClass}>
            <ViewsIcon aria-hidden="true" />
            {t('btn_tab_views')}
          </TabsTrigger>
          <TabsTrigger value="tools" className={tabClass}>
            <ToolsIcon aria-hidden="true" />
            {t('btn_tab_tools')}
          </TabsTrigger>
          <TabsTrigger value="catalog" className={tabClass}>
            <CatalogIcon aria-hidden="true" />
            {t('btn_tab_search')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="views" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          <ViewsPanel />
        </TabsContent>
        <TabsContent value="tools" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
          <ToolboxTab
            onResetLayout={onResetLayout}
            resize={sheet ? undefined : { controls: id, value: width, min: PANEL_MIN, max: maxWidth, onValueChange: onWidthChange }}
          />
        </TabsContent>
        <TabsContent value="catalog" className="min-h-0 flex-1 overflow-y-auto data-[state=inactive]:hidden">
          <div className="flex flex-col gap-3 px-2.5 py-3">
            <Input type="search" aria-label={t('btn_tab_search')} placeholder={t('app_catalog_placeholder')} disabled />
            <p className="text-small text-muted-foreground">{t('app_catalog_later')}</p>
          </div>
        </TabsContent>
      </Tabs>
      {!sheet && (
        <Splitter
          aria-label={t('app_panel_resize', { panel: t('btn_panel_main') })}
          controls={id}
          value={width}
          min={PANEL_MIN}
          max={maxWidth}
          onValueChange={onWidthChange}
          side="start"
          className="absolute inset-y-0 end-0"
        />
      )}
    </section>
  );
}
