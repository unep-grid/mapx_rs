// SPDX-License-Identifier: GPL-3.0-or-later
//! Rasters of hosted views (docs/hosted.md, "Rasters"): a `GeoTIFF` read
//! with the `GTiff` driver only (`-if`, as gdal.rs), converted to a Cloud
//! Optimized `GeoTIFF` in Web Mercator aligned on the map tiles
//! (`GoogleMapsCompatible`, 256 px, overviews down to one tile), then its
//! band statistics (`-approx_stats`, from the overviews). The browser draws
//! it (web/src/views/view-types/vr.ts): no tile server.

use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::process::Command;

use super::gdal::{RunError, SAFE_CONFIG, run_json, run_progress};

/// Bands of a raster at most (a multispectral image; not a data cube).
pub const BANDS_MAX: usize = 16;

/// Sample types the map reads (complex ones are not).
const TYPES: [&str; 8] = [
    "Byte", "Int8", "UInt16", "Int16", "UInt32", "Int32", "Float32", "Float64",
];

/// The statistics of a band.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stats {
    pub min: f64,
    pub max: f64,
    pub mean: f64,
    pub std: f64,
}

/// The histogram of a band: counts of equal bins from `min` to `max`.
#[derive(Debug, Clone, PartialEq)]
pub struct Histogram {
    pub min: f64,
    pub max: f64,
    pub counts: Vec<u64>,
}

/// Bins kept of a histogram (GDAL counts 256): enough to draw under a domain.
pub const HISTOGRAM_BINS: usize = 64;

/// One band: its sample type, colour interpretation, nodata, statistics, histogram.
#[derive(Debug, Clone, PartialEq)]
pub struct Band {
    pub kind: String,
    pub interp: String,
    pub nodata: Option<f64>,
    pub stats: Option<Stats>,
    pub hist: Option<Histogram>,
}

/// What `gdalinfo -json` says of a raster MapX hosts.
#[derive(Debug, Clone, PartialEq)]
pub struct Raster {
    pub bands: Vec<Band>,
    /// West, south, east, north, degrees.
    pub extent: [f64; 4],
    /// The zoom of its full resolution (a converted file).
    pub zoom: Option<u8>,
}

fn finite(v: &Value) -> Option<f64> {
    v.as_f64().filter(|f| f.is_finite())
}

/// The histogram of `gdalinfo -hist`, its bins summed down to [`HISTOGRAM_BINS`].
fn histogram(h: &Value) -> Option<Histogram> {
    let (min, max) = (finite(&h["min"])?, finite(&h["max"])?);
    let buckets: Vec<u64> = h["buckets"]
        .as_array()?
        .iter()
        .map(|c| c.as_u64().unwrap_or(0))
        .collect();
    if buckets.is_empty() || max <= min {
        return None;
    }
    let bins = buckets.len().min(HISTOGRAM_BINS);
    let mut counts = vec![0u64; bins];
    for (i, c) in buckets.iter().enumerate() {
        counts[i * bins / buckets.len()] += c;
    }
    Some(Histogram { min, max, counts })
}

