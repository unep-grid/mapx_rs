// SPDX-License-Identifier: GPL-3.0-or-later
// The registry of view types (contract.ts): one module per listed type.
import type { ItemType, ViewItem } from '../types';
import { cc } from './cc';
import type { Capability, ViewTypeModule } from './contract';
import { gj } from './gj';
import { rt } from './rt';
import { sm } from './sm';
import { vp } from './vp';
import { vr } from './vr';
import { vt } from './vt';
import { vz } from './vz';

export type { Capability, ViewTypeModule } from './contract';

/** Every listed type has its module (checked by the compiler). */
export const VIEW_TYPE_MODULES: Readonly<Record<ItemType, ViewTypeModule>> = {
  vt,
  rt,
  sm,
  cc,
  vp,
  vr,
  vz,
  gj,
};

/** The module of a type. */
export const viewType = (type: ItemType): ViewTypeModule => VIEW_TYPE_MODULES[type];

/** What the card of a view offers, before rights. */
export const capabilities = (view: ViewItem): ReadonlySet<Capability> =>
  viewType(view.type).capabilities(view);

/** The card of a view offers `cap`, before rights. */
export const can = (view: ViewItem, cap: Capability): boolean => capabilities(view).has(cap);

/** A type, as any string (a metadata answer, an editor form), styled by the vector style editor. */
export const vectorStyled = (type: string): boolean =>
  Object.hasOwn(VIEW_TYPE_MODULES, type) && VIEW_TYPE_MODULES[type as ItemType].vectorStyle;
