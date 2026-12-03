-- SPDX-License-Identifier: GPL-3.0-or-later
-- Zartigl views (docs/views.md, "Zartigl views"): type `vz`, a layer of the
-- zartigl catalog (Zarr, GeoVideo) drawn in the browser by `@fxi/zartigl`,
-- its settings in `data.zartigl`.

alter table views drop constraint views_type_check;
alter table views add constraint views_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp', 'vr', 'vz'));

alter table view_versions drop constraint view_versions_type_check;
alter table view_versions add constraint view_versions_type_check
    check (type in ('vt', 'rt', 'sm', 'cc', 'vp', 'vr', 'vz'));
