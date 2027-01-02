//! The fixed in-process command set. Each command maps to one desktop route and
//! delegates to the shared application service; no command takes a URL, a
//! document to forward, a file path or a token.

use crate::Service;
use rivian_app::requests::{self, parse};
use rivian_app::{Admission, ServiceError};
use serde_json::{Value, json};
use tauri::{AppHandle, Runtime, State};

/// Serializes session opening so two interface starts cannot replace each other.
#[derive(Default)]
pub struct Opening(tokio::sync::Mutex<()>);

/// Check expiry, record use and capture account authority under one lock,
/// before any work, as the desktop boundary does before it reads a request body.
fn admit(service: &Service) -> Result<Admission, ServiceError> {
    let (_, admission, ()) = service.authorize(|_| Ok(()))?;
    Ok(admission)
}

/// Build facts and the third-party notice summary. Needs no session.
#[tauri::command]
pub fn about() -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "source_revision": option_env!("RIVIAN_SOURCE_REVISION").unwrap_or("unknown"),
        "license": "GPL-3.0-only",
        "notices": include_str!("../../docs/ANDROID-THIRD-PARTY-NOTICES.md"),
    })
}

/// Recover the open local session after an interface reload, or open a new one.
#[tauri::command]
pub async fn local_session(
    service: State<'_, Service>,
    opening: State<'_, Opening>,
) -> Result<Value, ServiceError> {
    let _serialized = opening.0.lock().await;
    let info = match service.authorize(|_| Ok(())) {
        Ok((info, _, ())) => info,
        Err(_) => {
            let opened = service.open_session(())?;
            let info = opened.info;
            opened.restore_remembered().await;
            info
        }
    };
    Ok(json!({"mode": info.mode.as_str(), "expires_in_seconds": info.expires_in_seconds}))
}

#[tauri::command]
pub async fn end_session(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.end_session(admission).await
}

/// Clear native memory, keep an earlier remembered sign-in, then leave the app.
#[tauri::command]
pub async fn close_app<R: Runtime>(
    app: AppHandle<R>,
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.close_session(admission)?;
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        app.state::<crate::shell::Shell<R>>()
            .close_app()
            .map_err(|_| ServiceError::internal())?;
    }
    let _ = &app;
    Ok(json!({"state": "stopping"}))
}

#[tauri::command]
pub async fn catalog(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.catalog(admit(&service)?)
}

#[tauri::command]
pub async fn vehicles(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.vehicles(admit(&service)?).await
}

#[tauri::command]
pub async fn account(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.account(admit(&service)?).await
}

#[tauri::command]
pub async fn account_vault(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.vault(admit(&service)?).await
}

#[tauri::command]
pub async fn account_remember(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::RememberRequest = parse(body)?;
    service.remember(admission, body.remember).await
}

#[tauri::command]
pub async fn account_login(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::LoginRequest = parse(body)?;
    service
        .login(admission, &body.email, &body.password, body.remember)
        .await
}

#[tauri::command]
pub async fn account_otp(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OtpRequest = parse(body)?;
    service.verify_otp(admission, &body.code).await
}

#[tauri::command]
pub async fn account_resend(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.resend_otp(admission).await
}

#[tauri::command]
pub async fn account_logout(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.disconnect(admission).await
}

#[tauri::command]
pub async fn validate(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service.validate(admission, &body.operation_id, &body.variables)
}

#[tauri::command]
pub async fn execute(service: State<'_, Service>, body: Value) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service
        .execute(admission, &body.operation_id, &body.variables)
        .await
}

#[tauri::command]
pub async fn admit_document(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::DocumentRequest = parse(body)?;
    service.admit_document(
        admission,
        &body.endpoint,
        &body.operation_name,
        &body.document,
        &body.variables,
    )
}

#[tauri::command]
pub async fn prepare_command(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::OperationRequest = parse(body)?;
    service
        .prepare_command(admission, &body.operation_id, &body.variables)
        .await
}

#[tauri::command]
pub async fn execute_command(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::ConfirmationRequest = parse(body)?;
    service
        .execute_command(admission, &body.confirmation_id)
        .await
}

#[tauri::command]
pub async fn telemetry_snapshot(service: State<'_, Service>) -> Result<Value, ServiceError> {
    service.telemetry_snapshot(admit(&service)?).await
}

#[tauri::command]
pub async fn telemetry_start(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    let body: requests::TelemetryRequest = parse(body)?;
    service.telemetry_start(admission, &body.vehicle_id).await
}

#[tauri::command]
pub async fn telemetry_stop(
    service: State<'_, Service>,
    body: Value,
) -> Result<Value, ServiceError> {
    let admission = admit(&service)?;
    parse::<requests::EmptyRequest>(body)?;
    service.telemetry_stop(admission).await
}