/// The raster `info` describes, or why MapX does not host it (an error code
/// of docs/uploads.md).
///
/// # Errors
/// `not_raster` (no band), `too_many_bands`, `unsupported_raster` (complex
/// samples), `not_georeferenced` (no coordinate system or extent).
pub fn read(info: &Value) -> Result<Raster, &'static str> {
    let list = info["bands"]
        .as_array()
        .filter(|b| !b.is_empty())
        .ok_or("not_raster")?;
    if list.len() > BANDS_MAX {
        return Err("too_many_bands");
    }
    let mut bands = Vec::with_capacity(list.len());
    for b in list {
        let kind = b["type"].as_str().unwrap_or_default();
        if !TYPES.contains(&kind) {
            return Err("unsupported_raster");
        }
        let stats = match (
            finite(&b["minimum"]),
            finite(&b["maximum"]),
            finite(&b["mean"]),
            finite(&b["stdDev"]),
        ) {
            (Some(min), Some(max), Some(mean), Some(std)) => Some(Stats {
                min,
                max,
                mean,
                std,
            }),
            _ => None,
        };
        bands.push(Band {
            kind: kind.to_owned(),
            interp: b["colorInterpretation"]
                .as_str()
                .unwrap_or("Undefined")
                .to_owned(),
            nodata: finite(&b["noDataValue"]),
            stats,
            hist: histogram(&b["histogram"]),
        });
    }
    let georeferenced = info["coordinateSystem"]["wkt"]
        .as_str()
        .is_some_and(|w| !w.trim().is_empty());
    let ring = info["wgs84Extent"]["coordinates"][0].as_array();
    let points: Vec<(f64, f64)> = ring
        .into_iter()
        .flatten()
        .filter_map(|p| Some((finite(&p[0])?, finite(&p[1])?)))
        .collect();
    if !georeferenced || points.is_empty() {
        return Err("not_georeferenced");
    }
    let fold = |f: fn(f64, f64) -> f64, start: f64, lat: bool| {
        points
            .iter()
            .map(|(x, y)| if lat { *y } else { *x })
            .fold(start, f)
    };
    let extent = [
        fold(f64::min, f64::INFINITY, false).max(-180.0),
        fold(f64::min, f64::INFINITY, true).max(-85.051_129),
        fold(f64::max, f64::NEG_INFINITY, false).min(180.0),
        fold(f64::max, f64::NEG_INFINITY, true).min(85.051_129),
    ];
    let zoom = info["metadata"]["TILING_SCHEME"]["ZOOM_LEVEL"]
        .as_str()
        .and_then(|z| z.parse::<u8>().ok())
        .filter(|z| *z <= 30);
    Ok(Raster {
        bands,
        extent,
        zoom,
    })
}

/// The source's `cog` entry: its bands and zoom.
#[must_use]
pub fn to_json(r: &Raster) -> Value {
    let bands: Vec<Value> = r
        .bands
        .iter()
        .map(|b| {
            let mut v = json!({ "type": b.kind, "interp": b.interp, "nodata": b.nodata });
            if let Some(s) = b.stats {
                v["min"] = json!(s.min);
                v["max"] = json!(s.max);
                v["mean"] = json!(s.mean);
                v["std"] = json!(s.std);
            }
            if let Some(h) = &b.hist {
                v["hist"] = json!({ "min": h.min, "max": h.max, "counts": h.counts });
            }
            v
        })
        .collect();
    json!({ "bands": bands, "zoom": r.zoom })
}

/// Red, green and blue bytes (an image): drawn as they are.
fn is_rgb(r: &Raster) -> bool {
    let interp = |i: usize| r.bands.get(i).map(|b| b.interp.as_str());
    interp(0) == Some("Red")
        && interp(1) == Some("Green")
        && interp(2) == Some("Blue")
        && r.bands.iter().take(3).all(|b| b.kind == "Byte")
}

/// The domain of a band: the mean ± 2 standard deviations within its
/// range; without statistics, `fallback`.
fn stretch(b: &Band, fallback: (f64, f64)) -> (f64, f64) {
    b.stats.map_or(fallback, |s| {
        let lo = (s.mean - 2.0 * s.std).max(s.min);
        let hi = (s.mean + 2.0 * s.std).min(s.max);
        if hi > lo {
            (lo, hi)
        } else {
            (s.min, s.max.max(s.min + 1.0))
        }
    })
}

