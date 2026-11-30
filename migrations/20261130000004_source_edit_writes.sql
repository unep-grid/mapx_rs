-- SPDX-License-Identifier: GPL-3.0-or-later
-- Transactional attribute & geometry write functions for the multi-user
-- source table editor (`mapx_source_update_cells`, `mapx_source_update_geom`).

-- Applies a batch of cell updates `[{gid, column, value}, ...]` atomically
-- to `layers.<p_source_id>` and returns the persisted values.
create function mapx_source_update_cells(
    p_source_id text,
    p_updates jsonb
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    item jsonb;
    v_gid bigint;
    v_col text;
    v_val jsonb;
    v_pg_type text;
    v_not_null boolean;
    v_affected integer;
    v_persisted jsonb;
    out_patches jsonb := '[]'::jsonb;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_update_cells: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_update_cells: source layer not found: %', p_source_id;
    end if;
    if p_updates is null or jsonb_typeof(p_updates) <> 'array' then
        raise exception 'mapx_source_update_cells: updates must be a JSON array';
    end if;

    for item in select value from jsonb_array_elements(p_updates)
    loop
        v_gid := (item ->> 'gid')::bigint;
        v_col := item ->> 'column';
        v_val := item -> 'value';

        if v_gid is null or v_col is null or v_col = '' then
            raise exception 'mapx_source_update_cells: missing gid or column';
        end if;
        if v_col = 'gid' or v_col = 'geom' or v_col ~ '^_mx' then
            raise exception 'mapx_source_update_cells: column % is not editable', v_col;
        end if;

        select format_type(a.atttypid, a.atttypmod), a.attnotnull
        into v_pg_type, v_not_null
        from pg_attribute a
        join pg_type ty on ty.oid = a.atttypid
        where a.attrelid = rel
          and a.attname = v_col
          and a.attnum > 0
          and not a.attisdropped
          and ty.typname not in ('geometry', 'geography');

        if v_pg_type is null then
            raise exception 'mapx_source_update_cells: unknown or non-editable column: %', v_col;
        end if;

        if v_val is null or jsonb_typeof(v_val) = 'null' then
            if v_not_null then
                raise exception 'mapx_source_update_cells: column % cannot be null', v_col;
            end if;
            execute format(
                'update layers.%I set %I = null where gid = $1 returning to_jsonb(%I)',
                p_source_id, v_col, v_col
            ) into v_persisted using v_gid;
        elsif v_pg_type in ('json', 'jsonb') then
            execute format(
                'update layers.%I set %I = ($1)::%s where gid = $2 returning to_jsonb(%I)',
                p_source_id, v_col, v_pg_type, v_col
            ) into v_persisted using v_val, v_gid;
        else
            execute format(
                'update layers.%I set %I = ($1)::%s where gid = $2 returning to_jsonb(%I)',
                p_source_id, v_col, v_pg_type, v_col
            ) into v_persisted using (v_val #>> '{}'), v_gid;
        end if;

        get diagnostics v_affected = row_count;
        if v_affected <> 1 then
            raise exception 'mapx_source_update_cells: expected 1 updated row for gid %, got %', v_gid, v_affected;
        end if;

        out_patches := out_patches || jsonb_build_array(
            jsonb_build_object(
                'gid', v_gid,
                'column', v_col,
                'value', v_persisted
            )
        );
    end loop;

    update source_versions
    set modified_at = now()
    where id = (
        select id from source_versions
        where source_id = p_source_id
        order by id desc
        limit 1
    );

    return out_patches;
end;
$$;

-- Updates a single feature's geometry from GeoJSON (or clears it when null),
-- handling SRID reprojection and MULTI* promotion when declared by the column.
create function mapx_source_update_geom(
    p_source_id text,
    p_gid bigint,
    p_geojson jsonb
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    geom_col text;
    geom_type text;
    geom_srid integer;
    norm jsonb;
    g geometry;
    v_affected integer;
    v_status text;
    v_bbox jsonb;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_update_geom: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_update_geom: source layer not found: %', p_source_id;
    end if;

    select gcol.f_geometry_column, gcol.type, coalesce(nullif(gcol.srid, 0), 4326)
    into geom_col, geom_type, geom_srid
    from geometry_columns gcol
    where gcol.f_table_schema = 'layers'
      and gcol.f_table_name = p_source_id
      and gcol.f_geometry_column = 'geom'
    limit 1;

    if geom_col is null then
        raise exception 'mapx_source_update_geom: source % has no geometry column', p_source_id;
    end if;

    norm := p_geojson;
    if norm is not null and jsonb_typeof(norm) = 'object' and norm ->> 'type' = 'Feature' then
        norm := norm -> 'geometry';
    end if;

    if norm is null or jsonb_typeof(norm) = 'null' then
        execute format(
            'update layers.%I set %I = null where gid = $1',
            p_source_id, geom_col
        ) using p_gid;
        get diagnostics v_affected = row_count;
        if v_affected <> 1 then
            raise exception 'mapx_source_update_geom: expected 1 updated row for gid %, got %', p_gid, v_affected;
        end if;
        v_status := 'null';
        v_bbox := null;
    else
        g := ST_SetSRID(ST_GeomFromGeoJSON(norm::text), 4326);
        if geom_srid <> 4326 then
            g := ST_Transform(g, geom_srid);
        end if;
        if upper(coalesce(geom_type, 'GEOMETRY')) = 'GEOMETRY'
           or upper(coalesce(geom_type, '')) like 'MULTI%' then
            g := ST_Multi(g);
        end if;

        execute format(
            'update layers.%I set %I = $1 where gid = $2',
            p_source_id, geom_col
        ) using g, p_gid;
        get diagnostics v_affected = row_count;
        if v_affected <> 1 then
            raise exception 'mapx_source_update_geom: expected 1 updated row for gid %, got %', p_gid, v_affected;
        end if;

        if ST_IsEmpty(g) then
            v_status := 'empty';
            v_bbox := null;
        else
            v_status := 'present';
            select jsonb_build_array(ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b))
            into v_bbox
            from (
                select Box2D(
                    case when geom_srid = 4326 then g else ST_Transform(g, 4326) end
                ) as b
            ) ext;
        end if;
    end if;

    update source_versions
    set modified_at = now()
    where id = (
        select id from source_versions
        where source_id = p_source_id
        order by id desc
        limit 1
    );

    return jsonb_build_object(
        'gid', p_gid,
        'geomStatus', v_status,
        'bbox', v_bbox
    );
end;
$$;
