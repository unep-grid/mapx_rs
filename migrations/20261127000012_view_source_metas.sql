-- SPDX-License-Identifier: GPL-3.0-or-later
-- Metadata documents of the source of a view, as legacy MapX gathered them
-- for its metadata check (`getViewSourceMetadata`, `getSourceMetadata`):
-- the source of a vector view (`source.layerInfo.name`) or the metadata
-- source of the others (`source.metadataId`); for a join source, then its
-- base and each joined source, in order. A part whose row or `meta` is
-- missing is `{}`; no source at all is an empty array.
create or replace function mapx_view_source_metas(view_type text, view_data jsonb)
returns jsonb
language sql
stable
as $$
    with main as (
        select s.type, coalesce(s.data -> 'meta', '{}') as meta, s.data -> 'join' as config
        from sources_current s
        where s.source_id = case when view_type = 'vt' then view_data #>> '{source,layerInfo,name}'
                                 else view_data #>> '{source,metadataId}' end
    ),
    parts as (
        select 0::bigint as ord, meta from main
        union all
        select 1, coalesce(b.data -> 'meta', '{}')
        from main
        left join sources_current b on b.source_id = main.config #>> '{base,id_source}'
        where main.type = 'join'
        union all
        select 1 + e.n, coalesce(j.data -> 'meta', '{}')
        from main
        cross join lateral jsonb_array_elements(
            case when main.type = 'join' and jsonb_typeof(main.config -> 'joins') = 'array'
                 then main.config -> 'joins' else '[]' end) with ordinality as e(item, n)
        left join sources_current j on j.source_id = e.item ->> 'id_source'
    )
    select coalesce(jsonb_agg(meta order by ord), '[]') from parts
$$;
