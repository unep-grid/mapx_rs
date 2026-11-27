-- SPDX-License-Identifier: GPL-3.0-or-later
-- Development accounts and projects (README "Dev accounts", docs/auth.md
-- "Roles"). Stack only: `npm run stack:seed` runs it in the db container;
-- never on production. Idempotent; it touches only @mapx.test addresses and
-- the MX-DEV-* projects. Sign in with any of the addresses; the code arrives
-- in Mailpit (http://mail.mapx.rs). Plain SQL: psql runs it as one
-- transaction that stops at the first error (package.json), and the API
-- tests run it as is (crates/api/tests/roles.rs).

insert into users (email, is_validated, validated_at, is_root) values
    ('admin@mapx.test', true, now(), true),
    ('publisher@mapx.test', true, now(), false),
    ('member@mapx.test', true, now(), false),
    ('visitor@mapx.test', true, now(), false)
on conflict (email) do update set is_root = excluded.is_root;

insert into projects (id, title, description, is_public, map_boundary_type) values
    ('MX-DEV-PRIVATE', '{"en": "Dev private project", "fr": "Projet privé de dev"}',
        '{"en": "Members only: the dev accounts with their roles."}', false, 'un'),
    ('MX-DEV-PUBLIC', '{"en": "Dev public project", "fr": "Projet public de dev"}',
        '{"en": "Public: anyone is a guest; the dev accounts keep their roles."}', true, 'un')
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


select u.email, u.is_root, coalesce(string_agg(m.project_id || ':' || m.role, ', ' order by m.project_id), '-') as roles
from users u
left join project_members m on m.user_id = u.id
where u.email::text like '%@mapx.test' and u.email::text not like 'e2e-%' and u.email::text not like 'shot-%'
group by u.email, u.is_root
order by u.email;
