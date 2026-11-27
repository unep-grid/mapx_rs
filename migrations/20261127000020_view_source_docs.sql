-- SPDX-License-Identifier: GPL-3.0-or-later
-- The metadata documents of the source of a view, with their source ids,
-- for the metadata window (docs/views.md, "Metadata"), as
-- `mapx_view_source_metas` gathers them: the source of a vector view or the
-- metadata source of the others; for a join, then its base and each joined
-- source. `[{id, meta}]`; a part whose row is missing is left out.
create function mapx_view_source_docs(view_type text, view_data jsonb)
returns jsonb
language sql
stable
as $$
    with main as (
        select s.source_id, s.type, coalesce(s.data -> 'meta', '{}') as meta, s.data -> 'join' as config
        from sources_current s
        where s.source_id = case when view_type = 'vt' then view_data #>> '{source,layerInfo,name}'
                                 else view_data #>> '{source,metadataId}' end
    ),
    parts as (
        select 0::bigint as ord, source_id, meta from main
        union all
        select 1, b.source_id, coalesce(b.data -> 'meta', '{}')
        from main
        join sources_current b on b.source_id = main.config #>> '{base,id_source}'
        where main.type = 'join'
        union all
        select 1 + e.n, j.source_id, coalesce(j.data -> 'meta', '{}')
        from main
        cross join lateral jsonb_array_elements(
            case when main.type = 'join' and jsonb_typeof(main.config -> 'joins') = 'array'
                 then main.config -> 'joins' else '[]' end) with ordinality as e(item, n)
        join sources_current j on j.source_id = e.item ->> 'id_source'
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', source_id, 'meta', meta) order by ord), '[]') from parts
$$;
