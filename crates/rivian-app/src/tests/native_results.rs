//! What happens to a result between native I/O and the caller. Tests cannot
//! sign in, so stand-in futures take the place of the native calls.

use super::*;
use rivian_api::ApiError;
use std::future::ready;

/// A real upstream failure. Signed out, the native client refuses the
/// verification code by itself and sends nothing.
async fn upstream_failure() -> ApiError {
    let client = LiveClient::memory_only().unwrap();
    client
        .verify_otp_at_epoch("123456", client.authorization_epoch())
        .await
        .unwrap_err()
}

#[tokio::test]
async fn a_native_result_is_released_while_its_session_is_open() {
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let value = service.release(admission, ready(Ok("reading"))).await;
    assert_eq!(value.unwrap(), "reading");

    let error = service
        .release(admission, async { Err::<(), _>(upstream_failure().await) })
        .await
        .unwrap_err();
    assert_eq!((error.status(), error.code()), (400, "mfa_expired"));
}

#[tokio::test]
async fn a_native_result_is_withheld_once_its_session_is_gone() {
    // The session ends while the work is in flight.
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let error = service
        .release(admission, async {
            service.close_session(admission).unwrap();
            Ok("reading")
        })
        .await
        .unwrap_err();
    assert_eq!((error.status(), error.code()), (401, "session_required"));

    // Another session replaces it.
    let admission = open(&service, ());
    let error = service
        .release(admission, async {
            service.open_session(()).unwrap();
            Ok("reading")
        })
        .await
        .unwrap_err();
    assert_eq!((error.status(), error.code()), (401, "session_required"));
    // The newer session is untouched and still gets its own results.
    let current = service.admit().unwrap();
    assert!(service.release(current, ready(Ok(()))).await.is_ok());

    // It expires, and nothing has swept it yet.
    let service = AppService::<()>::with_lifetimes(
        Mode::Live,
        false,
        Duration::from_millis(200),
        Duration::from_secs(60),
    );
    let admission = open(&service, ());
    let error = service
        .release(admission, async {
            tokio::time::sleep(Duration::from_millis(400)).await;
            Ok("reading")
        })
        .await
        .unwrap_err();
    assert_eq!((error.status(), error.code()), (401, "session_required"));
}

/// The upstream failure comes first: it is returned even if the session ended
/// meanwhile. It carries a fixed code and message and no account data.
#[tokio::test]
async fn an_upstream_failure_takes_precedence_over_an_ended_session() {
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    let error = service
        .release(admission, async {
            service.close_session(admission).unwrap();
            Err::<(), _>(upstream_failure().await)
        })
        .await
        .unwrap_err();
    assert_eq!((error.status(), error.code()), (400, "mfa_expired"));
}
