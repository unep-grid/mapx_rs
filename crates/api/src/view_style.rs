// SPDX-License-Identifier: GPL-3.0-or-later
//! The style of a vector view (`data.style`, legacy `schema_view_style.R`):
//! rules (numeric classes or categories), missing-value rule (`nulls`),
//! legend title (`titleLegend`), polygon border and zoom scaling settings,
//! and optional custom MapLibre layer JSON (`custom.json`).
//!
//! Validated on `PUT /projects/{project}/views/{view}` when the `"style"`
//! section is sent (vector views only).

use serde_json::{Map, Value, json};

const MAX_RULES: usize = 500;
const LABEL_MAX: usize = 300;
const SPRITE_MAX: usize = 128;
const CUSTOM_JSON_MAX: usize = 65_536;
const SIZE_MAX: f64 = 500.0;

/// A language tag as stored in legacy documents (`en`, `zh`, `pt-BR`).
fn tag_ok(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let first = parts.next().unwrap_or("");
    (2..=3).contains(&first.len())
        && first.chars().all(|c| c.is_ascii_lowercase())
        && parts.all(|p| (1..=8).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

fn hex_ok(s: &str) -> bool {
    let Some(hex) = s.strip_prefix('#') else {
        return false;
    };
    (hex.len() == 3 || hex.len() == 6) && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

fn sprite_ok(s: &str) -> bool {
    s.is_empty()
        || s == "none"
        || (s.len() <= SPRITE_MAX
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b':')))
}

fn finite(v: &Value) -> Option<f64> {
    v.as_f64().filter(|n| n.is_finite())
}

fn check_rule(raw: &Value, is_null_rule: bool) -> Result<Value, &'static str> {
    let obj = raw.as_object().ok_or("bad_style")?;
    let mut out = Map::new();

    // Value: required for regular rules; optional/empty for the null rule.
    match obj.get("value") {
        None | Some(Value::Null) if is_null_rule => {
            out.insert("value".into(), Value::String(String::new()));
        }
        Some(Value::Bool(b)) if !is_null_rule => {
            out.insert("value".into(), Value::Bool(*b));
        }
        Some(Value::Number(n)) if n.as_f64().is_some_and(f64::is_finite) => {
            out.insert("value".into(), Value::Number(n.clone()));
        }
        Some(Value::String(s)) => {
            if !is_null_rule && s.trim().is_empty() {
                return Err("bad_style");
            }
            if s.chars().count() > LABEL_MAX {
                return Err("bad_style");
            }
            out.insert("value".into(), Value::String(s.clone()));
        }
        _ => return Err("bad_style"),
    }

    // Optional upper bound for numeric classes.
    if !is_null_rule {
        match obj.get("value_to") {
            None | Some(Value::Null) => {}
            Some(v) => {
                let n = finite(v).ok_or("bad_style")?;
                out.insert("value_to".into(), json!(n));
            }
        }
    }

    // Color (required hex).
    let color = obj
        .get("color")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| hex_ok(s))
        .ok_or("bad_style")?;
    out.insert("color".into(), Value::String(color.to_owned()));

    // Opacity (0..=1).
    let opacity = obj
        .get("opacity")
        .and_then(finite)
        .filter(|n| (0.0..=1.0).contains(n))
        .ok_or("bad_style")?;
    out.insert("opacity".into(), json!(opacity));

    // Size (optional, 0..=SIZE_MAX).
    match obj.get("size") {
        None | Some(Value::Null) => {}
        Some(v) => {
            let n = finite(v)
                .filter(|n| (0.0..=SIZE_MAX).contains(n))
                .ok_or("bad_style")?;
            out.insert("size".into(), json!(n));
        }
    }

    // Sprite (optional icon/pattern name).
    match obj.get("sprite") {
        None | Some(Value::Null) => {}
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if !sprite_ok(trimmed) {
                return Err("bad_style");
            }
            if !trimmed.is_empty() && trimmed != "none" {
                out.insert("sprite".into(), Value::String(trimmed.to_owned()));
            }
        }
        _ => return Err("bad_style"),
    }

    // Multilingual labels (`label_<lang>`).
    for (k, v) in obj {
        if let Some(lang) = k.strip_prefix("label_") {
            if !tag_ok(lang) {
                return Err("bad_language");
            }
            if v.is_null() {
                continue;
            }
            let text = v.as_str().ok_or("bad_style")?;
            if text.chars().count() > LABEL_MAX {
                return Err("too_long");
            }
            if !text.trim().is_empty() {
                out.insert(k.clone(), Value::String(text.trim().to_owned()));
            }
        }
    }

    Ok(Value::Object(out))
}

