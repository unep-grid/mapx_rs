-- SPDX-License-Identifier: GPL-3.0-or-later
-- The exact address a login code was mailed to (docs/auth.md): the account is
-- created with it, and a code proves only that mailbox, not another spelling
-- of the same case-insensitive email.
delete from auth_codes;
alter table auth_codes add column sent_to text not null;
