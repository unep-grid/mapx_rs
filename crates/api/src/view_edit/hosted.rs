// SPDX-License-Identifier: GPL-3.0-or-later
//! The layer and the styled attribute of a `PMTiles` view (`vp`, docs/hosted.md,
//! "Views"): chosen among the vector layers of its archive's metadata, as
//! stored on its source at upload (`pmtiles.layers`). Sent as `hosted:
//! {layer, attribute}` (`attribute` null: one style for all).

use serde_json::{Map, Value, json};

use crate::views::ViewRow;

use super::sections::Checked;

/// A layer and an attribute of the archive, checked.
#[derive(Debug, PartialEq)]
pub(super) struct HostedChoice {
    layer: String,
    /// Name and type (`number`, `boolean`, `string`).
    attribute: Option<(String, &'static str)>,
    /// The kind of geometry of the layer, when the metadata says it.
    geometry: Option<String>,
}

/// The vector layers of the archive of a `vp` view (none: no hosted source).
pub(super) async fn layers_of(db: &sqlx::PgPool, row: &ViewRow) -> sqlx::Result<Value> {
    let Some(source) = row.data["source"]["id"]
        .as_str()
        .filter(|_| row.kind == "vp")
    else {
        return Ok(json!([]));
    };
    let layers = sqlx::query_scalar!(
        r#"select data -> 'pmtiles' -> 'layers' as "layers" from sources_current
           where source_id = $1 and type = 'pmtiles'"#,
        source
    )
    .fetch_optional(db)
    .await?;
    Ok(layers
        .flatten()
        .filter(Value::is_array)
        .unwrap_or(json!([])))
}

/// The bands of the COG of a `vr` view (`{bands, zoom}`; null: no hosted source).
pub(super) async fn cog_of(db: &sqlx::PgPool, row: &ViewRow) -> sqlx::Result<Value> {
    let Some(source) = row.data["source"]["id"]
        .as_str()
        .filter(|_| row.kind == "vr")
    else {
        return Ok(Value::Null);
    };
    let cog = sqlx::query_scalar!(
        r#"select data -> 'cog' as "cog" from sources_current
           where source_id = $1 and type = 'cog'"#,
        source
    )
    .fetch_optional(db)
    .await?;
    Ok(cog.flatten().unwrap_or(Value::Null))
}

/// The choice as sent (None: not sent), checked against the archive.
pub(super) async fn hosted_choice(
    db: &sqlx::PgPool,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<HostedChoice>, Checked> {
    if sent.is_null() {
        return Ok(None);
    }
    if current.kind != "vp" {
        return Err(Checked::Refused("bad_source"));
    }
    let layers = layers_of(db, current).await?;
    choose(&layers, sent).map(Some).map_err(Checked::Refused)
}

/// `sent` against `layers` (`[{id, geometry, fields: {name: type}}]`).
fn choose(layers: &Value, sent: &Value) -> Result<HostedChoice, &'static str> {
    let wanted = sent["layer"].as_str().ok_or("bad_source")?;
    let layer = layers
        .as_array()
        .into_iter()
        .flatten()
        .find(|l| l["id"] == wanted)
        .ok_or("bad_source")?;
    let attribute = match &sent["attribute"] {
        Value::Null => None,
        Value::String(name) => {
            let kind = layer["fields"][name.as_str()]
                .as_str()
                .ok_or("bad_attribute")?;
            // Field types of `vector_layers`: Number, Boolean, String (mixed: String).
            let kind = match kind {
                "Number" => "number",
                "Boolean" => "boolean",
                _ => "string",
            };
            Some((name.clone(), kind))
        }
        _ => return Err("bad_attribute"),
    };
    Ok(HostedChoice {
        layer: wanted.to_owned(),
        attribute,
        geometry: layer["geometry"].as_str().map(str::to_owned),
    })
}

fn object(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

/// The keys of `data` the choice sets: `source.layer`, `attribute`,
/// `geometry.type`; another layer or attribute starts from an empty style
/// (as a vector source change).
pub(super) fn hosted_patch(base: &Value, c: &HostedChoice) -> Map<String, Value> {
    let layer_changed = base["source"]["layer"].as_str() != Some(c.layer.as_str());
    let attribute_changed =
        base["attribute"]["name"].as_str() != c.attribute.as_ref().map(|(n, _)| n.as_str());
    let mut out = Map::new();
    let mut source = object(&base["source"]);
    source.insert("layer".into(), json!(c.layer));
    out.insert("source".into(), Value::Object(source));
    match &c.attribute {
        Some((name, kind)) => {
            out.insert("attribute".into(), json!({ "name": name, "type": kind }));
        }
        None => {
            out.insert("attribute".into(), json!({}));
        }
    }
    let mut geometry = object(&base["geometry"]);
    match &c.geometry {
        Some(g) => geometry.insert("type".into(), json!(g)),
        None => geometry.remove("type"),
    };
    out.insert("geometry".into(), Value::Object(geometry));
    if layer_changed || attribute_changed {
        out.insert("style".into(), json!({}));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layers() -> Value {
        json!([
            { "id": "lakes", "geometry": "polygon", "fields": { "name": "String", "depth": "Number" } },
            { "id": "rivers", "geometry": null, "fields": {} },
        ])
    }

    #[test]
    fn a_layer_and_one_of_its_fields() {
        let c = choose(
            &layers(),
            &json!({ "layer": "lakes", "attribute": "depth" }),
        )
        .expect("ok");
        assert_eq!(
            c,
            HostedChoice {
                layer: "lakes".into(),
                attribute: Some(("depth".into(), "number")),
                geometry: Some("polygon".into()),
            }
        );
        let none = choose(&layers(), &json!({ "layer": "rivers", "attribute": null })).expect("ok");
        assert_eq!(none.attribute, None);
        assert_eq!(none.geometry, None);
    }

    #[test]
    fn other_layers_and_fields_are_refused() {
        let l = layers();
        assert_eq!(choose(&l, &json!({ "layer": "roads" })), Err("bad_source"));
        assert_eq!(choose(&l, &json!({})), Err("bad_source"));
        assert_eq!(
            choose(&l, &json!({ "layer": "lakes", "attribute": "area" })),
            Err("bad_attribute")
        );
        assert_eq!(
            choose(&l, &json!({ "layer": "lakes", "attribute": 3 })),
            Err("bad_attribute")
        );
    }

    #[test]
    fn another_attribute_starts_from_an_empty_style() {
        let base = json!({
            "source": { "type": "pmtiles", "id": "s", "layer": "lakes" },
            "attribute": { "name": "name", "type": "string" },
            "geometry": { "type": "polygon", "extent": { "lng1": 0 } },
            "style": { "rules": [{ "value": "a" }] },
        });
        let same =
            choose(&layers(), &json!({ "layer": "lakes", "attribute": "name" })).expect("ok");
        let p = hosted_patch(&base, &same);
        assert!(p.get("style").is_none());
        assert_eq!(p["source"]["id"], "s");
        assert_eq!(p["geometry"]["extent"]["lng1"], 0);
        let other = choose(
            &layers(),
            &json!({ "layer": "lakes", "attribute": "depth" }),
        )
        .expect("ok");
        let p = hosted_patch(&base, &other);
        assert_eq!(p["style"], json!({}));
        assert_eq!(p["attribute"], json!({ "name": "depth", "type": "number" }));
        let rivers = choose(&layers(), &json!({ "layer": "rivers" })).expect("ok");
        let p = hosted_patch(&base, &rivers);
        assert_eq!(p["source"]["layer"], "rivers");
        assert_eq!(p["attribute"], json!({}));
        assert!(p["geometry"].get("type").is_none());
    }
}
