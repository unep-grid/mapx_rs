-- SPDX-License-Identifier: GPL-3.0-or-later
-- Development accounts and projects (README "Dev accounts", docs/auth.md
-- "Roles"). Stack only: `npm run stack:seed` runs it in the db container;
-- never on production. Idempotent; it touches only @mapx.test addresses and
-- the MX-DEV-* projects (private, public, open). Sign in with any of the addresses; the code arrives
-- in Mailpit (http://mail.mapx.rs). Plain SQL: psql runs it as one
-- transaction that stops at the first error (package.json), and the API
-- tests run it as is (crates/api/tests/roles.rs).

-- Reruns create nothing new: no "already exists" notices.
set client_min_messages = warning;

-- Fixed ids: the stack names its root by id (MAPX_ROOT_IDS=[910001] in
-- docker/compose.yml: admin@). 9100xx: clear of legacy ids and of the
-- fixture's test profiles (900001-900005, *@fixture.mapx.test). A dev account
-- created earlier under another id is replaced, with its sessions and
-- memberships. An id held by another address is never renamed: the seed
-- stops instead.
delete from users u
using (values
    ('admin@mapx.test', 910001),
    ('publisher@mapx.test', 910002),
    ('member@mapx.test', 910003),
    ('visitor@mapx.test', 910004),
    ('e2e-admin@mapx.test', 910005),
    ('e2e-editor@mapx.test', 910006),
    ('e2e-table-a@mapx.test', 910007),
    ('e2e-table-b@mapx.test', 910008),
    ('e2e-hosted@mapx.test', 910009),
    ('e2e-raster@mapx.test', 910010)
) as d (email, id)
where u.email = d.email and u.id <> d.id;

insert into users (id, email, is_validated, validated_at) values
    (910001, 'admin@mapx.test', true, now()),
    (910002, 'publisher@mapx.test', true, now()),
    (910003, 'member@mapx.test', true, now()),
    (910004, 'visitor@mapx.test', true, now()),
    (910005, 'e2e-admin@mapx.test', true, now()),
    (910006, 'e2e-editor@mapx.test', true, now()),
    (910007, 'e2e-table-a@mapx.test', true, now()),
    (910008, 'e2e-table-b@mapx.test', true, now()),
    (910009, 'e2e-hosted@mapx.test', true, now()),
    (910010, 'e2e-raster@mapx.test', true, now())
on conflict (id) do nothing;

do $$
begin
    if exists (
        select 1
        from users u
        join (values
            (910001, 'admin@mapx.test'),
            (910002, 'publisher@mapx.test'),
            (910003, 'member@mapx.test'),
            (910004, 'visitor@mapx.test'),
            (910005, 'e2e-admin@mapx.test'),
            (910006, 'e2e-editor@mapx.test'),
            (910007, 'e2e-table-a@mapx.test'),
            (910008, 'e2e-table-b@mapx.test'),
            (910009, 'e2e-hosted@mapx.test'),
            (910010, 'e2e-raster@mapx.test')
        ) as d (id, email) on u.id = d.id
        where u.email::text <> d.email
    ) then
        raise exception 'dev seed: an id in 910001-910010 belongs to another address';
    end if;
end
$$;

insert into projects (id, title, description, is_public, map_boundary_type) values
    ('MX-DEV-PRIVATE', '{"en": "Dev private project", "fr": "Projet privé de dev"}',
        '{"en": "Members only: the dev accounts with their roles."}', false, 'un'),
    ('MX-DEV-PUBLIC', '{"en": "Dev public project", "fr": "Projet public de dev"}',
        '{"en": "Public: anyone is a guest; the dev accounts keep their roles."}', true, 'un'),
    -- A second public project: the e2e tests switch between the two.
    ('MX-DEV-OPEN', '{"en": "Dev open project", "fr": "Projet ouvert de dev"}',
        '{"en": "Public, without members."}', true, 'un'),
    -- Edited by the e2e settings spec, as its admin e2e-admin@.
    ('MX-DEV-SETTINGS', '{"en": "Dev settings project"}',
        '{"en": "The e2e specs edit its settings."}', false, 'un'),
    -- Its view is edited by the e2e view editor spec, as its publisher e2e-editor@.
    ('MX-DEV-EDIT', '{"en": "Dev edit project"}',
        '{"en": "The e2e specs edit its view."}', false, 'un')
on conflict (id) do update
    set title = excluded.title, description = excluded.description, is_public = excluded.is_public;

-- MX-DEV-ARCHIVED: an archived project with one view, deleted by the e2e
-- specs (docs/projects.md, "Deletion") and back at every seed.
insert into projects (id, title, description, is_public, is_legacy, map_boundary_type) values
    ('MX-DEV-ARCHIVED', '{"en": "Dev archived project"}',
        '{"en": "Archived: root and creators may delete it."}', true, true, 'un')
on conflict (id) do update
    set title = excluded.title, description = excluded.description, is_public = true,
        is_legacy = true, is_active = true;
insert into views (id, type) values ('MX-DEV-V-ARCHIVED', 'vt') on conflict (id) do nothing;
delete from view_versions where view_id = 'MX-DEV-V-ARCHIVED';
insert into view_versions (view_id, type, project_id, readers, data)
values ('MX-DEV-V-ARCHIVED', 'vt', 'MX-DEV-ARCHIVED', '{public}',
    '{"title": {"en": "Dev archived view"}}');

-- MX-DEV-OPEN opens on Spain, Spain highlighted, WMO boundaries: the e2e
-- specs check that a project's map settings apply when it opens.
update projects set
    map_position = '{"z": 5, "lat": 40.2, "lng": -3.7, "pitch": 0, "bearing": 0, "fitToBounds": false, "useMaxBounds": false}',
    map_projection = '{"name": "mercator", "disableGlobe": false}',
    map_boundary_type = 'wmo',
    countries = '{ESP}'
where id = 'MX-DEV-OPEN';

-- Roles per project. admin@ is root (admin everywhere) without a membership;
-- visitor@ has none (a guest of the public project only).
-- Only the dev accounts' rows: other members of the dev projects stay.
delete from project_members
where project_id in ('MX-DEV-PRIVATE', 'MX-DEV-PUBLIC')
    and user_id in (
        select id from users
        where email in ('admin@mapx.test', 'publisher@mapx.test', 'member@mapx.test', 'visitor@mapx.test')
    );
insert into project_members (project_id, user_id, role)
select p.id, u.id, r.role::project_role
from (values
    ('publisher@mapx.test', 'publisher'),
    ('member@mapx.test', 'member')
) as r (email, role)
join users u on u.email = r.email
cross join (values ('MX-DEV-PRIVATE'), ('MX-DEV-PUBLIC')) as p (id);

-- Projects the e2e specs created (named "e2e …"): gone at every seed.
delete from projects where title ->> 'en' like 'e2e %' and creator_id = 910005;

-- MX-DEV-SETTINGS: e2e-admin@ alone (the e2e specs add and remove others).
delete from project_contacts where project_id = 'MX-DEV-SETTINGS';
delete from project_members where project_id = 'MX-DEV-SETTINGS' and user_id <> 910005;
insert into project_members (project_id, user_id, role) values ('MX-DEV-SETTINGS', 910005, 'admin')
on conflict (project_id, user_id) do update set role = excluded.role;

-- Views of the dev projects, one per reader group: the list differs by role
-- (docs/views.md). Rewritten on every run.
insert into views (id, type) values
    ('MX-DEV-V-PUBLIC', 'vt'),
    ('MX-DEV-V-MEMBERS', 'vt'),
    ('MX-DEV-V-PUBLISHERS', 'vt'),
    ('MX-DEV-V-OPEN', 'vt')
on conflict (id) do nothing;
delete from view_versions
where view_id in ('MX-DEV-V-PUBLIC', 'MX-DEV-V-MEMBERS', 'MX-DEV-V-PUBLISHERS', 'MX-DEV-V-OPEN');
insert into view_versions (view_id, type, project_id, modified_at, readers, data)
select v.id, 'vt', v.project, now(), v.readers::text[], jsonb_build_object(
    'title', jsonb_build_object('en', v.title),
    'abstract', jsonb_build_object('en', v.abstract),
    'collections', jsonb_build_array('Dev'),
    'geometry', jsonb_build_object('extent', v.extent))
from (values
    ('MX-DEV-V-PUBLIC', 'MX-DEV-PUBLIC', '{public}', 'Dev public view', 'Readable by anyone.',
        '{"lng1": 5.9, "lat1": 45.8, "lng2": 10.5, "lat2": 47.8}'::jsonb),
    ('MX-DEV-V-MEMBERS', 'MX-DEV-PUBLIC', '{members}', 'Dev members view', 'Readable by members and up.',
        '{"lng1": -5.1, "lat1": 41.3, "lng2": 9.6, "lat2": 51.1}'::jsonb),
    ('MX-DEV-V-PUBLISHERS', 'MX-DEV-PUBLIC', '{publishers}', 'Dev publishers view', 'Readable by publishers and admins.',
        '{"lng1": 6.6, "lat1": 36.6, "lng2": 18.5, "lat2": 47.1}'::jsonb),
    ('MX-DEV-V-OPEN', 'MX-DEV-OPEN', '{public}', 'Dev open view', 'The view of the open project.',
        '{"lng1": -9.5, "lat1": 36.0, "lng2": 3.3, "lat2": 43.8}'::jsonb)
) as v (id, project, readers, title, abstract, extent);

-- A vector source drawn by MX-DEV-V-PUBLIC (docs/views.md, "Tiles"): three
-- places in Switzerland, two kinds, styled by category. Rewritten on every run.
create table if not exists layers.mx_dev_places (
    gid serial primary key, name text, kind text, geom geometry(Point, 4326)
);
truncate layers.mx_dev_places restart identity;
insert into layers.mx_dev_places (name, kind, geom) values
    ('Geneva', 'city', ST_SetSRID(ST_MakePoint(6.14, 46.20), 4326)),
    ('Bern', 'city', ST_SetSRID(ST_MakePoint(7.45, 46.95), 4326)),
    ('Aletsch', 'glacier', ST_SetSRID(ST_MakePoint(8.02, 46.50), 4326));
insert into sources (id, type) values ('mx_dev_places', 'vector') on conflict (id) do nothing;
delete from source_versions where source_id = 'mx_dev_places';
insert into source_versions (source_id, type, project_id, readers, data)
values ('mx_dev_places', 'vector', 'MX-DEV-PUBLIC', '{public}',
    -- Complete for the metadata check (docs/views.md, "Badges"); the raster
    -- view below has no source metadata: its badge says so.
    '{"meta": {
        "text": {"title": {"en": "Dev places"}, "abstract": {"en": "Three places of Switzerland."},
                 "keywords": {"keys": ["places"], "keys_m49": ["m49_che"]},
                 "attributes": {"kind": {"en": "Kind of place"}}},
        "contact": {"contacts": [{"email": "data@mapx.test"}]},
        "temporal": {"issuance": {"periodicity": "irregular", "released_at": "2024-01-01", "modified_at": "2024-06-01"}},
        "origin": {"source": {"urls": [{"url": "https://mapx.test/places"}]}},
        "license": {"licenses": [{"name": "CC-BY 4.0", "text": "Attribution"}]}}}');
