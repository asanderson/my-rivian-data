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
use std::future::Future;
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
    /// Host suspensions the session had seen when the request was admitted.
    suspensions: u64,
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
    /// Host suspensions seen by this session. A stream start compares it
    /// with the count recorded in its admission.
    suspensions: u64,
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

fn telemetry_suspended() -> ServiceError {
    ServiceError::new(
        ErrorKind::Unavailable,
        "telemetry_suspended",
        "Live updates stopped because the app left the foreground. Start them again.",
    )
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
            suspensions: 0,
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
            suspensions: session.suspensions,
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
    async fn guarded_start<C, CF, S, SF, T, TF>(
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
