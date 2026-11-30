<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
# Search

The Catalog tab searches the public views of every public project
(legacy `search` module and search panel; board 08 "Catalog search").

## Index

`crates/api/src/search.rs`, Meilisearch (the `search` service of the stack,
`getmeili/meilisearch`). One index per interface language, `views_<lang>`
(en fr es ru zh ar de bn fa ps), primary key `view_id`.

**Documents keep the legacy shape** (legacy `getViewsPublicForSearchIndex`
and `processDocuments`): aggregators query the public index with these
field names. `mapx_search_documents()` (migration 0022) builds one row per
view, multilingual; the API resolves each text in the language of the
index (else English, else any) and drops the multilingual objects:

- the view: `view_id`, `view_type`, `view_title`, `view_abstract` (plain
  text), `view_extent`, `view_created_at` (its first version),
  `view_modified_at`;
- its projects: `project_id` (its own), `projects_id`, `projects_title`,
  `projects_description` (the public and active projects showing it, in
  the same order), `project_title` (its own project's, only when that one
  is public and active: a private project is never named);
- its source metadata: `source_title`, `source_abstract`, `source_notes`,
  `source_keywords` (trimmed, lower case), `source_keywords_gemet` (ids)
  and `source_keywords_gemet_label`, `source_keywords_m49` (ISO3 and
  `m49_` codes) and `source_keywords_m49_label`, `source_keywords_topic`,
  attribution, citation, languages, contacts, licences, homepage, URLs,
  annexes, periodicity, timeless flag, `source_bbox`;
- dates as seconds since the epoch: `source_start_at`, `source_end_at`,
  `source_released_at`, `source_modified_at` (a date before the year 1000
  counts as none, legacy `0001-01-01` included); `range_start_at` and
  `range_end_at` the earliest and latest of all dates, their years (UTC)
  `range_start_at_year`, `range_end_at_year`, and `range_years`.

Not kept from legacy: `source_tiles` (built from the legacy API address)
and `source_estimated_bbox`.

Indexed: views readable by the public (`readers` holds `public`) shown in
at least one public and active project: their own, a project importing them
(external views) or one they are shared to (`data.projects`), as legacy.
GEMET labels come from `gemet_terms`, place names from `translations`
(`mapx_m49_names`). No place synonyms (legacy `generateLocaleSynonyms`):
the documents hold the codes and their names already, and a code as a
synonym turns words into countries ("can" for Canada, "per" for Peru).
Settings as
legacy `config.js`: searched (by weight) titles, descriptions, keywords,
place and GEMET labels, notes, project titles, ids; filterable: type,
keywords, places, GEMET labels, projects, years and dates; ranking rules
with `view_modified_at:asc` last.

Rebuilt by the API at start and every `MAPX_SEARCH_EVERY_MIN` minutes (15),
one rebuild at a time across API instances (a PostgreSQL advisory lock):
every language staged into `mapx_staging_<lang>` (outside `views_*`, so
the public key never reaches a staging index), then all swapped with the
live indexes in one request (all languages or none), then the old ones
dropped; a failed run leaves the live indexes as they were and is logged.
A raster or custom code view brings the metadata of its `metadataId`
source only when that source is external (metadata only), as legacy.

## Public search (aggregators)

Legacy MapX exposed Meilisearch with a search-only key; aggregators use it,
so it stays:

- `search.mapx.rs` (Traefik) reaches Meilisearch for `/health`,
  `/multi-search` and `/indexes/views_<lang>/search` only; keys, settings,
  tasks and documents answer 404 from outside (`scripts/stack-smoke.sh`).
- The API ensures a key named `mapx-public-search`, actions `search` on
  `views_*` only (created when missing, once even for concurrent calls,
  then kept in memory; never the key the API holds).
