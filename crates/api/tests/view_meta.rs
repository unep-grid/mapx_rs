// SPDX-License-Identifier: GPL-3.0-or-later
//! Metadata of a view (docs/views.md, "Metadata"): its own record and the
//! documents of its source, projects named only when the caller sees them.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn view(db: &PgPool, id: &str, project: &str, readers: &[&str], data: Value) {
    sqlx::query!(
        "insert into views (id, type) values ($1, 'vt') on conflict (id) do nothing",
        id
    )
    .execute(db)
    .await
    .expect("view");
    let readers: Vec<String> = readers.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id, readers, data, modified_at) values ($1, 'vt', $2, $3::text[], $4, now())",
        id,
        project,
        &readers,
        data
    )
    .execute(db)
    .await
    .expect("version");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_metadata_gives_its_record_and_its_source_documents(db: PgPool) {
    project(&db, "P", true).await;
    // Q, private, shows the view too: named for its members only.
    project(&db, "Q", false).await;
    let mem = user(&db, "member@mapx.test").await;
    member(&db, "Q", mem, "member").await;
    let cookie = session(&db, mem).await;
    for (id, kind, meta) in [
        (
            "mx_join",
            "join",
            json!({ "text": { "title": { "en": "Joined" } } }),
        ),
        (
            "mx_base",
            "vector",
            json!({ "text": { "title": { "en": "Base" } } }),
        ),
    ] {
        sqlx::query!("insert into sources (id, type) values ($1, $2)", id, kind)
            .execute(&db)
            .await
            .expect("source");
        let data = if kind == "join" {
            json!({ "meta": meta, "join": { "base": { "id_source": "mx_base" }, "joins": [] } })
        } else {
            json!({ "meta": meta })
        };
        sqlx::query!(
            "insert into source_versions (source_id, type, data) values ($1, $2, $3)",
            id,
            kind,
            data
        )
        .execute(&db)
        .await
        .expect("source version");
    }
    let data = json!({ "title": { "en": "Lakes" }, "abstract": { "en": "Of the Alps" }, "projects": ["Q"],
                       "source": { "layerInfo": { "name": "mx_join" } } });
    view(&db, "V_META", "P", &["public"], data.clone()).await;
    view(&db, "V_META", "P", &["public"], data).await;
    let app = app(db);

    let (status, body) = get(&app, "/projects/P/views/V_META/metadata", None).await;
    assert_eq!(status, StatusCode::OK);
    let v = &body["view"];
    assert_eq!(v["title"], json!({ "en": "Lakes" }));
    assert_eq!(v["project"], "P");
    // A guest sees P, not the private Q.
    assert_eq!(v["projects"], json!([{ "id": "P", "title": {} }]));
    assert_eq!(v["readers"], json!(["public"]));
    assert!(
        v["createdAt"]
            .as_str()
            .is_some_and(|c| c <= v["modifiedAt"].as_str().unwrap_or_default())
    );
    // The join, then its base.
    let ids: Vec<&str> = body["sources"]
        .as_array()
        .expect("sources")
        .iter()
        .map(|s| s["id"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(ids, ["mx_join", "mx_base"]);
    assert_eq!(body["sources"][1]["meta"]["text"]["title"]["en"], "Base");
    // A member of Q sees it named.
    let (_, body) = get(&app, "/projects/P/views/V_META/metadata", Some(&cookie)).await;
    let names: Vec<&str> = body["view"]["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|p| p["id"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(names, ["P", "Q"]);
    // Unknown view: 404.
    assert_eq!(
        get(&app, "/projects/P/views/V_NONE/metadata", None).await.0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_metadata_source_must_be_external_and_one_project_id_counts(db: PgPool) {
    project(&db, "P", true).await;
    project(&db, "R", true).await;
    for (id, kind) in [("mx_ext", "external"), ("mx_vec", "vector")] {
        sqlx::query!("insert into sources (id, type) values ($1, $2)", id, kind)
            .execute(&db)
            .await
            .expect("source");
        sqlx::query!(
            "insert into source_versions (source_id, type, data) values ($1, $2, $3)",
            id,
            kind,
            json!({ "meta": { "text": { "title": { "en": id } } } })
        )
        .execute(&db)
        .await
        .expect("source version");
    }
    for (view, source) in [("V_EXT", "mx_ext"), ("V_VEC", "mx_vec")] {
        sqlx::query!("insert into views (id, type) values ($1, 'rt')", view)
            .execute(&db)
            .await
            .expect("view");
        sqlx::query!(
            "insert into view_versions (view_id, type, project_id, readers, data) values ($1, 'rt', 'P', '{public}', $2)",
            view,
            json!({ "projects": "R", "source": { "metadataId": source } })
        )
        .execute(&db)
        .await
        .expect("version");
    }
    let app = app(db);
    let (_, ext) = get(&app, "/projects/P/views/V_EXT/metadata", None).await;
    assert_eq!(ext["sources"][0]["id"], "mx_ext");
    // One project id, not in an array: still listed.
    let ids: Vec<&str> = ext["view"]["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|p| p["id"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(ids, ["P", "R"]);
    // A raster view pointing at a data source: not its metadata.
    let (_, vec) = get(&app, "/projects/P/views/V_VEC/metadata", None).await;
    assert_eq!(vec["sources"], json!([]));
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_author_is_named_to_project_members_only(db: PgPool) {
    project(&db, "P", true).await;
    let author = user(&db, "author@mapx.test").await;
    let colleague = user(&db, "colleague@mapx.test").await;
    let stranger = user(&db, "stranger@mapx.test").await;
    let other = user(&db, "other@mapx.test").await;
    project(&db, "Q", true).await;
    member(&db, "Q", other, "publisher").await;
    member(&db, "P", author, "publisher").await;
    member(&db, "P", colleague, "member").await;
    view(
        &db,
        "V_AUTH",
        "P",
        &["public", "self"],
        json!({ "title": { "en": "Mine" } }),
    )
    .await;
    sqlx::query!(
        "update view_versions set editor_id = $1, editor_groups = '{self}' where view_id = 'V_AUTH'",
        author
    )
    .execute(&db)
    .await
    .expect("author");
    view(
        &db,
        "V_ANON",
        "P",
        &["public"],
        json!({ "title": { "en": "Nobody's" } }),
    )
    .await;
    let (a, c, s, o) = (
        session(&db, author).await,
        session(&db, colleague).await,
        session(&db, stranger).await,
        session(&db, other).await,
    );
    let app = app(db.clone());
    let author_of = |body: &Value| body["view"]["author"].clone();
    let url = "/projects/P/views/V_AUTH/metadata";

    // Themself and a member of the project read who wrote it.
    for cookie in [&a, &c] {
        let (_, body) = get(&app, url, Some(cookie)).await;
        assert_eq!(author_of(&body), "author@mapx.test");
    }
    // A guest, a signed-in stranger, a member of another project: not their
    // e-mail (personal data).
    for cookie in [None, Some(&s), Some(&o)] {
        let (status, body) = get(&app, url, cookie.map(String::as_str)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(author_of(&body), Value::Null);
    }
    // The author who left the project still reads their own address.
    sqlx::query!("delete from project_members where user_id = $1", author)
        .execute(&db)
        .await
        .expect("leave");
    let (status, body) = get(&app, url, Some(&a)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(author_of(&body), "author@mapx.test");
    // No author recorded.
    let (_, body) = get(&app, "/projects/P/views/V_ANON/metadata", Some(&c)).await;
    assert_eq!(author_of(&body), Value::Null);
}
