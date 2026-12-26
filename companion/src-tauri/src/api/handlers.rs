//! The handlers of the local API v1 (plan §1e). Each one is a thin call into `Core`.
use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;

use super::{Bearer, Body, CallerOrigin, Query};
use crate::core::{Caller, Core};
use crate::error::ApiResult;
use crate::shapes::*;

pub async fn hello(
    State(core): State<Arc<Core>>,
    CallerOrigin(o): CallerOrigin,
    Bearer(b): Bearer,
    Query(q): Query<HelloQuery>,
) -> ApiResult<Json<Hello>> {
    core.hello(&o, q.account_tag.as_deref(), q.token_check.as_deref(), b.as_deref(), q.nonce.as_deref()).map(Json)
}

pub async fn pair_start(
    State(core): State<Arc<Core>>,
    CallerOrigin(o): CallerOrigin,
    Body(b): Body<PairStart>,
) -> ApiResult<Json<PairStarted>> {
    core.pair_start(&o, b).map(Json)
}

pub async fn pair_finish(
    State(core): State<Arc<Core>>,
    CallerOrigin(o): CallerOrigin,
    Body(b): Body<PairFinish>,
) -> ApiResult<Json<Paired>> {
    core.pair_finish(&o, b).map(Json)
}

pub async fn unpair(State(core): State<Arc<Core>>, c: Caller) -> impl IntoResponse {
    core.unpair(&c);
    StatusCode::NO_CONTENT
}

pub async fn programs(State(core): State<Arc<Core>>, _c: Caller) -> Json<Vec<LocalProgram>> {
    Json(core.programs().await)
}

pub async fn addin(State(core): State<Arc<Core>>, c: Caller) -> ApiResult<Json<Addin>> {
    core.ask_addin(&c).map(Json)
}

pub async fn grants(State(core): State<Arc<Core>>, c: Caller) -> Json<Vec<Grant>> {
    Json(core.grants(&c))
}

pub async fn ask_grant(State(core): State<Arc<Core>>, c: Caller, Body(b): Body<GrantRequest>) -> ApiResult<Json<Addin>> {
    core.ask_grant(&c, b).map(Json)
}

pub async fn observe(State(core): State<Arc<Core>>, c: Caller, Body(b): Body<Observe>) -> ApiResult<Json<Observed>> {
    core.observe(&c, b).await.map(Json)
}

pub async fn files(State(core): State<Arc<Core>>, c: Caller, Body(b): Body<FileFetch>) -> ApiResult<Json<serde_json::Value>> {
    core.fetch_file(&c, b).await.map(|_| Json(serde_json::json!({})))
}

pub async fn open(State(core): State<Arc<Core>>, c: Caller, Body(b): Body<OpenFile>) -> ApiResult<Json<serde_json::Value>> {
    core.open(&c, b).await.map(|_| Json(serde_json::json!({})))
}

pub async fn events(State(core): State<Arc<Core>>, c: Caller, Query(q): Query<EventsQuery>) -> Json<Vec<Event>> {
    Json(core.events_for(&c, q.after.unwrap_or(0)))
}