fn check_i18n(v: &Value) -> Result<Map<String, Value>, &'static str> {
    let Some(obj) = v.as_object() else {
        return if v.is_null() {
            Ok(Map::new())
        } else {
            Err("bad_style")
        };
    };
    let mut out = Map::new();
    for (tag, text) in obj {
        if !tag_ok(tag) {
            return Err("bad_language");
        }
        if text.is_null() {
            continue;
        }
        let text = text.as_str().ok_or("bad_style")?;
        if text.chars().count() > LABEL_MAX {
            return Err("too_long");
        }
        if !text.trim().is_empty() {
            out.insert(tag.clone(), Value::String(text.trim().to_owned()));
        }
    }
    Ok(out)
}

fn check_zoom(v: &Value) -> Result<Value, &'static str> {
    let obj = v.as_object().ok_or("bad_style")?;
    let opt_num = |key: &str, default: f64| match obj.get(key) {
        None | Some(Value::Null) => Some(default),
        Some(val) => finite(val),
    };
    let zoom_min = opt_num("zoomMin", 0.0)
        .filter(|n| (0.0..=24.0).contains(n))
        .ok_or("bad_style")?;
    let zoom_max = opt_num("zoomMax", 22.0)
        .filter(|n| (0.0..=24.0).contains(n))
        .ok_or("bad_style")?;
    let factor_min = opt_num("sizeFactorZoomMin", 0.0)
        .filter(|n| (0.0..=100.0).contains(n))
        .ok_or("bad_style")?;
    let factor_max = opt_num("sizeFactorZoomMax", 0.0)
        .filter(|n| (0.0..=100.0).contains(n))
        .ok_or("bad_style")?;
    let exponent = opt_num("sizeFactorZoomExponent", 1.0)
        .filter(|n| (0.01..=10.0).contains(n))
        .ok_or("bad_style")?;
    Ok(json!({
        "zoomMin": zoom_min,
        "zoomMax": zoom_max,
        "sizeFactorZoomMin": factor_min,
        "sizeFactorZoomMax": factor_max,
        "sizeFactorZoomExponent": exponent,
    }))
}

fn check_border(v: &Value) -> Result<Value, &'static str> {
    let obj = v.as_object().ok_or("bad_style")?;
    let enable = match obj.get("enable") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        _ => return Err("bad_style"),
    };
    let auto = match obj.get("enableAutoColor") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        _ => return Err("bad_style"),
    };
    let opacity = match obj.get("opacity") {
        None | Some(Value::Null) => Some(0.5),
        Some(val) => finite(val),
    }
    .filter(|n| (0.0..=1.0).contains(n))
    .ok_or("bad_style")?;
    let color = match obj.get("color") {
        None | Some(Value::Null) => "#000000".to_owned(),
        Some(Value::String(s)) if hex_ok(s.trim()) => s.trim().to_owned(),
        _ => return Err("bad_style"),
    };
    Ok(json!({
        "enable": enable,
        "enableAutoColor": auto,
        "color": color,
        "opacity": opacity,
    }))
}

