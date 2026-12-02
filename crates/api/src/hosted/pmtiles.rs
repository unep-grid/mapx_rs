// SPDX-License-Identifier: GPL-3.0-or-later
//! The header of a `PMTiles` v3 archive (the 127 bytes at its start, spec
//! <https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md>): checked
//! before the file is stored, kept on the source for the map and the picker.
//! The metadata JSON and the directories are read by the browser (pmtiles).

use serde_json::{Value, json};

/// Bytes of a v3 header.
pub const HEADER_LEN: usize = 127;

/// A header as stored on the source (`data.pmtiles`).
#[derive(Debug, Clone, PartialEq)]
pub struct Header {
    /// `mvt`, `png`, `jpeg`, `webp`, `avif` (the browser draws these), or `unknown`.
    pub tile_type: &'static str,
    pub min_zoom: u8,
    pub max_zoom: u8,
    /// West, south, east, north in degrees.
    pub bounds: [f64; 4],
    /// Longitude, latitude, zoom.
    pub center: [f64; 3],
    pub addressed_tiles: u64,
    /// The metadata JSON: offset, length, compression (1 none, 2 gzip, 3 brotli, 4 zstd).
    pub metadata: (u64, u64, u8),
}

/// Why a file is not a `PMTiles` v3 archive MapX serves.
#[derive(Debug, PartialEq, Eq)]
pub enum Invalid {
    /// Not `PMTiles` and version 3.
    NotPmtiles,
    /// A section ends past the file, or the zooms or bounds are out of range.
    Inconsistent,
    /// A tile type the map does not draw.
    TileType,
}

impl Invalid {
    /// The upload error code (docs/uploads.md).
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::NotPmtiles => "not_pmtiles",
            Self::Inconsistent => "invalid_pmtiles",
            Self::TileType => "unsupported_tile_type",
        }
    }
}

fn u64_at(b: &[u8], at: usize) -> u64 {
    let mut a = [0u8; 8];
    a.copy_from_slice(&b[at..at + 8]);
    u64::from_le_bytes(a)
}

fn degrees_at(b: &[u8], at: usize) -> f64 {
    let mut a = [0u8; 4];
    a.copy_from_slice(&b[at..at + 4]);
    f64::from(i32::from_le_bytes(a)) / 1e7
}

/// The header of a file of `size` bytes starting with `bytes` (at least
/// [`HEADER_LEN`]): every section within the file, zooms 0–30 in order,
/// bounds in range, a tile type the map draws.
///
/// # Errors
/// What makes it unusable.
pub fn parse(bytes: &[u8], size: u64) -> Result<Header, Invalid> {
    if bytes.len() < HEADER_LEN || &bytes[0..7] != b"PMTiles" || bytes[7] != 3 {
        return Err(Invalid::NotPmtiles);
    }
    // Root directory, metadata, leaf directories, tile data: (offset, length) pairs.
    for at in [8, 24, 40, 56] {
        let (offset, len) = (u64_at(bytes, at), u64_at(bytes, at + 8));
        if offset.checked_add(len).is_none_or(|end| end > size) {
            return Err(Invalid::Inconsistent);
        }
    }
    let (min_zoom, max_zoom) = (bytes[100], bytes[101]);
    let bounds = [102, 106, 110, 114].map(|at| degrees_at(bytes, at));
    let center = [
        degrees_at(bytes, 119),
        degrees_at(bytes, 123),
        f64::from(bytes[118]),
    ];
    let [w, s, e, n] = bounds;
    let lon = -180.0..=180.0;
    let lat = -90.0..=90.0;
    if max_zoom > 30
        || min_zoom > max_zoom
        || !(lon.contains(&w) && lon.contains(&e) && lat.contains(&s) && lat.contains(&n))
        || w > e
        || s > n
    {
        return Err(Invalid::Inconsistent);
    }
    let tile_type = match bytes[99] {
        1 => "mvt",
        2 => "png",
        3 => "jpeg",
        4 => "webp",
        5 => "avif",
        _ => return Err(Invalid::TileType),
    };
    Ok(Header {
        tile_type,
        min_zoom,
        max_zoom,
        bounds,
        center,
        addressed_tiles: u64_at(bytes, 72),
        metadata: (u64_at(bytes, 24), u64_at(bytes, 32), bytes[97]),
    })
}

