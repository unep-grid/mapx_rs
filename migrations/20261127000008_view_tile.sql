-- SPDX-License-Identifier: GPL-3.0-or-later
-- One Mapbox vector tile of a source table (docs/views.md, "Tiles"): the
-- features of `layers.<source_id>` in tile z/x/y, Web Mercator, with only
-- the given attributes that exist in the table (numbers and booleans as
-- they are, every other type as text) and `gid` as the feature id. The API
-- calls it with bound parameters; identifiers are quoted here (`%I`).
-- Tables without SRID (legacy SRID 0) are read as WGS 84.
create function mapx_view_tile(
    source_id text, attributes text[], z integer, x integer, y integer, layer_name text
) returns bytea
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    geom_expr text;
    cols text;
    has_gid boolean;
    tile bytea;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_tile: not a source id: %', source_id;
    end if;
    select g.f_geometry_column, g.srid into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    limit 1;
    if geom_col is null then
        return null;
    end if;
    geom_expr := case when geom_srid = 0
        then format('ST_SetSRID(t.%I, 4326)', geom_col)
        else format('t.%I', geom_col) end;
    select string_agg(
               case when c.data_type in ('smallint', 'integer', 'bigint', 'real',
                                         'double precision', 'numeric', 'boolean')
                    then format('t.%I', c.column_name)
                    else format('t.%I::text as %I', c.column_name, c.column_name) end,
               ', ' order by c.ordinal_position),
           bool_or(c.column_name = 'gid')
    into cols, has_gid
    from information_schema.columns c
    where c.table_schema = 'layers' and c.table_name = source_id
      and c.column_name <> geom_col
      and (c.column_name = any (attributes) or c.column_name = 'gid');
    execute format(
        'with bounds as (
             select ST_TileEnvelope($1, $2, $3) as merc,
                    ST_Transform(ST_TileEnvelope($1, $2, $3), 4326) as wgs
         ),
         features as (
             select %s ST_AsMVTGeom(ST_Transform(%s, 3857), bounds.merc, 4096, 64, true) as geom
             from layers.%I t, bounds
             where %s && bounds.wgs
         )
         select ST_AsMVT(features.*, $4, 4096, ''geom'', %L) from features where geom is not null',
        case when cols is null then '' else cols || ',' end,
        geom_expr, source_id, geom_expr,
        case when coalesce(has_gid, false) then 'gid' else null end)
    into tile
    using z, x, y, layer_name;
    return coalesce(tile, ''::bytea);
end;
$$;
