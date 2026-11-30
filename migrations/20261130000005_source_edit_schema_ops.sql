-- SPDX-License-Identifier: GPL-3.0-or-later
-- Schema, row, and geometry validation/repair operations for the multi-user
-- source table editor (`add_column`, `rename_column`, `duplicate_column`,
-- `remove_column`, `add_row`, `remove_rows`, `validate_geom`, `repair_geom`).

-- Strict identifier guard for user-created / renamed attribute columns.
create function mapx_source_valid_col_name(p_col text) returns boolean
language sql immutable
as $$
    select p_col is not null
       and p_col ~ '^[a-z][a-z0-9_]{0,62}$'
       and p_col not in ('gid', 'geom', '__mx_geom_status', '__mx_geom_action')
       and p_col !~ '^_mx';
$$;

-- Touch `modified_at` on the latest version of a source.
create function mapx_source_touch(p_source_id text) returns void
language sql
as $$
    update source_versions
    set modified_at = now()
    where id = (
        select id from source_versions
        where source_id = p_source_id
        order by id desc
        limit 1
    );
$$;

-- Adds a new nullable attribute column with a whitelisted SQL type.
create function mapx_source_add_column(
    p_source_id text,
    p_column text,
    p_pg_type text
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    allowed_type text;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_add_column: invalid source id: %', p_source_id;
    end if;
    if not mapx_source_valid_col_name(p_column) then
        raise exception 'mapx_source_add_column: invalid column name: %', coalesce(p_column, '');
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_add_column: source layer not found: %', p_source_id;
    end if;

    allowed_type := case lower(btrim(coalesce(p_pg_type, '')))
        when 'text' then 'text'
        when 'integer' then 'integer'
        when 'bigint' then 'bigint'
        when 'double precision' then 'double precision'
        when 'numeric' then 'numeric'
        when 'boolean' then 'boolean'
        when 'date' then 'date'
        when 'timestamptz' then 'timestamp with time zone'
        when 'timestamp with time zone' then 'timestamp with time zone'
        when 'jsonb' then 'jsonb'
        else null
    end;
    if allowed_type is null then
        raise exception 'mapx_source_add_column: unsupported column type: %', coalesce(p_pg_type, '');
    end if;

    if exists (
        select 1 from pg_attribute a
        where a.attrelid = rel and a.attname = p_column and a.attnum > 0 and not a.attisdropped
    ) then
        raise exception 'mapx_source_add_column: column already exists: %', p_column;
    end if;

    execute format('alter table layers.%I add column %I %s', p_source_id, p_column, allowed_type);
    perform mapx_source_touch(p_source_id);

    return jsonb_build_object(
        'name', p_column,
        'pgType', allowed_type,
        'simpleType', mapx_source_simple_type(allowed_type),
        'nullable', true,
        'editable', true
    );
end;
$$;

-- Renames an editable attribute column and updates view attribute references
-- pointing to this source layer.
create function mapx_source_rename_column(
    p_source_id text,
    p_from text,
    p_to text
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_rename_column: invalid source id: %', p_source_id;
    end if;
    if p_from is null or p_from in ('gid', 'geom') or p_from ~ '^_mx' then
        raise exception 'mapx_source_rename_column: column % cannot be renamed', coalesce(p_from, '');
    end if;
    if not mapx_source_valid_col_name(p_to) then
        raise exception 'mapx_source_rename_column: invalid target column name: %', coalesce(p_to, '');
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_rename_column: source layer not found: %', p_source_id;
    end if;
    if not exists (
        select 1
        from pg_attribute a
        join pg_type ty on ty.oid = a.atttypid
        where a.attrelid = rel
          and a.attname = p_from
          and a.attnum > 0
          and not a.attisdropped
          and ty.typname not in ('geometry', 'geography')
    ) then
        raise exception 'mapx_source_rename_column: column not found: %', p_from;
    end if;
    if exists (
        select 1 from pg_attribute a
        where a.attrelid = rel and a.attname = p_to and a.attnum > 0 and not a.attisdropped
    ) then
        raise exception 'mapx_source_rename_column: target column already exists: %', p_to;
    end if;

    execute format('alter table layers.%I rename column %I to %I', p_source_id, p_from, p_to);

    -- Keep current view definitions referencing this source attribute in sync.
    update view_versions vv
    set data = jsonb_set(
        case
            when vv.data #>> '{attribute,name}' = p_from
                then jsonb_set(vv.data, '{attribute,name}', to_jsonb(p_to))
            else vv.data
        end,
        '{attribute,names}',
        coalesce(
            (
                select jsonb_agg(case when elem = p_from then to_jsonb(p_to) else to_jsonb(elem) end)
                from jsonb_array_elements_text(coalesce(vv.data #> '{attribute,names}', '[]'::jsonb)) as elem
            ),
            '[]'::jsonb
        )
    )
    where vv.id in (select id from views_current)
      and vv.data #>> '{source,layerInfo,name}' = p_source_id
      and (
          vv.data #>> '{attribute,name}' = p_from
          or (vv.data #> '{attribute,names}') ? p_from
      );

    perform mapx_source_touch(p_source_id);

    return jsonb_build_object('from', p_from, 'to', p_to);
end;
$$;

-- Duplicates an attribute column (type + values) into a new column.
create function mapx_source_duplicate_column(
    p_source_id text,
    p_from text,
    p_to text
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    v_pg_type text;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_duplicate_column: invalid source id: %', p_source_id;
    end if;
    if p_from is null or p_from = 'geom' or p_from ~ '^_mx' then
        raise exception 'mapx_source_duplicate_column: column % cannot be duplicated', coalesce(p_from, '');
    end if;
    if not mapx_source_valid_col_name(p_to) then
        raise exception 'mapx_source_duplicate_column: invalid target column name: %', coalesce(p_to, '');
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_duplicate_column: source layer not found: %', p_source_id;
    end if;

    select format_type(a.atttypid, a.atttypmod)
    into v_pg_type
    from pg_attribute a
    join pg_type ty on ty.oid = a.atttypid
    where a.attrelid = rel
      and a.attname = p_from
      and a.attnum > 0
      and not a.attisdropped
      and ty.typname not in ('geometry', 'geography');

    if v_pg_type is null then
        raise exception 'mapx_source_duplicate_column: column not found: %', p_from;
    end if;
    if exists (
        select 1 from pg_attribute a
        where a.attrelid = rel and a.attname = p_to and a.attnum > 0 and not a.attisdropped
    ) then
        raise exception 'mapx_source_duplicate_column: target column already exists: %', p_to;
    end if;

    execute format('alter table layers.%I add column %I %s', p_source_id, p_to, v_pg_type);
    execute format('update layers.%I set %I = %I', p_source_id, p_to, p_from);
    perform mapx_source_touch(p_source_id);

    return jsonb_build_object(
        'name', p_to,
        'pgType', v_pg_type,
        'simpleType', mapx_source_simple_type(v_pg_type),
        'nullable', true,
        'editable', true
    );
end;
$$;

-- Drops an editable attribute column (protects `gid`, `geom`, `_mx*`).
create function mapx_source_remove_column(
    p_source_id text,
    p_column text
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_remove_column: invalid source id: %', p_source_id;
    end if;
    if p_column is null or p_column in ('gid', 'geom') or p_column ~ '^_mx' then
        raise exception 'mapx_source_remove_column: column % cannot be removed', coalesce(p_column, '');
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_remove_column: source layer not found: %', p_source_id;
    end if;
    if not exists (
        select 1
        from pg_attribute a
        join pg_type ty on ty.oid = a.atttypid
        where a.attrelid = rel
          and a.attname = p_column
          and a.attnum > 0
          and not a.attisdropped
          and ty.typname not in ('geometry', 'geography')
    ) then
        raise exception 'mapx_source_remove_column: column not found: %', p_column;
    end if;

    execute format('alter table layers.%I drop column %I', p_source_id, p_column);
    perform mapx_source_touch(p_source_id);

    return jsonb_build_object('column', p_column);
end;
$$;

-- Inserts a new row (optionally with a GeoJSON geometry) and returns it as JSONB.
create function mapx_source_add_row(
    p_source_id text,
    p_geojson jsonb default null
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
    new_gid bigint;
    cols text[];
    row_expr text;
    out_row jsonb;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_add_row: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_add_row: source layer not found: %', p_source_id;
    end if;

    select gcol.f_geometry_column, gcol.type, coalesce(nullif(gcol.srid, 0), 4326)
    into geom_col, geom_type, geom_srid
    from geometry_columns gcol
    where gcol.f_table_schema = 'layers'
      and gcol.f_table_name = p_source_id
      and gcol.f_geometry_column = 'geom'
    limit 1;

    norm := p_geojson;
    if norm is not null and jsonb_typeof(norm) = 'object' and norm ->> 'type' = 'Feature' then
        norm := norm -> 'geometry';
    end if;

    if geom_col is not null and norm is not null and jsonb_typeof(norm) <> 'null' then
        g := ST_SetSRID(ST_GeomFromGeoJSON(norm::text), 4326);
        if geom_srid <> 4326 then
            g := ST_Transform(g, geom_srid);
        end if;
        if upper(coalesce(geom_type, 'GEOMETRY')) = 'GEOMETRY'
           or upper(coalesce(geom_type, '')) like 'MULTI%' then
            g := ST_Multi(g);
        end if;
        execute format(
            'insert into layers.%I (%I) values ($1) returning gid',
            p_source_id, geom_col
        ) into new_gid using g;
    else
        execute format(
            'insert into layers.%I default values returning gid',
            p_source_id
        ) into new_gid;
    end if;

    select array_agg(a.attname order by case when a.attname = 'gid' then 0 else 1 end, a.attnum)
    into cols
    from pg_attribute a
    join pg_type ty on ty.oid = a.atttypid
    where a.attrelid = rel
      and a.attnum > 0
      and not a.attisdropped
      and ty.typname not in ('geometry', 'geography')
      and a.attname !~ '^_mx';

    select string_agg(format('t.%I', c), ', ')
    into row_expr
    from unnest(coalesce(cols, array['gid'])) as c;

    if geom_col is not null then
        row_expr := row_expr || format(
            ', case when t.%1$I is null then ''null'' when ST_IsEmpty(t.%1$I) then ''empty'' else ''present'' end as "__mx_geom_status"',
            geom_col
        );
    end if;

    execute format(
        'select to_jsonb(r) from (select %s from layers.%I t where t.gid = $1) r',
        row_expr, p_source_id
    ) into out_row using new_gid;

    perform mapx_source_touch(p_source_id);
    return out_row;
end;
$$;

-- Deletes up to 500 rows by `gid` and returns the deleted gids.
create function mapx_source_remove_rows(
    p_source_id text,
    p_gids bigint[]
) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    deleted_gids bigint[];
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_remove_rows: invalid source id: %', p_source_id;
    end if;
    if p_gids is null or cardinality(p_gids) = 0 or cardinality(p_gids) > 500 then
        raise exception 'mapx_source_remove_rows: expected 1..500 gids';
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_remove_rows: source layer not found: %', p_source_id;
    end if;

    execute format(
        'with d as (delete from layers.%I where gid = any($1) returning gid)
         select coalesce(array_agg(gid order by gid), array[]::bigint[]) from d',
        p_source_id
    ) into deleted_gids using p_gids;

    perform mapx_source_touch(p_source_id);
    return jsonb_build_object('gids', to_jsonb(deleted_gids));
end;
$$;

-- Validates geometries in a source layer (`ST_IsValid`) and reports counts + sample invalid gids.
create function mapx_source_validate_geom(p_source_id text) returns jsonb
language plpgsql stable
as $$
declare
    rel regclass;
    geom_col text;
    v_total bigint := 0;
    v_valid bigint := 0;
    v_invalid bigint := 0;
    v_null bigint := 0;
    v_empty bigint := 0;
    v_samples jsonb := '[]'::jsonb;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_validate_geom: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_validate_geom: source layer not found: %', p_source_id;
    end if;

    select gcol.f_geometry_column into geom_col
    from geometry_columns gcol
    where gcol.f_table_schema = 'layers'
      and gcol.f_table_name = p_source_id
      and gcol.f_geometry_column = 'geom'
    limit 1;
    if geom_col is null then
        raise exception 'mapx_source_validate_geom: source % has no geometry column', p_source_id;
    end if;

    execute format(
        'select
             count(*),
             count(*) filter (where %1$I is null),
             count(*) filter (where %1$I is not null and ST_IsEmpty(%1$I)),
             count(*) filter (where %1$I is not null and not ST_IsEmpty(%1$I) and ST_IsValid(%1$I)),
             count(*) filter (where %1$I is not null and not ST_IsEmpty(%1$I) and not ST_IsValid(%1$I))
         from layers.%2$I',
        geom_col, p_source_id
    ) into v_total, v_null, v_empty, v_valid, v_invalid;

    if v_invalid > 0 then
        execute format(
            'select coalesce(jsonb_agg(jsonb_build_object(''gid'', gid, ''reason'', reason)), ''[]''::jsonb)
             from (
                 select gid, ST_IsValidReason(%1$I) as reason
                 from layers.%2$I
                 where %1$I is not null and not ST_IsEmpty(%1$I) and not ST_IsValid(%1$I)
                 order by gid
                 limit 20
             ) s',
            geom_col, p_source_id
        ) into v_samples;
    end if;

    return jsonb_build_object(
        'total', v_total,
        'valid', v_valid,
        'invalid', v_invalid,
        'nullCount', v_null,
        'emptyCount', v_empty,
        'samples', v_samples
    );
end;
$$;

-- Repairs invalid geometries using `ST_MakeValid` (respecting MULTI* typmod).
create function mapx_source_repair_geom(p_source_id text) returns jsonb
language plpgsql
as $$
declare
    rel regclass;
    geom_col text;
    geom_type text;
    repair_expr text;
    repaired_count bigint := 0;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_repair_geom: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        raise exception 'mapx_source_repair_geom: source layer not found: %', p_source_id;
    end if;

    select gcol.f_geometry_column, gcol.type
    into geom_col, geom_type
    from geometry_columns gcol
    where gcol.f_table_schema = 'layers'
      and gcol.f_table_name = p_source_id
      and gcol.f_geometry_column = 'geom'
    limit 1;
    if geom_col is null then
        raise exception 'mapx_source_repair_geom: source % has no geometry column', p_source_id;
    end if;

    if upper(coalesce(geom_type, 'GEOMETRY')) = 'GEOMETRY'
       or upper(coalesce(geom_type, '')) like 'MULTI%' then
        repair_expr := format('ST_Multi(ST_MakeValid(%I))', geom_col);
    else
        repair_expr := format('ST_MakeValid(%I)', geom_col);
    end if;

    execute format(
        'update layers.%I set %I = %s where %I is not null and not ST_IsEmpty(%I) and not ST_IsValid(%I)',
        p_source_id, geom_col, repair_expr, geom_col, geom_col, geom_col
    );
    get diagnostics repaired_count = row_count;

    if repaired_count > 0 then
        perform mapx_source_touch(p_source_id);
    end if;

    return jsonb_build_object('repaired', repaired_count);
end;
$$;
