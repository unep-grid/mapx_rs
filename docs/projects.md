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
| `POST /projects` `{name}` | a new project; root and creators only ("Creation") |
| `GET /projects/{id}/deletion`, `DELETE /projects/{id}` | deletion of an archived project; root and creators ("Deletion") |
| `PUT /projects/{id}/archived`, `PUT /projects/{id}/featured` | archive and restore (root and creators), featured rank (root) ("Archive") |
| `GET /projects/default` | `{id}`: `MAPX_PROJECT_DEFAULT` when the caller may see it, else `null` |
| `GET /projects/{id}` | one project, as in the list |
| `GET /projects/{id}/role` | `{project, role, root}` |
| `GET /projects/{id}/views` | `{views: [...]}`: the views the caller reads (docs/views.md, "API") |
| `GET` / `PUT` / `POST /projects/{id}/members` | members and roles; admins and root only ("Members") |
| `POST /projects/{id}/invitations`, `GET` / `POST /projects/invitations/{token}[/accept]` | invitations ("Invitations") |
| `GET` / `PUT /projects/{id}/settings` | the settings; admins and root only ("Settings") |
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

## Creation

Root and the project creators create projects, as in legacy MapX
(`api/modules/project/create.js`). Creators are user ids in
`MAPX_PROJECT_CREATOR_IDS` (the legacy Helm `projectCreators`, same forms as
`MAPX_ROOT_IDS`; stack: publisher@ and e2e-admin@); the session answer
says `isProjectCreator`. The Toolbox "Projects" tools show "Add a new
project" to every signed-in user, disabled for the others, as legacy.

`POST /projects` `{name}`: an English name of 3 to 50 characters, not the
title of another project in any language (ignoring case; the same lock as
settings saves). Legacy checked the English titles only; any language here,
as the settings do, so a new project never starts with a title its
settings would refuse. 201 with the project as listed; 401, 403 `forbidden`,
422 `name_length`, 409 `name_taken`. The id is `MX-` and five groups of
three capitals or digits; the creator is admin and contact; the project is
private, active, on the whole world (`{lat: 0, lng: 0, z: 1}`), Web
Mercator, UN boundaries. The project and its answer are written and read
in one transaction. The app opens it at once (a dialog never closes on a
creation on its way); its settings are then
edited in "Project configuration".

## Archive

Legacy `setLegacyProject` and `setFeaturedProject`
(`api/modules/project/browser.js`): root and the project creators who can
see a project archive and restore it (the legacy `legacy` flag, our
`is_legacy`); root features a project. Each change runs under the project
row lock; an automatic rank also under one advisory lock, so two features
at once never read the same last rank. Projects carry `isDefault` (the
configured default project) in the list and in `GET /projects/{id}`.

| Route | Answer |
|---|---|
| `PUT /projects/{id}/archived` `{archived}` | `{archived}`; 401, 403 (not a creator; an admin of the project is not enough, as legacy), 404 (not seen, not active), 409 `featured` (unfeature first) / `default_project`, 422 `bad_body` |
| `PUT /projects/{id}/featured` `{featured, rank?}` | `{featuredRank}`: the rank given (0 to 1 000 000), else after the last featured one (+1000, legacy), or null; root only; 409 `archived` (restore first), 422 `bad_body` |

In the project browser, root and creators have a menu per row ("Project
actions"): Archive / Unarchive project, Feature project / Remove from
featured (root), and Delete project for an archived one that is not open.
What the project's state forbids stays in the menu, reached by the arrow
keys but never chosen (`aria-disabled`), its reason as its description:
"Remove this project from Featured before archiving it", "Unarchive this
project before adding it to Featured", "The default project cannot be
archived.". A change says so in a notification ("… archived", "… unarchived",
"… featured", "… removed from featured"); a refusal on a list changed
meanwhile gives the same reason. The list then reloads (archived projects
sort last) and the open project is read again; when the row has left the
list (a filter), focus goes back to the search box.

## Deletion

Root and the project creators delete archived projects, as legacy MapX
(`api/modules/project/delete/`): from the list of projects, "Delete project" in the
menu of an archived row (never on the open project), then a dialog with the
analysis and the project name (English) typed again.

| Route | Answer |
|---|---|
| `GET /projects/{id}/deletion` | `{projectId, title, confirm, views, sources, themes, sharedWith, usedElsewhere}`: what goes, the text to type, and what blocks it |
| `DELETE /projects/{id}` `{confirm}` | 204; 401, 403 `forbidden` (not a creator), 404, 409 `not_archived` / `default_project` / `in_use`, 422 `confirm_mismatch` |