update view_versions set data = data || '{
    "source": {"layerInfo": {"name": "mx_dev_places"}},
    "attribute": {"name": "kind", "type": "string", "names": ["kind", "name"]},
    "geometry": {"type": "point", "extent": {"lng1": 5.9, "lat1": 45.8, "lng2": 10.5, "lat2": 47.8}},
    "style": {"rules": [
        {"value": "city", "color": "#e31a1c", "opacity": 0.9, "size": 14, "sprite": "none", "label_en": "City"},
        {"value": "glacier", "color": "#1f78b4", "opacity": 0.9, "size": 14, "sprite": "none", "label_en": "Glacier"}
    ]}
}'::jsonb
where view_id = 'MX-DEV-V-PUBLIC';

-- A raster view of MX-DEV-OPEN (docs/views.md, "Raster views"): tiles and
-- legend from a host the e2e specs answer themselves (tiles.mapx.test).
insert into views (id, type) values ('MX-DEV-V-RASTER', 'rt') on conflict (id) do nothing;
delete from view_versions where view_id = 'MX-DEV-V-RASTER';
insert into view_versions (view_id, type, project_id, readers, data)
values ('MX-DEV-V-RASTER', 'rt', 'MX-DEV-OPEN', '{public}', '{
    "title": {"en": "Dev raster view"},
    "collections": ["Dev"],
    "source": {"type": "raster", "tileSize": 256,
               "tiles": ["https://tiles.mapx.test/{z}/{x}/{y}.png"],
               "legend": "https://tiles.mapx.test/legend.png",
               "legendTitles": {"en": "Dev raster legend"}}
}');


