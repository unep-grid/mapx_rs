// SPDX-License-Identifier: GPL-3.0-or-later
//! The source of a vector view (docs/views.md, "Editing a view", section
//! Source; legacy source picker in "readable" mode and `mxUpdateDefViewVt`):
//!
//! - the sources an editor may pick: vector sources of the view's project
//!   whose layer exists, that the caller edited, or reads by a group of
//!   their role or by id (legacy `getSourcesListByRoles`); join sources come
//!   when tiles draw them;
//! - a source's geometry (`mapx_source_geometry`: the most frequent kind and
//!   its count) and attributes (its columns but `gid`, geometry columns and
//!   the legacy `_mx…` columns), typed as number or string;
//! - the patch of the view document: `source.layerInfo`, `attribute`
//!   (`name`, `type`, `names`), `geometry.type`; the style is reset when the
//!   layer or the attribute changes (legacy), sprites off for lines.

use serde_json::{Map, Value, json};
use sqlx::PgPool;

use crate::authz::Role;

/// The kinds of source an editor picks: a vector layer (vector views) or
/// external metadata (raster and custom code views).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SourceKind {
    Vector,
    External,
}

impl SourceKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Vector => "vector",
            Self::External => "external",
        }
    }
}

/// Reader groups that a role matches (legacy user groups).
fn groups(role: Role) -> Vec<String> {
    let mut g = vec!["public"];
    if role >= Role::Member {
        g.push("members");
    }
    if role >= Role::Publisher {
        g.push("publishers");
    }
    if role >= Role::Admin {
        g.push("admins");
    }
    g.into_iter().map(str::to_owned).collect()
}

/// What to find among the sources a caller may pick.
pub(crate) struct SourceQuery<'a> {
    /// Held by the id or a title (lower case; empty: any).
    pub text: &'a str,
    /// Only these ids (still readable).
    pub ids: Option<&'a [String]>,
    pub limit: i64,
    pub kind: SourceKind,
}

