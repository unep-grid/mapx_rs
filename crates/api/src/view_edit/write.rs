// SPDX-License-Identifier: GPL-3.0-or-later
//! The versioned write of a save: the new document from the stored one and the parts sent, in one transaction.

use serde_json::{Map, Value, json};

use crate::auth::store::User;
use crate::view_raster::RasterChoice;
use crate::view_source::VectorSet;

use super::General;
use super::sections::CodeChoice;

pub(super) enum Written {
    Saved(i64),
    Stale,
    BadEditors,
    /// The new metadata source went meanwhile (deleted with its last view).
    BadMetadata,
}

/// What a save writes: the version it was made from and the parts sent.
pub(super) struct Changes<'a> {
    pub(super) version_id: i64,
    pub(super) general: Option<&'a General>,
    pub(super) vector: Option<&'a VectorSet>,
    pub(super) raster: Option<&'a RasterChoice>,
    pub(super) code: Option<&'a CodeChoice>,
    pub(super) style: Option<&'a Value>,
    pub(super) hosted: Option<&'a super::hosted::HostedChoice>,
    /// The settings of a zartigl view, replaced whole.
    pub(super) zartigl: Option<&'a Value>,
}

/// Texts by language as sent, over the stored entries that are not texts
/// (a legacy document may hold others: they stay as stored).
pub(super) fn texts_over(stored: &Value, sent: &Map<String, Value>) -> Value {
    let mut out: Map<String, Value> = stored
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, v)| !v.is_string())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    out.extend(sent.iter().map(|(k, v)| (k.clone(), v.clone())));
    Value::Object(out)
}

/// The keys of `data` a save sets, from the stored document and the parts sent.
pub(super) fn data_patch(base: &Value, c: &Changes<'_>) -> Map<String, Value> {
    let mut set = Map::new();
    if let Some(g) = c.general {
        set.insert("title".into(), texts_over(&base["title"], &g.title));
        set.insert(
            "abstract".into(),
            texts_over(&base["abstract"], &g.abstract_),
        );
        // No key added for nothing (a legacy view may have no project list).
        if base.get("projects").is_some() || !g.projects.is_empty() {
            set.insert("projects".into(), json!(g.projects));
        }
    }
    if let Some(v) = c.vector {
        set.extend(crate::view_source::vector_patch(base, v));
    }
    if let Some(r) = c.raster {
        set.extend(crate::view_raster::raster_patch(base, r));
    }
    if let Some(code) = c.code {
        set.insert("methods".into(), json!(code.methods));
        // The source only for a new link: the rest stays as stored (legacy saved the code alone).
        let stored = base["source"]["metadataId"].as_str();
        if let Some(id) = code.metadata_id.as_deref().filter(|id| Some(*id) != stored) {
            let mut source = base["source"].as_object().cloned().unwrap_or_default();
            source.insert("metadataId".into(), json!(id));
            // The external source holds the metadata (legacy).
            source.remove("meta");
            set.insert("source".into(), Value::Object(source));
        }
    }
    if let Some(h) = c.hosted {
        set.extend(super::hosted::hosted_patch(base, h));
    }
    if let Some(style) = c.style {
        // Over the style a source change reset (another layer or attribute).
        let stored = set
            .get("style")
            .cloned()
            .unwrap_or_else(|| base["style"].clone());
        set.extend(crate::view_style::style_patch(&stored, style));
    }
    if let Some(z) = c.zartigl {
        set.insert("zartigl".into(), z.clone());
    }
    set
}

/// A new metadata link: its source held while the version is written (a
/// delete of its last view waits, then keeps it); false when it went first.
pub(super) async fn hold_new_metadata(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    base: &Value,
    c: &Changes<'_>,
) -> sqlx::Result<bool> {
    let stored = base["source"]["metadataId"].as_str();
    let asked = c
        .raster
        .and_then(|r| r.metadata_id.as_deref())
        .or_else(|| c.code.and_then(|k| k.metadata_id.as_deref()));
    let Some(m) = asked.filter(|m| Some(*m) != stored) else {
        return Ok(true);
    };
    let held = sqlx::query_scalar!(
        "select id from sources where id = $1 and type = 'external' for share",
        m
    )
    .fetch_optional(&mut **tx)
    .await?;
    Ok(held.is_some())
}

/// The new version in one transaction, the view row locked so two saves
/// from the same version cannot both pass the check. Parts not sent keep
/// the stored values (the General part: readers, editor groups and editors
/// by id too).
pub(super) async fn write(
    db: &sqlx::PgPool,
    view: &str,
    user: &User,
    c: &Changes<'_>,
) -> sqlx::Result<Written> {
    let mut tx = db.begin().await?;
    sqlx::query!("select id from views where id = $1 for update", view)
        .fetch_one(&mut *tx)
        .await?;
    let base = sqlx::query!(
        r#"select id as "id!", project_id, data as "data!" from views_current where view_id = $1"#,
        view
    )
    .fetch_one(&mut *tx)
    .await?;
    if base.id != c.version_id {
        return Ok(Written::Stale);
    }
    if !hold_new_metadata(&mut tx, &base.data, c).await? {
        return Ok(Written::BadMetadata);
    }
    // Editors by id: a new one is a member of the view's own project
    // (legacy: its members); those already granted stay as they are.
    let granted = sqlx::query_scalar!(
        "select user_id from view_version_editors where version_id = $1",
        base.id
    )
    .fetch_all(&mut *tx)
    .await?;
    let editors = match c.general {
        Some(g) => {
            let added: Vec<i64> = g
                .editors
                .iter()
                .copied()
                .filter(|e| *e != user.id && !granted.contains(e))
                .collect();
            let members = sqlx::query_scalar!(
                r#"select count(*) as "n!" from project_members
                   where project_id = $1 and user_id = any($2)"#,
                base.project_id,
                &added,
            )
            .fetch_one(&mut *tx)
            .await?;
            if usize::try_from(members).unwrap_or(0) != added.len() {
                return Ok(Written::BadEditors);
            }
            // The caller is among the editors by id (legacy edit config).
            let mut editors = g.editors.clone();
            if !editors.contains(&user.id) {
                editors.push(user.id);
            }
            editors
        }
        // Another section alone: the grants as they are (legacy code save).
        None => granted,
    };
    let set = data_patch(&base.data, c);
    let readers = c.general.map(|g| g.readers.clone());
    let editor_groups = c.general.map(|g| g.editor_groups.clone());
    let new_id = sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, modified_at,
                                    readers, editor_groups, data)
           select view_id, type, project_id, $2, now(),
                  coalesce($3::text[], readers::text[])::access_groups,
                  coalesce($4::text[], editor_groups::text[])::access_groups,
                  data || $5::jsonb
           from view_versions where id = $1
           returning id"#,
        base.id,
        user.id,
        readers.as_deref(),
        editor_groups.as_deref(),
        Value::Object(set),
    )
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into view_version_readers (version_id, user_id)
         select $2, user_id from view_version_readers where version_id = $1",
        base.id,
        new_id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) select $1, unnest($2::bigint[])",
        new_id,
        &editors,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Written::Saved(new_id))
}
