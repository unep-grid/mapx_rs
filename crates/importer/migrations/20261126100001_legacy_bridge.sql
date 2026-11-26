-- SPDX-License-Identifier: GPL-3.0-or-later
-- Importer bridge to a legacy MapX database through postgres_fdw.
--
-- The legacy core tables are declared here as foreign tables with only the
-- columns the importer reads (never mx_users.key), so every importer query is
-- a typed sqlx query checked against this declaration. The server has no
-- connection options until importer.connect_legacy() sets them for one run;
-- importer.disconnect_legacy() removes them and the user mapping again.
--
-- The 689 legacy data tables have dynamic names: they are copied by
-- importer.copy_layer(), server-side, with identifiers quoted by format(%I)
-- and checked against the catalog. No SQL is built from strings in Rust.

create extension if not exists postgres_fdw;

create server mapx_legacy foreign data wrapper postgres_fdw;

create schema legacy;
create schema importer;
-- Per-table foreign tables of the legacy data layers, created and dropped
-- by importer.copy_layer().
create schema importer_fdw;

create foreign table legacy.mx_users (
    id integer,
    email text,
    validated boolean,
    hidden boolean,
    date_validated timestamp,
    date_hidden timestamp,
    date_last_visit timestamp,
    data jsonb
) server mapx_legacy options (schema_name 'public', table_name 'mx_users');

create foreign table legacy.mx_projects (
    pid integer,
    id text,
    id_old text,
    title jsonb,
    description jsonb,
    active boolean,
    public boolean,
    admins jsonb,
    members jsonb,
    publishers jsonb,
    map_position jsonb,
    countries jsonb,
    creator integer,
    date_created timestamptz,
    date_modified timestamptz,
    views_external jsonb,
    alias text,
    allow_join boolean,
    contacts jsonb,
    states_views jsonb,
    map_projection jsonb,
    theme text,
    logo text,
    org_name text,
    org_contact_name text,
    org_contact_email text,
    terms_of_use text,
    map_boundary_type text,
    themes text [],
    featured_rank integer,
    legacy boolean
) server mapx_legacy options (schema_name 'public', table_name 'mx_projects');

create foreign table legacy.mx_sources (
    pid integer,
    id text,
    editor integer,
    date_modified timestamptz,
    data jsonb,
    type text,
    project text,
    readers jsonb,
    editors jsonb,
    services jsonb,
    validated boolean,
    global boolean
) server mapx_legacy options (schema_name 'public', table_name 'mx_sources');

create foreign table legacy.mx_views (
    pid integer,
    id text,
    editor integer,
    date_modified timestamptz,
    data jsonb,
    type text,
    project text,
    readers jsonb,
    editors jsonb
) server mapx_legacy options (schema_name 'public', table_name 'mx_views');

create foreign table legacy.mx_themes (
    pid integer,
    id text,
    id_project text,
    creator integer,
    last_editor integer,
    date_modified timestamptz,
    colors jsonb,
    dark boolean,
    tree boolean,
    water boolean,
    description jsonb,
    label jsonb
) server mapx_legacy options (schema_name 'public', table_name 'mx_themes');

create foreign table legacy.mx_config (
    key text,
    data jsonb,
    date_modified timestamptz
) server mapx_legacy options (schema_name 'public', table_name 'mx_config');

create foreign table legacy.mx_dict_translate (
    id text,
    en text,
    fr text,
    es text,
    ru text,
    zh text,
    ar text,
    fa text,
    ps text,
    bn text,
    de text
) server mapx_legacy options (schema_name 'public', table_name 'mx_dict_translate');

create foreign table legacy.mx_countries (
    gid bigint,
    geom geometry,
    adm0_name text,
    iso3code text,
    status text,
    disp_area text,
    m49_region_code text,
    m49_subregion_code text,
    m49_intermediate_region_code text
) server mapx_legacy options (schema_name 'public', table_name 'mx_countries');

create foreign table legacy.mx_gemet (
    id bigint,
    concept integer,
    concept_id integer,
    language text,
    definition text,
    label text
) server mapx_legacy options (schema_name 'public', table_name 'mx_gemet');

-- Tables not imported; declared without columns so they can be counted.
create foreign table legacy.mx_patches () server mapx_legacy
options (schema_name 'public', table_name 'mx_patches');
create foreign table legacy.mx_views_tiles_check () server mapx_legacy
options (schema_name 'public', table_name 'mx_views_tiles_check');
create foreign table legacy.mx_logs () server mapx_legacy
options (schema_name 'public', table_name 'mx_logs');
create foreign table legacy.mx_ip () server mapx_legacy
options (schema_name 'public', table_name 'mx_ip');
create foreign table legacy.mx_pycsw_records () server mapx_legacy
options (schema_name 'public', table_name 'mx_pycsw_records');

-- Point the legacy server at a database for one import run. A null host
-- means the legacy database lives in the same cluster (local socket).
-- The legacy session is forced read-only.
create function importer.connect_legacy(
    p_host text, p_port integer, p_dbname text, p_user text, p_password text
) returns void
language plpgsql as $$
declare
    opt text;
