<!-- Generated from web/src/**/*.gallery.tsx by web/src/gallery/entries.test.tsx:
     do not edit; change the entries and run `npm run gallery:md -w web`. -->

# MapX UI Gallery

The grammar of the MapX interface: every element the app may use, what it is
for, when not to use it, and how it looks and behaves. Live at `/gallery`
(`npm run gallery -w web`; the sun / moon button switches the theme). Rules:

- Build screens only from these elements. A missing element is added to the
  library (`web/src/components/`) with its gallery entry first, then used.
- Never restyle an element in a feature, never copy one: one window, one action
  button, one header button, one notice.
- `migrating` entries name their target in the decision; `deprecated` ones are
  not used in new code.

## Foundations

### Colour

File `index.css`, status **stable**, board 01, 06, live at `/gallery#colour`.

The MapX theme colours, by role: never a hex value in a component.

**Use for**

- Tailwind theme names (bg-background, text-muted-foreground, border-input, ring…) mapped to --mx_ui_* in index.css.

**Do not use for**

- Hex or rgb values, Tailwind palette classes: the tokens-only test fails.
- A new colour: themes come from @unep-grid/mapx-style (D-14, D-15).

**Accessibility**

- Every theme (colour, classic, tree, water; light and dark) maps the same roles.
- Contrast of faded text is a known gap (deferred).

**Tokens**: `--mx_ui_*`, `--color-* (index.css @theme)`

**Decision**: Roles, not colours: components name a role, themes fill it. _Why:_ Eight MapX themes switch at run time; a hard-coded colour breaks seven of them.

**Exports**: 

**Example: Roles of the current theme**

```tsx
<ul className="grid gap-2 sm:grid-cols-2">
  {SWATCHES.map(([cls, name, role]) => (
    <li key={name} className="flex items-center gap-3">
      <span aria-hidden="true" className={`size-8 shrink-0 rounded-md border ${cls}`} />
      <span className="flex flex-col">
        <span className="font-mono text-small">{name}</span>
        <span className="text-meta text-muted-foreground">{role}</span>
      </span>
    </li>
  ))}
</ul>
```

### Icons

File `components/icons.ts`, status **stable**, board 03, live at `/gallery#icons`.

lucide icons, named by their MapX role in components/icons.ts.

**Use for**

- Import the role (controlIcons.zoomIn, viewActionIcons.table), never a lucide name in a feature.

**Do not use for**

- Another icon set or an inline SVG in a feature.
- An icon without a name next to it or an aria-label.

**Accessibility**

- Icons are decorative (aria-hidden); the button or text around them carries the name.

**Tokens**: `currentColor`

**Decision**: One icon map by role. _Why:_ Board 03: the same meaning keeps the same icon everywhere.

**Exports**: `LucideIcon`, `controlIcons`, `uploadIcons`, `noteIcons`, `badgeIcons`, `projectIcons`, `filterIcons`, `panelIcons`, `toolIcons`, `catalogIcons`, `viewActionIcons`

**Example: Every icon, by role**

```tsx
<div className="flex flex-col gap-4">
  {Object.entries(SETS).map(([set, icons]) => (
    <section key={set} className="flex flex-col gap-1.5">
      <h4 className="font-mono text-meta text-muted-foreground">{set}</h4>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {Object.entries(icons).map(([name, Icon]) => (
          <li key={name} className="flex items-center gap-1.5 text-meta">
            <Icon aria-hidden="true" className="size-4" />
            {name}
          </li>
        ))}
      </ul>
    </section>
  ))}
</div>
```

### Typography

File `index.css`, status **stable**, board 02, live at `/gallery#typography`.

Noto Sans in one weight; hierarchy from size, case and the faded colour only.

**Use for**

- text-title: window and panel titles. text-body: content and labels in lists.
- text-small: secondary text, labels of form fields. text-meta: version, counts, code labels.
- text-control: buttons. text-attribution: map attribution.

**Do not use for**

- Bold or other weights: hierarchy comes from size and colour (board 02).
- Arbitrary sizes (text-[17px]): only the scale.

**Accessibility**

- Self-hosted Noto faces per script (unicode-range): every UI language renders.
- Faded text is below AA (deferred, docs/design.md).

**Tokens**: `text-title 18.77`, `text-body 14.44`, `text-control 14`, `text-small 13`, `text-attribution 12`, `text-meta 11.7`, `muted-foreground (faded)`

**Decision**: One family, one weight, six measured sizes. _Why:_ Measured from the live legacy app (board 02).

**Exports**: 

**Example: The scale**

States: `type/title`, `type/body`, `type/control`, `type/small`, `type/attribution`, `type/meta`, `type/faded`, `type/link`, `type/scripts`

```tsx
<Row label="Size, case and faded colour" className="flex-col items-start gap-2">
  <p className="text-title uppercase" {...sid('type/title')}>
    Home
  </p>
  <p className="text-body" {...sid('type/body')}>
    The World Database on Protected Areas — body 14.44 / 20.6
  </p>
  <p className="text-control" {...sid('type/control')}>
    Toggle dark theme — control 14 / 20
  </p>
  <p className="text-small" {...sid('type/small')}>
    The biodiversity hotspots are regions… — small 13 / 18.6
  </p>
  <p className="text-attribution" {...sid('type/attribution')}>
    © UNEP/GRID MapX | © OpenStreetMap contributors — attribution 12 / 20
  </p>
  <p className="text-meta" {...sid('type/meta')}>
    Version 1.14.3 — meta 11.7 / 16.7
  </p>
  <p className="text-small text-muted-foreground" {...sid('type/faded')}>
    Filter views within current project… — faded text
  </p>
  <a className="text-small text-link" href="#typography" {...sid('type/link')}>
    Version 1.14.3 — link
  </a>
  <p className="flex flex-wrap gap-4 text-body" {...sid('type/scripts')}>
    <span lang="en">Protected areas</span>
    <span lang="ru">Охраняемые территории</span>
    <span lang="zh">保护区</span>
    <span lang="ar" dir="rtl">
      المناطق المحمية
    </span>
    <span lang="bn">সংরক্ষিত এলাকা</span>
    <span lang="hy">Պահպանվող տարածքներ</span>
  </p>
</Row>
```

## Map grammar

### Feature popup

File `components/feature-popup.tsx`, status **stable**, board 04, 05, live at `/gallery#feature-popup`.

After a map click: one block per active view with the attributes of the features under it.

**Use for**

- Map clicks on vector views.

**Do not use for**

- Browsing all features: the attribute table window.

**Accessibility**

- A named region; empty values read as "[ No value ]".

**Tokens**: `card`, `muted-foreground (empty)`

**Decision**: One block per view, in the view order. _Why:_ Board 04 map popup.

**Exports**: `PopupBlock`, `FeaturePopupProps`, `FeaturePopup`

**Example: One block per active view**

States: `feature-popup/values`

```tsx
<div {...sid('feature-popup/values')}>
  <FeaturePopup
    label="Feature information"
    noValue="[ No value ]"
    blocks={[
      { id: 'a', title: 'iceland numeric test', attributes: [] },
      {
        id: 'b',
        title: 'bateaux',
        attributes: [
          ['name', 'Lac Léman'],
          ['area', '580 km²'],
        ],
      },
      { id: 'c', title: 'two squares', attributes: [] },
    ]}
  />
</div>
```

### List button

File `components/list-button.tsx`, status **stable**, board 04 (Toolbox), live at `/gallery#list-button`.

A full-width row, label first and icon last, in a titled group: the Toolbox grammar.

**Use for**

- Tools and utilities in lists; navigation lists (this gallery).
- A tool not available here: reason ("Soon", "Admins").

**Do not use for**

- A single action in a form or footer: Button.

**Accessibility**

- A button named by its label; an unavailable one stays focusable (aria-disabled) and is named by its label then its reason ("Manage users Admins": label in name, WCAG 2.5.3).
- aria-current marks the current item of a navigation list.

**Tokens**: `border-input`, `background`, `accent (hover)`, `surface-faded (group)`

**Decision**: Unavailable tools are listed with a reason, never hidden. _Why:_ Everyone learns where a tool lives and who may use it (Toolbox lists every legacy tool).

**Exports**: `ListButtonProps`, `ListButton`, `ListLinkProps`, `ListLink`, `ListGroup`

**Example: Rest, hover, focus, disabled, unavailable with a reason, group**

States: `list-button/rest`, `list-button/hover`, `list-button/focus`, `list-button/disabled`, `list-button/group`

```tsx
<Row label="States" className="max-w-md flex-col items-stretch">
  <ListButton icon={panelIcons.urlMirror} {...sid('list-button/rest')}>
    URL Mirror helper
  </ListButton>
  <ListButton
    icon={panelIcons.clearCache}
    {...forced('hover')}
    {...sid('list-button/hover')}>
    Clear cached data
  </ListButton>
  <ListButton
    icon={panelIcons.resetPanels}
    {...forced('focus-visible')}
    {...sid('list-button/focus')}>
    Reset default panel sizes
  </ListButton>
  <ListButton icon={panelIcons.apiKey} disabled {...sid('list-button/disabled')}>
    Get search API key and configuration
  </ListButton>
  <ListButton icon={panelIcons.apiKey} reason="Admins">
    Manage users
  </ListButton>
  <div {...sid('list-button/group')}>
    <ListGroup title="Utilities">
      <ListButton icon={panelIcons.urlMirror}>URL Mirror helper</ListButton>
      <ListButton icon={panelIcons.clearCache}>Clear cached data</ListButton>
    </ListGroup>
  </div>
</Row>
```

### Map control

File `components/map-control.tsx`, status **stable**, board 03, 05, live at `/gallery#map-control`.

The 40 px round buttons over the map, in the two-column controls panel.

**Use for**

- Map tools and toggles: zoom, rotate, themes, fullscreen, globe, tools that open a window.