-- Sources and views uploaded into the dev projects by the dev accounts (e2e
-- specs, manual tests): gone at each seed, with their layers and upload rows.
-- Nothing of an imported project, nor of another account, is touched.
create temporary table dev_uploads on commit drop as
select u.id, u.source_id, u.view_id
from uploads u join users d on d.id = u.user_id
where u.project_id in ('MX-DEV-PRIVATE', 'MX-DEV-PUBLIC', 'MX-DEV-OPEN')
  and (d.email in ('admin@mapx.test', 'publisher@mapx.test', 'member@mapx.test', 'visitor@mapx.test')
       or d.email::text like 'e2e-%@mapx.test');
select mapx_drop_layer(source_id) from dev_uploads where source_id is not null;
delete from views where id in (select view_id from dev_uploads where view_id is not null);
delete from sources where id in (select source_id from dev_uploads where source_id is not null);
delete from uploads where id in (select id from dev_uploads);

select u.email, coalesce(string_agg(m.project_id || ':' || m.role, ', ' order by m.project_id), '-') as roles
from users u
left join project_members m on m.user_id = u.id
where u.email::text like '%@mapx.test' and u.email::text not like 'e2e-%' and u.email::text not like 'shot-%'
group by u.email
order by u.email;

-- MX-DEV-PUBLIC: e2e-hosted@ and e2e-raster@ publish there (the e2e PMTiles and
-- hosted raster views specs, each its own account: login codes are limited per address).
insert into project_members (project_id, user_id, role) values
    ('MX-DEV-PUBLIC', 910009, 'publisher'),
    ('MX-DEV-PUBLIC', 910010, 'publisher')
