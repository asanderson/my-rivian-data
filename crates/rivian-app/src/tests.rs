use super::*;
use serde_json::json;

mod confirmation_limits;
mod native_results;
mod session_limits;
mod stream_starts;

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
    // Nor may it end the later session.
    assert_eq!(
        service.end_session(first).await.unwrap_err().code(),
        "session_required"
    );
    let current = service.admit().unwrap();
    assert!(service.vehicles(current).await.is_ok());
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
    let (info, _, matched) = service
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
        Duration::from_millis(500),
        Duration::from_secs(60),
    );
    service.open_session(()).unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    let refused = service
        .authorize(|_| Err::<(), _>(ServiceError::forbidden()))
        .unwrap_err();
    assert_eq!(refused.code(), "request_forbidden");
    tokio::time::sleep(Duration::from_millis(300)).await;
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
async fn stream_start_rechecks_the_session_and_never_survives_a_suspension() {
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};

    let service = AppService::<()>::live_session_only();
    // Without a local session there is nothing to suspend.
    service.suspend_telemetry().await;
    let admission = open(&service, ());
    let (started, stopped) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let counts = || (started.load(SeqCst), stopped.load(SeqCst));
    let start = |()| async {
        started.fetch_add(1, SeqCst);
        Ok::<(), ServiceError>(())
    };
    let stop = || async {
        stopped.fetch_add(1, SeqCst);
    };
    let ready = || async { Ok::<(), ServiceError>(()) };

    // Undisturbed: the stream starts and is left running.
    service
        .guarded_start(admission, ready(), start, stop)
        .await
        .unwrap();
    assert_eq!(counts(), (1, 0));

    // The host suspends the interface while credentials are being fetched:
    // no stream is started.
    let suspended_fetch = async {
        service.suspend_telemetry().await;
        Ok::<(), ServiceError>(())
    };
    let refused = service
        .guarded_start(admission, suspended_fetch, start, stop)
        .await
        .unwrap_err();
    assert_eq!(
        (refused.status(), refused.code()),
        (503, "telemetry_suspended")
    );
    assert_eq!(counts(), (1, 0));

    // The host suspends while the stream is starting: the stream is stopped.
    let admission = service.admit().unwrap();
    let suspended_start = |()| async {
        started.fetch_add(1, SeqCst);
        service.suspend_telemetry().await;
        Ok::<(), ServiceError>(())
    };
    let refused = service
        .guarded_start(admission, ready(), suspended_start, stop)
        .await
        .unwrap_err();
    assert_eq!(refused.code(), "telemetry_suspended");
    assert_eq!(counts(), (2, 1));

    // A request admitted after the suspension starts normally.
    let admission = service.admit().unwrap();
    service
        .guarded_start(admission, ready(), start, stop)
        .await
        .unwrap();
    assert_eq!(counts(), (3, 1));

    // The host suspends after the request was admitted but before its start
    // runs: the count recorded at admission still catches it.
    let admission = service.admit().unwrap();
    service.suspend_telemetry().await;
    let refused = service
        .guarded_start(admission, ready(), start, stop)
        .await
        .unwrap_err();
    assert_eq!(refused.code(), "telemetry_suspended");
    assert_eq!(counts(), (3, 1));

    // The stream fails to start: the failure is returned and nothing is stopped.
    let admission = service.admit().unwrap();
    let failing_start = |()| async {
        started.fetch_add(1, SeqCst);
        Err::<(), _>(ServiceError::internal())
    };
    let failed = service
        .guarded_start(admission, ready(), failing_start, stop)
        .await
        .unwrap_err();
    assert_eq!(failed.code(), "internal_error");
    assert_eq!(counts(), (4, 1));

    // Credentials are refused: nothing starts.
    let refused_fetch = async { Err::<(), _>(ServiceError::account_changed()) };
    let failed = service
        .guarded_start(admission, refused_fetch, start, stop)
        .await
        .unwrap_err();
    assert_eq!(failed.code(), "account_auth_required");
    assert_eq!(counts(), (4, 1));

    // The local session ends while credentials are being fetched: nothing starts.
    let ending_fetch = async { service.close_session(admission) };
    let ended = service
        .guarded_start(admission, ending_fetch, start, stop)
        .await
        .unwrap_err();
    assert_eq!(ended.code(), "session_required");
    assert_eq!(counts(), (4, 1));

    // The local session expires while credentials are being fetched, before
    // any sweep has removed it: nothing starts.
    let expiring = AppService::<()>::with_lifetimes(
        Mode::Live,
        false,
        Duration::from_millis(40),
        Duration::from_secs(60),
    );
    let admission = open(&expiring, ());
    let slow_fetch = async {
        tokio::time::sleep(Duration::from_millis(60)).await;
        Ok::<(), ServiceError>(())
    };
    let expired = expiring
        .guarded_start(admission, slow_fetch, start, stop)
        .await
        .unwrap_err();
    assert_eq!(expired.code(), "session_required");
    assert_eq!(counts(), (4, 1));

    // The local session expires while the stream is starting: the caller is
    // not told the start succeeded.
    let expiring = AppService::<()>::with_lifetimes(
        Mode::Live,
        false,
        Duration::from_millis(150),
        Duration::from_secs(60),
    );
    let admission = open(&expiring, ());
    let slow_start = |()| async {
        started.fetch_add(1, SeqCst);
        tokio::time::sleep(Duration::from_millis(200)).await;
        Ok::<(), ServiceError>(())
    };
    let expired = expiring
        .guarded_start(admission, ready(), slow_start, stop)
        .await
        .unwrap_err();
    assert_eq!(expired.code(), "session_required");
    assert_eq!(counts(), (5, 1));
}

