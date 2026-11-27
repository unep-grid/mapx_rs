# Projects

A project groups views, members and settings. Roles and visibility are in
[auth.md](auth.md) ("Roles"); this page covers listing, opening and
switching projects.

## API

All answers are personal and `no-store`; a project the caller may not see
answers 404 `not_found`, as a missing one.

| Route | Answer |
|---|---|
| `GET /projects` | `{projects: [...]}`: every project the caller may see |
| `GET /projects/default` | `{id}`: `MAPX_PROJECT_DEFAULT` when the caller may see it, else `null` |
| `GET /projects/{id}` | one project, as in the list |
| `GET /projects/{id}/role` | `{project, role, root}` |
| `GET /projects/{id}/views` | `{views: [...]}`: the views the caller reads (docs/views.md, "API") |
| `PUT` / `DELETE /projects/{id}/favorite` | 204; signed-in callers only (401 `sign_in_required`) |

A project item: `id`, `title` and `description` (i18n objects: the app picks
the language), `orgName`, `topics` (the legacy project themes, ISO topic
categories), `featuredRank`, `archived` (legacy `legacy` flag), `isPublic`,
`allowJoin`, `hasLogo`, `createdAt` / `modifiedAt` (ISO 8601), `role`,
`isMember` (a membership row exists; root is admin without one),
`isFavorite`, `viewCount` (current views of the project), `memberCount`.

Favourites stay where legacy MapX kept them, `users.preferences.favorite_projects`
(an array of project ids); other preferences are left as they are.

## Current project

`?project=<id>` in the URL names the open project. Without it, or when the
caller may not see it, the app opens the default project
(`MAPX_PROJECT_DEFAULT`, the legacy Helm value `projectDefault`) and says
"Access denied" once for a hidden one; that correction replaces the URL
(no history entry). Opening another project from the list adds a history
entry, so back and forward switch projects. Only a 404 falls back to the
default: a failed request keeps the URL and says the projects could not be
loaded. Only the latest navigation (start, switch, back or forward, session
change) updates the state and the URL. After a sign-in or sign-out, what
the previous caller could see goes at once (open project, list, late
answers), then both reload. Without any visible project the header reads
"MapX".

The header shows the project title (interface language, then English, then
any); the login row shows "email – role" (root reads as Administrator,
board 08).

## Project browser

The folder button of the side panel opens "List of projects" (legacy
`app/src/js/project/list.js`, rebuilt in React on the app's components):

- Search field (title, description, organisation, id; no case, no accents)
  and the search tools: scope (all projects / my projects: memberships),
  role, themes (all picked themes must be on the project), sort (default,
  name, creation date, views, collaborators), "Reset all".
- Default order, as legacy: favourites (by title), featured projects (by
  rank), the others by title, archived ones last.
- A row: avatar (title initial) with a role badge, title, featured and
  archived marks, favourite star (signed in), description, organisation and
  first two themes, views and collaborators. The title is the row's only
  button, stretched over the row; the star is a separate toggle button.
- Footer: "Projects shown: n of m" and Close.
- A favourite shows at once; its star waits until the API answers, a refusal
  restores it and says so. The star's name holds the project title.
- Search also covers the displayed theme names; "Reset all" clears the
  search and the tools.

Not yet: logos (`hasLogo` is given; the logo route comes with project
configuration), featured curation by root, joining a project (`allowJoin`).

## Tests

- `crates/api/tests/projects.rs`: visibility per caller, item fields,
  default project, favourites (idempotent, other preferences kept).
- `web/src/projects/*.test.ts(x)`: decoding, selection and sort rules, the
  store (URL, default, races, history, failures, session change,
  favourites), the browser (order, marks, search, tools, favourites, axe).
- `web/e2e/projects.spec.ts`: switch between the seeded `MX-DEV-PUBLIC` and
  `MX-DEV-OPEN`, back and forward (the gate seeds the stack first).
