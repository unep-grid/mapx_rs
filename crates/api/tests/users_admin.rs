// SPDX-License-Identifier: GPL-3.0-or-later
//! Root user management (docs/auth.md, "Users"): root lists and searches the
//! accounts, disables one (no sign-in, sessions ended) and enables it again,
//! and deletes one with the guards of an account deletion: never a root
//! account, never the last admin of a project, never root's own account here.

mod common;

use axum::http::StatusCode;
use common::{
    CREATOR_ID, ROOT_ID, app_and_outbox, get, member, project, send, session, take, user,
    user_with_id,
};
use serde_json::json;
use sqlx::PgPool;

#[sqlx::test(migrations = "../../migrations")]
async fn root_lists_disables_enables_and_deletes_accounts(db: PgPool) {
    project(&db, "P", true).await;
    let root = user_with_id(&db, ROOT_ID, "root@mapx.test").await;
    let creator = user_with_id(&db, CREATOR_ID, "creator@mapx.test").await;
    let ana = user(&db, "ana@mapx.test").await;
    let bob = user(&db, "bob@mapx.test").await;
    member(&db, "P", ana, "member").await;
    member(&db, "P", bob, "admin").await;
    let root_cookie = session(&db, root).await;
    let ana_cookie = session(&db, ana).await;
    let creator_cookie = session(&db, creator).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);

    // Root only.
    assert_eq!(
        get(&app, "/users", Some(&creator_cookie)).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(get(&app, "/users", None).await.0, StatusCode::UNAUTHORIZED);
    // Listed by address with their flags and project count; searched by address.
    let (status, body) = get(&app, "/users", Some(&root_cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["total"], 4);
    let emails: Vec<&str> = body["users"]
        .as_array()
        .expect("users")
        .iter()
        .filter_map(|u| u["email"].as_str())
        .collect();
    assert_eq!(
        emails,
        [
            "ana@mapx.test",
            "bob@mapx.test",
            "creator@mapx.test",
            "root@mapx.test"
        ]
    );
    assert_eq!(body["users"][0]["projects"], 1);
    assert_eq!(body["users"][2]["isProjectCreator"], true);
    assert_eq!(body["users"][3]["isRoot"], true);
    let (_, found) = get(&app, "/users?q=BO", Some(&root_cookie)).await;
    assert_eq!(
        (found["total"].clone(), found["users"][0]["email"].clone()),
        (json!(1), json!("bob@mapx.test"))
    );
    assert_eq!(
        get(&app, "/users?limit=500", Some(&root_cookie)).await.0,
        StatusCode::BAD_REQUEST
    );

    // Disabled: its session ends, a sign-in code opens none.
    let path = format!("/users/{ana}/disabled");
    let (status, body) = send(
        &app,
        "PUT",
        &path,
        Some(&root_cookie),
        &json!({ "disabled": true }),
    )
    .await;
    assert_eq!(
        (status, body),
        (StatusCode::OK, json!({ "disabled": true }))
    );
    assert_eq!(
        get(&app, "/auth/account", Some(&ana_cookie)).await.0,
        StatusCode::UNAUTHORIZED
    );
    send(
        &app,
        "POST",
        "/auth/code",
        None,
        &json!({ "email": "ana@mapx.test" }),
    )
    .await;
    let code = take(&outbox)
        .iter()
        .rev()
        .find(|m| m.to == "ana@mapx.test")
        .and_then(|m| {
            m.text
                .split_whitespace()
                .find(|w| w.len() == 19)
                .map(str::to_owned)
        })
        .expect("code");
    let (status, _) = send(
        &app,
        "POST",
        "/auth/session",
        None,
        &json!({ "email": "ana@mapx.test", "code": code }),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (_, listed) = get(&app, "/users?q=ana", Some(&root_cookie)).await;
    assert_eq!(listed["users"][0]["isDisabled"], true);
    // Enabled again.
    let (status, _) = send(
        &app,
        "PUT",
        &path,
        Some(&root_cookie),
        &json!({ "disabled": false }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // The last admin of a project is never disabled (it could not act).
    let (status, body) = send(
        &app,
        "PUT",
        &format!("/users/{bob}/disabled"),
        Some(&root_cookie),
        &json!({ "disabled": true }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone(), body["projects"].clone()),
        (StatusCode::CONFLICT, json!("last_admin"), json!(["P"]))
    );
    // A count past the last page stays the count.
    let (_, past) = get(&app, "/users?offset=100", Some(&root_cookie)).await;
    assert_eq!(
        (past["users"].clone(), past["total"].clone()),
        (json!([]), json!(4))
    );
    // Never root, never itself.
    let (status, body) = send(
        &app,
        "PUT",
        &format!("/users/{root}/disabled"),
        Some(&root_cookie),
        &json!({ "disabled": true }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("root"))
    );

    // Deleted, with the guards of an account deletion.
    let (status, body) = send(
        &app,
        "DELETE",
        &format!("/users/{bob}"),
        Some(&root_cookie),
        &json!({}),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone(), body["projects"].clone()),
        (StatusCode::CONFLICT, json!("last_admin"), json!(["P"]))
    );
    let (status, body) = send(
        &app,
        "DELETE",
        &format!("/users/{root}"),
        Some(&root_cookie),
        &json!({}),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("root"))
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            &format!("/users/{ana}"),
            Some(&root_cookie),
            &json!({})
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(
            &app,
            "DELETE",
            &format!("/users/{ana}"),
            Some(&root_cookie),
            &json!({})
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    let (_, after) = get(&app, "/users", Some(&root_cookie)).await;
    assert_eq!(after["total"], 3);
}
