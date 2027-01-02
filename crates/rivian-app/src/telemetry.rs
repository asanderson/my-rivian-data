//! Selected-vehicle stream operations and the host's suspension of them.

use super::{Admission, AppService, ErrorKind, ServiceError};
use rivian_api::telemetry::{ConnectionState, TelemetryService};
use serde_json::{Value, json};
use std::future::Future;
use std::sync::Arc;

fn telemetry_suspended() -> ServiceError {
    ServiceError::new(
        ErrorKind::Unavailable,
        "telemetry_suspended",
        "Live updates stopped because the app left the foreground. Start them again.",
    )
}

impl<H> AppService<H> {
    pub async fn telemetry_start(
        &self,
        admission: Admission,
        vehicle_id: &str,
    ) -> Result<Value, ServiceError> {
        let (client, telemetry, epoch) = self.native(admission)?;
        self.start_in_turn(
            admission,
            async {
                client
                    .subscription_credentials_at_epoch(vehicle_id, epoch)
                    .await
                    .map_err(ServiceError::from_upstream)
            },
            |credentials| async {
                telemetry
                    .start(credentials)
                    .await
                    .map_err(ServiceError::from_upstream)
            },
            || telemetry.stop(),
            || async { json!(telemetry.snapshot().await) },
        )
        .await
    }

    /// Every stream start on this service takes its turn here. A start that was
    /// suspended in flight finishes its own cleanup before the next start
    /// begins, so that cleanup can never stop a newer request's stream. Only
    /// starts wait: a stop or a suspension takes effect at once. Ending the
    /// local session cancels the requests of a start that holds the turn.
    /// `snapshot` is read before the turn ends, so a successful start never
    /// describes the stream of the next one.
    pub(crate) async fn start_in_turn<C, CF, S, SF, T, TF, R, RF>(
        &self,
        admission: Admission,
        credentials: CF,
        start: S,
        stop: T,
        snapshot: R,
    ) -> Result<RF::Output, ServiceError>
    where
        CF: Future<Output = Result<C, ServiceError>>,
        S: FnOnce(C) -> SF,
        SF: Future<Output = Result<(), ServiceError>>,
        T: FnOnce() -> TF,
        TF: Future<Output = ()>,
        R: FnOnce() -> RF,
        RF: Future,
    {
        let _turn = self.inner.starts.lock().await;
        // Checked after the wait, so nothing is fetched for a session that has
        // ended or a hidden interface. An ended session is reported first.
        self.still_open(admission)?;
        if self.suspended_since(admission)? || self.suspended()? {
            return Err(telemetry_suspended());
        }
        self.guarded_start(admission, credentials, start, stop)
            .await?;
        Ok(snapshot().await)
    }

    /// The order every stream start follows. The caller supplies the I/O, so
    /// the order is tested without a network: fetch credentials, check the
    /// local session again, start. A host suspension after the request was
    /// admitted never leaves a stream running.
    pub(crate) async fn guarded_start<C, CF, S, SF, T, TF>(
        &self,
        admission: Admission,
        credentials: CF,
        start: S,
        stop: T,
    ) -> Result<(), ServiceError>
    where
        CF: Future<Output = Result<C, ServiceError>>,
        S: FnOnce(C) -> SF,
        SF: Future<Output = Result<(), ServiceError>>,
        T: FnOnce() -> TF,
        TF: Future<Output = ()>,
    {
        let credentials = credentials.await?;
        // The local session may have ended or expired while credentials were fetched.
        self.still_open(admission)?;
        if self.suspended_since(admission)? {
            return Err(telemetry_suspended());
        }
        start(credentials).await?;
        if self.suspended_since(admission)? {
            stop().await;
            return Err(telemetry_suspended());
        }
        self.still_open(admission)
    }

    /// Whether the host's interface is hidden now.
    fn suspended(&self) -> Result<bool, ServiceError> {
        Ok(self.lock()?.suspended)
    }

    /// Whether the host suspended the interface after this request was admitted.
    fn suspended_since(&self, admission: Admission) -> Result<bool, ServiceError> {
        let state = self.lock()?;
        state
            .session
            .as_ref()
            .filter(|session| session.id == admission.session)
            .map(|_| state.suspensions != admission.suspensions)
            .ok_or_else(ServiceError::unauthorized)
    }

    pub async fn telemetry_stop(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, telemetry, epoch) = self.native(admission)?;
        if client.authorization_epoch() != epoch {
            return Err(ServiceError::account_changed());
        }
        self.release(admission, telemetry.stop_at_epoch(epoch))
            .await?;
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
    /// selected-vehicle stream, including one whose start is still in flight,
    /// and refuse every later start until `resume_telemetry`. Not an owner
    /// request, so it needs no admission and no open session.
    pub async fn suspend_telemetry(&self) {
        self.suspend_with(|telemetry| async move { telemetry.stop().await })
            .await;
    }

    /// The caller supplies the native stop, so its order is tested without a stream.
    pub(crate) async fn suspend_with<F: Future<Output = ()>>(
        &self,
        stop: impl FnOnce(Arc<TelemetryService>) -> F,
    ) {
        let _order = self.inner.lifecycle.lock().await;
        let telemetry = self.lock().ok().and_then(|mut state| {
            state.suspended = true;
            state.suspensions = state.suspensions.wrapping_add(1);
            state
                .session
                .as_ref()
                .map(|session| session.telemetry.clone())
        });
        if let Some(telemetry) = telemetry {
            stop(telemetry).await;
        }
    }

    /// Host lifecycle hook: the interface is visible again, so stream starts
    /// are accepted again. It never starts a stream. It waits for a suspension
    /// that is still stopping the stream, so that stop cannot reach a stream
    /// started after the resume.
    pub async fn resume_telemetry(&self) {
        let _order = self.inner.lifecycle.lock().await;
        if let Ok(mut state) = self.lock() {
            state.suspended = false;
        }
    }
}