#[tokio::test]
async fn native_failures_keep_their_status_and_code() {
    // Session-only: no credential store, and none of these calls sends a request.
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let error = service.verify_otp(admission, "123456").await.unwrap_err();
    assert_eq!((error.status(), error.code()), (400, "mfa_expired"));
    let error = service.verify_otp(admission, "123456").await.unwrap_err();
    assert_eq!((error.status(), error.code()), (429, "rate_limited"));
    let error = service.remember(admission, true).await.unwrap_err();
    assert_eq!((error.status(), error.code()), (503, "vault_unavailable"));
    let error = service.remember(admission, false).await.unwrap_err();
    assert_eq!((error.status(), error.code()), (502, "vault_delete_failed"));
}

#[test]
fn a_private_directory_selects_the_sealed_client() {
    let directory = std::path::PathBuf::from("private");
    let sealed = AppService::<()>::live_in(directory.clone());
    assert_eq!(sealed.mode(), Mode::Live);
    assert!(sealed.inner.remember);
    assert_eq!(sealed.native_client(), NativeClient::Sealed(&directory));
    let plain = AppService::<()>::live();
    assert!(plain.inner.remember);
    assert_eq!(plain.native_client(), NativeClient::Remembering);
    assert_eq!(
        AppService::<()>::live_session_only().native_client(),
        NativeClient::MemoryOnly
    );
}

#[tokio::test]
async fn closing_or_expiring_a_session_revokes_its_native_client() {
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let (client, _, epoch) = service.native(admission).unwrap();
    assert_eq!(client.authorization_epoch(), epoch);
    service.close_session(admission).unwrap();
    assert_ne!(client.authorization_epoch(), epoch);

    let expiring = AppService::<()>::with_lifetimes(
        Mode::Live,
        false,
        Duration::from_millis(150),
        Duration::from_secs(60),
    );
    let admission = open(&expiring, ());
    let (client, _, epoch) = expiring.native(admission).unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;
    expiring.expire_sessions();
    assert_ne!(client.authorization_epoch(), epoch);

    // A replaced session is revoked as well.
    let admission = open(&service, ());
    let (client, _, epoch) = service.native(admission).unwrap();
    assert_eq!(client.authorization_epoch(), epoch);
    open(&service, ());
    assert_ne!(client.authorization_epoch(), epoch);
}

#[test]
fn sample_mode_never_enables_remembered_sign_in() {
    let service =
        AppService::<()>::with_lifetimes(Mode::Demo, true, SESSION_IDLE, SESSION_LIFETIME);
    assert!(!service.inner.remember);
    assert!(service.open_session(()).unwrap().restore.is_none());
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
    let login: requests::LoginRequest =
        requests::parse(json!({"email": "a@b.c", "password": "x"})).unwrap();
    assert!(!login.remember);
    assert!(requests::parse::<requests::EmptyRequest>(json!({})).is_ok());
    for refused in [
        requests::parse::<requests::EmptyRequest>(json!({"extra": 1})).err(),
        requests::parse::<requests::TelemetryRequest>(json!({"vehicle_id": 7})).err(),
        requests::parse::<requests::OperationRequest>(
            json!({"operation_id": "a", "variables": "v".repeat(requests::MAX_BODY_BYTES)}),
        )
        .err(),
    ] {
        let refused = refused.unwrap();
        assert_eq!((refused.status(), refused.code()), (400, "invalid_request"));
    }
}
