//! Suspension as a state of the service, and stream starts that take turns.
//! Tests cannot sign in, so the stream is a stand-in shared by every start.

use super::*;
use std::future::ready;
use tokio::sync::oneshot;

/// One fake native stream. Like the real one, `stop` stops whatever runs.
#[derive(Default)]
struct FakeStream {
    current: Mutex<Option<&'static str>>,
    log: Mutex<Vec<String>>,
}

impl FakeStream {
    fn note(&self, entry: String) {
        self.log.lock().unwrap().push(entry);
    }
    fn log(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }
    fn current(&self) -> Option<&'static str> {
        *self.current.lock().unwrap()
    }
    fn fetch(&self, name: &str) -> Result<(), ServiceError> {
        self.note(format!("fetch {name}"));
        Ok(())
    }
    fn start(&self, name: &'static str) -> Result<(), ServiceError> {
        self.note(format!("start {name}"));
        *self.current.lock().unwrap() = Some(name);
        Ok(())
    }
    fn stop(&self, by: &str) {
        self.note(format!("stop by {by}"));
        *self.current.lock().unwrap() = None;
    }
}

/// An undisturbed start of the fake stream through the path `telemetry_start` uses.
async fn start(
    service: &AppService<()>,
    admission: Admission,
    stream: &FakeStream,
    name: &'static str,
) -> Result<(), ServiceError> {
    service
        .start_in_turn(
            admission,
            async { stream.fetch(name) },
            |()| async { stream.start(name) },
            || async { stream.stop(name) },
            || ready(()),
        )
        .await
}

fn assert_suspended(result: Result<impl std::fmt::Debug, ServiceError>) {
    let error = result.unwrap_err();
    assert_eq!((error.status(), error.code()), (503, "telemetry_suspended"));
}

#[tokio::test]
async fn a_suspended_service_refuses_every_start_until_it_is_resumed() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    open(&service, ());
    service.suspend_telemetry().await;

    // Admitted after the suspension, and still refused before any native work.
    let admission = service.admit().unwrap();
    assert_suspended(start(&service, admission, &stream, "hidden").await);
    assert!(stream.log().is_empty());
    assert_suspended(service.telemetry_start(admission, "vehicle-1").await);

    // The owner can still stop and read the stream.
    assert_eq!(
        service.telemetry_stop(admission).await.unwrap()["state"],
        "stopped"
    );
    assert_eq!(
        service.telemetry_snapshot(admission).await.unwrap()["state"],
        "stopped"
    );

    // Resuming starts nothing by itself.
    service.resume_telemetry().await;
    assert!(stream.log().is_empty());
    let admission = service.admit().unwrap();
    start(&service, admission, &stream, "shown").await.unwrap();
    assert_eq!(stream.log(), ["fetch shown", "start shown"]);
    // The real path reaches the native client again. Signed out, it sends nothing.
    assert_eq!(
        service
            .telemetry_start(admission, "vehicle-1")
            .await
            .unwrap_err()
            .code(),
        "account_auth_required"
    );
}

#[tokio::test]
async fn suspension_outlives_the_local_session_it_arrived_in() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    // No session is open when the interface is hidden.
    service.suspend_telemetry().await;
    let first = open(&service, ());
    assert_suspended(start(&service, first, &stream, "first").await);
    // Nor does replacing the session resume the service.
    let second = open(&service, ());
    assert_suspended(start(&service, second, &stream, "second").await);
    assert!(stream.log().is_empty());

    service.resume_telemetry().await;
    let third = open(&service, ());
    start(&service, third, &stream, "third").await.unwrap();
    assert_eq!(stream.current(), Some("third"));
}

#[tokio::test]
async fn a_resume_does_not_rescue_a_start_that_was_suspended_in_flight() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    let admission = open(&service, ());
    let hide_and_show = || async {
        service.suspend_telemetry().await;
        service.resume_telemetry().await;
    };

    let during_fetch = service.start_in_turn(
        admission,
        async {
            hide_and_show().await;
            stream.fetch("a")
        },
        |()| async { stream.start("a") },
        || async { stream.stop("a") },
        || ready(()),
    );
    assert_suspended(during_fetch.await);
    assert_eq!(stream.log(), ["fetch a"]);

    let admission = service.admit().unwrap();
    let during_start = service.start_in_turn(
        admission,
        ready(stream.fetch("b")),
        |()| async {
            hide_and_show().await;
            stream.start("b")
        },
        || async { stream.stop("b") },
        || ready(()),
    );
    assert_suspended(during_start.await);
    assert_eq!(stream.log()[1..], ["fetch b", "start b", "stop by b"]);
    assert_eq!(stream.current(), None);
}

#[tokio::test]
async fn an_older_starts_cleanup_never_stops_a_newer_requests_stream() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    let older = open(&service, ());
    let (resumed, newer_may_begin) = oneshot::channel();

    let older = service.start_in_turn(
        older,
        async { stream.fetch("older") },
        |()| async {
            let started = stream.start("older");
            // Neither of these may wait for the start that is in flight.
            service.telemetry_stop(older).await.unwrap();
            service.suspend_telemetry().await;
            service.resume_telemetry().await;
            resumed.send(()).unwrap();
            // Let the newer request run as far as it can before this one
            // notices the suspension and cleans up.
            for _ in 0..50 {
                tokio::task::yield_now().await;
            }
            started
        },
        || async { stream.stop("older") },
        || ready(()),
    );
    let newer = async {
        newer_may_begin.await.unwrap();
        let admission = service.admit().unwrap();
        start(&service, admission, &stream, "newer").await
    };
    let (older, newer) = tokio::time::timeout(Duration::from_secs(10), async {
        tokio::join!(older, newer)
    })
    .await
    .unwrap();

    assert_suspended(older);
    newer.unwrap();
    assert_eq!(stream.current(), Some("newer"));
    assert_eq!(
        stream.log(),
        [
            "fetch older",
            "start older",
            "stop by older",
            "fetch newer",
            "start newer"
        ]
    );
}

