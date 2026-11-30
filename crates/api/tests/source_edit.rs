// SPDX-License-Identifier: GPL-3.0-or-later
//! Transactional source editing tests: atomic PostgreSQL locks (table &
//! geometry), cell updates with type validation and rollback, and geometry
//! updates with developer permission and MULTI* promotion.

mod common;

use common::{project, user};
use mapx_api::source_edit_ws::{
    EditError, LockScope, acquire_lock, add_column, add_row, apply_cell_updates, apply_geom_update,
    duplicate_column, refresh_lock, release_lock, remove_column, remove_rows, rename_column,
    repair_geom, validate_geom,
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

#[sqlx::test(migrations = "../../migrations")]
async fn schema_and_row_ops_update_table_views_and_protect_reserved_columns(db: PgPool) {
    let _ = setup_source(&db).await;

    // Register a view referencing `pop` on `mx_poly_edit`.
    sqlx::query!("insert into views (id, type) values ('V_RENAME', 'vt')")
        .execute(&db)
        .await
        .expect("view");
    let vdata = json!({
        "source": { "layerInfo": { "name": "mx_poly_edit" } },
        "attribute": { "name": "pop", "names": ["pop", "name"] }
    });
    sqlx::query!(
        "insert into view_versions (view_id, type, project_id, readers, data)
         values ('V_RENAME', 'vt', 'P', '{public}', $1)",
        vdata
    )
    .execute(&db)
    .await
    .expect("view version");

    // Add column with whitelisted type; reject bad type or bad name.
    let col = add_column(&db, "mx_poly_edit", SESSION_A, "notes", "text")
        .await
        .expect("add_column");
    assert_eq!(col["name"], "notes");
    assert_eq!(col["simpleType"], "string");
    assert!(
        add_column(&db, "mx_poly_edit", SESSION_A, "bad;drop", "text")
            .await
            .is_err()
    );
    assert!(
        add_column(&db, "mx_poly_edit", SESSION_A, "ok_name", "xml")
            .await
            .is_err()
    );

    // Rename `pop` -> `population` updates both layer and referencing view.
    let renamed = rename_column(&db, "mx_poly_edit", SESSION_A, "pop", "population")
        .await
        .expect("rename");
    assert_eq!(renamed["to"], "population");
    let view_after: serde_json::Value =
        sqlx::query_scalar("select data from views_current where view_id = 'V_RENAME'")
            .fetch_one(&db)
            .await
            .expect("view after");
    assert_eq!(view_after["attribute"]["name"], "population");
    assert_eq!(view_after["attribute"]["names"][0], "population");

    // Duplicate column copies values.
    let dup = duplicate_column(&db, "mx_poly_edit", SESSION_A, "population", "pop_copy")
        .await
        .expect("duplicate");
    assert_eq!(dup["name"], "pop_copy");
    let copied: i32 = sqlx::query_scalar("select pop_copy from layers.mx_poly_edit where gid = 1")
        .fetch_one(&db)
        .await
        .expect("copied");
    assert_eq!(copied, 100);

    // Remove column protects gid/geom and drops user columns.
    assert!(
        remove_column(&db, "mx_poly_edit", SESSION_A, "gid")
            .await
            .is_err()
    );
    assert!(
        remove_column(&db, "mx_poly_edit", SESSION_A, "geom")
            .await
            .is_err()
    );
    remove_column(&db, "mx_poly_edit", SESSION_A, "pop_copy")
        .await
        .expect("remove pop_copy");

    // Add row (make `name` nullable first or pass default) & remove rows.
    sqlx::raw_sql("alter table layers.mx_poly_edit alter column name drop not null")
        .execute(&db)
        .await
        .expect("nullable");
    let added = add_row(&db, "mx_poly_edit", SESSION_A, true, None)
        .await
        .expect("add_row");
    let new_gid = added["gid"].as_i64().expect("new gid");
    assert!(new_gid >= 3);

    let removed = remove_rows(&db, "mx_poly_edit", SESSION_A, &[new_gid])
        .await
        .expect("remove_rows");
    assert_eq!(removed["gids"][0], new_gid);
}

#[sqlx::test(migrations = "../../migrations")]
async fn validate_and_repair_geom_detects_and_fixes_bowtie_polygon(db: PgPool) {
    let _ = setup_source(&db).await;

    // Insert a self-intersecting bowtie polygon directly into row 2.
    sqlx::raw_sql(
        "update layers.mx_poly_edit
         set geom = ST_Multi(ST_GeomFromText('POLYGON((0 0, 2 2, 2 0, 0 2, 0 0))', 4326))
         where gid = 2",
    )
    .execute(&db)
    .await
    .expect("bowtie");

    let before = validate_geom(&db, "mx_poly_edit").await.expect("validate");
    assert_eq!(before["invalid"], 1);
    assert_eq!(before["samples"][0]["gid"], 2);

    // Non-developer cannot repair.
    assert!(matches!(
        repair_geom(&db, "mx_poly_edit", SESSION_A, false).await,
        Err(EditError::Forbidden(_))
    ));

    let rep = repair_geom(&db, "mx_poly_edit", SESSION_A, true)
        .await
        .expect("repair");
    assert_eq!(rep["repaired"], 1);

    let after = validate_geom(&db, "mx_poly_edit")
        .await
        .expect("validate after");
    assert_eq!(after["invalid"], 0);
    assert_eq!(after["valid"], 2);
}