**Do not use for**

- Actions inside a window or panel: Button or Icon button.

**Variants**

- `rest`: An action.
- `pressed`: A toggle that is on: filled (aria-pressed).

**Accessibility**

- Named (label), a tooltip repeats it; toggles expose aria-pressed.

**Tokens**: `background`, `foreground (pressed fill)`, `shadow`

**Decision**: Controls live only in the controls panel. _Why:_ Board 05: the map keeps its edges clear.

**Exports**: `MapControlButtonProps`, `MapControlButton`, `ControlGroupProps`, `ControlGroup`

**Example: 40 px circle; filled = active toggle**

States: `map-control/rest`, `map-control/hover`, `map-control/focus`, `map-control/pressed`, `map-control/disabled`

```tsx
<Row label="Rest, hover, focus, pressed, disabled">
  <MapControlButton
    label="Zoom in"
    icon={controlIcons.zoomIn}
    {...sid('map-control/rest')}
  />
  <MapControlButton
    label="Zoom out"
    icon={controlIcons.zoomOut}
    {...forced('hover')}
    {...sid('map-control/hover')}
  />
  <MapControlButton
    label="Geocoder"
    icon={controlIcons.geocoder}
    {...forced('focus-visible')}
    {...sid('map-control/focus')}
  />
  <MapControlButton
    label="Toggle vegetation cover theme"
    icon={controlIcons.vegetation}
    pressed
    {...sid('map-control/pressed')}
  />
  <MapControlButton
    label="Map composer"
    icon={controlIcons.composer}
    disabled
    {...sid('map-control/disabled')}
  />
</Row>
```

**Example: Control group: 2 columns, 120 px, padding 10, gap 5**

States: `map-control/group`

```tsx
<ControlGroup label="Map controls" {...sid('map-control/group')}>
  <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} />
  <MapControlButton label="Zoom out" icon={controlIcons.zoomOut} />
  <MapControlButton label="Rotate the map to the left" icon={controlIcons.rotateLeft} />
  <MapControlButton label="Rotate the map to the right" icon={controlIcons.rotateRight} />
  <MapControlButton
    label="Reset the tilt and orientation of the map"
    icon={controlIcons.north}
  />
  <MapControlButton
    label="Display the app in fullscreen mode"
    icon={controlIcons.fullscreen}
  />
  <MapControlButton label="Toggle dark theme" icon={controlIcons.dark} />
  <MapControlButton label="Toggle water theme" icon={controlIcons.water} pressed />
  <MapControlButton label="Use globe mode" icon={controlIcons.globe} />
  <MapControlButton label="About" icon={controlIcons.about} />
</ControlGroup>
```

### Panel handle

File `components/panel-handle.tsx`, status **stable**, board 05, live at `/gallery#panel-handle`.

The 40 × 40 square that shows or hides one floating panel; attached, it merges with its open panel.

**Use for**

- The main panel, the controls panel, the notifications panel.

**Do not use for**

- Opening a window: a map control or a list button.

**Accessibility**

- aria-expanded and aria-controls; a counter is part of its name.

**Tokens**: `background`, `shadow`, `ring (focus)`, `radius 10`

**Decision**: One handle per floating panel, in a corner. _Why:_ Board 05 layout.

**Exports**: `PanelHandleProps`, `PanelHandle`

**Example: Closed, open, hover, focus, with a counter (static: the live ones are in the shell)**

States: `panel-handle/closed`, `panel-handle/open`, `panel-handle/hover`, `panel-handle/focus`, `panel-handle/count`

```tsx
<Specimen>
  <PanelHandle
    label="Main panel (closed)"
    icon={panelIcons.mainHandle}
    expanded={false}
    controls="gallery-main"
    {...sid('panel-handle/closed')}
  />
  <PanelHandle
    label="Main panel (open)"
    icon={panelIcons.mainHandle}
    expanded
    controls="gallery-main"
    {...sid('panel-handle/open')}
  />
  <PanelHandle
    label="Controls panel"
    icon={panelIcons.controlsHandle}
    expanded
    controls="gallery-main"
    {...forced('hover')}
    {...sid('panel-handle/hover')}
  />
  <PanelHandle
    label="Controls panel (focus)"
    icon={panelIcons.controlsHandle}
    expanded
    controls="gallery-main"
    {...forced('focus-visible')}
    {...sid('panel-handle/focus')}
  />
  <PanelHandle
    label="Notifications"
    icon={panelIcons.notifications}
    expanded={false}
    controls="gallery-main"
    count={4}
    {...sid('panel-handle/count')}
  />
</Specimen>
```

**Example: Attached: the handle and its open panel are one surface**

States: `panel-handle/attached`, `panel-handle/attached-above`

```tsx
<Specimen>
  <Row label="Attached (below), attached above">
    <div className="flex flex-col items-end" {...sid('panel-handle/attached')}>
      <PanelHandle
        label="Controls panel (attached)"
        icon={panelIcons.controlsHandle}
        expanded
        attached
        controls="gallery-main"
      />
      <ControlGroup label="Map controls (sample)" className="rounded-se-none">
        <MapControlButton label="Zoom in" icon={controlIcons.zoomIn} />
        <MapControlButton label="Zoom out" icon={controlIcons.zoomOut} />
      </ControlGroup>
    </div>
    <div
      className="flex flex-col-reverse items-start"
      {...sid('panel-handle/attached-above')}>
      <PanelHandle
        label="Notifications (attached)"
        icon={panelIcons.notifications}
        expanded
        attached
        above
        controls="gallery-main"
      />
      <div className="w-56 rounded-lg rounded-es-none bg-background p-3 text-small">
        Panel sample
      </div>
    </div>
  </Row>
</Specimen>
```

### View badges

File `components/view-item.tsx`, status **stable**, board 03, 04, live at `/gallery#view-badges`.

The small status icons of a view, after its title: public, shared, metadata, issue, editable, restricted, stats…

**Use for**

- The view item title row, in this order of meaning; a badge with an action (metadata issues) is a button.

**Do not use for**

- A status in text elsewhere: use Badge.
- Decoration: every badge says a fact about the view.

**Variants**

- `public`: Public
- `shared`: Shared
- `temporary`: Temporary
- `local`: Local
- `metadata`: Metadata
- `issue`: Metadata issue
- `editable`: Editable
- `restricted`: Restricted
- `stats`: Stats

**Anatomy**

- icon: lucide, by role (badgeIcons in components/icons.ts), 14 px.
- colour: By meaning (success, warning, link, destructive, view type colours).
- row: Muted (40 % opacity, desaturated) until the item is hovered or focused.

**Accessibility**

- Each badge is named (labels, translated); the row can describe its item (id).
- A badge with an action is a button with its name as title.

**Tokens**: `success`, `warning`, `link`, `destructive`, `view-rt, view-gj, view-cc, view-sm`

**Decision**: Badges are icons with names, muted at rest, in colour on hover: one row, one order. _Why:_ Legacy view cards showed the same icons (board 04); muted at rest, they do not compete with the title.

**Exports**: `ViewBadge`, `ViewBadgesProps`, `ViewBadges`

**Example: Every badge, with its name**

```tsx
<ul className="grid gap-2 sm:grid-cols-3">
  {ALL.map((b) => {
    const Icon = badgeIcons[b];
    return (
      <li key={b} className="flex items-center gap-2 text-small">
        <Icon aria-hidden="true" className="size-4" />
        <span className="font-mono">{b}</span>
        <span className="text-muted-foreground">{LABELS[b]}</span>
      </li>
    );
  })}
</ul>
```

**Example: A row, at rest and in a hovered item**

States: `view-badges/rest`, `view-badges/hover`

```tsx
<Row label="At rest (muted), hovered (in colour)">
  <span {...sid('view-badges/rest')}>
    <ViewBadges
      badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
      labels={LABELS}
    />
  </span>
  <span className="group/view" data-force-state="hover" {...sid('view-badges/hover')}>
    <ViewBadges
      badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
      labels={LABELS}
    />
  </span>
</Row>
```

### View item

File `components/view-item.tsx`, status **stable**, board 03, 04, live at `/gallery#view-item`.

A view in the list: ring toggle, title, badges; open, its legend, description and action bar.

**Use for**

- The views list. Reading UI of a view goes in its card: legend, description, actions, settings.

**Do not use for**

- Editing a view: its editor window, opened from the action bar.

**Anatomy**

- ring toggle: In the view type colour; thicker when on or hovered.
- badges: Muted icons with names: public, shared, metadata, issue…
- legend, description: Shown when the card is open.
- action bar: Icon actions of the view; editors open windows.

**Accessibility**

- The ring is a toggle button (aria-pressed); badges are named; the action bar is a toolbar.

**Tokens**: `view-vt, view-rt, view-gj, view-sm, view-cc`, `muted-foreground (badges)`

**Decision**: Everything to read about a view is in its card; editing opens a window. _Why:_ User, 2026-11-29: editors never inline in the list.

**Exports**: `ViewKind`, `RingToggle`, `ViewItemProps`, `ViewItem`, `ViewSection`, `LegendRule`, `ViewLegend`, `ViewDescription`, `ViewAction`, `ViewActionBar`, `LegendEntry`

**Example: Closed: ring toggle in the view type colour, title, badges**

States: `view-item/vt/off`, `view-item/vt/on`, `view-item/rt/off`, `view-item/gj/off`, `view-item/sm/off`, `view-item/cc/off`, `view-item/hover`

