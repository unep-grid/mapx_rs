-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_source_geometry`: the geometry of a source layer as the view editor
-- shows it (legacy "Point (n = 2627)", docs/views.md, "Editing a view"):
-- `{kind, count}`, the most frequent kind (point, line or polygon; others,
-- collections included, are not drawn by MapX views) and the number of
-- features of that kind. Null when the layer or its geometry is missing.
create or replace function mapx_source_geometry(source_id text) returns jsonb
language plpgsql stable
as $$
declare
    geom_col text;
    result jsonb;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_geometry: not a source id: %', source_id;
    end if;
    if to_regclass(format('layers.%I', source_id)) is null then
        return null;
    end if;
    select g.f_geometry_column into geom_col
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    order by g.f_geometry_column
    limit 1;
    if geom_col is null then
        return null;
    end if;
    execute format(
        'select jsonb_build_object(''kind'', k, ''count'', n) from (
             select case when t in (''POINT'', ''MULTIPOINT'') then ''point''
                         when t in (''LINESTRING'', ''MULTILINESTRING'') then ''line''
                         when t in (''POLYGON'', ''MULTIPOLYGON'') then ''polygon'' end k, count(*) n
             from (select upper(GeometryType(%I)) t from layers.%I where %I is not null) g
             group by 1) s
         where k is not null order by n desc, k limit 1',
        geom_col, source_id, geom_col)
    into result;
    return result;
end;
$$;
