// SPDX-License-Identifier: GPL-3.0-or-later
// Metadata of a view (docs/views.md, "Metadata"): `GET .../metadata`,
// decoded as untrusted (source metadata is free JSON written by editors):
// only strings, numbers and known shapes are kept; URLs must be http(s).
import { decodeI18n } from './decode';
import type { I18nText } from './types';

export interface ViewRecord {
  id: string;
  type: string;
  title: I18nText;
  abstract: I18nText;
  createdAt: string | null;
  modifiedAt: string | null;
  project: string | null;
  projects: { id: string; title: I18nText }[];
  readers: string[];
  editorGroups: string[];
  /** E-mail of its author (group `self`), for them and members of its project; else null. */
  author: string | null;
  metadataUrl: string | null;
}

export interface Link {
  url: string;
  label: string;
}

export interface Contact {
  name: string;
  email: string | null;
  role: string;
  organisation: string;
  address: string;
}

export interface SourceDoc {
  id: string;
  /** Place among the parts of a join (0: the source itself). */
  part: number;
  /** Column prefix of a joined part (legacy `_prefix`): its attributes are named so in the layer. */
  prefix: string;
  title: I18nText;
  abstract: I18nText;
  notes: I18nText;
  attribution: string;
  citation: string;
  keywords: string[];
  keywordsM49: string[];
  keywordsGemet: string[];
  topics: string[];
  languages: string[];
  contacts: Contact[];
  licenses: { name: string; text: string }[];
  homepage: Link | null;
  downloads: Link[];
  annexes: Link[];
  periodicity: string;
  releasedAt: string;
  modifiedAt: string;
  timeless: boolean | null;
  startAt: string;
  endAt: string;
  /** Attribute name → description by language, alias by language. */
  attributes: { name: string; description: I18nText; alias: I18nText }[];
}

export interface ViewMetadata {
  view: ViewRecord;
  sources: SourceDoc[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Record<string, unknown> => (isObject(v) ? v : {});
const str = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** An http(s) URL, else null: metadata links never run code (`javascript:`) on a click. */
export function safeUrl(v: unknown): string | null {
  const s = str(v);
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function link(v: unknown): Link | null {
  const o = obj(v);
  const url = safeUrl(o.url);
  return url ? { url, label: str(o.label) || new URL(url).hostname } : null;
}

const links = (v: unknown): Link[] => (Array.isArray(v) ? v.flatMap((x) => link(x) ?? []) : []);

/** One mailbox, nothing a `mailto:` would read as headers or more recipients (?, &, %, commas, spaces). */
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function contact(v: unknown): Contact | null {
  const c = obj(v);
  const name = str(c.name);
  const email = EMAIL.test(str(c.email)) ? str(c.email) : null;
  if (!name && !email) return null;
  const address = [c.address, c.postal_code, c.city, c.state, c.country]
    .map(str)
    .filter(Boolean)
    .join(', ');
  return { name, email, role: str(c.function), organisation: str(c.organisation_name), address };
}

export function decodeSource(v: unknown): SourceDoc | null {
  const s = obj(v);
  const id = str(s.id);
  if (!id) return null;
  const m = obj(s.meta);
  const text = obj(m.text);
  const kw = obj(text.keywords);
  const issuance = obj(obj(m.temporal).issuance);
  const range = obj(obj(m.temporal).range);
  const aliases = obj(text.attributes_alias);
  const part = typeof s.part === 'number' && Number.isInteger(s.part) && s.part >= 0 ? s.part : 0;
  return {
    id,
    part,
    prefix: str(s.prefix),
    title: decodeI18n(text.title),
    abstract: decodeI18n(text.abstract),
    notes: decodeI18n(text.notes),
    attribution: str(text.data_attribution),
    citation: str(text.citation),
    keywords: strs(kw.keys),
    keywordsM49: strs(kw.keys_m49),
    keywordsGemet: strs(kw.keys_gemet),
    topics: strs(kw.keys_topic),
    languages: Array.isArray(obj(text.language).codes)
      ? (obj(text.language).codes as unknown[]).map((c) => str(obj(c).code)).filter(Boolean)
      : [],
    contacts: Array.isArray(obj(m.contact).contacts)
      ? (obj(m.contact).contacts as unknown[]).flatMap((c) => contact(c) ?? [])
      : [],
    licenses: Array.isArray(obj(m.license).licenses)
      ? (obj(m.license).licenses as unknown[])
          .map((l) => ({ name: str(obj(l).name), text: str(obj(l).text) }))
          .filter((l) => l.name || l.text)
      : [],
    homepage: link(obj(m.origin).homepage),
    downloads: links(obj(obj(m.origin).source).urls),
    annexes: links(obj(m.annex).references),
    periodicity: str(issuance.periodicity),
    releasedAt: str(issuance.released_at),
    modifiedAt: str(issuance.modified_at),
    timeless: typeof range.is_timeless === 'boolean' ? range.is_timeless : null,
    startAt: str(range.start_at),
    endAt: str(range.end_at),
    attributes: Object.entries(obj(text.attributes)).map(([name, d]) => ({
      name,
      description: decodeI18n(d),
      alias: decodeI18n(aliases[name]),
    })),
  };
}

export function decodeMetadata(body: unknown): ViewMetadata | null {
  const b = obj(body);
  const v = obj(b.view);
  const id = str(v.id);
  if (!id) return null;
  return {
    view: {
      id,
      type: str(v.type),
      title: decodeI18n(v.title),
      abstract: decodeI18n(v.abstract),
      createdAt: str(v.createdAt) || null,
      modifiedAt: str(v.modifiedAt) || null,
      project: str(v.project) || null,
      projects: Array.isArray(v.projects)
        ? v.projects.flatMap((p) =>
            str(obj(p).id) ? [{ id: str(obj(p).id), title: decodeI18n(obj(p).title) }] : [],
          )
        : [],
      readers: strs(v.readers),
      editorGroups: strs(v.editorGroups),
      author: typeof v.author === 'string' && v.author.trim() ? v.author.trim() : null,
      metadataUrl: safeUrl(v.metadataUrl),
    },
    sources: Array.isArray(b.sources) ? b.sources.flatMap((s) => decodeSource(s) ?? []) : [],
  };
}

export async function viewMetadata(
  project: string,
  view: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<ViewMetadata | null> {
  try {
    const res = await fetchFn(
      `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}/metadata`,
      { credentials: 'same-origin', signal },
    );
    return res.ok ? decodeMetadata(await res.json()) : null;
  } catch {
    return null;
  }
}
