-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_view_tile` revised (docs/views.md, "Tiles"):
-- - the search envelope carries the encoder buffer (64/4096), so features
--   just across a tile edge are not cut;
-- - the envelope is brought to the source SRID and compared with the bare
--   geometry column (its GiST index is used); SRID 0 is read as WGS 84;
-- - lines and polygons are simplified to the tile resolution;
-- - at most `max_features` features (the API passes its limit);
-- - `gid` is the feature id only when it is an integer column;
-- - an optional mask source (legacy `layerInfo.maskName`): points inside
--   it, lines and polygons clipped to it.
drop function mapx_view_tile(text, text[], integer, integer, integer, text);

create function mapx_view_tile(
    source_id text, attributes text[], z integer, x integer, y integer, layer_name text,
    mask_id text, max_features integer
) returns bytea
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    mask_col text;
    mask_srid integer;
    cols text;
    id_col text;
    is_point boolean;
    search text;
    geom_wgs text;
    mask_cte text := '';
    mask_join text := '';
    shape text;
    tile bytea;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_tile: not a source id: %', source_id;
    end if;
    if mask_id is not null and mask_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_tile: not a mask id: %', mask_id;
    end if;
    select g.f_geometry_column, g.srid, g.type ilike '%point%'
    into geom_col, geom_srid, is_point
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    limit 1;
    if geom_col is null then
        return null;
    end if;
    -- The envelope in the source SRID (0: WGS 84 relabelled), compared with the bare column.
    search := case when geom_srid = 0
        then 'ST_SetSRID(ST_Transform(ST_TileEnvelope($1, $2, $3, margin => 64.0 / 4096), 4326), 0)'
        else format('ST_Transform(ST_TileEnvelope($1, $2, $3, margin => 64.0 / 4096), %s)', geom_srid) end;
    geom_wgs := case when geom_srid = 0
        then format('ST_SetSRID(t.%I, 4326)', geom_col)
        else format('ST_Transform(t.%I, 4326)', geom_col) end;
    select string_agg(
               case when c.data_type in ('smallint', 'integer', 'bigint', 'real',
                                         'double precision', 'numeric', 'boolean')
                    then format('t.%I', c.column_name)
                    else format('t.%I::text as %I', c.column_name, c.column_name) end,
               ', ' order by c.ordinal_position),
           max(case when c.column_name = 'gid' and c.data_type in ('smallint', 'integer', 'bigint')
                    then 'gid' end)
    into cols, id_col
    from information_schema.columns c
    where c.table_schema = 'layers' and c.table_name = source_id
      and c.column_name <> geom_col
      and (c.column_name = any (attributes) or c.column_name = 'gid');
    shape := geom_wgs;
    if mask_id is not null then
        select g.f_geometry_column, g.srid into mask_col, mask_srid
        from geometry_columns g
        where g.f_table_schema = 'layers' and g.f_table_name = mask_id
        limit 1;
        if mask_col is null then
            return null;
        end if;
        mask_cte := format(
            ', mask as (
                 select ST_Union(%s) as geom
                 from layers.%I k, bounds
                 where k.%I && %s
             )',
            case when mask_srid = 0 then format('ST_SetSRID(k.%I, 4326)', mask_col)
                 else format('ST_Transform(k.%I, 4326)', mask_col) end,
            mask_id, mask_col,
            case when mask_srid = 0
                 then 'ST_SetSRID(ST_Transform(bounds.merc_search, 4326), 0)'
                 else format('ST_Transform(bounds.merc_search, %s)', mask_srid) end);
        mask_join := ', mask';
        shape := case when is_point
            then geom_wgs
            else format('case when ST_CoveredBy(%1$s, mask.geom) then %1$s
                              else ST_Intersection(%1$s, mask.geom) end', geom_wgs) end;
    end if;
    execute format(
        'with bounds as (
             select ST_TileEnvelope($1, $2, $3) as merc,
                    ST_TileEnvelope($1, $2, $3, margin => 64.0 / 4096) as merc_search
         )%s,
         features as (
             select %s ST_AsMVTGeom(
                        ST_Simplify(ST_Transform(%s, 3857), %s),
                        bounds.merc, 4096, 64, true) as geom
             from layers.%I t, bounds%s
             where t.%I && %s
               %s
             limit $5
         )
         select ST_AsMVT(features.*, $4, 4096, ''geom'', %L) from features where geom is not null',
        mask_cte,
        case when cols is null then '' else cols || ',' end,
        shape,
        -- Tile resolution in metres: what is smaller does not show.
        case when is_point then '0' else '40075016.68 / (4096 * 2 ^ $1)' end,
        source_id, mask_join,
        geom_col, search,
        case when mask_id is null then ''
             else format('and mask.geom is not null and ST_Intersects(%s, mask.geom)', geom_wgs) end,
        id_col)
    into tile
    using z, x, y, layer_name, max_features;
    return coalesce(tile, ''::bytea);
end;
$$;
