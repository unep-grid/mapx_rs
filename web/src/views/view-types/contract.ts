// SPDX-License-Identifier: GPL-3.0-or-later
// The contract of a view type (docs/views.md, "View types"): what a type
// decodes from a stored document, what its card offers, and how the map
// draws it. One module per type (vt.ts, rt.ts, …) implements it; the panel,
// the action bar, the tools and the map layers ask the registry (index.ts)
// instead of testing `view.type`, so a new type is one new module.
import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';

import type { WidgetSpec } from '../../dashboard/widgets';
import type { MessageKey } from '../../i18n/translate';

import type { ViewFilterState } from '../filters';
import type { TileUrl, ViewLayerMap } from '../map-layers';
import type { ItemType, ViewItem } from '../types';

/** What the card of a view offers (its action bar and windows), in the order of legacy `view_controls.js`. */
export type Capability =
  | 'story'
  | 'editStory'
  | 'zoom'
  | 'zoomVisible'
  | 'reset'
  | 'upload'
  | 'removeLocal'
  | 'settings'
  | 'download'
  | 'code'
  | 'table'
  | 'edit'
  | 'dashboard'
  | 'editCode'
  | 'editStyle'
  | 'delete'
  /** Shared to, shown in and imported from other projects. */
  | 'share'
  /** Its extent may be asked from the API (source metadata or features). */
  | 'serverExtent';

/** The payload a stored document decodes to (decode.ts): what the map draws. */
export type ViewPayload = Pick<
  ViewItem,
  'vector' | 'raster' | 'hosted' | 'cog' | 'cogMaxZoom' | 'zartigl'
>;

/** A sprite image of the map and its display width, or null when missing. */
export type SpriteLookup = (name: string) => { image: string; width: number } | null;

/** What a renderer may use to draw one view (map-layers.ts builds it). */
export interface DrawContext {
  readonly map: ViewLayerMap;
  /** The id of the view's source (removed with the view). */
  readonly source: string;
  /** Tile URL template of the open project; null without a project. */
  readonly tiles: TileUrl | null;
  /** Its chart colour (map-layers.ts `viewColor`). */
  readonly color: string;
  readonly sprite: SpriteLookup;
  /** The layer the view sits under (its place in the order); undefined: on top. */
  readonly before: string | undefined;
  /** Adds the layers MapLibre accepts, at the view's place in the order (or under `before`); their ids. */
  addLayers(layers: readonly LayerSpecification[], before?: string): string[];
  /** Removes a layer from the map and from ViewLayers' base-paint tracking. */
  removeLayer?(id: string): void;
  /** Updates a layer's base opacity and re-applies any view-card transparency factor. */
  setBaseOpacity?(id: string, value: number): void;
  /** Layers it added late (an engine loading): puts them back at its place in the order. */
  readonly placed: () => void;
  /** A local view left the map: its tiles' index may be freed. */
  readonly onLocalHidden: (id: string) => void;
}

/** One view drawn on the map. */
export interface Drawn {
  /** Its layer ids, bottom first. */
  readonly layers: readonly string[];
  /** The payload drawn (`ViewRenderer.specOf`): another one is drawn again. */
  readonly spec: unknown;
  /** The view left the map; `keep`: it is drawn again at once (a project switch). */
  dispose?(keep: boolean): void;
}

/** How the map draws a type. */
export interface ViewRenderer {
  /** Draws without a project (a dropped file); the others draw a placeholder there. */
  readonly local?: boolean;
  /** The payload drawn, compared by identity to see a change. */
  specOf(view: ViewItem): unknown;
  /** Draws the view; null when it draws nothing. */
  add(view: ViewItem, ctx: DrawContext): Drawn | null;
  /**
   * The payload changed while shown: `layers` draws its layers again on the
   * same source, `all` the source too, `keep` leaves it as drawn, `applied`:
   * the renderer changed what is drawn itself (the new payload is the one
   * drawn). Without it, a change is not drawn.
   */
  update?(prev: unknown, view: ViewItem): 'layers' | 'all' | 'keep' | 'applied';
  /** Filters added to its layers' own filter (filter-store.ts). */
  filters?(view: ViewItem, state: ViewFilterState): FilterSpecification[];
  /** Uses sprite images: drawn once more if an atlas arrived late. */
  usesSprites?(view: ViewItem): boolean;
}

/** One view type. */
export interface ViewTypeModule {
  readonly type: ItemType;
  /** The payload of a stored document. */
  decode(data: Record<string, unknown>): ViewPayload;
  /** What its card offers, before rights (view-actions.ts applies them). */
  capabilities(view: ViewItem): ReadonlySet<Capability>;
  /** Switched on but not drawn in this version: said once. */
  notDrawn?(view: ViewItem): MessageKey | null;
  /** How the map draws it; null: it draws nothing. */
  readonly renderer: ViewRenderer | null;
  /** Styled by the vector style editor (style window, live preview, attribute summary). */
  readonly vectorStyle: boolean;
  /** Styled by the raster style window (hosted rasters). */
  readonly rasterStyle?: boolean;
  /** Styled by the 4D cube style window (zartigl views). */
  readonly zartiglStyle?: boolean;
  /** The view with an unsaved style of its style window (live preview). */
  preview?(view: ViewItem, preview: unknown): ViewItem;
  /** Its built-in dashboard widgets (dashboard/widgets.ts), mounted while it is switched on. */
  widgets?(view: ViewItem): readonly WidgetSpec[];
}