#[tokio::test]
async fn a_start_waiting_for_its_turn_sees_a_suspension_before_it_fetches() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    let admission = open(&service, ());
    let turn = service.inner.starts.lock().await;
    let mut waiting = std::pin::pin!(start(&service, admission, &stream, "waiting"));
    tokio::select! {
        biased;
        _ = &mut waiting => panic!("The start did not wait for its turn"),
        () = ready(()) => {}
    }
    service.suspend_telemetry().await;
    drop(turn);
    assert_suspended(waiting.await);
    assert!(stream.log().is_empty());
}

#[tokio::test]
async fn a_start_whose_authority_lapsed_while_it_waited_fetches_nothing() {
    enum Lapse {
        HideAndShow,
        Close,
        CloseWhileHidden,
        Replace,
        Expire,
    }
    for (lapse, code) in [
        (Lapse::HideAndShow, "telemetry_suspended"),
        (Lapse::Close, "session_required"),
        // An ended session comes before a hidden interface, as everywhere else.
        (Lapse::CloseWhileHidden, "session_required"),
        (Lapse::Replace, "session_required"),
        (Lapse::Expire, "session_required"),
    ] {
        let service = AppService::<()>::live_session_only().with_wall_clock_limits();
        let stream = FakeStream::default();
        let admission = open(&service, ());
        let (finish, finishing) = oneshot::channel();
        let ahead = service.start_in_turn(
            admission,
            async { stream.fetch("ahead") },
            |()| async {
                finishing.await.unwrap();
                stream.start("ahead")
            },
            || async { stream.stop("ahead") },
            // Runs after this request's last check, while it still holds the turn.
            || async {
                if matches!(lapse, Lapse::Expire) {
                    let mut state = service.lock().unwrap();
                    state.session.as_mut().unwrap().last_used.wall -= SESSION_IDLE;
                }
            },
        );
        let mut ahead = std::pin::pin!(ahead);
        let mut waiting = std::pin::pin!(start(&service, admission, &stream, "waiting"));
        tokio::select! {
            biased;
            _ = &mut ahead => panic!("The first start is still held"),
            _ = &mut waiting => panic!("The start did not wait for its turn"),
            () = ready(()) => {}
        }
        match lapse {
            Lapse::HideAndShow => {
                service.suspend_telemetry().await;
                service.resume_telemetry().await;
            }
            Lapse::Close => service.close_session(admission).unwrap(),
            Lapse::CloseWhileHidden => {
                service.suspend_telemetry().await;
                service.close_session(admission).unwrap();
            }
            Lapse::Replace => {
                open(&service, ());
            }
            // Expired later, by the request ahead, so that the session is still
            // there when the waiting request gets its turn.
            Lapse::Expire => {}
        }
        finish.send(()).unwrap();
        let (_, waited) = tokio::join!(ahead, waiting);
        assert_eq!(waited.unwrap_err().code(), code);
        assert!(!stream.log().iter().any(|entry| entry.ends_with("waiting")));
    }
}

#[tokio::test]
async fn a_start_describes_its_own_stream_not_the_next_one() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    let admission = open(&service, ());
    let first = service.start_in_turn(
        admission,
        async { stream.fetch("first") },
        |()| async { stream.start("first") },
        || async { stream.stop("first") },
        || async {
            // Let the next start run as far as it can before the read.
            for _ in 0..50 {
                tokio::task::yield_now().await;
            }
            stream.current()
        },
    );
    let (first, next) = tokio::join!(first, start(&service, admission, &stream, "next"));
    assert_eq!(first.unwrap(), Some("first"));
    next.unwrap();
    assert_eq!(stream.current(), Some("next"));
}

/// The suspension's own stop must not reach a stream started after the resume.
#[tokio::test]
async fn a_resume_waits_for_the_suspensions_stop_to_finish() {
    let service = AppService::<()>::live_session_only();
    let stream = FakeStream::default();
    open(&service, ());
    let (release, stopping) = oneshot::channel::<()>();
    let mut suspending = std::pin::pin!(service.suspend_with(|_| async {
        stopping.await.unwrap();
        stream.stop("suspension");
    }));
    let mut resuming = std::pin::pin!(service.resume_telemetry());
    tokio::select! {
        biased;
        () = &mut suspending => panic!("The stop is still held"),
        () = &mut resuming => panic!("Resumed before the suspension's stop finished"),
        () = ready(()) => {}
    }
    let admission = service.admit().unwrap();
    assert_suspended(start(&service, admission, &stream, "early").await);
    release.send(()).unwrap();
    tokio::join!(suspending, resuming);
    start(&service, admission, &stream, "shown").await.unwrap();
    assert_eq!(
        stream.log(),
        ["stop by suspension", "fetch shown", "start shown"]
    );
}

/// Hosts run these on a multi-threaded runtime.
#[test]
fn stream_operations_can_move_between_threads() {
    fn movable(_: impl Send) {}
    let service = AppService::<()>::live_session_only();
    let admission = open(&service, ());
    movable(service.telemetry_start(admission, "vehicle-1"));
    movable(service.telemetry_stop(admission));
    movable(service.telemetry_snapshot(admission));
    movable(service.suspend_telemetry());
    movable(service.resume_telemetry());
}
