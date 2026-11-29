-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_source_geometry` revised: empty geometries are not counted, and
-- every kind MapX draws is listed with its count (`kinds`, most frequent
-- first), so the view editor offers the choice legacy gave ("Source
-- geometry type") and a save keeps a kind still present. `{kind, count}`
-- stay: the most frequent.
create or replace function mapx_source_geometry(source_id text) returns jsonb
language plpgsql stable
as $$
declare
    geom_col text;
    kinds jsonb;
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
        'select jsonb_agg(jsonb_build_object(''kind'', k, ''count'', n) order by n desc, k) from (
             select case when t in (''POINT'', ''MULTIPOINT'') then ''point''
                         when t in (''LINESTRING'', ''MULTILINESTRING'') then ''line''
                         when t in (''POLYGON'', ''MULTIPOLYGON'') then ''polygon'' end k, count(*) n
             from (select upper(GeometryType(%I)) t from layers.%I
                   where %I is not null and not ST_IsEmpty(%I)) g
             group by 1) s
         where k is not null',
        geom_col, source_id, geom_col, geom_col)
    into kinds;
    if kinds is null then
        return null;
    end if;
    return (kinds -> 0) || jsonb_build_object('kinds', kinds);
end;
$$;
