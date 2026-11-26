-- SPDX-License-Identifier: GPL-3.0-or-later
-- Reconciliation of the legacy database with the target, check by check.
--
-- importer.expected derives each check's keys and payloads straight from the
-- legacy foreign tables in SQL, independently of the Rust normalisation;
-- importer.actual reads the same projection from the target. The importer
-- full-joins them by (chk, k): every difference must match an accepted
-- exclusion recorded during the load, else the run fails. Payloads are
-- md5 digests or flags; keys and payloads are never printed.

-- User ids of a legacy JSON array: numbers or digit strings, positive.
create function importer.user_ids(p jsonb) returns setof bigint
language sql immutable as $$
    select distinct id from (
        select case when jsonb_typeof(e) in ('number', 'string')
            and btrim(e #>> '{}') ~ '^[0-9]{1,18}$'
            then btrim(e #>> '{}')::bigint end as id
        from jsonb_array_elements(
            case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e
    ) x where id > 0
$$;

-- Access groups of a legacy JSON array.
create function importer.access_groups(p jsonb) returns setof text
language sql immutable as $$
    select distinct e #>> '{}'
    from jsonb_array_elements(
        case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e
    where jsonb_typeof(e) = 'string'
      and e #>> '{}' in ('public', 'members', 'publishers', 'admins', 'self')
$$;

create function importer.strings(p jsonb) returns text
language sql immutable as $$
    select coalesce(string_agg(e #>> '{}', ',' order by ord), '')
    from jsonb_array_elements(
        case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end)
        with ordinality as x (e, ord)
    where jsonb_typeof(e) = 'string'
$$;

create function importer.obj(p jsonb) returns jsonb
language sql immutable as $$
    select case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end
$$;

create function importer.ts(p timestamptz) returns text
language sql immutable as $$
    select coalesce(to_char(p at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US'), '')
$$;

create function importer.ts(p timestamp) returns text
language sql immutable as $$
    select coalesce(to_char(p, 'YYYY-MM-DD HH24:MI:SS.US'), '')
$$;

-- View payload without the fields the importer normalises.
create function importer.view_rest(p jsonb) returns text
language sql immutable as $$
    select md5((importer.obj(p)
        - array['abstract', 'style', 'classes', 'collections', 'projects', '_legacy']
        #- '{source,allowDownload}' #- '{attribute,type}')::text)
$$;

create function importer.source_rest(p jsonb) returns text
language sql immutable as $$
    select md5((importer.obj(p) - array['md5', '_legacy'])::text)
$$;

create view importer.expected as
select 'users' as chk, u.id::text as k,
    concat_ws('|', lower(u.email), coalesce(u.validated, false), coalesce(u.hidden, false),
        importer.ts(u.date_validated), importer.ts(u.date_hidden),
        importer.ts(u.date_last_visit)) as v
from legacy.mx_users u where u.id is not null
union all
select 'projects', p.id,
    concat_ws('|', coalesce(p.alias, ''), coalesce(p.public, false), coalesce(p.active, true),
        coalesce(p.allow_join, false), p.map_boundary_type, md5(importer.obj(p.title)::text),
        md5(importer.obj(p.description)::text), coalesce(p.featured_rank::text, ''),
        coalesce(p.legacy, false), coalesce(p.theme, ''), importer.ts(p.date_created),
        importer.ts(p.date_modified))
from legacy.mx_projects p where p.id is not null
union all
select 'projects.creator', p.id, p.creator::text
from legacy.mx_projects p where p.id is not null and p.creator is not null
union all
select 'project_members', m.k, (array['member', 'publisher', 'admin'])[max(m.r)]
from (
    select p.id || '|' || u.uid as k, 3 as r
    from legacy.mx_projects p, importer.user_ids(p.admins) u (uid) where p.id is not null
    union all
    select p.id || '|' || u.uid, 2
    from legacy.mx_projects p, importer.user_ids(p.publishers) u (uid) where p.id is not null
    union all
    select p.id || '|' || u.uid, 1
    from legacy.mx_projects p, importer.user_ids(p.members) u (uid) where p.id is not null
) m group by m.k
union all
select distinct 'project_contacts', p.id || '|' || u.uid, ''
from legacy.mx_projects p, importer.user_ids(p.contacts) u (uid) where p.id is not null
union all
select distinct 'project_external_views', p.id || '|' || (e #>> '{}'), ''
from legacy.mx_projects p,
    jsonb_array_elements(case when jsonb_typeof(p.views_external) = 'array'
        then p.views_external else '[]'::jsonb end) e
where p.id is not null and jsonb_typeof(e) = 'string'
union all
select 'themes', t.id,
    concat_ws('|', md5(t.colors::text), coalesce(t.dark, false), coalesce(t.tree, false),
        coalesce(t.water, false), md5(importer.obj(t.label)::text),
        md5(importer.obj(t.description)::text), importer.ts(t.date_modified))
from legacy.mx_themes t where t.id is not null
union all
select 'themes.refs', t.id,
    concat_ws('|', coalesce(t.id_project, ''), coalesce(t.creator::text, ''),
        coalesce(t.last_editor::text, ''))
from legacy.mx_themes t where t.id is not null
union all
select 'sources', s.id, s.type
from (
    select distinct on (id) id, type from legacy.mx_sources
    where id is not null and pid is not null
      and type in ('vector', 'external', 'join', 'tabular')
    order by id, pid desc
) s
union all
select 'source_versions', s.pid::text,
    concat_ws('|', s.id, coalesce(s.type, ''), importer.source_rest(s.data),
        coalesce(s.validated, false), coalesce(s.global, false),
        importer.strings(s.services), importer.ts(s.date_modified))
from legacy.mx_sources s where s.pid is not null and s.id is not null
union all
select 'source_versions.refs', s.pid::text,
    concat_ws('|', coalesce(s.project, ''), coalesce(s.editor::text, ''))
from legacy.mx_sources s
where s.pid is not null and s.id is not null
  and (s.project is not null or s.editor is not null)
union all
select 'source_grants', g.k, ''
from (
    select s.pid || '|r|' || x as k from legacy.mx_sources s, importer.access_groups(s.readers) x
    union
    select s.pid || '|ru|' || x from legacy.mx_sources s, importer.user_ids(s.readers) x
    union
    select s.pid || '|e|' || x from legacy.mx_sources s, importer.access_groups(s.editors) x
    union
    select s.pid || '|eu|' || x from legacy.mx_sources s, importer.user_ids(s.editors) x
) g where g.k is not null
union all
select 'views', v.id, v.type
from (
    select distinct on (id) id, type from legacy.mx_views
    where id is not null and pid is not null and type in ('vt', 'rt', 'sm', 'cc')
    order by id, pid desc
) v
union all
select 'view_versions', v.pid::text,
    concat_ws('|', v.id, coalesce(v.type, ''), importer.view_rest(v.data),
        importer.ts(v.date_modified))
from legacy.mx_views v where v.pid is not null and v.id is not null
union all
select 'view_versions.refs', v.pid::text,
    concat_ws('|', coalesce(v.project, ''), coalesce(v.editor::text, ''))
from legacy.mx_views v
where v.pid is not null and v.id is not null
  and (v.project is not null or v.editor is not null)
union all
select 'view_grants', g.k, ''
from (
    select v.pid || '|r|' || x as k from legacy.mx_views v, importer.access_groups(v.readers) x
    union
    select v.pid || '|ru|' || x from legacy.mx_views v, importer.user_ids(v.readers) x
    union
    select v.pid || '|e|' || x from legacy.mx_views v, importer.access_groups(v.editors) x
    union
    select v.pid || '|eu|' || x from legacy.mx_views v, importer.user_ids(v.editors) x
) g where g.k is not null
union all
select 'translations', t.id || '|' || l.language, md5(l.value)
from legacy.mx_dict_translate t
cross join lateral (values ('en', t.en), ('fr', t.fr), ('es', t.es), ('ru', t.ru),
    ('zh', t.zh), ('de', t.de), ('bn', t.bn), ('fa', t.fa), ('ps', t.ps), ('ar', t.ar))
    as l (language, value)
where t.id is not null and l.value is not null
union all
select 'countries', c.gid::text,
    concat_ws('|', md5(st_asewkb(c.geom)), c.iso3code, c.adm0_name, c.status, c.disp_area,
        c.m49_region_code, c.m49_subregion_code, c.m49_intermediate_region_code)
from legacy.mx_countries c where c.gid is not null
union all
select 'gemet_terms', g.id::text,
    md5(concat_ws('|', g.concept, g.concept_id, g.language, g.label, g.definition))
from legacy.mx_gemet g where g.id is not null
union all
select 'config', c.key, md5(c.data::text)
from legacy.mx_config c where c.key is not null and c.data is not null
union all
select 'layers', t.tablename, ''
from legacy.pg_tables t
where t.schemaname = 'public'
  and t.tablename in (select s.id from legacy.mx_sources s where s.id is not null);

create view importer.actual as
select 'users' as chk, u.id::text as k,
    concat_ws('|', lower(u.email::text), u.is_validated, u.is_hidden,
        importer.ts(u.validated_at), importer.ts(u.hidden_at),
        importer.ts(u.last_visit_at)) as v
from public.users u
union all
select 'projects', p.id,
    concat_ws('|', coalesce(p.alias, ''), p.is_public, p.is_active, p.allow_join,
        p.map_boundary_type, md5(p.title::text), md5(p.description::text),
        coalesce(p.featured_rank::text, ''), p.is_legacy, coalesce(p.theme_ref, ''),
        importer.ts(p.created_at), importer.ts(p.modified_at))
from public.projects p
union all
select 'projects.creator', p.id, p.creator_id::text
from public.projects p where p.creator_id is not null
union all
select 'project_members', m.project_id || '|' || m.user_id, m.role::text
from public.project_members m
union all
select 'project_contacts', c.project_id || '|' || c.user_id, ''
from public.project_contacts c
union all
select 'project_external_views', e.project_id || '|' || e.view_id, ''
from public.project_external_views e
union all
select 'themes', t.id,
    concat_ws('|', md5(t.colors::text), t.is_dark, t.has_tree, t.has_water,
        md5(t.label::text), md5(t.description::text), importer.ts(t.modified_at))
from public.themes t
union all
select 'themes.refs', t.id,
    concat_ws('|', coalesce(t.project_id, ''), coalesce(t.creator_id::text, ''),
        coalesce(t.last_editor_id::text, ''))
from public.themes t
union all
select 'sources', s.id, s.type from public.sources s
union all
select 'source_versions', v.id::text,
    concat_ws('|', v.source_id, v.type, importer.source_rest(v.data), v.is_validated,
        v.is_global, array_to_string(v.services, ','), importer.ts(v.modified_at))
from public.source_versions v
union all
select 'source_versions.refs', v.id::text,
    concat_ws('|', coalesce(v.project_id, ''), coalesce(v.editor_id::text, ''))
from public.source_versions v
where v.project_id is not null or v.editor_id is not null
union all
select 'source_grants', g.k, ''
from (
    select v.id || '|r|' || x as k from public.source_versions v, unnest(v.readers) x
    union all
    select r.version_id || '|ru|' || r.user_id from public.source_version_readers r
    union all
    select v.id || '|e|' || x from public.source_versions v, unnest(v.editor_groups) x
    union all
    select e.version_id || '|eu|' || e.user_id from public.source_version_editors e
) g
union all
select 'views', v.id, v.type from public.views v
union all
select 'view_versions', v.id::text,
    concat_ws('|', v.view_id, v.type, importer.view_rest(v.data), importer.ts(v.modified_at))
from public.view_versions v
union all
select 'view_versions.refs', v.id::text,
    concat_ws('|', coalesce(v.project_id, ''), coalesce(v.editor_id::text, ''))
from public.view_versions v
where v.project_id is not null or v.editor_id is not null
union all
select 'view_grants', g.k, ''
from (
    select v.id || '|r|' || x as k from public.view_versions v, unnest(v.readers) x
    union all
    select r.version_id || '|ru|' || r.user_id from public.view_version_readers r
    union all
    select v.id || '|e|' || x from public.view_versions v, unnest(v.editor_groups) x
    union all
    select e.version_id || '|eu|' || e.user_id from public.view_version_editors e
) g
union all
select 'translations', t.id || '|' || t.language, md5(t.value) from public.translations t
union all
select 'countries', c.gid::text,
    concat_ws('|', md5(st_asewkb(c.geom)), c.iso3, c.name, c.status, c.disp_area,
        c.m49_region_code, c.m49_subregion_code, c.m49_intermediate_region_code)
from public.countries c
union all
select 'gemet_terms', g.id::text,
    md5(concat_ws('|', g.concept, g.concept_id, g.language, g.label, g.definition))
from public.gemet_terms g
union all
select 'config', c.key, md5(c.data::text) from public.config c
union all
select 'layers', t.tablename::text, '' from pg_catalog.pg_tables t where t.schemaname = 'layers';
