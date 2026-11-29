// SPDX-License-Identifier: GPL-3.0-or-later
//! GDAL for uploads (docs/uploads.md, "Pipeline"): formats by extension, the
//! layer to read (`ogrinfo -json`), the `ogr2ogr` arguments and its progress.
//! Processes are spawned without a shell; the database password goes in the
//! environment (`PGPASSWORD`), never in the arguments.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde_json::Value;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

/// What a file is read as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// A vector file, zipped or not: a vector source and its view.
    Vector { zipped: bool },
    /// CSV: a tabular source, no geometry.
    Tabular,
}

/// File extensions read (legacy format list), lower case, without the dot.
const VECTOR_EXTENSIONS: [&str; 11] = [
    "gpkg", "geojson", "json", "topojson", "gml", "gpx", "kml", "sqlite", "db", "dxf", "zip",
];

/// The extension of `filename`, lower case, when it is one MapX reads.
#[must_use]
pub fn extension(filename: &str) -> Option<String> {
    let (_, ext) = filename.rsplit_once('.')?;
    let ext = ext.to_ascii_lowercase();
    (ext == "csv" || VECTOR_EXTENSIONS.contains(&ext.as_str())).then_some(ext)
}

/// How a file with extension `ext` (from [`extension`]) is read.
#[must_use]
pub fn kind(ext: &str) -> Kind {
    match ext {
        "csv" => Kind::Tabular,
        "zip" => Kind::Vector { zipped: true },
        _ => Kind::Vector { zipped: false },
    }
}

/// The GDAL name of the stored file.
#[must_use]
pub fn source_path(path: &Path, kind: Kind) -> String {
    let p = path.to_string_lossy();
    match kind {
        Kind::Vector { zipped: true } => format!("/vsizip/{p}"),
        _ => p.into_owned(),
    }
}

/// The layer to read and what was left aside.
#[derive(Debug, PartialEq, Eq)]
pub struct Picked {
    pub name: String,
    /// The layer has a coordinate system (or no geometry at all).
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
    let fields = first.get("geometryFields").and_then(Value::as_array);
    let has_crs = fields.is_none_or(|f| {
        f.iter().all(|g| {
            g.get("coordinateSystem")
                .is_some_and(|c| c.get("wkt").is_some() || c.get("projjson").is_some())
        })
    });
    Some(Picked {
        name: first.get("name").and_then(Value::as_str)?.to_owned(),
        has_crs,
        ignored: usable[1..]
            .iter()
            .filter_map(|l| l.get("name").and_then(Value::as_str).map(str::to_owned))
            .collect(),
    })
}

