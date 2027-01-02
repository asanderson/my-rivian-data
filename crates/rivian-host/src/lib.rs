#![forbid(unsafe_code)]

//! Loopback-only desktop host: the HTTP boundary around the shared application service.

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use rivian_app::requests::{
    ConfirmationRequest, DocumentRequest, EmptyRequest, LoginRequest, MAX_BODY_BYTES,
    OperationRequest, OtpRequest, RememberRequest, TelemetryRequest,
};
use rivian_app::{Admission, AppService, Mode, ServiceError, random_secret};
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const CSP: &str = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

#[derive(RustEmbed)]
#[folder = "../../ui/dist/"]
struct Assets;

#[derive(Clone)]
pub struct AppState {
    inner: Arc<Inner>,
}

struct Inner {
    service: AppService<HttpSecrets>,
    shutdown: tokio::sync::watch::Sender<bool>,
    authority: String,
    origin: String,
    cookie_name: String,
    bootstrap: Mutex<Option<Bootstrap>>,
}

struct Bootstrap {
    secret: String,
    expires_at: Instant,
}

/// Browser credentials of one local session. The shared service keeps them
/// with the session and evaluates them under its session lock.
struct HttpSecrets {
    secret: String,
    csrf: String,
    capability: String,
}

impl AppState {
    /// Returns a single-use launcher capability. Never log it in ordinary operation.
    pub fn new(port: u16) -> std::io::Result<(Self, String)> {
        Self::with_service(port, AppService::live(), Duration::from_secs(300))
    }

    /// Session-only mode never reads or writes an OS credential entry.
    pub fn new_ephemeral(port: u16) -> std::io::Result<(Self, String)> {
        Self::with_service(
            port,
            AppService::live_session_only(),
            Duration::from_secs(300),
        )
    }

    pub fn new_demo(port: u16) -> std::io::Result<(Self, String)> {
        Self::with_service(port, AppService::demo(), Duration::from_secs(300))
    }

    /// Configurable demo lifetimes for deterministic boundary tests.
    pub fn with_lifetimes(
        port: u16,
        bootstrap_lifetime: Duration,
        session_idle: Duration,
        session_lifetime: Duration,
    ) -> std::io::Result<(Self, String)> {
        Self::with_service(
            port,
            AppService::with_lifetimes(Mode::Demo, false, session_idle, session_lifetime),
            bootstrap_lifetime,
        )
    }

    fn with_service(
        port: u16,
        service: AppService<HttpSecrets>,
        bootstrap_lifetime: Duration,
    ) -> std::io::Result<(Self, String)> {
        let secret = random_secret()?;
        let authority = format!("127.0.0.1:{port}");
        let cookie_name = format!("my_rivian_data_{port}_{}", &random_secret()?[..16]);
        Ok((
            Self {
                inner: Arc::new(Inner {
                    service,
                    shutdown: tokio::sync::watch::channel(false).0,
                    origin: format!("http://{authority}"),
                    authority,
                    cookie_name,
                    bootstrap: Mutex::new(Some(Bootstrap {
                        secret: secret.clone(),
                        expires_at: Instant::now() + bootstrap_lifetime,
                    })),
                }),
            },
            secret,
        ))
    }

    pub fn origin(&self) -> &str {
        &self.inner.origin
    }

    pub fn shutdown_receiver(&self) -> tokio::sync::watch::Receiver<bool> {
        self.inner.shutdown.subscribe()
    }

    fn mode(&self) -> &'static str {
        self.inner.service.mode().as_str()
    }

    /// Release native credentials on expiry even when the browser stops requesting data.
    pub fn expire_sessions(&self) {
        self.inner.service.expire_sessions();
    }

    /// Check this request's browser credentials and capture its authority from
    /// the session they were checked against.
    fn authorize(
        &self,
        headers: &HeaderMap,
        require_csrf: bool,
    ) -> Result<(Value, Admission), ApiError> {
        let (info, admission, csrf) = self.inner.service.authorize(|http: &HttpSecrets| {
            let provided = cookie_value(headers, &self.inner.cookie_name)
                .ok_or_else(ServiceError::unauthorized)?;
            // A localhost cookie is not isolated by port. Require an independent,
            // origin-scoped tab capability on ALL protected requests, including recovery.
            let capability = single_header(headers, "x-app-capability")
                .ok_or_else(ServiceError::unauthorized)?;
            if !secret_matches(&http.capability, capability)
                || !secret_matches(&http.secret, provided)
            {
                return Err(ServiceError::unauthorized());
            }
            if require_csrf {
                let csrf =
                    single_header(headers, "x-csrf-token").ok_or_else(ServiceError::forbidden)?;
                if !secret_matches(&http.csrf, csrf) {
                    return Err(ServiceError::forbidden());
                }
            }
            Ok(http.csrf.clone())
        })?;
        let session = json!({
            "mode": info.mode.as_str(),
            "csrf_token": csrf,
            "expires_in_seconds": info.expires_in_seconds,
        });
        Ok((session, admission))
    }

    fn session_info(&self, headers: &HeaderMap, require_csrf: bool) -> Result<Value, ApiError> {
        self.authorize(headers, require_csrf)
            .map(|(session, _)| session)
    }
}

