# Authentication

MapX signs users in with a single-use code sent by email; there are no
passwords. An account is created at its first successful sign-in.

## Flow

1. **Code.** `POST /auth/code` `{email, language?}` stores the SHA-256 of a
   random 6-digit code (bound to the email), valid 20 minutes, and mails the
   code in the interface language. The answer is `202` for any valid email,
   known or not.
2. **Session.** `POST /auth/session` `{email, code, language?}` checks the
   code. A right code is consumed; the user is created (or validated), and a
   256-bit session token goes to the `mapx_session` cookie: `HttpOnly`,
   `SameSite=Lax`, `Path=/`, 30 days, `Secure` with `MAPX_COOKIE_SECURE=1`.
   Only its SHA-256 is stored (`sessions`).
3. `GET /auth/session` answers `{user}`: the signed-in user, or `null`.
4. `DELETE /auth/session` ends the session and clears the cookie.

| Refusal | Status | `error` |
|---|---|---|
| Malformed email | 400 | `email_invalid` |
| More than 3 code requests per email in 10 min, or 100 in total | 429 | `too_many_requests` |
| Mail not accepted by the SMTP server | 502 | `mail_failed` |
| Malformed or wrong code | 401 | `code_invalid` |
| No pending code: expired, used, replaced | 401 | `code_expired` |
| Fifth wrong code (the code is dropped) | 429 | `code_locked` |
| Database or SMTP not configured | 503 | `unavailable` |

Rate limits are in memory (one API instance). Per-client limits wait for a
trusted proxy setting (the API sits behind nginx and Traefik).

## Mail

Subject and body come from the MapX dictionary (legacy data,
`login_single_use_password_email[_subject]`), in the 10 interface languages:
`crates/api/src/auth/mail_strings.json`. The mail is multipart: the
dictionary HTML and a plain-text version of it.

## Origin

The app calls the API on its own origin under `/api` (stack: nginx in the
`app` image; dev server: Vite proxy to `MAPX_API_PROXY`, default
`http://api.mapx.rs`). The cookie stays first-party and no CORS is needed.

## Configuration (API)

| Variable | Meaning |
|---|---|
| `MAPX_DATABASE_URL` | PostgreSQL; migrations run at start |
| `MAPX_SMTP_URL` | `smtp://host:port`, `smtps://…`, or `?tls=required` |
| `MAPX_MAIL_FROM` | Sender, default `MapX <noreply@mapx.rs>` |
| `MAPX_COOKIE_SECURE` | `1` adds `Secure` to the cookie (HTTPS) |

Without the database or SMTP URL, `/auth` answers 503. The stack sets them
to its `db` and Mailpit (`mail`).

## Tests

- `crates/api/tests/auth.rs`: `sqlx::test`, one fresh migrated database per
  test on the server named by `DATABASE_URL` (the gate derives it from the
  dev stack); mails go to an in-memory outbox.
- `web/e2e/auth.spec.ts`: the real flow through Mailpit, reload, sign-out,
  wrong code, French mail. Needs the stack API built from this checkout
  (`npm run stack:up`).
