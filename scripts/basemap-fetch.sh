#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Download a small world basemap for development (docs/map.md):
#   .basemap/world.pmtiles            Protomaps basemap, OSM data (ODbL)
#   .basemap/fonts/<fontstack>/*.pbf  Noto Sans glyphs (OFL-1.1)
#   .basemap/fonts/OFL.txt            font copyright and licence text
# The folder is git-ignored and docker-ignored, never committed and never in
# a web build: the Vite dev server serves it at /basemap/, the app container
# mounts it read-only (docker/compose.yml). Upload the same tree to the
# production host, OFL.txt included.
#
#   npm run basemap:fetch
#   MAPX_BASEMAP_MAXZOOM=4 MAPX_BASEMAP_BUILD=20261120 npm run basemap:fetch
#
# Needs the `pmtiles` CLI (https://github.com/protomaps/go-pmtiles) and curl.
# Prints a summary only; ends with "basemap exit=<code>".
set -u
cd "$(dirname "$0")/.." || exit 2

out=.basemap
maxzoom=${MAPX_BASEMAP_MAXZOOM:-6}
builds=https://build.protomaps.com
fonts_base=https://protomaps.github.io/basemaps-assets/fonts
# Licence of the glyphs (Noto copyright + SIL OFL 1.1 text), from the same repository.
ofl_url=https://raw.githubusercontent.com/protomaps/basemaps-assets/main/fonts/OFL.txt
fontstacks='Noto Sans Regular'

fail() {
  echo "FAIL $1"
  echo "basemap exit=1"
  exit 1
}

case $maxzoom in
  '' | *[!0-9]*) fail "MAPX_BASEMAP_MAXZOOM must be a number (got $maxzoom)" ;;
esac
command -v curl >/dev/null 2>&1 || fail "curl not found"
if ! command -v pmtiles >/dev/null 2>&1; then
  echo "FAIL pmtiles CLI not found; install go-pmtiles, then rerun. Same result by hand:"
  echo "     pmtiles extract $builds/<YYYYMMDD>.pmtiles $out/world.pmtiles --maxzoom=$maxzoom"
  echo "basemap exit=1"
  exit 1
fi

# The daily builds keep a few days: take the newest that answers.
day() {
  # BSD date (macOS) or GNU date.
  date -u -v-"$1"d +%Y%m%d 2>/dev/null || date -u -d "$1 days ago" +%Y%m%d
}
build=${MAPX_BASEMAP_BUILD:-}
if [ -z "$build" ]; then
  for n in 1 2 3 4 5 6 7; do
    d=$(day "$n")
    code=$(curl -s -o /dev/null -I -w '%{http_code}' "$builds/$d.pmtiles")
    if [ "$code" = 200 ]; then
      build=$d
      break
    fi
  done
  [ -n "$build" ] || fail "no Protomaps daily build answered in the last 7 days"
fi
case $build in
  *[!0-9]* | '') fail "MAPX_BASEMAP_BUILD must be YYYYMMDD (got $build)" ;;
esac

mkdir -p "$out" || fail "cannot create $out"
tmp="$out/world.pmtiles.part"
rm -f "$tmp"
pmtiles extract "$builds/$build.pmtiles" "$tmp" --maxzoom="$maxzoom" --quiet >/dev/null 2>&1 ||
  { rm -f "$tmp"; fail "pmtiles extract of build $build"; }
mv "$tmp" "$out/world.pmtiles" || fail "cannot write $out/world.pmtiles"
size=$(du -h "$out/world.pmtiles" | cut -f1)
echo "ok   basemap build $build, zoom 0-$maxzoom, $size"

# The font licence travels with the glyphs: the OFL requires its text and
# the copyright notice alongside every copy.
mkdir -p "$out/fonts" || fail "cannot create $out/fonts"
curl -sf -o "$out/fonts/OFL.txt.part" "$ofl_url" && grep -q 'SIL Open Font License' "$out/fonts/OFL.txt.part" ||
  { rm -f "$out/fonts/OFL.txt.part"; fail "font licence text ($ofl_url)"; }
mv "$out/fonts/OFL.txt.part" "$out/fonts/OFL.txt"
echo "ok   font licence: $(head -n 1 "$out/fonts/OFL.txt")"

# Glyph ranges 0-255 … 65280-65535; a range absent upstream is skipped.
fetched=0
missing=0
echo "$fontstacks" | while IFS= read -r stack; do
  enc=$(printf '%s' "$stack" | sed 's/ /%20/g')
  mkdir -p "$out/fonts/$stack" || exit 1
  start=0
  while [ "$start" -le 65280 ]; do
    range="$start-$((start + 255))"
    file="$out/fonts/$stack/$range.pbf"
    if [ ! -s "$file" ]; then
      if curl -sf -o "$file.part" "$fonts_base/$enc/$range.pbf"; then
        mv "$file.part" "$file"
        fetched=$((fetched + 1))
      else
        rm -f "$file.part"
        missing=$((missing + 1))
      fi
    fi
    start=$((start + 256))
  done
  count=$(find "$out/fonts/$stack" -name '*.pbf' | wc -l | tr -d ' ')
  echo "ok   glyphs \"$stack\": $count ranges ($fetched new, $missing absent upstream)"
done || fail "glyph download"

cat >"$out/NOTICE" <<EOF
Development basemap, downloaded by scripts/basemap-fetch.sh. Not part of the
MapX source; never commit.

world.pmtiles: Protomaps basemap build $build (https://build.protomaps.com),
  zoom 0-$maxzoom. Data © OpenStreetMap contributors, Open Database License
  (ODbL 1.0, https://www.openstreetmap.org/copyright); schema © Protomaps.
fonts/: Noto Sans glyphs from https://github.com/protomaps/basemaps-assets,
  SIL Open Font License 1.1; copyright notice and full licence text in
  fonts/OFL.txt (keep it with the glyphs wherever they are hosted).
EOF
echo "basemap exit=0"