Guards (both routes): the caller is root or a creator who can see the
project (an admin of the project is not enough, as in legacy; a project
hidden from the caller answers 404), the project is active and archived
(legacy `legacy` flag), and it is not the default project. The deletion
runs in one transaction, under the project lock: the project's views (their
external references in other projects follow), its sources and their data
tables (`layers.<source id>`, dropped by the SQL function `mapx_drop_layer`
with the id as a bound parameter), its themes, then the project (members,
contacts, invitations follow).

Unlike legacy, nothing of another project is removed. The deletion is
blocked (409 `in_use`, each listed in the analysis as `{kind, id,
projectId, sourceId?}`) while a view (`view`) or join source (`join`) of
another project or of none, in any version, uses a source of the project;
while a view or source of the project has a version owned by another
project (`version`); or while another project opens with a theme of the
project (`theme`). Legacy deleted those views and sources of the other
projects too. Views of the project shown in other projects (`data.projects`,
`sharedWith`) leave them, as external references do. The text to type is
the English title, else the id. The analysis inside the deletion locks the
project row, so a settings save waits; source and view edits arrive with
M5 and will take the same lock. `mapx_drop_layer` refuses anything but a
legacy source id (`[a-z0-9_]`, 1–63 bytes: PostgreSQL cuts longer names). Legacy's staged session (start, progress over WebSocket, commit or
stop) becomes the analysis and the typed confirmation before a single
transaction (question in TODO.md).

## Settings

Admins of a project (root included) edit its settings from the Toolbox,
group "Projects", "Project configuration": a dialog rebuilt from the legacy
project configuration (`tools_project_config.R`), in four sections.

| Section | Fields |
|---|---|
| Project info | title and description by language (English, the interface language and every language with a text shown, the others folded), topics (ISO 19115, the legacy project themes), alias, organisation (name, contact name and email), terms of use |
| Appearance | default theme: a built-in theme, a stored theme (kept, shown by id), or the MapX default |
| Map settings | countries to highlight (ISO 3166 alpha-3, names from the legacy dictionary), initial position (zoom, centre, pitch, bearing, extent; "Use the current map view"), fit to extent, limit panning, projection, globe disabled, boundary type (UN, WMO, OSM, none) |
| Access | public, membership requests allowed |

`GET /projects/{id}/settings` answers those fields (`title`, `description`,
`topics`, `alias`, `orgName`, `orgContactName`, `orgContactEmail`,
`termsOfUse`, `theme`, `countries`, `mapPosition`, `mapProjection`,
`mapBoundaryType`, `isPublic`, `allowJoin`) with `id` and `modifiedAt`.
`PUT` takes the same fields and the `modifiedAt` the edit started from, and
answers the saved settings. Texts are trimmed; blank ones are dropped.
Saves run one at a time (a transaction-scoped advisory lock): the checks
against other projects, the write and the answer see the same state, so two
projects never take the same title or alias. While a save is on its way the
form is frozen.

| Answer | When |
|---|---|
| 401 `sign_in_required`, 403 `forbidden`, 404 `not_found` | not an admin (the usual refusals) |
| 400 `bad_request` | the body is not the settings shape |
| 422 `{error: "invalid", fields}` | field path (`title.en`, `mapPosition.z`) to a code: `required`, `too_long`, `taken`, `unknown_language`, `invalid`, `default_must_be_public` |
| 409 `conflict` | the project changed since `modifiedAt`: another admin saved; nothing is overwritten |

Rules, from the legacy validation (`validation.json`, `db_projects.R`):

- title and description: English and the editor's interface language
  (`language` in the body) required; 150 and 5000 characters at most; only
  interface languages;
- a title may not equal, ignoring case, a title of another project in any
  language;
- alias: 1 to 30 of `[a-z0-9_-]`, unique; empty clears it;
- organisation name and contact name 300 characters, terms 5000, contact
  email of the form `name@domain.tld`;
- topics from the 19 ISO 19115 categories; countries three upper case
  letters (the legacy list and the boundaries table differ by a few codes:
  an unknown code highlights nothing);
- position: every number optional (one legacy project stores `zoom`, read
  as the zoom); the whole extent (n, s, e, w) when the map fits or keeps to
  it; zoom 0–22, latitude ±90, longitude ±180, pitch 0–85, bearing
  ±360; projection `mercator` or `globe`; boundary `un`, `wmo`, `osm`,
  `none`;
