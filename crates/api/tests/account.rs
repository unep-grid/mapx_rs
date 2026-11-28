// SPDX-License-Identifier: GPL-3.0-or-later
//! The account of the signed-in user (docs/auth.md, "Account"): profile and
//! memberships, the interface language, an e-mail change proven by a code
//! mailed to the new address (never a sign-in code), and the deletion of the
//! account, the address typed again, refused for root and for the last
//! admin of a project.

mod common;

use axum::http::StatusCode;
use common::{
    ROOT_ID, app_and_outbox, get, member, project, send, session, take, user, user_with_id,
};
use serde_json::json;
use sqlx::PgPool;

/// The code (`XXX-XXX-XXX-XXX-XXX`) of the last mail to `to`.
fn code_for(outbox: &common::Outbox, to: &str) -> String {
    take(outbox)
        .iter()
        .rev()
        .find(|m| m.to == to)
        .expect("a mail for this address")
        .text
        .split_whitespace()
        .find(|w| w.len() == 19 && w.split('-').count() == 5)
        .expect("a code in the mail")
        .to_owned()
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_account_shows_its_memberships_and_keeps_its_language(db: PgPool) {
    project(&db, "P", true).await;
    let id = user(&db, "ana@mapx.test").await;
    member(&db, "P", id, "publisher").await;
    let cookie = session(&db, id).await;
    let (app, _) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    let (status, body) = get(&app, "/auth/account", Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["user"]["email"], "ana@mapx.test");
    assert_eq!(
        body["memberships"],
        json!([{ "projectId": "P", "title": {}, "role": "publisher" }])
    );
    let (status, body) = send(
        &app,
        "PUT",
        "/auth/account",
        Some(&cookie),
        &json!({ "language": "fr" }),
    )
    .await;
    assert_eq!(
        (status, body["language"].clone()),
        (StatusCode::OK, json!("fr"))
    );
    assert_eq!(
        send(
            &app,
            "PUT",
            "/auth/account",
            Some(&cookie),
            &json!({ "language": "xx" })
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    // Signed out: nothing.
    assert_eq!(
        get(&app, "/auth/account", None).await.0,
        StatusCode::UNAUTHORIZED
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_email_change_is_proven_by_a_code_sent_to_the_new_address(db: PgPool) {
    let id = user(&db, "ana@mapx.test").await;
    user(&db, "taken@mapx.test").await;
    let cookie = session(&db, id).await;
    // Another session of the same account (another device).
    let other = session(&db, id).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    // The same address (any case), or not an address: refused, no mail.
    for (email, code) in [("ANA@mapx.test", "same_email"), ("nope", "email_invalid")] {
        let (_, body) = send(
            &app,
            "POST",
            "/auth/account/email/code",
            Some(&cookie),
            &json!({ "email": email }),
        )
        .await;
        assert_eq!(body["error"], code, "{email}");
    }
    assert!(take(&outbox).is_empty());
    // An address of another account: answered as any other (no enumeration),
    // refused only at the confirmation.
    let (status, _) = send(
        &app,
        "POST",
        "/auth/account/email/code",
        Some(&cookie),
        &json!({ "email": "taken@mapx.test" }),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let taken = code_for(&outbox, "taken@mapx.test");
    let (status, body) = send(
        &app,
        "POST",
        "/auth/account/email",
        Some(&cookie),
        &json!({ "email": "taken@mapx.test", "code": taken }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("email_taken"))
    );
    let (status, _) = send(
        &app,
        "POST",
        "/auth/account/email/code",
        Some(&cookie),
        &json!({ "email": "Ana.New@mapx.test" }),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let code = code_for(&outbox, "Ana.New@mapx.test");
    // Never a sign-in code: it opens no session for the new address.
    let (status, _) = send(
        &app,
        "POST",
        "/auth/session",
        None,
        &json!({ "email": "Ana.New@mapx.test", "code": code }),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    // A wrong code, then the right one: the address changes, the session stays.
    let (status, _) = send(
        &app,
        "POST",
        "/auth/account/email",
        Some(&cookie),
        &json!({ "email": "Ana.New@mapx.test", "code": "AAA-AAA-AAA-AAA-AAA" }),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, body) = send(
        &app,
        "POST",
        "/auth/account/email",
        Some(&cookie),
        &json!({ "email": "ana.new@mapx.test", "code": code }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["user"]["email"], "Ana.New@mapx.test");
    let (_, now) = get(&app, "/auth/account", Some(&cookie)).await;
    assert_eq!(now["user"]["email"], "Ana.New@mapx.test");
    // The old address is told; the other sessions end, this one stays.
    let notice = take(&outbox);
    assert!(
        notice
            .iter()
            .any(|m| m.to == "ana@mapx.test" && m.text.contains("Ana.New@mapx.test")),
        "{notice:?}"
    );
    assert_eq!(
        get(&app, "/auth/account", Some(&other)).await.0,
        StatusCode::UNAUTHORIZED
    );
    // Used once.
    let (status, _) = send(
        &app,
        "POST",
        "/auth/account/email",
        Some(&cookie),
        &json!({ "email": "Ana.New@mapx.test", "code": code }),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_account_is_deleted_with_its_address_typed_again_never_root_nor_a_last_admin(
    db: PgPool,
) {
    project(&db, "P", true).await;
    project(&db, "SOLO", true).await;
    let ana = user(&db, "ana@mapx.test").await;
    let bob = user(&db, "bob@mapx.test").await;
    member(&db, "P", ana, "admin").await;
    member(&db, "P", bob, "admin").await;
    member(&db, "SOLO", bob, "admin").await;
    member(&db, "SOLO", ana, "member").await;
    let root = user_with_id(&db, ROOT_ID, "root@mapx.test").await;
    let (app, _) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    let ana_cookie = session(&db, ana).await;
    let bob_cookie = session(&db, bob).await;
    let root_cookie = session(&db, root).await;
    // The address typed again.
    let (status, body) = send(
        &app,
        "DELETE",
        "/auth/account",
        Some(&ana_cookie),
        &json!({ "confirm": "someone@else" }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::UNPROCESSABLE_ENTITY, json!("confirm_mismatch"))
    );
    // The last admin of a project: name it.
    let (status, body) = send(
        &app,
        "DELETE",
        "/auth/account",
        Some(&bob_cookie),
        &json!({ "confirm": "bob@mapx.test" }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone(), body["projects"].clone()),
        (StatusCode::CONFLICT, json!("last_admin"), json!(["SOLO"]))
    );
    // Root comes from the configuration: never deleted here.
    let (status, body) = send(
        &app,
        "DELETE",
        "/auth/account",
        Some(&root_cookie),
        &json!({ "confirm": "root@mapx.test" }),
    )
    .await;
    assert_eq!(
        (status, body["error"].clone()),
        (StatusCode::CONFLICT, json!("root"))
    );
    // Deleted: memberships and sessions go, the session cookie is cleared.
    let (status, _) = send(
        &app,
        "DELETE",
        "/auth/account",
        Some(&ana_cookie),
        &json!({ "confirm": "ANA@mapx.test" }),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(
        get(&app, "/auth/account", Some(&ana_cookie)).await.0,
        StatusCode::UNAUTHORIZED
    );
    let left = sqlx::query_scalar!(
        "select count(*) from project_members where user_id = $1",
        ana
    )
    .fetch_one(&db)
    .await
    .expect("members");
    assert_eq!(left, Some(0));
}
