// SPDX-License-Identifier: GPL-3.0-or-later
// Made-up views for the panel until the API serves them (M4, docs/views.md):
// a hand-written set and a seeded generator for large lists. Loaded lazily
// (source.ts), like the API answer will be.
import type { AccessGroup, I18nText, View, ViewExtent, ViewType } from './types';

const PROJECT = 'MX-FIXTURE-PROJECT';

interface Spec {
  id: string;
  type: ViewType;
  title: I18nText;
  abstract?: I18nText;
  collections: string[];
  classes?: string[];
  extent: ViewExtent;
  readers?: AccessGroup[];
}

const make = (s: Spec, i: number): View => ({
  id: s.id,
  versionId: String(1000 + i),
  type: s.type,
  projectId: PROJECT,
  editorId: '1',
  modifiedAt: `2026-0${(i % 9) + 1}-1${i % 10}T09:30:00Z`,
  readers: s.readers ?? ['public'],
  editorGroups: ['publishers'],
  data: {
    title: s.title,
    abstract: s.abstract ?? {},
    classes: s.classes ?? [],
    collections: s.collections,
    projects: [PROJECT],
    geometry: { type: s.type === 'rt' ? 'raster' : 'polygon', extent: s.extent },
  },
});

const ext = (lng1: number, lat1: number, lng2: number, lat2: number): ViewExtent => ({
  lng1,
  lat1,
  lng2,
  lat2,
});

const SPECS: Spec[] = [
  {
    id: 'MX-FX-001',
    type: 'vt',
    title: {
      en: 'Protected areas',
      fr: 'Aires protégées',
      es: 'Áreas protegidas',
      ru: 'Охраняемые территории',
    },
    abstract: { en: 'Terrestrial and marine protected areas.' },
    collections: ['Biodiversity'],
    extent: ext(-170, -55, 175, 75),
  },
  {
    id: 'MX-FX-002',
    type: 'vt',
    title: { en: 'Coastal ecosystems', fr: 'Écosystèmes côtiers' },
    collections: ['Biodiversity'],
    extent: ext(-20, -35, 55, 37),
  },
  {
    id: 'MX-FX-003',
    type: 'rt',
    title: { en: 'Forest cover 2020', fr: 'Couvert forestier 2020' },
    collections: ['Biodiversity'],
    extent: ext(-180, -60, 180, 80),
  },
  {
    id: 'MX-FX-004',
    type: 'vt',
    title: { en: 'Mangroves' },
    collections: ['Biodiversity'],
    extent: ext(-110, -30, 160, 30),
  },
  {
    id: 'MX-FX-005',
    type: 'rt',
    title: { en: 'Mean annual temperature', es: 'Temperatura media anual' },
    collections: ['Climate'],
    extent: ext(-180, -60, 180, 85),
  },
  {
    id: 'MX-FX-006',
    type: 'rt',
    title: { en: 'Annual precipitation', zh: '年降水量' },
    collections: ['Climate'],
    extent: ext(-180, -60, 180, 85),
  },
  {
    id: 'MX-FX-007',
    type: 'sm',
    title: { en: 'Drought in the Sahel', fr: 'La sécheresse au Sahel' },
    collections: ['Climate'],
    extent: ext(-18, 10, 40, 22),
  },
  {
    id: 'MX-FX-008',
    type: 'vt',
    title: { en: 'Flood events 2000–2025' },
    collections: ['Disaster risk'],
    extent: ext(-125, -45, 150, 60),
  },
  {
    id: 'MX-FX-009',
    type: 'vt',
    title: { en: 'Earthquake epicentres' },
    collections: ['Disaster risk'],
    extent: ext(-180, -60, 180, 70),
  },
  {
    id: 'MX-FX-010',
    type: 'vt',
    title: { fr: 'Zones exposées aux cyclones' },
    collections: ['Disaster risk'],
    extent: ext(40, -30, 100, 25),
  },
  {
    id: 'MX-FX-011',
    type: 'cc',
    title: { en: 'Live wildfire hotspots' },
    collections: ['Disaster risk'],
    extent: ext(-180, -60, 180, 80),
  },
  {
    id: 'MX-FX-012',
    type: 'vt',
    title: { en: 'Mining concessions', fr: 'Concessions minières', es: 'Concesiones mineras' },
    collections: ['Extractives'],
    extent: ext(10, -15, 32, 6),
  },
  {
    id: 'MX-FX-013',
    type: 'vt',
    title: { en: 'Oil and gas fields' },
    collections: ['Extractives'],
    extent: ext(-10, 15, 60, 40),
  },
  {
    id: 'MX-FX-014',
    type: 'vt',
    title: { en: 'Artisanal gold mining sites' },
    collections: ['Extractives'],
    extent: ext(-17, 4, 4, 16),
  },
  {
    id: 'MX-FX-015',
    type: 'vt',
    title: { en: 'Rivers and lakes', fr: 'Rivières et lacs', de: 'Flüsse und Seen' },
    collections: ['Water'],
    extent: ext(-180, -56, 180, 80),
  },
  {
    id: 'MX-FX-016',
    type: 'vt',
    title: { en: 'Groundwater stress' },
    collections: ['Water'],
    extent: ext(-180, -56, 180, 75),
  },
  {
    id: 'MX-FX-021',
    type: 'vt',
    title: { it: 'Laghi alpini' },
    collections: ['Water'],
    extent: ext(5, 44, 16, 48),
  },
  {
    id: 'MX-FX-017',
    type: 'vt',
    title: { ar: 'مصادر المياه في حوض النيل' },
    collections: ['Water'],
    extent: ext(22, -4, 40, 32),
  },
  {
    id: 'MX-FX-018',
    type: 'rt',
    title: { en: 'Population density', fa: 'تراکم جمعیت' },
    collections: [],
    extent: ext(-180, -60, 180, 80),
  },
  {
    id: 'MX-FX-019',
    type: 'vt',
    title: { en: 'Administrative boundaries' },
    collections: [],
    extent: ext(-180, -60, 180, 85),
  },
  {
    id: 'MX-FX-020',
    type: 'sm',
    title: { en: 'Ecosystem restoration stories', fr: 'Récits de restauration des écosystèmes' },
    collections: ['Biodiversity'],
    extent: ext(-80, -40, 120, 50),
    readers: ['members'],
  },
];

