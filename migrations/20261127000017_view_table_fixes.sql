-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_view_table` revised (docs/views.md, "Attribute table"):
-- - no spatial column (geometry, geography) is ever a table column;
-- - legend `any`: the class of a view styled as one, every feature with a
--   value;
-- - legend ranges carry their bound inclusivity, as the map's classes; a
--   legend filter whose classes match nothing (`legend.active` with no
--   condition) matches no row, as on the map;
-- - the time filter uses mx_t0 / mx_t1 only when the view shows them
--   (`time_t0`, `time_t1`) and they are numbers; text times are kept, as
--   on the map;
-- - `with_count`: the total only when asked (the first page of a filter),
--   null otherwise.
drop function mapx_view_table(text, text[], text, jsonb, text, boolean, integer, integer);

create function mapx_view_table(
    source_id text,
    columns text[],
    mask_id text,
    filter jsonb,
    sort_column text,
    sort_desc boolean,
    row_offset integer,
    row_limit integer,
    with_count boolean
) returns jsonb
language plpgsql stable
as $$
declare
    rel regclass;
    geom_col text;
    geom_srid integer;
    mask_col text;
    mask_srid integer;
    mask_expr text;
    rows_from text;
    cols text[];
    col_types jsonb;
    attr text;
    attr_numeric boolean;
    has_t1 boolean;
    t0_ok boolean;
    conds text[] := array[]::text[];
    legend_conds text[] := array[]::text[];
    where_sql text;
    order_col text;
    order_sql text;
    select_list text;
    out_rows jsonb;
    out_total bigint;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_table: not a source id: %', source_id;
    end if;
    if mask_id is not null and mask_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_table: not a mask id: %', mask_id;
    end if;
    rel := to_regclass(format('layers.%I', source_id));
    if rel is null then
        return null;
    end if;
    select g.f_geometry_column, g.srid into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    limit 1;

    -- The columns asked that the table has, in the order asked; not the geometry.
    select array_agg(c.name order by c.ord),
           jsonb_agg(jsonb_build_object('name', c.name, 'type', format_type(a.atttypid, a.atttypmod)) order by c.ord)
    into cols, col_types
    from unnest(columns) with ordinality as c(name, ord)
    join pg_attribute a on a.attrelid = rel and a.attname = c.name and a.attnum > 0 and not a.attisdropped
    join pg_type ty on ty.oid = a.atttypid
    where ty.typname not in ('geometry', 'geography');
    if cols is null then
        return jsonb_build_object('columns', '[]'::jsonb, 'rows', '[]'::jsonb, 'total', 0);
    end if;

    rows_from := format('layers.%I t', source_id);
    if mask_id is not null then
        select g.f_geometry_column, g.srid into mask_col, mask_srid
        from geometry_columns g
        where g.f_table_schema = 'layers' and g.f_table_name = mask_id
        limit 1;
        if geom_col is null or mask_col is null then
            return null;
        end if;
        mask_expr := case
            when coalesce(nullif(mask_srid, 0), 4326) = coalesce(nullif(geom_srid, 0), 4326)
                then format('ST_SetSRID(ST_Union(k.%I), %s)', mask_col, geom_srid)
            else format('ST_SetSRID(ST_Transform(ST_SetSRID(ST_Union(k.%I), %s), %s), %s)',
                        mask_col, coalesce(nullif(mask_srid, 0), 4326), coalesce(nullif(geom_srid, 0), 4326), geom_srid)
        end;
        rows_from := format(
            '(select t.* from layers.%I t, (select %s as geom from layers.%I k) m
              where ST_Intersects(t.%I, m.geom)) t',
            source_id, mask_expr, mask_id, geom_col);
    end if;

    -- The styled attribute, when the table has it.
    select a.attname, format_type(a.atttypid, a.atttypmod) in ('smallint', 'integer', 'bigint', 'real', 'double precision')
                      or format_type(a.atttypid, a.atttypmod) like 'numeric%'
    into attr, attr_numeric
    from pg_attribute a
    where a.attrelid = rel and a.attname = filter ->> 'attribute' and a.attnum > 0 and not a.attisdropped;

    if attr is not null then
        if jsonb_array_length(coalesce(filter #> '{legend,values}', '[]')) > 0 then
            legend_conds := legend_conds || format(
                't.%I::text in (select jsonb_array_elements_text($1 #> ''{legend,values}''))', attr);
        end if;
        if attr_numeric and jsonb_array_length(coalesce(filter #> '{legend,ranges}', '[]')) > 0 then
            legend_conds := legend_conds || format(
                'exists (select 1 from jsonb_array_elements($1 #> ''{legend,ranges}'') r
                         where (case when coalesce((r ->> 2)::boolean, true) then t.%1$I >= (r ->> 0)::numeric
                                     else t.%1$I > (r ->> 0)::numeric end)
                           and (r ->> 1 is null
                                or case when coalesce((r ->> 3)::boolean, true) then t.%1$I <= (r ->> 1)::numeric
                                        else t.%1$I < (r ->> 1)::numeric end))', attr);
        end if;
        -- The single class of a view styled as one ('all'): every feature with a value.
        if coalesce((filter #>> '{legend,any}')::boolean, false) then
            legend_conds := legend_conds || format('t.%I is not null', attr);
        end if;
        if coalesce((filter #>> '{legend,nulls}')::boolean, false) then
            legend_conds := legend_conds || format('t.%I is null', attr);
        end if;
        if cardinality(legend_conds) > 0 then
            conds := conds || ('(' || array_to_string(legend_conds, ' or ') || ')');
        elsif coalesce((filter #>> '{legend,active}')::boolean, false) then
            conds := conds || 'false'::text;
        end if;
        if jsonb_array_length(coalesce(filter -> 'values', '[]')) > 0 then
            conds := conds || format('t.%I::text in (select jsonb_array_elements_text($1 -> ''values''))', attr);
        end if;
        if attr_numeric and jsonb_typeof(filter -> 'numeric') = 'array' then
            conds := conds || format(
                '(t.%1$I is null or t.%1$I between ($1 #>> ''{numeric,0}'')::numeric and ($1 #>> ''{numeric,1}'')::numeric)', attr);
        end if;
    end if;
    -- Numeric time columns the view shows; text times stay, as on the map.
    t0_ok := coalesce((filter ->> 'time_t0')::boolean, false) and exists (
        select 1 from pg_attribute a where a.attrelid = rel and a.attname = 'mx_t0' and not a.attisdropped
          and format_type(a.atttypid, a.atttypmod) ~ '^(smallint|integer|bigint|real|double precision|numeric)');
    has_t1 := coalesce((filter ->> 'time_t1')::boolean, false) and exists (
        select 1 from pg_attribute a where a.attrelid = rel and a.attname = 'mx_t1' and not a.attisdropped
          and format_type(a.atttypid, a.atttypmod) ~ '^(smallint|integer|bigint|real|double precision|numeric)');
    if jsonb_typeof(filter -> 'time') = 'array' and t0_ok then
        conds := conds || case when has_t1
            then '(t.mx_t0 <= ($1 #>> ''{time,1}'')::numeric and t.mx_t1 >= ($1 #>> ''{time,0}'')::numeric)'
            else '(t.mx_t0 between ($1 #>> ''{time,0}'')::numeric and ($1 #>> ''{time,1}'')::numeric)' end;
    end if;
    where_sql := case when cardinality(conds) > 0 then ' where ' || array_to_string(conds, ' and ') else '' end;

    order_col := case when sort_column = any (cols) then sort_column
                      when 'gid' = any (cols) then 'gid'
                      else cols[1] end;
    select string_agg(format('to_jsonb(t.%I)', c), ', ') into select_list from unnest(cols) as c;

    if with_count then
        execute format('select count(*) from %s%s', rows_from, where_sql) into out_total using filter;
    end if;
    order_sql := format('t.%I %s nulls last%s', order_col,
        case when sort_desc then 'desc' else 'asc' end,
        case when order_col <> 'gid' and 'gid' = any (cols) then ', t.gid' else '' end);
    execute format(
        'select coalesce(jsonb_agg(jsonb_build_array(%s) order by %s), ''[]'')
         from (select * from %s%s order by %s offset $2 limit $3) t',
        select_list, order_sql, rows_from, where_sql, order_sql)
    into out_rows using filter, row_offset, row_limit;

    return jsonb_build_object('columns', col_types, 'rows', out_rows, 'total', out_total);
end;
$$;
