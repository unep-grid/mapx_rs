-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_drop_layer` refuses an id that is not a legacy source id
-- (`[a-z0-9_]`, 1 to 63 bytes): PostgreSQL cuts longer identifiers, so a
-- long id could name another source's table.
create or replace function mapx_drop_layer(source_id text) returns void
language plpgsql
as $$
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_drop_layer: not a source id: %', source_id;
    end if;
    execute format('drop table if exists layers.%I', source_id);
end;
$$;
