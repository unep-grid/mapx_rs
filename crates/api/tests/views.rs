// SPDX-License-Identifier: GPL-3.0-or-later
//! Views of a project (docs/views.md, "API"): which views each caller reads,
//! by role, grants and access groups, as legacy MapX listed them, against a
//! fresh migrated database per test.

mod common;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{ROOT_ID, app, get, member, project, project_with, session, user, user_with_id};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// One version of a view; returns the version id.
struct Version<'a> {
    view: &'a str,
    project: &'a str,
    readers: &'a [&'a str],
    editor_groups: &'a [&'a str],
    editor: Option<i64>,
    data: Value,
}

impl Default for Version<'_> {
    fn default() -> Self {
        Self {
            view: "",
            project: "P",
            readers: &[],
            editor_groups: &[],
            editor: None,
            data: json!({}),
        }
    }
}

async fn version(db: &PgPool, v: Version<'_>) -> i64 {
    sqlx::query!(
        "insert into views (id, type) values ($1, 'vt') on conflict (id) do nothing",
        v.view
    )
    .execute(db)
    .await
    .expect("view");
    let readers: Vec<String> = v.readers.iter().map(|s| (*s).to_owned()).collect();
    let editors: Vec<String> = v.editor_groups.iter().map(|s| (*s).to_owned()).collect();
    sqlx::query_scalar!(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data, modified_at)
           values ($1, 'vt', $2, $3, $4::text[], $5::text[], $6, '2024-05-06T07:08:09Z')
           returning id"#,
        v.view,
        v.project,
        v.editor,
        &readers,
        &editors,
        v.data,
    )
    .fetch_one(db)
    .await
    .expect("view version")
}

struct World {
    root: String,
    admin: String,
    publisher: String,
    member: String,
    outsider: String,
    granted: String,
}

/// P: public, with views for every rule. Q: private, its own views, some
/// shown in P. Users hold one role each in P.
async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    project(db, "Q", false).await;
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    let mem = user(db, "member@mapx.test").await;
    let outsider = user(db, "outsider@mapx.test").await;
    let granted = user(db, "granted@mapx.test").await;
    member(db, "P", admin, "admin").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", mem, "member").await;

    let groups: [(&str, &[&str]); 4] = [
        ("V_PUBLIC", &["public"]),
        ("V_MEMBERS", &["members"]),
        ("V_PUBLISHERS", &["publishers"]),
        ("V_ADMINS", &["admins"]),
    ];
    for (view, readers) in groups {
        version(
            db,
            Version {
                view,
                readers,
                ..Version::default()
            },
        )
        .await;
    }
    p_views(db, publisher, granted).await;
    q_views(db).await;

    World {
        root: session(db, root).await,
        admin: session(db, admin).await,
        publisher: session(db, publisher).await,
        member: session(db, mem).await,
        outsider: session(db, outsider).await,
        granted: session(db, granted).await,
    }
}

/// Views of P read by one user: a draft, a grant, an editor group, and a
/// view whose latest version narrowed its readers.
async fn p_views(db: &PgPool, publisher: i64, granted: i64) {
    // A draft of the publisher: no reader group, editor only.
    version(
        db,
        Version {
            view: "V_DRAFT",
            readers: &["self"],
            editor: Some(publisher),
            ..Version::default()
        },
    )
    .await;
    // Read by one user, by id.
    let v = version(
        db,
        Version {
            view: "V_GRANT",
            ..Version::default()
        },
    )
    .await;
    sqlx::query!(
        "insert into view_version_readers (version_id, user_id) values ($1, $2)",
        v,
        granted
    )
    .execute(db)
    .await
    .expect("grant");
    // Edited by publishers: they (and admins) read it.
    version(
        db,
        Version {
            view: "V_EDIT",
            editor_groups: &["publishers"],
            ..Version::default()
        },
    )
    .await;
    // Public once, admins only now: the latest version decides.
    version(
        db,
        Version {
            view: "V_LATER",
            readers: &["public"],
            ..Version::default()
        },
    )
    .await;
    version(
        db,
        Version {
            view: "V_LATER",
            readers: &["admins"],
            ..Version::default()
        },
    )
    .await;
}

