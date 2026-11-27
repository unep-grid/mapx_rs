// SPDX-License-Identifier: GPL-3.0-or-later
//! Project members (docs/projects.md, "Members"): listed and changed by the
//! project's admins, with the legacy rules (one contact, an admin keeps their
//! own admin role) and a mail to every user whose roles changed.

mod common;

use axum::http::StatusCode;
use common::{
    ROOT_ID, app_and_outbox, get, member, project_with, send, session, take, user, user_with_id,
};
use serde_json::{Value, json};
use sqlx::PgPool;

struct World {
    root: String,
    admin: String,
    publisher: String,
    admin_id: i64,
    publisher_id: i64,
    member_id: i64,
    outsider_id: i64,
}

/// P ("Alps"): admin, publisher, member; the admin is the contact.
async fn world(db: &PgPool) -> World {
    project_with(
        db,
        "P",
        true,
        common::ProjectSpec {
            title_en: "Alps",
            active: true,
            ..common::ProjectSpec::default()
        },
    )
    .await;
    let root = user_with_id(db, ROOT_ID, "root@mapx.test").await;
    let admin = user(db, "admin@mapx.test").await;
    let publisher = user(db, "publisher@mapx.test").await;
    let mem = user(db, "member@mapx.test").await;
    let outsider = user(db, "outsider@mapx.test").await;
    sqlx::query!("update users set language = 'fr' where id = $1", mem)
        .execute(db)
        .await
        .expect("language");
    member(db, "P", admin, "admin").await;
    member(db, "P", publisher, "publisher").await;
    member(db, "P", mem, "member").await;
    sqlx::query!(
        "insert into project_contacts (project_id, user_id) values ('P', $1)",
        admin
    )
    .execute(db)
    .await
    .expect("contact");
    World {
        root: session(db, root).await,
        admin: session(db, admin).await,
        publisher: session(db, publisher).await,
        admin_id: admin,
        publisher_id: publisher,
        member_id: mem,
        outsider_id: outsider,
    }
}

fn row(body: &Value, id: i64) -> Option<&Value> {
    body["members"]
        .as_array()
        .expect("members")
        .iter()
        .find(|m| m["id"] == id)
}

