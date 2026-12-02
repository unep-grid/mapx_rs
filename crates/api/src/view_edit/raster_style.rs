// SPDX-License-Identifier: GPL-3.0-or-later
//! The style of a hosted raster view (`vr`, docs/hosted.md, "Raster style"),
//! as sent by its style window. A mode says how it is drawn: one band
//! through a ramp (`continuous`), three bands as an image (`rgb`), or the
//! relief of an elevation band (`hillshade`, its ramp blended or not). Each
//! part is kept whatever the mode (switching back finds it), every key
//! written, so a save replaces the stored style whole. A style stored before
//! the modes (`band`) is read as `continuous`.

use serde_json::{Value, json};

/// Bands of a raster at most (upload/raster.rs).
const BANDS_MAX: u64 = 16;

const REFUSED: &str = "bad_style";

fn number(v: &Value) -> Option<f64> {
    v.as_f64().filter(|f| f.is_finite())
}

fn within(v: &Value, low: f64, high: f64) -> Result<f64, &'static str> {
    number(v)
        .filter(|f| (low..=high).contains(f))
        .ok_or(REFUSED)
}

fn band(v: &Value) -> Result<u64, &'static str> {
    v.as_u64()
        .filter(|b| (1..=BANDS_MAX).contains(b))
        .ok_or(REFUSED)
}

fn flag(v: &Value) -> Result<bool, &'static str> {
    v.as_bool().ok_or(REFUSED)
}

fn palette_id(v: &Value) -> Result<&str, &'static str> {
    v.as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 64
                && s.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
        })
        .ok_or(REFUSED)
}

/// A domain: two numbers in order (above zero on a log scale).
fn domain(min: &Value, max: &Value, log: bool) -> Result<(f64, f64), &'static str> {
    let (min, max) = (number(min).ok_or(REFUSED)?, number(max).ok_or(REFUSED)?);
    if min >= max || (log && min <= 0.0) {
        return Err(REFUSED);
    }
    Ok((min, max))
}

/// The ramp: band, domain, palette and its options.
fn ramp(sent: &Value) -> Result<Value, &'static str> {
    let log = flag(&sent["log"])?;
    let (min, max) = domain(&sent["min"], &sent["max"], log)?;
    let fade = match &sent["fade"] {
        Value::Null => Value::Null,
        f => {
            let (low, high) = (within(&f["low"], 0.0, 1.0)?, within(&f["high"], 0.0, 1.0)?);
            if low + high > 1.0 {
                return Err(REFUSED);
            }
            json!({ "low": low, "high": high })
        }
    };
    let nodata = match &sent["nodata"] {
        Value::Null => Value::Null,
        v => json!(number(v).ok_or(REFUSED)?),
    };
    Ok(json!({
        "band": band(&sent["band"])?,
        "min": min,
        "max": max,
        "palette": palette_id(&sent["palette"])?,
        "reverse": flag(&sent["reverse"])?,
        "log": log,
        "fade": fade,
        "nodata": nodata,
    }))
}

/// The image part: a band per channel, one stretch for the three.
fn rgb(sent: &Value) -> Result<Value, &'static str> {
    let bands = sent["bands"]
        .as_array()
        .filter(|b| b.len() == 3)
        .ok_or(REFUSED)?;
    let bands = bands.iter().map(band).collect::<Result<Vec<_>, _>>()?;
    let (min, max) = domain(&sent["min"], &sent["max"], false)?;
    Ok(json!({ "bands": bands, "min": min, "max": max }))
}

/// The relief part, of the ramp's band: sun position, vertical exaggeration, colours.
fn hillshade(sent: &Value) -> Result<Value, &'static str> {
    Ok(json!({
        "azimuth": within(&sent["azimuth"], 0.0, 360.0)?,
        "altitude": within(&sent["altitude"], 0.0, 90.0)?,
        "z": within(&sent["z"], 0.000_1, 1_000_000.0)?,
        "multi": flag(&sent["multi"])?,
        "blend": flag(&sent["blend"])?,
    }))
}