/// `{id, title}` of the sources the caller may pick in `project` that match
/// `q`: at most `q.limit`, by title.
pub(crate) async fn readable(
    db: &PgPool,
    project: &str,
    user: i64,
    role: Role,
    q: SourceQuery<'_>,
) -> sqlx::Result<Vec<Value>> {
    let SourceQuery {
        text,
        ids,
        limit,
        kind,
    } = q;
    sqlx::query_scalar!(
        r#"select jsonb_build_object('id', s.source_id, 'title',
                    coalesce(s.data #> '{meta,text,title}', '{}'::jsonb)) as "s!"
           from sources_current s
           where s.type = $7 and s.project_id = $1
             -- a vector source draws its layer; an external one holds metadata only
             and ($7 <> 'vector' or to_regclass(format('layers.%I', s.source_id)) is not null)
             and (s.editor_id = $2
                  or s.readers::text[] && $3::text[]
                  or s.editor_groups::text[] && $3::text[]
                  or exists (select 1 from source_version_readers r
                             where r.version_id = s.id and r.user_id = $2)
                  or exists (select 1 from source_version_editors e
                             where e.version_id = s.id and e.user_id = $2))
             and ($5::text[] is null or s.source_id = any($5))
             and ($4 = '' or strpos(lower(s.source_id), $4) > 0
                  or exists (select 1 from jsonb_each_text(s.data #> '{meta,text,title}') t
                             where strpos(lower(t.value), $4) > 0))
           order by coalesce(nullif(s.data #>> '{meta,text,title,en}', ''), s.source_id), s.source_id
           limit $6"#,
        project,
        user,
        &groups(role),
        text,
        ids,
        limit,
        kind.as_str(),
    )
    .fetch_all(db)
    .await
}

/// `{geometry: {kind, count} | null, attributes: [{name, type}]}` of a
/// source layer, or None when its table is missing.
pub(crate) async fn info(db: &PgPool, source: &str) -> sqlx::Result<Option<Value>> {
    if !source_id_ok(source) {
        return Ok(None);
    }
    let geometry = sqlx::query_scalar!("select mapx_source_geometry($1)", source)
        .fetch_one(db)
        .await?;
    let columns = sqlx::query!(
        r#"select c.column_name as "name!", c.data_type as "kind!"
           from information_schema.columns c
           where c.table_schema = 'layers' and c.table_name = $1
             and c.column_name !~ '^_mx' and c.udt_name <> 'geometry'
           order by c.ordinal_position"#,
        source
    )
    .fetch_all(db)
    .await?;
    if geometry.is_none() && columns.is_empty() {
        return Ok(None);
    }
    let has_user_column = columns.iter().any(|c| c.name != "gid");
    let attributes: Vec<Value> = columns
        .into_iter()
        .filter(|c| !has_user_column || c.name != "gid")
        .map(|c| json!({ "name": c.name, "type": attribute_type(&c.kind) }))
        .collect();
    Ok(Some(
        json!({ "geometry": geometry, "attributes": attributes }),
    ))
}

/// As the upload pipeline: numbers or strings.
fn attribute_type(data_type: &str) -> &'static str {
    match data_type {
        "smallint" | "integer" | "bigint" | "numeric" | "real" | "double precision" => "number",
        _ => "string",
    }
}

pub(crate) fn source_id_ok(id: &str) -> bool {
    (1..=63).contains(&id.len())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

/// A vector source chosen in the editor, as sent.
#[derive(Debug, PartialEq)]
pub(crate) struct SourceChoice {
    pub layer: String,
    pub attribute: String,
    /// Secondary attributes (popup, table, dashboard), in order.
    pub attributes: Vec<String>,
    pub mask: Option<String>,
    /// The kind of geometry drawn (point, line, polygon); None: as stored or the most frequent.
    pub geometry: Option<String>,
}

const MAX_ATTRIBUTES: usize = 200;
/// Kinds of geometry MapX views draw.
pub(crate) const KINDS: [&str; 3] = ["point", "line", "polygon"];

/// The `source` part of a save body: absent (not changed) or checked.
pub(crate) fn parse_choice(v: &Value) -> Result<Option<SourceChoice>, &'static str> {
    if v.is_null() {
        return Ok(None);
    }
    let id = |v: &Value| v.as_str().filter(|s| source_id_ok(s)).map(str::to_owned);
    let layer = id(&v["layer"]).ok_or("bad_source")?;
    let attribute = v["attribute"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 63)
        .ok_or("bad_attribute")?
        .to_owned();
    let list = match &v["attributes"] {
        Value::Null => &[][..],
        Value::Array(a) => a.as_slice(),
        _ => return Err("bad_attribute"),
    };
    if list.len() > MAX_ATTRIBUTES {
        return Err("too_many");
    }
    let mut attributes: Vec<String> = Vec::new();
    for a in list {
        let a = a
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 63)
            .ok_or("bad_attribute")?;
        if a != attribute && !attributes.iter().any(|x| x == a) {
            attributes.push(a.to_owned());
        }
    }
    let mask = if v["mask"].is_null() {
        None
    } else {
        Some(id(&v["mask"]).ok_or("bad_source")?)
    };
    if mask.as_deref() == Some(layer.as_str()) {
        return Err("bad_source");
    }
    let geometry = match &v["geometry"] {
        Value::Null => None,
        g => Some(
            g.as_str()
                .filter(|k| KINDS.contains(k))
                .ok_or("bad_geometry")?
                .to_owned(),
        ),
    };
    Ok(Some(SourceChoice {
        layer,
        attribute,
        attributes,
        mask,
        geometry,
    }))
}

/// A choice checked against its layer: the attribute's type and the kind
/// of geometry, read from the layer.
#[derive(Debug)]
pub(crate) struct VectorSet {
    pub choice: SourceChoice,
    pub attribute_type: String,
    pub geometry: String,
}

fn object(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

/// The keys of `data` a vector source sets, from the stored document.
pub(crate) fn vector_patch(base: &Value, set: &VectorSet) -> Map<String, Value> {
    let c = &set.choice;
    let layer_changed = base["source"]["layerInfo"]["name"].as_str() != Some(c.layer.as_str());
    let attribute_changed = base["attribute"]["name"].as_str() != Some(c.attribute.as_str());

    let mut source = object(&base["source"]);
    source.insert("type".into(), json!("vector"));
    let mut layer_info = object(&base["source"]["layerInfo"]);
    layer_info.insert("name".into(), json!(c.layer));
    layer_info.insert("maskName".into(), json!(c.mask));
    source.insert("layerInfo".into(), Value::Object(layer_info));
    if layer_changed {
        // Credits of another source.
        source.remove("attribution");
    }

    let mut attribute = object(&base["attribute"]);
    if layer_changed || attribute_changed {
        // A summary of other values.
        attribute.remove("table");
    }
    let names: Vec<&str> = std::iter::once(c.attribute.as_str())
        .chain(c.attributes.iter().map(String::as_str))
        .collect();
    attribute.insert("name".into(), json!(c.attribute));
    attribute.insert("type".into(), json!(set.attribute_type));
    attribute.insert("names".into(), json!(names));

    let mut geometry = object(&base["geometry"]);
    geometry.insert("type".into(), json!(set.geometry));
    if layer_changed {
        // The extent of another layer.
        geometry.remove("extent");
    }

    let mut style = if layer_changed || attribute_changed {
        Map::new()
    } else {
        object(&base["style"])
    };
    if set.geometry == "line" {
        style.insert("spriteEnable".into(), json!(false));
    }

    let mut out = Map::new();
    out.insert("source".into(), Value::Object(source));
    out.insert("attribute".into(), Value::Object(attribute));
    out.insert("geometry".into(), Value::Object(geometry));
    out.insert("style".into(), Value::Object(style));
    out
}

#[cfg(test)]
mod tests {
    use super::{SourceChoice, VectorSet, parse_choice, vector_patch};
    use serde_json::{Value, json};

    fn choice() -> SourceChoice {
        SourceChoice {
            layer: "mx_lakes".into(),
            attribute: "depth".into(),
            attributes: vec!["name".into()],
            mask: None,
            geometry: None,
        }
    }

    #[test]
    fn a_choice_is_checked_and_deduplicated() {
        let c = parse_choice(&json!({
            "layer": "mx_lakes", "attribute": "depth", "attributes": ["name", "depth", "name"],
            "mask": "mx_zone",
        }))
        .expect("valid")
        .expect("some");
        assert_eq!(c.attributes, ["name"]);
        assert_eq!(c.mask.as_deref(), Some("mx_zone"));
        assert_eq!(parse_choice(&Value::Null), Ok(None));
        for bad in [
            json!({ "layer": "../x", "attribute": "a" }),
            json!({ "layer": "mx_a", "attribute": "" }),
            json!({ "layer": "mx_a", "attribute": "a", "mask": "mx_a" }),
            json!({ "layer": "mx_a", "attribute": "a", "attributes": [3] }),
        ] {
            assert!(parse_choice(&bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_same_layer_keeps_the_rest_another_resets_what_it_owned() {
        let base = json!({
            "source": { "type": "vector", "allowDownload": true, "attribution": "<a>x</a>",
                        "layerInfo": { "name": "mx_lakes", "maskName": null, "other": 1 } },
            "attribute": { "name": "depth", "type": "number", "names": ["depth"], "table": [1] },
            "geometry": { "type": "polygon", "extent": { "lng1": 0 } },
            "style": { "rules": [1] },
        });
        let set = |layer: &str, attribute: &str, geometry: &str| VectorSet {
            choice: SourceChoice {
                layer: layer.into(),
                attribute: attribute.into(),
                ..choice()
            },
            attribute_type: "number".into(),
            geometry: geometry.into(),
        };
        // Same layer and attribute: style, extent, summary and credits kept.
        let p = vector_patch(&base, &set("mx_lakes", "depth", "polygon"));
        assert_eq!(p["style"], json!({ "rules": [1] }));
        assert_eq!(
            p["geometry"],
            json!({ "type": "polygon", "extent": { "lng1": 0 } })
        );
        assert_eq!(p["attribute"]["table"], json!([1]));
        assert_eq!(p["attribute"]["names"], json!(["depth", "name"]));
        assert_eq!(p["source"]["allowDownload"], json!(true));
        assert_eq!(p["source"]["attribution"], json!("<a>x</a>"));
        assert_eq!(p["source"]["layerInfo"]["other"], json!(1));
        // Another attribute: the style and the summary go.
        let p = vector_patch(&base, &set("mx_lakes", "name", "polygon"));
        assert_eq!(p["style"], json!({}));
        assert!(p["attribute"].get("table").is_none());
        // Another layer: its extent and credits go too; lines without sprites.
        let p = vector_patch(&base, &set("mx_rivers", "depth", "line"));
        assert_eq!(p["geometry"], json!({ "type": "line" }));
        assert!(p["source"].get("attribution").is_none());
        assert_eq!(p["source"]["allowDownload"], json!(true));
        assert_eq!(p["style"], json!({ "spriteEnable": false }));
    }
}
