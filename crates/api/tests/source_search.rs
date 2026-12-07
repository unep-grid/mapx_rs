// SPDX-License-Identifier: GPL-3.0-or-later
//! The source search of a project (the one source picker): who may search,
//! what they find (read or edit), every filter, the sorts, the pages and the
//! facets.

mod common;

use axum::http::StatusCode;
use common::{app, get, member, project, session, user};
use serde_json::{Value, json};
use sqlx::PgPool;

struct Source<'a> {
    id: &'a str,
    kind: &'a str,
    project: &'a str,
    editor: Option<i64>,
    readers: &'a [&'a str],
    editor_groups: &'a [&'a str],
    title: &'a str,
    modified: &'a str,
    data: Value,
}

impl Default for Source<'_> {
    fn default() -> Self {
        Self {
            id: "",
            kind: "vector",
            project: "P",
            editor: None,
            readers: &["publishers"],
            editor_groups: &[],
            title: "",
            modified: "2026-06-01T00:00:00Z",
            data: json!({}),
        }
    }
}

async fn source(db: &PgPool, s: Source<'_>) {
    sqlx::query!(
        "insert into sources (id, type) values ($1, $2)",
        s.id,
        s.kind
    )
    .execute(db)
    .await
    .expect("source");
    let owned = |g: &[&str]| g.iter().map(|x| (*x).to_owned()).collect::<Vec<String>>();
    let mut data = s.data;
    data["meta"]["text"]["title"]["en"] = json!(s.title);
    sqlx::query!(
        "insert into source_versions
           (source_id, type, project_id, editor_id, readers, editor_groups, modified_at, data)
         values ($1, $2, $3, $4, $5::text[], $6::text[], $7::text::timestamptz, $8)",
        s.id,
        s.kind,
        s.project,
        s.editor,
        &owned(s.readers),
        &owned(s.editor_groups),
        s.modified,
        data
    )
    .execute(db)
    .await
    .expect("source version");
}

struct World {
    guest: String,
    member: String,
    publisher: String,
    owner: String,
    owner_id: i64,
    publisher_id: i64,
}

/// Project P: three homonyms "to remove" (points, polygons, a table), a
/// lines layer, an external source, a COG, a vector source without table, a
/// source of another project and one nobody but its owner reads.
async fn world(db: &PgPool) -> World {
    project(db, "P", true).await;
    project(db, "Q", true).await;
    let guest = user(db, "guest@test").await;
    let member_u = user(db, "member@test").await;
    let publisher = user(db, "publisher@test").await;
    let owner = user(db, "owner@test").await;
    member(db, "P", member_u, "member").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", owner, "publisher").await;
    layers(db).await;
    sources(db, owner, publisher).await;
    views(db).await;
    World {
        guest: session(db, guest).await,
        member: session(db, member_u).await,
        publisher: session(db, publisher).await,
        owner: session(db, owner).await,
        owner_id: owner,
        publisher_id: publisher,
    }
}

async fn layers(db: &PgPool) {
    sqlx::raw_sql(
        "create table layers.mx_points (gid serial primary key, name text, geom geometry(Point, 4326));
         insert into layers.mx_points (name, geom)
           select 'p' || i, ST_SetSRID(ST_MakePoint(i, i), 4326) from generate_series(1, 40) i;
         create table layers.mx_polygons (gid serial primary key, a int, b int, c text,
           geom geometry(MultiPolygon, 4326));
         insert into layers.mx_polygons (a, geom)
           select i, ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(i, i), 4326), 0.1))
           from generate_series(1, 5) i;
         create table layers.mx_lines (gid serial primary key, geom geometry(LineString, 4326));
         create table layers.mx_table (gid serial primary key, v int);
         create table layers.mx_private (gid serial primary key, geom geometry(Point, 4326));
         analyze layers.mx_points; analyze layers.mx_polygons;
         analyze layers.mx_lines; analyze layers.mx_table;",
    )
    .execute(db)
    .await
    .expect("layers");
}