/// `ogr2ogr` arguments writing `layer` of `source` into `upload_staging.<table>`.
#[must_use]
pub fn ogr2ogr_args(
    conn: &str,
    source: &str,
    layer: &str,
    table: &str,
    kind: Kind,
    source_srs: Option<u32>,
) -> Vec<String> {
    let mut a: Vec<String> = [
        "-f",
        "PostgreSQL",
        conn,
        source,
        layer,
        "-nln",
        table,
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
    .iter()
    .map(|s| (*s).to_owned())
    .collect();
    match kind {
        Kind::Tabular => a.extend(["-oo".into(), "AUTODETECT_TYPE=YES".into()]),
        Kind::Vector { .. } => {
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
            if let Some(srs) = source_srs {
                a.extend(["-s_srs".into(), format!("EPSG:{srs}")]);
            }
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
    /// From a `postgres://` URL.
    ///
    /// # Errors
    /// Not a PostgreSQL URL.
    pub fn from_url(database_url: &str) -> Result<Self, String> {
        let mut url = url::Url::parse(database_url).map_err(|e| format!("database URL: {e}"))?;
        if !matches!(url.scheme(), "postgres" | "postgresql") {
            return Err("database URL: not postgres://".into());
        }
        let password = url.password().map(|p| {
            percent_encoding::percent_decode_str(p)
                .decode_utf8_lossy()
                .into_owned()
        });
        url.set_password(None)
            .map_err(|()| "database URL: no host".to_owned())?;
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
}

/// The end of a process output, at most `max` bytes, on a character boundary.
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

async fn read_all(mut r: impl AsyncRead + Unpin) -> String {
    let mut buf = Vec::new();
    let _ = r.read_to_end(&mut buf).await;
    String::from_utf8_lossy(&buf).into_owned()
}

/// `ogrinfo -json` on `source`.
///
/// # Errors
/// GDAL cannot open it, or the timeout.
pub async fn ogrinfo(source: &str, timeout: Duration) -> Result<Value, RunError> {
    let mut cmd = Command::new("ogrinfo");
    cmd.args(["-json", "-so", "-ro", "-nomd", source])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let run = async {
        let out = cmd
            .output()
            .await
            .map_err(|e| RunError::Failed(e.to_string()))?;
        if !out.status.success() {
            return Err(RunError::Failed(tail(
                &String::from_utf8_lossy(&out.stderr),
                2000,
            )));
        }
        serde_json::from_slice(&out.stdout).map_err(|e| RunError::Failed(e.to_string()))
    };
    tokio::time::timeout(timeout, run)
        .await
        .unwrap_or(Err(RunError::Timeout))
}

/// Runs `ogr2ogr` with `args` against `target`, calling `progress` with each new percentage.
///
/// # Errors
/// A failed run (the end of its error output), or the timeout.
pub async fn ogr2ogr(
    target: &Target,
    args: &[String],
    timeout: Duration,
    mut progress: impl FnMut(u8),
) -> Result<(), RunError> {
    let mut cmd = Command::new("ogr2ogr");
    cmd.args(args)
        .env("PGAPPNAME", "mapx-upload")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    match &target.password {
        Some(p) => cmd.env("PGPASSWORD", p),
        None => cmd.env_remove("PGPASSWORD"),
    };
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
        let errors = tokio::spawn(read_all(stderr));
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
            Err(RunError::Failed(tail(&errors, 2000)))
        }
    };
    tokio::time::timeout(timeout, run)
        .await
        .unwrap_or(Err(RunError::Timeout))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_legacy_formats_by_extension() {
        assert_eq!(extension("Rivers.GPKG").as_deref(), Some("gpkg"));
        assert_eq!(extension("a.b.geojson").as_deref(), Some("geojson"));
        assert_eq!(extension("t.csv").map(|e| kind(&e)), Some(Kind::Tabular));
        assert_eq!(
            extension("s.zip").map(|e| kind(&e)),
            Some(Kind::Vector { zipped: true })
        );
        assert_eq!(extension("s.shp"), None, "a shapefile goes zipped");
        assert_eq!(extension("photo.png"), None);
        assert_eq!(extension("noext"), None);
    }

    #[test]
    fn zipped_files_are_read_through_vsizip() {
        let p = Path::new("/up/a.zip");
        assert_eq!(
            source_path(p, Kind::Vector { zipped: true }),
            "/vsizip//up/a.zip"
        );
        assert_eq!(source_path(p, Kind::Vector { zipped: false }), "/up/a.zip");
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
                has_crs: true,
                ignored: vec!["lakes".into()]
            })
        );
        assert_eq!(pick_layer(&json!({ "layers": [] })), None);
        assert_eq!(pick_layer(&json!({})), None);
    }

    #[test]
    fn a_layer_without_coordinate_system_is_told() {
        let info = json!({ "layers": [{ "name": "pts", "featureCount": 1, "geometryFields": [{ "type": "Point" }] }] });
        assert!(!pick_layer(&info).expect("layer").has_crs);
        // No geometry (a table): nothing to place.
        let table = json!({ "layers": [{ "name": "t", "featureCount": 1 }] });
        assert!(pick_layer(&table).expect("layer").has_crs);
    }

    #[test]
    fn vector_arguments_reproject_and_stage() {
        let a = ogr2ogr_args(
            "PG:postgres://u@h/db",
            "/up/a.gpkg",
            "rivers",
            "mx_t",
            Kind::Vector { zipped: false },
            Some(2056),
        );
        let s = a.join(" ");
        assert!(
            s.starts_with("-f PostgreSQL PG:postgres://u@h/db /up/a.gpkg rivers -nln mx_t"),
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
        ] {
            assert!(s.contains(part), "{part} in {s}");
        }
        let csv =
            ogr2ogr_args("PG:x", "/up/t.csv", "t", "mx_t", Kind::Tabular, Some(2056)).join(" ");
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
        assert!(Target::from_url("mysql://a@b/c").is_err());
    }

    #[test]
    fn tails_stay_on_character_boundaries() {
        assert_eq!(tail("  abc  ", 10), "abc");
        assert_eq!(tail("ééé", 3), "é");
    }
}
