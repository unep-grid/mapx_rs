-- SPDX-License-Identifier: GPL-3.0-or-later
-- The source search (the one source picker; legacy source browser): what
-- describes a source without reading its layer, how many views use it, and
-- the sources a caller may pick that a text matches.

-- The current sources with what tells them apart. Sizes are the planner's
-- estimates (`pg_class.reltuples`; null before a first analyze) and the
-- geometry is the declared kind of the column (`unknown`: none declared):
-- nothing scans a layer. A source of rows (vector, tabular, join) without
-- its table in `layers` is left out.
create view sources_described as
select
    s.id as version_id,
    s.source_id,
    s.project_id,
    s.type,
    s.editor_id,
    s.modified_at,
    s.readers,
    s.editor_groups,
    case when jsonb_typeof(s.data #> '{meta,text,title}') = 'object'
         then s.data #> '{meta,text,title}' else '{}'::jsonb end as titles,
    -- the keywords that are texts
    coalesce((
        select jsonb_agg(k.value)
        from jsonb_array_elements(
            case when jsonb_typeof(s.data #> '{meta,text,keywords,keys}') = 'array'
                 then s.data #> '{meta,text,keywords,keys}' else '[]'::jsonb end
        ) k
        where jsonb_typeof(k.value) = 'string'
    ), '[]'::jsonb) as tags,
    case when s.type in ('pmtiles', 'cog') and jsonb_typeof(s.data #> '{file,size}') = 'number'
         then (s.data #>> '{file,size}')::numeric::bigint end as bytes,
    p.rows,
    p.fields,
    coalesce(p.geometry, '{}'::text []) as geometry
from sources_current s
left join lateral (
    select
        c.oid,
        case when c.reltuples >= 0 then c.reltuples::bigint end as rows,
        (
            select count(*)
            from pg_attribute a
            join pg_type t on t.oid = a.atttypid
            where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
              and a.attname <> 'gid' and a.attname !~ '^_mx' and t.typname <> 'geometry'
        ) as fields,
        (
            select array[case when g.kind like '%point%' then 'point'
                              when g.kind like '%line%' then 'line'
                              when g.kind like '%polygon%' then 'polygon'
                              else 'unknown' end]
            from (
                select lower(postgis_typmod_type(a.atttypmod)) as kind
                from pg_attribute a
                join pg_type t on t.oid = a.atttypid
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                  and t.typname = 'geometry'
                order by a.attname
                limit 1
            ) g
        ) as geometry
    from pg_class c
    where s.type in ('vector', 'tabular', 'join')
      and c.oid = to_regclass(format('layers.%I', s.source_id))
) p on true
where s.type not in ('vector', 'tabular', 'join') or p.oid is not null;

-- How many current views of a project use a source: as the layer of a
-- vector view or its mask, the metadata of another, or a hosted file. Every
-- view counts, whoever reads it: for the members of the project.
create view source_uses as
select v.project_id, r.source_id, count(*) as views
from views_current v
cross join lateral (
    select distinct x.source_id
    from unnest(array[v.data #>> '{source,layerInfo,name}',
                      v.data #>> '{source,layerInfo,maskName}',
                      v.data #>> '{source,metadataId}',
                      v.data #>> '{source,id}']) x(source_id)
    where x.source_id is not null
) r
where v.project_id is not null
group by v.project_id, r.source_id;

-- The sources of a project a caller may pick, whose id, a title or a tag
-- holds `wanted_text` (lower case; empty: any), `excluded` ids left out.
-- `for_edit`: those the caller edits (tables only: theirs, by a group of
-- their role, by id; `is_admin`: all); otherwise those the caller reads
-- (theirs, by a group, by id; legacy `getSourcesListByRoles`). `title`: in
-- `wanted_lang`, else English, else the id.
create function mapx_sources_matched(
    wanted_project text,
    caller bigint,
    read_groups text [],
    edit_groups text [],
    is_admin boolean,
    for_edit boolean,
    excluded text [],
    wanted_text text,
    wanted_lang text
)
returns table (
    source_id text,
    type text,
    editor_id bigint,
    modified_at timestamptz,
    titles jsonb,
    title text,
    tags jsonb,
    bytes bigint,
    rows bigint,
    fields bigint,
    geometry text [],
    can_edit boolean
)
language sql
stable
as $$
    select a.source_id, a.type, a.editor_id, a.modified_at, a.titles, a.title, a.tags,
           a.bytes, a.rows, a.fields, a.geometry, a.can_edit
    from (
        select d.*,
               coalesce(nullif(d.titles ->> wanted_lang, ''), nullif(d.titles ->> 'en', ''),
                        d.source_id) as title,
               d.type in ('vector', 'tabular')
                 and (is_admin or coalesce(d.editor_id = caller, false)
                      or d.editor_groups::text[] && edit_groups
                      or exists (select 1 from source_version_editors e
                                 where e.version_id = d.version_id and e.user_id = caller))
                 as can_edit,
               (coalesce(d.editor_id = caller, false) or d.readers::text[] && read_groups
                or d.editor_groups::text[] && read_groups
                or exists (select 1 from source_version_readers r
                           where r.version_id = d.version_id and r.user_id = caller)
                or exists (select 1 from source_version_editors e
                           where e.version_id = d.version_id and e.user_id = caller))
                 as can_read
        from sources_described d
        where d.project_id = wanted_project
    ) a
    where case when for_edit then a.can_edit else a.can_read end
      and not (a.source_id = any(excluded))
      and (wanted_text = '' or strpos(lower(a.source_id), wanted_text) > 0
           or exists (select 1 from jsonb_each_text(a.titles) t
                      where strpos(lower(t.value), wanted_text) > 0)
           or exists (select 1 from jsonb_array_elements_text(a.tags) k
                      where strpos(lower(k.value), wanted_text) > 0));
$$;
