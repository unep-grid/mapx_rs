// SPDX-License-Identifier: GPL-3.0-or-later
//! GDAL for uploads (docs/uploads.md, "Pipeline"): formats by extension, the
//! layer to read (`ogrinfo -json`), the `ogr2ogr` arguments and its progress.
//!
//! The input boundary (GDAL security guidance): both commands open the file
//! with the drivers of its extension only (`-if`), never a driver that
//! follows references to other files or the network (VRT, LIBKML, WFS…).
//! Processes are spawned without a shell; the database password goes in the
//! environment (`PGPASSWORD`), never in the arguments; outputs are read into
//! bounded buffers.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde_json::Value;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

/// File extensions read (legacy format list), lower case, without the dot,
/// with the GDAL drivers allowed to open them.
const FORMATS: [(&str, &[&str]); 12] = [
    ("gpkg", &["GPKG"]),
    ("geojson", &["GeoJSON"]),
    ("json", &["GeoJSON", "TopoJSON"]),
    ("topojson", &["TopoJSON"]),
    ("gml", &["GML"]),
    ("gpx", &["GPX"]),
    ("kml", &["KML"]),
    ("sqlite", &["SQLite"]),
    ("db", &["SQLite"]),
    ("dxf", &["DXF"]),
    ("csv", &["CSV"]),
    // Any of them zipped, and shapefiles (`.shp` with its `.dbf`, `.shx`, `.prj`).
    (
        "zip",
        &[
            "ESRI Shapefile",
            "GPKG",
            "GeoJSON",
            "TopoJSON",
            "GML",
            "GPX",
            "KML",
            "SQLite",
            "DXF",
            "CSV",
        ],
    ),
];

/// Largest `ogrinfo -json` answer read.
const INFO_MAX: usize = 4 * 1024 * 1024;
/// End of the error output kept.
const ERRORS_TAIL: usize = 2000;

/// GDAL settings of both commands: GML never fetches schemas nor resolves
/// links (the other drivers allowed read the file only).
pub(super) const SAFE_CONFIG: [(&str, &str); 2] = [
    ("GML_DOWNLOAD_SCHEMA", "NO"),
    ("GML_SKIP_RESOLVE_ELEMS", "ALL"),
];

/// The extension of `filename`, lower case, when it is one MapX reads.
#[must_use]
pub fn extension(filename: &str) -> Option<String> {
    let (_, ext) = filename.rsplit_once('.')?;
    let ext = ext.to_ascii_lowercase();
    FORMATS.iter().any(|(e, _)| *e == ext).then_some(ext)
}

/// The drivers allowed for extension `ext`.
#[must_use]
pub fn drivers(ext: &str) -> &'static [&'static str] {
    FORMATS
        .iter()
        .find(|(e, _)| *e == ext)
        .map_or(&[], |(_, d)| *d)
}

/// The GDAL name of the stored file (zips read through `/vsizip/`).
#[must_use]
pub fn source_path(path: &Path, ext: &str) -> String {
    let p = path.to_string_lossy();
    if ext == "zip" {
        format!("/vsizip/{p}")
    } else {
        p.into_owned()
    }
}

/// The layer to read and what was left aside.
#[derive(Debug, PartialEq, Eq)]
pub struct Picked {
    pub name: String,
    /// The layer has geometry fields (else: a tabular source).
    pub spatial: bool,
    /// Every geometry field has a coordinate system.
    pub has_crs: bool,
    /// Other layers with features, not read.
    pub ignored: Vec<String>,
}