- the default project (`MAPX_PROJECT_DEFAULT`) stays public.

Not ported: the legacy profanity check of titles, the logo (with project
logos), and the browser-side draft of unsaved settings. After a save the
header and the project list read the project again
(`ProjectStore.reloadProject`).

## Members

Admins (root included) open "Define roles" in the Toolbox "Projects" tools:
the role manager rebuilt from the legacy role matrix
(`api/modules/project/roles_matrix.js`). One row per member, one checkbox per
role: contact, admin, publisher, member. A role includes the ones to its
right: ticking admin ticks publisher and member, unticking member takes the
user out of the project. The changes wait in a recap ("The following
changes will be applied") until saved together; an account is added as a
member by its address.

| Route | Answer |
|---|---|
| `GET /projects/{id}/members` | `{members: [{id, email, role, contact}]}`, sorted by address |
| `PUT /projects/{id}/members` `{changes: [{userId, role, contact, expected: {role, contact}}]}` | the new list; `role: null` takes the user out; every field required, one change per user (else 400) |
| `POST /projects/{id}/members` `{email}` | the new list; 404 `no_account` (invite the person), 409 `already_member`, 422 `email_invalid` |

Rules (nothing applied): 409 `conflict` when a member is no longer in the
`expected` state (another admin changed them since the view the edit
started from); 422 `unknown_user` (not a member: accounts join by address
only), `contact_must_be_admin`, `one_contact` (one contact per project,
counted in `project_contacts`), `own_admin_role` (an admin member never
removes their own admin role; root, without a membership, may),
`last_admin` (a project with an admin keeps one). Changes and additions of
one project run one at a time (an advisory lock per project), and the
caller's admin role is checked again under that lock.

Every user whose roles changed gets a mail in their language
(`users.language`, else English), from the legacy dictionary
(`project_roles_updated_mail_*`, in `crates/api/src/project_mail_strings.json`):
the roles added and removed, and a link to the project; the admins not
concerned get a summary of every change, as in legacy
(`MAPX_APP_URL/?project=<id>`; no link without `MAPX_APP_URL`). A failed
mail is logged; the change stays made. Adding by address mails nobody, as
in legacy.

## Invitations

Admins (root included) invite an address from the Toolbox, "Invite a new
member" (D-17). The API stores the invitation (`project_invitations`: the
link token as a SHA-256 digest, valid 14 days) and mails the link
`MAPX_APP_URL/?project=<id>&invitation=<token>`, with the legacy invitation
text (`project_invite_message*`, in the invitee's language when the address
has an account) or the admin's own message: plain text, escaped, line
breaks kept; `{{link}}` marks the link, else it comes at the end.

The app opened with `?invitation=` shows the project and the invited
address (`InvitationGate`):

- signed out: "Log in" opens the login dialog with that address; a first
  sign-in creates the account;
- signed in with that address: "Accept invitation to the project …" makes
  the account a member (a higher role is kept) and opens the project;
- signed in with another address: says so, and offers to log out and log
  in with the invited address (the link stays);
- expired, used, or unknown: says so.

The token leaves the URL once used or dismissed. The link never signs
anyone in (legacy `auto_register` did): only a session of the invited
address can accept, once.

| Route | Answer |
|---|---|
| `POST /projects/{id}/invitations` `{email, message?}` | 201 `{email, expiresAt}`; admins only; 409 `already_member`, 422 `email_invalid` / `message_too_long`, 429 `too_many_requests`, 502 `mail_failed` |
| `POST /projects/invitations/preview` `{token}` | open: `{state, projectId, projectTitle, email, forYou}` (`forYou`: the session is the invited address, null when signed out); spent or expired: `{state}` only; 404 for an unknown token or an inactive project |
| `POST /projects/invitations/accept` `{token}` | `{projectId}`; 401 `sign_in_required`, 403 `wrong_account`, 409 `used`, 410 `expired`; again by the account that used it: 200 |

The token travels in JSON bodies only, never in API paths; the app
server logs no query strings and sends no referrer from its pages. A JSON
body needs a CORS preflight from another origin, which the API never
grants. The address is matched as accounts are (`citext`). A new
invitation of the same address replaces the open one (which expires), an
admin sends at most 20 in an hour and an address gets at most 3 a day per
project (429), and taking a member out expires their open invitations.

