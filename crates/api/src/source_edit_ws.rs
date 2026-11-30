// SPDX-License-Identifier: GPL-3.0-or-later
//! Real-time multi-user source attribute & geometry editing over WebSocket:
//! `GET /projects/{id}/sources/{source}/edit/ws`.
//!
//! - Uses the existing `HttpOnly` session cookie + `editable_source` ACL check.
//! - Atomic locks (`table` and `geometry`) live in PostgreSQL
//!   `source_edit_locks` (TTL 180 s, refreshed by client heartbeat, released on
//!   disconnect; no Redis, D-6/D-13).
//! - Broadcasts presence, lock state, and persisted cell/geometry patches to
//!   all connected editors of the same `source_id` via `tokio::sync::broadcast`.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::sync::broadcast;

use crate::projects::{ProjectsState, unavailable};
use crate::source_table::{EditableSource, active_locks, editable_source};

const LOCK_TTL_SECS: f64 = 180.0;
const ROOM_CHANNEL_CAPACITY: usize = 256;

/// Lock scope on a source. `table` and `geometry` are mutually exclusive
/// across different sessions on the same source.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LockScope {
    Table,
    Geometry,
}

impl LockScope {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Table => "table",
            Self::Geometry => "geometry",
        }
    }
}

/// Connected editor in a source room.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomMember {
    pub session_id: String,
    pub user_id: i64,
    pub email: String,
}

#[derive(Debug)]
struct SourceRoom {
    tx: broadcast::Sender<String>,
    members: Mutex<HashMap<String, RoomMember>>,
    revision: AtomicU64,
}

impl SourceRoom {
    fn new() -> Self {
        let (tx, _) = broadcast::channel(ROOM_CHANNEL_CAPACITY);
        Self {
            tx,
            members: Mutex::new(HashMap::new()),
            revision: AtomicU64::new(1),
        }
    }

    fn snapshot_members(&self) -> Vec<RoomMember> {
        let guard = self
            .members
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut list: Vec<RoomMember> = guard.values().cloned().collect();
        list.sort_by(|a, b| a.email.cmp(&b.email).then(a.session_id.cmp(&b.session_id)));
        list
    }

    fn broadcast(&self, payload: &Value) {
        if let Ok(text) = serde_json::to_string(payload) {
            let _ = self.tx.send(text);
        }
    }

    fn current_revision(&self) -> u64 {
        self.revision.load(Ordering::SeqCst)
    }

    fn next_revision(&self) -> u64 {
        self.revision.fetch_add(1, Ordering::SeqCst) + 1
    }
}

/// In-memory hub of active editing rooms, keyed by `source_id`.
#[derive(Debug, Default)]
pub struct EditHub {
    rooms: Mutex<HashMap<String, Arc<SourceRoom>>>,
}

impl EditHub {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    fn room(&self, source_id: &str) -> Arc<SourceRoom> {
        let mut guard = self
            .rooms
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard
            .entry(source_id.to_owned())
            .or_insert_with(|| Arc::new(SourceRoom::new()))
            .clone()
    }

    fn prune_if_empty(&self, source_id: &str) {
        let mut guard = self
            .rooms
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let empty = guard.get(source_id).is_some_and(|r| {
            r.members
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .is_empty()
        });
        if empty {
            guard.remove(source_id);
        }
    }
}

/// Domain errors returned over WebSocket or by direct DB helpers.
#[derive(Debug, PartialEq, Eq)]
pub enum EditError {
    Locked { scope: String, by_email: String },
    Forbidden(String),
    Invalid(String),
    Database(String),
}

impl EditError {
    fn to_json(&self, request_id: Option<&str>) -> Value {
        let (code, message) = match self {
            Self::Locked { scope, by_email } => (
                "locked",
                format!("Source is locked ({scope}) by {by_email}"),
            ),
            Self::Forbidden(m) => ("forbidden", m.clone()),
            Self::Invalid(m) => ("invalid", m.clone()),
            Self::Database(m) => ("database_error", m.clone()),
        };
        json!({
            "type": "error",
            "requestId": request_id,
            "code": code,
            "message": message,
        })
    }
}

