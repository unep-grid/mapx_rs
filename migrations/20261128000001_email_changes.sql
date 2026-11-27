-- SPDX-License-Identifier: GPL-3.0-or-later
-- E-mail changes (docs/auth.md, "Account"): a code mailed to the new address
-- proves it, kept apart from the sign-in codes so it never opens a session
-- nor creates an account. One pending change per user.
create table email_changes (
    user_id bigint primary key references users (id) on delete cascade,
    email citext not null,
    -- The exact spelling the code went to (the new address as typed).
    sent_to text not null,
    code_hash bytea not null,
    expires_at timestamptz not null,
    attempts integer not null default 0,
    created_at timestamptz not null default now()
);
