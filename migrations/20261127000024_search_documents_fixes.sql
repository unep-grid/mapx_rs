-- SPDX-License-Identifier: GPL-3.0-or-later
-- Search documents (docs/search.md): the title of a view's own project only
-- when that project is public and active (a public view of a private
-- project shared into a public one never names it); years in UTC, whatever
-- the session time zone.
create or replace function mapx_search_documents()
returns setof jsonb
language sql
stable
as $$
    with listed as (
        select v.view_id, v.type, v.project_id, v.data, v.modified_at,
               mapx_view_public_projects(v.view_id, v.project_id, v.data) as projects
        from views_current v
        where 'public' = any (v.readers)
    ),
    built as (
        select l.*,
               coalesce(case
                   when l.type = 'vt' then (select s.data -> 'meta' from sources_current s
                                            where s.source_id = l.data #>> '{source,layerInfo,name}')
                   when l.type in ('rt', 'cc') then (select s.data -> 'meta' from sources_current s
                                                     where s.source_id = l.data #>> '{source,metadataId}'
                                                       and s.type = 'external')
                   else l.data #> '{source,meta}' end, '{}'::jsonb) as meta,
               (select vv.modified_at from view_versions vv where vv.view_id = l.view_id order by vv.id limit 1) as created_at
        from listed l
        where cardinality(l.projects) > 0
    ),
    dated as (
        select b.*,
               mapx_epoch_of_date(b.meta #>> '{temporal,range,start_at}') as start_at,
               mapx_epoch_of_date(b.meta #>> '{temporal,range,end_at}') as end_at,
               mapx_epoch_of_date(b.meta #>> '{temporal,issuance,released_at}') as released_at,
               mapx_epoch_of_date(b.meta #>> '{temporal,issuance,modified_at}') as source_modified_at,
               extract(epoch from b.created_at)::bigint as view_created_at,
               extract(epoch from b.modified_at)::bigint as view_modified_at
        from built b
    ),
    ranged as (
        select d.*,
               least(d.start_at, d.released_at, d.source_modified_at, d.view_created_at, d.view_modified_at) as range_start_at,
               greatest(d.end_at, d.released_at, d.source_modified_at, d.view_created_at, d.view_modified_at) as range_end_at
        from dated d
    ),
    yeared as (
        select r.*,
               extract(year from to_timestamp(r.range_start_at) at time zone 'UTC')::integer as start_year,
               extract(year from to_timestamp(r.range_end_at) at time zone 'UTC')::integer as end_year
        from ranged r
    )
    select jsonb_build_object(
        'view_id', y.view_id,
        'view_type', y.type,
        'project_id', y.project_id,
        'meta_multilingual', jsonb_build_object(
            'view_title', y.data -> 'title',
            'view_abstract', y.data -> 'abstract',
            'source_title', y.meta #> '{text,title}',
            'source_abstract', y.meta #> '{text,abstract}',
            'source_notes', y.meta #> '{text,notes}'),
        'projects_id', to_jsonb(y.projects),
        'projects_title_multilingual',
            (select coalesce(jsonb_agg(p.title order by p.id), '[]') from projects p where p.id = any (y.projects)),
        'projects_description_multilingual',
            (select coalesce(jsonb_agg(p.description order by p.id), '[]') from projects p where p.id = any (y.projects)),
        'project_title_multilingual', (select p.title from projects p where p.id = y.project_id and p.id = any (y.projects)),
        'source_bbox', y.meta #> '{spatial,bbox}',
        'view_extent', y.data #> '{geometry,extent}',
        'source_keywords', mapx_json_list(y.meta #> '{text,keywords,keys}'),
        'source_keywords_m49', mapx_json_list(y.meta #> '{text,keywords,keys_m49}'),
        'source_keywords_gemet', mapx_json_list(y.meta #> '{text,keywords,keys_gemet}'),
        'source_keywords_topic', mapx_json_list(y.meta #> '{text,keywords,keys_topic}'),
        'source_keywords_gemet_multilingual', (
            select coalesce(jsonb_agg(g.labels order by g.concept), '[]')
            from (select t.concept, jsonb_build_object('id', t.concept) || jsonb_object_agg(t.language, t.label) as labels
                  from gemet_terms t
                  where t.concept in (select k::integer from jsonb_array_elements_text(mapx_json_list(y.meta #> '{text,keywords,keys_gemet}')) k
                                      where k ~ '^\d{1,9}$')
                  group by t.concept) g),
        'source_keywords_m49_multilingual', (
            select coalesce(jsonb_agg(m.labels order by m.id), '[]')
            from (select t.id, jsonb_build_object('id', t.id) || jsonb_object_agg(t.language, t.value) as labels
                  from translations t
                  where t.id in (select jsonb_array_elements_text(mapx_json_list(y.meta #> '{text,keywords,keys_m49}')))
                  group by t.id) m),
        'source_data_attribution', y.meta #>> '{text,data_attribution}',
        'source_citation', y.meta #>> '{text,citation}',
        'source_language_codes', coalesce(y.meta #> '{text,language,codes}', '[]'),
        'source_contacts', coalesce(y.meta #> '{contact,contacts}', '[]'),
        'source_licenses', coalesce(y.meta #> '{license,licenses}', '[]'),
        'source_homepage', coalesce(y.meta #> '{origin,homepage}', '{}'),
        'source_urls', coalesce(y.meta #> '{origin,source,urls}', '[]'),
        'source_annex_urls', coalesce(y.meta #> '{annex,references}', '[]'),
        'source_periodicity', y.meta #>> '{temporal,issuance,periodicity}',
        'source_is_timeless', y.meta #> '{temporal,range,is_timeless}',
        'source_start_at', y.start_at,
        'source_end_at', y.end_at,
        'source_released_at', y.released_at,
        'source_modified_at', y.source_modified_at,
        'view_created_at', y.view_created_at,
        'view_modified_at', y.view_modified_at,
        'range_start_at', y.range_start_at,
        'range_end_at', y.range_end_at,
        'range_start_at_year', y.start_year,
        'range_end_at_year', y.end_year,
        'range_years', case when y.start_year is not null and y.end_year - y.start_year between 0 and 500
                            then (select jsonb_agg(n) from generate_series(y.start_year, y.end_year) n) else '[]'::jsonb end)
    from yeared y
    order by y.view_id
$$;
