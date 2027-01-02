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
    const REPLACEMENTS_SEEN: usize = 2_000;
    /// Ends the other thread however this one finishes.
    struct Done<'a>(&'a AtomicBool);
    impl Drop for Done<'_> {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    let service = AppService::<u64>::demo();
    service.open_session(1).unwrap();
    let done = AtomicBool::new(false);
    let mut replacements = 0;
    std::thread::scope(|scope| {
        let opener = scope.spawn(|| {
            // Each session carries its own number, which is also its identity.
            let mut number = 1;
            while !done.load(Ordering::SeqCst) {
                number += 1;
                service.open_session(number).unwrap();
            }
        });
        let _done = Done(&done);
        let mut last = 1;
        // The opener runs until enough replacements were seen from here.
        while replacements < REPLACEMENTS_SEEN && !opener.is_finished() {
            let (_, admission, checked) = service.authorize(|number| Ok(*number)).unwrap();
            assert_eq!(admission.session, checked);
            replacements += usize::from(checked != last);
            last = checked;
        }
    });
    assert_eq!(replacements, REPLACEMENTS_SEEN);
}

const HOUR: Duration = Duration::from_secs(3600);

#[test]
fn the_stricter_clock_decides_how_much_time_has_passed() {
    let short = Duration::from_secs(1);
    // The device slept: only the wall clock kept running.
    assert_eq!(elapsed(short, Some(2 * HOUR)), 2 * HOUR);
    // The wall clock was set back, but less far than the time that has passed.
    assert_eq!(elapsed(2 * HOUR, Some(short)), 2 * HOUR);
    // It reads earlier than the recorded moment, or the limit is not in use.
    assert_eq!(elapsed(short, None), short);
}

/// Pretend that the wall clock, and only the wall clock, has run on since the
/// session was opened and last used. The real system clock is never changed.
fn wall_clock_runs_on(service: &AppService<()>, since_opened: Duration, since_used: Duration) {
    let mut state = service.lock().unwrap();
    let session = state.session.as_mut().unwrap();
    session.created_at.wall -= since_opened;
    session.last_used.wall -= since_used;
}

fn wall_clock_moves_back(service: &AppService<()>, by: Duration) {
    let mut state = service.lock().unwrap();
    let session = state.session.as_mut().unwrap();
    session.created_at.wall += by;
    session.last_used.wall += by;
}

#[test]
fn wall_time_past_the_idle_limit_ends_the_session_at_every_check() {
    let asleep = || {
        let service = AppService::<()>::demo().with_wall_clock_limits();
        let admission = open(&service, ());
        wall_clock_runs_on(&service, SESSION_IDLE, SESSION_IDLE);
        (service, admission)
    };
    let (service, _) = asleep();
    assert_eq!(
        service.authorize(|()| Ok(())).unwrap_err().code(),
        "session_required"
    );
    let (service, admission) = asleep();
    assert_eq!(
        service.catalog(admission).unwrap_err().code(),
        "session_required"
    );
    let (service, _) = asleep();
    service.expire_sessions();
    assert_eq!(service.admit().unwrap_err().code(), "session_required");

    // Just under the limit the session goes on, and its use is recorded on both clocks.
    let service = AppService::<()>::demo().with_wall_clock_limits();
    let admission = open(&service, ());
    for _ in 0..3 {
        let nearly = SESSION_IDLE - Duration::from_secs(60);
        wall_clock_runs_on(&service, nearly, nearly);
        assert!(service.catalog(admission).is_ok());
        wall_clock_runs_on(&service, nearly, nearly);
        assert!(service.authorize(|()| Ok(())).is_ok());
    }
}

