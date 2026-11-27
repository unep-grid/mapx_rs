<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
# Search

The Catalog tab searches the public views of every public project
(legacy `search` module and search panel; board 08 "Catalog search").

## Index

`crates/api/src/search.rs`, Meilisearch (the `search` service of the stack,
`getmeili/meilisearch`). One index per interface language, `views_<lang>`
(en fr es ru zh ar de bn fa ps), documents `{id, type, title, abstract,
source_title, source_abstract, keywords, project_id, project_title,
modified_at}`: texts in the language, else English, else any; legacy HTML as
plain text. Indexed: views readable by the public (`readers` holds
`public`) whose project is public and active (legacy
`getViewsPublicForSearchIndex`).

Rebuilt by the API at start and every `MAPX_SEARCH_EVERY_MIN` minutes (15),
one rebuild at a time across API instances (a PostgreSQL advisory lock):
every language staged into `views_<lang>_next`, then all swapped with the
live indexes in one request (all languages or none), then the old ones
dropped; a failed run leaves the live indexes as they were and is logged.
A raster or custom code view brings the metadata of its `metadataId` source
only when that source is external (metadata only), as legacy. Searched (by weight): title, description, source title and
description, keywords, project title, id; filtered by type and project;
sorted by modification.

## API

`GET /api/search/views?q=&lang=&type=&offset=&limit=`: the API queries
Meilisearch, so its key (`MAPX_SEARCH_KEY`) and address (`MAPX_SEARCH_URL`)
stay private. Each hit is confirmed in the database before it is answered
(the view still public, its project public and active): the index lags the
database by up to one rebuild, a revoked view never shows meanwhile (the
total and type counts may lag that long). `lang` one of the ten (default `en`), `type` one of `vt rt cc
sm gj` (no filter syntax from the caller), `limit` 1 to 50 (20), `offset` at
most 10000, `q` at most 200 characters. Answers `{hits: [{id, type, title,
abstract, project: {id, title}}], total, types}`: matches in `title` and
`abstract` between U+0002 and U+0003 (never markup), `abstract` cropped
around them, `types` the matches by type. 503 without search configured,
502 when Meilisearch fails.

## Catalog tab

`web/src/search/CatalogTab.tsx`: a search box (as you type, a quarter of a
second after the last key), the types with their counts (toggle buttons),
the count of results (a status), and one card per result: its title and
description with matches underlined (`<mark>` elements built from the marks,
never HTML), its project, and its actions: "Display metadata" (the metadata
window, the view read in its own project) and "Open its project". "Show
more results" loads the next 20 of the results shown (never of a query
changed meanwhile). A session change (sign-in, sign-out) closes the windows
the previous caller opened (metadata, table).

## Tests

- `crates/api/src/search.rs`: plain text of legacy HTML, documents by language.
- `crates/api/tests/search.rs`, against a fake Meilisearch: only public views
  of public projects indexed, built aside then swapped; the search route
  bounded (type, language, limit), marks passed through, 503 without search.
- `web/src/search/catalog.test.ts`: marks, decoding, the route.
- `web/e2e/catalog.spec.ts`: the seeded public view found, marked, filtered
  by type, its metadata and its project (axe).

## Later

Legacy also offered facets by keyword and year, a direct link, and
"activate this view" in the current project (a temporary external view):
TODO follow-ups.
