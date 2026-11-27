-- SPDX-License-Identifier: GPL-3.0-or-later
-- Search documents (docs/search.md): a source date before the year 1000 is
-- a typing error or a legacy empty marker (0001-01-01), never a range start.
create or replace function mapx_epoch_of_date(d text)
returns bigint
language plpgsql
immutable
as $$
begin
    if d is null or d !~ '^\d{4}-\d{2}-\d{2}' or left(d, 4)::integer < 1000 then
        return null;
    end if;
    return extract(epoch from left(d, 10)::date)::bigint;
exception when others then
    return null;
end;
$$;