```tsx
<Row label="Each view type, off and on, hovered" className="flex-col items-stretch">
  {item(
    'vt',
    false,
    'The World Database on Protected Areas (WDPA)',
    ['public', 'issue', 'shared', 'metadata', 'stats'],
    'view-item/vt/off',
  )}
  {item('vt', true, 'Iceland numeric test', ['public', 'metadata'], 'view-item/vt/on')}
  {item('rt', false, 'Forest cover 2020', ['public', 'restricted'], 'view-item/rt/off')}
  {item('gj', false, 'two_squares.geojson', [], 'view-item/gj/off')}
  {item('sm', false, 'Drought in the Sahel', ['shared'], 'view-item/sm/off')}
  {item('cc', false, 'Live wildfire hotspots', ['issue'], 'view-item/cc/off')}
  <div {...forced('hover')} {...sid('view-item/hover')}>
    <ViewItem
      kind="vt"
      on={false}
      title="Hovered: thicker ring, badges in colour"
      badges={['public', 'metadata']}
      badgeLabels={BADGE_LABELS}
    />
  </div>
</Row>
```

**Example: Open: legend, description, action bar**

States: `view-item/open`

```tsx
<ViewItem
  kind="vt"
  on
  title="Geology (USGS)"
  badges={['public', 'issue', 'restricted', 'metadata', 'stats']}
  badgeLabels={BADGE_LABELS}
  {...sid('view-item/open')}>
  <ViewSection label="Legend">
    <ViewLegend
      label="Legend of Geology (USGS)"
      rules={[
        { label: 'c2-1', swatch: 'var(--mx_ui_view_rt)' },
        { label: 'qh-qp3', swatch: 'var(--mx_ui_view_vt)' },
        { label: 'qp-ng', swatch: 'var(--mx_ui_view_sm)' },
        { label: 'qp2-1', swatch: 'var(--mx_ui_view_gj)' },
        { label: 'qh', swatch: 'var(--mx_ui_view_cc)' },
      ]}
    />
  </ViewSection>
  <ViewDescription>
    Summary: Digital map showing geological units for Afghanistan, downloaded from the USGS
    website.
  </ViewDescription>
  <ViewActionBar
    label="View actions"
    actions={[
      { id: 'zoom-all', label: 'Zoom to all features', icon: viewActionIcons.zoomAll },
      { id: 'reset', label: 'Reset', icon: viewActionIcons.reset },
      { id: 'settings', label: 'Settings', icon: viewActionIcons.settings },
      { id: 'download', label: 'Download', icon: viewActionIcons.download },
      { id: 'table', label: 'Attribute table', icon: viewActionIcons.table },
    ]}
  />
</ViewItem>
```

## Actions

### Button

File `components/ui/button.tsx`, status **migrating**, board 04, live at `/gallery#button`.

The one action button: a quiet bordered rectangle with a text label.

**Use for**

- Every action with a text label: Save, Close, Create, Delete, Add, Copy link.
- Window and dialog footers, form actions, inline actions in a body.

**Do not use for**

- Icon-only actions or window title bars: use Icon button (round).
- Map controls over the map: use Map control.
- Rows of tools in a list (Toolbox): use List button.
- Navigation to another page: use a link.

**Variants**

- `default`: Every action. Quiet bordered rectangle (board 04 "Confirm").
- `primary (target)`: The one main action of a window or dialog (Save, Create): the ring-coloured border.
- `destructive`: An action that deletes or discards: the danger colour. Target: outlined, not filled.
- `secondary, outline, ghost, link`: Deprecated: being replaced by default.

**Anatomy**

- label: A verb that says what happens: "Save", not "OK".
- icon (optional): Before the label, decorative (aria-hidden).

**Accessibility**

- A real <button>; type="button" unless it submits a form.
- Focus: the 2 px ring outline (focusRing).
- Disabled: native disabled, 50 % opacity, no pointer events.

**Tokens**: `border-faded`, `bg-background`, `bg-accent (hover)`, `ring (focus)`, `text-control`

**Decision**: One action button for the whole app: default, primary and destructive only, one size. secondary, outline, ghost, link and the pill-shaped roundButtonClass are removed as screens migrate. _Why:_ Screens drifted into four button looks (pills in dialogs, filled sm in windows, ghost in toolbars). Board 04 shows one quiet bordered action; one look teaches users what is clickable.

**Exports**: `buttonVariants`, `ButtonProps`, `Button`

**Example: A footer: close and the main action**

```tsx
<div className="flex gap-2">
  <Button type="button">Close</Button>
  <Button type="button">Save</Button>
</div>
```

**Example: Every variant in every state** Hover, active and focus are drawn at rest from the component’s own classes.

States: `button/default/rest`, `button/default/hover`, `button/default/active`, `button/default/focus`, `button/default/disabled`, `button/secondary/rest`, `button/secondary/hover`, `button/secondary/active`, `button/secondary/focus`, `button/secondary/disabled`, `button/destructive/rest`, `button/destructive/hover`, `button/destructive/active`, `button/destructive/focus`, `button/destructive/disabled`, `button/outline/rest`, `button/outline/hover`, `button/outline/active`, `button/outline/focus`, `button/outline/disabled`, `button/ghost/rest`, `button/ghost/hover`, `button/ghost/active`, `button/ghost/focus`, `button/ghost/disabled`, `button/link/rest`, `button/link/hover`, `button/link/active`, `button/link/focus`, `button/link/disabled`, `button/size/sm`, `button/size/default`, `button/size/lg`

```tsx
<div className="flex flex-col gap-3">
  {VARIANTS.map((variant) => (
    <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
      {INTERACTION_STATES.map((state) => (
        <Button
          key={state}
          type="button"
          variant={variant}
          disabled={state === 'disabled'}
          {...forced(forcedState(state))}
          {...sid(`button/${variant}/${state}`)}>
          {state === 'rest' ? 'Button' : state}
        </Button>
      ))}
    </Row>
  ))}
  <Row label="Sizes, with icon">
    {(['sm', 'default', 'lg'] as const).map((size) => (
      <Button key={size} type="button" size={size} {...sid(`button/size/${size}`)}>
        <Plus aria-hidden="true" />
        {size}
      </Button>
    ))}
  </Row>
</div>
```

### Icon button

File `components/icon-button.tsx`, status **migrating**, board 03, 04, live at `/gallery#icon-button`.

The action button with an icon and no label: the same button, round.

**Use for**

- Window and dialog title bars: left half, right half, maximize, close.
- Panel headers and small tool rows where a label does not fit.

**Do not use for**

- An action a word says better: use Button.
- Map controls over the map (40 px, filled when on): use Map control.
- View card actions: use the view item action bar.

**Variants**

- `round (target)`: Every icon button: 32 px circle, faded border (board 04 card spec: control = circle).
- `pressed`: A toggle (a window layout): aria-pressed, ring border.

**Anatomy**

- icon: lucide, named by MapX role in components/icons.ts; decorative.
- name: aria-label, required by the type: the button has no visible text.

**Accessibility**

- aria-label is required (the props type enforces it).
- A toggle exposes aria-pressed.
- A tooltip may repeat the name; it never replaces it.

**Tokens**: `border-faded`, `bg-accent (hover)`, `ring (focus, pressed)`

**Decision**: Header and title-bar buttons are the Button, round: one 32 px circle, one border, one hover. The window’s private iconButton string and the dialog’s 24 px dialogCloseClass are removed. _Why:_ Windows and dialogs each drew their own close button (24, 32, 36 px); the user asked for header buttons that are the action buttons, only round.

**Exports**: `IconButtonProps`, `IconButton`

**Example: Title bar buttons**

```tsx
<div className="flex items-center gap-1.5">
  <IconButton aria-label="Left half of the screen" variant="outline">
    <PanelLeft />
  </IconButton>
  <IconButton aria-label="Right half of the screen" variant="outline" aria-pressed>
    <PanelRight />
  </IconButton>
  <IconButton aria-label="Maximize" variant="outline">
    <Maximize2 />
  </IconButton>
  <IconButton aria-label="Close" variant="outline">
    <X />
  </IconButton>
</div>
```

**Example: Every variant in every state**

States: `icon-button/default/rest`, `icon-button/default/hover`, `icon-button/default/active`, `icon-button/default/focus`, `icon-button/default/disabled`, `icon-button/secondary/rest`, `icon-button/secondary/hover`, `icon-button/secondary/active`, `icon-button/secondary/focus`, `icon-button/secondary/disabled`, `icon-button/destructive/rest`, `icon-button/destructive/hover`, `icon-button/destructive/active`, `icon-button/destructive/focus`, `icon-button/destructive/disabled`, `icon-button/outline/rest`, `icon-button/outline/hover`, `icon-button/outline/active`, `icon-button/outline/focus`, `icon-button/outline/disabled`, `icon-button/ghost/rest`, `icon-button/ghost/hover`, `icon-button/ghost/active`, `icon-button/ghost/focus`, `icon-button/ghost/disabled`, `icon-button/link/rest`, `icon-button/link/hover`, `icon-button/link/active`, `icon-button/link/focus`, `icon-button/link/disabled`, `icon-button/size/sm`, `icon-button/size/default`, `icon-button/size/lg`

```tsx
<div className="flex flex-col gap-3">
  {VARIANTS.map((variant) => (
    <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
      {INTERACTION_STATES.map((state) => (
        <IconButton
          key={state}
          aria-label={`Settings (${variant}, ${state})`}
          variant={variant}
          disabled={state === 'disabled'}
          {...forced(forcedState(state))}
          {...sid(`icon-button/${variant}/${state}`)}>
          <Settings />
        </IconButton>
      ))}
    </Row>
  ))}
  <Row label="Sizes: sm, default, lg">
    {(['sm', 'default', 'lg'] as const).map((size) => (
      <IconButton
        key={size}
        aria-label={`Layers (${size})`}
        size={size}
        variant="outline"
        {...sid(`icon-button/size/${size}`)}>
        <Layers />
      </IconButton>
    ))}
  </Row>
</div>
```

## Windows

### Dialog (modal window)

File `components/ui/dialog.tsx`, status **migrating**, board 04, live at `/gallery#dialog`.

