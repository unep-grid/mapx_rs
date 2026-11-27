// SPDX-License-Identifier: GPL-3.0-or-later
//! Invitations (docs/projects.md, "Invitations"; D-17): an admin invites an
//! address, the link is mailed, the owner of the address signs in and
//! accepts; the link alone grants nothing.

mod common;

use axum::http::StatusCode;
use common::{
    ROOT_ID, app_and_outbox, get, member, project_with, send, session, take, user, user_with_id,
};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    admin: String,
    publisher: String,
}

async fn world(db: &PgPool) -> World {
    project_with(
        db,
        "P",
        false,
        common::ProjectSpec {
            title_en: "Alps",
            active: true,
            ..common::ProjectSpec::default()
        },
    )
    .await;
    user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    member(db, "P", admin, "admin").await;
    member(db, "P", publisher, "publisher").await;
    World {
        admin: session(db, admin).await,
        publisher: session(db, publisher).await,
    }
}

/// The token of the link in a mail.
fn token_in(html: &str) -> String {
    let at = html.find("invitation=").expect("link") + "invitation=".len();
    html[at..]
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

type App = axum::Router;

async fn invite(app: &App, cookie: &str, body: &Value) -> (StatusCode, Value) {
    send(app, "POST", "/projects/P/invitations", Some(cookie), body).await
}

async fn preview(app: &App, token: &str, cookie: Option<&str>) -> (StatusCode, Value) {
    send(
        app,
        "POST",
        "/projects/invitations/preview",
        cookie,
        &json!({ "token": token }),
    )
    .await
}

async fn accept(app: &App, token: &str, cookie: Option<&str>) -> (StatusCode, Value) {
    send(
        app,
        "POST",
        "/projects/invitations/accept",
        cookie,
        &json!({ "token": token }),
    )
    .await
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_invited_address_signs_in_and_joins(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    let (status, body) = invite(&app, &w.admin, &json!({ "email": " Guest@Example.org " })).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert_eq!(body["email"], "Guest@Example.org");
    assert!(body["expiresAt"].is_string());

    let mails = take(&outbox);
    assert_eq!(mails.len(), 1);
    let mail = &mails[0];
    assert_eq!(mail.to, "Guest@Example.org");
    assert_eq!(mail.subject, "Invitation to join the project Alps");
    assert!(
        mail.html
            .contains("http://app.test/?project=P&amp;invitation="),
        "{}",
        mail.html
    );
    let token = token_in(&mail.html);
    assert!(token.len() >= 32, "{token}");
    assert!(
        mail.text
            .contains(&format!("http://app.test/?project=P&invitation={token}")),
        "the text part holds the link: {}",
        mail.text
    );

    // The link shows what it is for, to anyone holding it.
    assert_eq!(
        preview(&app, &token, None).await,
        (
            StatusCode::OK,
            json!({ "state": "open", "projectId": "P", "projectTitle": { "en": "Alps" }, "email": "Guest@Example.org", "forYou": null })
        )
    );
    // It grants nothing without a session of the invited address.
    assert_eq!(
        accept(&app, &token, None).await,
        (
            StatusCode::UNAUTHORIZED,
            json!({ "error": "sign_in_required" })
        )
    );
    assert_eq!(
        preview(&app, &token, Some(&w.publisher)).await.1["forYou"],
        false
    );
    assert_eq!(
        accept(&app, &token, Some(&w.publisher)).await,
        (StatusCode::FORBIDDEN, json!({ "error": "wrong_account" }))
    );
    // The owner signs in (first sign-in: a new account) and accepts.
    let guest = user(&db, "guest@example.org").await;
    let guest_session = session(&db, guest).await;
    assert_eq!(
        preview(&app, &token, Some(&guest_session)).await.1["forYou"],
        true
    );
    assert_eq!(
        accept(&app, &token, Some(&guest_session)).await,
        (StatusCode::OK, json!({ "projectId": "P" }))
    );
    assert_eq!(
        get(&app, "/projects/P", Some(&guest_session)).await.1["role"],
        "member"
    );
    // Used once: again for the same account is fine; spent, it tells nothing more.
    assert_eq!(
        accept(&app, &token, Some(&guest_session)).await.0,
        StatusCode::OK
    );
    assert_eq!(
        preview(&app, &token, None).await.1,
        json!({ "state": "accepted" })
    );
    assert_eq!(
        accept(&app, &token, Some(&w.publisher)).await,
        (StatusCode::CONFLICT, json!({ "error": "used" }))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn invitations_are_for_admins_and_new_members(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    assert_eq!(
        invite(&app, &w.publisher, &json!({ "email": "x@example.org" })).await,
        (StatusCode::FORBIDDEN, json!({ "error": "forbidden" }))
    );
    for (email, status, error) in [
        (
            "publisher@mapx.test",
            StatusCode::CONFLICT,
            "already_member",
        ),
        (
            "not an address",
            StatusCode::UNPROCESSABLE_ENTITY,
            "email_invalid",
        ),
    ] {
        assert_eq!(
            invite(&app, &w.admin, &json!({ "email": email })).await,
            (status, json!({ "error": error })),
            "{email}"
        );
    }
    assert!(take(&outbox).is_empty());
    assert_eq!(
        preview(&app, "nope", None).await,
        (StatusCode::NOT_FOUND, json!({ "error": "not_found" }))
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_new_link_replaces_the_open_one_and_mail_volume_is_capped(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db, &[ROOT_ID], None);
    let to = json!({ "email": "guest@example.org" });
    invite(&app, &w.admin, &to).await;
    let first = token_in(&take(&outbox)[0].html);
    invite(&app, &w.admin, &to).await;
    let second = token_in(&take(&outbox)[0].html);
    assert_eq!(
        preview(&app, &first, None).await.1,
        json!({ "state": "expired" })
    );
    assert_eq!(preview(&app, &second, None).await.1["state"], "open");
    // Three a day per address and project.
    invite(&app, &w.admin, &to).await;
    assert_eq!(
        invite(&app, &w.admin, &to).await,
        (
            StatusCode::TOO_MANY_REQUESTS,
            json!({ "error": "too_many_requests" })
        )
    );
    assert_eq!(take(&outbox).len(), 1, "no mail over the cap");
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_member_taken_out_cannot_come_back_with_an_open_link(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    invite(&app, &w.admin, &json!({ "email": "guest@example.org" })).await;
    let token = token_in(&take(&outbox)[0].html);
    let guest = user(&db, "guest@example.org").await;
    member(&db, "P", guest, "member").await;
    let out = json!({ "changes": [{ "userId": guest, "role": null, "contact": false, "expected": { "role": "member", "contact": false } }] });
    assert_eq!(
        send(&app, "PUT", "/projects/P/members", Some(&w.admin), &out)
            .await
            .0,
        StatusCode::OK
    );
    let guest_session = session(&db, guest).await;
    assert_eq!(
        accept(&app, &token, Some(&guest_session)).await.0,
        StatusCode::GONE
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn a_message_of_the_admin_is_escaped_and_keeps_the_link(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db, &[ROOT_ID], None);
    let message = "Hi <b>you</b>,\njoin us: {{link}}\nBye";
    let (status, _) = invite(
        &app,
        &w.admin,
        &json!({ "email": "a@example.org", "message": message }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let mail = &take(&outbox)[0];
    assert!(
        mail.html
            .contains("Hi &lt;b&gt;you&lt;/b&gt;,<br>join us: <a href="),
        "{}",
        mail.html
    );
    // Without the tag, the link is added at the end.
    invite(
        &app,
        &w.admin,
        &json!({ "email": "b@example.org", "message": "Hello" }),
    )
    .await;
    let mail = &take(&outbox)[0];
    assert!(mail.html.starts_with("Hello"), "{}", mail.html);
    assert!(mail.html.contains("invitation="), "{}", mail.html);
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_expired_invitation_is_refused(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db.clone(), &[ROOT_ID], None);
    invite(&app, &w.admin, &json!({ "email": "late@example.org" })).await;
    let token = token_in(&take(&outbox)[0].html);
    sqlx::query!("update project_invitations set expires_at = now() - interval '1 second'")
        .execute(&db)
        .await
        .expect("expire");
    assert_eq!(
        preview(&app, &token, None).await.1,
        json!({ "state": "expired" })
    );
    let late = user(&db, "late@example.org").await;
    let late_session = session(&db, late).await;
    assert_eq!(
        accept(&app, &token, Some(&late_session)).await,
        (StatusCode::GONE, json!({ "error": "expired" }))
    );
}
