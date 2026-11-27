-- SPDX-License-Identifier: GPL-3.0-or-later
-- Development accounts and projects (README "Dev accounts", docs/auth.md
-- "Roles"). Stack only: `npm run stack:seed` runs it in the db container;
-- never on production. Idempotent; it touches only @mapx.test addresses and
-- the MX-DEV-* projects (private, public, open). Sign in with any of the addresses; the code arrives
-- in Mailpit (http://mail.mapx.rs). Plain SQL: psql runs it as one
-- transaction that stops at the first error (package.json), and the API
-- tests run it as is (crates/api/tests/roles.rs).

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
    ('visitor@mapx.test', 910004)
) as d (email, id)
where u.email = d.email and u.id <> d.id;

insert into users (id, email, is_validated, validated_at) values
    (910001, 'admin@mapx.test', true, now()),
    (910002, 'publisher@mapx.test', true, now()),
    (910003, 'member@mapx.test', true, now()),
    (910004, 'visitor@mapx.test', true, now())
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
            (910004, 'visitor@mapx.test')
        ) as d (id, email) on u.id = d.id
        where u.email::text <> d.email
    ) then
        raise exception 'dev seed: an id in 910001-910004 belongs to another address';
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
        '{"en": "Public, without members."}', true, 'un')
on conflict (id) do update
    set title = excluded.title, description = excluded.description, is_public = excluded.is_public;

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


select u.email, coalesce(string_agg(m.project_id || ':' || m.role, ', ' order by m.project_id), '-') as roles
from users u
left join project_members m on m.user_id = u.id
where u.email::text like '%@mapx.test' and u.email::text not like 'e2e-%' and u.email::text not like 'shot-%'
group by u.email
order by u.email;
