// SPDX-License-Identifier: GPL-3.0-or-later
//! The source of a raster view (docs/views.md, "Editing a view", section
//! Raster; legacy `view_edit.R` "raster tile specific" and the raster URL
//! editor): tile and legend URLs (WMS or WMTS, any tile template MapLibre
//! reads), tile size, the mirror flag, legend titles and the external
//! metadata source. URLs are checked as text only: http(s), no credentials,
//! bounded; the server never fetches them (the editor tests them in the
//! browser, as images).

use serde_json::{Map, Value, json};

const URL_MAX: usize = 4000;
const TITLE_MAX: usize = 300;

/// A raster source as sent.
#[derive(Debug, PartialEq)]
pub(crate) struct RasterChoice {
    pub tiles: String,
    pub legend: Option<String>,
    pub tile_size: u16,
    pub use_mirror: bool,
    pub legend_titles: Map<String, Value>,
    pub metadata_id: Option<String>,
}

/// An http(s) URL, placeholders (`{bbox-epsg-3857}`, `{x}`…) allowed, no
/// user or password, no spaces or control characters.
/// Parsed as browsers do (WHATWG, the `url` crate), placeholders filled in
/// first; backslashes refused outright (browsers read them as slashes).
pub(crate) fn url_ok(url: &str) -> bool {
    if url.len() > URL_MAX
        || url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return false;
    }
    let filled = fill_placeholders(url);
    let Ok(parsed) = url::Url::parse(&filled) else {
        return false;
    };
    matches!(parsed.scheme(), "http" | "https")
        && parsed.host_str().is_some_and(|h| !h.is_empty())
        && parsed.username().is_empty()
        && parsed.password().is_none()
        // The scheme as typed: a template always starts with it.
        && (url.get(..8).is_some_and(|p| p.eq_ignore_ascii_case("https://"))
            || url.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("http://")))
}

/// `{name}` placeholders (`{bbox-epsg-3857}`, `{z}`…) as `0`, for parsing.
fn fill_placeholders(url: &str) -> String {
    let mut out = String::with_capacity(url.len());
    let mut rest = url;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        if let Some(close) = rest[open..].find('}') {
            out.push('0');
            rest = &rest[open + close + 1..];
        } else {
            out.push_str(&rest[open..]);
            rest = "";
        }
    }
    out.push_str(rest);
    out
}

/// The `raster` part of a save body: absent (not changed) or checked.
pub(crate) fn parse_choice(v: &Value) -> Result<Option<RasterChoice>, &'static str> {
    if v.is_null() {
        return Ok(None);
    }
    let tiles = v["tiles"]
        .as_str()
        .map(str::trim)
        .filter(|u| url_ok(u))
        .ok_or("bad_tiles")?
        .to_owned();
    let legend = match &v["legend"] {
        Value::Null => None,
        Value::String(s) if s.trim().is_empty() => None,
        Value::String(s) if url_ok(s.trim()) => Some(s.trim().to_owned()),
        _ => return Err("bad_legend"),
    };
    let tile_size = match &v["tileSize"] {
        Value::Null => 512,
        n if n.as_u64() == Some(256) => 256,
        n if n.as_u64() == Some(512) => 512,
        _ => return Err("bad_tile_size"),
    };
    let use_mirror = match &v["useMirror"] {
        Value::Null => false,
        Value::Bool(b) => *b,
        _ => return Err("bad_mirror"),
    };
    let mut legend_titles = Map::new();
    if let Some(obj) = v["legendTitles"].as_object() {
        for (tag, text) in obj {
            let text = text.as_str().ok_or("bad_text")?.trim();
            if tag.is_empty()
                || tag.len() > 12
                || !tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            {
                return Err("bad_language");
            }
            if text.chars().count() > TITLE_MAX {
                return Err("too_long");
            }
            if !text.is_empty() {
                legend_titles.insert(tag.clone(), json!(text));
            }
        }
    } else if !v["legendTitles"].is_null() {
        return Err("bad_text");
    }
    let metadata_id = match &v["metadataId"] {
        Value::Null => None,
        Value::String(s) if crate::view_source::source_id_ok(s) => Some(s.clone()),
        _ => return Err("bad_metadata"),
    };
    Ok(Some(RasterChoice {
        tiles,
        legend,
        tile_size,
        use_mirror,
        legend_titles,
        metadata_id,
    }))
}

