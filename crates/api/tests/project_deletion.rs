// SPDX-License-Identifier: GPL-3.0-or-later
//! Project deletion (docs/projects.md, "Deletion"): root and the project
//! creators delete an archived project, as legacy MapX, after an analysis
//! and a typed confirmation; its views, sources (with their data tables)
//! and themes go with it, in one transaction. A source still used by
//! another project blocks the deletion.

mod common;

use axum::http::StatusCode;
use common::{
    CREATOR_ID, ProjectSpec, ROOT_ID, app_with, call, get, member, project_with, send, session,
    user, user_with_id, view_in,
};
use serde_json::json;
use sqlx::PgPool;

struct World {
    root: String,
    creator: String,
    admin: String,
}

async fn archived(db: &PgPool, id: &str, title: &str) {
    project_with(
        db,
        id,
        true,
        ProjectSpec {
            title_en: title,
            archived: true,
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
}

/// A vector source of `project` with its data table.
async fn source(db: &PgPool, id: &str, project: &str) {
    sqlx::query!("insert into sources (id, type) values ($1, 'vector')", id)
        .execute(db)
        .await
        .expect("source");
    sqlx::query!(
        r#"insert into source_versions (source_id, type, project_id, data)
           values ($1, 'vector', $2, '{"meta": {"text": {"title": {"en": "Rivers"}}}}')"#,
        id,
        project
    )
    .execute(db)
    .await
    .expect("source version");
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(&format!("create table layers.{id} (gid integer)"))
        .execute(db)
        .await
        .expect("data table");
}

/// A view of `project` drawing `source`.
async fn view_of(db: &PgPool, view: &str, project: &str, source: &str) {
    sqlx::query!("insert into views (id, type) values ($1, 'vt')", view)
        .execute(db)
        .await
        .expect("view");
    sqlx::query!(
        r#"insert into view_versions (view_id, type, project_id, data)
           values ($1, 'vt', $2, jsonb_build_object('source', jsonb_build_object('layerInfo', jsonb_build_object('name', $3::text))))"#,
        view,
        project,
        source
    )
    .execute(db)
    .await
    .expect("view version");
}

async fn exists(db: &PgPool, table: &str) -> bool {
    sqlx::query_scalar!(
        r#"select to_regclass('layers.' || $1) is not null as "exists!""#,
        table
    )
    .fetch_one(db)
    .await
    .expect("regclass")
}

/// OLD: archived, with a view on its own source, a theme, a member; OTHER
/// shows OLD's view as external. BUSY: archived, its source drawn by a view
/// of OTHER. LIVE: not archived.
async fn world(db: &PgPool) -> World {
    archived(db, "OLD", "Old atlas").await;
    archived(db, "BUSY", "Busy atlas").await;
    project_with(
        db,
        "OTHER",
        true,
        ProjectSpec {
            title_en: "Other",
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    project_with(
        db,
        "LIVE",
        true,
        ProjectSpec {
            title_en: "Live",
            active: true,
            ..ProjectSpec::default()
        },
    )
    .await;
    source(db, "mx_src_old", "OLD").await;
    view_of(db, "V_OLD", "OLD", "mx_src_old").await;
    sqlx::query!("insert into themes (id, project_id, colors) values ('T_OLD', 'OLD', '{}')")
        .execute(db)
        .await
        .expect("theme");
    sqlx::query!(
        "insert into project_external_views (project_id, view_id, position) values ('OTHER', 'V_OLD', 0)"
    )
    .execute(db)
    .await
    .expect("external");
    view_in(db, "V_OTHER", "OTHER").await;
    source(db, "mx_src_busy", "BUSY").await;
    view_of(db, "V_USES_BUSY", "OTHER", "mx_src_busy").await;

    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let creator = user_with_id(db, CREATOR_ID, "creator@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    member(db, "OLD", admin, "admin").await;
    World {
        root: session(db, root).await,
        creator: session(db, creator).await,
        admin: session(db, admin).await,
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_archived_project_is_analysed_then_deleted_with_its_content(db: PgPool) {
    let w = world(&db).await;
    let app = app_with(db.clone(), &[ROOT_ID], Some("OTHER"));
    let (status, analysis) = get(&app, "/projects/OLD/deletion", Some(&w.creator)).await;
    assert_eq!(status, StatusCode::OK, "{analysis}");
    assert_eq!(
        analysis,
        json!({
            "projectId": "OLD",
            "title": { "en": "Old atlas" },
            "confirm": "Old atlas",
            "views": [{ "id": "V_OLD" }],
            "sources": [{ "id": "mx_src_old", "title": { "en": "Rivers" } }],
            "themes": [{ "id": "T_OLD" }],
            "sharedWith": [],
            "usedElsewhere": [],
        })
    );

    // The title, typed as shown, confirms.
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.creator),
            &json!({ "confirm": "Old" })
        )
        .await,
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            json!({ "error": "confirm_mismatch" })
        )
    );
    let (status, _) = send(
        &app,
        "DELETE",
        "/projects/OLD",
        Some(&w.creator),
        &json!({ "confirm": "Old atlas" }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(
        get(&app, "/projects/OLD", Some(&w.root)).await.0,
        StatusCode::NOT_FOUND
    );
    let left = sqlx::query!(
        r#"select (select count(*) from views where id = 'V_OLD') as "views!",
                  (select count(*) from sources where id = 'mx_src_old') as "sources!",
                  (select count(*) from themes where id = 'T_OLD') as "themes!",
                  (select count(*) from project_external_views where view_id = 'V_OLD') as "external!",
                  (select count(*) from views where id = 'V_OTHER') as "others!""#
    )
    .fetch_one(&db)
    .await
    .expect("counts");
    assert_eq!(
        (
            left.views,
            left.sources,
            left.themes,
            left.external,
            left.others
        ),
        (0, 0, 0, 0, 1)
    );
    assert!(!exists(&db, "mx_src_old").await, "data table dropped");
}

#[sqlx::test(migrations = "../../migrations")]
async fn deletion_is_guarded_as_in_legacy(db: PgPool) {
    let w = world(&db).await;
    let app = app_with(db.clone(), &[ROOT_ID], Some("OTHER"));
    let confirm = |title: &str| json!({ "confirm": title });
    // Root and creators only, even for an admin of the project.
    assert_eq!(
        get(&app, "/projects/OLD/deletion", Some(&w.admin)).await,
        (StatusCode::FORBIDDEN, json!({ "error": "forbidden" }))
    );
    assert_eq!(
        call(&app, "GET", "/projects/OLD/deletion", None).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.admin),
            &confirm("Old atlas")
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    // Archived projects only; never the default one.
    assert_eq!(
        get(&app, "/projects/LIVE/deletion", Some(&w.root)).await,
        (StatusCode::CONFLICT, json!({ "error": "not_archived" }))
    );
    let default_archived = app_with(db.clone(), &[ROOT_ID], Some("OLD"));
    assert_eq!(
        send(
            &default_archived,
            "DELETE",
            "/projects/OLD",
            Some(&w.root),
            &confirm("Old atlas")
        )
        .await,
        (StatusCode::CONFLICT, json!({ "error": "default_project" }))
    );
    // A source drawn in another project: shown, and blocking.
    let (_, analysis) = get(&app, "/projects/BUSY/deletion", Some(&w.root)).await;
    assert_eq!(
        analysis["usedElsewhere"],
        json!([{ "kind": "view", "id": "V_USES_BUSY", "projectId": "OTHER", "sourceId": "mx_src_busy" }])
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/BUSY",
            Some(&w.root),
            &confirm("Busy atlas")
        )
        .await,
        (StatusCode::CONFLICT, json!({ "error": "in_use" }))
    );
    assert!(exists(&db, "mx_src_busy").await);
    assert_eq!(
        get(&app, "/projects/NOPE/deletion", Some(&w.root)).await.0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn nothing_of_another_project_is_ever_removed(db: PgPool) {
    let w = world(&db).await;
    let app = app_with(db.clone(), &[ROOT_ID], Some("OTHER"));
    let blocked = |a: &serde_json::Value| a["usedElsewhere"].as_array().map_or(0, Vec::len);
    // An older version of a view of OTHER drew OLD's source: its history counts.
    sqlx::query!(
        r#"insert into view_versions (view_id, type, project_id, data)
           values ('V_OTHER', 'vt', 'OTHER', '{"source": {"layerInfo": {"name": "mx_src_old"}}}')"#
    )
    .execute(&db)
    .await
    .expect("history");
    // The latest version of V_OTHER no longer uses it (inserted after).
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id) values ('V_OTHER', 'vt', 'OTHER')"
    )
    .execute(&db)
    .await
    .expect("latest");
    let (_, analysis) = get(&app, "/projects/OLD/deletion", Some(&w.root)).await;
    assert_eq!(blocked(&analysis), 1, "{analysis}");
    assert_eq!(analysis["usedElsewhere"][0]["kind"], "view");
    sqlx::query!("delete from view_versions where view_id = 'V_OTHER' and data ? 'source'")
        .execute(&db)
        .await
        .expect("drop history");

    // A theme of OLD opens OTHER.
    sqlx::query!("update projects set theme_ref = 'T_OLD' where id = 'OTHER'")
        .execute(&db)
        .await
        .expect("theme ref");
    let (_, analysis) = get(&app, "/projects/OLD/deletion", Some(&w.root)).await;
    assert_eq!(
        analysis["usedElsewhere"],
        json!([{ "kind": "theme", "id": "T_OLD", "projectId": "OTHER" }])
    );
    sqlx::query!("update projects set theme_ref = null where id = 'OTHER'")
        .execute(&db)
        .await
        .expect("theme ref");

    // A view of OLD once belonged to OTHER: deleting it would erase that history.
    sqlx::query!("update view_versions set project_id = 'OTHER' where id = (select min(id) from view_versions where view_id = 'V_OLD')")
        .execute(&db)
        .await
        .expect("history owner");
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id) values ('V_OLD', 'vt', 'OLD')"
    )
    .execute(&db)
    .await
    .expect("latest of OLD");
    let (_, analysis) = get(&app, "/projects/OLD/deletion", Some(&w.root)).await;
    assert_eq!(
        analysis["usedElsewhere"],
        // That old version, owned by OTHER, also draws the source.
        json!([
            { "kind": "view", "id": "V_OLD", "projectId": "OTHER", "sourceId": "mx_src_old" },
            { "kind": "version", "id": "V_OLD", "projectId": "OTHER" },
        ])
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.root),
            &json!({ "confirm": "Old atlas" })
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_hidden_project_does_not_exist_for_a_creator(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!("update projects set is_public = false where id = 'OLD'")
        .execute(&db)
        .await
        .expect("private");
    let app = app_with(db.clone(), &[ROOT_ID], Some("OTHER"));
    assert_eq!(
        get(&app, "/projects/OLD/deletion", Some(&w.creator))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.creator),
            &json!({ "confirm": "Old atlas" })
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        get(&app, "/projects/OLD/deletion", Some(&w.root)).await.0,
        StatusCode::OK,
        "root sees it"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn without_an_english_title_the_id_is_typed(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!(r#"update projects set title = '{"en": "  ", "fr": "Vieux"}' where id = 'OLD'"#)
        .execute(&db)
        .await
        .expect("title");
    let app = app_with(db.clone(), &[ROOT_ID], Some("OTHER"));
    assert_eq!(
        get(&app, "/projects/OLD/deletion", Some(&w.root)).await.1["confirm"],
        "OLD"
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.root),
            &json!({ "confirm": "" })
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            "/projects/OLD",
            Some(&w.root),
            &json!({ "confirm": "OLD" })
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_drop_function_refuses_what_is_not_a_source_id(db: PgPool) {
    sqlx::raw_sql("create table layers.mx_keep (gid integer)")
        .execute(&db)
        .await
        .expect("table");
    let long = format!("mx_keep{}", "x".repeat(60));
    for bad in [long.as_str(), "MX_KEEP", "mx_keep; drop", ""] {
        assert!(
            sqlx::query!("select mapx_drop_layer($1)", bad)
                .execute(&db)
                .await
                .is_err(),
            "{bad}"
        );
    }
    assert!(exists(&db, "mx_keep").await);
}
