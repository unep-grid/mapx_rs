// SPDX-License-Identifier: GPL-3.0-or-later
//! Transactional source editing tests: atomic PostgreSQL locks (table &
//! geometry), cell updates with type validation and rollback, and geometry
//! updates with developer permission and MULTI* promotion.

mod common;

use common::{project, user};
use mapx_api::source_edit_ws::{
    EditError, LockScope, acquire_lock, apply_cell_updates, apply_geom_update, refresh_lock,
    release_lock,
};
use serde_json::json;
use sqlx::PgPool;

const SESSION_A: &str = "11111111-1111-4111-8111-111111111111";
const SESSION_B: &str = "22222222-2222-4222-8222-222222222222";

async fn setup_source(db: &PgPool) -> (i64, i64) {
    project(db, "P", true).await;
    let u1 = user(db, "alice@test").await;
    let u2 = user(db, "bob@test").await;

    sqlx::query!("insert into sources (id, type) values ('mx_poly_edit', 'vector')")
        .execute(db)
        .await
        .expect("source");
    sqlx::query!(
        "insert into source_versions (source_id, type, project_id, editor_id, data)
         values ('mx_poly_edit', 'vector', 'P', $1, '{}'::jsonb)",
        u1
    )
    .execute(db)
    .await
    .expect("version");

    sqlx::raw_sql(
        "create table layers.mx_poly_edit (
            gid serial primary key,
            name text not null,
            pop integer,
            active boolean,
            geom geometry(MultiPolygon, 4326)
         );
         insert into layers.mx_poly_edit (name, pop, active, geom) values
           ('Zone A', 100, true, ST_Multi(ST_MakeEnvelope(6.0, 46.0, 7.0, 47.0, 4326))),
           ('Zone B', 250, false, null);",
    )
    .execute(db)
    .await
    .expect("layer");

    (u1, u2)
}

#[sqlx::test(migrations = "../../migrations")]
async fn locks_are_mutually_exclusive_across_sessions_and_scopes(db: PgPool) {
    let (u1, u2) = setup_source(&db).await;

    // Session A acquires table lock.
    let locks = acquire_lock(
        &db,
        "mx_poly_edit",
        LockScope::Table,
        SESSION_A,
        u1,
        "alice@test",
    )
    .await
    .expect("acquire table lock");
    assert_eq!(locks["table"]["email"], "alice@test");
    assert!(locks["geometry"].is_null());

    // Session B cannot acquire table OR geometry lock while A holds table lock.
    let err = acquire_lock(
        &db,
        "mx_poly_edit",
        LockScope::Geometry,
        SESSION_B,
        u2,
        "bob@test",
    )
    .await
    .expect_err("must be locked");
    assert_eq!(
        err,
        EditError::Locked {
            scope: "table".into(),
            by_email: "alice@test".into(),
        }
    );

    // Refresh works for owner, not for B.
    assert!(
        refresh_lock(&db, "mx_poly_edit", LockScope::Table, SESSION_A)
            .await
            .expect("refresh A")
    );
    assert!(
        !refresh_lock(&db, "mx_poly_edit", LockScope::Table, SESSION_B)
            .await
            .expect("refresh B")
    );

    // Releasing A frees the source for B to acquire geometry lock.
    let (released, locks) = release_lock(&db, "mx_poly_edit", Some(LockScope::Table), SESSION_A)
        .await
        .expect("release");
    assert!(released);
    assert!(locks["table"].is_null());

    let locks = acquire_lock(
        &db,
        "mx_poly_edit",
        LockScope::Geometry,
        SESSION_B,
        u2,
        "bob@test",
    )
    .await
    .expect("acquire geom lock");
    assert_eq!(locks["geometry"]["email"], "bob@test");
}

#[sqlx::test(migrations = "../../migrations")]
async fn cell_updates_validate_types_rollback_atomically_and_respect_locks(db: PgPool) {
    let (u1, _) = setup_source(&db).await;

    // Valid multi-cell batch.
    let patches = apply_cell_updates(
        &db,
        "mx_poly_edit",
        SESSION_A,
        &json!([
            { "gid": 1, "column": "name", "value": "Zone A+" },
            { "gid": 1, "column": "pop", "value": 333 },
            { "gid": 2, "column": "active", "value": true }
        ]),
    )
    .await
    .expect("valid batch");
    assert_eq!(patches.as_array().expect("arr").len(), 3);
    assert_eq!(patches[1]["value"], 333);

    // Invalid second cell rolls back the first cell atomically.
    let err = apply_cell_updates(
        &db,
        "mx_poly_edit",
        SESSION_A,
        &json!([
            { "gid": 1, "column": "name", "value": "Should Rollback" },
            { "gid": 1, "column": "pop", "value": "not-an-integer" }
        ]),
    )
    .await
    .expect_err("invalid int must fail");
    assert!(matches!(err, EditError::Invalid(_)));

    let name: String = sqlx::query_scalar("select name from layers.mx_poly_edit where gid = 1")
        .fetch_one(&db)
        .await
        .expect("read back");
    assert_eq!(name, "Zone A+");

    // Cannot edit gid.
    let err = apply_cell_updates(
        &db,
        "mx_poly_edit",
        SESSION_A,
        &json!([{ "gid": 1, "column": "gid", "value": 99 }]),
    )
    .await
    .expect_err("gid must be rejected");
    assert!(matches!(err, EditError::Invalid(_)));

    // Locked by A -> B cannot write.
    acquire_lock(
        &db,
        "mx_poly_edit",
        LockScope::Table,
        SESSION_A,
        u1,
        "alice@test",
    )
    .await
    .expect("lock");
    let err = apply_cell_updates(
        &db,
        "mx_poly_edit",
        SESSION_B,
        &json!([{ "gid": 1, "column": "pop", "value": 1 }]),
    )
    .await
    .expect_err("locked");
    assert!(matches!(err, EditError::Locked { .. }));
}

#[sqlx::test(migrations = "../../migrations")]
async fn geom_updates_enforce_developer_acl_promote_multi_and_clear(db: PgPool) {
    let _ = setup_source(&db).await;

    let polygon = json!({
        "type": "Feature",
        "properties": {},
        "geometry": {
            "type": "Polygon",
            "coordinates": [[[7.0, 46.0], [8.0, 46.0], [8.0, 47.0], [7.0, 47.0], [7.0, 46.0]]]
        }
    });

    // Non-developer is forbidden.
    let err = apply_geom_update(&db, "mx_poly_edit", SESSION_A, false, 2, Some(&polygon))
        .await
        .expect_err("must be forbidden");
    assert!(matches!(err, EditError::Forbidden(_)));

    // Developer updates a MultiPolygon column with a single Polygon Feature -> promoted via ST_Multi.
    let updated = apply_geom_update(&db, "mx_poly_edit", SESSION_A, true, 2, Some(&polygon))
        .await
        .expect("geom update");
    assert_eq!(updated["gid"], 2);
    assert_eq!(updated["geomStatus"], "present");
    let bbox = updated["bbox"].as_array().expect("bbox");
    assert!((bbox[0].as_f64().expect("minx") - 7.0).abs() < 1e-6);
    assert!((bbox[2].as_f64().expect("maxx") - 8.0).abs() < 1e-6);

    // Clearing geometry sets geomStatus to 'null'.
    let cleared = apply_geom_update(&db, "mx_poly_edit", SESSION_A, true, 2, None)
        .await
        .expect("clear geom");
    assert_eq!(cleared["geomStatus"], "null");
    assert!(cleared["bbox"].is_null());
}
