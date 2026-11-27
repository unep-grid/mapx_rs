// SPDX-License-Identifier: GPL-3.0-or-later
// Applies a project's map settings to the map and the MapX style
// (docs/projects.md, "Map settings on open"); ProjectMapSync decides when.
import { cameraOf, globeAllowed, maxBoundsOf, type ProjectMap } from './map-settings';

/** The parts of a MapLibre map this needs. */
export interface CameraMap {
  setMaxBounds(bounds: [[number, number], [number, number]] | null): unknown;
  fitBounds(bounds: [[number, number], [number, number]], options?: { animate?: boolean }): unknown;
  jumpTo(options: { center?: [number, number]; zoom?: number; pitch?: number; bearing?: number }): unknown;
  easeTo(options: { center?: [number, number]; zoom?: number; pitch?: number; bearing?: number }): unknown;
}

/** The parts of the MapX style this needs. */
export interface ProjectStyle {
  setGlobe(on: boolean): void;
  setBoundaryType(type: ProjectMap['boundaryType']): void;
  setCountryHighlight(codes: readonly string[]): void;
}

export interface ApplyOptions {
  /** False keeps the camera where it is (a position came with the URL). */
  move: boolean;
  /** Animate the move (a project switch); the first project jumps. */
  animate: boolean;
}

export function applyProjectMap(map: CameraMap, style: ProjectStyle, settings: ProjectMap, { move, animate }: ApplyOptions): void {
  // The limit first: a camera outside it would be pulled back.
  map.setMaxBounds(maxBoundsOf(settings.position));
  style.setGlobe(settings.globe && globeAllowed(settings));
  style.setBoundaryType(settings.boundaryType);
  style.setCountryHighlight(settings.countries);
  if (!move) return;
  const camera = cameraOf(settings.position);
  if (!camera) return;
  if (camera.kind === 'fit') {
    map.fitBounds(camera.bounds, { animate });
    return;
  }
  const { center, zoom, pitch, bearing } = camera;
  const options = { ...(center && { center }), ...(zoom !== undefined && { zoom }), ...(pitch !== undefined && { pitch }), ...(bearing !== undefined && { bearing }) };
  if (animate) map.easeTo(options);
  else map.jumpTo(options);
}