on conflict (project_id, user_id) do update set role = excluded.role;

-- MX-DEV-EDIT: e2e-editor@ publishes there and edits MX-DEV-V-EDIT (the e2e
-- view editor spec); the view is back to one version at every seed.
delete from project_members where project_id = 'MX-DEV-EDIT';
insert into project_members (project_id, user_id, role) values
    ('MX-DEV-EDIT', 910006, 'publisher'),
    ('MX-DEV-EDIT', 910007, 'publisher'),
    ('MX-DEV-EDIT', 910008, 'publisher');
insert into views (id, type) values ('MX-DEV-V-EDIT', 'vt') on conflict (id) do nothing;
delete from view_versions where view_id = 'MX-DEV-V-EDIT';
insert into view_versions (view_id, type, project_id, editor_id, modified_at, readers, editor_groups, data)
values ('MX-DEV-V-EDIT', 'vt', 'MX-DEV-EDIT', 910006, now(), '{self,members}', '{self}',
    '{"title": {"en": "Dev edit view"}, "abstract": {"en": "Edited by the e2e specs."},
      "collections": ["Dev"], "projects": [], "style": {"custom": {"keep": true}},
      "source": {"type": "vector", "layerInfo": {"name": "mx_dev_edit_lakes", "maskName": null}},
      "attribute": {"name": "depth", "type": "number", "names": ["depth"]},
      "geometry": {"type": "polygon"}}');

-- Two layers e2e-editor@ may pick for MX-DEV-V-EDIT (the e2e view editor
-- spec changes its source): lakes (polygons) and rivers (lines).
create table if not exists layers.mx_dev_edit_lakes (
    gid serial primary key, depth numeric, name text, geom geometry(Polygon, 4326)
);
alter table layers.mx_dev_edit_lakes drop column if exists notes_e2e;
truncate layers.mx_dev_edit_lakes restart identity;
insert into layers.mx_dev_edit_lakes (depth, name, geom) values
    (310, 'Leman', ST_GeomFromText('POLYGON((6.1 46.2,6.9 46.4,6.8 46.5,6.1 46.2))', 4326));
create table if not exists layers.mx_dev_edit_rivers (
    gid serial primary key, name text, len integer, geom geometry(LineString, 4326)
);
truncate layers.mx_dev_edit_rivers restart identity;
insert into layers.mx_dev_edit_rivers (name, len, geom) values
    ('Rhone', 807, ST_GeomFromText('LINESTRING(6.1 46.2,4.8 45.7)', 4326)),
    ('Arve', 107, ST_GeomFromText('LINESTRING(6.9 45.9,6.1 46.2)', 4326));
insert into sources (id, type) values ('mx_dev_edit_lakes', 'vector'), ('mx_dev_edit_rivers', 'vector')
on conflict (id) do nothing;
delete from source_versions where source_id in ('mx_dev_edit_lakes', 'mx_dev_edit_rivers');
insert into source_versions (source_id, type, project_id, readers, editor_groups, data) values
    ('mx_dev_edit_lakes', 'vector', 'MX-DEV-EDIT', '{publishers}', '{publishers}',
        '{"meta": {"text": {"title": {"en": "Dev lakes"}}}}'),
    ('mx_dev_edit_rivers', 'vector', 'MX-DEV-EDIT', '{publishers}', '{publishers}',
        '{"meta": {"text": {"title": {"en": "Dev rivers"}}}}');