fn check_custom(v: &Value) -> Result<Option<Value>, &'static str> {
    if v.is_null() {
        return Ok(None);
    }
    let obj = v.as_object().ok_or("bad_style")?;
    let raw = match obj.get("json") {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::String(s)) => s,
        _ => return Err("bad_style"),
    };
    if raw.len() > CUSTOM_JSON_MAX {
        return Err("too_long");
    }
    if raw.trim().is_empty() {
        return Ok(None);
    }
    let parsed: Value = serde_json::from_str(raw).map_err(|_| "bad_custom_json")?;
    if !parsed.is_object() {
        return Err("bad_custom_json");
    }
    Ok(Some(json!({ "json": raw })))
}

fn optional_bool(obj: &Map<String, Value>, key: &str) -> Result<Option<bool>, &'static str> {
    match obj.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(b)) => Ok(Some(*b)),
        _ => Err("bad_style"),
    }
}

/// The `style` part of a save body: absent (not changed) or validated.
pub(crate) fn parse_style(v: &Value) -> Result<Option<Value>, &'static str> {
    if v.is_null() {
        return Ok(None);
    }
    let obj = v.as_object().ok_or("bad_style")?;
    let mut out = Map::new();

    // Rules.
    let rules_raw = match obj.get("rules") {
        None | Some(Value::Null) => &[][..],
        Some(Value::Array(a)) => a.as_slice(),
        _ => return Err("bad_style"),
    };
    if rules_raw.len() > MAX_RULES {
        return Err("too_many");
    }
    let mut rules = Vec::with_capacity(rules_raw.len());
    for r in rules_raw {
        rules.push(check_rule(r, false)?);
    }
    out.insert("rules".into(), Value::Array(rules));

    // Nulls (0 or 1 rule).
    if let Some(nulls_raw) = obj.get("nulls").filter(|n| !n.is_null()) {
        let arr = nulls_raw.as_array().ok_or("bad_style")?;
        if arr.len() > 1 {
            return Err("bad_style");
        }
        let mut nulls = Vec::with_capacity(arr.len());
        for r in arr {
            nulls.push(check_rule(r, true)?);
        }
        out.insert("nulls".into(), Value::Array(nulls));
    }

    for flag in [
        "hideNulls",
        "includeUpperBoundInInterval",
        "reverseLayer",
        "showSymbolLabel",
    ] {
        if let Some(b) = optional_bool(obj, flag)? {
            out.insert(flag.into(), Value::Bool(b));
        }
    }

    if let Some(z) = obj.get("zoomConfig").filter(|z| !z.is_null()) {
        out.insert("zoomConfig".into(), check_zoom(z)?);
    }
    if let Some(b) = obj.get("polygonBorderConfig").filter(|b| !b.is_null()) {
        out.insert("polygonBorderConfig".into(), check_border(b)?);
    }
    if let Some(t) = obj.get("titleLegend").filter(|t| !t.is_null()) {
        let titles = check_i18n(t)?;
        if !titles.is_empty() {
            out.insert("titleLegend".into(), Value::Object(titles));
        }
    }
    if let Some(c) = obj.get("custom")
        && let Some(checked) = check_custom(c)?
    {
        out.insert("custom".into(), checked);
    }

    Ok(Some(Value::Object(out)))
}

/// Keys of `data.style` the style window edits; the others (legacy `_sld`,
/// `_mapbox`, `spriteEnable`…) stay as stored.
const MANAGED_KEYS: [&str; 10] = [
    "rules",
    "nulls",
    "hideNulls",
    "includeUpperBoundInInterval",
    "reverseLayer",
    "showSymbolLabel",
    "zoomConfig",
    "polygonBorderConfig",
    "titleLegend",
    "custom",
];