/// The first style of a view (`view_edit/raster_style.rs`, every part): red,
/// green and blue bytes as an image; else its first band over its
/// stretch, `viridis`. The image part takes the first three bands (bytes
/// as they are, others over the stretch of the first), the relief the
/// first band.
#[must_use]
pub fn default_style(r: &Raster) -> Value {
    let first = &r.bands[0];
    let (min, max) = stretch(first, (0.0, 1.0));
    let (rgb_min, rgb_max) = if first.kind == "Byte" {
        (0.0, 255.0)
    } else {
        (min, max)
    };
    let three = |i: usize| (i + 1).min(r.bands.len());
    json!({
        "mode": if is_rgb(r) { "rgb" } else { "continuous" },
        "band": 1,
        "min": min,
        "max": max,
        "palette": "viridis",
        "reverse": false,
        "log": false,
        "fade": null,
        "nodata": null,
        "opacity": 1,
        "rgb": { "bands": [three(0), three(1), three(2)], "min": rgb_min, "max": rgb_max },
        "hillshade": { "azimuth": 315, "altitude": 45, "z": 1,
                       "multi": false, "blend": false },
    })
}

/// `gdal_translate` arguments: the COG of `input` at `output`.
#[must_use]
pub fn cog_args(input: &Path, output: &Path) -> Vec<String> {
    [
        "-if",
        "GTiff",
        "-of",
        "COG",
        "-co",
        "TILING_SCHEME=GoogleMapsCompatible",
        "-co",
        "BLOCKSIZE=256",
        "-co",
        "COMPRESS=DEFLATE",
        "-co",
        "PREDICTOR=YES",
        "-co",
        "RESAMPLING=BILINEAR",
        "-co",
        "OVERVIEWS=IGNORE_EXISTING",
        "-co",
        "BIGTIFF=IF_SAFER",
        "-co",
        "NUM_THREADS=2",
    ]
    .into_iter()
    .map(str::to_owned)
    .chain([
        input.to_string_lossy().into_owned(),
        output.to_string_lossy().into_owned(),
    ])
    .collect()
}

/// `gdalinfo -json` of a `GeoTIFF` (`stats`: approximate band statistics and histograms);
/// no side file written.
///
/// # Errors
/// GDAL cannot open it, an answer too large, or the timeout.
pub async fn info(path: &Path, stats: bool, timeout: Duration) -> Result<Value, RunError> {
    let mut cmd = Command::new("gdalinfo");
    cmd.args(["-json", "-if", "GTiff", "-nofl"]);
    if stats {
        cmd.args(["-approx_stats", "-hist"]);
    }
    cmd.envs(SAFE_CONFIG)
        .env("GDAL_PAM_ENABLED", "NO")
        .arg(path);
    run_json(cmd, timeout).await
}