/// The style as stored, or `bad_style`.
///
/// # Errors
/// `bad_style`: an unknown mode; a band out of 1–16; an empty or reversed
/// domain, or a log scale over values not above zero; an opacity or fade
/// out of 0–1; a palette id not of `[a-z0-9_-]`; an image without three
/// bands; a sun out of the sky; a vertical exaggeration not above zero.
pub(super) fn parse(sent: &Value) -> Result<Value, &'static str> {
    let Some(mode @ ("continuous" | "rgb" | "hillshade")) = sent["mode"].as_str() else {
        return Err(REFUSED);
    };
    let mut out = ramp(sent)?;
    out["mode"] = json!(mode);
    out["opacity"] = json!(within(&sent["opacity"], 0.0, 1.0)?);
    out["rgb"] = rgb(&sent["rgb"])?;
    out["hillshade"] = hillshade(&sent["hillshade"])?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn style(mode: &str) -> Value {
        json!({ "mode": mode, "band": 1, "min": 0, "max": 100, "palette": "viridis",
                "reverse": false, "log": false, "fade": null, "nodata": null, "opacity": 0.8,
                "rgb": { "bands": [1, 2, 3], "min": 0, "max": 255 },
                "hillshade": { "azimuth": 315, "altitude": 45, "z": 1,
                               "multi": false, "blend": true } })
    }

    #[test]
    fn keeps_every_part_whatever_the_mode() {
        for mode in ["continuous", "rgb", "hillshade"] {
            let s = parse(&style(mode)).expect("style");
            assert_eq!(s["mode"], mode);
            assert_eq!(s["palette"], "viridis");
            assert_eq!(s["rgb"]["bands"], json!([1, 2, 3]));
            assert_eq!(s["hillshade"]["azimuth"], 315.0);
            assert_eq!(s["opacity"], 0.8);
        }
        let mut faded = style("continuous");
        faded["fade"] = json!({ "low": 0.1, "high": 0.2 });
        faded["nodata"] = json!(-9999);
        let s = parse(&faded).expect("style");
        assert_eq!(s["fade"]["high"], 0.2);
        assert_eq!(s["nodata"], -9999.0);
    }

    #[test]
    fn refuses_what_cannot_be_drawn() {
        let with = |path: &[&str], v: Value| {
            let mut s = style("continuous");
            let mut at = &mut s;
            for k in &path[..path.len() - 1] {
                at = &mut at[*k];
            }
            at[path[path.len() - 1]] = v;
            parse(&s)
        };
        let bad = Err("bad_style");
        assert_eq!(
            with(&["mode"], json!("band")),
            bad,
            "the old mode is read, not written"
        );
        assert_eq!(with(&["band"], json!(0)), bad);
        assert_eq!(with(&["band"], json!(17)), bad);
        assert_eq!(with(&["min"], json!(100)), bad);
        assert_eq!(with(&["log"], json!(true)), bad, "log over zero");
        assert_eq!(with(&["opacity"], json!(1.5)), bad);
        assert_eq!(with(&["palette"], json!("../x")), bad);
        assert_eq!(with(&["fade"], json!({ "low": 0.7, "high": 0.7 })), bad);
        assert_eq!(with(&["nodata"], json!("none")), bad);
        assert_eq!(with(&["rgb", "bands"], json!([1, 2])), bad);
        assert_eq!(with(&["rgb", "max"], json!(-1)), bad);
        assert_eq!(with(&["hillshade", "altitude"], json!(91)), bad);
        assert_eq!(with(&["hillshade", "azimuth"], json!(-1)), bad);
        assert_eq!(with(&["hillshade", "z"], json!(0)), bad);
        assert_eq!(with(&["hillshade"], Value::Null), bad);
        assert!(with(&["min"], json!(1)).is_ok());
    }
}
