-- SPDX-License-Identifier: GPL-3.0-or-later
-- Login by email code and sessions (docs/auth.md). Secrets are stored only as
-- SHA-256 digests: a database read never yields a usable code or session.

-- One pending code per email; a new request replaces it.
create table auth_codes (
    email citext primary key,
    code_hash bytea not null check (length(code_hash) = 32),
    expires_at timestamptz not null,
    attempts integer not null default 0 check (attempts >= 0),
    created_at timestamptz not null default now()
);

create table sessions (
    token_hash bytea primary key check (length(token_hash) = 32),
    user_id bigint not null references users (id) on delete cascade,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    last_seen_at timestamptz not null default now()
);

create index sessions_user_id_idx on sessions (user_id);
create index sessions_expires_at_idx on sessions (expires_at);
