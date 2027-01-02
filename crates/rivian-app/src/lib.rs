#![forbid(unsafe_code)]

//! Transport-neutral application service shared by the desktop and mobile hosts.
//!
//! A host owns its transport boundary. The desktop host keeps its loopback
//! Host, Origin, cookie, capability and CSRF checks; an in-process host has no
//! network listener at all. This crate owns what must be identical everywhere:
//! the launch-fixed mode, local-session lifetime, native account admission,
//! one-use confirmations and telemetry orchestration. It never holds a host's
//! transport secrets except as opaque data checked under the session lock.

mod commands;
mod confirmations;
mod error;
pub mod requests;
mod telemetry;

pub use error::{ErrorKind, ServiceError};

use confirmations::Confirmations;
use rivian_api::telemetry::TelemetryService;
use rivian_api::{ApiError, LiveClient};
use serde::Serialize;
use serde_json::{Value, json};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::Mutex as AsyncMutex;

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
    /// Host suspensions the service had seen when the request was admitted.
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
    /// See `live_in`.
    private_dir: Option<PathBuf>,
    idle: Duration,
    lifetime: Duration,
    /// See `with_wall_clock_limits`.
    wall_clock_limits: AtomicBool,
    state: Mutex<State<H>>,
    /// Held by one stream start at a time, from fetching its credentials to
    /// cleaning up after itself. See `start_in_turn`.
    starts: AsyncMutex<()>,
    /// Keeps the host's suspend and resume calls whole and in order.
    lifecycle: AsyncMutex<()>,
}

struct State<H> {
    issued: u64,
    /// The host has hidden the interface. This belongs to the process, so it
    /// holds without a local session and for every session opened meanwhile.
    suspended: bool,
    /// Host suspensions so far. A stream start compares it with the count
    /// recorded in its admission, which also catches a suspension that has
    /// been resumed since.
    suspensions: u64,
    session: Option<Session<H>>,
}

/// One point in time, read from both clocks. The monotonic clock cannot be
/// set, but on Linux and Android it stands still while the device sleeps.
#[derive(Clone, Copy)]
struct Moment {
    monotonic: Instant,
    wall: SystemTime,
}

impl Moment {
    fn now() -> Self {
        Self {
            monotonic: Instant::now(),
            wall: SystemTime::now(),
        }
    }
}

/// The time that counts against a session or confirmation limit: the longer of
/// the two measurements, so either clock can end it. `wall` is absent when
/// the host did not ask for it or the wall clock has moved backwards.
fn elapsed(monotonic: Duration, wall: Option<Duration>) -> Duration {
    wall.map_or(monotonic, |wall| wall.max(monotonic))
}

struct Session<H> {
    id: u64,
    host: H,
    client: Option<Arc<LiveClient>>,
    telemetry: Arc<TelemetryService>,
    confirmations: Confirmations,
    created_at: Moment,
    last_used: Moment,
}

impl<H> Session<H> {
    /// Authority for one request on this session and its current native
    /// account generation. The caller holds the session lock.
    fn admission(&self, suspensions: u64) -> Admission {
        Admission {
            session: self.id,
            epoch: self
                .client
                .as_ref()
                .map(|client| client.authorization_epoch()),
            suspensions,
        }
    }
}

impl<H> Drop for Session<H> {
    fn drop(&mut self) {
        if let Some(client) = &self.client {
            client.revoke();
        }
    }
}

