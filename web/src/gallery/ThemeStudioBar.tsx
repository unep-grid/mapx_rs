// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Sticky Theme Studio Bar for /gallery: switches across all 8 MapX themes
 * (classic, color, tree, water × light, dark) via direct selection or the
 * 3 MapX theme flags (dark, vegetation, water), and filters gallery sections.
 */
import { controlIcons } from '@/components/icons';
import { IconButton } from '@/components/icon-button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { isThemeId, listThemes, type ThemeFlags } from '@/mapx-style/themes';
import { useTheme } from '@/theme/useTheme';

const ALL_THEMES = listThemes();

const FLAG_BUTTONS: {
  flag: keyof ThemeFlags;
  label: string;
  icon: keyof typeof controlIcons;
}[] = [
  { flag: 'dark', label: 'Toggle dark theme', icon: 'dark' },
  { flag: 'tree', label: 'Toggle vegetation theme', icon: 'vegetation' },
  { flag: 'water', label: 'Toggle water theme', icon: 'water' },
];

export interface ThemeStudioBarProps {
  query: string;
  onQueryChange: (q: string) => void;
}

export function ThemeStudioBar({ query, onQueryChange }: ThemeStudioBarProps) {
  const { id, theme, setPreference, toggle } = useTheme();

  return (
    <header
      aria-label="Theme studio controls"
      className={cn(cardClass, 'sticky top-0 z-20 flex flex-wrap items-center gap-3 px-4 py-2.5')}>
      <div className="flex items-baseline gap-2 pe-2">
        <span className="text-title">MapX UI Gallery</span>
        <span className="font-mono text-meta text-muted-foreground">{theme.id}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={id}
          onValueChange={(v) => {
            if (isThemeId(v)) setPreference(v);
          }}>
          <SelectTrigger aria-label="Select MapX theme" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ALL_THEMES.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    data-mx-theme={t.id}
                    className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border border-border bg-background">
                    <span className="size-1.5 rounded-full bg-foreground" />
                  </span>
                  <span>{t.label.en ?? t.id}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div role="group" aria-label="Theme flags" className="flex items-center gap-1">
          {FLAG_BUTTONS.map(({ flag, label, icon }) => {
            const Icon = controlIcons[icon];
            return (
              <IconButton
                key={flag}
                aria-label={label}
                aria-pressed={theme[flag]}
                title={`${label} (${theme[flag] ? 'on' : 'off'})`}
                onClick={() => toggle(flag)}>
                <Icon aria-hidden="true" className="size-4" />
              </IconButton>
            );
          })}
        </div>
      </div>

      <div className="ms-auto min-w-48 flex-1 sm:max-w-64">
        <Input
          type="search"
          aria-label="Filter gallery components"
          placeholder="Filter components…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </div>
    </header>
  );
}