A short modal decision: the rest of the app waits until it is answered.

**Use for**

- Confirm something hard to undo: delete a view, leave a project.
- A short form that must finish first: create a view, invite a member, sign in.

**Do not use for**

- Editors and long readings: use the floating window (not modal, several open).
- A message that needs no answer: use a notification or a notice.

**Anatomy**

- title bar: Target: the floating window’s title bar (title left, round close).
- body: Target: WindowBody padding.
- footer: Actions on the left; Cancel first, it has the focus when the action is destructive.

**Accessibility**

- Radix Dialog: focus trapped inside, aria-modal, Escape and the close button cancel.
- Named by its title; a description is optional (aria-describedby).
- Focus goes back to the trigger on close.

**Tokens**: `background`, `shadow-lg`, `backdrop-blur (overlay)`

**Decision**: Target: a ModalWindow shell built from the floating window’s parts (same header, body, footer, round close, Button actions), on Radix Dialog for the focus trap. DialogHeader, DialogBody, DialogFooter, the 24 px close and the pill roundButtonClass are removed; each dialog stops restyling its header (text-start, text-title…). _Why:_ 15 dialogs each dressed the header and footer their own way and did not match the windows.

**Exports**: `Dialog`, `DialogTrigger`, `DialogPortal`, `DialogClose`, `dialogOverlayClass`, `DialogOverlay`, `dialogContentClass`, `dialogCloseClass`, `DialogContent`, `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogBody`, `DialogDescription`

**Example: Open on demand**

States: `dialog/trigger`

```tsx
<Dialog>
  <DialogTrigger asChild>
    <Button type="button" variant="outline" {...sid('dialog/trigger')}>
      Open dialog
    </Button>
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Share view</DialogTitle>
      <DialogDescription>Anyone with the link can open this view.</DialogDescription>
    </DialogHeader>
    <DialogBody>
      <Input aria-label="Link" readOnly defaultValue="https://app.mapx.org/view/abc" />
      <ul className="flex list-disc flex-col gap-1 ps-5">
        <li>The link opens MapX at this view, in its project.</li>
        <li>People without access to the project see the view only if it is public.</li>
        <li>The map position and the active views are kept in the link.</li>
        <li>Links stay valid when the view is edited; deleted views open the project.</li>
        <li>Share links of story maps open the story at its first step.</li>
      </ul>
    </DialogBody>
    <DialogFooter>
      <DialogClose asChild>
        <Button type="button" variant="outline">
          Cancel
        </Button>
      </DialogClose>
      <DialogClose asChild>
        <Button type="button">Copy link</Button>
      </DialogClose>
    </DialogFooter>
  </DialogContent>
</Dialog>
```

**Example: Open (static preview, without scrim; close focused in the second)**

States: `dialog/open`, `dialog/close-focus`

```tsx
<Row label="Open, close focused">
  <Specimen>
    {(['open', 'close-focus'] as const).map((state) => (
      <div
        key={state}
        className={cn(dialogContentClass, staticDialog)}
        {...sid(`dialog/${state}`)}>
        <div className="flex flex-col gap-1 border-b border-input px-10 py-2.5 text-center">
          <p className="text-body">Share view</p>
          <p className="text-small text-muted-foreground">
            Anyone with the link can open this view.
          </p>
        </div>
        <div className="px-4 py-3 text-small">The link opens the map at this view.</div>
        <div className="flex justify-start gap-2 border-t border-input px-3 py-2">
          <span className={buttonVariants({ variant: 'outline' })}>Cancel</span>
          <span className={buttonVariants()}>Copy link</span>
        </div>
        <span
          className={dialogCloseClass}
          {...forced(state === 'close-focus' ? 'focus-visible' : undefined)}>
          <X />
        </span>
      </div>
    ))}
  </Specimen>
</Row>
```

### Floating window

File `components/floating-window.tsx`, status **migrating**, board 04 (modal grammar), legacy mx-window, live at `/gallery#floating-window`.

The window every editor and large reading opens in: over the map, not modal, moved, sized, laid out.

**Use for**

- Editors: view, style, code, story, dashboard.
- Large readings beside the map: attribute tables, metadata, the upload manager, users.
- Anything that needs more room than the view card, or stays open while the map is used.

**Do not use for**

- A short decision that blocks until answered (confirm a delete, create a view): use the modal window.
- Reading UI of a view (legend, description, settings): it goes in the view card.
- A menu or a hint: use Dropdown menu, Popover or Tooltip.

**Anatomy**

- title bar: 52 px. Title on the left (muted aside: the item), layout buttons, close apart. Drag to move; arrow keys move.
- layout buttons: Left half, right half, maximize (expand / compact): toggles; pressed again, back to the place before.
- body (WindowBody): The one padding (24 × 20 px), scrolls; flush for tables and code, fixed when parts scroll themselves.
- footer: Actions on the left (Button), a status line, the resize grip in the corner.

**Accessibility**

- role="dialog", aria-modal="false", named by its title.
- Focus moves in on open and back to the opener on close; Escape closes.
- Title bar and grip are buttons: arrow keys move and size (Shift: 50 px).
- Single pointer alternative to dragging (WCAG 2.5.7): the layout buttons place and size the window.
- Windows are independent: the one used comes to the front; the same item opened again focuses its window.

**Tokens**: `card (surface, radius 10, shadow)`, `border-input (bars)`, `z-30…z-49 (stack)`

**Decision**: One window module for the app. Target: shared parts (frame, header, body, footer) used by two shells, floating and modal, so a dialog and a window cannot look different. The step-arrow bar is removed: the layout buttons are the pointer alternative. _Why:_ Three window designs grew side by side (floating window, Radix dialog, roles matrix). The step arrows appeared on any click of the title bar and puzzled users.

**Exports**: `FloatingWindowProps`, `FloatingWindow`, `WindowBody`

**Example: A view editor window** Open it, drag it, snap it to a half, maximize it, resize it from the corner.

```tsx
const [open, setOpen] = useState(false);
const [title, setTitle] = useState('Forest cover 2020');
return (
  <>
    <Button type="button" onClick={() => setOpen(true)}>
      Open a window
    </Button>
    {open && (
      <FloatingWindow
        title={
          <>
            Edit view : <span className="text-muted-foreground">{title}</span>
          </>
        }
        onClose={() => setOpen(false)}
        initial={{ x: 360, y: 120, width: 460, height: 420 }}
        footer={
          <>
            <Button type="button" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button type="button">Save</Button>
          </>
        }>
        <WindowBody className="gap-5">
          <TextField label="View title (English)" value={title} onChange={setTitle} />
          <TextField label="View abstract (English)" value="" onChange={() => {}} />
        </WindowBody>
      </FloatingWindow>
    )}
  </>
);
```

**Example: Parts (static)**

```tsx
<Specimen>
  <div className="flex w-96 flex-col overflow-hidden rounded-lg bg-card shadow-sm">
    <div className="flex min-h-13 items-center gap-1.5 border-b border-input ps-4 pe-2.5">
      <p className="min-w-0 flex-1 truncate text-body">
        Edit view : <span className="text-muted-foreground">Forest cover 2020</span>
      </p>
    </div>
    <div className="px-6 py-5 text-small text-muted-foreground">Body: 24 × 20 px.</div>
    <div className="flex min-h-13 items-center gap-2 border-t border-input px-4 py-2">
      <Button type="button" tabIndex={-1}>
        Close
      </Button>
      <Button type="button" tabIndex={-1}>
        Save
      </Button>
    </div>
  </div>
</Specimen>
```

### Window layout tools

File `components/floating-window.tsx`, status **stable**, board legacy mx-window (snap left, snap right), live at `/gallery#window-layout`.

The title-bar tools that place a window: left half, right half, maximize (expand / compact).

**Use for**

- In the title bar of every floating window, before close (FloatingWindow draws them).
- Side by side work: an editor on one half, a table on the other, the map between them hidden.

**Do not use for**

- In a modal window: it is centred and short, it has no layout.
- Anywhere else: they act on their window only.

**Anatomy**

- left half: The left half of the screen, full height, 15 px margins.
- right half: The right half; the two halves never overlap.
- maximize: The whole screen (expand); its icon turns to compact when on.

**Accessibility**

- Three toggles (aria-pressed), named; one at most is pressed.
- They are the single-pointer way to place and size a window (WCAG 2.5.7).
- Moved or sized by hand, the window is free again: no button pressed.

**Tokens**: `border-faded`, `ring (pressed)`, `accent (hover, pressed)`

**Decision**: Three toggles in every window title bar; pressed again, the window goes back to the place it had before any layout. A laid-out window keeps its half when the screen is resized. _Why:_ Legacy mx-window had snap left and right; editors (style, code, story) need half or full screen next to the map.

**Exports**: `WindowLayout`, `WindowLayoutButtons`

**Example: The three tools on a small screen**

```tsx
const [layout, setLayout] = useState<WindowLayout>('free');
return (
  <div className="flex flex-col gap-4">
    <div className="flex items-center gap-1.5">
      <WindowLayoutButtons
        layout={layout}
        onToggle={(next) => setLayout((l) => (l === next ? 'free' : next))}
      />
    </div>
    <div
      aria-hidden="true"
      className="relative aspect-[16/9] w-full max-w-md rounded-md border border-input bg-muted">
      <div
        className={cn(
          'absolute rounded-md border border-ring bg-background transition-all',
          PLACE[layout],
        )}
      />
    </div>
    <p role="status" className="text-small text-muted-foreground">
      Layout: {layout}
    </p>
  </div>
);
```

### Window stack

File `components/window-stack.ts`, status **stable**, live at `/gallery#window-stack`.

The order of the open floating windows: the one used comes to the front, new ones cascade.

**Use for**

- Inside the floating window only (useWindowLayer); features never set a window z-index.

**Do not use for**