fn secret_matches(expected: &str, actual: &str) -> bool {
    expected.len() == actual.len() && bool::from(expected.as_bytes().ct_eq(actual.as_bytes()))
}

fn single_header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut values = headers.get_all(name).iter();
    let value = values.next()?.to_str().ok()?;
    if values.next().is_some() {
        return None;
    }
    Some(value)
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut result = None;
    for value in headers.get_all(header::COOKIE) {
        for part in value.to_str().ok()?.split(';') {
            let Some((key, val)) = part.trim().split_once('=') else {
                continue;
            };
            if key == name {
                if result.is_some() {
                    return None;
                }
                result = Some(val);
            }
        }
    }
    result
}

/// The shared service's sanitized failure rendered as this host's HTTP reply.
#[derive(Debug)]
pub struct ApiError(ServiceError);

impl From<ServiceError> for ApiError {
    fn from(error: ServiceError) -> Self {
        Self(error)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            StatusCode::from_u16(self.0.status()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            Json(json!({"error": {"code": self.0.code(), "message": self.0.message()}})),
        )
            .into_response()
    }
}

pub fn app(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/bootstrap", post(bootstrap))
        .route("/api/session", get(session))
        .route("/api/logout", post(logout))
        .route("/api/account", get(account))
        .route("/api/account/vault", get(account_vault))
        .route("/api/account/remember", post(account_remember))
        .route("/api/account/otp/resend", post(account_resend))
        .route("/api/telemetry", get(telemetry_snapshot))
        .route("/api/telemetry/start", post(telemetry_start))
        .route("/api/telemetry/stop", post(telemetry_stop))
        .route("/api/catalog/admit", post(admit_document))
        .route("/api/commands/prepare", post(prepare_command))
        .route("/api/commands/execute", post(execute_command))
        .route("/api/application/quit", post(quit_application))
        .route("/api/account/login", post(account_login))
        .route("/api/account/otp", post(account_otp))
        .route("/api/account/logout", post(account_logout))
        .route("/api/catalog", get(catalog))
        .route("/api/vehicles", get(vehicles))
        .route("/api/validate", post(validate))
        .route("/api/execute", post(execute))
        .fallback(static_asset)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(middleware::from_fn_with_state(state.clone(), boundary))
        .layer(middleware::from_fn(security_headers))
        .with_state(state)
}

async fn security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        "cross-origin-opener-policy",
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        "permissions-policy",
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    response
}

async fn boundary(State(state): State<AppState>, mut request: Request, next: Next) -> Response {
    let headers = request.headers();
    if single_header(headers, "host") != Some(state.inner.authority.as_str()) {
        return ApiError(ServiceError::forbidden()).into_response();
    }
    if headers.contains_key(header::ORIGIN)
        && single_header(headers, "origin") != Some(state.inner.origin.as_str())
    {
        return ApiError(ServiceError::forbidden()).into_response();
    }
    if headers.contains_key("sec-fetch-site")
        && !matches!(
            single_header(headers, "sec-fetch-site"),
            Some("same-origin" | "none")
        )
    {
        return ApiError(ServiceError::forbidden()).into_response();
    }
    let unsafe_method = !matches!(*request.method(), Method::GET | Method::HEAD);
    if unsafe_method && single_header(headers, "origin") != Some(state.inner.origin.as_str()) {
        return ApiError(ServiceError::forbidden()).into_response();
    }
    let path = request.uri().path();
    if path.starts_with("/api/") && path != "/api/bootstrap" && path != "/api/health" {
        // Capture account authority BEFORE body extraction or any queued async work.
        match state.authorize(headers, unsafe_method) {
            Ok((_, admission)) => {
                request.extensions_mut().insert(admission);
            }
            Err(error) => return error.into_response(),
        }
    }
    next.run(request).await
}

