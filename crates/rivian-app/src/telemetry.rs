//! Selected-vehicle stream operations and the host's suspension of them.

use super::{Admission, AppService, ErrorKind, ServiceError};
use rivian_api::telemetry::ConnectionState;
use serde_json::{Value, json};
use std::future::Future;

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
        self.guarded_start(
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
        )
        .await?;
        Ok(json!(telemetry.snapshot().await))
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

    /// Whether the host suspended the interface after this request was admitted.
    fn suspended_since(&self, admission: Admission) -> Result<bool, ServiceError> {
        let state = self.lock()?;
        state
            .session
            .as_ref()
            .filter(|session| session.id == admission.session)
            .map(|session| session.suspensions != admission.suspensions)
            .ok_or_else(ServiceError::unauthorized)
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
    /// selected-vehicle stream, including one whose start is still in flight.
    /// Not an owner request, so it needs no admission.
    pub async fn suspend_telemetry(&self) {
        let telemetry = self.lock().ok().and_then(|mut state| {
            state.session.as_mut().map(|session| {
                session.suspensions = session.suspensions.wrapping_add(1);
                session.telemetry.clone()
            })
        });
        if let Some(telemetry) = telemetry {
            telemetry.stop().await;
        }
    }
}
