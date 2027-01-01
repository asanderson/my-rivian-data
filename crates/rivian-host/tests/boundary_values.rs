//! Wrong (not merely missing) credential values, and the text of rejected bodies.

use axum::{
    Router,
    body::Body,
    http::{Request, Response, StatusCode, header},
};
use http_body_util::BodyExt;
use rivian_host::{AppState, app};
use serde_json::{Value, json};
use tower::ServiceExt;

const HOST: &str = "127.0.0.1:8765";
const ORIGIN: &str = "http://127.0.0.1:8765";

struct Credentials {
    cookie: String,
    csrf: String,
    capability: String,
}

fn request(method: &str, path: &str) -> axum::http::request::Builder {
    Request::builder()
        .method(method)
        .uri(path)
        .header(header::HOST, HOST)
        .header(header::CONTENT_TYPE, "application/json")
}

async fn text(response: Response<Body>) -> String {
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    String::from_utf8(bytes.to_vec()).unwrap()
}

/// A fresh demo host with one bootstrapped local session.
async fn session() -> (Router, Credentials) {
    let (state, token) = AppState::new_demo(8765).unwrap();
    let router = app(state);
    let response = router
        .clone()
        .oneshot(
            request("POST", "/api/bootstrap")
                .header(header::ORIGIN, ORIGIN)
                .body(Body::from(json!({"token": token}).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let cookie = response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let body: Value = serde_json::from_str(&text(response).await).unwrap();
    let credentials = Credentials {
        cookie,
        csrf: body["csrf_token"].as_str().unwrap().to_string(),
        capability: body["app_capability"].as_str().unwrap().to_string(),
    };
    (router, credentials)
}

async fn send(
    router: &Router,
    method: &str,
    path: &str,
    credentials: &Credentials,
    body: &str,
) -> Response<Body> {
    let mut builder = request(method, path)
        .header(header::COOKIE, &credentials.cookie)
        .header("x-app-capability", &credentials.capability);
    if method != "GET" {
        builder = builder
            .header(header::ORIGIN, ORIGIN)
            .header("x-csrf-token", &credentials.csrf);
    }
    router
        .clone()
        .oneshot(builder.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap()
}

const EXECUTE: &str = r#"{"operation_id":"list-vehicles","variables":{}}"#;

async fn assert_accepted(router: &Router, credentials: &Credentials) {
    let response = send(router, "GET", "/api/session", credentials, "").await;
    assert_eq!(response.status(), StatusCode::OK);
    let response = send(router, "POST", "/api/execute", credentials, EXECUTE).await;
    assert_eq!(response.status(), StatusCode::OK);
}

async fn assert_refused(response: Response<Body>, status: StatusCode, code: &str) {
    assert_eq!(response.status(), status);
    let body: Value = serde_json::from_str(&text(response).await).unwrap();
    assert_eq!(body["error"]["code"], code);
}

/// Same length, every character different.
fn wrong(value: &str) -> String {
    value
        .chars()
        .map(|character| if character == '0' { '1' } else { '0' })
        .collect()
}

#[tokio::test]
async fn correct_values_are_accepted_on_safe_and_unsafe_routes() {
    let (router, credentials) = session().await;
    assert_accepted(&router, &credentials).await;
}

#[tokio::test]
async fn wrong_cookie_value_is_refused_without_ending_the_session() {
    let (router, credentials) = session().await;
    let (name, value) = credentials.cookie.split_once('=').unwrap();
    let forged = Credentials {
        cookie: format!("{name}={}", wrong(value)),
        csrf: credentials.csrf.clone(),
        capability: credentials.capability.clone(),
    };
    for (method, path, body) in [
        ("GET", "/api/session", ""),
        ("POST", "/api/execute", EXECUTE),
    ] {
        let response = send(&router, method, path, &forged, body).await;
        assert_refused(response, StatusCode::UNAUTHORIZED, "session_required").await;
        assert_accepted(&router, &credentials).await;
    }
}

#[tokio::test]
async fn wrong_capability_value_is_refused_without_ending_the_session() {
    let (router, credentials) = session().await;
    let forged = Credentials {
        cookie: credentials.cookie.clone(),
        csrf: credentials.csrf.clone(),
        capability: wrong(&credentials.capability),
    };
    for (method, path, body) in [
        ("GET", "/api/session", ""),
        ("POST", "/api/execute", EXECUTE),
    ] {
        let response = send(&router, method, path, &forged, body).await;
        assert_refused(response, StatusCode::UNAUTHORIZED, "session_required").await;
        assert_accepted(&router, &credentials).await;
    }
}

#[tokio::test]
async fn wrong_csrf_value_is_refused_without_ending_the_session() {
    let (router, credentials) = session().await;
    let forged = Credentials {
        cookie: credentials.cookie.clone(),
        csrf: wrong(&credentials.csrf),
        capability: credentials.capability.clone(),
    };
    let response = send(&router, "POST", "/api/execute", &forged, EXECUTE).await;
    assert_refused(response, StatusCode::FORBIDDEN, "request_forbidden").await;
    assert_accepted(&router, &credentials).await;
}

#[tokio::test]
async fn non_object_bodies_keep_the_desktop_rejection_text() {
    for (path, expected) in [
        ("/api/account/otp/resend", "EmptyRequest"),
        ("/api/account/login", "LoginRequest"),
        ("/api/account/otp", "OtpRequest"),
        ("/api/validate", "OperationRequest"),
        ("/api/account/remember", "RememberRequest"),
        ("/api/telemetry/start", "TelemetryRequest"),
        ("/api/catalog/admit", "DocumentRequest"),
        ("/api/commands/execute", "ConfirmationRequest"),
    ] {
        let (router, credentials) = session().await;
        let response = send(&router, "POST", path, &credentials, "null").await;
        assert_eq!(
            response.status(),
            StatusCode::UNPROCESSABLE_ENTITY,
            "{path}"
        );
        let body = text(response).await;
        assert!(
            body.contains(&format!("expected struct {expected}")),
            "{path}: {body}"
        );
        // An array reaches a different message, which also counts the fields.
        if expected != "EmptyRequest" {
            let response = send(&router, "POST", path, &credentials, "[]").await;
            assert_eq!(
                response.status(),
                StatusCode::UNPROCESSABLE_ENTITY,
                "{path}"
            );
            let body = text(response).await;
            assert!(
                body.contains(&format!("expected struct {expected} with ")),
                "{path}: {body}"
            );
        }
    }
}
