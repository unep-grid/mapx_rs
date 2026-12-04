// SPDX-License-Identifier: GPL-3.0-or-later
import { Info, Menu } from 'lucide-react';
import { useId, useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import {
  type DashboardLayout,
  DashboardPanel,
  WidgetCard,
  type WidgetHeight,
  type WidgetWidth,
} from './dashboard';
import { IconButton } from './icon-button';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Slider } from './ui/slider';

interface SampleWidget {
  id: string;
  kind: 'controls' | 'bar' | 'series' | 'stat' | 'notice';
  width: WidgetWidth;
  height: WidgetHeight;
}

const PRESETS: readonly SampleWidget[] = [
  { id: 'w-controls', kind: 'controls', width: 'full', height: 'xs' },
  { id: 'w-bar', kind: 'bar', width: 'md', height: 'sm' },
  { id: 'w-series', kind: 'series', width: 'md', height: 'sm' },
  { id: 'w-stat', kind: 'stat', width: 'sm', height: 'sm' },
  { id: 'w-notice', kind: 'notice', width: 'md', height: 'auto' },
];

function InteractiveDashboard() {
  const id = useId();
  const [open, setOpen] = useState(true);
  const [layout, setLayout] = useState<DashboardLayout>('fit');
  const [widgets, setWidgets] = useState<SampleWidget[]>(() => PRESETS.slice(0, 3));
  const [param, setParam] = useState('chlorophyll');
  const [year, setYear] = useState([2026]);

  const toggleWidget = (preset: SampleWidget) => {
    setWidgets((curr) =>
      curr.some((w) => w.id === preset.id)
        ? curr.filter((w) => w.id !== preset.id)
        : [...curr, preset],
    );
  };

  return (
    <div className="flex flex-col gap-4" {...sid('dashboard/interactive')}>
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => {
          const active = widgets.some((w) => w.id === p.id);
          return (
            <Button
              key={p.id}
              type="button"
              variant={active ? 'primary' : 'default'}
              onClick={() => toggleWidget(p)}>
              {active ? `Remove ${p.kind}` : `Add ${p.kind}`}
            </Button>
          );
        })}
        <Select value={layout} onValueChange={(v) => setLayout(v as DashboardLayout)}>
          <SelectTrigger aria-label="Dashboard layout" className="ms-auto w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fit">Fit content</SelectItem>
            <SelectItem value="half-width">Half width</SelectItem>
            <SelectItem value="half-height">Half height</SelectItem>
            <SelectItem value="full">Full width</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex justify-end rounded-md border border-border bg-muted p-4">
        <DashboardPanel
          id={id}
          label="Dashboard"
          open={open}
          onOpenChange={setOpen}
          count={widgets.length}
          layout={layout}
          className="w-full">
          {widgets.map((w) => {
            if (w.kind === 'controls') {
              return (
                <WidgetCard key={w.id} width={w.width} height={w.height}>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-small text-muted-foreground">Parameter:</span>
                    <Select value={param} onValueChange={setParam}>
                      <SelectTrigger aria-label="Parameter" className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="chlorophyll">Total Chlorophyll</SelectItem>
                        <SelectItem value="nitrate">Nitrate</SelectItem>
                        <SelectItem value="oxygen">Dissolved Oxygen</SelectItem>
                      </SelectContent>
                    </Select>
                    <span className="text-small text-muted-foreground">Year:</span>
                    <div className="w-28">
                      <Slider
                        aria-label="Year"
                        min={2020}
                        max={2026}
                        step={1}
                        value={year}
                        onValueChange={setYear}
                      />
                    </div>
                    <span className="font-mono text-small tabular-nums">{year[0]}</span>
                  </div>
                </WidgetCard>
              );
            }
            if (w.kind === 'bar') {
              return (
                <WidgetCard
                  key={w.id}
                  title="Mercury Emissions by Sector [kg]"
                  subtitle="Greenland (3 kg)"
                  width={w.width}
                  height={w.height}
                  actions={
                    <IconButton aria-label="Widget menu">
                      <Menu aria-hidden="true" className="size-4" />
                    </IconButton>
                  }>
                  <div className="flex flex-1 flex-col justify-center gap-2 text-meta">
                    <div className="flex items-center gap-2">
                      <span className="w-28 truncate text-muted-foreground">Waste products</span>
                      <div className="h-2.5 w-3/4 rounded-xs bg-view-vt" />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-28 truncate text-muted-foreground">Cement</span>
                      <div className="h-2.5 w-1/4 rounded-xs bg-view-rt" />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-28 truncate text-muted-foreground">Refining</span>
                      <div className="h-2.5 w-1/6 rounded-xs bg-view-sm" />
                    </div>
                  </div>
                </WidgetCard>
              );
            }
            if (w.kind === 'series') {
              return (
                <WidgetCard
                  key={w.id}
                  title={`Chlorophyll Concentration (${year[0]})`}
                  subtitle="Danish Exclusive Economic Zone"
                  width={w.width}
                  height={w.height}
                  actions={
                    <>
                      <IconButton aria-label="Widget info">
                        <Info aria-hidden="true" className="size-4" />
                      </IconButton>
                      <IconButton aria-label="Widget menu">
                        <Menu aria-hidden="true" className="size-4" />
                      </IconButton>
                    </>
                  }>
                  <div className="flex flex-1 items-end gap-1.5 pt-2">
                    {[25, 40, 85, 55, 70, 45, 60].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-t-xs bg-primary"
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                </WidgetCard>
              );
            }
            if (w.kind === 'notice') {
              return (
                <WidgetCard
                  key={w.id}
                  title="Water quality"
                  subtitle="Lake Geneva stations"
                  width={w.width}
                  height={w.height}
                  notice="This widget was made for the previous MapX and does not run in this version."
                />
              );
            }
            return (
              <WidgetCard
                key={w.id}
                title="Active fires"
                subtitle="Mauritania"
                width={w.width}
                height={w.height}>
                <p className="mt-auto text-title tabular-nums">1,428</p>
                <p className="text-meta text-muted-foreground">Cumulative count</p>
              </WidgetCard>
            );
          })}
        </DashboardPanel>
      </div>
    </div>
  );
}