begin
    for opt in
        select split_part(o, '=', 1)
        from pg_foreign_server s, unnest(s.srvoptions) o
        where s.srvname = 'mapx_legacy'
    loop
        execute format('alter server mapx_legacy options (drop %I)', opt);
    end loop;
    execute format(
        'alter server mapx_legacy options (add dbname %L, add fetch_size %L, add options %L)',
        p_dbname, '10000', '-c default_transaction_read_only=on');
    if p_host is not null then
        execute format('alter server mapx_legacy options (add host %L)', p_host);
    end if;
    if p_port is not null then
        execute format('alter server mapx_legacy options (add port %L)', p_port::text);
    end if;
    drop user mapping if exists for current_user server mapx_legacy;
    if p_password is null then
        execute format(
            'create user mapping for current_user server mapx_legacy options (user %L)',
            p_user);
    else
        execute format(
            'create user mapping for current_user server mapx_legacy options (user %L, password %L)',
            p_user, p_password);
    end if;
end
$$;

-- Remove the legacy credentials and connection options.
create function importer.disconnect_legacy() returns void
language plpgsql as $$
declare
    opt text;
    tbl text;
begin
    drop user mapping if exists for current_user server mapx_legacy;
    for opt in
        select split_part(o, '=', 1)
        from pg_foreign_server s, unnest(s.srvoptions) o
        where s.srvname = 'mapx_legacy'
    loop
        execute format('alter server mapx_legacy options (drop %I)', opt);
    end loop;
    for tbl in
        select c.relname from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'importer_fdw' and c.relkind = 'f'
    loop
        execute format('drop foreign table importer_fdw.%I', tbl);
    end loop;
end
$$;

-- Row count and order-independent digest of a table's rows (text form).
create function importer.table_digest(p_schema text, p_table text, out n bigint, out digest text)
language plpgsql as $$
begin
    if p_schema not in ('layers', 'importer_fdw') then
        raise exception 'table_digest: schema not allowed';
    end if;
    if not exists (
        select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = p_schema and c.relname = p_table and c.relkind in ('r', 'f')
    ) then
        raise exception 'table_digest: table not found';
    end if;
    execute format(
        'select count(*), md5(coalesce(string_agg(h, %L order by h), %L)) '
        'from (select md5(t::text) as h from %I.%I t) s',
        '', '', p_schema, p_table)
    into n, digest;
end
$$;

-- Copy one legacy data table into layers.<name>: drop, recreate with the
-- legacy column types (geometry type and SRID kept, no transform), copy rows,
-- add the primary key and a GiST index per geometry column. Idempotent.
-- With p_verify, returns the row digests of both sides (null otherwise).
create function importer.copy_layer(p_table text, p_pk text, p_verify boolean)
returns table (
    rows_legacy bigint, rows_new bigint, digest_legacy text, digest_new text
)
language plpgsql as $$
declare
    col text;
begin
    if p_table !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'copy_layer: invalid table name';
    end if;
    execute format('drop foreign table if exists importer_fdw.%I', p_table);
    execute format(
        'import foreign schema public limit to (%I) from server mapx_legacy into importer_fdw',
        p_table);
    if not exists (
        select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'importer_fdw' and c.relname = p_table and c.relkind = 'f'
    ) then
        raise exception 'copy_layer: legacy table not found';
    end if;
    execute format('drop table if exists layers.%I', p_table);
    execute format('create table layers.%I (like importer_fdw.%I)', p_table, p_table);
    execute format('insert into layers.%I select * from importer_fdw.%I', p_table, p_table);
    if p_pk is not null then
        if not exists (
            select 1 from pg_attribute a
            where a.attrelid = format('layers.%I', p_table)::regclass
              and a.attname = p_pk and a.attnum > 0 and not a.attisdropped
        ) then
            raise exception 'copy_layer: primary key column not found';
        end if;
        execute format('alter table layers.%I add primary key (%I)', p_table, p_pk);
    end if;
    for col in
        select a.attname from pg_attribute a
        where a.attrelid = format('layers.%I', p_table)::regclass
          and a.atttypid = 'geometry'::regtype and a.attnum > 0 and not a.attisdropped
        order by a.attnum
    loop
        execute format('create index on layers.%I using gist (%I)', p_table, col);
    end loop;
    if p_verify then
        select d.n, d.digest into rows_legacy, digest_legacy
        from importer.table_digest('importer_fdw', p_table) d;
        select d.n, d.digest into rows_new, digest_new
        from importer.table_digest('layers', p_table) d;
    else
        execute format('select count(*) from importer_fdw.%I', p_table) into rows_legacy;
        execute format('select count(*) from layers.%I', p_table) into rows_new;
    end if;
    execute format('drop foreign table importer_fdw.%I', p_table);
    return next;
end
$$;

-- Drop data tables whose source is gone from the legacy database.
create function importer.prune_layers(p_keep text []) returns integer
language plpgsql as $$
declare
    tbl text;
    n integer := 0;
begin
    for tbl in
        select c.relname from pg_class c
        join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'layers' and c.relkind = 'r'
          and not (c.relname = any (p_keep))
    loop
        execute format('drop table layers.%I', tbl);
        n := n + 1;
    end loop;
    return n;
end
$$;
