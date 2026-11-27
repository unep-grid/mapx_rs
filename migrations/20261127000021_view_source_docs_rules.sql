-- SPDX-License-Identifier: GPL-3.0-or-later
-- `mapx_view_source_docs` revised (docs/views.md, "Metadata"):
-- - the metadata source (`metadataId`) is read for raster and custom code
--   views only, and only an external (metadata-only) source, as legacy
--   `getViewSourceMetadata.sql`: a view cannot point at any other source to
--   show its metadata;
-- - join parts carry their column prefix (`prefix`, legacy `_prefix`) and
--   their place (`part`), so their attributes show as the joined layer names
--   them, and twice the same source stays two parts.
create or replace function mapx_view_source_docs(view_type text, view_data jsonb)
returns jsonb
language sql
stable
as $$
    with main as (
        select s.source_id, s.type, coalesce(s.data -> 'meta', '{}') as meta, s.data -> 'join' as config
        from sources_current s
        where (view_type = 'vt' and s.source_id = view_data #>> '{source,layerInfo,name}')
           or (view_type in ('rt', 'cc') and s.type = 'external'
               and s.source_id = view_data #>> '{source,metadataId}')
    ),
    parts as (
        select 0::bigint as ord, source_id, meta, null::text as prefix from main
        union all
        select 1, b.source_id, coalesce(b.data -> 'meta', '{}'), main.config #>> '{base,_prefix}'
        from main
        join sources_current b on b.source_id = main.config #>> '{base,id_source}'
        where main.type = 'join'
        union all
        select 1 + e.n, j.source_id, coalesce(j.data -> 'meta', '{}'), e.item ->> '_prefix'
        from main
        cross join lateral jsonb_array_elements(
            case when main.type = 'join' and jsonb_typeof(main.config -> 'joins') = 'array'
                 then main.config -> 'joins' else '[]' end) with ordinality as e(item, n)
        join sources_current j on j.source_id = e.item ->> 'id_source'
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', source_id, 'meta', meta, 'prefix', prefix, 'part', ord)
                              order by ord), '[]')
    from parts
$$;
