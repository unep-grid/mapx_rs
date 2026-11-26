# SPDX-License-Identifier: GPL-3.0-or-later
# PostgreSQL 18 + PostGIS 3, multi-arch (decision-11).
FROM postgres:18.7-trixie
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-18-postgis-3 postgresql-18-postgis-3-scripts \
 && rm -rf /var/lib/apt/lists/*
COPY initdb/ /docker-entrypoint-initdb.d/
