-- SPDX-License-Identifier: GPL-3.0-or-later
-- Roles (docs/auth.md, "Roles"): root users administer every project. Legacy
-- MapX kept root ids in the server settings; here it is a column, granted
-- only in the database (no API sets it), so it can be audited with the data.
alter table users add column is_root boolean not null default false;
