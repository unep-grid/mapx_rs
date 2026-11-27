-- SPDX-License-Identifier: GPL-3.0-or-later
-- Root comes from the configuration (MAPX_ROOT_EMAILS, set by Kubernetes /
-- Helm), not the database: an operator removes a root with a config change
-- and a restart (docs/decisions.md D-16). The column of the previous
-- migration goes.
alter table users drop column is_root;
