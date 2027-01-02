//! How long a prepared change stays approved on a device that can sleep.

use super::*;

const ID: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

/// Issue a ticket as `prepare_command` does. It cannot be called here,
/// because it needs an owned vehicle and tests cannot sign in.
fn approve(service: &AppService<()>, admission: Admission, id: &str) -> bool {
    let mut state = service.lock().unwrap();
    let session = state.session.as_mut().unwrap();
    let now = Moment::now();
    service.current_confirmations(session, now).issue(
        id.to_owned(),
        "rename-vehicle".to_owned(),
        json!({"vehicle_id": "vehicle-1", "name": "Adventure truck"}),
        admission.epoch.unwrap(),
        now.monotonic,
    )
}

/// Move the wall time recorded for every ticket. The session's own times and
/// the system clock stay as they are.
fn shift_recorded_wall(service: &AppService<()>, shift: impl Fn(&mut SystemTime)) {
    let mut state = service.lock().unwrap();
    let session = state.session.as_mut().unwrap();
    for issued in session.confirmations.issued_mut() {
        shift(&mut issued.wall);
    }
}

/// An accepted ticket reaches the native client, which is signed out and so
/// refuses by itself and sends nothing.
async fn outcome(service: &AppService<()>, admission: Admission) -> (u16, &'static str) {
    let error = service.execute_command(admission, ID).await.unwrap_err();
    (error.status(), error.code())
}
const ACCEPTED: (u16, &str) = (401, "account_auth_required");
const EXPIRED: (u16, &str) = (400, "confirmation_expired");

#[tokio::test]
async fn wall_time_past_two_minutes_ends_a_confirmation() {
    let service = AppService::<()>::live_session_only().with_wall_clock_limits();
    let admission = open(&service, ());
    assert!(approve(&service, admission, ID));
    shift_recorded_wall(&service, |wall| *wall -= Duration::from_secs(120));
    assert_eq!(outcome(&service, admission).await, EXPIRED);

    // Short of two minutes it still runs, once.
    assert!(approve(&service, admission, ID));
    shift_recorded_wall(&service, |wall| *wall -= Duration::from_secs(60));
    assert_eq!(outcome(&service, admission).await, ACCEPTED);
    assert_eq!(outcome(&service, admission).await, EXPIRED);
}

#[tokio::test]
async fn a_wall_clock_moved_backwards_does_not_end_a_confirmation() {
    let service = AppService::<()>::live_session_only().with_wall_clock_limits();
    let admission = open(&service, ());
    assert!(approve(&service, admission, ID));
    shift_recorded_wall(&service, |wall| *wall += Duration::from_secs(24 * 3600));
    assert_eq!(outcome(&service, admission).await, ACCEPTED);
}

#[tokio::test]
async fn confirmations_ignore_wall_time_unless_the_host_asks_for_it() {
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    assert!(approve(&service, admission, ID));
    shift_recorded_wall(&service, |wall| *wall -= Duration::from_secs(24 * 3600));
    assert_eq!(outcome(&service, admission).await, ACCEPTED);
}

#[test]
fn confirmations_ended_by_the_wall_clock_make_room_for_new_ones() {
    let service = AppService::<()>::live_session_only().with_wall_clock_limits();
    let admission = open(&service, ());
    for n in 0..8 {
        assert!(approve(&service, admission, &n.to_string()));
    }
    assert!(!approve(&service, admission, ID));
    shift_recorded_wall(&service, |wall| *wall -= Duration::from_secs(120));
    assert!(approve(&service, admission, ID));
}