/// Generates an RFC 4122 UUID v4 string using OS randomness.
fn new_session_uuid() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        // Fallback should never happen on supported platforms.
        bytes[0] = 0x42;
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let mut out = String::with_capacity(36);
    for (i, b) in bytes.iter().enumerate() {
        if matches!(i, 4 | 6 | 8 | 10) {
            out.push('-');
        }
        let _ = write!(out, "{b:02x}");
    }
    out
}

/// Acquires (or renews) a lock on `source_id` for `session_id` atomically.
/// Fails with `EditError::Locked` if another session holds any active lock
/// (`table` or `geometry`) on the same source.
///
/// # Errors
/// Returns [`EditError::Locked`] on contention or [`EditError::Database`] on DB failure.
pub async fn acquire_lock(
    db: &PgPool,
    source_id: &str,
    scope: LockScope,
    session_id: &str,
    user_id: i64,
    email: &str,
) -> Result<Value, EditError> {
    let mut tx = db
        .begin()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.source_lock.' || $1))",
        source_id
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    sqlx::query!(
        "delete from source_edit_locks where source_id = $1 and expires_at <= now()",
        source_id
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    let conflict = sqlx::query!(
        r#"select scope, email
           from source_edit_locks
           where source_id = $1
             and session_id <> $2::text::uuid
             and expires_at > now()
           limit 1"#,
        source_id,
        session_id,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    if let Some(holder) = conflict {
        tx.rollback().await.ok();
        return Err(EditError::Locked {
            scope: holder.scope,
            by_email: holder.email,
        });
    }

    sqlx::query!(
        r#"insert into source_edit_locks (source_id, scope, session_id, user_id, email, expires_at)
           values ($1, $2, $3::text::uuid, $4, $5, now() + make_interval(secs => $6::double precision))
           on conflict (source_id, scope) do update
           set session_id = excluded.session_id,
               user_id = excluded.user_id,
               email = excluded.email,
               acquired_at = now(),
               expires_at = excluded.expires_at"#,
        source_id,
        scope.as_str(),
        session_id,
        user_id,
        email,
        LOCK_TTL_SECS,
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    tx.commit()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    active_locks(db, source_id)
        .await
        .map_err(|e| EditError::Database(e.to_string()))
}

/// Refreshes the TTL of a lock owned by `session_id`.
///
/// # Errors
/// Returns [`EditError::Database`] on DB failure.
pub async fn refresh_lock(
    db: &PgPool,
    source_id: &str,
    scope: LockScope,
    session_id: &str,
) -> Result<bool, EditError> {
    let res = sqlx::query!(
        r#"update source_edit_locks
           set expires_at = now() + make_interval(secs => $4::double precision)
           where source_id = $1 and scope = $2 and session_id = $3::text::uuid"#,
        source_id,
        scope.as_str(),
        session_id,
        LOCK_TTL_SECS,
    )
    .execute(db)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;
    Ok(res.rows_affected() > 0)
}

/// Releases one lock scope (or all scopes when `scope` is `None`) owned by
/// `session_id` on `source_id`.
///
/// # Errors
/// Returns [`EditError::Database`] on DB failure.
pub async fn release_lock(
    db: &PgPool,
    source_id: &str,
    scope: Option<LockScope>,
    session_id: &str,
) -> Result<(bool, Value), EditError> {
    let affected = match scope {
        Some(sc) => sqlx::query!(
            r#"delete from source_edit_locks
               where source_id = $1 and scope = $2 and session_id = $3::text::uuid"#,
            source_id,
            sc.as_str(),
            session_id,
        )
        .execute(db)
        .await
        .map_err(|e| EditError::Database(e.to_string()))?
        .rows_affected(),
        None => sqlx::query!(
            r#"delete from source_edit_locks
               where source_id = $1 and session_id = $2::text::uuid"#,
            source_id,
            session_id,
        )
        .execute(db)
        .await
        .map_err(|e| EditError::Database(e.to_string()))?
        .rows_affected(),
    };
    let locks = active_locks(db, source_id)
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;
    Ok((affected > 0, locks))
}

/// Applies cell updates in one transaction after checking that no other
/// session holds an active lock on `source_id`.
///
/// # Errors
/// Returns [`EditError::Locked`], [`EditError::Invalid`], or [`EditError::Database`].
pub async fn apply_cell_updates(
    db: &PgPool,
    source_id: &str,
    session_id: &str,
    updates: &Value,
) -> Result<Value, EditError> {
    if !updates.is_array() || updates.as_array().is_none_or(Vec::is_empty) {
        return Err(EditError::Invalid(
            "updates must be a non-empty array".into(),
        ));
    }
    let mut tx = db
        .begin()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.source_lock.' || $1))",
        source_id
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    let conflict = sqlx::query!(
        r#"select scope, email
           from source_edit_locks
           where source_id = $1
             and session_id <> $2::text::uuid
             and expires_at > now()
           limit 1"#,
        source_id,
        session_id,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    if let Some(holder) = conflict {
        tx.rollback().await.ok();
        return Err(EditError::Locked {
            scope: holder.scope,
            by_email: holder.email,
        });
    }

    let patches = sqlx::query_scalar!(
        "select mapx_source_update_cells($1, $2)",
        source_id,
        updates
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| EditError::Invalid(clean_pg_error(&e)))?;

    tx.commit()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    Ok(patches.unwrap_or_else(|| json!([])))
}

/// Applies a single feature geometry update in one transaction after verifying
/// `geometry_edit_allowed` and lock exclusivity.
///
/// # Errors
/// Returns [`EditError::Forbidden`], [`EditError::Locked`], [`EditError::Invalid`], or [`EditError::Database`].
pub async fn apply_geom_update(
    db: &PgPool,
    source_id: &str,
    session_id: &str,
    geometry_edit_allowed: bool,
    gid: i64,
    geojson: Option<&Value>,
) -> Result<Value, EditError> {
    if !geometry_edit_allowed {
        return Err(EditError::Forbidden(
            "Geometry editing requires developer permission".into(),
        ));
    }

    let mut tx = db
        .begin()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    sqlx::query!(
        "select pg_advisory_xact_lock(hashtext('mapx.source_lock.' || $1))",
        source_id
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    let conflict = sqlx::query!(
        r#"select scope, email
           from source_edit_locks
           where source_id = $1
             and session_id <> $2::text::uuid
             and expires_at > now()
           limit 1"#,
        source_id,
        session_id,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| EditError::Database(e.to_string()))?;

    if let Some(holder) = conflict {
        tx.rollback().await.ok();
        return Err(EditError::Locked {
            scope: holder.scope,
            by_email: holder.email,
        });
    }

    let updated = sqlx::query_scalar!(
        "select mapx_source_update_geom($1, $2, $3)",
        source_id,
        gid,
        geojson
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| EditError::Invalid(clean_pg_error(&e)))?;

    tx.commit()
        .await
        .map_err(|e| EditError::Database(e.to_string()))?;

    Ok(updated.unwrap_or(Value::Null))
}

fn clean_pg_error(err: &sqlx::Error) -> String {
    if let sqlx::Error::Database(db_err) = err {
        return db_err.message().to_owned();
    }
    err.to_string()
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientMessage {
    Ping,
    LockAcquire {
        scope: LockScope,
        #[serde(rename = "requestId")]
        request_id: Option<String>,
    },
    LockRefresh {
        scope: LockScope,
    },
    LockRelease {
        scope: LockScope,
        #[serde(rename = "requestId")]
        request_id: Option<String>,
    },
    UpdateCells {
        updates: Value,
        #[serde(rename = "requestId")]
        request_id: Option<String>,
    },
    UpdateGeom {
        gid: i64,
        geom: Option<Value>,
        #[serde(rename = "requestId")]
        request_id: Option<String>,
    },
}

/// `GET /projects/{id}/sources/{source}/edit/ws`: upgrades an authenticated
/// editor to a real-time collaborative editing WebSocket.
pub(crate) async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<ProjectsState>,
    Path((project, source)): Path<(String, String)>,
    headers: HeaderMap,
) -> Response {
    let Some(auth) = state.auth() else {
        return unavailable();
    };
    let editable = match editable_source(auth, &headers, &project, &source).await {
        Ok(s) => s,
        Err(res) => return res,
    };
    let db = auth.db().clone();
    let hub = state.edit_hub();
    ws.on_upgrade(move |socket| run_session(socket, db, hub, editable))
}

async fn send_json(socket: &mut WebSocket, payload: &Value) -> bool {
    let Ok(text) = serde_json::to_string(payload) else {
        return false;
    };
    socket.send(Message::Text(text.into())).await.is_ok()
}

async fn run_session(
    mut socket: WebSocket,
    db: PgPool,
    hub: Arc<EditHub>,
    editable: EditableSource,
) {
    let session_id = new_session_uuid();
    let source_id = editable.source_id.clone();
    let member = RoomMember {
        session_id: session_id.clone(),
        user_id: editable.user.id,
        email: editable.user.email.clone(),
    };

    let room = hub.room(&source_id);
    let mut rx = room.tx.subscribe();
    {
        let mut guard = room
            .members
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.insert(session_id.clone(), member.clone());
    }

    let locks = active_locks(&db, &source_id)
        .await
        .unwrap_or_else(|_| json!({ "table": null, "geometry": null }));

    let joined = json!({
        "type": "joined",
        "sessionId": session_id,
        "sourceId": source_id,
        "revision": room.current_revision(),
        "geometryEditAllowed": editable.geometry_edit_allowed,
        "members": room.snapshot_members(),
        "locks": locks,
    });
    if !send_json(&mut socket, &joined).await {
        cleanup_session(&db, &hub, &room, &source_id, &session_id).await;
        return;
    }

    room.broadcast(&json!({
        "type": "member_joined",
        "member": member,
        "members": room.snapshot_members(),
    }));

    loop {
        tokio::select! {
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        handle_client_text(&mut socket, &db, &room, &editable, &session_id, &text).await;
                    }
                    Some(Ok(Message::Ping(data))) => {
                        if socket.send(Message::Pong(data)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Close(_))) => {
                        let _ = socket.send(Message::Close(None)).await;
                        break;
                    }
                    Some(Err(_)) | None => break,
                    Some(Ok(_)) => {}
                }
            }
            broadcast_msg = rx.recv() => {
                match broadcast_msg {
                    Ok(text) => {
                        if socket.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        let resync = json!({
                            "type": "resync_required",
                            "revision": room.current_revision(),
                        });
                        if !send_json(&mut socket, &resync).await {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    cleanup_session(&db, &hub, &room, &source_id, &session_id).await;
}

async fn handle_client_text(
    socket: &mut WebSocket,
    db: &PgPool,
    room: &SourceRoom,
    editable: &EditableSource,
    session_id: &str,
    text: &str,
) {
    let msg: ClientMessage = match serde_json::from_str(text) {
        Ok(m) => m,
        Err(e) => {
            let _ = send_json(
                socket,
                &EditError::Invalid(format!("Malformed message: {e}")).to_json(None),
            )
            .await;
            return;
        }
    };

    match msg {
        ClientMessage::Ping => {
            let _ = send_json(socket, &json!({ "type": "pong" })).await;
        }
        ClientMessage::LockAcquire { scope, request_id } => {
            handle_lock_acquire(socket, db, room, editable, session_id, scope, request_id).await;
        }
        ClientMessage::LockRefresh { scope } => {
            let _ = refresh_lock(db, &editable.source_id, scope, session_id).await;
        }
        ClientMessage::LockRelease { scope, request_id } => {
            handle_lock_release(socket, db, room, editable, session_id, scope, request_id).await;
        }
        ClientMessage::UpdateCells {
            updates,
            request_id,
        } => {
            handle_update_cells(socket, db, room, editable, session_id, &updates, request_id).await;
        }
        ClientMessage::UpdateGeom {
            gid,
            geom,
            request_id,
        } => {
            handle_update_geom(
                socket,
                db,
                room,
                editable,
                session_id,
                gid,
                geom.as_ref(),
                request_id,
            )
            .await;
        }
    }
}

async fn handle_lock_acquire(
    socket: &mut WebSocket,
    db: &PgPool,
    room: &SourceRoom,
    editable: &EditableSource,
    session_id: &str,
    scope: LockScope,
    request_id: Option<String>,
) {
    if scope == LockScope::Geometry && !editable.geometry_edit_allowed {
        let err = EditError::Forbidden("Geometry editing requires developer permission".into());
        let _ = send_json(socket, &err.to_json(request_id.as_deref())).await;
        return;
    }
    match acquire_lock(
        db,
        &editable.source_id,
        scope,
        session_id,
        editable.user.id,
        &editable.user.email,
    )
    .await
    {
        Ok(locks) => {
            let _ = send_json(
                socket,
                &json!({ "type": "ack", "requestId": request_id, "locks": locks }),
            )
            .await;
            room.broadcast(&json!({ "type": "lock_changed", "locks": locks }));
        }
        Err(err) => {
            let _ = send_json(socket, &err.to_json(request_id.as_deref())).await;
        }
    }
}

async fn handle_lock_release(
    socket: &mut WebSocket,
    db: &PgPool,
    room: &SourceRoom,
    editable: &EditableSource,
    session_id: &str,
    scope: LockScope,
    request_id: Option<String>,
) {
    match release_lock(db, &editable.source_id, Some(scope), session_id).await {
        Ok((released, locks)) => {
            let _ = send_json(
                socket,
                &json!({ "type": "ack", "requestId": request_id, "locks": locks }),
            )
            .await;
            if released {
                room.broadcast(&json!({ "type": "lock_changed", "locks": locks }));
            }
        }
        Err(err) => {
            let _ = send_json(socket, &err.to_json(request_id.as_deref())).await;
        }
    }
}

async fn handle_update_cells(
    socket: &mut WebSocket,
    db: &PgPool,
    room: &SourceRoom,
    editable: &EditableSource,
    session_id: &str,
    updates: &Value,
    request_id: Option<String>,
) {
    match apply_cell_updates(db, &editable.source_id, session_id, updates).await {
        Ok(patches) => {
            let revision = room.next_revision();
            let _ = send_json(
                socket,
                &json!({ "type": "ack", "requestId": request_id, "revision": revision, "cells": patches }),
            )
            .await;
            room.broadcast(&json!({
                "type": "patches_applied",
                "revision": revision,
                "bySessionId": session_id,
                "byEmail": editable.user.email,
                "cells": patches,
                "geom": null,
            }));
        }
        Err(err) => {
            let _ = send_json(socket, &err.to_json(request_id.as_deref())).await;
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn handle_update_geom(
    socket: &mut WebSocket,
    db: &PgPool,
    room: &SourceRoom,
    editable: &EditableSource,
    session_id: &str,
    gid: i64,
    geom: Option<&Value>,
    request_id: Option<String>,
) {
    match apply_geom_update(
        db,
        &editable.source_id,
        session_id,
        editable.geometry_edit_allowed,
        gid,
        geom,
    )
    .await
    {
        Ok(geom_patch) => {
            let revision = room.next_revision();
            let _ = send_json(
                socket,
                &json!({ "type": "ack", "requestId": request_id, "revision": revision, "geom": geom_patch }),
            )
            .await;
            room.broadcast(&json!({
                "type": "patches_applied",
                "revision": revision,
                "bySessionId": session_id,
                "byEmail": editable.user.email,
                "cells": [],
                "geom": geom_patch,
            }));
        }
        Err(err) => {
            let _ = send_json(socket, &err.to_json(request_id.as_deref())).await;
        }
    }
}

async fn cleanup_session(
    db: &PgPool,
    hub: &EditHub,
    room: &SourceRoom,
    source_id: &str,
    session_id: &str,
) {
    {
        let mut guard = room
            .members
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.remove(session_id);
    }
    if let Ok((released, locks)) = release_lock(db, source_id, None, session_id).await
        && released
    {
        room.broadcast(&json!({
            "type": "lock_changed",
            "locks": locks,
        }));
    }
    room.broadcast(&json!({
        "type": "member_left",
        "sessionId": session_id,
        "members": room.snapshot_members(),
    }));
    hub.prune_if_empty(source_id);
}
