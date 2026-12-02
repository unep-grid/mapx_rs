// SPDX-License-Identifier: GPL-3.0-or-later
//! The sections of a view type as sent, checked against the stored view and the caller's rights:
//! source and style of a vector view, tiles of a raster view, code of a custom code view, metadata links.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::auth::store::User;
use crate::authz::Role;
use crate::view_raster::RasterChoice;
use crate::view_source::{SourceKind, SourceQuery, VectorSet};
use crate::views::ViewRow;

pub(super) enum Checked {
    Refused(&'static str),
    Failed(sqlx::Error),
}

impl From<sqlx::Error> for Checked {
    fn from(e: sqlx::Error) -> Self {
        Self::Failed(e)
    }
}

/// The source of a vector view as sent, checked (None: not sent, the client
/// sends it only when it changed): the layer and the mask are ones the
/// caller may pick now (legacy checked the selection at every save), the
/// layer has a geometry MapX draws, the attributes are its columns; the
/// attribute's type is read from the layer, the kind of geometry is the one
/// asked, else the stored one, else the most frequent, always one present.
pub(super) async fn vector_set(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<VectorSet>, Checked> {
    let Some(choice) = crate::view_source::parse_choice(sent).map_err(Checked::Refused)? else {
        return Ok(None);
    };
    if current.kind != "vt" {
        return Err(Checked::Refused("bad_source"));
    }
    // Choosing sources is for publishers (legacy source picker); a member
    // granted edit on a view edits its other fields.
    if role < Role::Publisher {
        return Err(Checked::Refused("bad_source"));
    }
    let picked: Vec<String> = [Some(&choice.layer), choice.mask.as_ref()]
        .into_iter()
        .flatten()
        .cloned()
        .collect();
    let ok = crate::view_source::readable(
        db,
        project,
        user.id,
        role,
        SourceQuery {
            text: "",
            ids: Some(&picked),
            limit: 2,
            kind: SourceKind::Vector,
        },
    )
    .await?;
    if ok.len() != picked.len() {
        return Err(Checked::Refused("bad_source"));
    }
    let layer = crate::view_source::info(db, &choice.layer)
        .await?
        .ok_or(Checked::Refused("bad_source"))?;
    let kinds: Vec<&str> = layer["geometry"]["kinds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|k| k["kind"].as_str())
        .collect();
    let same_layer =
        current.data["source"]["layerInfo"]["name"].as_str() == Some(choice.layer.as_str());
    let stored = current.data["geometry"]["type"]
        .as_str()
        .filter(|_| same_layer);
    let geometry = choice
        .geometry
        .as_deref()
        .or(stored)
        .filter(|k| kinds.contains(k))
        .or_else(|| kinds.first().copied())
        .ok_or(Checked::Refused("no_geometry"))?
        .to_owned();
    if choice.geometry.as_deref().is_some_and(|k| k != geometry) {
        // Asked for a kind the layer does not hold.
        return Err(Checked::Refused("bad_geometry"));
    }
    let types: BTreeMap<&str, &str> = layer["attributes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some((a["name"].as_str()?, a["type"].as_str()?)))
        .collect();
    let attribute_type = types
        .get(choice.attribute.as_str())
        .ok_or(Checked::Refused("bad_attribute"))?
        .to_string();
    if choice
        .attributes
        .iter()
        .any(|a| !types.contains_key(a.as_str()))
    {
        return Err(Checked::Refused("bad_attribute"));
    }
    if let Some(mask) = &choice.mask {
        let m = crate::view_source::info(db, mask).await?;
        if m.is_none_or(|m| m["geometry"]["kind"].as_str().is_none()) {
            return Err(Checked::Refused("bad_source"));
        }
    }
    Ok(Some(VectorSet {
        choice,
        attribute_type,
        geometry,
    }))
}

/// The source of a raster view as sent, checked (None: not sent): raster
/// views only, its metadata link checked (`metadata_link`).
pub(super) async fn raster_choice(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<RasterChoice>, Checked> {
    let Some(choice) = crate::view_raster::parse_choice(sent).map_err(Checked::Refused)? else {
        return Ok(None);
    };
    if current.kind != "rt" {
        return Err(Checked::Refused("bad_raster"));
    }
    metadata_link(
        db,
        project,
        user,
        role,
        current,
        choice.metadata_id.as_deref(),
    )
    .await?;
    Ok(Some(choice))
}

/// A metadata link of a raster or custom code view (`source.metadataId`):
/// one kept as it is exposes nothing new; an established one is not removed
/// (legacy required one); a new one is for publishers, to an external
/// source they may pick now (legacy checked it at every save).
pub(super) async fn metadata_link(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    asked: Option<&str>,
) -> Result<(), Checked> {
    let stored = current.data["source"]["metadataId"].as_str();
    match (asked, stored) {
        (Some(id), Some(s)) if id == s => return Ok(()),
        (None, Some(_)) => return Err(Checked::Refused("bad_metadata")),
        (None, None) => return Ok(()),
        _ => {}
    }
    if role < Role::Publisher {
        return Err(Checked::Refused("bad_metadata"));
    }
    let ids = [asked.unwrap_or_default().to_owned()];
    let ok = crate::view_source::readable(
        db,
        project,
        user.id,
        role,
        SourceQuery {
            text: "",
            ids: Some(&ids),
            limit: 1,
            kind: SourceKind::External,
        },
    )
    .await?;
    if ok.is_empty() {
        return Err(Checked::Refused("bad_metadata"));
    }
    Ok(())
}

/// The code of a custom code view as sent (legacy `view_edit_custom.R`):
/// `{methods, metadataId}`, custom code views only, by developers only
/// (`MAPX_DEVELOPER_IDS`, legacy developer role).
pub(crate) struct CodeChoice {
    pub methods: String,
    pub metadata_id: Option<String>,
}

/// Longest custom code kept (legacy had no bound; real views are a few KB).
pub(super) const CODE_MAX: usize = 500_000;

pub(super) async fn code_choice(
    db: &sqlx::PgPool,
    project: &str,
    user: &User,
    role: Role,
    current: &ViewRow,
    sent: &Value,
) -> Result<Option<CodeChoice>, Checked> {
    if sent.is_null() {
        return Ok(None);
    }
    if current.kind != "cc" || !user.is_developer {
        return Err(Checked::Refused("bad_code"));
    }
    let methods = sent["methods"]
        .as_str()
        .filter(|m| m.chars().count() <= CODE_MAX)
        .ok_or(Checked::Refused("bad_code"))?
        .to_owned();
    let metadata_id = match &sent["metadataId"] {
        Value::Null => None,
        Value::String(s) if crate::view_source::source_id_ok(s) => Some(s.clone()),
        _ => return Err(Checked::Refused("bad_metadata")),
    };
    metadata_link(db, project, user, role, current, metadata_id.as_deref()).await?;
    Ok(Some(CodeChoice {
        methods,
        metadata_id,
    }))
}

/// The style as sent: a vector style for vector and `PMTiles` views, a raster
/// style (`raster_style.rs`) for hosted raster views; the others have none.
pub(super) fn style_choice(current: &ViewRow, sent: &Value) -> Result<Option<Value>, &'static str> {
    if current.kind == "vr" {
        return if sent.is_null() {
            Ok(None)
        } else {
            super::raster_style::parse(sent).map(Some)
        };
    }
    let Some(style) = crate::view_style::parse_style(sent)? else {
        return Ok(None);
    };
    if current.kind != "vt" && current.kind != "vp" {
        return Err("bad_style");
    }
    Ok(Some(style))
}
