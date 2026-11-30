# Authentication

MapX signs users in with a single-use code sent by email; there are no
passwords. An account is created at its first successful sign-in.

## Flow

1. **Code.** `POST /auth/code` `{email, language?}` stores an HMAC-SHA-256
   of a random single-use code, bound to the email, under a server key kept out
   of the database (`MAPX_AUTH_SECRET`). The code has the MapX form `XXX-XXX-XXX-XXX-XXX`:
   15 symbols of Crockford base32 (digits and capitals without I, L, O, U;
   75 bits). Typed codes are read leniently: dashes and spaces ignored, any
   case, O as 0, I and L as 1. The code is valid 20 minutes and mailed in the
   interface language. A known account is mailed at its registered address
   only, whatever spelling was typed; the exact address mailed is kept with
   the code (`sent_to`). The answer is `202` for any valid
   email, known or not.
2. **Session.** `POST /auth/session` `{email, code, language?}` checks the
   code. A right code is consumed, the user created (or validated) and the
   session opened in one transaction. The code proves only the mailbox it
   went to: a new account takes that exact address, and an account created
   meanwhile under another spelling is not signed in. The 256-bit session token goes to an
   `HttpOnly`, `SameSite=Lax`, `Path=/` cookie for 30 days: `mapx_session`
   on plain HTTP, `__Host-mapx_session` with `Secure` when
   `MAPX_COOKIE_SECURE=1` (no other host of the domain can set it). Several
   cookies of that name count as none. Only the token's SHA-256 is stored.
3. `GET /auth/session` answers `{user}`: the signed-in user, or `null`.
4. `DELETE /auth/session` ends the session and clears the cookie.

| Refusal | Status | `error` |
|---|---|---|
| Malformed email | 400 | `email_invalid` |
| More than 3 code requests per email in 10 min, or 100 in total | 429 | `too_many_requests` |
| Mail not accepted by the SMTP server | 502 | `mail_failed` |
| Malformed, wrong, expired, used or replaced code; fifth wrong code (the code is dropped) | 401 | `code_invalid` |
| Database or SMTP not configured | 503 | `unavailable` |

One refusal for every code failure: telling them apart would show whether an
address has a login in progress. A limited address spends none of the total
allowance. Rate limits are in memory (one API
instance), at most 10 000 tracked addresses. Per-client limits wait for a
trusted proxy setting (the API sits behind nginx and Traefik).

## Roles

Rules of legacy MapX (D-16, `crates/api/src/authz.rs`):

| Caller | Role in a project |
|---|---|
| user id in `MAPX_ROOT_IDS` (root) | admin of every project, inactive ones included |
| anyone else, inactive project | none: the project answers 404 |
| `project_members` row, active project | its role: `admin` ⊃ `publisher` ⊃ `member` |
| anyone else, active public project | `guest` |
| anyone else, active private project | none: the project answers 404 |

Rows are read in order; the first that applies wins.

`GET /projects/{id}/role` answers `{project, role, root}` or 404
`not_found` (missing and hidden projects alike). Routes that need more than
the caller has answer 401 `sign_in_required` (anonymous) or 403
`forbidden`. `GET /auth/session` gives `user.isRoot`. Root is configuration
only (D-16): `MAPX_ROOT_IDS`, user ids as `[1,17,55]` (the legacy Helm
value `rootModeMembers`) or `1,17,55`; a malformed value stops the API at
start. Removing an
id and restarting the API drops the role, open sessions included.

The stack has dev accounts with roles (README "Dev accounts"):
`npm run stack:seed` creates them and the projects `MX-DEV-PRIVATE` and
`MX-DEV-PUBLIC`.

## Account

The signed-in user's own account (`crates/api/src/auth/account.rs`; in the
app, the login dialog once signed in, `web/src/auth/AccountPanel.tsx`).
Legacy MapX had a user status only; the rest is ours.

| Route | Answer |
|---|---|
| `GET /auth/account` | `{user, memberships: [{projectId, title, role}]}` (active projects) |
| `PUT /auth/account` `{language}` | `{language}`: the language of its mails (one of the ten, or null: the interface one); 422 `bad_language` |
| `POST /auth/account/email/code` `{email}` | 202, a code mailed to the new address, whether or not another account holds it (no enumeration); 400 `email_invalid`, 409 `same_email` (compared as the database does, citext), 429 (per account and per new address, never the shared total of sign-in codes) |
| `POST /auth/account/email` `{email, code}` | `{user}` with the new address; 401 `code_invalid` (attempts and lifetime as sign-in codes), 409 `email_taken` (another account holds it: said only to whoever holds the code, so to the holder of that mailbox) |
| `DELETE /auth/account` `{confirm}` | 204, the session cookie cleared; 422 `confirm_mismatch` (the address, any case), 409 `root` / `last_admin` `{projects}` |

Every route needs a session (401 `sign_in_required`) and answers
`Cache-Control: no-store`.