- Menus, popovers, tooltips: they draw above every window (z-50).

**Accessibility**

- Pointer down or focus inside a window raises it: keyboard users get the same order as pointer users.

**Tokens**: `z-30 … z-49`

**Decision**: Independent windows, as in a desktop app; the same item opened again focuses its window. _Why:_ Legacy had one modal at a time (a Shiny limit); editors and tables are used side by side.

**Exports**: `CASCADE_STEP`, `raiseWindow`, `removeWindow`, `windowOrder`, `useWindowLayer`

**Example: Three windows open at once**

```tsx
const [open, setOpen] = useState<string[]>([]);
const toggle = (name: string) =>
  setOpen((o) => (o.includes(name) ? o.filter((x) => x !== name) : [...o, name]));
return (
  <>
    <div className="flex gap-2">
      {['Attribute table', 'Metadata', 'Style editor'].map((name) => (
        <Button key={name} type="button" onClick={() => toggle(name)}>
          {open.includes(name) ? `Close ${name}` : `Open ${name}`}
        </Button>
      ))}
    </div>
    {open.map((name) => (
      <FloatingWindow
        key={name}
        title={name}
        onClose={() => toggle(name)}
        initial={{ x: 380, y: 140, width: 420, height: 280 }}>
        <WindowBody className="text-small text-muted-foreground">
          Click or focus a window: it comes to the front.
        </WindowBody>
      </FloatingWindow>
    ))}
  </>
);
```

## Forms

### Checkbox

File `components/ui/checkbox.tsx`, status **stable**, board 04, live at `/gallery#checkbox`.

An on/off choice that takes effect when the form is saved, or one of several in a list.

**Use for**

- Options in a form, rows of a matrix (roles), items of a short list (CheckList).

**Do not use for**

- A setting that applies at once: use Switch.
- A labelled row in a form: use CheckRow in Form fields.
- Filters with counts: use Facets.

**Accessibility**

- Radix checkbox: role checkbox, aria-checked (mixed for indeterminate), Space toggles.
- Always labelled.

**Tokens**: `border-input`, `primary (checked)`, `ring (focus)`, `destructive (invalid)`

**Decision**: One checkbox; a border stays in forced colours. _Why:_ Toggles never rely on fill alone (docs/design.md, accessibility).

**Exports**: `checkboxClass`, `Checkbox`

**Example: States**

States: `checkbox/unchecked`, `checkbox/checked`, `checkbox/mixed`, `checkbox/focus`, `checkbox/disabled`, `checkbox/disabled-checked`, `checkbox/disabled-mixed`, `checkbox/invalid`, `checkbox/invalid-checked`

```tsx
<Row label="States">
  {SAMPLES.map(({ label, state, props }) => (
    <LabelledControl key={state} label={label} state={`checkbox/${state}`}>
      {(id) => <Checkbox id={id} {...props} />}
    </LabelledControl>
  ))}
</Row>
```

### Chip picker

File `components/chip-picker.tsx`, status **stable**, live at `/gallery#chip-picker`.

Choose among many items: type to search the server, the chosen ones as removable chips.

**Use for**

- Users, projects, sources: thousands of users, hundreds of projects.
- Access groups mixed with members; a single source layer (single).

**Do not use for**

- A short fixed list: CheckList or SelectField in Form fields.
- Never render a full list of users or projects.

**Anatomy**

- chips: The chosen items, each with a remove button.
- search box: Types to search (200 ms debounce); stale answers are ignored.
- list: Matches below, in the flow (a window never clips it); "Showing N of M".

**Accessibility**

- ARIA 1.2 combobox with a listbox; arrow keys, Enter picks, Escape closes the list only.
- Backspace in an empty box removes the last chip; each remove button is named "Remove …".
- IME composition is respected.

**Tokens**: `border-input`, `surface-contrast (chips)`, `accent (active option)`

**Decision**: Every picker of users, projects or sources is this one. _Why:_ Legacy listed every user in a select; MapX has thousands (AGENTS.md rule).

**Exports**: `PickerOption`, `ChipPickerProps`, `ChipPicker`

**Example: Groups and members, searched as you type**

```tsx
const [editors, setEditors] = useState<PickerOption[]>([
  { id: 'group:editors', label: 'Editors' },
  { id: '98', label: 'user-98@example.org' },
]);
return (
  <ChipPicker
    label="Edit access groups"
    value={editors}
    onChange={setEditors}
    options={[
      { id: 'group:editors', label: 'Editors', hint: 'Every editor of the project' },
      { id: 'group:self', label: 'Myself' },
    ]}
    search={searchPeople}
    placeholder="Search members"
  />
);
```

**Example: One choice (a source layer)**

```tsx
const [layer, setLayer] = useState<PickerOption[]>([
  { id: 'wdpa', label: 'WDPA, protected areas' },
]);
return (
  <ChipPicker
    label="Source layer"
    value={layer}
    onChange={setLayer}
    single
    options={[
      { id: 'wdpa', label: 'WDPA, protected areas' },
      { id: 'rivers', label: 'Rivers' },
      { id: 'lakes', label: 'Lakes' },
    ]}
    placeholder="Search sources"
  />
);
```

### Code editor

File `components/code-editor.tsx`, status **stable**, live at `/gallery#code-editor`.

Edit code or JSON: CodeMirror 6, themed by the MapX tokens.

**Use for**

- Custom code views, story JSON, style JSON: in their own window.

**Do not use for**

- Plain text: use TextField multiline.

**Accessibility**

- A named textbox (label); Tab moves focus out (no tab trap), Escape then Tab too.
- Read only: readOnly, still selectable.

**Tokens**: `code-editor.css: background, foreground, ring, muted`

**Decision**: CodeMirror 6, themed only through code-editor.css with the MapX tokens. _Why:_ One editor for every code and JSON field; colours come from the theme, never inline. It reads the whole document on each change: very large texts belong in a worker-backed view, not here.

**Exports**: `CodeEditorProps`, `CodeEditor`

**Example: A script**

```tsx
const [code, setCode] = useState('function onInit(el) {\n  el.innerText = "Hello MapX";\n}\n');
return (
  <div className="h-48">
    <CodeEditor label="Your script" value={code} onChange={setCode} />
  </div>
);
```

### Facets

File `components/facets.tsx`, status **stable**, board 04 (advanced filter), live at `/gallery#facets`.

Filters with their counts: checkboxes in labelled groups, two columns.

**Use for**

- The views advanced filter, the catalog search filters.

**Do not use for**

- Form options: CheckRow or CheckList.

**Accessibility**

- A fieldset per group with its legend; each option a labelled checkbox with its count.

**Tokens**: `border (legend rule)`, `muted-foreground (legend, count)`

**Decision**: One facet look for every filter. _Why:_ Board 04 advanced filter.

**Exports**: `FacetGroup`, `FacetOption`

**Example: Types, with counts**

```tsx
const [on, setOn] = useState<string[]>(['vt']);
const toggle = (id: string) =>
  setOn((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
return (
  <FacetGroup legend="Types">
    <FacetOption
      label="Vector"
      count={3}
      checked={on.includes('vt')}
      onToggle={() => toggle('vt')}
    />
    <FacetOption
      label="Custom code"
      count={1}
      checked={on.includes('cc')}
      onToggle={() => toggle('cc')}
    />
    <FacetOption
      label="Raster"
      count={0}
      checked={on.includes('rt')}
      onToggle={() => toggle('rt')}
    />
  </FacetGroup>
);
```

### Form fields

File `components/form-fields.tsx`, status **stable**, board 08, live at `/gallery#form-fields`.

Long forms as one column of labelled fields, each tied to its hint and its error.

**Use for**

- Every form in a window or dialog: view editor, project settings, create view.
- Texts in several languages: I18nField (English and the interface language, others folded).

**Do not use for**

- Many or server-side choices (users, projects, sources): use Chip picker.
- A bare box in a toolbar: use Input.

**Anatomy**

- FormSection: A titled group of fields on a quiet card.
- TextField / SelectField: Label above, control, hint, error; multiline for long text.
- CheckRow / CheckList: One checkbox row; a short fixed list of checkboxes, checked first.
- FieldError: The error line under a field, tied by aria-describedby.

**Accessibility**

- Label, hint and error tied with htmlFor and aria-describedby; invalid fields carry aria-invalid.
- Fields 20 px apart in windows (gap-5).

**Tokens**: `text-small (label)`, `muted-foreground (label, hint)`, `destructive (error)`

**Decision**: All forms use these fields; errors only through FieldError. _Why:_ Inline error and hint paragraphs were copied in 13 places with slight differences.

**Exports**: `FormSection`, `FieldError`, `TextFieldProps`, `TextField`, `SelectField`, `CheckRow`, `I18nField`, `CheckItem`, `CheckList`

**Example: A view form**

```tsx
const [title, setTitle] = useState<Record<string, string>>({ en: 'Forest cover 2020' });
const [abstract, setAbstract] = useState('');
const [type, setType] = useState('vt');
const [publicView, setPublicView] = useState(false);
const [groups, setGroups] = useState<string[]>(['members']);
return (
  <form noValidate className="flex max-w-lg flex-col gap-5" onSubmit={(e) => e.preventDefault()}>
    <I18nField
      label="View title"
      field="title"
      values={title}
      onChange={setTitle}
      error={() => undefined}
      required
    />
    <TextField
      label="View abstract (English)"
      value={abstract}
      onChange={setAbstract}
      multiline
      hint="Shown under the title in the view card."
    />
    <SelectField label="View type" value={type} onChange={setType}>
      <option value="vt">Vector</option>
      <option value="rt">Raster</option>
    </SelectField>
    <CheckRow label="Public view" checked={publicView} onChange={setPublicView} />
    <CheckList
      legend="Read access groups"
      items={[
        { id: 'public', label: 'Public' },
        { id: 'members', label: 'Members' },
        { id: 'publishers', label: 'Publishers' },
      ]}
      value={groups}
      onChange={setGroups}
      searchLabel="Filter groups"
      ordered
    />
  </form>
);
```

