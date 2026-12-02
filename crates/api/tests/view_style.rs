// SPDX-License-Identifier: GPL-3.0-or-later
//! The style of a vector view (`data.style`): saved alone without the General
//! fields (kept as stored), validated, and refused on non-vector views.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, send, session, user};
use serde_json::json;
use sqlx::PgPool;

struct World {
    publisher: String,
    vt_version: i64,
    rt_version: i64,
}

async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    let publisher = user(db, "publisher@mapx.test").await;
    member(db, "P", publisher, "publisher").await;
    sqlx::query("insert into views (id, type) values ('V', 'vt'), ('R', 'rt')")
        .execute(db)
        .await
        .expect("views");
    let vt_version: i64 = sqlx::query_scalar(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('V', 'vt', 'P', $1, '{public}', '{publishers}',
                   '{"title": {"en": "Lakes"}, "geometry": {"type": "polygon"}, "attribute": {"name": "area", "type": "number"}}')
           returning id"#,
    )
    .bind(publisher)
    .fetch_one(db)
    .await
    .expect("vt");
    let rt_version: i64 = sqlx::query_scalar(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('R', 'rt', 'P', $1, '{public}', '{publishers}', '{"title": {"en": "Raster"}}')
           returning id"#,
    )
    .bind(publisher)
    .fetch_one(db)
    .await
    .expect("rt");
    World {
        publisher: session(db, publisher).await,
        vt_version,
        rt_version,
    }
}

