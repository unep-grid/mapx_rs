#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Rebuilds tiny.pmtiles from tiny.geojson (made-up features, a few KB): the
# hosted-file fixture of the API and e2e tests (docs/hosted.md). Needs tippecanoe.
set -eu
cd "$(dirname "$0")"
tippecanoe --force --quiet --output=tiny.pmtiles --layer=tiny \
  --minimum-zoom=0 --maximum-zoom=6 tiny.geojson