#[test]
fn wall_time_past_the_lifetime_limit_ends_a_session_in_use() {
    let service = AppService::<()>::demo().with_wall_clock_limits();
    let admission = open(&service, ());
    wall_clock_runs_on(&service, 7 * HOUR, Duration::ZERO);
    let (info, _, ()) = service.authorize(|()| Ok(())).unwrap();
    // Eight hours less the seven that only the wall clock has seen.
    assert!(
        (3590..=3600).contains(&info.expires_in_seconds),
        "{}",
        info.expires_in_seconds
    );
    wall_clock_runs_on(&service, HOUR, Duration::ZERO);
    assert_eq!(
        service.catalog(admission).unwrap_err().code(),
        "session_required"
    );
}

#[tokio::test]
async fn a_wall_clock_moved_backwards_leaves_the_monotonic_limits() {
    let service = AppService::<()>::demo().with_wall_clock_limits();
    let admission = open(&service, ());
    wall_clock_moves_back(&service, 24 * HOUR);
    let (info, _, ()) = service.authorize(|()| Ok(())).unwrap();
    assert!(
        (SESSION_LIFETIME.as_secs() - 10..=SESSION_LIFETIME.as_secs())
            .contains(&info.expires_in_seconds)
    );
    assert!(service.catalog(admission).is_ok());

    let service = AppService::<()>::with_lifetimes(
        Mode::Demo,
        false,
        Duration::from_millis(200),
        Duration::from_secs(60),
    )
    .with_wall_clock_limits();
    let admission = open(&service, ());
    wall_clock_moves_back(&service, 24 * HOUR);
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(
        service.catalog(admission).unwrap_err().code(),
        "session_required"
    );
}

#[test]
fn wall_time_is_ignored_unless_the_host_asks_for_it() {
    for service in [
        AppService::<()>::demo(),
        AppService::with_lifetimes(Mode::Demo, false, SESSION_IDLE, SESSION_LIFETIME),
        AppService::live_session_only(),
        // Constructing it does not open the credential store; no session is opened below.
        AppService::live(),
    ] {
        assert!(!service.inner.wall_clock_limits.load(Ordering::SeqCst));
    }
    let service = AppService::<()>::demo();
    let admission = open(&service, ());
    wall_clock_runs_on(&service, 100 * HOUR, 100 * HOUR);
    let (info, _, ()) = service.authorize(|()| Ok(())).unwrap();
    assert!(info.expires_in_seconds >= SESSION_LIFETIME.as_secs() - 10);
    wall_clock_runs_on(&service, 100 * HOUR, 100 * HOUR);
    service.expire_sessions();
    assert!(service.catalog(admission).is_ok());
}

/// Ending is what the owner asked for, and it only removes state. So an
/// expired session that has not been swept can still be ended or closed by
/// its own admission.
#[tokio::test]
async fn an_expired_session_can_still_be_ended_by_its_own_admission() {
    let expired = || async {
        let service = AppService::<()>::with_lifetimes(
            Mode::Demo,
            false,
            Duration::from_millis(200),
            Duration::from_secs(60),
        );
        let admission = open(&service, ());
        tokio::time::sleep(Duration::from_millis(400)).await;
        {
            let state = service.lock().unwrap();
            let session = state.session.as_ref().unwrap();
            assert!(service.expired(session, Moment::now()));
        }
        (service, admission)
    };
    let (service, admission) = expired().await;
    assert_eq!(
        service.end_session(admission).await.unwrap(),
        json!({"state": "ended", "remembered_session_removed": true})
    );
    assert_eq!(service.admit().unwrap_err().code(), "session_required");

    let (service, admission) = expired().await;
    service.close_session(admission).unwrap();
    assert_eq!(service.admit().unwrap_err().code(), "session_required");

    // An admission from a replaced session stays refused, expired or not.
    let (service, replaced) = expired().await;
    let current = open(&service, ());
    assert_eq!(
        service.end_session(replaced).await.unwrap_err().code(),
        "session_required"
    );
    assert_eq!(
        service.close_session(replaced).unwrap_err().code(),
        "session_required"
    );
    assert!(service.catalog(current).is_ok());
}
