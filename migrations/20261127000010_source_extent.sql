-- SPDX-License-Identifier: GPL-3.0-or-later
-- Extent of a source table in WGS 84 (docs/views.md, "Extent"): west, south,
-- east, north of `layers.<source_id>`, or null when the table has no
-- geometry or no feature. Tables without SRID are read as WGS 84. The API
-- calls it with a bound parameter; the identifier is quoted here (`%I`).
create function mapx_source_extent(source_id text) returns double precision[]
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    box geometry;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_extent: not a source id: %', source_id;
    end if;
    select g.f_geometry_column, g.srid into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    limit 1;
    if geom_col is null then
        return null;
    end if;
    execute format('select ST_SetSRID(ST_Extent(t.%I)::geometry, %s) from layers.%I t',
                   geom_col, case when geom_srid = 0 then 4326 else geom_srid end, source_id)
    into box;
    if box is null then
        return null;
    end if;
    box := ST_Transform(box, 4326);
    return array[ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)];
end;
$$;