async fn sources(db: &PgPool, owner: i64, publisher: i64) {
    let tagged = |tags: &[&str]| json!({ "meta": { "text": { "keywords": { "keys": tags } } } });
    let mine = || Source {
        editor: Some(owner),
        ..Source::default()
    };
    let all = [
        Source {
            id: "mx_points",
            title: "to remove",
            modified: "2026-01-10T00:00:00Z",
            data: tagged(&["water", "risk"]),
            ..mine()
        },
        Source {
            id: "mx_polygons",
            title: "to remove",
            editor: Some(publisher),
            editor_groups: &["publishers"],
            modified: "2026-03-10T00:00:00Z",
            data: tagged(&["water"]),
            ..Source::default()
        },
        Source {
            id: "mx_table",
            kind: "tabular",
            title: "to remove",
            modified: "2026-05-10T00:00:00Z",
            ..mine()
        },
        Source {
            id: "mx_lines",
            title: "Rivers",
            ..mine()
        },
        Source {
            id: "mx_external",
            kind: "external",
            title: "External service",
            ..mine()
        },
        Source {
            id: "mx_cog",
            kind: "cog",
            title: "Elevation",
            data: json!({
                "file": { "key": "sources/mx_cog/x.tif", "size": 2048 },
                "meta": { "spatial": { "bbox": {
                    "lng_min": -10, "lat_min": -5, "lng_max": 10, "lat_max": 5,
                } } },
            }),
            ..mine()
        },
        // No table: never listed.
        Source {
            id: "mx_ghost",
            title: "Ghost",
            ..Source::default()
        },
        Source {
            id: "mx_other",
            kind: "external",
            project: "Q",
            title: "Elsewhere",
            ..Source::default()
        },
        Source {
            id: "mx_private",
            title: "Private",
            readers: &[],
            ..mine()
        },
    ];
    for s in all {
        source(db, s).await;
    }
}

/// Two views of P draw the points, one reads the external metadata.
async fn views(db: &PgPool) {
    for (view, data) in [
        (
            "v1",
            json!({ "source": { "layerInfo": { "name": "mx_points" } } }),
        ),
        (
            "v2",
            json!({ "source": { "layerInfo": { "name": "mx_points" } } }),
        ),
        ("v3", json!({ "source": { "metadataId": "mx_external" } })),
    ] {
        sqlx::query!("insert into views (id, type) values ($1, 'vt')", view)
            .execute(db)
            .await
            .expect("view");
        sqlx::query!(
            "insert into view_versions (view_id, type, project_id, data) values ($1, 'vt', 'P', $2)",
            view,
            data
        )
        .execute(db)
        .await
        .expect("view version");
    }
}

fn ids(body: &Value) -> Vec<&str> {
    body["items"]
        .as_array()
        .expect("items")
        .iter()
        .map(|i| i["id"].as_str().expect("id"))
        .collect()
}

fn item<'a>(body: &'a Value, id: &str) -> &'a Value {
    body["items"]
        .as_array()
        .expect("items")
        .iter()
        .find(|i| i["id"] == id)
        .unwrap_or_else(|| panic!("no item {id}"))
}

const URL: &str = "/projects/P/sources/search";

