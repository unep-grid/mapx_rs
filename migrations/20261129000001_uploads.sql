-- SPDX-License-Identifier: GPL-3.0-or-later
-- Uploads (docs/uploads.md): one row per upload, the staging schema GDAL
-- writes into, and the checks that publish a staged table as a source layer.

create schema if not exists upload_staging;

create table uploads (
    id text primary key check (id ~ '^[0-9a-f]{32}$'),
    project_id text not null references projects (id) on delete cascade,
    user_id bigint not null references users (id) on delete cascade,
    filename text not null,
    size bigint not null check (size > 0),
    received bigint not null default 0 check (received >= 0 and received <= size),
    state text not null default 'receiving'
        check (state in ('receiving', 'queued', 'importing', 'done', 'failed', 'canceled')),
    progress real not null default 0,
    -- title, language, sourceSrs, enableDownload, enableWms
    options jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object'),
    messages jsonb not null default '[]'::jsonb check (jsonb_typeof(messages) = 'array'),
    error jsonb,
    source_id text,
    view_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index uploads_user_idx on uploads (user_id, created_at desc);

-- A new source id (legacy shape: `mx_` and five groups of five).
create or replace function mapx_is_upload_source_id(source_id text) returns boolean
language sql immutable
as $$ select source_id ~ '^mx(_[a-z0-9]{5}){5}$' $$;

-- Drops the staged table of an upload, if any.
create or replace function mapx_upload_discard(source_id text) returns void
language plpgsql
as $$
begin
    if not mapx_is_upload_source_id(source_id) then
        raise exception 'mapx_upload_discard: not an upload source id: %', source_id;
    end if;
    execute format('drop table if exists upload_staging.%I', source_id);
end;
$$;

-- Checks the staged table of an upload and moves it to `layers`; returns
-- what the source and the view need. Refusals raise SQLSTATE MX001 with the
-- error code of the upload as message (`no_rows`, `no_attribute`).
create or replace function mapx_upload_publish(source_id text, tabular boolean) returns jsonb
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
        elsif col.type <> 'boolean' and n_distinct between 2 and 12 then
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

    if not tabular then
        if not exists (select 1 from information_schema.columns c
                       where c.table_schema = 'upload_staging' and c.table_name = source_id
                         and c.column_name = 'geom') then
            raise exception using errcode = 'MX001', message = 'no_geometry';
        end if;
        -- The most frequent geometry type, as point, line or polygon.
        execute format(
            'select case when t like ''%%POINT'' then ''point'' when t like ''%%LINESTRING'' then ''line''
                         when t like ''%%POLYGON'' then ''polygon'' else ''point'' end
             from (select upper(GeometryType(geom)) t, count(*) n from upload_staging.%I
                   where geom is not null group by 1 order by 2 desc, 1 limit 1) s',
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
        'bbox', bbox);
end;
$$;