/// The first layer with features in an `ogrinfo -json` answer. A name that
/// starts with `-` is never picked (it would read as an option).
#[must_use]
pub fn pick_layer(info: &Value) -> Option<Picked> {
    let layers = info.get("layers")?.as_array()?;
    let usable: Vec<&Value> = layers
        .iter()
        .filter(|l| {
            let count = l.get("featureCount").and_then(Value::as_i64).unwrap_or(-1);
            let name = l.get("name").and_then(Value::as_str).unwrap_or("");
            // -1: unknown without a scan; read it.
            count != 0 && !name.is_empty() && !name.starts_with('-')
        })
        .collect();
    let first = usable.first()?;
    let fields = first
        .get("geometryFields")
        .and_then(Value::as_array)
        .filter(|f| !f.is_empty());
    let has_crs = fields.is_none_or(|f| {
        f.iter().all(|g| {
            g.get("coordinateSystem")
                .is_some_and(|c| c.get("wkt").is_some() || c.get("projjson").is_some())
        })
    });
    Some(Picked {
        name: first.get("name").and_then(Value::as_str)?.to_owned(),
        spatial: fields.is_some(),
        has_crs,
        ignored: usable[1..]
            .iter()
            .filter_map(|l| l.get("name").and_then(Value::as_str).map(str::to_owned))
            .collect(),
    })
}

/// What `ogr2ogr` writes.
pub struct Conversion<'a> {
    pub conn: &'a str,
    pub source: &'a str,
    pub drivers: &'a [&'a str],
    pub layer: &'a str,
    /// The staged table, `upload_staging.<table>`.
    pub table: &'a str,
    /// No geometry: types detected, nothing reprojected.
    pub tabular: bool,
    pub source_srs: Option<u32>,
    /// Features read at most (one more is a refusal).
    pub limit: u64,
}

/// `ogr2ogr` arguments of a conversion.
#[must_use]
pub fn ogr2ogr_args(c: &Conversion<'_>) -> Vec<String> {
    let mut a: Vec<String> = ["-f", "PostgreSQL", c.conn]
        .iter()
        .map(|s| (*s).to_owned())
        .collect();
    for d in c.drivers {
        a.extend(["-if".to_owned(), (*d).to_owned()]);
    }
    a.extend(
        [
            c.source,
            c.layer,
            "-nln",
            c.table,
            "-lco",
            "SCHEMA=upload_staging",
            "-lco",
            "FID=gid",
            "-lco",
            "PRECISION=NO",
            "-unsetFid",
            "-progress",
            "--config",
            "PG_USE_COPY",
            "YES",
        ]
        .map(str::to_owned),
    );
    a.extend(["-limit".to_owned(), (c.limit + 1).to_string()]);
    if c.tabular {
        a.extend(["-oo".into(), "AUTODETECT_TYPE=YES".into()]);
    } else {
        a.extend(
            [
                "-lco",
                "GEOMETRY_NAME=geom",
                "-nlt",
                "PROMOTE_TO_MULTI",
                "-t_srs",
                "EPSG:4326",
                "-makevalid",
            ]
            .map(str::to_owned),
        );
        if let Some(srs) = c.source_srs {
            a.extend(["-s_srs".into(), format!("EPSG:{srs}")]);
        }
    }
    a
}

/// The last percentage in `ogr2ogr -progress` output (`0...10...20`).
#[must_use]
pub fn last_progress(out: &str) -> Option<u8> {
    out.split('.').rev().find_map(|s| {
        let digits: String = s
            .trim_start()
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse::<u8>().ok().filter(|p| *p <= 100)
    })
}

/// A database for GDAL: the URL without its password, and the password.
#[derive(Clone)]
pub struct Target {
    conn: String,
    password: Option<String>,
}

impl std::fmt::Debug for Target {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Target")
            .field("conn", &self.conn)
            .finish_non_exhaustive()
    }
}

impl Target {
    /// From a `postgres://` URL; the password, in the user part or as a
    /// `password` query parameter, is kept out of the connection string.
    ///
    /// # Errors
    /// Not a PostgreSQL URL.
    pub fn from_url(database_url: &str) -> Result<Self, String> {
        let mut url = url::Url::parse(database_url).map_err(|e| format!("database URL: {e}"))?;
        if !matches!(url.scheme(), "postgres" | "postgresql") {
            return Err("database URL: not postgres://".into());
        }
        let mut password = url.password().map(|p| {
            percent_encoding::percent_decode_str(p)
                .decode_utf8_lossy()
                .into_owned()
        });
        url.set_password(None)
            .map_err(|()| "database URL: no host".to_owned())?;
        let pairs: Vec<(String, String)> = url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        if pairs.iter().any(|(k, _)| k == "password") {
            let mut kept = url::form_urlencoded::Serializer::new(String::new());
            for (k, v) in pairs {
                if k == "password" {
                    password = Some(v);
                } else {
                    kept.append_pair(&k, &v);
                }
            }
            let kept = kept.finish();
            url.set_query((!kept.is_empty()).then_some(kept.as_str()));
        }
        Ok(Self {
            conn: format!("PG:{url}"),
            password,
        })
    }