**Example: Section and error**

```tsx
<FormSection title="Source">
  <TextField
    label="Source layer"
    value=""
    onChange={() => {}}
    error="Choose a source layer."
  />
  <FieldError message="Saved errors are listed here too." />
</FormSection>
```

### Input

File `components/ui/input.tsx`, status **stable**, board 04, live at `/gallery#input`.

The bare text box: compact, bordered, focus ring.

**Use for**

- Inside library fields and toolbars: a search box, a filter, a file picker.
- Where a label is given another way (aria-label in a toolbar).

**Do not use for**

- A labelled form field: use Form fields (TextField), which ties label, hint and error.
- A choice among many server items (users, projects, sources): use Chip picker.

**Accessibility**

- Needs a name: a <label>, or aria-label in a toolbar.
- Invalid: aria-invalid with the message tied by aria-describedby.

**Tokens**: `border-input`, `bg-background`, `ring (focus)`, `destructive (invalid)`

**Decision**: One field look (fieldClass): forms, toolbars and pickers share it. _Why:_ Board 04: compact bordered inputs; the same box everywhere reads as one form language.

**Exports**: `inputClass`, `Input`

**Example: States**

States: `input/empty`, `input/filled`, `input/focus`, `input/disabled`, `input/invalid`, `input/invalid-focus`, `input/file`

```tsx
<Row label="Placeholder, filled, focus, disabled, invalid, invalid with focus, file">
  <Field label="Empty" state="input/empty">
    {({ id }) => <Input id={id} placeholder="Search layers" />}
  </Field>
  <Field label="Filled" state="input/filled">
    {({ id }) => <Input id={id} defaultValue="Forest cover" />}
  </Field>
  <Field label="Focus" state="input/focus">
    {({ id }) => <Input id={id} defaultValue="Focused" {...forced('focus-visible')} />}
  </Field>
  <Field label="Disabled" state="input/disabled">
    {({ id }) => <Input id={id} disabled defaultValue="Read only" />}
  </Field>
  <Field label="Invalid" state="input/invalid" hint="Enter a number">
    {({ id, hintId }) => (
      <Input id={id} aria-invalid aria-describedby={hintId} defaultValue="abc" />
    )}
  </Field>
  <Field label="Invalid, focus" state="input/invalid-focus" hint="Enter a number">
    {({ id, hintId }) => (
      <Input
        id={id}
        aria-invalid
        aria-describedby={hintId}
        defaultValue="abc"
        {...forced('focus-visible')}
      />
    )}
  </Field>
  <Field label="File" state="input/file">
    {({ id }) => <Input id={id} type="file" />}
  </Field>
</Row>
```

### Select

File `components/ui/select.tsx`, status **stable**, board 04, live at `/gallery#select`.

One choice among a short fixed list, in a styled list box.

**Use for**

- A short fixed list where the styled list helps: basemaps, units, groups with labels.

**Do not use for**

- A labelled form field: SelectField in Form fields (native select, tied label and hint).
- Many or server-side items (users, projects, sources): use Chip picker.
- Actions: use Dropdown menu.

**Accessibility**

- Radix Select: combobox trigger, listbox, typeahead, arrow keys.
- Open, the rest of the page is aria-hidden and focus stays in the list.

**Tokens**: `border-input`, `popover`, `accent (highlighted)`, `ring (focus)`

**Decision**: Kept for styled lists; forms use the native SelectField. _Why:_ Native selects are the most robust on touch and with assistive technology; the styled one is for lists that need groups or a compact toolbar.

**Exports**: `Select`, `SelectGroup`, `SelectValue`, `selectTriggerClass`, `SelectTrigger`, `selectContentClass`, `SelectContent`, `SelectLabel`, `selectItemClass`, `SelectItem`, `SelectSeparator`, `SelectScrollUpButton`, `SelectScrollDownButton`

**Example: States (open any live one)**

States: `select/placeholder`, `select/value`, `select/small`, `select/focus`, `select/disabled`, `select/invalid`

```tsx
<Row label="Placeholder, value, small, focus, disabled, invalid">
  <BasemapSelect label="Basemap" state="select/placeholder" />
  <BasemapSelect label="With value" state="select/value" defaultValue="satellite" />
  <BasemapSelect label="Small" state="select/small" size="sm" defaultValue="streets" />
  <BasemapSelect
    label="Focus"
    state="select/focus"
    defaultValue="streets"
    force="focus-visible"
  />
  <BasemapSelect label="Disabled" state="select/disabled" disabled defaultValue="streets" />
  <BasemapSelect label="Invalid" state="select/invalid" hint="Required" invalid />
</Row>
```

**Example: Open (static preview)**

States: `select/open/label`, `select/open/selected`, `select/open/highlighted`, `select/open/separator`, `select/open/disabled`

```tsx
<Specimen>
  <div className={cn(selectContentClass, 'relative w-48 p-1')}>
    <div
      className="px-2 py-1.5 text-meta text-muted-foreground"
      {...sid('select/open/label')}>
      Basemaps
    </div>
    <div className={selectItemClass} {...sid('select/open/selected')}>
      Streets
      <Check className="absolute end-2 size-4" />
    </div>
    <div
      className={selectItemClass}
      data-highlighted=""
      {...sid('select/open/highlighted')}>
      Satellite
    </div>
    <div className="-mx-1 my-1 h-px bg-border" {...sid('select/open/separator')} />
    <div className={selectItemClass} data-disabled="" {...sid('select/open/disabled')}>
      None
    </div>
  </div>
</Specimen>
```

### Slider

File `components/ui/slider.tsx`, status **stable**, board 04, live at `/gallery#slider`.

A value or a range picked along a scale.

**Use for**

- Opacity, a year range, a numeric filter of a view.

**Do not use for**

- An exact value people type: use a number field (TextField).

**Accessibility**

- role slider per thumb, each named (thumbLabels for a range); arrow keys, Home, End, Page keys.

**Tokens**: `primary (range)`, `muted (track)`, `ring (focus)`

**Decision**: Radix slider, one look for single and range values. _Why:_ Keyboard and touch work the same for every scale in MapX.

**Exports**: `SliderProps`, `Slider`

**Example: Single, range, disabled, states, vertical**

States: `slider/single`, `slider/range`, `slider/disabled`, `slider/thumb-hover`, `slider/thumb-focus`, `slider/vertical`

```tsx
const [value, setValue] = useState([40]);
return (
  <div className="flex max-w-sm flex-col gap-4">
    <Row label={`Single value: ${value[0]}`}>
      <Slider
        value={value}
        onValueChange={setValue}
        aria-label="Opacity"
        {...sid('slider/single')}
      />
    </Row>
    <Row label="Range">
      <Slider
        defaultValue={[20, 70]}
        thumbLabels={['Minimum year', 'Maximum year']}
        {...sid('slider/range')}
      />
    </Row>
    <Row label="Disabled">
      <Slider defaultValue={[60]} disabled aria-label="Disabled" {...sid('slider/disabled')} />
    </Row>
    <Row label="Thumb hover, thumb focus">
      <div className="flex w-full flex-col gap-4">
        <div {...forced('hover')} {...sid('slider/thumb-hover')}>
          <Slider defaultValue={[30]} aria-label="Hover" />
        </div>
        <div {...forced('focus-visible')} {...sid('slider/thumb-focus')}>
          <Slider defaultValue={[70]} aria-label="Focus" />
        </div>
      </div>
    </Row>
    <Row label="Vertical">
      <div className="h-32" {...sid('slider/vertical')}>
        <Slider defaultValue={[50]} orientation="vertical" aria-label="Elevation" />
      </div>
    </Row>
  </div>
);
```

### Switch

File `components/ui/switch.tsx`, status **stable**, board 04, live at `/gallery#switch`.

A setting that applies at once, on or off.

**Use for**

- Live settings: show the legend, enable overlap estimation, union vs intersection.

**Do not use for**

- A choice saved with a form: use Checkbox.
- Toggling a map layer: the view item ring toggle.

**Accessibility**

- role switch, aria-checked; Space toggles.
- The thumb stays distinct from the track in forced colours.

**Tokens**: `primary (on)`, `input (off)`, `ring (focus)`

**Decision**: Switch for immediate effect only. _Why:_ A switch that waits for Save misleads: users expect it to act.

**Exports**: `switchClass`, `switchThumbClass`, `Switch`

**Example: States**

States: `switch/off`, `switch/on`, `switch/focus`, `switch/disabled-off`, `switch/disabled-on`, `switch/invalid`

```tsx
<Row label="States">
  {SAMPLES.map(({ label, state, props }) => (
    <LabelledControl key={state} label={label} state={`switch/${state}`}>
      {(id) => <Switch id={id} {...props} />}
    </LabelledControl>
  ))}
</Row>
```

## Feedback

### Badge

File `components/ui/badge.tsx`, status **stable**, live at `/gallery#badge`.

A small tag with a state or a count: Draft, Public, Deprecated.

**Use for**

- A status next to a title; a count; a link tag.

**Do not use for**

- View states in the view card: the view item badges (icons).
- Why a tool is unavailable: the List button reason.

**Variants**

- `default`: Neutral state.
- `secondary`: Quiet state.
- `destructive`: A state that needs attention.
- `outline`: A link tag.

**Accessibility**

- Text, read as part of its context; a link badge is a real link (asChild).

**Tokens**: `border-faded`, `secondary`, `destructive`

**Decision**: Badges carry text, never only a colour. _Why:_ Colour alone fails in forced colours and for colour-blind users.

**Exports**: `badgeVariants`, `BadgeProps`, `Badge`

**Example: Variants, with icon, as a link**