export default defineEntry({
  id: 'dashboard',
  name: 'Dashboard & widgets',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/dashboard.tsx',
  purpose:
    'Bottom-end attached dashboard panel that grows and retracts as active views add or remove variable-sized widget cards.',
  use: [
    'View dashboards hosting charts (ECharts, D3), tables, KPI cards, and inline parameter controls.',
  ],
  dontUse: [
    'Editors or full attribute tables: use FloatingWindow.',
    'Single-click feature inspection: use FeaturePopup.',
  ],
  a11y: [
    'Attached PanelHandle exposes aria-expanded, aria-controls, and the active widget count when closed.',
    'Each WidgetCard is a semantic article with optional heading; an error is an alert, a notice (why it shows nothing) a note.',
    'Without widgets there is no handle: it appears with the first one.',
  ],
  tokens: ['surface-transparent', 'background (card)', 'shadow', 'ring (focus)'],
  decision: {
    choice:
      'Pure UI primitives (`DashboardPanel` + `WidgetCard`) built on the attached-panel grammar and CSS Grid (`grid-auto-flow: dense`), driven by the runtime in `web/src/dashboard/` (built-in widgets declared by view types).',
    why: 'Its handle merges with it at the bottom end corner exactly as the map controls do (transparent surface) while supporting mixed widget sizes without a JS masonry library.',
  },
  exports: [
    'DashboardLayout',
    'WidgetWidth',
    'WidgetHeight',
    'DashboardPanelProps',
    'DashboardPanel',
    'WidgetCardProps',
    'WidgetCard',
    'WidgetHeaderActions',
  ],
  examples: [
    {
      id: 'interactive',
      title: 'Interactive dashboard: add/remove widgets and switch layouts',
      render: () => <InteractiveDashboard />,
    },
  ],
});
