-- SPDX-License-Identifier: GPL-3.0-or-later
-- Classes of a numeric attribute for the auto style of the style window
-- (legacy `auto_style`): a quantile sketch of the values, then the exact
-- count of each class. The class breaks are computed by the API
-- (view_classes.rs) from the sketch; identifiers are checked, then quoted.

-- `from` clause of the rows of a source, in its mask; null when unknown.
create or replace function mapx_view_rows(source_id text, mask_id text) returns text
language plpgsql stable
as $$
declare
    geom_col text;
    geom_srid integer;
    mask_col text;
    mask_srid integer;
    mask_expr text;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_rows: not a source id: %', source_id;
    end if;
    if mask_id is not null and mask_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_view_rows: not a mask id: %', mask_id;
    end if;
    if to_regclass(format('layers.%I', source_id)) is null then
        return null;
    end if;
    if mask_id is null then
        return format('layers.%I t', source_id);
    end if;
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
    mask_expr := case
        when coalesce(nullif(mask_srid, 0), 4326) = coalesce(nullif(geom_srid, 0), 4326)
            then format('ST_SetSRID(ST_Union(k.%I), %s)', mask_col, geom_srid)
        else format('ST_SetSRID(ST_Transform(ST_SetSRID(ST_Union(k.%I), %s), %s), %s)',
                    mask_col, coalesce(nullif(mask_srid, 0), 4326), coalesce(nullif(geom_srid, 0), 4326), geom_srid)
    end;
    return format(
        '(select t.* from layers.%I t, (select %s as geom from layers.%I k) m
          where ST_Intersects(t.%I, m.geom)) t',
        source_id, mask_expr, mask_id, geom_col);
end;
$$;

-- Whether `attribute` is a numeric column of the source.
create or replace function mapx_view_numeric_column(source_id text, attribute text) returns boolean
language sql stable
as $$
    select coalesce((
        select format_type(a.atttypid, a.atttypmod) in ('smallint', 'integer', 'bigint', 'real', 'double precision')
               or format_type(a.atttypid, a.atttypmod) like 'numeric%'
        from pg_attribute a
        where a.attrelid = to_regclass(format('layers.%I', source_id))
          and a.attname = attribute and a.attnum > 0 and not a.attisdropped
    ), false);
$$;

-- `{count, min, max, sketch}`: the values without the null value, and
-- `points + 1` evenly spaced quantiles of them (`sketch`, ascending);
-- null for an unknown source or a column that is not numeric.
create or replace function mapx_view_quantiles(
    source_id text,
    attribute text,
    null_value text,
    mask_id text,
    points integer
) returns jsonb
language plpgsql stable
as $$
declare
    rows_from text;
    numeric_null double precision;
    out jsonb;
begin
    rows_from := mapx_view_rows(source_id, mask_id);
    if rows_from is null or not mapx_view_numeric_column(source_id, attribute) then
        return null;
    end if;
    numeric_null := case when null_value ~ '^[-+]?[0-9]*\.?[0-9]+$' then null_value::double precision end;
    execute format(
        'select jsonb_build_object(
             ''count'', count(*), ''min'', min(v), ''max'', max(v),
             ''sketch'', coalesce(to_jsonb(percentile_disc(
                 array(select g::double precision / $2 from generate_series(0, $2) g))
                 within group (order by v)), ''[]''))
         from (select t.%1$I::double precision as v from %2$s
               where t.%1$I is not null and ($1::double precision is null or t.%1$I::double precision <> $1)) s',
        attribute, rows_from)
    into out using numeric_null, points;
    return out;
end;
$$;

-- Count of features in each class `[breaks[i], breaks[i+1])`, the last
-- class closed; values out of range are not counted. Null as above.
create or replace function mapx_view_class_counts(
    source_id text,
    attribute text,
    null_value text,
    mask_id text,
    breaks double precision[]
) returns bigint[]
language plpgsql stable
as $$
declare
    rows_from text;
    numeric_null double precision;
    classes integer := cardinality(breaks) - 1;
    out bigint[];
begin
    rows_from := mapx_view_rows(source_id, mask_id);
    if rows_from is null or not mapx_view_numeric_column(source_id, attribute) or classes < 1 then
        return null;
    end if;
    numeric_null := case when null_value ~ '^[-+]?[0-9]*\.?[0-9]+$' then null_value::double precision end;
    execute format(
        'select array(
             select coalesce(c.n, 0)
             from generate_series(1, $3) i
             left join (
                 select least(width_bucket(v, $2), $3) as b, count(*) as n
                 from (select t.%1$I::double precision as v from %2$s
                       where t.%1$I is not null
                         and ($1::double precision is null or t.%1$I::double precision <> $1)) s
                 where v >= $2[1] and v <= $2[$3 + 1]
                 group by 1
             ) c on c.b = i
             order by i)',
        attribute, rows_from)
    into out using numeric_null, breaks, classes;
    return out;
end;
$$;