impl Header {
    /// As stored on the source: `{tileType, minZoom, maxZoom, bounds, center, tiles}`.
    #[must_use]
    pub fn to_json(&self) -> Value {
        json!({
            "tileType": self.tile_type,
            "minZoom": self.min_zoom,
            "maxZoom": self.max_zoom,
            "bounds": self.bounds,
            "center": self.center,
            "tiles": self.addressed_tiles,
        })
    }

    /// The vector tiles are a vector source; the others raster.
    #[must_use]
    pub fn is_vector(&self) -> bool {
        self.tile_type == "mvt"
    }
}

/// Most metadata bytes read, compressed and not.
pub const METADATA_MAX: u64 = 1024 * 1024;
const METADATA_JSON_MAX: u64 = 8 * 1024 * 1024;

/// The metadata JSON from its stored bytes (`compression` of the header):
/// none or gzip, at most [`METADATA_JSON_MAX`] once inflated; None otherwise.
#[must_use]
pub fn metadata(bytes: &[u8], compression: u8) -> Option<Value> {
    use std::io::Read as _;
    let mut text = Vec::new();
    match compression {
        1 => text.extend_from_slice(bytes),
        2 => {
            flate2::read::GzDecoder::new(bytes)
                .take(METADATA_JSON_MAX + 1)
                .read_to_end(&mut text)
                .ok()?;
        }
        _ => return None,
    }
    if u64::try_from(text.len()).ok()? > METADATA_JSON_MAX {
        return None;
    }
    serde_json::from_slice::<Value>(&text)
        .ok()
        .filter(Value::is_object)
}

