//! The local HTTP API v1 (plan §1e), served on loopback only. Every request passes `guard` first:
//! 1. the `Host` header names loopback and our port, else 421 (DNS rebinding);
//! 2. the `Origin` is on the allow-list, else 403 with no CORS headers (a missing Origin too);
//! 3. a preflight is answered here; a body over 64 KB is refused (413); a POST must be `application/json` (so a page can
//!    never send one without a preflight);
//!
//! Then the handler, and the CORS headers on the answer. Calls with a token are rate-limited per token (core.rs).
mod handlers;

use std::sync::Arc;

use axum::extract::{FromRequest, FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use serde::de::DeserializeOwned;

use crate::core::{Caller, Core};
use crate::error::ApiError;
use crate::limits::BODY_BYTES;
use crate::origin;

/// The allowed origin of this request (set by `guard`).
#[derive(Clone)]
pub struct CallerOrigin(pub String);

pub fn router(core: Arc<Core>) -> Router {
    Router::new()
        .route("/v1/hello", get(handlers::hello))
        .route("/v1/pair/start", post(handlers::pair_start))
        .route("/v1/pair/finish", post(handlers::pair_finish))
        .route("/v1/pair", axum::routing::delete(handlers::unpair))
        .route("/v1/programs", get(handlers::programs))
        .route("/v1/programs/fusion/addin", post(handlers::addin))
        .route("/v1/grants", get(handlers::grants).post(handlers::ask_grant))
        .route("/v1/observe", post(handlers::observe))
        .route("/v1/files", post(handlers::files))
        .route("/v1/open", post(handlers::open))
        .route("/v1/events", get(handlers::events))
        .fallback(|| async { ApiError::invalid("there is no such route") })
        .layer(axum::middleware::from_fn_with_state(core.clone(), guard))
        .with_state(core)
}

async fn guard(State(core): State<Arc<Core>>, mut req: Request, next: Next) -> Response {
    let h = req.headers();
    if !origin::host_ok(h, core.port()) {
        return ApiError::new("host", "the Host is not this computer").into_response();
    }
    let Some(o) = core.origins.allowed(h.get(header::ORIGIN).and_then(|v| v.to_str().ok())).map(str::to_string) else {
        return ApiError::forbidden_origin().into_response();
    };
    if req.method() == Method::OPTIONS {
        let mut r = StatusCode::NO_CONTENT.into_response();
        let pna = h.get("access-control-request-private-network").is_some();
        origin::preflight(r.headers_mut(), &o, pna);
        return r;
    }
    let mut early: Option<ApiError> = None;
    if let Some(n) = h.get(header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<usize>().ok()) {
        if n > BODY_BYTES {
            early = Some(ApiError::too_large("the request body", BODY_BYTES));
        }
    }
    if early.is_none() && req.method() == Method::POST && !is_json(h) {
        early = Some(ApiError::invalid("send application/json"));
    }
    let mut r = match early {
        Some(e) => e.into_response(),
        None => {
            req.extensions_mut().insert(CallerOrigin(o.clone()));
            next.run(req).await
        }
    };
    origin::cors(r.headers_mut(), &o);
    r.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    r
}

fn is_json(h: &HeaderMap) -> bool {
    h.get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .is_some_and(|t| t.trim().eq_ignore_ascii_case("application/json"))
}

fn bearer(h: &HeaderMap) -> Option<&str> {
    h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer "))
}

impl FromRequestParts<Arc<Core>> for CallerOrigin {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, _: &Arc<Core>) -> Result<Self, ApiError> {
        parts.extensions.get::<CallerOrigin>().cloned().ok_or_else(ApiError::forbidden_origin)
    }
}

/// The paired caller (a token of this origin).
impl FromRequestParts<Arc<Core>> for Caller {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, core: &Arc<Core>) -> Result<Self, ApiError> {
        let o = parts.extensions.get::<CallerOrigin>().cloned().ok_or_else(ApiError::forbidden_origin)?;
        core.authenticate(&o.0, bearer(&parts.headers))
    }
}

/// The bearer token, when there is one (hello).
pub struct Bearer(pub Option<String>);
impl FromRequestParts<Arc<Core>> for Bearer {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, _: &Arc<Core>) -> Result<Self, ApiError> {
        Ok(Bearer(bearer(&parts.headers).map(str::to_string)))
    }
}

/// A JSON body of at most 64 KB, with unknown fields refused; every failure is `input.invalid`.
pub struct Body<T>(pub T);
impl<T: DeserializeOwned> FromRequest<Arc<Core>> for Body<T> {
    type Rejection = ApiError;
    async fn from_request(req: Request, _: &Arc<Core>) -> Result<Self, ApiError> {
        let bytes = axum::body::to_bytes(req.into_body(), BODY_BYTES)
            .await
            .map_err(|_| ApiError::too_large("the request body", BODY_BYTES))?;
        serde_json::from_slice(&bytes).map(Body).map_err(|e| ApiError::invalid(format!("the body: {e}")))
    }
}

/// A query string (unknown keys refused).
pub struct Query<T>(pub T);
impl<T: DeserializeOwned> FromRequestParts<Arc<Core>> for Query<T> {
    type Rejection = ApiError;
    async fn from_request_parts(parts: &mut Parts, _: &Arc<Core>) -> Result<Self, ApiError> {
        let q = parts.uri.query().unwrap_or("");
        serde_urlencoded_lite(q).map(Query)
    }
}

fn serde_urlencoded_lite<T: DeserializeOwned>(q: &str) -> Result<T, ApiError> {
    serde_urlencoded::from_str(q).map_err(|e| ApiError::invalid(format!("the query: {e}")))
}

#[cfg(test)]
mod tests;
