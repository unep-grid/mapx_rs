-- SPDX-License-Identifier: GPL-3.0-or-later
-- Multi-user attribute table editor foundation:
-- - `source_edit_locks`: atomic PostgreSQL locks (table / geometry) with TTL,
--   no Redis (D-6 / D-13);
-- - `mapx_source_identity`: checks `gid` uniqueness/non-null and `geom` metadata;
-- - `mapx_source_table_page`: keyset-paginated attribute rows with column
--   metadata and lightweight `__mx_geom_status` (never ships full GeoJSON);
-- - `mapx_source_feature`: single feature with `ST_AsGeoJSON(geom)` and WGS84 bbox.

create table source_edit_locks (
    source_id text not null references sources (id) on delete cascade,
    scope text not null check (scope in ('table', 'geometry')),
    session_id uuid not null,
    user_id bigint not null references users (id) on delete cascade,
    email text not null,
    acquired_at timestamptz not null default now(),
    expires_at timestamptz not null,
    primary key (source_id, scope)
);

create index source_edit_locks_session_idx on source_edit_locks (session_id);
create index source_edit_locks_expires_idx on source_edit_locks (expires_at);

-- Simple column type used by the React table editor.
create function mapx_source_simple_type(pg_type text) returns text
language sql immutable
as $$
    select case
        when pg_type in ('smallint', 'integer', 'bigint') then 'integer'
        when pg_type in ('real', 'double precision') or pg_type like 'numeric%' then 'number'
        when pg_type = 'boolean' then 'boolean'
        when pg_type = 'date' then 'date'
        when pg_type like 'timestamp%' then 'timestamp'
        when pg_type in ('json', 'jsonb') then 'json'
        else 'string'
    end;
$$;

-- Simple geometry kind ('point' | 'line' | 'polygon') from PostGIS type name.
create function mapx_source_geom_simple_type(geom_type text) returns text
language sql immutable
as $$
    select case
        when lower(coalesce(geom_type, '')) like '%point%' then 'point'
        when lower(coalesce(geom_type, '')) like '%line%' then 'line'
        when lower(coalesce(geom_type, '')) like '%polygon%' then 'polygon'
        else null
    end;
$$;

-- Inspects a source layer table: `gid` identity integrity + geometry column info.
create function mapx_source_identity(p_source_id text) returns jsonb
language plpgsql stable
as $$
declare
    rel regclass;
    has_gid boolean := false;
    gid_valid boolean := false;
    row_count bigint := 0;
    non_null_gids bigint := 0;
    distinct_gids bigint := 0;
    geom_col text;
    geom_type text;
    geom_srid integer;
    geom_simple text;
    sample_type text;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_identity: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        return null;
    end if;

    select exists (
        select 1
        from pg_attribute a
        where a.attrelid = rel
          and a.attname = 'gid'
          and a.attnum > 0
          and not a.attisdropped
    ) into has_gid;

    if has_gid then
        execute format(
            'select count(*), count(gid), count(distinct gid) from layers.%I',
            p_source_id
        ) into row_count, non_null_gids, distinct_gids;
        gid_valid := (row_count = non_null_gids and row_count = distinct_gids);
    else
        execute format('select count(*) from layers.%I', p_source_id) into row_count;
    end if;

    select g.f_geometry_column, g.type, coalesce(nullif(g.srid, 0), 4326)
    into geom_col, geom_type, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers'
      and g.f_table_name = p_source_id
      and g.f_geometry_column = 'geom'
    limit 1;

    if geom_col is not null then
        geom_simple := mapx_source_geom_simple_type(geom_type);
        if geom_simple is null then
            execute format(
                'select ST_GeometryType(%I) from layers.%I where %I is not null and not ST_IsEmpty(%I) limit 1',
                geom_col, p_source_id, geom_col, geom_col
            ) into sample_type;
            geom_simple := coalesce(mapx_source_geom_simple_type(sample_type), 'polygon');
        end if;
    end if;

    return jsonb_build_object(
        'exists', true,
        'hasGid', has_gid,
        'gidValid', gid_valid,
        'rowCount', row_count,
        'hasGeom', geom_col is not null,
        'geomColumn', geom_col,
        'geomType', geom_type,
        'geomSimpleType', geom_simple,
        'srid', geom_srid
    );
end;
$$;