/// The vector layers of the metadata, as stored on the source: `[{id,
/// geometry, fields: {name: type}}]` (`vector_layers`, the geometry from
/// tippecanoe `tilestats`: `point`, `line`, `polygon` or null). At most 100
/// layers of 500 fields; names up to 255 characters.
#[must_use]
pub fn layers(meta: &Value) -> Vec<Value> {
    let short = |s: &str| !s.is_empty() && s.chars().count() <= 255;
    let geometry = |id: &str| {
        meta["tilestats"]["layers"]
            .as_array()?
            .iter()
            .find(|l| l["layer"] == id)?["geometry"]
            .as_str()
            .map(|g| match g {
                "Point" | "MultiPoint" => "point",
                "LineString" | "MultiLineString" => "line",
                _ => "polygon",
            })
    };
    meta["vector_layers"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|l| {
                    let id = l["id"].as_str().filter(|s| short(s))?;
                    let fields: serde_json::Map<String, Value> = l["fields"]
                        .as_object()
                        .map(|f| {
                            f.iter()
                                .filter(|(k, v)| short(k) && v.is_string())
                                .take(500)
                                .map(|(k, v)| (k.clone(), v.clone()))
                                .collect()
                        })
                        .unwrap_or_default();
                    Some(json!({ "id": id, "geometry": geometry(id), "fields": fields }))
                })
                .take(100)
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A header of a file of 10 000 bytes: mvt, zooms 0–14, a box on Geneva.
    pub(crate) fn header() -> Vec<u8> {
        let mut b = vec![0u8; HEADER_LEN];
        b[0..7].copy_from_slice(b"PMTiles");
        b[7] = 3;
        let put =
            |b: &mut Vec<u8>, at: usize, v: u64| b[at..at + 8].copy_from_slice(&v.to_le_bytes());
        put(&mut b, 8, 127); // root directory
        put(&mut b, 16, 100);
        put(&mut b, 24, 227); // metadata
        put(&mut b, 32, 200);
        put(&mut b, 40, 427); // leaves
        put(&mut b, 48, 0);
        put(&mut b, 56, 427); // tile data
        put(&mut b, 64, 9573);
        put(&mut b, 72, 42);
        b[99] = 1;
        b[100] = 0;
        b[101] = 14;
        let deg = |b: &mut Vec<u8>, at: usize, v: f64| {
            #[allow(clippy::cast_possible_truncation)]
            let e7 = (v * 1e7).round() as i32;
            b[at..at + 4].copy_from_slice(&e7.to_le_bytes());
        };
        deg(&mut b, 102, 6.0);
        deg(&mut b, 106, 46.0);
        deg(&mut b, 110, 6.5);
        deg(&mut b, 114, 46.5);
        b[118] = 10;
        deg(&mut b, 119, 6.25);
        deg(&mut b, 123, 46.25);
        b
    }

    #[test]
    fn reads_a_v3_header() {
        let h = parse(&header(), 10_000).expect("valid");
        assert_eq!(h.tile_type, "mvt");
        assert!(h.is_vector());
        assert_eq!((h.min_zoom, h.max_zoom), (0, 14));
        assert_eq!(h.to_json()["bounds"], json!([6.0, 46.0, 6.5, 46.5]));
        assert_eq!(h.to_json()["center"], json!([6.25, 46.25, 10.0]));
        assert_eq!(h.to_json()["tiles"], 42);
    }

    #[test]
    fn refuses_other_files_and_versions() {
        assert_eq!(parse(b"PK\x03\x04", 4), Err(Invalid::NotPmtiles));
        let mut v2 = header();
        v2[7] = 2;
        assert_eq!(parse(&v2, 10_000), Err(Invalid::NotPmtiles));
        assert_eq!(parse(&header()[..100], 10_000), Err(Invalid::NotPmtiles));
    }

    #[test]
    fn refuses_sections_past_the_file_and_bad_ranges() {
        assert_eq!(parse(&header(), 9_999), Err(Invalid::Inconsistent));
        let mut overflow = header();
        overflow[56..64].copy_from_slice(&u64::MAX.to_le_bytes());
        assert_eq!(parse(&overflow, 10_000), Err(Invalid::Inconsistent));
        let mut zooms = header();
        zooms[100] = 15;
        assert_eq!(parse(&zooms, 10_000), Err(Invalid::Inconsistent));
        let mut west = header();
        west[102..106].copy_from_slice(&(700_000_000_i32).to_le_bytes());
        assert_eq!(parse(&west, 10_000), Err(Invalid::Inconsistent));
    }

    #[test]
    fn reads_gzip_metadata_and_its_layers() {
        use std::io::Write as _;
        let meta = json!({
            "vector_layers": [
                { "id": "lakes", "fields": { "name": "String", "depth": "Number", "": "String" } },
                { "id": "", "fields": {} }
            ],
            "tilestats": { "layers": [{ "layer": "lakes", "geometry": "Polygon" }] }
        });
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(meta.to_string().as_bytes()).expect("gzip");
        let bytes = gz.finish().expect("gzip");
        let read = metadata(&bytes, 2).expect("metadata");
        assert_eq!(
            layers(&read),
            [json!({ "id": "lakes", "geometry": "polygon",
                     "fields": { "name": "String", "depth": "Number" } })]
        );
        assert_eq!(metadata(meta.to_string().as_bytes(), 1), Some(meta));
        assert_eq!(metadata(&bytes, 3), None, "brotli is not read");
        assert_eq!(metadata(b"not gzip", 2), None);
        assert!(layers(&json!({})).is_empty());
    }

    #[test]
    fn refuses_tile_types_the_map_does_not_draw() {
        let mut t = header();
        t[99] = 0;
        assert_eq!(parse(&t, 10_000), Err(Invalid::TileType));
        t[99] = 4;
        assert_eq!(parse(&t, 10_000).map(|h| h.tile_type), Ok("webp"));
    }
}