-- The e2e source editor spec's own layer (it clears and restores geometries):
-- not the lakes, which the view editor spec reads at the same time.
create table if not exists layers.mx_dev_edit_ponds (
    gid serial primary key, depth numeric, name text, geom geometry(Polygon, 4326)
);
-- A column an interrupted e2e run left (source-edit.spec.ts adds and drops it).
alter table layers.mx_dev_edit_ponds drop column if exists notes_e2e;
truncate layers.mx_dev_edit_ponds restart identity;
insert into layers.mx_dev_edit_ponds (depth, name, geom) values
    (310, 'Leman', ST_GeomFromText('POLYGON((6.1 46.2,6.9 46.4,6.8 46.5,6.1 46.2))', 4326));
insert into sources (id, type) values ('mx_dev_edit_ponds', 'vector') on conflict (id) do nothing;
delete from source_versions where source_id = 'mx_dev_edit_ponds';
insert into source_versions (source_id, type, project_id, readers, editor_groups, data) values
    ('mx_dev_edit_ponds', 'vector', 'MX-DEV-EDIT', '{publishers}', '{publishers}',
        '{"meta": {"text": {"title": {"en": "Dev ponds"}}}}');

-- A raster view of MX-DEV-EDIT and an external metadata source for it: the
-- e2e view editor spec tests its tiles (tiles.mapx.test, answered by the
-- spec) and links the metadata. Back to one version at every seed.
insert into sources (id, type) values ('mx_dev_edit_meta', 'external') on conflict (id) do nothing;
delete from source_versions where source_id = 'mx_dev_edit_meta';
insert into source_versions (source_id, type, project_id, readers, data)
values ('mx_dev_edit_meta', 'external', 'MX-DEV-EDIT', '{publishers}',
    '{"meta": {"text": {"title": {"en": "Dev raster metadata"}}}}');
insert into views (id, type) values ('MX-DEV-V-EDIT-RT', 'rt') on conflict (id) do nothing;
delete from view_versions where view_id = 'MX-DEV-V-EDIT-RT';
insert into view_versions (view_id, type, project_id, editor_id, modified_at, readers, editor_groups, data)
values ('MX-DEV-V-EDIT-RT', 'rt', 'MX-DEV-EDIT', 910006, now(), '{self,members}', '{self}', '{
    "title": {"en": "Dev edit raster"},
    "collections": ["Dev"],
    "source": {"type": "raster", "tileSize": 256,
               "tiles": ["https://tiles.mapx.test/{z}/{x}/{y}.png"],
               "legend": "https://tiles.mapx.test/legend.png"}
}');

-- A custom code view of MX-DEV-EDIT: e2e-editor@ (a developer of the stack,
-- MAPX_DEVELOPER_IDS) edits its code in the e2e view editor spec.
insert into views (id, type) values ('MX-DEV-V-EDIT-CC', 'cc') on conflict (id) do nothing;
delete from view_versions where view_id = 'MX-DEV-V-EDIT-CC';
insert into view_versions (view_id, type, project_id, editor_id, modified_at, readers, editor_groups, data)
values ('MX-DEV-V-EDIT-CC', 'cc', 'MX-DEV-EDIT', 910006, now(), '{self,members}', '{self}', '{
    "title": {"en": "Dev edit code"},
    "collections": ["Dev"],
    "methods": "return {\n  onInit: function (o) {},\n  onClose: function (o) {},\n};"
}');

-- Two 4D cube views of MX-DEV-OPEN (docs/views.md, "Zartigl views"), shown to
-- guests: a scalar field with depths, a flow drawn as particles. Layers of the
-- zartigl catalog; their data come from its own hosts.
insert into views (id, type) values ('MX-DEV-V-CUBE', 'vz'), ('MX-DEV-V-CUBE-FLOW', 'vz')
on conflict (id) do nothing;
delete from view_versions where view_id in ('MX-DEV-V-CUBE', 'MX-DEV-V-CUBE-FLOW');
insert into view_versions (view_id, type, project_id, readers, data) values
('MX-DEV-V-CUBE', 'vz', 'MX-DEV-OPEN', '{public}', '{
    "title": {"en": "Dev 4D cube: sea water temperature"},
    "collections": ["Dev"],
    "zartigl": {"layer": "3db0120b-17d2-4789-9952-efcc0953ecc4", "source": "zarr",
                "timeRange": {"trailing": "P1M"}}
}'),
('MX-DEV-V-CUBE-FLOW', 'vz', 'MX-DEV-OPEN', '{public}', '{
    "title": {"en": "Dev 4D cube: ocean currents"},
    "collections": ["Dev"],
    "zartigl": {"layer": "61a81ddd-6c8e-4020-a59f-06ef13a90419", "source": "auto",
                "style": {"renderMode": "raster+particles"}}
}');