Not yet: listing and cancelling pending invitations.

## Map settings on open

Project items carry their map settings (`mapPosition`, `mapProjection`,
`mapBoundaryType`, `countries`, `theme`, as stored). When a project opens,
`ProjectMapSync` (`web/src/projects/`) applies them, as legacy MapX:

| Setting | On the map |
|---|---|
| position | jump to the centre, zoom, pitch and bearing, missing ones at the legacy defaults (0, 0, zoom 1, no tilt or rotation); with "fit to extent", fit the extent instead; animated on a switch, after stopping any move still running |
| limit panning | the extent becomes the map's `maxBounds` (none otherwise); no globe then |
| projection | globe or Web Mercator; "disable globe" (or a panning limit) disables the globe button |
| boundary type | UN, WMO, OSM or none (`MapxStyle.setBoundaryType`) |
| countries | every other country masked with the theme's mask colour (layer `country-code`, `MapxStyle.setCountryHighlight`); none, or `WLD`, masks nothing; kept through theme changes |

Stored values are checked once: a latitude past 90 is dropped (MapLibre
throws on it), the zoom clamped to 0–22, and an extent ordered, clamped to
the world and at least half a degree wide (legacy `validateBounds`). With
no project left open (a sign-out from a private project, no default), the
map goes back to no limit, Web Mercator, UN boundaries and no highlight.

A position in the URL (`#map=`, a shared link or a reload) wins over the
first project's own; a malformed one is ignored. The same settings are not
applied twice: a sign-in or sign-out reloads the project without moving the
map, and a saved settings dialog moves it only when the position changed.
Known gap: a globe project that fits its extent at a cold start fits it in
Web Mercator (the globe applies once the style has loaded). The project theme waits
for the theme manager (the user's theme choice stays).

## Tests

- `crates/api/tests/projects.rs`: visibility per caller, item fields,
  default project, favourites (idempotent, other preferences kept).
- `web/src/projects/*.test.ts(x)`: decoding, selection and sort rules, the
  store (URL, default, races, history, failures, session change,
  favourites), the browser (order, marks, search, tools, favourites, axe).
- `web/e2e/projects.spec.ts`: switch between the seeded `MX-DEV-PUBLIC` and
  `MX-DEV-OPEN`, back and forward (the gate seeds the stack first).
- `crates/api/tests/project_settings.rs`: read and save by admins and root,
  refusals by role, each validation rule field by field, the version check,
  the default project kept public.
- `web/src/projects/settings.test.ts` and `ProjectSettingsDialog.test.tsx`:
  decoding and body, local checks, error messages, the dialog (save, field
  errors focused, conflict, folded languages, axe) and the toolbox tools by
  role.
- `web/src/projects/map-settings.test.ts`, `ProjectMapSync.test.tsx` and
  `web/src/map/mapx-style.test.ts` (highlight): decoding, camera and
  limits, the order of application, URL position, no reapplication.
- `web/e2e/projects.spec.ts`: `MX-DEV-OPEN` (seeded: Spain, WMO) keeps a
  URL position, then opens on Spain after a switch and back.
- `crates/api/tests/members.rs`: list, changes with mails in the user's
  language, each rule refusing the whole change, adding by address.
- `web/src/projects/members.test.ts`, `MembersDialog.test.tsx`: the matrix
  inheritance, single contact, recap, errors, adding, axe.
- `crates/api/tests/invitations.rs`: invite, mail and link, preview,
  accept only as the invited address, once, before expiry; escaped message.
- `web/src/projects/invitations.test.tsx`: helpers, the gate by session
  state, the invite dialog.
- `crates/api/tests/project_creation.rs`, `web/src/projects/create.test.tsx`:
  who creates, name rules, defaults, the dialog and the toolbox button.
- `crates/api/tests/project_deletion.rs`, `web/src/projects/delete.test.tsx`:
  analysis, guards, blockers, the transaction (data table dropped), the
  dialog and the row button.
- `web/e2e/settings.spec.ts`: the seeded admin `e2e-admin@mapx.test` edits
  `MX-DEV-SETTINGS` (a taken title refused, a description saved and read
  back), adds visitor@ as a member, makes them publisher (the mail checked
  in Mailpit), and takes them out again; invites a new address, which
  opens the mailed link in its own browser, signs in from the gate and
  joins; creates a project (a taken name refused) and lands in it; deletes
  the seeded archived project `MX-DEV-ARCHIVED` from the list.