States: `badge/default`, `badge/secondary`, `badge/destructive`, `badge/outline`, `badge/with-icon`, `badge/link`, `badge/link-hover`, `badge/link-focus`

```tsx
<Row label="Variants, with icon, as a link (rest, hover, focus)">
  {(['default', 'secondary', 'destructive', 'outline'] as const).map((variant) => (
    <Badge key={variant} variant={variant} {...sid(`badge/${variant}`)}>
      {variant}
    </Badge>
  ))}
  <Badge variant="secondary" {...sid('badge/with-icon')}>
    <Check aria-hidden="true" />
    Verified
  </Badge>
  <Badge asChild variant="outline">
    <a href="#badge" {...sid('badge/link')}>
      Link badge
    </a>
  </Badge>
  <Badge asChild variant="outline">
    <a href="#badge" {...forced('hover')} {...sid('badge/link-hover')}>
      Link hover
    </a>
  </Badge>
  <Badge asChild variant="outline">
    <a href="#badge" {...forced('focus-visible')} {...sid('badge/link-focus')}>
      Link focus
    </a>
  </Badge>
</Row>
```

### Discard bar

File `components/discard-bar.tsx`, status **stable**, live at `/gallery#discard-bar`.

Asks before an editor window with unsaved changes closes: keep editing or close without saving.

**Use for**

- Every editor window, whatever the way out (Close, title bar, Escape).

**Do not use for**

- Confirming a delete: use the modal window with a destructive action.

**Accessibility**

- role alertdialog, named by its text; "Keep editing" has the focus.
- Escape keeps editing (it does not close the window).

**Tokens**: `destructive (border)`, `background`

**Decision**: Inline in the window body, not a second modal. _Why:_ The window stays visible and the choice sits where the changes are.

**Exports**: `DiscardBar`

**Example: In an editor window (static: it takes the focus when shown)**

```tsx
<Specimen className="max-w-lg">
  <DiscardBar onKeep={() => {}} onDiscard={() => {}} />
</Specimen>
```

### Notifications

File `notifications/NotificationPanel.tsx`, status **stable**, live at `/gallery#notifications`.

What happened and what is running, in the bell panel: the one place messages show (there are no toasts).

**Use for**

- After an action: notify({ title: "View saved", level: "success" }) from notifications/index.ts.
- Long work: task() shows progress, then done or failed, and stays in the history.
- Server jobs of the project, listed with their state.

**Do not use for**

- An error the user must fix in a form: the field error (FieldError) or a notice in the window.
- A question that needs an answer: the modal window.
- Toasts: removed; nothing else pops up in a corner.

**Anatomy**

- bell handle: The panel handle with the unread count, bottom start corner.
- panel: Newest first, per project; "New" until seen; running jobs show their progress.
- announcer: Says each note aloud: polite, errors at once (role alert).

**Accessibility**

- NotificationAnnouncer: role status (polite) and role alert for errors, mounted outside inert regions.
- The panel opens on a new note (reveal) without taking the focus.

**Tokens**: `background`, `success, warning, destructive (levels)`, `muted-foreground`

**Decision**: One notification center and panel; the action’s words are kept ("Save" → "View saved"). _Why:_ Toasts vanished before they were read and could not be found again; the history and running jobs need one place.

**Exports**: 

**Example: The panel, with notes sent from the buttons**

```tsx
// The app has one center (notifications/index.ts: notify(), task()); this
// sample has its own, in memory, so the gallery never writes the history.
const [center] = useState(() => {
  const c = createCenter({ db: memoryNotes() });
  c.setScope('gallery', null);
  return c;
});
const [open, setOpen] = useState(true);
const id = useId();
return (
  <div className="flex flex-col gap-3">
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        onClick={() => center.notify({ title: 'View saved', level: 'success' })}>
        Save a view
      </Button>
      <Button
        type="button"
        onClick={() =>
          center.notify({
            title: 'Upload failed',
            description: 'The file is too large.',
            level: 'error',
          })
        }>
        Fail an upload
      </Button>
    </div>
    <div className="relative h-80 max-w-sm">
      <NotificationPanel center={center} id={id} open={open} onOpenChange={setOpen} />
      <NotificationAnnouncer center={center} />
    </div>
  </div>
);
```

## Overlays

### Context menu

File `components/ui/context-menu.tsx`, status **stable**, live at `/gallery#context-menu`.

Actions on a right click (or long press), the same items as a dropdown menu.

**Use for**

- The map context menu: a shortcut to actions that also exist elsewhere.

**Do not use for**

- The only way to an action: every item must be reachable without a right click.

**Accessibility**

- Shift+F10 or the context menu key opens it from the keyboard; arrow keys, Escape.

**Tokens**: `popover`, `accent (highlighted)`

**Decision**: Shares the dropdown menu look (menuContentClass, menuItemClass). _Why:_ Two menus, one grammar.

**Exports**: `ContextMenu`, `ContextMenuTrigger`, `ContextMenuContent`, `ContextMenuItem`, `ContextMenuLabel`, `ContextMenuSeparator`

**Example: Right click the area**

```tsx
<ContextMenu>
  <ContextMenuTrigger className="flex h-28 items-center justify-center rounded-lg border border-dashed text-small text-muted-foreground">
    Right click here
  </ContextMenuTrigger>
  <ContextMenuContent className="w-52">
    <ContextMenuLabel>Map</ContextMenuLabel>
    <ContextMenuItem>Copy coordinates</ContextMenuItem>
    <ContextMenuItem>Zoom here</ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuItem>Measure a distance</ContextMenuItem>
  </ContextMenuContent>
</ContextMenu>
```

### Dropdown menu

File `components/ui/dropdown-menu.tsx`, status **stable**, live at `/gallery#dropdown-menu`.

A list of actions or options behind a button.

**Use for**

- More actions of an item, list options (sort, state), a checkbox or radio choice in a toolbar.

**Do not use for**

- Picking a value in a form: SelectField or Chip picker.
- Primary actions: show them as buttons.

**Accessibility**

- Radix menu: role menu, arrow keys, typeahead, Escape closes, submenus with arrow right.

**Tokens**: `popover`, `accent (highlighted)`, `destructive`

**Decision**: One menu look; destructive items in the danger colour, last. _Why:_ Board 04 grammar; dangerous actions apart.

**Exports**: `DropdownMenu`, `DropdownMenuPortal`, `DropdownMenuTrigger`, `menuContentClass`, `DropdownMenuContent`, `DropdownMenuGroup`, `menuItemClass`, `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioGroup`, `DropdownMenuRadioItem`, `DropdownMenuLabel`, `DropdownMenuSeparator`, `DropdownMenuShortcut`, `DropdownMenuSub`, `DropdownMenuSubTrigger`, `DropdownMenuSubContent`

**Example: Open on demand**

States: `menu/trigger`

```tsx
const [legend, setLegend] = useState(true);
const [unit, setUnit] = useState('km');
return (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" {...sid('menu/trigger')}>
        Open menu
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent className="w-56">
      <DropdownMenuLabel>View</DropdownMenuLabel>
      <DropdownMenuItem>
        Zoom to layer
        <DropdownMenuShortcut>Z</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem disabled>Export</DropdownMenuItem>
      <DropdownMenuCheckboxItem checked={legend} onCheckedChange={setLegend}>
        Legend
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={unit} onValueChange={setUnit}>
        <DropdownMenuRadioItem value="km">Kilometres</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="mi">Miles</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuItem>Duplicate</DropdownMenuItem>
          <DropdownMenuItem>Rename</DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem variant="destructive">
        <Trash2 aria-hidden="true" />
        Remove
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
```

**Example: Open (static preview): every item kind and state**

States: `menu/open/label`, `menu/open/item`, `menu/open/highlighted`, `menu/open/disabled`, `menu/open/shortcut`, `menu/open/checkbox-checked`, `menu/open/radio-selected`, `menu/open/sub-trigger`, `menu/open/separator`, `menu/open/destructive`

```tsx
<Specimen>
  <div className={cn(menuContentClass, 'w-56')}>
    <div className="px-2 py-1.5 text-small" {...sid('menu/open/label')}>
      View
    </div>
    <div className={menuItemClass} {...sid('menu/open/item')}>
      Zoom to layer
    </div>
    <div className={menuItemClass} data-highlighted="" {...sid('menu/open/highlighted')}>
      Rename
    </div>
    <div className={menuItemClass} data-disabled="" {...sid('menu/open/disabled')}>
      Export
    </div>
    <div className={menuItemClass} {...sid('menu/open/shortcut')}>
      Search
      <span className="ms-auto text-meta tracking-widest text-muted-foreground">S</span>
    </div>
    <div className={indicatorItem} {...sid('menu/open/checkbox-checked')}>
      <span className={indicator}>
        <Check className="size-4" />
      </span>
      Legend
    </div>
    <div className={indicatorItem} {...sid('menu/open/radio-selected')}>
      <span className={indicator}>
        <Circle className="size-2 fill-current" />
      </span>
      Kilometres
    </div>
    <div className={menuItemClass} {...sid('menu/open/sub-trigger')}>
      More
      <ChevronRight className="ms-auto size-4 rtl:rotate-180" />
    </div>
    <div className="-mx-1 my-1 h-px bg-border" {...sid('menu/open/separator')} />
    <div
      className={menuItemClass}
      data-variant="destructive"
      {...sid('menu/open/destructive')}>
      <Trash2 />
      Remove
    </div>
  </div>
</Specimen>
```

### Popover

File `components/ui/popover.tsx`, status **stable**, live at `/gallery#popover`.

A small panel anchored to its trigger: details or a few controls, closed by a click outside.

**Use for**

- Details of a layer, a short settings group next to its button, the views filter menu.

**Do not use for**

- Lists of actions: Dropdown menu.
- A form or an editor: a window.
- A hint on hover: Tooltip.