/// Views of Q: one shared into P, one external to P, one of Q only, one
/// naming P the wrong way.
async fn q_views(db: &PgPool) {
    // An object naming P as a key does not share the view (`?` would).
    version(
        db,
        Version {
            view: "V_OBJECT",
            project: "Q",
            readers: &["public"],
            data: json!({ "projects": { "P": true } }),
            ..Version::default()
        },
    )
    .await;
    // From Q: shared into P by `data.projects`, or listed as external.
    version(
        db,
        Version {
            view: "V_SHARED",
            project: "Q",
            readers: &["public"],
            data: json!({ "projects": ["P"] }),
            ..Version::default()
        },
    )
    .await;
    version(
        db,
        Version {
            view: "V_EXTERNAL",
            project: "Q",
            readers: &["public"],
            ..Version::default()
        },
    )
    .await;
    sqlx::query!(
        "insert into project_external_views (project_id, view_id, position) values ('P', 'V_EXTERNAL', 0)"
    )
    .execute(db)
    .await
    .expect("external");
    version(
        db,
        Version {
            view: "V_OTHER",
            project: "Q",
            readers: &["public"],
            ..Version::default()
        },
    )
    .await;
}

fn ids(body: &Value) -> Vec<String> {
    let mut ids: Vec<String> = body["views"]
        .as_array()
        .expect("views")
        .iter()
        .map(|v| v["id"].as_str().expect("id").to_owned())
        .collect();
    ids.sort();
    ids
}

fn sorted(list: &[&str]) -> Vec<String> {
    let mut v: Vec<String> = list.iter().map(|s| (*s).to_owned()).collect();
    v.sort();
    v
}