-- Keyset-paginated read of a source's attribute table.
-- Uses `after_gid` for O(log N) paging when sorted by `gid`; falls back to
-- `row_offset` for arbitrary column sorting. Never serializes full geometries.
create function mapx_source_table_page(
    p_source_id text,
    p_search text default null,
    p_sort_column text default null,
    p_sort_desc boolean default false,
    p_after_gid bigint default null,
    p_offset integer default 0,
    p_limit integer default 100,
    p_with_count boolean default true
) returns jsonb
language plpgsql stable
as $$
declare
    rel regclass;
    has_gid boolean := false;
    geom_col text;
    geom_type text;
    geom_srid integer;
    geom_simple text;
    sample_type text;
    cols text[];
    col_meta jsonb;
    conds text[] := array[]::text[];
    search_conds text[] := array[]::text[];
    where_sql text := '';
    page_conds text[];
    page_where_sql text := '';
    order_col text;
    order_dir text;
    order_sql text;
    limit_val integer;
    offset_val integer;
    row_expr text;
    out_rows jsonb;
    out_total bigint := null;
    next_after_gid bigint := null;
    search_pattern text;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_table_page: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        return null;
    end if;

    limit_val := greatest(1, least(coalesce(p_limit, 100), 500));
    offset_val := greatest(0, coalesce(p_offset, 0));

    select g.f_geometry_column, g.type, coalesce(nullif(g.srid, 0), 4326)
    into geom_col, geom_type, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers'
      and g.f_table_name = p_source_id
      and g.f_geometry_column = 'geom'
    limit 1;

    if geom_col is not null then
        geom_simple := mapx_source_geom_simple_type(geom_type);
        if geom_simple is null then
            execute format(
                'select ST_GeometryType(%I) from layers.%I where %I is not null and not ST_IsEmpty(%I) limit 1',
                geom_col, p_source_id, geom_col, geom_col
            ) into sample_type;
            geom_simple := coalesce(mapx_source_geom_simple_type(sample_type), 'polygon');
        end if;
    end if;

    -- All non-spatial, non-internal columns (`gid` first, then ordinal position).
    select
        array_agg(a.attname order by case when a.attname = 'gid' then 0 else 1 end, a.attnum),
        jsonb_agg(
            jsonb_build_object(
                'name', a.attname,
                'pgType', format_type(a.atttypid, a.atttypmod),
                'simpleType', mapx_source_simple_type(format_type(a.atttypid, a.atttypmod)),
                'nullable', not a.attnotnull,
                'editable', a.attname <> 'gid' and a.attname !~ '^_mx'
            )
            order by case when a.attname = 'gid' then 0 else 1 end, a.attnum
        )
    into cols, col_meta
    from pg_attribute a
    join pg_type ty on ty.oid = a.atttypid
    where a.attrelid = rel
      and a.attnum > 0
      and not a.attisdropped
      and ty.typname not in ('geometry', 'geography')
      and a.attname !~ '^_mx';

    if cols is null then
        return jsonb_build_object(
            'columns', '[]'::jsonb,
            'rows', '[]'::jsonb,
            'total', 0,
            'hasGeom', geom_col is not null,
            'geomType', geom_type,
            'geomSimpleType', geom_simple,
            'srid', geom_srid,
            'nextAfterGid', null
        );
    end if;

    has_gid := 'gid' = any (cols);

    if p_search is not null and btrim(p_search) <> '' then
        search_pattern := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
        select array_agg(format('coalesce(t.%I::text, '''') ilike $1 escape ''\''', c))
        into search_conds
        from unnest(cols) as c;
        if cardinality(search_conds) > 0 then
            conds := conds || ('(' || array_to_string(search_conds, ' or ') || ')');
        end if;
    end if;

    if cardinality(conds) > 0 then
        where_sql := ' where ' || array_to_string(conds, ' and ');
    end if;

    if coalesce(p_with_count, true) then
        execute format('select count(*) from layers.%I t%s', p_source_id, where_sql)
        into out_total
        using search_pattern;
    end if;

    order_col := case
        when p_sort_column is not null and p_sort_column = any (cols) then p_sort_column
        when has_gid then 'gid'
        else cols[1]
    end;
    order_dir := case when coalesce(p_sort_desc, false) then 'desc' else 'asc' end;

    page_conds := conds;
    if order_col = 'gid' and has_gid and p_after_gid is not null then
        page_conds := page_conds || case
            when coalesce(p_sort_desc, false) then 't.gid < $2'
            else 't.gid > $2'
        end;
        offset_val := 0;
    end if;

    if cardinality(page_conds) > 0 then
        page_where_sql := ' where ' || array_to_string(page_conds, ' and ');
    end if;

    order_sql := case
        when order_col = 'gid' or not has_gid then format('t.%I %s nulls last', order_col, order_dir)
        else format('t.%I %s nulls last, t.gid asc', order_col, order_dir)
    end;

    -- Build JSON object per row via `to_jsonb` on a row projection (no 50-column limit).
    select string_agg(format('t.%I', c), ', ')
    into row_expr
    from unnest(cols) as c;

    if geom_col is not null then
        row_expr := row_expr || format(
            ', case when t.%1$I is null then ''null'' when ST_IsEmpty(t.%1$I) then ''empty'' else ''present'' end as "__mx_geom_status"',
            geom_col
        );
    end if;

    execute format(
        'select coalesce(jsonb_agg(to_jsonb(r)), ''[]''::jsonb)
         from (
             select %s
             from layers.%I t
             %s
             order by %s
             limit %s offset %s
         ) r',
        row_expr, p_source_id, page_where_sql, order_sql, limit_val, offset_val
    ) into out_rows
    using search_pattern, p_after_gid;

    if has_gid and order_col = 'gid' and jsonb_array_length(out_rows) > 0 then
        next_after_gid := (out_rows -> (jsonb_array_length(out_rows) - 1) ->> 'gid')::bigint;
    end if;

    return jsonb_build_object(
        'columns', col_meta,
        'rows', out_rows,
        'total', out_total,
        'hasGeom', geom_col is not null,
        'geomType', geom_type,
        'geomSimpleType', geom_simple,
        'srid', geom_srid,
        'nextAfterGid', next_after_gid
    );
end;
$$;

-- Reads a single feature by `gid` with its attributes, GeoJSON geometry and WGS84 bbox.
create function mapx_source_feature(
    p_source_id text,
    p_gid bigint
) returns jsonb
language plpgsql stable
as $$
declare
    rel regclass;
    geom_col text;
    geom_srid integer;
    cols text[];
    attr_expr text;
    geom_select text;
    row_count integer;
    result jsonb;
begin
    if p_source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_feature: invalid source id: %', p_source_id;
    end if;
    rel := to_regclass(format('layers.%I', p_source_id));
    if rel is null then
        return null;
    end if;

    if not exists (
        select 1 from pg_attribute a
        where a.attrelid = rel and a.attname = 'gid' and a.attnum > 0 and not a.attisdropped
    ) then
        return null;
    end if;

    select g.f_geometry_column, coalesce(nullif(g.srid, 0), 4326)
    into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers'
      and g.f_table_name = p_source_id
      and g.f_geometry_column = 'geom'
    limit 1;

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
    into attr_expr
    from unnest(coalesce(cols, array['gid'])) as c;

    if geom_col is not null then
        geom_select := format(
            'jsonb_build_object(
                ''gid'', t.gid,
                ''attributes'', (select to_jsonb(a) from (select %1$s) a),
                ''hasGeom'', true,
                ''geomStatus'', case when t.%2$I is null then ''null'' when ST_IsEmpty(t.%2$I) then ''empty'' else ''present'' end,
                ''geom'', case when t.%2$I is null or ST_IsEmpty(t.%2$I) then null else ST_AsGeoJSON(case when %3$s = 4326 then t.%2$I else ST_Transform(ST_SetSRID(t.%2$I, %3$s), 4326) end)::jsonb end,
                ''bbox'', case when t.%2$I is null or ST_IsEmpty(t.%2$I) then null else (
                    select jsonb_build_array(ST_XMin(b), ST_YMin(b), ST_XMax(b), ST_YMax(b))
                    from (select Box2D(case when %3$s = 4326 then t.%2$I else ST_Transform(ST_SetSRID(t.%2$I, %3$s), 4326) end) as b) ext
                ) end
            )',
            attr_expr,
            geom_col,
            geom_srid
        );
    else
        geom_select := format(
            'jsonb_build_object(
                ''gid'', t.gid,
                ''attributes'', (select to_jsonb(a) from (select %1$s) a),
                ''hasGeom'', false,
                ''geomStatus'', null,
                ''geom'', null,
                ''bbox'', null
            )',
            attr_expr
        );
    end if;

    execute format(
        'select count(*) from layers.%I where gid = $1',
        p_source_id
    ) into row_count using p_gid;

    if row_count = 0 then
        return null;
    end if;
    if row_count > 1 then
        raise exception 'mapx_source_feature: feature gid % is not unique', p_gid;
    end if;

    execute format(
        'select %s from layers.%I t where t.gid = $1',
        geom_select, p_source_id
    ) into result using p_gid;

    return result;
end;
$$;