/// Converts `input` to the COG `output`, calling `progress` with each percentage.
///
/// # Errors
/// A failed run, the timeout, or stopped.
pub async fn to_cog(
    input: &Path,
    output: &Path,
    timeout: Duration,
    progress: impl FnMut(u8),
    stop: impl std::future::Future<Output = ()>,
) -> Result<(), RunError> {
    let mut cmd = Command::new("gdal_translate");
    cmd.args(cog_args(input, output))
        .envs(SAFE_CONFIG)
        .env("GDAL_PAM_ENABLED", "NO");
    run_progress(cmd, timeout, progress, stop).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info(bands: &Value) -> Value {
        json!({
            "coordinateSystem": { "wkt": "PROJCRS[\"WGS 84 / Pseudo-Mercator\"]" },
            "wgs84Extent": { "type": "Polygon", "coordinates": [[
                [6.0, 47.0], [6.0, 46.0], [7.6, 46.0], [7.6, 47.0], [6.0, 47.0]
            ]] },
            "metadata": { "TILING_SCHEME": { "NAME": "GoogleMapsCompatible", "ZOOM_LEVEL": "6" } },
            "bands": bands,
        })
    }

    fn grey() -> Value {
        json!([{ "band": 1, "type": "Float32", "colorInterpretation": "Gray",
                 "minimum": 0.0, "maximum": 100.0, "mean": 50.0, "stdDev": 20.0,
                 "noDataValue": -9999.0,
                 "histogram": { "count": 4, "min": 0.0, "max": 100.0, "buckets": [1, 2, 3, 4] } }])
    }

    #[test]
    fn reads_bands_extent_and_zoom() {
        let r = read(&info(&grey())).expect("raster");
        assert_eq!(json!(r.extent), json!([6.0, 46.0, 7.6, 47.0]));
        assert_eq!(r.zoom, Some(6));
        assert_eq!(
            r.bands[0],
            Band {
                kind: "Float32".into(),
                interp: "Gray".into(),
                nodata: Some(-9999.0),
                stats: Some(Stats {
                    min: 0.0,
                    max: 100.0,
                    mean: 50.0,
                    std: 20.0
                }),
                hist: Some(Histogram {
                    min: 0.0,
                    max: 100.0,
                    counts: vec![1, 2, 3, 4],
                }),
            }
        );
        let j = to_json(&r);
        assert_eq!(j["bands"][0]["nodata"], json!(-9999.0));
        assert_eq!(j["zoom"], 6);
        assert_eq!(j["bands"][0]["hist"]["counts"], json!([1, 2, 3, 4]));
    }

    #[test]
    fn sums_a_histogram_down_to_its_bins() {
        let buckets: Vec<u64> = (0..256).map(|i| i % 2).collect();
        let h = histogram(&json!({ "min": 0, "max": 1, "buckets": buckets })).expect("hist");
        assert_eq!(h.counts.len(), HISTOGRAM_BINS);
        assert!(h.counts.iter().all(|c| *c == 2));
        assert!(histogram(&json!({ "min": 1, "max": 1, "buckets": [1] })).is_none());
    }

    #[test]
    fn refuses_what_the_map_does_not_draw() {
        assert_eq!(read(&json!({})), Err("not_raster"));
        let complex = json!([{ "type": "CFloat32" }]);
        assert_eq!(read(&info(&complex)), Err("unsupported_raster"));
        let many: Vec<Value> = (0..17).map(|_| json!({ "type": "Byte" })).collect();
        assert_eq!(read(&info(&json!(many))), Err("too_many_bands"));
        let mut plain = info(&grey());
        plain["coordinateSystem"]["wkt"] = json!("");
        assert_eq!(read(&plain), Err("not_georeferenced"));
        let mut lost = info(&grey());
        lost.as_object_mut().expect("object").remove("wgs84Extent");
        assert_eq!(read(&lost), Err("not_georeferenced"));
    }

    #[test]
    fn styles_a_band_around_its_mean_or_an_image_as_it_is() {
        let s = default_style(&read(&info(&grey())).expect("raster"));
        assert_eq!(s["mode"], "continuous");
        assert_eq!(s["hillshade"]["azimuth"], 315);
        assert_eq!(s["palette"], "viridis");
        assert_eq!(
            (s["min"].as_f64(), s["max"].as_f64()),
            (Some(10.0), Some(90.0))
        );
        let rgb = json!([
            { "type": "Byte", "colorInterpretation": "Red" },
            { "type": "Byte", "colorInterpretation": "Green" },
            { "type": "Byte", "colorInterpretation": "Blue" },
        ]);
        let s = default_style(&read(&info(&rgb)).expect("raster"));
        assert_eq!(s["mode"], "rgb");
        assert_eq!(
            s["rgb"],
            json!({ "bands": [1, 2, 3], "min": 0.0, "max": 255.0 })
        );
        // No statistics: a unit domain.
        let bare = json!([{ "type": "Int16", "colorInterpretation": "Gray" }]);
        let s = default_style(&read(&info(&bare)).expect("raster"));
        assert_eq!(
            (s["min"].as_f64(), s["max"].as_f64()),
            (Some(0.0), Some(1.0))
        );
    }

    #[test]
    fn converts_with_the_gtiff_driver_only() {
        let a = cog_args(Path::new("/up/a.tif"), Path::new("/up/a.cog.tif")).join(" ");
        assert!(a.starts_with("-if GTiff -of COG"));
        assert!(a.contains("TILING_SCHEME=GoogleMapsCompatible"));
        assert!(a.ends_with("/up/a.tif /up/a.cog.tif"));
    }
}
