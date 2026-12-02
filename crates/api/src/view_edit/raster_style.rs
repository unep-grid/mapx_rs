// SPDX-License-Identifier: GPL-3.0-or-later
//! The style of a hosted raster view (`vr`, docs/hosted.md, "Raster style"),
//! as sent by its style window: an image drawn as it is (`rgb`), or one band
//! coloured by a palette over a domain. Every key is written, optional ones
//! as null, so a save replaces the stored style whole.

use serde_json::{Map, Value, json};

/// Bands of a raster at most (upload/raster.rs).
const BANDS_MAX: u64 = 16;

fn number(v: &Value) -> Option<f64> {
    v.as_f64().filter(|f| f.is_finite())
}

fn unit(v: &Value) -> Option<f64> {
    number(v).filter(|f| (0.0..=1.0).contains(f))
}

fn palette_id(v: &Value) -> Option<&str> {
    v.as_str().filter(|s| {
        !s.is_empty()
            && s.len() <= 64
            && s.bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
    })
}

/// The style as stored, or `bad_style`.
///
/// # Errors
/// `bad_style`: an unknown mode, a band out of range, an empty or reversed
/// domain, a log scale over values not above zero, an opacity or fade out
/// of 0–1, a palette id not of `[a-z0-9_-]`.
pub(super) fn parse(sent: &Value) -> Result<Value, &'static str> {
    let refused = "bad_style";
    let opacity = unit(&sent["opacity"]).ok_or(refused)?;
    match sent["mode"].as_str() {
        Some("rgb") => Ok(json!({
            "mode": "rgb",
            "opacity": opacity,
            "band": null, "min": null, "max": null, "palette": null,
            "reverse": null, "log": null, "fade": null, "nodata": null,
        })),
        Some("band") => {
            let band = sent["band"]
                .as_u64()
                .filter(|b| (1..=BANDS_MAX).contains(b))
                .ok_or(refused)?;
            let (min, max) = (
                number(&sent["min"]).ok_or(refused)?,
                number(&sent["max"]).ok_or(refused)?,
            );
            if min >= max {
                return Err(refused);
            }
            let log = sent["log"].as_bool().ok_or(refused)?;
            if log && min <= 0.0 {
                return Err(refused);
            }
            let fade = match &sent["fade"] {
                Value::Null => Value::Null,
                f => {
                    let (low, high) = (
                        unit(&f["low"]).ok_or(refused)?,
                        unit(&f["high"]).ok_or(refused)?,
                    );
                    if low + high > 1.0 {
                        return Err(refused);
                    }
                    json!({ "low": low, "high": high })
                }
            };
            let nodata = match &sent["nodata"] {
                Value::Null => Value::Null,
                v => json!(number(v).ok_or(refused)?),
            };
            let mut out = Map::new();
            out.insert("mode".into(), json!("band"));
            out.insert("band".into(), json!(band));
            out.insert("min".into(), json!(min));
            out.insert("max".into(), json!(max));
            out.insert(
                "palette".into(),
                json!(palette_id(&sent["palette"]).ok_or(refused)?),
            );
            out.insert(
                "reverse".into(),
                json!(sent["reverse"].as_bool().ok_or(refused)?),
            );
            out.insert("log".into(), json!(log));
            out.insert("opacity".into(), json!(opacity));
            out.insert("fade".into(), fade);
            out.insert("nodata".into(), nodata);
            Ok(Value::Object(out))
        }
        _ => Err(refused),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn band() -> Value {
        json!({ "mode": "band", "band": 1, "min": 0, "max": 100, "palette": "viridis",
                "reverse": false, "log": false, "opacity": 0.8 })
    }

    #[test]
    fn keeps_a_band_style_with_every_key() {
        let s = parse(&band()).expect("style");
        assert_eq!(s["palette"], "viridis");
        assert_eq!(s["opacity"], 0.8);
        assert!(s["fade"].is_null() && s["nodata"].is_null());
        let mut faded = band();
        faded["fade"] = json!({ "low": 0.1, "high": 0.2 });
        faded["nodata"] = json!(-9999);
        let s = parse(&faded).expect("style");
        assert_eq!(s["fade"]["high"], 0.2);
        assert_eq!(s["nodata"], -9999.0);
    }

    #[test]
    fn an_image_clears_the_band_keys() {
        let s = parse(&json!({ "mode": "rgb", "opacity": 1 })).expect("style");
        assert_eq!(s["mode"], "rgb");
        assert!(s["palette"].is_null() && s["band"].is_null());
    }

    #[test]
    fn refuses_what_cannot_be_drawn() {
        let with = |k: &str, v: Value| {
            let mut s = band();
            s[k] = v;
            parse(&s)
        };
        assert_eq!(with("mode", json!("hillshade")), Err("bad_style"));
        assert_eq!(with("band", json!(0)), Err("bad_style"));
        assert_eq!(with("band", json!(17)), Err("bad_style"));
        assert_eq!(with("min", json!(100)), Err("bad_style"));
        assert_eq!(with("log", json!(true)), Err("bad_style"), "log over zero");
        assert_eq!(with("opacity", json!(1.5)), Err("bad_style"));
        assert_eq!(with("palette", json!("../x")), Err("bad_style"));
        assert_eq!(
            with("fade", json!({ "low": 0.7, "high": 0.7 })),
            Err("bad_style")
        );
        assert_eq!(with("nodata", json!("none")), Err("bad_style"));
        let mut log = band();
        log["min"] = json!(1);
        log["log"] = json!(true);
        assert!(parse(&log).is_ok());
    }
}