**Accessibility**

- Radix Popover: role dialog, named (aria-label); Escape closes, focus back to the trigger.

**Tokens**: `popover`, `shadow`, `radius 10`

**Decision**: Popovers stay small; anything larger is a window. _Why:_ A popover closes on any outside click: long work would be lost.

**Exports**: `floatingMotion`, `popoverContentClass`, `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverAnchor`

**Example: Open on demand**

States: `popover/trigger`

```tsx
<Popover>
  <PopoverTrigger asChild>
    <Button type="button" variant="outline" {...sid('popover/trigger')}>
      <Info aria-hidden="true" />
      Open popover
    </Button>
  </PopoverTrigger>
  <PopoverContent aria-label="Layer details" className="flex flex-col gap-2">
    <p className="text-small">Forest cover</p>
    <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
    <Button type="button" size="sm" variant="secondary" className="self-start">
      Zoom to layer
    </Button>
  </PopoverContent>
</Popover>
```

**Example: Open (static preview)**

States: `popover/open`

```tsx
<Row label="Open">
  <Specimen>
    <div
      className={cn(popoverContentClass, 'flex flex-col gap-2')}
      {...sid('popover/open')}>
      <p className="text-small">Forest cover</p>
      <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
    </div>
  </Specimen>
</Row>
```

### Tooltip

File `components/ui/tooltip.tsx`, status **stable**, live at `/gallery#tooltip`.

A short hint on hover or keyboard focus: the name of an icon button and its shortcut.

**Use for**

- Icon buttons, map controls, badges.

**Do not use for**

- Anything a user must read to act: put it in the interface.
- Interactive content: Popover.

**Accessibility**

- Shown on focus as on hover; Escape hides it; it repeats the name, never replaces it.

**Tokens**: `foreground (surface)`, `background (text)`

**Decision**: Tooltips only repeat what aria-label says. _Why:_ Touch users never see them.

**Exports**: `tooltipContentClass`, `TooltipProvider`, `Tooltip`, `TooltipTrigger`, `TooltipContent`

**Example: Shown on hover or keyboard focus**

States: `tooltip/trigger`

```tsx
<Tooltip>
  <TooltipTrigger asChild>
    <IconButton aria-label="Layers" variant="outline" {...sid('tooltip/trigger')}>
      <Layers />
    </IconButton>
  </TooltipTrigger>
  <TooltipContent>Layers (L)</TooltipContent>
</Tooltip>
```

**Example: Shown (static preview)**

States: `tooltip/shown`

```tsx
<Row label="Shown">
  <Specimen>
    <div className={tooltipContentClass} {...sid('tooltip/shown')}>
      Layers (L)
    </div>
  </Specimen>
</Row>
```

## Layout

### Panel

File `components/panel.tsx`, status **stable**, board 05, live at `/gallery#panel`.

A titled card section, static or collapsible, named as a region.

**Use for**

- Groups inside the side panels; a collapsible block (code of an example).

**Do not use for**

- A floating editor: Floating window.
- A form group: FormSection.

**Accessibility**

- A named region (aria-labelledby its heading); the collapsible toggle has aria-expanded.

**Tokens**: `card`, `border`, `--mx-space-gutter`

**Decision**: One panel card for grouped content in panels. _Why:_ Board 05 floating panels.

**Exports**: `PanelProps`, `Panel`

**Example: Static, with action, collapsible open and closed, toggle focused**

States: `panel/static`, `panel/actions`, `panel/collapsible-open`, `panel/collapsible-closed`, `panel/toggle-focus`

```tsx
<div className="grid gap-3 sm:grid-cols-2">
  <Panel title="About" headingLevel={4} {...sid('panel/static')}>
    <p className="text-small text-muted-foreground">Static panel.</p>
  </Panel>
  <Panel
    title="Layers"
    headingLevel={4}
    actions={
      <IconButton aria-label="Add layer" size="sm">
        <Plus />
      </IconButton>
    }
    {...sid('panel/actions')}>
    <p className="text-small text-muted-foreground">Static panel with an action.</p>
  </Panel>
  <Panel title="Legend" headingLevel={4} collapsible {...sid('panel/collapsible-open')}>
    <p className="text-small text-muted-foreground">Collapsible, open.</p>
  </Panel>
  <Panel
    title="Filters"
    headingLevel={4}
    collapsible
    defaultOpen={false}
    {...sid('panel/collapsible-closed')}>
    <p className="text-small text-muted-foreground">Collapsible, closed.</p>
  </Panel>
  <div {...forced('focus-visible')} {...sid('panel/toggle-focus')}>
    <Panel title="Styles" headingLevel={4} collapsible>
      <p className="text-small text-muted-foreground">Collapsible, toggle focused.</p>
    </Panel>
  </div>
</div>
```

### Splitter

File `components/splitter.tsx`, status **stable**, board 04 (panel 470 px, resizable), live at `/gallery#splitter`.

Resize a pane: drag, arrow keys, or the narrower and wider buttons.

**Use for**

- The side panel width; split panes inside a window.

**Do not use for**

- Resizing a floating window: its corner grip.

**Accessibility**

- WAI-ARIA window splitter: role separator with aria-valuenow; arrows, Home/End; follows RTL.
- The step buttons shown on a tap (steps) are deprecated: see Splitter step buttons.

**Tokens**: `border`, `ring (focus)`

**Decision**: Every resizable pane uses Splitter and offers its buttons. _Why:_ Dragging alone excludes some users.

**Exports**: `SplitterProps`, `Splitter`

**Example: Rest, hover, active, focus, at minimum, at maximum**

States: `splitter/rest`, `splitter/hover`, `splitter/active`, `splitter/focus`, `splitter/min`, `splitter/max`

```tsx
<Row label="States">
  {(['rest', 'hover', 'active', 'focus', 'min', 'max'] as const).map((state) => (
    <SplitterSample key={state} state={state} />
  ))}
</Row>
```

### Splitter step buttons

File `components/splitter.tsx`, status **deprecated**, live at `/gallery#splitter-buttons`.

Narrower and wider buttons shown when the panel splitter is tapped.

**Use for**

- Nothing new: only the main panel splitter shows them today (steps).

**Do not use for**

- Any new screen: no board defines them.

**Accessibility**

- They were the single-pointer alternative to dragging the panel width (WCAG 2.5.7).

**Decision**: Deprecated: not in the boards, they appear on a tap and surprise (as the window step arrows did). Open question in TODO.md: the single-pointer way to size the side panel; default: a panel width choice in the Toolbox next to "Reset default panel sizes", then these buttons go. _Why:_ User, 2026-11-30: the narrower and wider buttons were never defined.

**Exports**: `SplitterButtonsProps`, `SplitterButtons`

**Example: Narrower and wider buttons; wider disabled at maximum**

States: `splitter/buttons`, `splitter/buttons-at-max`

```tsx
const pane = useId();
const [width, setWidth] = useState(atMax ? 192 : 144);
return (
  <div
    className="flex items-center gap-2 rounded-lg border bg-muted p-1"
    {...sid(atMax ? 'splitter/buttons-at-max' : 'splitter/buttons')}>
    <div
      id={pane}
      style={{ width }}
      className="rounded-md border bg-card p-2 text-meta text-muted-foreground">
      {width} px
    </div>
    <SplitterButtons
      controls={pane}
      value={width}
      min={96}
      max={192}
      step={24}
      onValueChange={setWidth}
      narrowerLabel={atMax ? 'Make maximum pane narrower' : 'Make pane narrower'}
      widerLabel={atMax ? 'Make maximum pane wider' : 'Make pane wider'}
    />
  </div>
);
```

### Tabs

File `components/ui/tabs.tsx`, status **stable**, board 04, 05, live at `/gallery#tabs`.

Switch between panels of the same place: Project’s views, Toolbox, Catalog.

**Use for**

- The main panel tabs; sections of a large window when they are peers.

**Do not use for**

- Steps of a process: show the steps.
- Two or three settings: show them all.

**Accessibility**

- Radix Tabs: tablist, arrow keys move, Home/End, the panel is labelled by its tab.

**Tokens**: `muted (list)`, `background (selected)`, `ring (focus)`

**Decision**: One tab look, the side panel’s (board 04). _Why:_ Tabs are rare in MapX; one look keeps them recognisable.

**Exports**: `Tabs`, `TabsList`, `tabsTriggerClass`, `TabsTrigger`, `TabsContent`

**Example: Selected, rest, disabled (arrow keys move), panel**

States: `tabs/selected`, `tabs/rest`, `tabs/disabled`, `tabs/panel`

```tsx
<Tabs defaultValue="layers" className="w-full max-w-sm">
  <TabsList aria-label="Panels">
    <TabsTrigger value="layers" {...sid('tabs/selected')}>
      Layers
    </TabsTrigger>
    <TabsTrigger value="tools" {...sid('tabs/rest')}>
      Tools
    </TabsTrigger>
    <TabsTrigger value="off" disabled {...sid('tabs/disabled')}>
      Off
    </TabsTrigger>
  </TabsList>
  <TabsContent value="layers" className="text-small" {...sid('tabs/panel')}>
    Layer list
  </TabsContent>
  <TabsContent value="tools" className="text-small">
    Tool list
  </TabsContent>
</Tabs>
```

**Example: Hover, focus (static)**

States: `tabs/hover`, `tabs/focus`

```tsx
<Row label="Hover, focus">
  <Specimen>
    <div className="inline-flex h-9 items-center rounded-lg bg-muted p-0.75 text-muted-foreground">
      <span className={tabsTriggerClass} {...forced('hover')} {...sid('tabs/hover')}>
        Hover
      </span>
      <span
        className={tabsTriggerClass}
        {...forced('focus-visible')}
        {...sid('tabs/focus')}>
        Focus
      </span>
    </div>
  </Specimen>
</Row>
```