- `GET /api/search/config` (anyone, legacy "Get search API key and
  configuration", a toolbox tool): `{url, key, index: "views_{language}",
  languages, primaryKey}`; `url` is `MAPX_SEARCH_PUBLIC_URL`; 503 without
  it or without search.

## API

`GET /api/search/views?q=&lang=&offset=&limit=` and the filters, repeated
keys: `type` (one of `vt rt cc sm gj`; any of them), `keyword`, `gemet`
(labels) and `place` (ISO3 or `m49_000` codes), each one required (legacy
facets combine with AND), `from` and `to` (years the view's range
overlaps: `range_start_at_year <= to AND range_end_at_year >= from`, the
legacy slider). Values: at most 20 per kind, 100 characters, no control
character and no backslash (it does not round-trip through the filter
syntax); quoted, their quotes escaped, as legacy (`attr = "value"`), never
filter syntax from the caller; `from` after `to` is refused (`bad_year`). The API queries Meilisearch with its own key. Each
hit is confirmed in the database before it is answered (still public,
still shown in a public and active project): the index lags the database by
up to one rebuild (the total and counts may lag that long). `lang` one of
the ten (default `en`), `limit` 1 to 50 (20), `offset` at most 10000, `q`
at most 200 characters.

Answers `{hits: [{id, type, title, abstract, project: {id, title}, keywords,
gemet, places, years}], total, next, facets: {types, keywords, gemet,
places}, places: {code: name}}`: `next` the offset of the next page (after
every hit Meilisearch gave, those left out as revoked included); matches in `title` and `abstract` between U+0002
and U+0003 (never markup), `abstract` cropped around them; `project` its
own when public, else the first public project showing it; `years` the
first and last year or null; `facets` the matches by value given the query
and filters; `places` the names, in the language, of the places in hits
and facets. 503 without search configured, 502 when Meilisearch fails.

## Catalog tab

`web/src/search/CatalogTab.tsx` (board 08 "Catalog search", legacy search
tool): a search box (as you type, a quarter of a second after the last
change), the **advanced filters** button (the count of filters on, a dot),
and **Clear** (query and filters).

- **Advanced filters**, inline under the search box (no floating panel):
  the temporal range (a two-thumb slider, 1950 to this year, legacy), then
  disclosures with the values and their counts, picked values kept even
  without a match: Keywords (open), Keywords GEMET, Geographic keywords
  (regions, the world included, apart from countries), View type. The
  facet options are the views Filters ones (`components/facets.tsx`).
- **Results**: a card per view, as legacy: its title and description with
  matches underlined (`<mark>` elements built from the marks, never HTML),
  its project, its actions (**Direct link**: `?project=&viewsOpen=` in a new
  tab, the view put on the map once that project is shown, not another
  one shown first; **Metadata**: the
  metadata window, the view read in its project; **Activate this view**,
  see below; **Open its project**), its
  keywords and GEMET terms (eight, then "n more"), places and type, and its
  first and last year. A click on any of these filters by it (pressed and
  underlined), again removes it.
- "Show more results" loads the next 20 from where the server says (`next`),
  a view already shown once only, never for a query changed meanwhile
  (a new query frees the button). Years from cards stay within the slider
  range; a bound set past the other drops the other. A session change (sign-in, sign-out) closes the
  windows the previous caller opened (metadata, table).

The toolbox "Get search API key and configuration" (`SearchApiDialog.tsx`)
shows the public host, the search-only key, the index pattern and a request
example, each with a copy button.

## Tests

- `crates/api/src/search.rs`: plain text of legacy HTML, a document in a
  language (legacy fields, labels, lower-case keywords).
- `crates/api/tests/search.rs`, against a fake Meilisearch: what is indexed
  (a public view shared into a public project included), legacy settings,
  built aside then swapped; the search route bounded and escaped (types OR,
  facets AND, years), marks passed through, place names, revocation, 503;
  the search-only key created once and given with its configuration.
- `web/src/search/catalog.test.ts`, `CatalogTab.test.tsx`,
  `SearchApiDialog.test.tsx`: decoding, the route with repeated keys, the
  card (actions, chips, years), filters from chips and the panel, axe.
- `web/e2e/catalog.spec.ts`: the seeded public view found, marked,
  filtered by its type chip and in the panel, its metadata, activated (on in
  the project's list), its project (axe).
- `crates/api/tests/views.rs`: a view of the catalog reads in another
  project (not a private or members-only one), never in its list.
- `ViewsPanel.test.tsx`: a temporary view first, badged, never moved,
  unlinked from its card.
- `scripts/stack-smoke.sh`: the public search host hides keys; the
  configuration is served.

## Temporary views ("Activate this view")

Legacy temporary views: a view of the catalog put on the map in the
project open, without changing the project.

- **API.** `GET /projects/{id}/views/{view}` `{view}`: one view as the
  caller reads it in the project; a view of the public catalog (readable by
  the public and shown in a public and active project, the rule of the
  index) also reads in any project the caller may open, and so do its
  tiles, extent, summary, table and metadata (`views::readable` with one
  view). Never in the project's list, and never `editable` there (whatever
  the caller's role in that project). A project the caller may not see:
  404.
- **Catalog.** "Activate this view" (a toggle, pressed while the view is on;
  only with a project open): a view of the project goes on the map; another
  one is read in the project, added to the list for the session and put on
  the map, and a notification says it goes when the project reloads. While the
  view loads the toggle is busy (`aria-busy`), never disabled, so focus
  stays; another project shown meanwhile gets nothing.
- **List.** Temporary views come first, with the badge "This view is
  temporarily linked to this project" (in place of "shared"), out of the
  list state: never saved, moved or dragged, nothing dropped next to them.
  A view whose id the saved state already holds (an item kept hidden)
  shows once, in that place. Their card offers "Remove / Unlink this
  temporary view", which also drops its filters (and "Import as external
  view", later). Another project shown drops them; the same project loaded
  again (a sign-in, a sign-out) keeps them, on the map if they were.
- **Tab.** The Catalog tab stays mounted once opened: its query, filters
  and results survive a visit to another tab.