async fn health(State(state): State<AppState>) -> Json<Value> {
    Json(json!({"status": "ok", "mode": state.mode(), "version": env!("CARGO_PKG_VERSION")}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BootstrapRequest {
    token: String,
}

async fn bootstrap(
    State(state): State<AppState>,
    Json(body): Json<BootstrapRequest>,
) -> Result<Response, ApiError> {
    let (response, opened) = {
        let mut bootstrap = state
            .inner
            .bootstrap
            .lock()
            .map_err(|_| ServiceError::internal())?;
        let pending = bootstrap.as_ref().ok_or_else(ServiceError::unauthorized)?;
        if Instant::now() >= pending.expires_at {
            *bootstrap = None;
            return Err(ServiceError::unauthorized().into());
        }
        if !secret_matches(&pending.secret, &body.token) {
            return Err(ServiceError::unauthorized().into());
        }
        let secrets = HttpSecrets {
            secret: random_secret().map_err(|_| ServiceError::internal())?,
            csrf: random_secret().map_err(|_| ServiceError::internal())?,
            capability: random_secret().map_err(|_| ServiceError::internal())?,
        };
        let cookie = format!(
            "{}={}; HttpOnly; SameSite=Strict; Path=/",
            state.inner.cookie_name, secrets.secret
        );
        let mut response = Json(json!({
            "csrf_token": secrets.csrf,
            "app_capability": secrets.capability,
            "mode": state.mode(),
            "expires_in_seconds": state.inner.service.lifetime().as_secs(),
        }))
        .into_response();
        response.headers_mut().insert(
            header::SET_COOKIE,
            HeaderValue::from_str(&cookie).map_err(|_| ServiceError::internal())?,
        );
        let opened = state.inner.service.open_session(secrets)?;
        *bootstrap = None;
        (response, opened)
    };
    // OS/network IO never holds a synchronous local-authority mutex. Failure
    // to restore leaves the owner able to use a protected session-only sign-in.
    opened.restore_remembered().await;
    Ok(response)
}

async fn session(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    Ok(Json(state.session_info(&headers, false)?))
}

fn expire_cookie(state: &AppState, response: &mut Response) -> Result<(), ApiError> {
    let cookie = format!(
        "{}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        state.inner.cookie_name
    );
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie).map_err(|_| ServiceError::internal())?,
    );
    Ok(())
}

async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Response, ApiError> {
    state.session_info(&headers, true)?;
    let ended = state.inner.service.end_session(admission).await?;
    let mut response = Json(ended).into_response();
    expire_cookie(&state, &mut response)?;
    Ok(response)
}

async fn quit_application(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(_body): Json<EmptyRequest>,
) -> Result<Response, ApiError> {
    state.session_info(&headers, true)?;
    state.inner.service.close_session(admission)?;
    let mut response = Json(json!({"state":"stopping"})).into_response();
    expire_cookie(&state, &mut response)?;
    state.inner.shutdown.send_replace(true);
    Ok(response)
}

async fn catalog(
    State(state): State<AppState>,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    Ok(Json(state.inner.service.catalog(admission)?))
}

async fn vehicles(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, false)?;
    Ok(Json(state.inner.service.vehicles(admission).await?))
}

async fn account(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, false)?;
    Ok(Json(state.inner.service.account(admission).await?))
}

async fn account_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<LoginRequest>,
) -> Result<Json<Value>, ApiError> {
    // Authentication must still hold after potentially slow body extraction.
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .login(admission, &body.email, &body.password, body.remember)
            .await?,
    ))
}

async fn account_otp(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<OtpRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .verify_otp(admission, &body.code)
            .await?,
    ))
}

async fn account_logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(state.inner.service.disconnect(admission).await?))
}

async fn validate(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<OperationRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(state.inner.service.validate(
        admission,
        &body.operation_id,
        &body.variables,
    )?))
}

async fn execute(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<OperationRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .execute(admission, &body.operation_id, &body.variables)
            .await?,
    ))
}

async fn account_vault(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, false)?;
    Ok(Json(state.inner.service.vault(admission).await?))
}

async fn account_remember(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<RememberRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .remember(admission, body.remember)
            .await?,
    ))
}

async fn account_resend(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(_body): Json<EmptyRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(state.inner.service.resend_otp(admission).await?))
}

async fn telemetry_start(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<TelemetryRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .telemetry_start(admission, &body.vehicle_id)
            .await?,
    ))
}

async fn telemetry_stop(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(_body): Json<EmptyRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(state.inner.service.telemetry_stop(admission).await?))
}

async fn telemetry_snapshot(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, false)?;
    Ok(Json(
        state.inner.service.telemetry_snapshot(admission).await?,
    ))
}

async fn admit_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<DocumentRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(state.inner.service.admit_document(
        admission,
        &body.endpoint,
        &body.operation_name,
        &body.document,
        &body.variables,
    )?))
}

async fn prepare_command(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<OperationRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .prepare_command(admission, &body.operation_id, &body.variables)
            .await?,
    ))
}

async fn execute_command(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::Extension(admission): axum::Extension<Admission>,
    Json(body): Json<ConfirmationRequest>,
) -> Result<Json<Value>, ApiError> {
    state.session_info(&headers, true)?;
    Ok(Json(
        state
            .inner
            .service
            .execute_command(admission, &body.confirmation_id)
            .await?,
    ))
}

async fn static_asset(request: Request) -> Response {
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let path = request.uri().path().trim_start_matches('/');
    if path.starts_with("api/") || path == "api" {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"error":{"code":"not_found","message":"Unknown endpoint."}})),
        )
            .into_response();
    }
    let path = if path.is_empty() { "index.html" } else { path };
    // rust-embed can read its source directory in debug builds. Never permit traversal
    // or encoded path aliases even when the release build embeds files in the binary.
    if path.contains(['\\', '%'])
        || path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == ".." || part.starts_with('.'))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Some(asset) = Assets::get(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let content_type = mime_guess::from_path(path).first_or_octet_stream();
    let body = if request.method() == Method::HEAD {
        Body::empty()
    } else {
        Body::from(asset.data.into_owned())
    };
    let mut response = Response::new(body);
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(content_type.as_ref())
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    response
}
