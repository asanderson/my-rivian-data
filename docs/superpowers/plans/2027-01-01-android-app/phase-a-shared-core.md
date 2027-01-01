# Android App Phase A: Shared Application Core

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the transport-neutral application logic out of the desktop HTTP host into a shared crate, with no change in desktop behavior.

**Architecture:** A new `rivian-app` crate owns the launch-fixed mode, local-session lifetime, admission, every operation, confirmations, telemetry orchestration and sanitized errors. `rivian-host` keeps only its HTTP boundary and delegates each route. The desktop host stores its cookie, capability and CSRF secrets as host data checked under the shared session lock.

**Tech Stack:** Rust 1.101.0 (edition 2024), Tokio, Tauri 2.13, React 19 with TypeScript, Kotlin with the Android Gradle plugin, Node 24 build scripts, GitHub Actions.

**Spec:** [`docs/superpowers/specs/2027-01-01-android-app-design.md`](../../specs/2027-01-01-android-app-design.md) · **Index:** [`2027-01-01-android-app.md`](../2027-01-01-android-app.md)

> **Status: implemented.** Tasks 1 and 2 are done and reviewed. The committed code supersedes the code blocks in this file; do not copy from them. [As built](#as-built) lists what review changed.

## Global Constraints

- `AGENTS.md` applies to every task. Mobile links the native core into Tauri; never add an Axum server, loopback listener or local port to the app.
- Native Rust owns application authority and revalidates every operation. The interface and WASM validation never establish account or vehicle authority.
- No generic command: no URL, forwarded document, file path, shell, signing or token-read parameter. One fixed command per existing local route.
- Sample mode never accepts Rivian credentials, never opens the credential store and never contacts Rivian. The launcher entry fixes the mode for the process.
- Remembered sign-in is opt-in only, in Android Keystore-protected storage, with no plaintext or mock fallback. Never log secrets or persist passwords.
- Desktop behavior must not change: `crates/rivian-host/tests/security.rs` passes unmodified, and `node scripts/verify.mjs` plus both Chromium smoke suites pass.
- Versions: Rust 1.101.0 (`rust-toolchain.toml`), Node 24 or newer, Tauri 2.13.x with `@tauri-apps/api` 2.13.0 and `@tauri-apps/cli` 2.13.1, `android-native-keyring-store` 2.0, `keyring-core` 1.1. Do not move to Tauri 3.
- Android: application ID `org.myriviandata.app` (`.dev` suffix for development builds), minimum API 24, ABIs `arm64-v8a`, `armeabi-v7a`, `x86_64`, Android System WebView 116 or newer.
- `mobile/` is its own Cargo workspace and lock. `node scripts/check-mobile-lock.mjs` must pass whenever either lock changes.
- GPL-3.0-only for project code. Keep third-party notices for every newly locked package. Keep source and dependency locks; exclude build outputs.
- Claim nothing that was not run. Record unrun device, signing and live-account checks in `docs/STATUS.md`. Do not claim official affiliation, store availability or real-account verification.
- Label sample readings and missing data honestly; never infer health diagnostics from charge or incomplete telemetry.

---


This phase ships on its own: the desktop app works exactly as before and gains a
tested service that Phase C links into the Android app.

**Verified on 2027-01-01** in a scratch copy of revision `6cd95be` (Linux x86_64):
the code below compiles, passes clippy with warnings denied, passes 14 new tests,
passes all 21 existing HTTP security tests unmodified, and passes
`node scripts/verify.mjs` plus both Chromium smoke suites.

## File structure

| File | Responsibility |
| --- | --- |
| `crates/rivian-app/src/lib.rs` | `AppService<H>`: mode, local session, admission and every operation |
| `crates/rivian-app/src/error.rs` | `ServiceError` and `ErrorKind`: fixed code and message, status mapping, upstream mapping |
| `crates/rivian-app/src/requests.rs` | Strict request bodies shared by both hosts; bounded `parse` for in-process hosts |
| `crates/rivian-app/src/confirmations.rs` | One-use confirmation book, moved unchanged from `rivian-host` |
| `crates/rivian-app/src/tests.rs` | Service behavior tests |
| `crates/rivian-host/src/lib.rs` | HTTP boundary only: loopback checks, bootstrap, cookie, capability, CSRF, headers, static assets, thin route handlers |

### Task 1: Shared application service crate

**Files:**
- Create: `crates/rivian-app/Cargo.toml`, `crates/rivian-app/src/lib.rs`, `crates/rivian-app/src/error.rs`, `crates/rivian-app/src/requests.rs`, `crates/rivian-app/src/tests.rs`
- Create by copy: `crates/rivian-app/src/confirmations.rs` from `crates/rivian-host/src/confirmations.rs`
- Modify: `Cargo.toml` (workspace members), `Cargo.lock` (gains `rivian-app`)

**Interfaces:**
- Consumes: `rivian_api::LiveClient` (`new`, `memory_only`, `authorization_epoch`, `revoke`, the `*_at_epoch` methods, `status`, `vault_status`, `restore_remembered`, `logout`, `execute_confirmed`), `rivian_api::telemetry::{TelemetryService, ConnectionState}`, `rivian_core::{catalog, demo_vehicles, validate_request, execute_demo, live, inventory}`.
- Produces (used by Tasks 2 and 5):
  - `pub enum Mode { Demo, Live }` with `as_str() -> &'static str` (`"demo"` / `"live"`)
  - `pub struct AppService<H = ()>` (cheap `Clone`): `live()`, `live_session_only()`, `demo()`, `with_lifetimes(mode: Mode, remember: bool, idle: Duration, lifetime: Duration)`, `mode() -> Mode`, `lifetime() -> Duration`
  - `open_session(&self, host: H) -> Result<Opened, ServiceError>`; `Opened { pub info: SessionInfo }` with `async fn restore_remembered(self)`
  - `authorize<T>(&self, check: impl FnOnce(&H) -> Result<T, ServiceError>) -> Result<(SessionInfo, T), ServiceError>`
  - `admit(&self) -> Result<Admission, ServiceError>`; `Admission` is `Copy`
  - `expire_sessions(&self)`; `async fn suspend_telemetry(&self)`
  - Operations, each taking `Admission` first and returning `Result<serde_json::Value, ServiceError>`: `catalog`, `vehicles`, `account`, `login(email, password, remember)`, `verify_otp(code)`, `resend_otp`, `disconnect`, `validate(operation_id, variables)`, `execute(operation_id, variables)`, `vault`, `remember(bool)`, `telemetry_start(vehicle_id)`, `telemetry_stop`, `telemetry_snapshot`, `admit_document(endpoint, operation_name, document, variables)`, `prepare_command(operation_id, variables)`, `execute_command(confirmation_id)`, `end_session`; `close_session(Admission) -> Result<(), ServiceError>`
  - `pub struct SessionInfo { pub mode: Mode, pub expires_in_seconds: u64 }`
  - `pub struct ServiceError` (`Copy`, `Serialize` as `{status, code, message}`): `kind()`, `status() -> u16`, `code()`, `message()`, constructors `new`, `unauthorized`, `forbidden`, `internal`, `invalid`, `demo_mode`, `account_changed`, `from_upstream(rivian_api::ApiError)`
  - `pub enum ErrorKind { Unauthorized, Forbidden, Invalid, RateLimited, Unavailable, Upstream, Internal }` with `status() -> u16` (401, 403, 400, 429, 503, 502, 500)
  - `pub mod requests`: `MAX_BODY_BYTES = 32 * 1024`, `Empty`, `Login { email, password, remember }`, `Otp { code }`, `Operation { operation_id, variables }`, `Remember { remember }`, `Telemetry { vehicle_id }`, `Document { endpoint, operation_name, document, variables }`, `Confirmation { confirmation_id }`, `parse<T: DeserializeOwned>(serde_json::Value) -> Result<T, ServiceError>`
  - `pub fn random_secret() -> std::io::Result<String>` (64 lowercase hexadecimal characters)

- [x] **Step 1: Register the crate and copy the confirmation book**

In the root `Cargo.toml`, replace the `members` line with:

```toml
members = ["crates/rivian-core", "crates/rivian-wasm", "crates/rivian-api", "crates/rivian-app", "crates/rivian-host"]
```

Create the manifest:

<details>
<summary><code>crates/rivian-app/Cargo.toml</code> (17 lines)</summary>

```toml
[package]
name = "rivian-app"
version.workspace = true
edition.workspace = true
license.workspace = true
publish.workspace = true
description = "Transport-neutral application service shared by the desktop and mobile hosts"

[dependencies]
rivian-api = { path = "../rivian-api" }
rivian-core = { path = "../rivian-core" }
serde.workspace = true
serde_json.workspace = true
getrandom = "0.4"

[dev-dependencies]
tokio = { version = "1", features = ["macros", "rt-multi-thread", "time"] }
```

</details>

```bash
mkdir -p crates/rivian-app/src
cp crates/rivian-host/src/confirmations.rs crates/rivian-app/src/confirmations.rs
```

- [x] **Step 2: Write the failing tests**

Create `crates/rivian-app/src/lib.rs` with only the module wiring, so the tests
are compiled before the service exists:

```rust
#![forbid(unsafe_code)]

mod confirmations;

#[cfg(test)]
mod tests;
```

Create the tests:

<details>
<summary><code>crates/rivian-app/src/tests.rs</code> (342 lines)</summary>

```rust
use super::*;
use serde_json::json;

fn open<H>(service: &AppService<H>, host: H) -> Admission {
    service.open_session(host).unwrap();
    service.admit().unwrap()
}

#[tokio::test]
async fn demo_session_serves_fixed_samples_without_a_native_client() {
    let service = AppService::<()>::demo();
    assert_eq!(service.mode(), Mode::Demo);
    let admission = open(&service, ());
    assert_eq!(
        service
            .catalog(admission)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        10
    );
    let vehicles = service.vehicles(admission).await.unwrap();
    let vehicle = vehicles[0]["id"].as_str().unwrap().to_owned();
    let result = service
        .execute(admission, "vehicle-state", &json!({"vehicle_id": vehicle}))
        .await
        .unwrap();
    assert_eq!(result["mode"], "demo");
    assert_eq!(result["data"]["synthetic"], true);
}

#[tokio::test]
async fn demo_mode_never_reaches_account_stream_or_command_operations() {
    let service = AppService::<()>::demo();
    let admission = open(&service, ());
    let variables = json!({"vehicle_id": "demo-r1t-001", "name": "Renamed"});
    for code in [
        service.account(admission).await.unwrap_err().code(),
        service
            .login(admission, "owner@example.com", "not-a-real-password", true)
            .await
            .unwrap_err()
            .code(),
        service
            .verify_otp(admission, "123456")
            .await
            .unwrap_err()
            .code(),
        service.resend_otp(admission).await.unwrap_err().code(),
        service.disconnect(admission).await.unwrap_err().code(),
        service.vault(admission).await.unwrap_err().code(),
        service.remember(admission, true).await.unwrap_err().code(),
        service
            .telemetry_start(admission, "demo-r1t-001")
            .await
            .unwrap_err()
            .code(),
        service
            .telemetry_snapshot(admission)
            .await
            .unwrap_err()
            .code(),
        service.telemetry_stop(admission).await.unwrap_err().code(),
        service
            .prepare_command(admission, "rename-vehicle", &variables)
            .await
            .unwrap_err()
            .code(),
        service
            .execute_command(admission, &"0".repeat(64))
            .await
            .unwrap_err()
            .code(),
        service
            .admit_document(
                admission,
                "gateway",
                "Anything",
                "query Anything { a }",
                &json!({}),
            )
            .unwrap_err()
            .code(),
    ] {
        assert_eq!(code, "demo_mode");
    }
}

#[tokio::test]
async fn operations_require_the_admitted_session_to_still_be_open() {
    let service = AppService::<()>::demo();
    assert_eq!(service.admit().unwrap_err().code(), "session_required");
    let first = open(&service, ());
    assert_eq!(
        service.end_session(first).await.unwrap(),
        json!({"state": "ended", "remembered_session_removed": true})
    );
    assert_eq!(service.catalog(first).unwrap_err().status(), 401);
    assert_eq!(
        service.end_session(first).await.unwrap_err().code(),
        "session_required"
    );
    // A later local session never inherits work admitted by an earlier one.
    let second = open(&service, ());
    assert_ne!(first, second);
    assert_eq!(
        service.vehicles(first).await.unwrap_err().code(),
        "session_required"
    );
    assert_eq!(
        service.close_session(first).unwrap_err().code(),
        "session_required"
    );
    assert!(service.vehicles(second).await.is_ok());
    service.close_session(second).unwrap();
    assert_eq!(service.admit().unwrap_err().code(), "session_required");
}

#[tokio::test]
async fn idle_and_absolute_limits_close_the_session() {
    let idle = AppService::<()>::with_lifetimes(
        Mode::Demo,
        false,
        Duration::from_millis(40),
        Duration::from_secs(60),
    );
    let admission = open(&idle, ());
    tokio::time::sleep(Duration::from_millis(60)).await;
    assert_eq!(
        idle.catalog(admission).unwrap_err().code(),
        "session_required"
    );
    assert_eq!(idle.admit().unwrap_err().code(), "session_required");

    let absolute = AppService::<()>::with_lifetimes(
        Mode::Demo,
        false,
        Duration::from_secs(60),
        Duration::from_millis(40),
    );
    open(&absolute, ());
    tokio::time::sleep(Duration::from_millis(60)).await;
    absolute.expire_sessions();
    assert_eq!(
        absolute.authorize(|_| Ok(())).unwrap_err().code(),
        "session_required"
    );
}

#[tokio::test]
async fn host_credentials_are_checked_under_the_session_lock() {
    let service = AppService::<&'static str>::demo();
    assert_eq!(
        service.authorize(|_| Ok(())).unwrap_err().code(),
        "session_required"
    );
    service.open_session("host-secret").unwrap();
    let (info, matched) = service
        .authorize(|secret| Ok(*secret == "host-secret"))
        .unwrap();
    assert!(matched);
    assert_eq!(info.mode, Mode::Demo);
    assert!(info.expires_in_seconds <= SESSION_LIFETIME.as_secs());
    let refused = service
        .authorize(|_| Err::<(), _>(ServiceError::forbidden()))
        .unwrap_err();
    assert_eq!(
        (refused.status(), refused.code()),
        (403, "request_forbidden")
    );
}

#[tokio::test]
async fn refused_host_check_does_not_extend_an_idle_session() {
    let service = AppService::<()>::with_lifetimes(
        Mode::Demo,
        false,
        Duration::from_millis(80),
        Duration::from_secs(60),
    );
    service.open_session(()).unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(
        service
            .authorize(|_| Err::<(), _>(ServiceError::forbidden()))
            .is_err()
    );
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        service.authorize(|_| Ok(())).unwrap_err().code(),
        "session_required"
    );
}

#[tokio::test]
async fn live_session_starts_signed_out_and_rejects_bad_input_before_dispatch() {
    let service = AppService::<()>::live_session_only();
    assert_eq!(service.mode(), Mode::Live);
    let opened = service.open_session(()).unwrap();
    opened.restore_remembered().await;
    let admission = service.admit().unwrap();
    assert_eq!(
        service.account(admission).await.unwrap()["state"],
        "signed_out"
    );
    assert_eq!(service.vault(admission).await.unwrap()["available"], false);
    for (email, password) in [("not-an-email", "secret"), ("owner@example.com", "")] {
        let error = service
            .login(admission, email, password, false)
            .await
            .unwrap_err();
        assert_eq!((error.status(), error.code()), (400, "invalid_credentials"));
    }
    let error = service.verify_otp(admission, "12ab56").await.unwrap_err();
    assert_eq!((error.status(), error.code()), (400, "invalid_otp"));
    // Signed out: admitted reads are refused natively without any request.
    let error = service
        .execute(admission, "account-summary", &json!({}))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status(), error.code()),
        (401, "account_auth_required")
    );
    assert_eq!(
        service
            .catalog(admission)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        244
    );
}

#[tokio::test]
async fn generic_execution_cannot_send_a_change_or_an_unknown_operation() {
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let rename = json!({"vehicle_id": "vehicle-1", "name": "Adventure truck"});
    let error = service
        .execute(admission, "rename-vehicle", &rename)
        .await
        .unwrap_err();
    assert_eq!(
        (error.status(), error.code()),
        (400, "confirmation_required")
    );
    let error = service
        .execute(
            admission,
            "unlock-doors",
            &json!({"vehicle_id": "vehicle-1"}),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), "invalid_operation");
    let error = service
        .prepare_command(admission, "account-summary", &json!({}))
        .await
        .unwrap_err();
    assert_eq!(error.code(), "invalid_operation");
    // Signed out: preparing the only admitted change still needs an owned vehicle.
    let error = service
        .prepare_command(admission, "rename-vehicle", &rename)
        .await
        .unwrap_err();
    assert_eq!(error.code(), "account_auth_required");
    let error = service
        .execute_command(admission, &"0".repeat(64))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status(), error.code()),
        (400, "confirmation_expired")
    );
    let error = service
        .execute_command(admission, "short")
        .await
        .unwrap_err();
    assert_eq!(error.code(), "invalid_operation");
    let error = service
        .admit_document(
            admission,
            "https://example.invalid/graphql",
            "Anything",
            "query Anything { a }",
            &json!({}),
        )
        .unwrap_err();
    assert_eq!(error.code(), "invalid_operation");
}

#[tokio::test]
async fn suspending_telemetry_without_a_stream_or_session_is_harmless() {
    let service = AppService::<()>::live_session_only();
    service.suspend_telemetry().await;
    let admission = open(&service, ());
    service.suspend_telemetry().await;
    assert_eq!(
        service.telemetry_snapshot(admission).await.unwrap()["state"],
        "stopped"
    );
}

#[test]
fn service_errors_serialize_the_status_code_and_fixed_message_only() {
    let row = serde_json::to_value(ServiceError::account_changed()).unwrap();
    assert_eq!(
        row,
        json!({
            "status": 401, "code": "account_auth_required",
            "message": "The account connection changed. Reconnect before trying again.",
        })
    );
    assert_eq!(ErrorKind::RateLimited.status(), 429);
    assert_eq!(ErrorKind::Unavailable.status(), 503);
    assert_eq!(ErrorKind::Upstream.status(), 502);
    assert_eq!(ErrorKind::Internal.status(), 500);
    assert_eq!(random_secret().unwrap().len(), 64);
    assert_ne!(random_secret().unwrap(), random_secret().unwrap());
}

#[test]
fn in_process_request_bodies_are_strict_and_bounded() {
    let login: requests::Login =
        requests::parse(json!({"email": "a@b.c", "password": "x"})).unwrap();
    assert!(!login.remember);
    assert!(requests::parse::<requests::Empty>(json!({})).is_ok());
    for refused in [
        requests::parse::<requests::Empty>(json!({"extra": 1})).err(),
        requests::parse::<requests::Telemetry>(json!({"vehicle_id": 7})).err(),
        requests::parse::<requests::Operation>(
            json!({"operation_id": "a", "variables": "v".repeat(requests::MAX_BODY_BYTES)}),
        )
        .err(),
    ] {
        let refused = refused.unwrap();
        assert_eq!((refused.status(), refused.code()), (400, "invalid_request"));
    }
}
```

</details>

- [x] **Step 3: Run the tests to verify they fail**

Run: `cargo test -p rivian-app`
Expected: FAIL to compile with errors such as ``cannot find type `AppService` in this scope`` and ``unresolved name `requests` ``.

- [x] **Step 4: Write the implementation**

<details>
<summary><code>crates/rivian-app/src/error.rs</code> (140 lines)</summary>

```rust
//! Sanitized, transport-neutral failures. Hosts map `ErrorKind` to their own
//! status representation; codes and messages are fixed strings, never upstream text.

use serde::{Serialize, Serializer, ser::SerializeStruct};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    Unauthorized,
    Forbidden,
    Invalid,
    RateLimited,
    Unavailable,
    Upstream,
    Internal,
}

impl ErrorKind {
    /// The HTTP status the desktop host returns and the UI already interprets.
    pub fn status(self) -> u16 {
        match self {
            Self::Unauthorized => 401,
            Self::Forbidden => 403,
            Self::Invalid => 400,
            Self::RateLimited => 429,
            Self::Unavailable => 503,
            Self::Upstream => 502,
            Self::Internal => 500,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ServiceError {
    kind: ErrorKind,
    code: &'static str,
    message: &'static str,
}

impl ServiceError {
    pub const fn new(kind: ErrorKind, code: &'static str, message: &'static str) -> Self {
        Self {
            kind,
            code,
            message,
        }
    }
    pub fn kind(&self) -> ErrorKind {
        self.kind
    }
    pub fn status(&self) -> u16 {
        self.kind.status()
    }
    pub fn code(&self) -> &'static str {
        self.code
    }
    pub fn message(&self) -> &'static str {
        self.message
    }

    pub fn unauthorized() -> Self {
        Self::new(
            ErrorKind::Unauthorized,
            "session_required",
            "Launch the application again to establish a local session.",
        )
    }
    pub fn forbidden() -> Self {
        Self::new(
            ErrorKind::Forbidden,
            "request_forbidden",
            "The request failed local security checks.",
        )
    }
    pub fn internal() -> Self {
        Self::new(
            ErrorKind::Internal,
            "internal_error",
            "The application could not complete this request.",
        )
    }
    pub fn invalid() -> Self {
        Self::new(
            ErrorKind::Invalid,
            "invalid_operation",
            "The operation or its variables are invalid or unavailable.",
        )
    }
    pub fn demo_mode() -> Self {
        Self::new(
            ErrorKind::Invalid,
            "demo_mode",
            "Rivian account access is unavailable in sample mode. Restart without --demo to sign in.",
        )
    }
    pub fn account_changed() -> Self {
        Self::new(
            ErrorKind::Unauthorized,
            "account_auth_required",
            "The account connection changed. Reconnect before trying again.",
        )
    }

    /// Native transport failures keep their fixed code and message.
    pub fn from_upstream(error: rivian_api::ApiError) -> Self {
        let code = error.code();
        let kind = match code {
            "session_revoked" => return Self::account_changed(),
            "account_auth_required" => ErrorKind::Unauthorized,
            "rate_limited" | "login_throttled" => ErrorKind::RateLimited,
            "invalid_input"
            | "invalid_credentials"
            | "invalid_otp"
            | "mfa_required"
            | "mfa_expired"
            | "invalid_operation" => ErrorKind::Invalid,
            "vault_unavailable" => ErrorKind::Unavailable,
            "vehicle_not_owned" | "resource_not_owned" => ErrorKind::Forbidden,
            _ => ErrorKind::Upstream,
        };
        Self::new(kind, code, error.message())
    }
}

impl std::fmt::Display for ServiceError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.message)
    }
}
impl std::error::Error for ServiceError {}

/// In-process hosts return this shape to the interface in place of an HTTP status line.
impl Serialize for ServiceError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut row = serializer.serialize_struct("ServiceError", 3)?;
        row.serialize_field("status", &self.status())?;
        row.serialize_field("code", self.code)?;
        row.serialize_field("message", self.message)?;
        row.end()
    }
}
```

</details>

<details>
<summary><code>crates/rivian-app/src/requests.rs</code> (78 lines)</summary>

```rust
//! Request bodies accepted by every host. Unknown fields are always rejected.

use crate::{ErrorKind, ServiceError};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// The desktop host applies this bound to the HTTP body; in-process hosts apply
/// it to the parsed value through [`parse`].
pub const MAX_BODY_BYTES: usize = 32 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Empty {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Login {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Otp {
    pub code: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Operation {
    pub operation_id: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Remember {
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Telemetry {
    pub vehicle_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub endpoint: String,
    pub operation_name: String,
    pub document: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Confirmation {
    pub confirmation_id: String,
}

/// Strict, bounded decoding for hosts that receive an already-parsed value.
pub fn parse<T: DeserializeOwned>(body: Value) -> Result<T, ServiceError> {
    let refused = || {
        ServiceError::new(
            ErrorKind::Invalid,
            "invalid_request",
            "The request is not supported by this version of the app.",
        )
    };
    if serde_json::to_vec(&body).map_or(true, |bytes| bytes.len() > MAX_BODY_BYTES) {
        return Err(refused());
    }
    serde_json::from_value(body).map_err(|_| refused())
}
```

</details>

Replace `crates/rivian-app/src/lib.rs` with:

<details>
<summary><code>crates/rivian-app/src/lib.rs</code> (770 lines)</summary>

```rust
#![forbid(unsafe_code)]

//! Transport-neutral application service shared by the desktop and mobile hosts.
//!
//! A host owns its transport boundary. The desktop host keeps its loopback
//! Host, Origin, cookie, capability and CSRF checks; an in-process host has no
//! network listener at all. This crate owns what must be identical everywhere:
//! the launch-fixed mode, local-session lifetime, native account admission,
//! one-use confirmations and telemetry orchestration. It never holds a host's
//! transport secrets except as opaque data checked under the session lock.

mod confirmations;
mod error;
pub mod requests;

pub use error::{ErrorKind, ServiceError};

use confirmations::Confirmations;
use rivian_api::LiveClient;
use rivian_api::telemetry::{ConnectionState, TelemetryService};
use serde::Serialize;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

pub const SESSION_IDLE: Duration = Duration::from_secs(3600);
pub const SESSION_LIFETIME: Duration = Duration::from_secs(8 * 3600);

/// Chosen once when the process starts. No operation can change it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Demo,
    Live,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Demo => "demo",
            Self::Live => "live",
        }
    }
}

/// Authority captured when a request is admitted, before a body is read or
/// any work is queued. Later steps are rejected if the local session or the
/// native account generation has changed since.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Admission {
    session: u64,
    epoch: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SessionInfo {
    pub mode: Mode,
    pub expires_in_seconds: u64,
}

/// A newly opened local session. Restoration performs OS and network I/O, so
/// it runs after the host has released its own locks.
pub struct Opened {
    pub info: SessionInfo,
    restore: Option<Arc<LiveClient>>,
}

impl Opened {
    /// Recheck a previously opted-in session with Rivian. A failure leaves
    /// the owner able to sign in for this session only.
    pub async fn restore_remembered(self) {
        if let Some(client) = self.restore {
            let _ = client.restore_remembered().await;
        }
    }
}

/// `H` is host-owned data kept with the local session, such as the desktop
/// host's cookie, capability and CSRF secrets. In-process hosts use `()`.
pub struct AppService<H = ()> {
    inner: Arc<Inner<H>>,
}

impl<H> Clone for AppService<H> {
    fn clone(&self) -> Self {
        Self {
            inner: self.inner.clone(),
        }
    }
}

struct Inner<H> {
    mode: Mode,
    remember: bool,
    idle: Duration,
    lifetime: Duration,
    state: Mutex<State<H>>,
}

struct State<H> {
    issued: u64,
    session: Option<Session<H>>,
}

struct Session<H> {
    id: u64,
    host: H,
    client: Option<Arc<LiveClient>>,
    telemetry: Arc<TelemetryService>,
    confirmations: Confirmations,
    created_at: Instant,
    last_used: Instant,
}

impl<H> Drop for Session<H> {
    fn drop(&mut self) {
        if let Some(client) = &self.client {
            client.revoke();
        }
    }
}

/// 256 random bits as lowercase hexadecimal.
pub fn random_secret() -> std::io::Result<String> {
    let mut bytes = [0_u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| std::io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

impl<H> AppService<H> {
    /// Rivian account access with optional remembered sign-in.
    pub fn live() -> Self {
        Self::with_lifetimes(Mode::Live, true, SESSION_IDLE, SESSION_LIFETIME)
    }

    /// Rivian account access that never reads or writes an OS credential entry.
    pub fn live_session_only() -> Self {
        Self::with_lifetimes(Mode::Live, false, SESSION_IDLE, SESSION_LIFETIME)
    }

    /// Fictional vehicles only. No credentials, credential store or Rivian traffic.
    pub fn demo() -> Self {
        Self::with_lifetimes(Mode::Demo, false, SESSION_IDLE, SESSION_LIFETIME)
    }

    /// Configurable lifetimes for deterministic boundary tests.
    pub fn with_lifetimes(mode: Mode, remember: bool, idle: Duration, lifetime: Duration) -> Self {
        Self {
            inner: Arc::new(Inner {
                mode,
                remember: remember && mode == Mode::Live,
                idle,
                lifetime,
                state: Mutex::new(State {
                    issued: 0,
                    session: None,
                }),
            }),
        }
    }

    pub fn mode(&self) -> Mode {
        self.inner.mode
    }

    pub fn lifetime(&self) -> Duration {
        self.inner.lifetime
    }

    fn lock(&self) -> Result<MutexGuard<'_, State<H>>, ServiceError> {
        self.inner
            .state
            .lock()
            .map_err(|_| ServiceError::internal())
    }

    fn expired(&self, session: &Session<H>, now: Instant) -> bool {
        now.duration_since(session.created_at) >= self.inner.lifetime
            || now.duration_since(session.last_used) >= self.inner.idle
    }

    fn info(&self, session: &Session<H>, now: Instant) -> SessionInfo {
        SessionInfo {
            mode: self.inner.mode,
            expires_in_seconds: self
                .inner
                .lifetime
                .saturating_sub(now.duration_since(session.created_at))
                .as_secs(),
        }
    }

    /// Replace any earlier local session. The earlier session's native client
    /// is revoked when it is dropped.
    pub fn open_session(&self, host: H) -> Result<Opened, ServiceError> {
        let client = match self.inner.mode {
            Mode::Demo => None,
            Mode::Live => Some(Arc::new(
                if self.inner.remember {
                    LiveClient::new()
                } else {
                    LiveClient::memory_only()
                }
                .map_err(|_| ServiceError::internal())?,
            )),
        };
        let mut state = self.lock()?;
        let now = Instant::now();
        state.issued = state.issued.wrapping_add(1);
        let session = Session {
            id: state.issued,
            host,
            client: client.clone(),
            telemetry: Arc::new(TelemetryService::new()),
            confirmations: Confirmations::default(),
            created_at: now,
            last_used: now,
        };
        let info = self.info(&session, now);
        state.session = Some(session);
        Ok(Opened {
            info,
            restore: client.filter(|_| self.inner.remember),
        })
    }

    /// Check expiry and the host's own credentials under one lock, then record use.
    pub fn authorize<T>(
        &self,
        check: impl FnOnce(&H) -> Result<T, ServiceError>,
    ) -> Result<(SessionInfo, T), ServiceError> {
        let mut state = self.lock()?;
        let now = Instant::now();
        if state
            .session
            .as_ref()
            .is_some_and(|session| self.expired(session, now))
        {
            state.session = None;
        }
        let session = state
            .session
            .as_mut()
            .ok_or_else(ServiceError::unauthorized)?;
        let value = check(&session.host)?;
        session.last_used = now;
        let info = self.info(session, now);
        Ok((info, value))
    }

    /// Capture the local session and native account generation for one request.
    pub fn admit(&self) -> Result<Admission, ServiceError> {
        let state = self.lock()?;
        let session = state
            .session
            .as_ref()
            .ok_or_else(ServiceError::unauthorized)?;
        Ok(Admission {
            session: session.id,
            epoch: session
                .client
                .as_ref()
                .map(|client| client.authorization_epoch()),
        })
    }

    /// Release native credentials on expiry even when the interface stops asking.
    pub fn expire_sessions(&self) {
        if let Ok(mut state) = self.inner.state.lock() {
            let now = Instant::now();
            if state
                .session
                .as_ref()
                .is_some_and(|session| self.expired(session, now))
            {
                state.session = None;
            }
        }
    }

    /// The admitted local session must still be the open one.
    fn still_open(&self, admission: Admission) -> Result<(), ServiceError> {
        let mut state = self.lock()?;
        let now = Instant::now();
        if !state
            .session
            .as_ref()
            .is_some_and(|session| session.id == admission.session)
        {
            return Err(ServiceError::unauthorized());
        }
        if state
            .session
            .as_ref()
            .is_some_and(|session| self.expired(session, now))
        {
            state.session = None;
            return Err(ServiceError::unauthorized());
        }
        if let Some(session) = state.session.as_mut() {
            session.last_used = now;
        }
        Ok(())
    }

    /// Native account handles for an admitted live request.
    fn native(
        &self,
        admission: Admission,
    ) -> Result<(Arc<LiveClient>, Arc<TelemetryService>, u64), ServiceError> {
        self.still_open(admission)?;
        if self.inner.mode == Mode::Demo {
            return Err(ServiceError::demo_mode());
        }
        let state = self.lock()?;
        let session = state
            .session
            .as_ref()
            .filter(|session| session.id == admission.session)
            .ok_or_else(ServiceError::unauthorized)?;
        let client = session
            .client
            .clone()
            .ok_or_else(ServiceError::unauthorized)?;
        let epoch = admission.epoch.ok_or_else(ServiceError::unauthorized)?;
        Ok((client, session.telemetry.clone(), epoch))
    }

    pub fn catalog(&self, admission: Admission) -> Result<Value, ServiceError> {
        self.still_open(admission)?;
        if self.inner.mode == Mode::Demo {
            return Ok(json!(rivian_core::catalog()));
        }
        let mut entries = rivian_core::inventory::enrich_catalog(&rivian_core::live::catalog());
        for entry in &mut entries {
            entry["upstream_operation"] = entry["operation_name"].clone();
            entry["upstream_document"] = entry["graphql_document"].clone();
        }
        Ok(json!(entries))
    }

    pub async fn vehicles(&self, admission: Admission) -> Result<Value, ServiceError> {
        self.still_open(admission)?;
        if self.inner.mode == Mode::Demo {
            return Ok(json!(rivian_core::demo_vehicles()));
        }
        let (client, _, epoch) = self.native(admission)?;
        let result = client
            .vehicles_at_epoch(epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(result)
    }

    pub async fn account(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, _, _) = self.native(admission)?;
        let result = client.status().await;
        self.still_open(admission)?;
        Ok(json!(result))
    }

    pub async fn login(
        &self,
        admission: Admission,
        email: &str,
        password: &str,
        remember: bool,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        if client.authorization_epoch() != epoch {
            return Err(ServiceError::account_changed());
        }
        if email.len() > 254 || !email.contains('@') || password.is_empty() || password.len() > 1024
        {
            return Err(ServiceError::new(
                ErrorKind::Invalid,
                "invalid_credentials",
                "Enter your Rivian email address and password.",
            ));
        }
        let result = client
            .login_with_remember(email, password, remember, epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        let mut response = json!(result);
        let vault = client.vault_status().await;
        response["remember_problem"] =
            json!(remember && (!vault.remembering || vault.error.is_some()));
        response["vault"] = json!(vault);
        Ok(response)
    }

    pub async fn verify_otp(
        &self,
        admission: Admission,
        code: &str,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        if !(6..=8).contains(&code.len()) || !code.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err(ServiceError::new(
                ErrorKind::Invalid,
                "invalid_otp",
                "Enter the verification code from Rivian.",
            ));
        }
        let result = client
            .verify_otp_at_epoch(code, epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(json!(result))
    }

    pub async fn resend_otp(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        let result = client
            .resend_otp_at_epoch(epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(json!(result))
    }

    /// Disconnect the admitted account generation and keep the local session open.
    pub async fn disconnect(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, telemetry, epoch) = self.native(admission)?;
        let outcome = client
            .logout_at_epoch(epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        // A retained failure from an earlier stream may have a different source
        // epoch. Never stop a newer stream; the final native epoch check decides
        // whether this disconnect itself was superseded.
        if let Err(error) = telemetry.stop_at_epoch(epoch).await
            && error.code() != "session_revoked"
        {
            return Err(ServiceError::from_upstream(error));
        }
        self.still_open(admission)?;
        {
            let mut state = self.lock()?;
            state
                .session
                .as_mut()
                .filter(|session| session.id == admission.session)
                .ok_or_else(ServiceError::unauthorized)?
                .confirmations
                .forget_epoch(epoch);
        }
        let vault = client.vault_status().await;
        if client.authorization_epoch() != outcome.epoch {
            return Err(ServiceError::account_changed());
        }
        self.still_open(admission)?;
        Ok(json!({
            "state": "signed_out",
            "remembered_session_removed": !self.inner.remember || (vault.error.is_none() && !vault.stored),
            "vault": vault,
            "remote_revoked": outcome.remote_revoked,
        }))
    }

    pub fn validate(
        &self,
        admission: Admission,
        operation_id: &str,
        variables: &Value,
    ) -> Result<Value, ServiceError> {
        self.still_open(admission)?;
        let result = if self.inner.mode == Mode::Demo {
            rivian_core::validate_request(operation_id, variables)
        } else {
            rivian_core::live::validate_request(operation_id, variables)
        };
        Ok(json!(result))
    }

    /// Admitted reads only. A confirmed change goes through `prepare_command`.
    pub async fn execute(
        &self,
        admission: Admission,
        operation_id: &str,
        variables: &Value,
    ) -> Result<Value, ServiceError> {
        self.still_open(admission)?;
        if self.inner.mode == Mode::Live {
            if !rivian_core::live::validate_request(operation_id, variables).valid {
                return Err(ServiceError::invalid());
            }
            if rivian_core::live::requires_confirmation(operation_id) {
                return Err(ServiceError::new(
                    ErrorKind::Invalid,
                    "confirmation_required",
                    "Review and confirm this change before it is sent.",
                ));
            }
            let (client, _, epoch) = self.native(admission)?;
            let data = client
                .execute_read_at_epoch(operation_id, variables, epoch)
                .await
                .map_err(ServiceError::from_upstream)?;
            self.still_open(admission)?;
            return Ok(json!({"data": data, "mode": "live"}));
        }
        if !rivian_core::validate_request(operation_id, variables).valid {
            return Err(ServiceError::invalid());
        }
        let data = rivian_core::execute_demo(operation_id, variables)
            .map_err(|_| ServiceError::invalid())?;
        Ok(json!({"data": data, "mode": "demo"}))
    }

    pub async fn vault(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, _, _) = self.native(admission)?;
        let result = client.vault_status().await;
        self.still_open(admission)?;
        Ok(json!(result))
    }

    pub async fn remember(
        &self,
        admission: Admission,
        remember: bool,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        let result = client
            .remember_at_epoch(remember, epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(json!(result))
    }

    pub async fn telemetry_start(
        &self,
        admission: Admission,
        vehicle_id: &str,
    ) -> Result<Value, ServiceError> {
        let (client, telemetry, epoch) = self.native(admission)?;
        let credentials = client
            .subscription_credentials_at_epoch(vehicle_id, epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        telemetry
            .start(credentials)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(json!(telemetry.snapshot().await))
    }

    pub async fn telemetry_stop(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, telemetry, epoch) = self.native(admission)?;
        if client.authorization_epoch() != epoch {
            return Err(ServiceError::account_changed());
        }
        telemetry
            .stop_at_epoch(epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(json!(telemetry.snapshot().await))
    }

    pub async fn telemetry_snapshot(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, telemetry, _) = self.native(admission)?;
        let snapshot = telemetry.snapshot().await;
        if let Some(source_epoch) = snapshot.authorization_epoch {
            if client.authorization_epoch() != source_epoch {
                // A delayed poll must neither return an earlier account's readings
                // nor stop or invalidate a newer connection.
                self.still_open(admission)?;
                return Ok(json!({
                    "state": "stopped", "vehicle_id": null, "compatibility": "unverified",
                    "readings": null, "raw_topics": [], "error_code": "session_revoked",
                }));
            }
            if snapshot.state == ConnectionState::AuthenticationRequired
                && snapshot.error_code == Some("account_auth_required")
            {
                client.require_sign_in_at_epoch(source_epoch).await;
            }
        }
        self.still_open(admission)?;
        Ok(json!(snapshot))
    }

    /// Host lifecycle hook: the interface is no longer visible, so stop the
    /// selected-vehicle stream. Not an owner request, so it needs no admission.
    pub async fn suspend_telemetry(&self) {
        let telemetry = self.lock().ok().and_then(|state| {
            state
                .session
                .as_ref()
                .map(|session| session.telemetry.clone())
        });
        if let Some(telemetry) = telemetry {
            telemetry.stop().await;
        }
    }

    /// Resolve an exact reviewed document to an existing fixed operation.
    pub fn admit_document(
        &self,
        admission: Admission,
        endpoint: &str,
        operation_name: &str,
        document: &str,
        variables: &Value,
    ) -> Result<Value, ServiceError> {
        self.native(admission)?;
        let operation_id = rivian_core::live::admit_document(endpoint, operation_name, document)
            .ok_or_else(ServiceError::invalid)?;
        if !rivian_core::live::validate_request(&operation_id, variables).valid {
            return Err(ServiceError::invalid());
        }
        Ok(json!({
            "admitted": true,
            "requires_confirmation": rivian_core::live::requires_confirmation(&operation_id),
            "operation_id": operation_id,
            "variables": variables,
        }))
    }

    pub async fn prepare_command(
        &self,
        admission: Admission,
        operation_id: &str,
        variables: &Value,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        if !rivian_core::live::requires_confirmation(operation_id)
            || !rivian_core::live::validate_request(operation_id, variables).valid
        {
            return Err(ServiceError::invalid());
        }
        let vehicle = variables
            .get("vehicle_id")
            .and_then(Value::as_str)
            .ok_or_else(ServiceError::invalid)?;
        client
            .check_vehicle_access_at_epoch(vehicle, epoch)
            .await
            .map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        let id = random_secret().map_err(|_| ServiceError::internal())?;
        let mut state = self.lock()?;
        let session = state
            .session
            .as_mut()
            .filter(|session| session.id == admission.session)
            .ok_or_else(ServiceError::unauthorized)?;
        if !session.confirmations.issue(
            id.clone(),
            operation_id.to_owned(),
            variables.clone(),
            epoch,
            Instant::now(),
        ) {
            return Err(ServiceError::new(
                ErrorKind::RateLimited,
                "confirmation_limit",
                "Too many pending changes. Wait two minutes before preparing another change.",
            ));
        }
        Ok(json!({
            "confirmation_id": id, "operation_id": operation_id,
            "variables": variables, "expires_in_seconds": 120,
        }))
    }

    pub async fn execute_command(
        &self,
        admission: Admission,
        confirmation_id: &str,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        if confirmation_id.len() != 64 {
            return Err(ServiceError::invalid());
        }
        let ticket = {
            let mut state = self.lock()?;
            state
                .session
                .as_mut()
                .filter(|session| session.id == admission.session)
                .ok_or_else(ServiceError::unauthorized)?
                .confirmations
                .consume(confirmation_id, epoch, Instant::now())
                .ok_or(ServiceError::new(
                    ErrorKind::Invalid,
                    "confirmation_expired",
                    "Review the change again. Its confirmation expired, was already used, or belongs to an earlier account connection.",
                ))?
        };
        let data = client
            .execute_confirmed(&ticket.operation_id, &ticket.variables, ticket.epoch)
            .await
            .map_err(|error| {
                if matches!(
                    error.code(),
                    "command_outcome_unknown"
                        | "upstream_unavailable"
                        | "upstream_error"
                        | "upstream_schema"
                        | "response_too_large"
                ) {
                    ServiceError::new(
                        ErrorKind::Upstream,
                        "command_outcome_unknown",
                        "The change's outcome could not be confirmed. Check the vehicle name before preparing another change; it will not be retried automatically.",
                    )
                } else {
                    ServiceError::from_upstream(error)
                }
            })?;
        self.still_open(admission)?;
        Ok(json!({"mode": "live", "data": data}))
    }

    /// End the local session, clear native account state and attempt to remove
    /// any remembered sign-in.
    pub async fn end_session(&self, admission: Admission) -> Result<Value, ServiceError> {
        let client = {
            let mut state = self.lock()?;
            if !state
                .session
                .as_ref()
                .is_some_and(|session| session.id == admission.session)
            {
                return Err(ServiceError::unauthorized());
            }
            let session = state
                .session
                .take()
                .ok_or_else(ServiceError::unauthorized)?;
            let client = session.client.clone();
            drop(session); // revoke before awaiting remote or OS work
            client
        };
        let forgotten = if let Some(client) = client {
            client.logout().await;
            let vault = client.vault_status().await;
            !self.inner.remember || (vault.error.is_none() && !vault.stored)
        } else {
            true
        };
        Ok(json!({"state": "ended", "remembered_session_removed": forgotten}))
    }

    /// Close the local session and clear native memory while preserving an
    /// earlier remembered sign-in. The host then stops itself.
    pub fn close_session(&self, admission: Admission) -> Result<(), ServiceError> {
        let mut state = self.lock()?;
        if !state
            .session
            .as_ref()
            .is_some_and(|session| session.id == admission.session)
        {
            return Err(ServiceError::unauthorized());
        }
        state.session = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
```

</details>

- [x] **Step 5: Run the tests to verify they pass**

Run: `cargo test -p rivian-app`
Expected: `test result: ok. 14 passed; 0 failed` (3 confirmation tests and 11 service tests).

- [x] **Step 6: Format and lint**

Run: `cargo fmt --all -- --check && cargo clippy -p rivian-app --all-targets --locked -- -D warnings`
Expected: no output from `cargo fmt`; clippy ends with `Finished`. The only warning allowed is the existing manifest note about the unused workspace dependency `serde-wasm-bindgen`.

- [x] **Step 7: Commit**

```bash
git add Cargo.toml Cargo.lock crates/rivian-app
git commit -m "Add shared application service crate"
```

### Task 2: Desktop host delegates to the shared service

**Files:**
- Modify: `crates/rivian-host/Cargo.toml`, `crates/rivian-host/src/lib.rs` (replace whole file)
- Delete: `crates/rivian-host/src/confirmations.rs`
- Unchanged and used as the regression gate: `crates/rivian-host/tests/security.rs`, `crates/rivian-host/src/main.rs`
- Modify: `docs/ARCHITECTURE.md`, `docs/DEVELOPER-GUIDE.md`

**Interfaces:**
- Consumes: everything Task 1 produces. The host instantiates `AppService<HttpSecrets>`.
- Produces: the same public API as before: `AppState::{new, new_ephemeral, new_demo, with_lifetimes, origin, shutdown_receiver, expire_sessions}`, `app(state) -> Router`, `ApiError`. Every route path, method, status, error code and JSON body is unchanged.

Route to service mapping (each handler first rechecks the HTTP session with
`state.session_info(&headers, csrf)`, exactly where the old handler did):

| Route | Service call |
| --- | --- |
| `POST /api/bootstrap` | `open_session(HttpSecrets)` under the bootstrap lock, then `Opened::restore_remembered()` |
| `GET /api/session` | `authorize(check)` through `session_info` |
| `POST /api/logout` | `end_session` |
| `POST /api/application/quit` | `close_session`, then the shutdown signal |
| `GET /api/catalog`, `GET /api/vehicles`, `GET /api/account`, `GET /api/account/vault` | `catalog`, `vehicles`, `account`, `vault` |
| `POST /api/account/login`, `/otp`, `/otp/resend`, `/logout`, `/remember` | `login`, `verify_otp`, `resend_otp`, `disconnect`, `remember` |
| `POST /api/validate`, `/api/execute`, `/api/catalog/admit` | `validate`, `execute`, `admit_document` |
| `POST /api/commands/prepare`, `/api/commands/execute` | `prepare_command`, `execute_command` |
| `GET /api/telemetry`, `POST /api/telemetry/start`, `/stop` | `telemetry_snapshot`, `telemetry_start`, `telemetry_stop` |

- [x] **Step 1: Record the baseline**

Run: `mkdir -p ui/dist && test -f ui/dist/index.html || node scripts/build.mjs; cargo test -p rivian-host`
Expected: the `security` test binary reports `21 passed`, and the library reports `3 passed` (the confirmation tests that now also live in `rivian-app`).

- [x] **Step 2: Point the host at the shared crate**

In `crates/rivian-host/Cargo.toml`, replace the line `rivian-api = { path = "../rivian-api" }` with `rivian-app = { path = "../rivian-app" }` and delete the line `getrandom = "0.4"`. Then:

```bash
git rm crates/rivian-host/src/confirmations.rs
```

- [x] **Step 3: Replace the host library**

Replace `crates/rivian-host/src/lib.rs` with:

<details>
<summary><code>crates/rivian-host/src/lib.rs</code> (677 lines)</summary>

```rust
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
    Confirmation as ConfirmationRequest, Document as DocumentRequest, Empty as EmptyRequest,
    Login as LoginRequest, MAX_BODY_BYTES, Operation as OperationRequest, Otp as OtpRequest,
    Remember as RememberRequest, Telemetry as TelemetryRequest,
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

    fn session_info(&self, headers: &HeaderMap, require_csrf: bool) -> Result<Value, ApiError> {
        let (info, csrf) = self.inner.service.authorize(|http: &HttpSecrets| {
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
        Ok(json!({
            "mode": info.mode.as_str(),
            "csrf_token": csrf,
            "expires_in_seconds": info.expires_in_seconds,
        }))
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
        if let Err(error) = state.session_info(headers, unsafe_method) {
            return error.into_response();
        }
        // Capture account authority BEFORE body extraction or any queued async work.
        match state.inner.service.admit() {
            Ok(admission) => {
                request.extensions_mut().insert(admission);
            }
            Err(error) => return ApiError(error).into_response(),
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
```

</details>

- [x] **Step 4: Run the unchanged security tests**

Run: `git diff --stat -- crates/rivian-host/tests && cargo test -p rivian-host`
Expected: the `git diff` prints nothing (the tests are unmodified); the `security` test binary reports `21 passed; 0 failed`.

- [x] **Step 5: Run the whole desktop verification**

Run:

```bash
node scripts/setup.mjs
node scripts/verify.mjs
node ui/node_modules/playwright/cli.js install chromium
npm run test:browser --prefix ui
```

Expected: `Build and verification passed on this host.` and two `PASS:` lines from the browser smoke suites. Rust test totals: 72 (`rivian-api`), 14 (`rivian-app`), 38 (`rivian-core`), 21 (`rivian-host` security), 7 (`rivian-wasm`).

- [x] **Step 6: Update the architecture and developer documentation**

In `docs/ARCHITECTURE.md`, in the **Source boundaries** table, replace the `rivian-host` row and add a `rivian-app` row directly above it:

```markdown
| `rivian-app` | Transport-neutral application service shared by every host: launch-fixed mode, local-session lifetime, admission (local session plus native account epoch), operations, telemetry orchestration, one-use rename confirmations and sanitized errors |
| `rivian-host` | Desktop HTTP boundary only: IPv4 loopback, embedded assets, launcher, bootstrap, cookie, capability and CSRF checks; every route delegates to `rivian-app` |
```

In `docs/DEVELOPER-GUIDE.md`, in the **Project layout** table, replace the `crates/rivian-host` row with:

```markdown
| `crates/rivian-app` | Transport-neutral application service used by the desktop host (and the planned mobile host) |
| `crates/rivian-host` | Axum loopback boundary and embedded assets; delegates to `rivian-app` |
```

- [x] **Step 7: Commit**

```bash
git add -A crates/rivian-host docs/ARCHITECTURE.md docs/DEVELOPER-GUIDE.md Cargo.lock
git commit -m "Delegate desktop host routes to the shared application service"
```

---

## As built

Tasks 1 and 2 were implemented on 2027-01-01 with a fresh subagent per task, a
review after each task and a review of the whole phase. The code blocks above
are the plan as first written. The committed code differs from them as follows.

**Found by the Task 1 review (defects in the plan's code):**

- `AppService::telemetry_start` checks the local session again after the
  subscription credentials are fetched and before the stream starts. The desktop
  host did this; the plan's code had dropped it.
- `AppService::suspend_telemetry` also defeats a start that is still in flight.
  `Admission` records the session's suspension count. A start that was suspended
  after it was admitted fails with status 503, code `telemetry_suspended`, and
  leaves no stream running. The order lives in a private `guarded_start` that
  takes its three I/O steps as closures, so it is tested without a network.

**Found by the whole-phase review:**

- The shared request types keep the old host's names (`EmptyRequest`,
  `LoginRequest`, `OtpRequest`, `OperationRequest`, `RememberRequest`,
  `TelemetryRequest`, `DocumentRequest`, `ConfirmationRequest`), not the short
  names in the code blocks above. Axum's plain-text 422 answer to a body that is
  not an object names the type, so the names are part of the desktop boundary.
  With this, a differential probe of the old and new hosts (4,881
  request outcomes in sample and session-only live mode) shows no difference.
- A new host test file, `crates/rivian-host/tests/boundary_values.rs`
  (5 tests), pins the cookie, capability and CSRF value
  comparisons and that rejection text. `security.rs` is unmodified.
- The `rivian-app` tests also cover: an admission from a replaced session
  cannot end the new session; replacing a session revokes its native client;
  and four rows of the upstream error mapping that are reachable offline.
  The crate has 17 tests, not the 14 in Task 1, Step 5.
- Task 2 also records its verification in `docs/STATUS.md`.

**Fail-closed differences from the old host, none observable on desktop:**
`catalog` rechecks the session; an expired session is swept before credentials
are compared; `account`, `vault`, `telemetry_snapshot` and `admit_document` need
an admitted account epoch, which a live session always has; and a request whose
session ends between the session check and admission is refused.

**Verification:** recorded in [`docs/STATUS.md`](../../../STATUS.md) under
"Shared application service refactor". The test totals there replace the
totals in Task 2, Step 5.
