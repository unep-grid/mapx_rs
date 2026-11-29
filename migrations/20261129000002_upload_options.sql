-- SPDX-License-Identifier: GPL-3.0-or-later
-- Upload options (docs/uploads.md): the attribute of the view can be asked
-- for. The publish function takes it as a fourth argument.

drop function if exists mapx_upload_publish(text, boolean, bigint);

-- Checks the staged table of an upload and moves it to `layers`; returns
-- what the source and the view need. Refusals raise SQLSTATE MX001 with the
-- error code of the upload as message (`no_rows`, `too_many_features`,
-- `no_attribute`, `no_geometry`). `wanted`: the attribute asked for the
-- view, by its name in the file (GDAL lowercases names and turns other
-- characters into `_`); absent or without values, the best one is picked
-- and `attributeMissing` says so.
create or replace function mapx_upload_publish(source_id text, tabular boolean, max_rows bigint, wanted text)
returns jsonb
language plpgsql
as $$
declare
    n_rows bigint;
    col record;
    n_values bigint;
    n_distinct bigint;
    score real;
    best_score real := -1;
    best_name text;
    best_type text;
    geom_kind text;
    n_invalid bigint := 0;
    box record;
    bbox jsonb;
    asked record;
    missing boolean := false;
begin
    if not mapx_is_upload_source_id(source_id) then
        raise exception 'mapx_upload_publish: not an upload source id: %', source_id;
    end if;
    if to_regclass(format('upload_staging.%I', source_id)) is null then
        raise exception 'mapx_upload_publish: no staged table: %', source_id;
    end if;
    if to_regclass(format('layers.%I', source_id)) is not null then
        raise exception 'mapx_upload_publish: layer exists: %', source_id;
    end if;

    execute format('select count(*) from upload_staging.%I', source_id) into n_rows;
    if n_rows = 0 then
        raise exception using errcode = 'MX001', message = 'no_rows';
    end if;
    if n_rows > max_rows then
        raise exception using errcode = 'MX001', message = 'too_many_features';
    end if;

    -- The first attribute of the view, on the first 10 000 rows.
    for col in
        select c.column_name::text as name, c.data_type::text as type
        from information_schema.columns c
        where c.table_schema = 'upload_staging' and c.table_name = source_id
          and c.column_name not in ('gid', 'geom')
        order by c.ordinal_position
    loop
        execute format(
            'select count(v), count(distinct v) from (select %I as v from upload_staging.%I limit 10000) s',
            col.name, source_id)
        into n_values, n_distinct;
        continue when n_values = 0;
        score := n_values::real / least(n_rows, 10000);
        if col.type in ('smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision') then
            score := score + case when n_distinct > 1 then 2 else 1 end;
        elsif col.type in ('text', 'character varying', 'character') and n_distinct between 2 and 12 then
            score := score + 3;
        else
            score := score + 1;
        end if;
        if score > best_score then
            best_score := score;
            best_name := col.name;
            best_type := case when col.type in ('smallint', 'integer', 'bigint', 'numeric', 'real',
                                                'double precision') then 'number' else 'string' end;
        end if;
    end loop;
    if best_name is null then
        raise exception using errcode = 'MX001', message = 'no_attribute';
    end if;

    -- The attribute asked for, when the table has it with values.
    if wanted is not null and wanted <> '' then
        select c.column_name::text as name, c.data_type::text as type into asked
        from information_schema.columns c
        where c.table_schema = 'upload_staging' and c.table_name = source_id
          and c.column_name not in ('gid', 'geom')
          and c.column_name in (wanted, lower(regexp_replace(wanted, '[^A-Za-z0-9_]', '_', 'g')))
        order by c.column_name = wanted desc
        limit 1;
        if asked.name is not null then
            execute format('select count(%I) from (select %I from upload_staging.%I limit 10000) s', asked.name, asked.name, source_id)
            into n_values;
        end if;
        if asked.name is not null and n_values > 0 then
            best_name := asked.name;
            best_type := case when asked.type in ('smallint', 'integer', 'bigint', 'numeric', 'real',
                                                  'double precision') then 'number' else 'string' end;
        else
            missing := true;
        end if;
    end if;

    if not tabular then
        if not exists (select 1 from information_schema.columns c
                       where c.table_schema = 'upload_staging' and c.table_name = source_id
                         and c.column_name = 'geom') then
            raise exception using errcode = 'MX001', message = 'no_geometry';
        end if;
        -- The most frequent geometry type, as point, line or polygon; collections
        -- and other types are not drawn by MapX views.
        execute format(
            'select k from (
                 select case when t in (''POINT'', ''MULTIPOINT'') then ''point''
                             when t in (''LINESTRING'', ''MULTILINESTRING'') then ''line''
                             when t in (''POLYGON'', ''MULTIPOLYGON'') then ''polygon'' end k, count(*) n
                 from (select upper(GeometryType(geom)) t from upload_staging.%I where geom is not null) g
                 group by 1) s
             where k is not null order by n desc, k limit 1',
            source_id)
        into geom_kind;
        if geom_kind is null then
            raise exception using errcode = 'MX001', message = 'no_geometry';
        end if;
        execute format('select count(*) from upload_staging.%I where geom is not null and not ST_IsValid(geom)',
                       source_id)
        into n_invalid;
        execute format('select ST_XMin(e) x1, ST_YMin(e) y1, ST_XMax(e) x2, ST_YMax(e) y2
                        from (select ST_Extent(geom) e from upload_staging.%I) s', source_id)
        into box;
        if box.x1 is not null then
            bbox := jsonb_build_object('lng_min', box.x1, 'lat_min', box.y1, 'lng_max', box.x2, 'lat_max', box.y2);
        end if;
    end if;

    execute format('alter table upload_staging.%I set schema layers', source_id);

    return jsonb_build_object(
        'rows', n_rows,
        'attribute', jsonb_build_object('name', best_name, 'type', best_type),
        'geometry', geom_kind,
        'invalid', n_invalid,
        'attributeMissing', missing,
        'bbox', bbox);
end;
$$;
