-- SPDX-License-Identifier: GPL-3.0-or-later
-- Hosted files (docs/hosted.md, D-20): PMTiles and COG sources, whose data
-- is one object of the store (`data.file`: key, size, sha256) instead of a
-- table of `layers`.

alter table sources drop constraint sources_type_check;
alter table sources add constraint sources_type_check
    check (type in ('vector', 'external', 'join', 'tabular', 'pmtiles', 'cog'));

alter table source_versions drop constraint source_versions_type_check;
alter table source_versions add constraint source_versions_type_check
    check (type in ('vector', 'external', 'join', 'tabular', 'pmtiles', 'cog'));