#[sqlx::test(migrations = "../../migrations")]
async fn who_may_search(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    let (st, _) = get(&app, URL, None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    let (st, _) = get(&app, URL, Some(&w.guest)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // Reading sources is for publishers; a member searches what they edit.
    let (st, _) = get(&app, URL, Some(&w.member)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let (st, body) = get(&app, &format!("{URL}?capability=edit"), Some(&w.member)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["total"], 0);
    let (st, _) = get(&app, URL, Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::OK);
}

#[sqlx::test(migrations = "../../migrations")]
async fn readable_sources_with_what_tells_homonyms_apart(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    let (_, body) = get(&app, URL, Some(&w.publisher)).await;
    // By title, then id; no ghost (no table), no other project, no private.
    assert_eq!(
        ids(&body),
        [
            "mx_cog",
            "mx_external",
            "mx_lines",
            "mx_points",
            "mx_polygons",
            "mx_table"
        ]
    );
    assert_eq!(body["total"], 6);
    assert_eq!(body["next"], Value::Null);
    // The owner also reads the private one.
    let (_, own) = get(&app, URL, Some(&w.owner)).await;
    assert!(ids(&own).contains(&"mx_private"));

    let (_, body) = get(&app, &format!("{URL}?q=To%20Remove"), Some(&w.publisher)).await;
    assert_eq!(ids(&body), ["mx_points", "mx_polygons", "mx_table"]);
    let points = item(&body, "mx_points");
    assert_eq!(points["type"], "vector");
    assert_eq!(points["title"]["en"], "to remove");
    assert_eq!(points["geometry"], json!(["point"]));
    assert_eq!(points["rows"], 40);
    assert_eq!(points["fields"], 1);
    assert_eq!(points["views"], 2);
    assert_eq!(points["tags"], json!(["water", "risk"]));
    assert_eq!(points["editor"]["email"], "owner@test");
    assert_eq!(points["modifiedAt"], "2026-01-10T00:00:00Z");
    assert_eq!(points["editable"], false);
    let polygons = item(&body, "mx_polygons");
    assert_eq!(polygons["geometry"], json!(["polygon"]));
    assert_eq!(polygons["rows"], 5);
    assert_eq!(polygons["fields"], 3);
    assert_eq!(polygons["views"], 0);
    assert_eq!(polygons["editable"], true);
    let table = item(&body, "mx_table");
    assert_eq!(table["type"], "tabular");
    assert_eq!(table["geometry"], json!([]));

    // A hosted file: its size, no rows.
    let (_, body) = get(&app, &format!("{URL}?type=cog"), Some(&w.publisher)).await;
    let cog = item(&body, "mx_cog");
    assert_eq!(cog["bytes"], 2048);
    assert_eq!(cog["rows"], Value::Null);
    // The id is searched too.
    let (_, body) = get(&app, &format!("{URL}?q=mx_ext"), Some(&w.publisher)).await;
    assert_eq!(ids(&body), ["mx_external"]);
    assert_eq!(item(&body, "mx_external")["views"], 1);
}

#[sqlx::test(migrations = "../../migrations")]
async fn editable_sources_only(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    // Tables the caller edits (their own, or by a group of their role):
    // vector and tabular, whatever the types asked.
    let (_, body) = get(&app, &format!("{URL}?capability=edit"), Some(&w.owner)).await;
    assert_eq!(
        ids(&body),
        [
            "mx_private",
            "mx_lines",
            "mx_points",
            "mx_polygons",
            "mx_table"
        ]
    );
    let (_, body) = get(
        &app,
        &format!("{URL}?capability=edit&type=external&type=tabular"),
        Some(&w.owner),
    )
    .await;
    assert_eq!(ids(&body), ["mx_table"]);
    // By group.
    let (_, body) = get(&app, &format!("{URL}?capability=edit"), Some(&w.publisher)).await;
    assert_eq!(ids(&body), ["mx_polygons"]);
}

#[sqlx::test(migrations = "../../migrations")]
async fn filters(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    let found = async |query: &str| {
        let (st, body) = get(&app, &format!("{URL}?{query}"), Some(&w.publisher)).await;
        assert_eq!(st, StatusCode::OK, "{query}");
        ids(&body)
            .into_iter()
            .map(str::to_owned)
            .collect::<Vec<_>>()
    };

    assert_eq!(
        found("type=vector").await,
        ["mx_lines", "mx_points", "mx_polygons"]
    );
    assert_eq!(
        found("type=cog&type=external").await,
        ["mx_cog", "mx_external"]
    );
    assert_eq!(found("geometry=polygon").await, ["mx_polygons"]);
    assert_eq!(
        found("geometry=point&geometry=line").await,
        ["mx_lines", "mx_points"]
    );
    assert_eq!(
        found(&format!("editor={}", w.publisher_id)).await,
        ["mx_polygons"]
    );
    assert_eq!(found("tag=risk").await, ["mx_points"]);
    assert_eq!(found("tag=water").await, ["mx_points", "mx_polygons"]);
    assert_eq!(
        found("from=2026-03-01&to=2026-05-10").await,
        ["mx_polygons", "mx_table"]
    );
    assert_eq!(found("to=2026-01-31").await, ["mx_points"]);
    assert_eq!(found("rows_min=10").await, ["mx_points"]);
    assert_eq!(found("rows_min=1&rows_max=10").await, ["mx_polygons"]);
    assert_eq!(
        found("q=to%20remove&exclude=mx_points&exclude=mx_table").await,
        ["mx_polygons"]
    );
    assert_eq!(
        found("q=to%20remove&type=vector&geometry=point").await,
        ["mx_points"]
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn sorts_and_pages(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    let (_, body) = get(
        &app,
        &format!("{URL}?sort=modified&desc=1&limit=2"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(body["total"], 6);
    assert_eq!(body["next"], 2);
    assert_eq!(body["items"].as_array().expect("items").len(), 2);
    let (_, body) = get(
        &app,
        &format!("{URL}?q=to%20remove&sort=modified&desc=1"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(ids(&body), ["mx_table", "mx_polygons", "mx_points"]);
    let (_, body) = get(
        &app,
        &format!("{URL}?type=vector&sort=rows&desc=1"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(ids(&body), ["mx_points", "mx_polygons", "mx_lines"]);
    let (_, body) = get(
        &app,
        &format!("{URL}?sort=title&desc=1&limit=1"),
        Some(&w.publisher),
    )
    .await;
    assert_eq!(ids(&body), ["mx_table"]);

    // Pages follow each other and end.
    let (_, a) = get(&app, &format!("{URL}?limit=4"), Some(&w.publisher)).await;
    assert_eq!(a["next"], 4);
    let (_, b) = get(&app, &format!("{URL}?limit=4&offset=4"), Some(&w.publisher)).await;
    assert_eq!(ids(&b), ["mx_polygons", "mx_table"]);
    assert_eq!(b["next"], Value::Null);
    assert_eq!(b["total"], 6);
}

#[sqlx::test(migrations = "../../migrations")]
async fn facets_count_the_text_matches(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    // Facets ignore the facet filters (the choice stays open), not the text.
    let (_, body) = get(&app, &format!("{URL}?type=cog"), Some(&w.publisher)).await;
    let f = &body["facets"];
    assert_eq!(
        f["type"],
        json!({ "vector": 3, "tabular": 1, "external": 1, "cog": 1 })
    );
    assert_eq!(
        f["geometry"],
        json!({ "point": 1, "line": 1, "polygon": 1 })
    );
    assert_eq!(f["tag"], json!({ "water": 2, "risk": 1 }));
    let editors = f["editor"].as_array().expect("editors");
    assert_eq!(editors.len(), 2);
    assert_eq!(editors[0]["id"], w.owner_id);
    assert_eq!(editors[0]["email"], "owner@test");
    assert_eq!(editors[0]["count"], 5);

    let (_, body) = get(&app, &format!("{URL}?q=to%20remove"), Some(&w.publisher)).await;
    assert_eq!(body["facets"]["type"], json!({ "vector": 2, "tabular": 1 }));

    // The scope of a picker bounds the list and the facets; a filter of the
    // user never widens it.
    let scoped = format!("{URL}?accept=vector&accept=tabular");
    let (_, body) = get(&app, &scoped, Some(&w.publisher)).await;
    assert_eq!(body["total"], 4);
    assert_eq!(body["facets"]["type"], json!({ "vector": 3, "tabular": 1 }));
    let (_, body) = get(&app, &format!("{scoped}&type=cog"), Some(&w.publisher)).await;
    assert_eq!(body["total"], 0);
    assert_eq!(body["facets"]["type"], json!({ "vector": 3, "tabular": 1 }));
    let masks = format!("{URL}?accept_geometry=polygon");
    let (_, body) = get(&app, &masks, Some(&w.publisher)).await;
    assert_eq!(ids(&body), ["mx_polygons"]);
    assert_eq!(body["facets"]["type"], json!({ "vector": 1 }));
    assert_eq!(body["facets"]["geometry"], json!({ "polygon": 1 }));
}

#[sqlx::test(migrations = "../../migrations")]
async fn bad_queries_are_refused(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);
    for query in [
        "type=shapefile",
        "accept=shapefile",
        "accept_geometry=cube",
        "geometry=cube",
        "capability=own",
        "sort=colour",
        "limit=0",
        "limit=500",
        "offset=-1",
        "editor=me",
        "from=yesterday",
        "to=2026-13-40",
        "rows_min=-3",
        "exclude=Not%20An%20Id",
    ] {
        let (st, body) = get(&app, &format!("{URL}?{query}"), Some(&w.publisher)).await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "{query}");
        assert_eq!(body["error"], "bad_query", "{query}");
    }
    let long = "x".repeat(300);
    let (st, _) = get(&app, &format!("{URL}?q={long}"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[sqlx::test(migrations = "../../migrations")]
async fn addresses_uses_and_odd_metadata(db: PgPool) {
    let w = world(&db).await;
    let gone = user(&db, "gone@test").await;
    let hidden = user(&db, "hidden@test").await;
    member(&db, "P", hidden, "publisher").await;
    sqlx::raw_sql(
        "update users set is_hidden = true where email = 'hidden@test';
         create table layers.mx_odd (gid serial primary key);",
    )
    .execute(&db)
    .await
    .expect("setup");
    for s in [
        // No owner, read by a group.
        Source {
            id: "mx_odd",
            kind: "tabular",
            ..Source::default()
        },
        Source {
            id: "mx_gone",
            kind: "external",
            title: "Gone",
            editor: Some(gone),
            ..Source::default()
        },
        Source {
            id: "mx_hidden",
            kind: "external",
            title: "Hidden",
            editor: Some(hidden),
            ..Source::default()
        },
    ] {
        source(&db, s).await;
    }
    // Metadata of no known shape, a grant to the member, a mask in use.
    sqlx::raw_sql(
        r#"update source_versions
             set data = '{"meta": {"text": {"title": null, "keywords": {"keys": [null, "x", 3]}}}}'
             where source_id = 'mx_odd';
           insert into source_version_editors (version_id, user_id)
             select s.id, u.id from sources_current s, users u
             where s.source_id = 'mx_points' and u.email = 'member@test';
           insert into views (id, type) values ('v4', 'vt');
           insert into view_versions (view_id, type, project_id, data) values ('v4', 'vt', 'P',
             '{"source": {"layerInfo": {"name": "mx_lines", "maskName": "mx_polygons"}}}');"#,
    )
    .execute(&db)
    .await
    .expect("odd");
    let app = app(db);

    let (st, body) = get(&app, &format!("{URL}?limit=100"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::OK);
    let odd = item(&body, "mx_odd");
    assert_eq!(odd["title"], json!({}));
    assert_eq!(odd["tags"], json!(["x"]));
    assert_eq!(odd["editor"], Value::Null);
    assert_eq!(odd["editable"], false);
    assert_eq!(body["facets"]["tag"]["x"], 1);
    // Addresses show to members, but of a hidden user.
    assert_eq!(item(&body, "mx_gone")["editor"]["email"], "gone@test");
    assert_eq!(item(&body, "mx_gone")["editor"]["id"], gone);
    assert_eq!(item(&body, "mx_hidden")["editor"]["email"], Value::Null);
    assert_eq!(item(&body, "mx_points")["editor"]["email"], "owner@test");
    let editors = body["facets"]["editor"].as_array().expect("editors");
    assert_eq!(editors.len(), 3);
    // A mask is a use.
    assert_eq!(item(&body, "mx_polygons")["views"], 1);
    let (st, body) = get(&app, &format!("{URL}?q=mx_od"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(ids(&body), ["mx_odd"]);

    // A member finds the table they were granted.
    let (_, body) = get(&app, &format!("{URL}?capability=edit"), Some(&w.member)).await;
    assert_eq!(ids(&body), ["mx_points"]);
    let points = item(&body, "mx_points");
    assert_eq!(points["editor"]["email"], "owner@test");
    assert_eq!(points["views"], 2);
    assert_eq!(points["editable"], true);
    assert_eq!(body["facets"]["editor"][0]["id"], w.owner_id);

    // Past the last match: an empty page, no next one.
    let (st, body) = get(&app, &format!("{URL}?offset=100"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["items"], json!([]));
    assert_eq!(body["next"], Value::Null);
    let (st, _) = get(&app, &format!("{URL}?offset=2000000"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

fn preview(id: &str) -> String {
    format!("/projects/P/sources/{id}/preview")
}

fn features(body: &Value) -> i64 {
    body["cells"]
        .as_array()
        .expect("cells")
        .iter()
        .map(|c| c[2].as_i64().expect("count"))
        .sum()
}

#[sqlx::test(migrations = "../../migrations")]
async fn previews_say_where_the_features_are(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    // Forty points on a diagonal: a square grid, every point counted once.
    let (st, body) = get(&app, &preview("mx_points"), Some(&w.publisher)).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(body["type"], "vector");
    assert_eq!(body["extent"], json!([1, 1, 40, 40]));
    assert_eq!((&body["cols"], &body["rows"]), (&json!(16), &json!(16)));
    assert_eq!(features(&body), 40);
    assert_eq!(body["sampled"], false);
    // Row 0 is the north: the point (40, 40) is in the last column of it.
    assert_eq!(body["cells"][0][0], 15);
    assert_eq!(body["cells"][0][1], 0);

    let (_, body) = get(&app, &preview("mx_polygons"), Some(&w.publisher)).await;
    assert_eq!(features(&body), 5);

    // No feature, no geometry: nothing to draw.
    for id in ["mx_lines", "mx_table", "mx_external"] {
        let (st, body) = get(&app, &preview(id), Some(&w.publisher)).await;
        assert_eq!(st, StatusCode::OK, "{id}");
        assert_eq!(body["extent"], Value::Null, "{id}");
        assert_eq!(body["cells"], json!([]), "{id}");
    }

    // A hosted file: the box read from its header at upload.
    let (_, body) = get(&app, &preview("mx_cog"), Some(&w.publisher)).await;
    assert_eq!(body["type"], "cog");
    assert_eq!(body["extent"], json!([-10.0, -5.0, 10.0, 5.0]));
    assert_eq!(body["cells"], json!([]));
}

#[sqlx::test(migrations = "../../migrations")]
async fn previews_are_for_who_may_pick_the_source(db: PgPool) {
    let w = world(&db).await;
    let app = app(db);

    let (st, _) = get(&app, &preview("mx_points"), None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    let (st, _) = get(&app, &preview("mx_points"), Some(&w.guest)).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    // A member neither reads nor edits it; a source of another project, one
    // without table, one nobody else reads, a name that is no id: not found.
    let (st, _) = get(&app, &preview("mx_points"), Some(&w.member)).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    for id in [
        "mx_other",
        "mx_ghost",
        "mx_private",
        "mx_nothing",
        "Not%20An%20Id",
    ] {
        let (st, _) = get(&app, &preview(id), Some(&w.publisher)).await;
        assert_eq!(st, StatusCode::NOT_FOUND, "{id}");
    }
    let (st, _) = get(&app, &preview("mx_private"), Some(&w.owner)).await;
    assert_eq!(st, StatusCode::OK);
}

#[sqlx::test(migrations = "../../migrations")]
async fn coverage_of_a_large_layer_is_sampled(db: PgPool) {
    sqlx::raw_sql(
        "create table layers.mx_many (gid serial primary key, geom geometry(Point, 3857));
         insert into layers.mx_many (geom)
           select ST_SetSRID(ST_MakePoint(i * 100, (i % 500) * 100), 3857)
           from generate_series(1, 50000) i;
         analyze layers.mx_many;",
    )
    .execute(&db)
    .await
    .expect("layer");
    let coverage = |sample: i32| {
        sqlx::query_scalar!("select mapx_source_coverage('mx_many', 8, $1)", sample).fetch_one(&db)
    };
    // All of it: every row counted, the box in degrees, wider than high.
    let all = coverage(100_000).await.expect("all").expect("coverage");
    assert_eq!(all["sampled"], false);
    assert_eq!(features(&all), 50_000);
    assert_eq!((&all["cols"], &all["rows"]), (&json!(8), &json!(1)));
    let east = all["extent"][2].as_f64().expect("east");
    assert!((44.0..46.0).contains(&east), "{east}");
    // A sample: about the rows asked, never all of them.
    let part = coverage(5_000).await.expect("part").expect("coverage");
    assert_eq!(part["sampled"], true);
    let counted = features(&part);
    assert!((500..25_000).contains(&counted), "{counted}");
    // Not a layer, not an id.
    let none = sqlx::query_scalar!("select mapx_source_coverage('mx_nothing', 8)")
        .fetch_one(&db)
        .await
        .expect("none");
    assert_eq!(none, None);
    assert!(
        sqlx::query_scalar!("select mapx_source_coverage('a b', 8)")
            .fetch_one(&db)
            .await
            .is_err()
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn coverage_of_odd_layers(db: PgPool) {
    sqlx::raw_sql(
        "create table layers.mx_one (gid serial primary key, geom geometry(Polygon, 4326));
         insert into layers.mx_one (geom) values (ST_MakeEnvelope(10, 20, 30, 25, 4326));
         create table layers.mx_same (gid serial primary key, geom geometry(Point, 4326));
         insert into layers.mx_same (geom)
           select ST_SetSRID(ST_MakePoint(5, 5), 4326) from generate_series(1, 2);
         create table layers.mx_metres (gid serial primary key, geom geometry);
         insert into layers.mx_metres (geom) values (ST_MakePoint(500000, 4000000));
         create table layers.mx_degrees (gid serial primary key, geom geometry);
         insert into layers.mx_degrees (geom) values (ST_MakePoint(1, 2)), (null);
         create table layers.mx_tagged (gid serial primary key, geom geometry);
         insert into layers.mx_tagged (geom)
           values (ST_SetSRID(ST_MakePoint(1113194.9, 0), 3857));
         create table layers.mx_unknown (gid serial primary key, geom geometry);
         insert into layers.mx_unknown (geom) values (ST_SetSRID(ST_MakePoint(1, 2), 990001));
         create table layers.mx_raw (gid serial primary key, geom geometry(Point, 4326));
         insert into layers.mx_raw (geom)
           select ST_SetSRID(ST_MakePoint(i % 90, i % 45), 4326)
           from generate_series(1, 30000) i;",
    )
    .execute(&db)
    .await
    .expect("layers");
    let coverage = |id: &'static str, sample: i32| {
        sqlx::query_scalar!("select mapx_source_coverage($1, 16, $2)", id, sample).fetch_one(&db)
    };
    // One polygon: its own box (not its centre), the grid by its shape.
    let one = coverage("mx_one", 20_000)
        .await
        .expect("one")
        .expect("coverage");
    assert_eq!(one["extent"], json!([10, 20, 30, 25]));
    assert_eq!((&one["cols"], &one["rows"]), (&json!(16), &json!(4)));
    assert_eq!(one["cells"], json!([[8, 2, 1]]));
    // Features at one place: one cell.
    let same = coverage("mx_same", 20_000)
        .await
        .expect("same")
        .expect("coverage");
    assert_eq!((&same["cols"], &same["rows"]), (&json!(1), &json!(1)));
    assert_eq!(same["cells"], json!([[0, 0, 2]]));
    // No reference system: drawn when in degrees only.
    assert_eq!(coverage("mx_metres", 20_000).await.expect("metres"), None);
    let degrees = coverage("mx_degrees", 20_000).await.expect("degrees");
    assert_eq!(degrees.expect("coverage")["extent"], json!([1, 2, 1, 2]));
    // Never analyzed: no statistics, the cost bounded all the same.
    let raw = coverage("mx_raw", 1_000)
        .await
        .expect("raw")
        .expect("coverage");
    assert_eq!(raw["sampled"], true);
    assert!(features(&raw) <= 1_001, "{}", features(&raw));
    // A column without reference system: that of its geometries.
    let tagged = coverage("mx_tagged", 20_000).await.expect("tagged");
    let east = tagged.expect("coverage")["extent"][0]
        .as_f64()
        .expect("east");
    assert!((9.99..10.01).contains(&east), "{east}");
    // One PostGIS does not know: nothing to draw, not a failure.
    assert_eq!(coverage("mx_unknown", 20_000).await.expect("unknown"), None);
}