- **E-mail change.** The code is kept in `email_changes` (one pending
  change per user), never with the sign-in codes: it opens no session and
  creates no account for the new address, and its digest includes its
  purpose, so it never matches a sign-in code. Its mail ("Confirm your new
  MapX address", the lifetime from the code settings) is English only for
  now (no legacy text). The new address is the spelling the code went to.
  Once changed, the old address is told ("Your MapX address changed", also
  English only) and the other sessions of the account end; this one stays.
- **Deletion.** Refused for root (an id of the configuration: a new
  account at the same address would not be root again) and for the only
  admin of an active project (listed by title in the panel: another admin
  first). The check takes the member lock of each project the account
  administers (in order, as `members.rs`), so a role change at the same
  moment cannot leave a project without an admin.
  Memberships, sessions, favourites, invitation acceptance and pending
  changes go with the account; views, sources and projects stay, their
  editor or creator set to none.
- **Panel.** The address, the projects and roles, the language of the
  mails (set at once; a refusal puts the stored one back, an older answer
  is ignored), then two folded parts: "Change the e-mail address" (new address,
  Send, then the code and Confirm) and "Delete my account" (what goes, the
  address typed again, Delete enabled only then; a refusal says why). Focus
  follows the e-mail form from field to field; failures are alerts. An
  account that cannot be read says so, with Retry. Log out stays in the
  footer.

## Users

Root user management (`crates/api/src/auth/users.rs`; in the app, toolbox
"Manage users", `web/src/auth/UsersWindow.tsx`, the shared floating
window). Root only (403 for anyone else, 401 signed out); answers
`Cache-Control: no-store`.

| Route | Answer |
|---|---|
| `GET /users?q=&offset=&limit=` | `{users: [{id, email, isValidated, isDisabled, lastVisitAt, language, projects, isRoot, isProjectCreator}], total}` by address; `q` part of the address, any case, its wildcards literal; `limit` 1 to 100 (50) |
| `PUT /users/{id}/disabled` `{disabled}` | `{disabled}`; 404, 409 `root` / `last_admin` `{projects}` (a disabled account could not act) |
| `DELETE /users/{id}` | 204; 404, 409 `root` / `last_admin` `{projects}` |

- **Disabled** is the legacy `hidden` flag (`users.is_hidden`, with its
  date): the account cannot sign in (a code is still mailed, so nothing
  tells an address's state, but it opens no session), its sessions, pending
  sign-in codes and e-mail changes end; enabled again, it signs in as
  before. Its memberships and work stay; it can still be added to a
  project or invited (that needs no session of its own), and counts as a
  member, never as the only admin: disabling the last admin of an active
  project is refused, under the member locks as a deletion. The date of
  the flag is kept while it stays disabled.
- **Deleted** as in "Account" (the same function: the member locks, read
  again once taken so a project administered meanwhile is locked too, and
  the last-admin rule); a root account (configuration ids) is never disabled
  nor deleted here, root's own included.
- **Window.** Search as you type, the accounts by address (50, then "More
  accounts"; `total` counted apart, so right past the last page), their
  projects, last visit and flags (Root, Project creator, Disabled, Never
  signed in); per row Disable / Enable, and Delete after "Delete this
  account?" in the row (the confirmation takes the focus, the question its
  description; Cancel returns to the row's Delete; a deleted row leaves the
  list in place, focus on the next one). A failed load says so, with
  Retry. A root row offers neither. The
  Toolbox tab stays mounted once opened, so the window survives a visit to
  another tab.

## Mail

Subject and body come from the MapX dictionary (legacy data,
`login_single_use_password_email[_subject]`), in the 10 interface languages:
`crates/api/src/auth/mail_strings.json`. The mail is multipart: the
dictionary HTML and a plain-text version of it.

## Origin

The app calls the login and roles API on its own origin under `/api/auth/` and `/api/projects/` (stack:
nginx in the `app` image; dev server: Vite proxy to `MAPX_API_PROXY`,
default `http://api.mapx.rs`). The cookie stays first-party and no CORS is
needed. No other API path is proxied: stored objects (`/s3`) never share
the app origin; other `/api/` paths answer 404.

## Configuration (API)

| Variable | Meaning |
|---|---|
| `MAPX_DATABASE_URL` | PostgreSQL; migrations run at start |
| `MAPX_SMTP_URL` | `smtp://host:port`, `smtps://…`, or `?tls=required` |
| `MAPX_MAIL_FROM` | Sender, default `MapX <noreply@mapx.rs>` |
| `MAPX_AUTH_SECRET` | Key of the code MACs, at least 32 random bytes |
| `MAPX_COOKIE_SECURE` | `1` on HTTPS: `__Host-` cookie with `Secure` |
| `MAPX_ROOT_IDS` | Root user ids, `[1,17,55]` or `1,17,55` (stack: `[910001]`, admin@mapx.test) |
| `MAPX_PROJECT_CREATOR_IDS` | User ids allowed to create projects besides root, same forms (stack: `[910002,910005]`, publisher@ and e2e-admin@) |
| `MAPX_DEVELOPER_IDS` | User ids who write custom code views (legacy developer role), same forms; root is not one by default (stack: `[910006]`, e2e-editor@) |
| `MAPX_APP_URL` | Public URL of the app, for links in project mails (stack: `http://app.mapx.rs`) |
| `MAPX_AUTH_CODES_PER_EMAIL` | Codes per address in ten minutes, default 3 (stack: 30, for the e2e specs) |

Without the database, SMTP URL or key, `/auth` answers 503. The stack sets
them to its `db`, Mailpit (`mail`) and a development key.

## Development accounts

The stack catches all mail in Mailpit (http://mail.mapx.rs). The reserved
`.test` domain names the dev accounts listed in the README (`admin@`,
`publisher@`, `member@`, `visitor@mapx.test`); e2e specs use a fresh
`e2e-<uuid>@mapx.test` per test, so they never share a mailbox.

## Tests

- `crates/api/tests/auth.rs`: `sqlx::test`, one fresh migrated database per
  test on the server named by `DATABASE_URL` (the gate derives it from the
  dev stack); mails go to an in-memory outbox.
- `crates/api/tests/roles.rs`: each role on a private and a public project,
  root everywhere, hidden and inactive projects, expired and forged sessions.
- `web/e2e/auth.spec.ts`: the real flow through Mailpit, reload, sign-out,
  wrong code, French mail. Needs the stack API built from this checkout
  (`npm run stack:up`).
