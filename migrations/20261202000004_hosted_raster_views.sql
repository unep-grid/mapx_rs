-- SPDX-License-Identifier: GPL-3.0-or-later
-- Hosted raster views (docs/hosted.md, D-20): type `vr`, drawing a hosted
-- `cog` source (`data.source.id`), a Cloud Optimized GeoTIFF the browser
-- reads in byte ranges and colours itself.

alter table views drop constraint views_type_check;
alter table views add constraint views_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp', 'vr'));

alter table view_versions drop constraint view_versions_type_check;
alter table view_versions add constraint view_versions_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp', 'vr'));