/// The `source` of a raster view from the stored one: the keys it owns set,
/// the others kept; `meta` dropped when the metadata source is set (legacy:
/// the external source holds it).
pub(crate) fn raster_patch(base: &Value, c: &RasterChoice) -> Map<String, Value> {
    let mut source = base["source"].as_object().cloned().unwrap_or_default();
    source.insert("type".into(), json!("raster"));
    // The same first template: the stored list stays (other servers kept);
    // another one: twice, as legacy (two "servers" for the same URL).
    if base["source"]["tiles"][0].as_str() != Some(c.tiles.as_str()) {
        source.insert("tiles".into(), json!([c.tiles, c.tiles]));
    }
    source.insert("legend".into(), json!(c.legend.as_deref().unwrap_or("")));
    source.insert("tileSize".into(), json!(c.tile_size));
    source.insert("useMirror".into(), json!(c.use_mirror));
    source.insert(
        "legendTitles".into(),
        Value::Object(c.legend_titles.clone()),
    );
    match &c.metadata_id {
        Some(id) => {
            source.insert("metadataId".into(), json!(id));
            source.remove("meta");
        }
        None => {
            source.remove("metadataId");
        }
    }
    let mut out = Map::new();
    out.insert("source".into(), Value::Object(source));
    out
}

#[cfg(test)]
mod tests {
    use super::{parse_choice, raster_patch, url_ok};
    use serde_json::json;

    #[test]
    fn urls_are_http_without_credentials() {
        for ok in [
            "https://maps.example.org/wms?service=WMS&bbox={bbox-epsg-3857}",
            "http://tiles.example.org/{z}/{x}/{y}.png",
        ] {
            assert!(url_ok(ok), "{ok}");
        }
        for bad in [
            "javascript:alert(1)",
            "ftp://x.org/a",
            "https://user:pw@x.org/a",
            // (`https:///host` is `https://host/` to a browser too: accepted.)
            "https://x.org/a b",
            "x.org/a",
            "https:\\\\x.org/a",
            "https://x.org\\@evil.org/a",
            "https://:80/a",
            "//x.org/a",
        ] {
            assert!(!url_ok(bad), "{bad}");
        }
    }

    #[test]
    fn a_raster_choice_is_checked() {
        let c = parse_choice(&json!({
            "tiles": " https://x.org/wms?bbox={bbox-epsg-3857} ",
            "legend": "",
            "tileSize": 256,
            "useMirror": true,
            "legendTitles": { "en": " Cover ", "fr": "" },
            "metadataId": "mx_meta",
        }))
        .expect("valid")
        .expect("some");
        assert_eq!(c.tiles, "https://x.org/wms?bbox={bbox-epsg-3857}");
        assert_eq!(c.legend, None);
        assert_eq!(c.tile_size, 256);
        assert_eq!(
            serde_json::Value::Object(c.legend_titles.clone()),
            json!({ "en": "Cover" })
        );
        for (key, value, code) in [
            ("tiles", json!("ftp://x"), "bad_tiles"),
            ("legend", json!("nope"), "bad_legend"),
            ("tileSize", json!(300), "bad_tile_size"),
            ("tileSize", json!(-1), "bad_tile_size"),
            ("tileSize", json!("256"), "bad_tile_size"),
            ("tileSize", json!(256.5), "bad_tile_size"),
            ("useMirror", json!("yes"), "bad_mirror"),
            ("metadataId", json!("../x"), "bad_metadata"),
            ("legendTitles", json!("x"), "bad_text"),
        ] {
            let mut b = json!({ "tiles": "https://x.org/t" });
            b[key] = value;
            assert_eq!(parse_choice(&b).err(), Some(code), "{key}");
        }
        let patch = raster_patch(
            &json!({ "source": { "type": "raster", "meta": { "x": 1 }, "other": 2 } }),
            &c,
        );
        assert_eq!(
            patch["source"],
            json!({ "type": "raster", "other": 2, "metadataId": "mx_meta",
                    "tiles": ["https://x.org/wms?bbox={bbox-epsg-3857}", "https://x.org/wms?bbox={bbox-epsg-3857}"],
                    "legend": "", "tileSize": 256, "useMirror": true,
                    "legendTitles": { "en": "Cover" } })
        );
    }
}
