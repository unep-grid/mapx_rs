-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_source_extent` revised (docs/views.md, "View tools"):
-- - features are brought to WGS 84 before their extent is taken, so a
--   projected source does not lose extremes between the corners of its box;
-- - with a mask source, the extent of the features that touch the mask,
--   no larger than the mask: nothing outside the mask is revealed.
drop function mapx_source_extent(text);

create function mapx_source_extent(source_id text, mask_id text) returns double precision[]
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    mask_col text;
    mask_srid integer;
    geom_wgs text;
    mask_wgs text;
    box geometry;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_extent: not a source id: %', source_id;
    end if;
    if mask_id is not null and mask_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_extent: not a mask id: %', mask_id;
    end if;
    select g.f_geometry_column, g.srid into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    limit 1;
    if geom_col is null then
        return null;
    end if;
    geom_wgs := case when geom_srid = 0 then format('ST_SetSRID(t.%I, 4326)', geom_col)
                     when geom_srid = 4326 then format('t.%I', geom_col)
                     else format('ST_Transform(t.%I, 4326)', geom_col) end;
    if mask_id is null then
        execute format('select ST_SetSRID(ST_Extent(%s)::geometry, 4326) from layers.%I t', geom_wgs, source_id)
        into box;
    else
        select g.f_geometry_column, g.srid into mask_col, mask_srid
        from geometry_columns g
        where g.f_table_schema = 'layers' and g.f_table_name = mask_id
        limit 1;
        if mask_col is null then
            return null;
        end if;
        mask_wgs := case when mask_srid = 0 then format('ST_SetSRID(k.%I, 4326)', mask_col)
                         when mask_srid = 4326 then format('k.%I', mask_col)
                         else format('ST_Transform(k.%I, 4326)', mask_col) end;
        execute format(
            'with mask as (select ST_Union(%s) as geom from layers.%I k)
             select ST_SetSRID(ST_Extent(ST_Intersection(%s, mask.geom))::geometry, 4326)
             from layers.%I t, mask
             where ST_Intersects(%s, mask.geom)',
            mask_wgs, mask_id, geom_wgs, source_id, geom_wgs)
        into box;
    end if;
    if box is null then
        return null;
    end if;
    return array[ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)];
end;
$$;
