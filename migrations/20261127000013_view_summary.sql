-- SPDX-License-Identifier: GPL-3.0-or-later
-- Summary of the source of a vector view for its filters (docs/views.md,
-- "Filters"), as legacy `getSourceSummary` computed it
-- (`getSourceSummary_attr_continuous`, `_attr_categorical`, `_ext_time`):
--
-- - `attribute`: the styled attribute, when the table has it. A numeric
--   column gives `{name, kind: "number", min, max}` without nulls and without
--   the null value of the view; any other gives `{name, kind: "text",
--   values: [{value, count}], truncated}`: its values as text (arrays as
--   JSON), blanks, nulls and the null value left out, the most frequent
--   first, at most `max_values` of them;
-- - `time`: with a `mx_t0` or `mx_t1` column, `{min, max, t0, t1}`: the
--   smallest start (or end) and largest end (or start), as stored.
--
-- With a mask source, only the features that touch the mask count: nothing
-- of what the mask hides is summarised. Identifiers are checked and quoted
-- (%I); values are bound (`using`).
create function mapx_view_summary(
    source_id text,
    attribute text,
    null_value text,
    mask_id text,
    max_values integer
) returns jsonb
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    mask_col text;
    mask_srid integer;
    attr_type text;
    has_t0 boolean;
    has_t1 boolean;
    rows_from text;
    mask_expr text;
    out_attr jsonb;
    out_time jsonb;
    numeric_null numeric;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_summary: not a source id: %', source_id;
    end if;
    if mask_id is not null and mask_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_summary: not a mask id: %', mask_id;
    end if;
    if to_regclass(format('layers.%I', source_id)) is null then
        return null;
    end if;

    rows_from := format('layers.%I t', source_id);
    if mask_id is not null then
        select g.f_geometry_column, g.srid into geom_col, geom_srid
        from geometry_columns g
        where g.f_table_schema = 'layers' and g.f_table_name = source_id
        limit 1;
        select g.f_geometry_column, g.srid into mask_col, mask_srid
        from geometry_columns g
        where g.f_table_schema = 'layers' and g.f_table_name = mask_id
        limit 1;
        if geom_col is null or mask_col is null then
            return null;
        end if;
        -- The mask in the SRID of the source, once.
        mask_expr := case
            when coalesce(nullif(mask_srid, 0), 4326) = coalesce(nullif(geom_srid, 0), 4326)
                then format('ST_SetSRID(ST_Union(k.%I), %s)', mask_col, geom_srid)
            else format('ST_Transform(ST_SetSRID(ST_Union(k.%I), %s), %s)',
                        mask_col, coalesce(nullif(mask_srid, 0), 4326), geom_srid)
        end;
        rows_from := format(
            '(select t.* from layers.%I t, (select %s as geom from layers.%I k) m
              where ST_Intersects(t.%I, m.geom)) t',
            source_id, mask_expr, mask_id, geom_col);
    end if;

    select format_type(a.atttypid, a.atttypmod) into attr_type
    from pg_attribute a
    where a.attrelid = to_regclass(format('layers.%I', source_id))
      and a.attname = attribute and a.attnum > 0 and not a.attisdropped;

    if attr_type in ('smallint', 'integer', 'bigint', 'real', 'double precision')
       or attr_type like 'numeric%' then
        numeric_null := case when null_value ~ '^[-+]?[0-9]*\.?[0-9]+$' then null_value::numeric end;
        execute format(
            'select jsonb_build_object(''name'', $1, ''kind'', ''number'',
                    ''min'', min(t.%1$I), ''max'', max(t.%1$I))
             from %2$s where t.%1$I is not null and ($2::numeric is null or t.%1$I::numeric <> $2)',
            attribute, rows_from)
        into out_attr using attribute, numeric_null;
    elsif attr_type is not null then
        execute format(
            'with v as (
                 select case when pg_typeof(t.%1$I)::text like ''%%[]''
                             then to_jsonb(t.%1$I)::text else t.%1$I::text end as value
                 from %2$s
             ),
             f as (
                 select value, count(*) as n from v
                 where value is not null and value !~ ''^\s*$''
                   and (lower(coalesce($2, '''')) in (''undefined'', ''null'', ''na'', '''') or value <> $2)
                 group by value
             ),
             top as (select value, n from f order by n desc, value limit $3)
             select jsonb_build_object(''name'', $1, ''kind'', ''text'',
                 ''values'', coalesce((select jsonb_agg(jsonb_build_object(''value'', value, ''count'', n)
                                       order by n desc, value) from top), ''[]''),
                 ''truncated'', (select count(*) from f) > $3)',
            attribute, rows_from)
        into out_attr using attribute, null_value, max_values;
    end if;

    select bool_or(a.attname = 'mx_t0'), bool_or(a.attname = 'mx_t1') into has_t0, has_t1
    from pg_attribute a
    where a.attrelid = to_regclass(format('layers.%I', source_id))
      and a.attname in ('mx_t0', 'mx_t1') and a.attnum > 0 and not a.attisdropped;
    if coalesce(has_t0, false) or coalesce(has_t1, false) then
        execute format(
            'select jsonb_build_object(''min'', to_jsonb(min(t.%I)), ''max'', to_jsonb(max(t.%I)),
                                       ''t0'', $1, ''t1'', $2)
             from %s',
            case when has_t0 then 'mx_t0' else 'mx_t1' end,
            case when has_t1 then 'mx_t1' else 'mx_t0' end,
            rows_from)
        into out_time using coalesce(has_t0, false), coalesce(has_t1, false);
    end if;

    return jsonb_build_object('attribute', out_attr, 'time', out_time);
end;
$$;