/**
 * About twenty realistic views: several categories, multilingual titles, one
 * Arabic only and one Italian only (not an interface language).
 */
export const HAND_WRITTEN: View[] = SPECS.map(make);

/** Small fast PRNG (mulberry32): same seed, same sequence. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SUBJECTS = [
  'Forest',
  'Wetland',
  'Cropland',
  'River basin',
  'Coral reef',
  'Glacier',
  'Soil carbon',
  'Air quality',
  'Mining',
  'Settlement',
  'Road network',
  'Fire',
];
const MEASURES = ['cover', 'change', 'loss', 'risk', 'density', 'monitoring', 'extent', 'trend'];
const CATEGORIES = [
  'Agriculture',
  'Biodiversity',
  'Climate',
  'Disaster risk',
  'Energy',
  'Extractives',
  'Health',
  'Infrastructure',
  'Land',
  'Oceans',
  'Urban',
  'Water',
];

/**
 * `n` made-up views, deterministic for a seed: titles from word lists (some
 * also in French), twelve categories plus some without one, random extents.
 */
export function generateViews(n: number, seed = 1): View[] {
  const rnd = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T;
  const views: View[] = [];
  for (let i = 0; i < n; i++) {
    const num = String(i + 1).padStart(4, '0');
    const en = `${pick(SUBJECTS)} ${pick(MEASURES)} ${num}`;
    const lng1 = Math.round(rnd() * 300 - 180);
    const lat1 = Math.round(rnd() * 140 - 80);
    const extent = ext(
      lng1,
      lat1,
      Math.min(180, lng1 + 5 + Math.round(rnd() * 60)),
      Math.min(85, lat1 + 5 + Math.round(rnd() * 40)),
    );
    const title: I18nText = rnd() < 0.2 ? { en, fr: `${en} (fr)` } : { en };
    const collections = rnd() < 0.05 ? [] : [pick(CATEGORIES)];
    views.push(
      make(
        {
          id: `MX-GEN-${seed}-${num}`,
          type: pick(['vt', 'vt', 'vt', 'rt', 'sm', 'cc'] as const),
          title,
          collections,
          extent,
        },
        i,
      ),
    );
  }
  return views;
}

/**
 * A list state for made-up views, as a project would keep one: a group per
 * category (by name), views without one in a last "Other views" group, views
 * by title within their group.
 */
export function categoryState(views: readonly View[]): unknown[] {
  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  const title = (v: View) => (v.data.title as I18nText | undefined)?.en ?? v.id;
  const category = (v: View) =>
    Array.isArray(v.data.collections) && typeof v.data.collections[0] === 'string'
      ? v.data.collections[0]
      : '';
  const names = [...new Set(views.map(category))].sort((a, b) =>
    a === '' ? 1 : b === '' ? -1 : collator.compare(a, b),
  );
  return names.flatMap((name, i) => {
    const group = `group-${i + 1}`;
    const inside = views
      .filter((v) => category(v) === name)
      .sort((a, b) => collator.compare(title(a), title(b)));
    return [
      { id: group, type: 'group', group: 'root', title: { en: name || 'Other views' } },
      ...inside.map((v) => ({ id: v.id, type: 'item', group })),
    ];
  });
}