/// Patch to merge into `view.data`: the style sent over `stored` (the stored
/// style, or the one a source change left).
pub(crate) fn style_patch(stored: &Value, style: &Value) -> Map<String, Value> {
    let mut merged: Map<String, Value> = stored
        .as_object()
        .map(|stored| {
            stored
                .iter()
                .filter(|(k, _)| !MANAGED_KEYS.contains(&k.as_str()))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect()
        })
        .unwrap_or_default();
    if let Some(sent) = style.as_object() {
        merged.extend(sent.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    let mut set = Map::new();
    set.insert("style".into(), Value::Object(merged));
    set
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_keeps_unmanaged_stored_keys() {
        let base = json!({ "style": {
            "_sld": "<xml/>", "spriteEnable": true, "rules": [{ "value": 1 }], "reverseLayer": true
        }});
        let sent = json!({ "rules": [] });
        let patch = style_patch(&base["style"], &sent);
        let style = &patch["style"];
        assert_eq!(style["_sld"], "<xml/>");
        assert_eq!(style["spriteEnable"], true);
        assert_eq!(style["rules"], json!([]));
        assert!(style.get("reverseLayer").is_none());
    }

    #[test]
    fn absent_style_is_none() {
        assert_eq!(parse_style(&Value::Null), Ok(None));
    }

    #[test]
    fn valid_full_style_round_trips() {
        let input = json!({
            "rules": [
                {
                    "value": 0,
                    "value_to": 50,
                    "color": "#2b83ba",
                    "opacity": 0.8,
                    "size": 6,
                    "sprite": "maki-circle-11",
                    "label_en": "Low",
                    "label_fr": "Bas"
                },
                {
                    "value": "all",
                    "color": "#fff",
                    "opacity": 1,
                    "sprite": "none"
                }
            ],
            "nulls": [
                {
                    "value": "",
                    "color": "#a9a9a9",
                    "opacity": 0.5,
                    "size": 2,
                    "label_en": "No data"
                }
            ],
            "hideNulls": false,
            "includeUpperBoundInInterval": true,
            "reverseLayer": false,
            "showSymbolLabel": true,
            "zoomConfig": {
                "zoomMin": 2,
                "zoomMax": 18,
                "sizeFactorZoomMin": 0.5,
                "sizeFactorZoomMax": 2,
                "sizeFactorZoomExponent": 1.2
            },
            "polygonBorderConfig": {
                "enable": true,
                "enableAutoColor": false,
                "color": "#222222",
                "opacity": 0.7
            },
            "titleLegend": { "en": "Density", "fr": "Densité" },
            "custom": { "json": "{\"enable\":false,\"type\":\"circle\"}" }
        });
        let parsed = parse_style(&input).expect("valid").expect("some");
        assert_eq!(parsed["rules"].as_array().expect("arr").len(), 2);
        assert_eq!(parsed["rules"][0]["sprite"], "maki-circle-11");
        assert!(parsed["rules"][1].get("sprite").is_none());
        assert_eq!(parsed["nulls"][0]["label_en"], "No data");
        assert_eq!(parsed["titleLegend"]["fr"], "Densité");
        assert_eq!(parsed["polygonBorderConfig"]["color"], "#222222");
    }

    #[test]
    fn rejects_bad_color_opacity_and_custom_json() {
        assert_eq!(
            parse_style(&json!({ "rules": [{ "value": 1, "color": "red", "opacity": 0.5 }] })),
            Err("bad_style")
        );
        assert_eq!(
            parse_style(&json!({ "rules": [{ "value": 1, "color": "#123456", "opacity": 1.5 }] })),
            Err("bad_style")
        );
        assert_eq!(
            parse_style(&json!({ "rules": [], "custom": { "json": "{not json" } })),
            Err("bad_custom_json")
        );
        assert_eq!(
            parse_style(&json!({ "rules": [], "custom": { "json": "[1,2]" } })),
            Err("bad_custom_json")
        );
    }

    #[test]
    fn rejects_empty_rule_value_and_bad_sprite() {
        assert_eq!(
            parse_style(&json!({ "rules": [{ "value": "  ", "color": "#fff", "opacity": 0.5 }] })),
            Err("bad_style")
        );
        assert_eq!(
            parse_style(
                &json!({ "rules": [{ "value": "a", "color": "#fff", "opacity": 0.5, "sprite": "../bad" }] })
            ),
            Err("bad_style")
        );
    }
}
