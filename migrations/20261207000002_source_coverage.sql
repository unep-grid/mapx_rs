-- SPDX-License-Identifier: GPL-3.0-or-later
-- Where the features of a source are, for the thumbnail of the source
-- picker (legacy: the preview of the source browser): a grid over the box of
-- the layer, each cell with the number of features whose box is centred in
-- it. `{extent: [west, south, east, north], cols, rows, cells: [[col, row,
-- count], ...], sampled}`, in WGS 84 (the boxes are read in the layer's
-- reference system, their frame and centres transformed); row 0 is the
-- north. A column without reference system takes that of its first
-- geometry, else is read as degrees. Null: no layer, no geometry column, no
-- feature, a reference system that does not transform, or coordinates
-- that are not degrees.
--
-- The grid has `cells` cells on the longer side of the box. The cost is
-- bounded: at most `sample_rows` rows are read (one more, to know there are
-- more), and a layer larger than that (by its size on disk: statistics may
-- be missing or old) is read by a sample of its pages; `sampled` says the
-- counts are of a part. The API
-- calls it with bound parameters; identifiers are quoted here (`%I`).
create function mapx_source_coverage(source_id text, cells integer, sample_rows integer default 20000)
returns jsonb
language plpgsql stable
as $$
declare
    layer regclass;
    geom_col text;
    geom_srid integer;
    estimate double precision;
    sample text := '';
    found jsonb;
begin
    if source_id !~ '^[a-z0-9_]{1,63}$' then
        raise exception 'mapx_source_coverage: not a source id: %', source_id;
    end if;
    if cells not between 1 and 64 or sample_rows < 1 then
        raise exception 'mapx_source_coverage: bad size';
    end if;
    layer := to_regclass(format('layers.%I', source_id));
    if layer is null then
        return null;
    end if;
    select g.f_geometry_column, g.srid into geom_col, geom_srid
    from geometry_columns g
    where g.f_table_schema = 'layers' and g.f_table_name = source_id
    order by g.f_geometry_column
    limit 1;
    if geom_col is null then
        return null;
    end if;
    -- Rows by the pages on disk: the density of the last analyze, else a guess.
    select (pg_relation_size(layer) / current_setting('block_size')::bigint)
           * case when c.reltuples > 0 and c.relpages > 0 then c.reltuples / c.relpages
                  else 150 end
    into estimate
    from pg_class c
    where c.oid = layer;
    if geom_srid = 0 then
        execute format('select ST_SRID(t.%1$I) from layers.%2$I t where t.%1$I is not null limit 1',
                       geom_col, source_id)
        into geom_srid;
    end if;
    if estimate > sample_rows then
        sample := format(' tablesample system (%s)',
                         greatest(0.000001, round((100.0 * sample_rows / estimate)::numeric, 6)));
    end if;
    begin
        execute format($q$
            with read as materialized (
                select Box2D(t.%1$I) as box from layers.%2$I t%3$s limit $4 + 1
            ),
            centres as materialized (
                select ST_Transform(ST_SetSRID(ST_MakePoint(
                           (ST_XMin(r.box) + ST_XMax(r.box)) / 2,
                           (ST_YMin(r.box) + ST_YMax(r.box)) / 2), $2), 4326) as at
                from read r
                where r.box is not null
            ),
            frame as (
                -- The box of the layer, its sides followed (a pole inside a
                -- projected square is not at a corner), and every centre.
                select ST_XMin(e.box) as x0, ST_YMin(e.box) as y0,
                       ST_XMax(e.box) as x1, ST_YMax(e.box) as y1
                from (select ST_Extent(ST_Collect(
                                 (select ST_Collect(c.at) from centres c),
                                 ST_Transform(ST_Segmentize(
                                     ST_MakeEnvelope(n.x0, n.y0, n.x1, n.y1, $2),
                                     greatest(n.x1 - n.x0, n.y1 - n.y0, 1e-9) / 16), 4326)))
                               as box
                      from (select min(ST_XMin(box)) as x0, min(ST_YMin(box)) as y0,
                                   max(ST_XMax(box)) as x1, max(ST_YMax(box)) as y1
                            from read where box is not null) n
                      where n.x0 is not null) e
            ),
            grid as (
                select f.*,
                       case when f.x1 = f.x0 and f.y1 = f.y0 then 1
                            when f.x1 - f.x0 >= f.y1 - f.y0 then $1
                            else greatest(1, ceil($1 * (f.x1 - f.x0) / (f.y1 - f.y0))::int)
                       end as cols,
                       case when f.x1 = f.x0 and f.y1 = f.y0 then 1
                            when f.y1 - f.y0 > f.x1 - f.x0 then $1
                            else greatest(1, ceil($1 * (f.y1 - f.y0) / (f.x1 - f.x0))::int)
                       end as rows
                from frame f
            ),
            counted as (
                select greatest(0, least(g.cols - 1, coalesce(
                           floor((c.x - g.x0) / nullif(g.x1 - g.x0, 0) * g.cols), 0)))::int as col,
                       greatest(0, least(g.rows - 1, coalesce(
                           floor((g.y1 - c.y) / nullif(g.y1 - g.y0, 0) * g.rows), 0)))::int as row,
                       count(*) as n
                from (select ST_X(at) as x, ST_Y(at) as y from centres) c cross join grid g
                group by 1, 2
            )
            select jsonb_build_object(
                'extent', jsonb_build_array(g.x0, g.y0, g.x1, g.y1),
                'cols', g.cols,
                'rows', g.rows,
                'cells', (select jsonb_agg(jsonb_build_array(k.col, k.row, k.n)
                                           order by k.row, k.col) from counted k),
                'sampled', $3 or (select count(*) from read) > $4)
            from grid g
            -- Degrees: a column without reference system may hold anything.
            where g.x0 >= -180 and g.x1 <= 180 and g.y0 >= -90 and g.y1 <= 90
        $q$, geom_col, source_id, sample)
        into found
        using cells, case when coalesce(geom_srid, 0) = 0 then 4326 else geom_srid end,
              sample <> '', sample_rows;
    exception when internal_error then
        -- A reference system that does not transform (PostGIS says it so):
        -- nothing to draw. Any other failure is one.
        return null;
    end;
    return found;
end;
$$;