    /// The GDAL connection (no password in it).
    #[must_use]
    pub fn conn(&self) -> &str {
        &self.conn
    }
}

/// What a GDAL run ended with.
#[derive(Debug)]
pub enum RunError {
    /// It ran past the timeout (killed).
    Timeout,
    /// It failed: the end of its error output.
    Failed(String),
    /// Stopped by its watcher (killed).
    Stopped,
}

/// The end of `s`, at most `max` bytes, on a character boundary.
fn tail(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.len() <= max {
        return s.to_owned();
    }
    let mut start = s.len() - max;
    while !s.is_char_boundary(start) {
        start += 1;
    }
    s[start..].to_owned()
}

/// Reads `r` to its end, keeping only its last `max` bytes.
async fn read_tail(mut r: impl AsyncRead + Unpin, max: usize) -> String {
    let mut kept: Vec<u8> = Vec::with_capacity(max.min(64 * 1024));
    let mut buf = [0u8; 8192];
    loop {
        let n = r.read(&mut buf).await.unwrap_or(0);
        if n == 0 {
            break;
        }
        kept.extend_from_slice(&buf[..n]);
        if kept.len() > 2 * max {
            kept.drain(..kept.len() - max);
        }
    }
    tail(&String::from_utf8_lossy(&kept), max)
}

/// Reads `r` to its end; None past `max` bytes.
async fn read_limited(r: impl AsyncRead + Unpin, max: usize) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let limit = u64::try_from(max).unwrap_or(u64::MAX) + 1;
    r.take(limit).read_to_end(&mut out).await.ok()?;
    (out.len() <= max).then_some(out)
}

/// `ogrinfo -json` on `source`, opened with `drivers` only.
///
/// # Errors
/// GDAL cannot open it, an answer too large, or the timeout.
pub async fn ogrinfo(source: &str, drivers: &[&str], timeout: Duration) -> Result<Value, RunError> {
    let mut cmd = Command::new("ogrinfo");
    cmd.args(["-json", "-so", "-ro", "-nomd"]);
    for d in drivers {
        cmd.args(["-if", d]);
    }
    cmd.envs(SAFE_CONFIG).arg(source);
    run_json(cmd, timeout).await
}