#[sqlx::test(migrations = "../../migrations")]
async fn admins_list_the_members_with_roles_and_contact(db: PgPool) {
    let w = world(&db).await;
    let (app, _) = app_and_outbox(db, &[ROOT_ID], None);
    let (status, body) = get(&app, "/projects/P/members", Some(&w.admin)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["members"],
        json!([
            { "id": w.admin_id, "email": "admin@mapx.test", "role": "admin", "contact": true },
            { "id": w.member_id, "email": "member@mapx.test", "role": "member", "contact": false },
            { "id": w.publisher_id, "email": "publisher@mapx.test", "role": "publisher", "contact": false },
        ]),
        "sorted by address"
    );
    assert_eq!(
        get(&app, "/projects/P/members", Some(&w.publisher)).await,
        (StatusCode::FORBIDDEN, json!({ "error": "forbidden" }))
    );
    assert_eq!(
        get(&app, "/projects/P/members", None).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        get(&app, "/projects/P/members", Some(&w.root)).await.0,
        StatusCode::OK,
        "root, not a member"
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn changes_apply_together_and_mail_each_user_concerned(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db, &[ROOT_ID], None);
    let body = json!({ "changes": [
        // Member to admin and contact; the old contact keeps admin only.
        { "userId": w.member_id, "role": "admin", "contact": true, "expected": { "role": "member", "contact": false } },
        { "userId": w.admin_id, "role": "admin", "contact": false, "expected": { "role": "admin", "contact": true } },
        // Removed from the project.
        { "userId": w.publisher_id, "role": null, "contact": false, "expected": { "role": "publisher", "contact": false } },
    ]});
    let (status, answer) = send(&app, "PUT", "/projects/P/members", Some(&w.admin), &body).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(
        row(&answer, w.member_id),
        Some(
            &json!({ "id": w.member_id, "email": "member@mapx.test", "role": "admin", "contact": true })
        )
    );
    assert_eq!(
        row(&answer, w.admin_id).map(|r| &r["contact"]),
        Some(&json!(false))
    );
    assert!(row(&answer, w.publisher_id).is_none(), "removed");

    let mut mails = take(&outbox);
    mails.sort_by(|a, b| a.to.cmp(&b.to));
    assert_eq!(
        mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(),
        ["admin@mapx.test", "member@mapx.test", "publisher@mapx.test"]
    );
    // In the user's language (member: French), with the roles added or removed.
    let to_member = &mails[1];
    assert!(to_member.subject.contains("Alps"), "{}", to_member.subject);
    assert!(
        to_member.html.contains("http://app.test/?project=P"),
        "{}",
        to_member.html
    );
    assert!(to_member.text.contains("Bonjour"), "{}", to_member.text);
    assert!(to_member.text.contains("Admin"), "{}", to_member.text);
    assert!(to_member.text.contains("Contact"), "{}", to_member.text);
    assert!(mails[2].text.contains("Publisher"), "{}", mails[2].text);
    assert!(mails[2].text.contains("removed"), "{}", mails[2].text);

    // Nothing changes: no mail.
    let same = json!({ "changes": [{ "userId": w.member_id, "role": "admin", "contact": true, "expected": { "role": "admin", "contact": true } }] });
    assert_eq!(
        send(&app, "PUT", "/projects/P/members", Some(&w.admin), &same)
            .await
            .0,
        StatusCode::OK
    );
    assert!(take(&outbox).is_empty());
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_legacy_rules_refuse_a_change_whole(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db, &[ROOT_ID], None);
    let cases = [
        (
            json!([{ "userId": w.publisher_id, "role": "admin", "contact": true, "expected": { "role": "publisher", "contact": false } }]),
            "one_contact",
        ),
        (
            json!([{ "userId": w.member_id, "role": "member", "contact": true, "expected": { "role": "member", "contact": false } }]),
            "contact_must_be_admin",
        ),
        (
            json!([{ "userId": w.admin_id, "role": "publisher", "contact": false, "expected": { "role": "admin", "contact": true } }]),
            "own_admin_role",
        ),
        (
            json!([{ "userId": 999_999, "role": "member", "contact": false, "expected": { "role": "member", "contact": false } }]),
            "unknown_user",
        ),
        (
            // Not a member: accounts join by address only.
            json!([{ "userId": w.outsider_id, "role": "member", "contact": false, "expected": { "role": "member", "contact": false } }]),
            "unknown_user",
        ),
        (
            // Changed since the view the edit started from.
            json!([{ "userId": w.member_id, "role": "publisher", "contact": false, "expected": { "role": "publisher", "contact": false } }]),
            "conflict",
        ),
        (
            json!([
                { "userId": w.member_id, "role": "publisher", "contact": false, "expected": { "role": "member", "contact": false } },
                { "userId": w.member_id, "role": "admin", "contact": false, "expected": { "role": "member", "contact": false } },
            ]),
            "bad_request",
        ),
        (
            json!([{ "userId": w.member_id, "role": "publisher" }]),
            "bad_request",
        ),
        (
            json!([{ "userId": w.member_id, "role": "boss", "contact": false, "expected": { "role": "member", "contact": false } }]),
            "bad_request",
        ),
    ];
    let before = get(&app, "/projects/P/members", Some(&w.admin)).await.1;
    for (changes, error) in cases {
        let (status, answer) = send(
            &app,
            "PUT",
            "/projects/P/members",
            Some(&w.admin),
            &json!({ "changes": changes }),
        )
        .await;
        let expected = match error {
            "bad_request" => StatusCode::BAD_REQUEST,
            "conflict" => StatusCode::CONFLICT,
            _ => StatusCode::UNPROCESSABLE_ENTITY,
        };
        assert_eq!(status, expected, "{changes}");
        assert_eq!(answer["error"], error, "{changes}");
    }
    assert_eq!(
        get(&app, "/projects/P/members", Some(&w.admin)).await.1,
        before
    );
    assert!(take(&outbox).is_empty());
    // Root, not a member, may change any admin, but the project keeps one.
    let demote = json!({ "userId": w.admin_id, "role": "member", "contact": false, "expected": { "role": "admin", "contact": true } });
    assert_eq!(
        send(
            &app,
            "PUT",
            "/projects/P/members",
            Some(&w.root),
            &json!({ "changes": [demote] })
        )
        .await,
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            json!({ "error": "last_admin" })
        )
    );
    let promote = json!({ "userId": w.publisher_id, "role": "admin", "contact": false, "expected": { "role": "publisher", "contact": false } });
    let (status, _) = send(
        &app,
        "PUT",
        "/projects/P/members",
        Some(&w.root),
        &json!({ "changes": [demote, promote] }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // The admin is out of power at once.
    assert_eq!(
        get(&app, "/projects/P/members", Some(&w.admin)).await.0,
        StatusCode::FORBIDDEN
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn an_account_is_added_by_its_address(db: PgPool) {
    let w = world(&db).await;
    let (app, _) = app_and_outbox(db, &[ROOT_ID], None);
    let add = |email: &str| json!({ "email": email });
    let (status, answer) = send(
        &app,
        "POST",
        "/projects/P/members",
        Some(&w.admin),
        &add(" Outsider@MAPX.test "),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(
        row(&answer, w.outsider_id).map(|r| &r["role"]),
        Some(&json!("member"))
    );
    for (email, status, error) in [
        ("outsider@mapx.test", StatusCode::CONFLICT, "already_member"),
        ("nobody@mapx.test", StatusCode::NOT_FOUND, "no_account"),
        (
            "not an address",
            StatusCode::UNPROCESSABLE_ENTITY,
            "email_invalid",
        ),
    ] {
        assert_eq!(
            send(
                &app,
                "POST",
                "/projects/P/members",
                Some(&w.admin),
                &add(email)
            )
            .await,
            (status, json!({ "error": error })),
            "{email}"
        );
    }
    assert_eq!(
        send(
            &app,
            "POST",
            "/projects/P/members",
            Some(&w.publisher),
            &add("x@mapx.test")
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[sqlx::test(migrations = "../../migrations")]
async fn the_other_admins_get_a_summary(db: PgPool) {
    let w = world(&db).await;
    let (app, outbox) = app_and_outbox(db, &[ROOT_ID], None);
    let change = json!({ "changes": [{ "userId": w.publisher_id, "role": "member", "contact": false, "expected": { "role": "publisher", "contact": false } }] });
    assert_eq!(
        send(&app, "PUT", "/projects/P/members", Some(&w.root), &change)
            .await
            .0,
        StatusCode::OK
    );
    let mut mails = take(&outbox);
    mails.sort_by(|a, b| a.to.cmp(&b.to));
    assert_eq!(
        mails.iter().map(|m| m.to.as_str()).collect::<Vec<_>>(),
        ["admin@mapx.test", "publisher@mapx.test"]
    );
    assert!(
        mails[0].text.contains("publisher@mapx.test"),
        "{}",
        mails[0].text
    );
    assert!(
        mails[0].text.contains("removed: Publisher"),
        "{}",
        mails[0].text
    );
}
