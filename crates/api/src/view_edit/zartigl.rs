// SPDX-License-Identifier: GPL-3.0-or-later
//! The settings of a zartigl view (`vz`, docs/views.md, "Zartigl views"):
//! the options of `@fxi/zartigl` the view keeps, as its editor and style
//! window send them, replaced whole on a save:
//!
//! - `layer`: a catalog entry id or alias (required);
//! - `source`: `auto`, a source type or a source id;
//! - `timeRange`: `{trailing}` (an ISO 8601 duration) or `{start, end}`;
//! - `time`: an ISO 8601 date; `depth`: a number;
//! - `geoVideo`: `{autoplay, loop, stepsPerSecond}`;
//! - `style`: the zartigl layer style (`palette`, `reversePalette`,
//!   `renderMode`, `particles`, `raster`). Its parts follow the engine,
//!   which adds keys over time: they are checked by shape (numbers, flags,
//!   short words, a colour, a domain), not by name.
//!
//! The engine reads them in the browser; nothing here is ever run.

use serde_json::{Map, Value};

use crate::views::ViewRow;

const REFUSED: &str = "bad_zartigl";
/// A short word: an id, a palette, a mode, a colour.
const WORD_MAX: usize = 128;
/// Nesting of the style parts (`particles.backdrop.color`).
const DEPTH_MAX: usize = 2;
/// Keys of one style part at most.
const KEYS_MAX: usize = 32;
const RENDER_MODES: [&str; 3] = ["particles", "raster", "raster+particles"];

/// The settings as sent for a `vz` view; none sent, nothing changes; sent
/// for another type, refused.
pub(super) fn choice(current: &ViewRow, sent: &Value) -> Result<Option<Value>, &'static str> {
    if sent.is_null() {
        return Ok(None);
    }
    if current.kind != "vz" {
        return Err(REFUSED);
    }
    parse(sent).map(Some)
}

fn word(v: &Value) -> Result<&str, &'static str> {
    v.as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= WORD_MAX
                && s.bytes().all(|b| {
                    b.is_ascii_alphanumeric()
                        || matches!(b, b'-' | b'_' | b'.' | b':' | b'+' | b'#')
                })
        })
        .ok_or(REFUSED)
}

fn number(v: &Value) -> Result<f64, &'static str> {
    v.as_f64().filter(|f| f.is_finite()).ok_or(REFUSED)
}

/// An ISO 8601 date or duration: digits, letters of the format, separators.
fn iso(v: &Value) -> Result<&str, &'static str> {
    v.as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 40
                && s.bytes().all(|b| {
                    b.is_ascii_digit()
                        || matches!(
                            b,
                            b'P' | b'Y' | b'M' | b'W' | b'D' | b'T' | b'H' | b'S' | b'Z'
                        )
                        || matches!(b, b'-' | b':' | b'.' | b'+')
                })
        })
        .ok_or(REFUSED)
}

fn object(v: &Value) -> Result<&Map<String, Value>, &'static str> {
    v.as_object().ok_or(REFUSED)
}

/// Only `keys` in `v`.
fn only<'a>(v: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, &'static str> {
    let o = object(v)?;
    if o.keys().all(|k| keys.contains(&k.as_str())) {
        Ok(o)
    } else {
        Err(REFUSED)
    }
}

/// A part of the style: numbers, flags, short words, null, a two-number
/// domain, or a part of its own (as deep as `DEPTH_MAX`).
fn part(v: &Value, depth: usize) -> Result<(), &'static str> {
    let o = object(v)?;
    if o.len() > KEYS_MAX {
        return Err(REFUSED);
    }
    for (k, x) in o {
        word(&Value::String(k.clone()))?;
        match x {
            Value::Null | Value::Bool(_) => {}
            Value::Number(_) => {
                number(x)?;
            }
            Value::String(_) => {
                word(x)?;
            }
            Value::Array(a) => {
                if a.len() != 2 {
                    return Err(REFUSED);
                }
                for n in a {
                    number(n)?;
                }
            }
            Value::Object(_) if depth < DEPTH_MAX => part(x, depth + 1)?,
            Value::Object(_) => return Err(REFUSED),
        }
    }
    Ok(())
}

fn style(v: &Value) -> Result<(), &'static str> {
    let o = only(
        v,
        &[
            "palette",
            "reversePalette",
            "renderMode",
            "particles",
            "raster",
        ],
    )?;
    if let Some(p) = o.get("palette") {
        let p = word(p)?;
        if !p
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
        {
            return Err(REFUSED);
        }
    }
    if let Some(r) = o.get("reversePalette") {
        r.as_bool().ok_or(REFUSED)?;
    }
    if let Some(m) = o.get("renderMode") {
        if !RENDER_MODES.contains(&word(m)?) {
            return Err(REFUSED);
        }
    }
    for k in ["particles", "raster"] {
        if let Some(p) = o.get(k) {
            part(p, 1)?;
        }
    }
    Ok(())
}

fn time_range(v: &Value) -> Result<(), &'static str> {
    let o = only(v, &["trailing", "start", "end"])?;
    if o.is_empty() || (o.contains_key("trailing") && o.len() > 1) {
        return Err(REFUSED);
    }
    for x in o.values() {
        iso(x)?;
    }
    Ok(())
}

fn geo_video(v: &Value) -> Result<(), &'static str> {
    let o = only(v, &["autoplay", "loop", "stepsPerSecond"])?;
    for k in ["autoplay", "loop"] {
        if let Some(b) = o.get(k) {
            b.as_bool().ok_or(REFUSED)?;
        }
    }
    if let Some(s) = o.get("stepsPerSecond") {
        let s = number(s)?;
        if !(s > 0.0 && s <= 120.0) {
            return Err(REFUSED);
        }
    }
    Ok(())
}

/// The settings, checked; sent back as they came (every part is checked whole).
fn parse(sent: &Value) -> Result<Value, &'static str> {
    let o = only(
        sent,
        &[
            "layer",
            "source",
            "timeRange",
            "time",
            "depth",
            "geoVideo",
            "style",
        ],
    )?;
    word(o.get("layer").ok_or(REFUSED)?)?;
    if let Some(s) = o.get("source") {
        word(s)?;
    }
    if let Some(t) = o.get("timeRange") {
        time_range(t)?;
    }
    if let Some(t) = o.get("time") {
        iso(t)?;
    }
    if let Some(d) = o.get("depth") {
        number(d)?;
    }
    if let Some(g) = o.get("geoVideo") {
        geo_video(g)?;
    }
    if let Some(s) = o.get("style") {
        style(s)?;
    }
    Ok(sent.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_style_part_is_checked_by_shape() {
        assert!(
            part(
                &json!({ "opacity": 0.9, "colorDomain": [0, 1], "grade": "off" }),
                1
            )
            .is_ok()
        );
        assert!(
            part(
                &json!({ "backdrop": { "color": "#000", "enabled": true } }),
                1
            )
            .is_ok()
        );
        assert!(part(&json!({ "a": { "b": { "c": 1 } } }), 1).is_err());
        assert!(part(&json!({ "domain": [0, 1, 2] }), 1).is_err());
        assert!(part(&json!({ "text": "<b>" }), 1).is_err());
    }

    #[test]
    fn a_time_range_is_trailing_or_bounded() {
        assert!(time_range(&json!({ "trailing": "P1M" })).is_ok());
        assert!(time_range(&json!({ "start": "2025-01-01T00:00:00Z" })).is_ok());
        assert!(time_range(&json!({ "trailing": "P1M", "end": "2025-01-01" })).is_err());
        assert!(time_range(&json!({})).is_err());
    }
}
