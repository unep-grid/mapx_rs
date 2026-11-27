-- SPDX-License-Identifier: GPL-3.0-or-later
-- Drops the data table of a source (`layers.<source id>`) when a project is
-- deleted (docs/projects.md, "Deletion"). The API calls it with the id as a
-- bound parameter; the identifier is quoted here (`%I`), never built in the
-- API.
create function mapx_drop_layer(source_id text) returns void
language plpgsql
as $$
begin
    execute format('drop table if exists layers.%I', source_id);
end;
$$;
