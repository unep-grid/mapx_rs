#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds tiny.tif: a made-up 64 x 40 Float32 grid around 6-7.6 E, 46-47 N
# (values 0-100 rising to the north-east, a nodata corner), EPSG:4326.
set -eu
cd "$(dirname "$0")"
awk 'BEGIN {
  print "ncols 64"; print "nrows 40"; print "xllcorner 6.0"; print "yllcorner 46.0";
  print "cellsize 0.025"; print "NODATA_value -9999";
  for (r = 0; r < 40; r++) {
    line = "";
    for (c = 0; c < 64; c++) {
      v = (r < 6 && c < 6) ? -9999 : sprintf("%.2f", (c / 63) * 60 + ((39 - r) / 39) * 40);
      line = line (c ? " " : "") v;
    }
    print line;
  }
}' > tiny.asc
gdal_translate -q -of GTiff -ot Float32 -a_srs EPSG:4326 -co COMPRESS=DEFLATE tiny.asc tiny.tif
rm -f tiny.asc tiny.prj tiny.tif.aux.xml