#[sqlx::test(migrations = "../../migrations")]
async fn each_caller_reads_the_views_its_role_and_grants_allow(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let open = ["V_PUBLIC", "V_SHARED", "V_EXTERNAL"];
    let cases: [(&str, Option<&str>, Vec<&str>); 7] = [
        ("anonymous", None, open.to_vec()),
        ("outsider", Some(&w.outsider), open.to_vec()),
        (
            "granted",
            Some(&w.granted),
            [&open[..], &["V_GRANT"]].concat(),
        ),
        (
            "member",
            Some(&w.member),
            [&open[..], &["V_MEMBERS"]].concat(),
        ),
        (
            "publisher",
            Some(&w.publisher),
            [
                &open[..],
                &["V_MEMBERS", "V_PUBLISHERS", "V_DRAFT", "V_EDIT"],
            ]
            .concat(),
        ),
        (
            "admin",
            Some(&w.admin),
            [
                &open[..],
                &["V_MEMBERS", "V_PUBLISHERS", "V_ADMINS", "V_EDIT", "V_LATER"],
            ]
            .concat(),
        ),
        (
            "root, not a member",
            Some(&w.root),
            [
                &open[..],
                &["V_MEMBERS", "V_PUBLISHERS", "V_ADMINS", "V_EDIT", "V_LATER"],
            ]
            .concat(),
        ),
    ];
    for (who, cookie, expected) in cases {
        let (status, body) = get(&app, "/projects/P/views", cookie).await;
        assert_eq!(status, StatusCode::OK, "{who}");
        assert_eq!(ids(&body), sorted(&expected), "{who}");
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_reads_as_the_documented_row(db: PgPool) {
    let w = world(&db).await;
    let editor = user(&db, "editor@mapx.test").await;
    let v = version(
        &db,
        Version {
            view: "V_FULL",
            readers: &["public"],
            editor_groups: &["publishers"],
            editor: Some(editor),
            data: json!({
                "title": { "en": "Full" },
                "attribute": { "name": "x", "table": [{ "x": 1 }] },
                "big": 12_345_678_901_234_567_u64,
            }),
            ..Version::default()
        },
    )
    .await;
    let app = app(db);
    let (_, body) = get(&app, "/projects/P/views", Some(&w.outsider)).await;
    let mut full = body["views"]
        .as_array()
        .expect("views")
        .iter()
        .find(|x| x["id"] == "V_FULL")
        .expect("V_FULL")
        .clone();
    // Computed for the caller: tested below.
    let row = full.as_object_mut().expect("row");
    assert_eq!(row.remove("editable"), Some(json!(false)));
    assert!(
        row.remove("metadataCheck")
            .is_some_and(|c| c["valid"] == json!(false))
    );
    assert_eq!(
        &full,
        &json!({
            "id": "V_FULL",
            "versionId": v.to_string(),
            "type": "vt",
            "projectId": "P",
            "editorId": editor.to_string(),
            "modifiedAt": "2024-05-06T07:08:09+00:00",
            "readers": ["public"],
            "editorGroups": ["publishers"],
            // The attribute table (legacy summary rows) is left out, as legacy did.
            "data": { "title": { "en": "Full" }, "attribute": { "name": "x" }, "big": 12_345_678_901_234_567_u64 },
        })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn views_of_a_hidden_project_answer_404_and_are_never_cached(db: PgPool) {
    let w = world(&db).await;
    project_with(
        &db,
        "GONE",
        true,
        common::ProjectSpec {
            title_en: "Gone",
            active: false,
            ..common::ProjectSpec::default()
        },
    )
    .await;
    let app = app(db);
    for (path, cookie) in [
        ("/projects/Q/views", None),
        ("/projects/Q/views", Some(w.member.as_str())),
        ("/projects/GONE/views", Some(w.member.as_str())),
        ("/projects/NOPE/views", None),
    ] {
        let (status, body) = get(&app, path, cookie).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
        assert_eq!(body, json!({ "error": "not_found" }));
    }
    assert_eq!(
        get(&app, "/projects/GONE/views", Some(&w.root)).await.0,
        StatusCode::OK,
        "root reads inactive projects"
    );
    for path in ["/projects/P/views", "/projects/Q/views"] {
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(path)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("response");
        assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store", "{path}");
    }
}

fn field(body: &Value, view: &str, key: &str) -> Value {
    body["views"]
        .as_array()
        .expect("views")
        .iter()
        .find(|x| x["id"] == view)
        .unwrap_or_else(|| panic!("{view}"))[key]
        .clone()
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_view_says_whether_the_caller_edits_it(db: PgPool) {
    let w = world(&db).await;
    // An admins-only editor group, and an edit grant by id to `granted`.
    version(
        &db,
        Version {
            view: "V_ADMIN_EDIT",
            readers: &["public"],
            editor_groups: &["admins"],
            ..Version::default()
        },
    )
    .await;
    let granted = sqlx::query_scalar!("select id from users where email = 'granted@mapx.test'")
        .fetch_one(&db)
        .await
        .expect("granted");
    let v = version(
        &db,
        Version {
            view: "V_EDIT_GRANT",
            readers: &["public"],
            ..Version::default()
        },
    )
    .await;
    sqlx::query!(
        "insert into view_version_editors (version_id, user_id) values ($1, $2)",
        v,
        granted
    )
    .execute(&db)
    .await
    .expect("edit grant");
    let app = app(db);
    // (caller, views it edits among V_PUBLIC, V_EDIT, V_DRAFT, V_ADMIN_EDIT, V_EDIT_GRANT)
    let cases: [(&str, Option<&str>, &[&str]); 6] = [
        ("anonymous", None, &[]),
        ("member", Some(&w.member), &[]),
        ("granted", Some(&w.granted), &["V_EDIT_GRANT"]),
        ("publisher", Some(&w.publisher), &["V_EDIT", "V_DRAFT"]),
        ("admin", Some(&w.admin), &["V_EDIT", "V_ADMIN_EDIT"]),
        ("root", Some(&w.root), &["V_EDIT", "V_ADMIN_EDIT"]),
    ];
    for (who, cookie, edits) in cases {
        let (_, body) = get(&app, "/projects/P/views", cookie).await;
        for view in [
            "V_PUBLIC",
            "V_EDIT",
            "V_DRAFT",
            "V_ADMIN_EDIT",
            "V_EDIT_GRANT",
        ] {
            if body["views"]
                .as_array()
                .expect("views")
                .iter()
                .any(|x| x["id"] == view)
            {
                assert_eq!(
                    field(&body, view, "editable"),
                    json!(edits.contains(&view)),
                    "{who} {view}"
                );
            }
        }
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_public_view_carries_the_check_of_its_source_metadata(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!("insert into sources (id, type) values ('mx_wdpa', 'vector')")
        .execute(&db)
        .await
        .expect("source");
    sqlx::query!(
        r#"insert into source_versions (source_id, type, data) values ('mx_wdpa', 'vector', '{"meta": {
             "text": {"title": {"en": "WDPA"}, "abstract": {"en": "Protected areas"},
                      "keywords": {"keys": ["nature"], "keys_m49": ["m49_world"]},
                      "attributes": {"iucn": {"en": "IUCN category"}}},
             "contact": {"contacts": [{"email": "data@unep.org"}]},
             "temporal": {"issuance": {"periodicity": "annually", "released_at": "2020-01-31", "modified_at": "2021-01-31"}},
             "origin": {"source": {"urls": [{"url": "https://www.protectedplanet.net"}]}},
             "license": {"licenses": [{"name": "CC-BY", "text": "Attribution"}]}}}')"#
    )
    .execute(&db)
    .await
    .expect("metadata");
    for (view, attribute) in [("V_META_OK", "iucn"), ("V_META_ATTR", "status")] {
        version(
            &db,
            Version {
                view,
                readers: &["public"],
                data: json!({ "source": { "layerInfo": { "name": "mx_wdpa" } }, "attribute": { "name": attribute } }),
                ..Version::default()
            },
        )
        .await;
    }
    let app = app(db);
    let (_, body) = get(&app, "/projects/P/views", Some(&w.admin)).await;
    assert_eq!(
        field(&body, "V_META_OK", "metadataCheck"),
        json!({ "valid": true, "issues": [] })
    );
    assert_eq!(
        field(&body, "V_META_ATTR", "metadataCheck"),
        json!({ "valid": false, "issues": [{ "test": "validate_meta_attribute", "reasons": ["validate_meta_invalid_attribute"] }] })
    );
    // No source: every test fails.
    let none = field(&body, "V_PUBLIC", "metadataCheck");
    assert_eq!(none["valid"], json!(false));
    assert_eq!(none["issues"].as_array().map(Vec::len), Some(8));
    // Not public: not checked.
    assert_eq!(field(&body, "V_MEMBERS", "metadataCheck"), Value::Null);
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_join_view_checks_its_base_and_joined_sources(db: PgPool) {
    let w = world(&db).await;
    let complete = json!({
        "text": {"title": {"en": "T"}, "abstract": {"en": "A"}, "keywords": {"keys": ["k"], "keys_m49": ["m"]}},
        "contact": {"contacts": [{"email": "a@b.org"}]},
        "temporal": {"issuance": {"periodicity": "annually", "released_at": "2020-01-31", "modified_at": "2021-01-31"}},
        "origin": {"source": {"urls": [{"url": "https://b.org"}]}},
        "license": {"licenses": [{"name": "CC-BY", "text": "Attribution"}]}
    });
    let mut no_licence = complete.clone();
    no_licence["license"]["licenses"] = json!([]);
    let sources = [
        ("mx_base", "vector", json!({ "meta": complete })),
        ("mx_joined", "tabular", json!({ "meta": no_licence })),
        (
            "mx_join",
            "join",
            json!({ "meta": complete, "join": { "base": { "id_source": "mx_base" }, "joins": [{ "id_source": "mx_joined" }] } }),
        ),
    ];
    for (id, kind, data) in sources {
        sqlx::query!("insert into sources (id, type) values ($1, $2)", id, kind)
            .execute(&db)
            .await
            .expect("source");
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
    version(
        &db,
        Version {
            view: "V_JOIN",
            readers: &["public"],
            data: json!({ "source": { "layerInfo": { "name": "mx_join" } } }),
            ..Version::default()
        },
    )
    .await;
    let app = app(db);
    let (_, body) = get(&app, "/projects/P/views", Some(&w.outsider)).await;
    assert_eq!(
        field(&body, "V_JOIN", "metadataCheck"),
        json!({ "valid": false, "issues": [{ "test": "validate_meta_license", "reasons": ["validate_meta_no_license"] }] })
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_list_state_is_served_with_the_views_and_saved_by_admins(db: PgPool) {
    let w = world(&db).await;
    sqlx::query!(
        r#"update projects set states_views = '[{"id": "old", "state": []},
              {"id": "default", "state": [{"id": "V_PUBLIC", "type": "item", "group": "root"}]}]' where id = 'P'"#
    )
    .execute(&db)
    .await
    .expect("state");
    let app = app(db.clone());
    let (_, body) = get(&app, "/projects/P/views", None).await;
    assert_eq!(
        body["state"],
        json!([{ "id": "V_PUBLIC", "type": "item", "group": "root" }])
    );

    let state = json!({ "state": [
        { "id": "g1", "type": "group", "title": { "en": "Water" }, "color": "#3366ff" },
        { "id": "V_PUBLIC", "type": "item", "group": "g1" },
        // A view gone: dropped; views the admin may not read are kept as sent.
        { "id": "V_GONE", "type": "item", "group": "g1" },
    ] });
    // Admins only.
    let (status, _) = common::send(
        &app,
        "PUT",
        "/projects/P/views-state",
        Some(&w.publisher),
        &state,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, saved) = common::send(
        &app,
        "PUT",
        "/projects/P/views-state",
        Some(&w.admin),
        &state,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        saved["state"][1],
        json!({ "id": "V_PUBLIC", "type": "item", "group": "g1" })
    );
    assert_eq!(saved["state"].as_array().map(Vec::len), Some(2));
    let (_, body) = get(&app, "/projects/P/views", None).await;
    assert_eq!(body["state"][0]["title"], json!({ "en": "Water" }));
    // The other legacy states stay.
    let kept = sqlx::query_scalar!("select states_views from projects where id = 'P'")
        .fetch_one(&db)
        .await
        .expect("states");
    assert!(
        kept.as_array()
            .expect("states")
            .iter()
            .any(|s| s["id"] == "old")
    );
    // A broken tree is refused.
    let bad = json!({ "state": [{ "id": "V", "type": "item", "group": "nope" }] });
    let (status, body) =
        common::send(&app, "PUT", "/projects/P/views-state", Some(&w.admin), &bad).await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("unknown_group"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_public_catalog_view_reads_in_any_project_as_a_temporary_view(db: PgPool) {
    let w = world(&db).await;
    project(&db, "R", true).await;
    let app = app(db.clone());
    // One view of the catalog (public, in a public project): readable in R.
    let (status, body) = get(&app, "/projects/R/views/V_PUBLIC", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["view"]["id"], "V_PUBLIC");
    // Its tiles and extent follow the same rule: never "not found" there.
    let (_, extent) = get(&app, "/projects/R/views/V_PUBLIC/extent", None).await;
    assert_ne!(extent["error"], "not_found");
    // In its own project too, by the usual rules.
    assert_eq!(
        get(&app, "/projects/P/views/V_PUBLIC", None).await.0,
        StatusCode::OK
    );
    // Not public, or public in a private project only: not in R.
    for view in ["V_MEMBERS", "V_OBJECT"] {
        assert_eq!(
            get(&app, &format!("/projects/R/views/{view}"), Some(&w.member))
                .await
                .0,
            StatusCode::NOT_FOUND,
            "{view}"
        );
    }
    // Read outside its projects: never editable, whatever the caller's role in R.
    let editor = common::user(&db, "editor-r@mapx.test").await;
    common::member(&db, "R", editor, "admin").await;
    let cookie = common::session(&db, editor).await;
    sqlx::query!(
        "update view_versions set editor_groups = '{publishers,admins}' where view_id = 'V_PUBLIC'"
    )
    .execute(&db)
    .await
    .expect("editors");
    let (status, body) = get(&app, "/projects/R/views/V_PUBLIC", Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["view"]["editable"], false);
    // Never in R's own list: added for a session by the caller only.
    let (_, list) = get(&app, "/projects/R/views", None).await;
    assert_eq!(list["views"], json!([]));
    // A project the caller may not see: 404, as its list.
    assert_eq!(
        get(&app, "/projects/Q/views/V_PUBLIC", Some(&w.outsider))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}