#[sqlx::test(migrations = "../../migrations")]
async fn saves_vector_style_alone_and_preserves_other_fields(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let style = json!({
        "rules": [
            { "value": 0, "value_to": 100, "color": "#2b83ba", "opacity": 0.7, "size": 2, "label_en": "Small" },
            { "value": 100, "color": "#d7191c", "opacity": 0.9, "size": 2, "label_en": "Large" }
        ],
        "nulls": [
            { "value": "", "color": "#a9a9a9", "opacity": 0.5, "label_en": "No data" }
        ],
        "hideNulls": false,
        "includeUpperBoundInInterval": true,
        "reverseLayer": false,
        "polygonBorderConfig": { "enable": true, "enableAutoColor": true, "color": "#000000", "opacity": 0.5 },
        "titleLegend": { "en": "Lake area" }
    });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &json!({ "versionId": w.vt_version.to_string(), "style": style }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let next_version = res["versionId"].as_str().expect("versionId");
    assert_ne!(next_version, w.vt_version.to_string());

    let (_, read) = get(&app, "/projects/P/views/V", Some(&w.publisher)).await;
    let view = &read["view"];
    assert_eq!(view["data"]["title"], json!({ "en": "Lakes" }));
    assert_eq!(view["data"]["attribute"]["name"], "area");
    assert_eq!(view["data"]["style"]["rules"][0]["color"], "#2b83ba");
    assert_eq!(view["data"]["style"]["titleLegend"]["en"], "Lake area");
    assert_eq!(
        view["data"]["style"]["polygonBorderConfig"]["enableAutoColor"],
        true
    );

    // GET .../edit also returns data.style so the style editor loads existing rules.
    let (_, edit_form) = get(&app, "/projects/P/views/V/edit", Some(&w.publisher)).await;
    assert_eq!(
        edit_form["view"]["data"]["style"]["rules"][0]["color"],
        "#2b83ba"
    );
    assert_eq!(
        edit_form["view"]["data"]["style"]["titleLegend"]["en"],
        "Lake area"
    );

    // Saving again with the old version is refused with 409 stale.
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &json!({ "versionId": w.vt_version.to_string(), "style": style }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::CONFLICT, json!("stale"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn refuses_style_on_non_vector_views_and_invalid_payloads(db: PgPool) {
    let w = world(&db).await;
    let app = app(db.clone());
    let valid_style = json!({
        "rules": [{ "value": "all", "color": "#2b83ba", "opacity": 0.8 }]
    });
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/R",
        Some(&w.publisher),
        &json!({ "versionId": w.rt_version.to_string(), "style": valid_style }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_style"))
    );

    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &json!({
            "versionId": w.vt_version.to_string(),
            "style": { "rules": [{ "value": 1, "color": "not-a-hex", "opacity": 0.5 }] }
        }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_style"))
    );

    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/V",
        Some(&w.publisher),
        &json!({
            "versionId": w.vt_version.to_string(),
            "style": { "rules": [], "custom": { "json": "{broken" } }
        }),
    )
    .await;
    assert_eq!(
        (status, res["error"].clone()),
        (StatusCode::BAD_REQUEST, json!("bad_custom_json"))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn classes_for_the_auto_style_editors_only(db: PgPool) {
    project(&db, "P", true).await;
    let publisher = user(&db, "publisher@mapx.test").await;
    member(&db, "P", publisher, "publisher").await;
    let reader = user(&db, "reader@mapx.test").await;
    member(&db, "P", reader, "member").await;
    // Fixture DDL with fixed names (test code only).
    sqlx::raw_sql(
        "create table layers.mx_src_cls (gid serial, pop double precision, kind text, geom geometry(Point, 4326));
         insert into layers.mx_src_cls (pop, kind, geom)
           select v, case when v < 50 then 'low' else 'high' end, ST_SetSRID(ST_MakePoint(6, 46), 4326)
           from generate_series(1, 100) v;
         insert into layers.mx_src_cls (pop, kind, geom) values (-999, 'low', ST_MakePoint(6, 46));
         insert into views (id, type) values ('C', 'vt');",
    )
    .execute(&db)
    .await
    .expect("layer");
    sqlx::query(
        r#"insert into view_versions (view_id, type, project_id, editor_id, readers, editor_groups, data)
           values ('C', 'vt', 'P', $1, '{public}', '{publishers}',
                   '{"source": {"layerInfo": {"name": "mx_src_cls"}}, "attribute": {"name": "pop"},
                     "style": {"nulls": [{"value": -999}], "_sld": "<xml/>"}}')"#,
    )
    .bind(publisher)
    .execute(&db)
    .await
    .expect("view");
    let editor = session(&db, publisher).await;
    let member_session = session(&db, reader).await;
    let app = app(db.clone());

    // Another column than the view shows: refused until the caller may pick the source.
    let (status, _) = get(
        &app,
        "/projects/P/views/C/classes?attribute=kind",
        Some(&editor),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    sqlx::raw_sql("insert into sources (id, type) values ('mx_src_cls', 'vector')")
        .execute(&db)
        .await
        .expect("source");
    sqlx::query(
        "insert into source_versions (source_id, type, project_id, editor_id, data)
         values ('mx_src_cls', 'vector', 'P', $1, '{}'::jsonb)",
    )
    .bind(publisher)
    .execute(&db)
    .await
    .expect("source version");

    let (status, body) = get(
        &app,
        "/projects/P/views/C/classes?method=equal_interval&bins=4",
        Some(&editor),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["kind"], "number");
    assert_eq!(body["count"], 100, "the null value is left out");
    let classes = body["classes"].as_array().expect("classes");
    assert_eq!(classes.len(), 4);
    assert_eq!(classes[0]["from"], 1.0);
    assert_eq!(classes[3]["to"], 100.0);
    let total: i64 = classes.iter().filter_map(|c| c["count"].as_i64()).sum();
    assert_eq!(total, 100, "every value counted once");

    let (status, body) = get(
        &app,
        "/projects/P/views/C/classes?method=jenks&bins=3&attribute=kind",
        Some(&editor),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["kind"], "text");
    assert_eq!(
        body["values"],
        json!([{ "value": "high", "count": 51 }, { "value": "low", "count": 50 }])
    );

    for bad in ["method=x", "bins=1", "bins=101"] {
        let (status, _) = get(
            &app,
            &format!("/projects/P/views/C/classes?{bad}"),
            Some(&editor),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
    let (status, _) = get(
        &app,
        "/projects/P/views/C/classes?attribute=nope",
        Some(&editor),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    // A reader of the view: not for them.
    let (status, _) = get(&app, "/projects/P/views/C/classes", Some(&member_session)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = get(&app, "/projects/P/views/C/classes", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Restyled by another attribute (source and style in one save): the style
    // goes over the one the source change reset, not over the stored one.
    let (_, form) = get(&app, "/projects/P/views/C/edit", Some(&editor)).await;
    let version = form["view"]["versionId"]
        .as_str()
        .expect("versionId")
        .to_owned();
    let (status, res) = send(
        &app,
        "PUT",
        "/projects/P/views/C",
        Some(&editor),
        &json!({
            "versionId": version,
            "source": { "layer": "mx_src_cls", "attribute": "kind", "attributes": ["pop"],
                        "mask": null, "geometry": "point" },
            "style": { "rules": [{ "value": "low", "color": "#2b83ba", "opacity": 1, "label_en": "Low" }] }
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let (_, read) = get(&app, "/projects/P/views/C/edit", Some(&editor)).await;
    let data = &read["view"]["data"];
    assert_eq!(data["attribute"]["name"], "kind");
    assert_eq!(data["style"]["rules"][0]["value"], "low");
    assert!(data["style"].get("_sld").is_none(), "{}", data["style"]);
}
