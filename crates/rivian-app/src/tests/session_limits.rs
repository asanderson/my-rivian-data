//! Which session an admission belongs to, and how long that session lasts.

use super::*;

#[tokio::test]
async fn authorized_admission_belongs_to_the_session_that_was_checked() {
    let service = AppService::<&'static str>::demo();
    service.open_session("first").unwrap();
    let (_, admission, host) = service.authorize(|host| Ok(*host)).unwrap();
    assert_eq!(host, "first");
    assert_eq!(admission, service.admit().unwrap());
    assert!(service.vehicles(admission).await.is_ok());

    // A refused check yields the refusal alone, never an admission.
    let refused: Result<(SessionInfo, Admission, ()), _> =
        service.authorize(|_| Err(ServiceError::forbidden()));
    assert_eq!(refused.unwrap_err().code(), "request_forbidden");

    // A new session replaces the one that was checked.
    service.open_session("second").unwrap();
    assert_eq!(
        service.vehicles(admission).await.unwrap_err().code(),
        "session_required"
    );
    let (_, admission, host) = service.authorize(|host| Ok(*host)).unwrap();
    assert_eq!(host, "second");
    assert!(service.vehicles(admission).await.is_ok());
}

#[test]
fn authorized_admission_carries_the_native_account_generation() {
    let service = AppService::<()>::live_session_only();
    service.open_session(()).unwrap();
    let (_, admission, ()) = service.authorize(|()| Ok(())).unwrap();
    let (client, _, epoch) = service.native(admission).unwrap();
    assert_eq!(client.authorization_epoch(), epoch);
    assert_eq!(admission, service.admit().unwrap());
}

/// The check and the admission are one step: while another thread keeps
/// replacing the session, the admission is always for the session whose host
/// data was checked. It cannot fail while both happen under one lock.
#[test]
fn a_session_replaced_during_authorization_never_lends_its_admission() {
    let service = AppService::<u64>::demo();
    service.open_session(1).unwrap();
    std::thread::scope(|scope| {
        let opener = scope.spawn(|| {
            // Each session carries its own number, which is also its identity.
            for number in 2..=50_000 {
                service.open_session(number).unwrap();
            }
        });
        while !opener.is_finished() {
            let (_, admission, checked) = service.authorize(|number| Ok(*number)).unwrap();
            assert_eq!(admission.session, checked);
        }
    });
}