/// Runs `cmd` (a GDAL info command), its JSON answer at most `INFO_MAX` bytes.
///
/// # Errors
/// A failed run, an answer too large or not JSON, or the timeout.
pub(super) async fn run_json(mut cmd: Command, timeout: Duration) -> Result<Value, RunError> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let run = async {
        let mut child = cmd.spawn().map_err(|e| RunError::Failed(e.to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| RunError::Failed("no stdout".into()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| RunError::Failed("no stderr".into()))?;
        let errors = tokio::spawn(read_tail(stderr, ERRORS_TAIL));
        let out = read_limited(stdout, INFO_MAX).await;
        let status = child
            .wait()
            .await
            .map_err(|e| RunError::Failed(e.to_string()))?;
        let errors = errors.await.unwrap_or_default();
        if !status.success() {
            return Err(RunError::Failed(errors));
        }
        let out = out.ok_or_else(|| RunError::Failed("answer too large".into()))?;
        serde_json::from_slice(&out).map_err(|e| RunError::Failed(e.to_string()))
    };
    tokio::time::timeout(timeout, run)
        .await
        .unwrap_or(Err(RunError::Timeout))
}

/// Runs `ogr2ogr` with `args` against `target`, calling `progress` with each
/// new percentage; killed when `stop` ends first.
///
/// # Errors
/// A failed run (the end of its error output), the timeout, or stopped.
pub async fn ogr2ogr(
    target: &Target,
    args: &[String],
    timeout: Duration,
    progress: impl FnMut(u8),
    stop: impl std::future::Future<Output = ()>,
) -> Result<(), RunError> {
    let mut cmd = Command::new("ogr2ogr");
    cmd.args(args)
        .envs(SAFE_CONFIG)
        .env("PGAPPNAME", "mapx-upload");
    match &target.password {
        Some(p) => cmd.env("PGPASSWORD", p),
        None => cmd.env_remove("PGPASSWORD"),
    };
    run_progress(cmd, timeout, progress, stop).await
}

/// Runs `cmd` (a GDAL command with `-progress` output on stdout), calling
/// `progress` with each new percentage; killed when `stop` ends first.
///
/// # Errors
/// A failed run (the end of its error output), the timeout, or stopped.
pub(super) async fn run_progress(
    mut cmd: Command,
    timeout: Duration,
    mut progress: impl FnMut(u8),
    stop: impl std::future::Future<Output = ()>,
) -> Result<(), RunError> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let run = async {
        let mut child = cmd.spawn().map_err(|e| RunError::Failed(e.to_string()))?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| RunError::Failed("no stdout".into()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| RunError::Failed("no stderr".into()))?;
        let errors = tokio::spawn(read_tail(stderr, ERRORS_TAIL));
        let mut seen = String::new();
        let mut buf = [0u8; 256];
        loop {
            let n = stdout.read(&mut buf).await.unwrap_or(0);
            if n == 0 {
                break;
            }
            seen.push_str(&String::from_utf8_lossy(&buf[..n]));
            if let Some(p) = last_progress(&seen) {
                progress(p);
            }
            // Only the end matters for the next percentage.
            if seen.len() > 64 {
                seen = tail(&seen, 16);
            }
        }
        let status = child
            .wait()
            .await
            .map_err(|e| RunError::Failed(e.to_string()))?;
        let errors = errors.await.unwrap_or_default();
        if status.success() {
            Ok(())
        } else {
            Err(RunError::Failed(errors))
        }
    };
    tokio::select! {
        r = tokio::time::timeout(timeout, run) => r.unwrap_or(Err(RunError::Timeout)),
        () = stop => Err(RunError::Stopped),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_legacy_formats_by_extension_with_their_drivers_only() {
        assert_eq!(extension("Rivers.GPKG").as_deref(), Some("gpkg"));
        assert_eq!(extension("a.b.geojson").as_deref(), Some("geojson"));
        assert_eq!(drivers("kml"), ["KML"], "never LIBKML (network links)");
        assert!(drivers("zip").contains(&"ESRI Shapefile"));
        for (_, d) in FORMATS {
            assert!(!d.iter().any(|d| d.contains("VRT") || *d == "LIBKML"));
        }
        assert_eq!(extension("s.shp"), None, "a shapefile goes zipped");
        assert_eq!(extension("photo.png"), None);
        assert_eq!(extension("noext"), None);
        assert!(drivers("png").is_empty());
    }

    #[test]
    fn zipped_files_are_read_through_vsizip() {
        let p = Path::new("/up/a.zip");
        assert_eq!(source_path(p, "zip"), "/vsizip//up/a.zip");
        assert_eq!(source_path(Path::new("/up/a.gpkg"), "gpkg"), "/up/a.gpkg");
    }

    #[test]
    fn picks_the_first_layer_with_features() {
        let crs = json!({ "wkt": "GEOGCRS[…]" });
        let info = json!({ "layers": [
            { "name": "empty", "featureCount": 0, "geometryFields": [{ "coordinateSystem": crs }] },
            { "name": "rivers", "featureCount": 3, "geometryFields": [{ "coordinateSystem": crs }] },
            { "name": "-opt", "featureCount": 2 },
            { "name": "lakes", "featureCount": -1, "geometryFields": [{ "coordinateSystem": crs }] },
        ]});
        assert_eq!(
            pick_layer(&info),
            Some(Picked {
                name: "rivers".into(),
                spatial: true,
                has_crs: true,
                ignored: vec!["lakes".into()]
            })
        );
        assert_eq!(pick_layer(&json!({ "layers": [] })), None);
        assert_eq!(pick_layer(&json!({})), None);
    }

    #[test]
    fn a_layer_without_coordinate_system_or_geometry_is_told() {
        let info = json!({ "layers": [{ "name": "pts", "featureCount": 1, "geometryFields": [{ "type": "Point" }] }] });
        let p = pick_layer(&info).expect("layer");
        assert!(p.spatial && !p.has_crs);
        // No geometry (a table, zipped or not): tabular.
        for table in [
            json!({ "layers": [{ "name": "t", "featureCount": 1 }] }),
            json!({ "layers": [{ "name": "t", "featureCount": 1, "geometryFields": [] }] }),
        ] {
            let p = pick_layer(&table).expect("layer");
            assert!(!p.spatial && p.has_crs);
        }
    }

    #[test]
    fn vector_arguments_restrict_drivers_reproject_and_stage() {
        let c = Conversion {
            conn: "PG:postgres://u@h/db",
            source: "/up/a.gpkg",
            drivers: &["GPKG"],
            layer: "rivers",
            table: "mx_t",
            tabular: false,
            source_srs: Some(2056),
            limit: 10,
        };
        let s = ogr2ogr_args(&c).join(" ");
        assert!(
            s.starts_with(
                "-f PostgreSQL PG:postgres://u@h/db -if GPKG /up/a.gpkg rivers -nln mx_t"
            ),
            "{s}"
        );
        for part in [
            "SCHEMA=upload_staging",
            "FID=gid",
            "GEOMETRY_NAME=geom",
            "-nlt PROMOTE_TO_MULTI",
            "-t_srs EPSG:4326",
            "-makevalid",
            "-s_srs EPSG:2056",
            "-limit 11",
        ] {
            assert!(s.contains(part), "{part} in {s}");
        }
        let csv = ogr2ogr_args(&Conversion { tabular: true, ..c }).join(" ");
        assert!(csv.contains("AUTODETECT_TYPE=YES"));
        assert!(
            !csv.contains("-t_srs") && !csv.contains("-s_srs") && !csv.contains("GEOMETRY_NAME")
        );
    }

    #[test]
    fn progress_is_the_last_percentage() {
        assert_eq!(last_progress("0...10...20..."), Some(20));
        assert_eq!(last_progress("90...100 - done.\n"), Some(100));
        assert_eq!(last_progress("Warning: x"), None);
    }

    #[test]
    fn the_password_stays_out_of_the_connection() {
        let t =
            Target::from_url("postgres://mapx:s%40cret@db:5432/mapx?sslmode=disable").expect("url");
        assert_eq!(t.conn(), "PG:postgres://mapx@db:5432/mapx?sslmode=disable");
        assert_eq!(t.password.as_deref(), Some("s@cret"));
        assert!(!format!("{t:?}").contains("cret"));
        let q = Target::from_url("postgres://mapx@db/mapx?password=s%26c&sslmode=require")
            .expect("url");
        assert_eq!(q.conn(), "PG:postgres://mapx@db/mapx?sslmode=require");
        assert_eq!(q.password.as_deref(), Some("s&c"));
        let only = Target::from_url("postgres://mapx@db/mapx?password=x").expect("url");
        assert_eq!(only.conn(), "PG:postgres://mapx@db/mapx");
        assert!(Target::from_url("mysql://a@b/c").is_err());
    }

    #[test]
    fn tails_stay_on_character_boundaries() {
        assert_eq!(tail("  abc  ", 10), "abc");
        assert_eq!(tail("ééé", 3), "é");
    }

    #[tokio::test]
    async fn outputs_are_read_into_bounded_buffers() {
        let big = vec![b'x'; 100_000];
        assert_eq!(read_tail(&big[..], 10).await.len(), 10);
        assert_eq!(
            read_limited(&big[..], 100_000).await.map(|v| v.len()),
            Some(100_000)
        );
        assert_eq!(read_limited(&big[..], 99_999).await, None);
    }
}
