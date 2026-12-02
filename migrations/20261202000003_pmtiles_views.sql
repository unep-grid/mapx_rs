-- SPDX-License-Identifier: GPL-3.0-or-later
-- PMTiles views (docs/hosted.md, D-20): type `vp`, drawing a hosted
-- `pmtiles` source (`data.source.id`) read by the browser in byte ranges.

alter table views drop constraint views_type_check;
alter table views add constraint views_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp'));

alter table view_versions drop constraint view_versions_type_check;
alter table view_versions add constraint view_versions_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp'));