/// The native client a live session is opened with.
#[derive(Debug, PartialEq, Eq)]
enum NativeClient<'a> {
    MemoryOnly,
    /// Remembers a sign-in, sealed by a file in this directory.
    Sealed(&'a Path),
    Remembering,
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

    /// As [`AppService::live`], for a host with an existing directory that only
    /// this app can use. It holds the seal of the remembered session, a random
    /// value and not a credential. On Android, [`AppService::live`] cannot
    /// remember a sign-in, because nothing is remembered there without a seal.
    pub fn live_in(private_dir: PathBuf) -> Self {
        Self::build(
            Mode::Live,
            true,
            Some(private_dir),
            SESSION_IDLE,
            SESSION_LIFETIME,
        )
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
        Self::build(mode, remember, None, idle, lifetime)
    }

    fn build(
        mode: Mode,
        remember: bool,
        private_dir: Option<PathBuf>,
        idle: Duration,
        lifetime: Duration,
    ) -> Self {
        Self {
            inner: Arc::new(Inner {
                mode,
                remember: remember && mode == Mode::Live,
                private_dir,
                idle,
                lifetime,
                wall_clock_limits: AtomicBool::new(false),
                state: Mutex::new(State {
                    issued: 0,
                    suspended: false,
                    suspensions: 0,
                    session: None,
                }),
                starts: AsyncMutex::new(()),
                lifecycle: AsyncMutex::new(()),
            }),
        }
    }

    /// Also measure the session limits and the two minutes of a command
    /// confirmation with the wall clock, for a host whose device can sleep
    /// while the process stays alive. A limit has passed when either clock says
    /// so; a wall clock that moved backwards is ignored. It applies to every
    /// clone of this service and cannot be turned off again.
    pub fn with_wall_clock_limits(self) -> Self {
        self.inner.wall_clock_limits.store(true, Ordering::SeqCst);
        self
    }

    pub fn mode(&self) -> Mode {
        self.inner.mode
    }

    pub fn lifetime(&self) -> Duration {
        self.inner.lifetime
    }

    /// Whether the limits also count wall-clock time. See `with_wall_clock_limits`.
    pub fn wall_clock_limits(&self) -> bool {
        self.inner.wall_clock_limits.load(Ordering::SeqCst)
    }

    /// The directory given to [`AppService::live_in`], if the service has one.
    pub fn private_dir(&self) -> Option<&Path> {
        self.inner.private_dir.as_deref()
    }

    fn lock(&self) -> Result<MutexGuard<'_, State<H>>, ServiceError> {
        self.inner
            .state
            .lock()
            .map_err(|_| ServiceError::internal())
    }

    fn between(&self, earlier: Moment, now: Moment) -> Duration {
        let wall = self
            .wall_clock_limits()
            .then(|| now.wall.duration_since(earlier.wall).ok())
            .flatten();
        elapsed(now.monotonic.duration_since(earlier.monotonic), wall)
    }

    fn expired(&self, session: &Session<H>, now: Moment) -> bool {
        self.between(session.created_at, now) >= self.inner.lifetime
            || self.between(session.last_used, now) >= self.inner.idle
    }

    fn info(&self, session: &Session<H>, now: Moment) -> SessionInfo {
        SessionInfo {
            mode: self.inner.mode,
            expires_in_seconds: self
                .inner
                .lifetime
                .saturating_sub(self.between(session.created_at, now))
                .as_secs(),
        }
    }

    fn native_client(&self) -> NativeClient<'_> {
        match &self.inner.private_dir {
            _ if !self.inner.remember => NativeClient::MemoryOnly,
            Some(directory) => NativeClient::Sealed(directory),
            None => NativeClient::Remembering,
        }
    }

    /// Replace any earlier local session. The earlier session's native client
    /// is revoked when it is dropped.
    pub fn open_session(&self, host: H) -> Result<Opened, ServiceError> {
        let client = match self.inner.mode {
            Mode::Demo => None,
            Mode::Live => Some(Arc::new(
                match self.native_client() {
                    NativeClient::MemoryOnly => LiveClient::memory_only(),
                    NativeClient::Sealed(directory) => {
                        LiveClient::with_private_dir(directory, random_secret)
                    }
                    NativeClient::Remembering => LiveClient::new(),
                }
                .map_err(|_| ServiceError::internal())?,
            )),
        };
        let mut state = self.lock()?;
        let now = Moment::now();
        state.issued = state.issued.wrapping_add(1);
        let session = Session {
            id: state.issued,
            host,
            client: client.clone(),
            telemetry: Arc::new(TelemetryService::new()),
            confirmations: Confirmations::default(),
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

    /// Check expiry and the host's own credentials, record use and capture the
    /// admission, all under one lock: the admission always belongs to the
    /// session whose credentials were checked. A refused check records no use
    /// and returns no admission.
    pub fn authorize<T>(
        &self,
        check: impl FnOnce(&H) -> Result<T, ServiceError>,
    ) -> Result<(SessionInfo, Admission, T), ServiceError> {
        let mut state = self.lock()?;
        let now = Moment::now();
        if state
            .session
            .as_ref()
            .is_some_and(|session| self.expired(session, now))
        {
            state.session = None;
        }
        let suspensions = state.suspensions;
        let session = state
            .session
            .as_mut()
            .ok_or_else(ServiceError::unauthorized)?;
        let value = check(&session.host)?;
        session.last_used = now;
        Ok((
            self.info(session, now),
            session.admission(suspensions),
            value,
        ))
    }

    /// Capture the local session and native account generation for one request,
    /// for hosts that have no credentials of their own to check.
    pub fn admit(&self) -> Result<Admission, ServiceError> {
        let state = self.lock()?;
        state
            .session
            .as_ref()
            .map(|session| session.admission(state.suspensions))
            .ok_or_else(ServiceError::unauthorized)
    }

    /// Release native credentials on expiry even when the interface stops asking.
    pub fn expire_sessions(&self) {
        if let Ok(mut state) = self.inner.state.lock() {
            let now = Moment::now();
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
        let now = Moment::now();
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

    /// How a result that follows native I/O reaches the caller: await the work,
    /// return an upstream failure with its fixed status and code, and withhold
    /// the value unless the admitted local session is still open. The caller
    /// has already taken its native handles with `native`. Operations with a
    /// sequence or an error mapping of their own make the same checks in place.
    async fn release<T>(
        &self,
        admission: Admission,
        work: impl Future<Output = Result<T, ApiError>>,
    ) -> Result<T, ServiceError> {
        let value = work.await.map_err(ServiceError::from_upstream)?;
        self.still_open(admission)?;
        Ok(value)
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
        self.release(admission, client.vehicles_at_epoch(epoch))
            .await
    }

    pub async fn account(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, _, _) = self.native(admission)?;
        let result = self
            .release(admission, async { Ok(client.status().await) })
            .await?;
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
        let result = self
            .release(
                admission,
                client.login_with_remember(email, password, remember, epoch),
            )
            .await?;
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
        let result = self
            .release(admission, client.verify_otp_at_epoch(code, epoch))
            .await?;
        Ok(json!(result))
    }

    pub async fn resend_otp(&self, admission: Admission) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        let result = self
            .release(admission, client.resend_otp_at_epoch(epoch))
            .await?;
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
            let data = self
                .release(
                    admission,
                    client.execute_read_at_epoch(operation_id, variables, epoch),
                )
                .await?;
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
        let result = self
            .release(admission, async { Ok(client.vault_status().await) })
            .await?;
        Ok(json!(result))
    }

    pub async fn remember(
        &self,
        admission: Admission,
        remember: bool,
    ) -> Result<Value, ServiceError> {
        let (client, _, epoch) = self.native(admission)?;
        let result = self
            .release(admission, client.remember_at_epoch(remember, epoch))
            .await?;
        Ok(json!(result))
    }

    /// End the local session, clear native account state and attempt to remove
    /// any remembered sign-in.
    pub async fn end_session(&self, admission: Admission) -> Result<Value, ServiceError> {
        let client = {
            let mut state = self.lock()?;
            // Matched by identity, not expiry: ending is what the owner asked
            // for and only removes state, including the remembered sign-in, so
            // a session that expired without being swept can still be ended.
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
        // By identity, not expiry, as in `end_session`: closing only removes state.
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
