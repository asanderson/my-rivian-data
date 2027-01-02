//! Only OS credential stores may retain an explicitly opted-in owner session.
//! No filesystem or environment fallback exists. Passwords and MFA challenges
//! are never supplied to this module.
//!
//! A host that supplies a private directory also gets a seal: a random value in
//! a file there, repeated inside the stored session. It is not a secret and not
//! derived from one; it only decides whether a stored session may be used.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "android"))]
use std::sync::Weak;
use std::sync::{Arc, Condvar, Mutex as StdMutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::watch;
use zeroize::Zeroizing;

use crate::{ApiError, SecretJson};

const SERVICE: &str = "My Rivian Data";
const ACCOUNT: &str = "remembered-owner-session-v1";
const IO_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VaultStatus {
    pub backend: &'static str,
    pub available: bool,
    pub remembering: bool,
    pub stored: bool,
    pub error: Option<&'static str>,
}

#[derive(Clone, Copy)]
pub(crate) enum StoreError {
    Unavailable,
}

pub(crate) trait SecretStore: Send + Sync {
    fn backend(&self) -> &'static str;
    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, StoreError>;
    fn write(&self, secret: &[u8]) -> Result<(), StoreError>;
    fn delete(&self) -> Result<(), StoreError>;
}

// The lock contains no secret. Holding it for the native store lifetime prevents
// another running process from replacing or deleting the fixed credential entry.
// Android needs no lease file: the entry is private to the installed app. That
// relies on one process using it, so an activity that runs in another process to
// restart the app must never load the native library.
#[cfg_attr(target_os = "android", allow(dead_code))]
struct NativeLease {
    file: File,
}
impl Drop for NativeLease {
    fn drop(&mut self) {
        let _ = fs2::FileExt::unlock(&self.file);
    }
}
#[cfg_attr(target_os = "android", allow(dead_code))]
impl NativeLease {
    fn acquire_at(path: &Path) -> Option<Self> {
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.open(path).ok()?;
        fs2::FileExt::try_lock_exclusive(&file).ok()?;
        Some(Self { file })
    }
}

#[cfg_attr(target_os = "android", allow(dead_code))]
fn native_lock_path() -> Option<PathBuf> {
    let project = directories::ProjectDirs::from("org", "MyRivianData", "MyRivianData")?;
    let directory = project.data_local_dir();
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(directory).ok()?;
    Some(directory.join("owner-session-vault.lock"))
}

struct NativeStore {
    lease: Option<Arc<NativeLease>>,
}
impl NativeStore {
    #[cfg(target_os = "android")]
    fn new() -> Self {
        Self { lease: None }
    }

    #[cfg(not(target_os = "android"))]
    fn new() -> Self {
        static LEASE: OnceLock<StdMutex<Weak<NativeLease>>> = OnceLock::new();
        let lease = LEASE.get_or_init(|| StdMutex::new(Weak::new()));
        let Ok(mut lease) = lease.lock() else {
            return Self { lease: None };
        };
        if let Some(existing) = lease.upgrade() {
            return Self {
                lease: Some(existing),
            };
        }
        let acquired = native_lock_path()
            .and_then(|path| NativeLease::acquire_at(&path))
            .map(Arc::new);
        if let Some(acquired) = &acquired {
            *lease = Arc::downgrade(acquired);
        }
        Self { lease: acquired }
    }
    fn available(&self) -> Result<(), StoreError> {
        if cfg!(target_os = "android") || self.lease.is_some() {
            Ok(())
        } else {
            Err(StoreError::Unavailable)
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
fn native_entry() -> Result<keyring::Entry, StoreError> {
    // Explicit builders prevent keyring's default mock fallback from silently
    // accepting secrets when a native backend feature was accidentally omitted.
    #[cfg(target_os = "macos")]
    let builder = keyring::macos::default_credential_builder();
    #[cfg(target_os = "windows")]
    let builder = keyring::windows::default_credential_builder();
    #[cfg(target_os = "linux")]
    let builder = keyring::secret_service::default_credential_builder();
    builder
        .build(None, SERVICE, ACCOUNT)
        .map(keyring::Entry::new_with_credential)
        .map_err(|_| StoreError::Unavailable)
}

/// The named store is a Keystore-encrypted preferences file private to this app.
/// An open that returns an error is retried on the next call, and only a working
/// store is kept. A panic while opening poisons the lock instead, and the store
/// then stays unavailable until the app restarts.
///
/// Two states fail to open every time: an entry whose Keystore key is gone, and
/// a key whose store configuration never reached the disk. Nothing can be saved
/// in either until the app's data is cleared. Removal still succeeds, because
/// the seal decides it (see `SealedStore`).
#[cfg(target_os = "android")]
fn android_entry() -> Result<keyring_core::Entry, StoreError> {
    static STORE: StdMutex<Option<Arc<keyring_core::api::CredentialStore>>> = StdMutex::new(None);
    let mut store = STORE.lock().map_err(|_| StoreError::Unavailable)?;
    if store.is_none() {
        let configuration = std::collections::HashMap::from([
            ("name", "owner-session"),
            ("filename", "my-rivian-data-owner-session"),
        ]);
        let opened = android_native_keyring_store::Store::new_with_configuration(&configuration)
            .map_err(|_| StoreError::Unavailable)?;
        *store = Some(opened);
    }
    let store = store.as_ref().ok_or(StoreError::Unavailable)?;
    keyring_core::Entry::new_in_store(store, SERVICE, ACCOUNT).map_err(|_| StoreError::Unavailable)
}

impl SecretStore for NativeStore {
    fn backend(&self) -> &'static str {
        if cfg!(target_os = "macos") {
            "macOS Keychain"
        } else if cfg!(target_os = "windows") {
            "Windows Credential Manager"
        } else if cfg!(target_os = "linux") {
            "Linux Secret Service"
        } else if cfg!(target_os = "android") {
            "Android Keystore"
        } else {
            "unavailable"
        }
    }

    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, StoreError> {
        self.available()?;
        #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
        return match native_entry()?.get_secret() {
            Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(StoreError::Unavailable),
        };
        #[cfg(target_os = "android")]
        return match android_entry()?.get_secret() {
            Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(_) => Err(StoreError::Unavailable),
        };
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "android"
        )))]
        Err(StoreError::Unavailable)
    }

    fn write(&self, secret: &[u8]) -> Result<(), StoreError> {
        self.available()?;
        #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
        return native_entry()?
            .set_secret(secret)
            .map_err(|_| StoreError::Unavailable);
        #[cfg(target_os = "android")]
        return android_entry()?
            .set_secret(secret)
            .map_err(|_| StoreError::Unavailable);
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "android"
        )))]
        {
            let _ = secret;
            Err(StoreError::Unavailable)
        }
    }

    fn delete(&self) -> Result<(), StoreError> {
        self.available()?;
        #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
        return match native_entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(StoreError::Unavailable),
        };
        #[cfg(target_os = "android")]
        return match android_entry()?.delete_credential() {
            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(_) => Err(StoreError::Unavailable),
        };
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "android"
        )))]
        Err(StoreError::Unavailable)
    }
}

/// The random value that ties a stored session to this directory. Every step
/// reports its own failure, which the Android preferences file does not.
struct Seal {
    directory: PathBuf,
    path: PathBuf,
    pending: PathBuf,
    nonce: NonceSource,
    /// `sync_directory`, except where a test makes it fail.
    sync: fn(&Path) -> std::io::Result<()>,
}

/// Supplies 32 random bytes as 64 lowercase hexadecimal characters.
pub(crate) type NonceSource = fn() -> std::io::Result<String>;

/// The field of the stored session that repeats the seal.
const SEAL_FIELD: &str = "seal";

impl Seal {
    fn new(directory: &Path, nonce: NonceSource) -> Self {
        Self {
            directory: directory.to_owned(),
            path: directory.join("remembered-session.seal"),
            pending: directory.join("remembered-session.seal.new"),
            nonce,
            sync: sync_directory,
        }
    }

    /// The current seal, or `None` if it is missing, unreadable or malformed.
    /// A missing seal is confirmed on the disk first, because an earlier removal
    /// may have failed to do so.
    fn read(&self) -> Result<Option<String>, StoreError> {
        require_directory(&self.directory).map_err(|_| StoreError::Unavailable)?;
        match std::fs::read_to_string(&self.path) {
            Ok(nonce) => Ok(Some(nonce).filter(|nonce| is_nonce(nonce))),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                (self.sync)(&self.directory).map_err(|_| StoreError::Unavailable)?;
                Ok(None)
            }
            Err(_) => Ok(None),
        }
    }

    /// Replace the seal with a new one that has reached the disk. A repeated
    /// value is refused: an entry saved with it earlier would match again.
    fn replace(&self) -> Result<String, StoreError> {
        let current = self.read()?;
        let nonce = (self.nonce)().map_err(|_| StoreError::Unavailable)?;
        if !is_nonce(&nonce) || current.as_ref() == Some(&nonce) {
            return Err(StoreError::Unavailable);
        }
        self.store(&nonce).map_err(|_| StoreError::Unavailable)?;
        Ok(nonce)
    }

    /// The two syncs are what make the seal durable. Tests on Linux see that both
    /// are made in this order and a failure is reported, not that the disk obeyed.
    fn store(&self, nonce: &str) -> std::io::Result<()> {
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&self.pending)?;
        file.write_all(nonce.as_bytes())?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&self.pending, &self.path)?;
        (self.sync)(&self.directory)
    }

    /// Remove the seal and make that survive a restart. A seal that is already
    /// absent still needs the directory synced: an earlier attempt may have
    /// failed between the two steps.
    fn remove(&self) -> Result<(), StoreError> {
        require_directory(&self.directory).map_err(|_| StoreError::Unavailable)?;
        match std::fs::remove_file(&self.path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(StoreError::Unavailable),
        }
        (self.sync)(&self.directory).map_err(|_| StoreError::Unavailable)
    }
}

/// Checked before every step, because systems disagree on the error for a path
/// below a regular file, and some call it "not found", as for an absent seal.
fn require_directory(path: &Path) -> std::io::Result<()> {
    if std::fs::metadata(path)?.is_dir() {
        Ok(())
    } else {
        Err(std::io::ErrorKind::NotADirectory.into())
    }
}

/// Only Unix systems, which include Android, can sync a directory. This is what
/// makes a new or removed seal durable. Tests on Linux see that the sync is made,
/// not that the disk obeyed.
fn sync_directory(path: &Path) -> std::io::Result<()> {
    require_directory(path)?;
    #[cfg(unix)]
    File::open(path)?.sync_all()?;
    Ok(())
}

fn is_nonce(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// Lets a stored session be used only while its seal exists.
///
/// Some platform stores cannot tell whether a write or removal reached the disk
/// (`android-native-keyring-store` discards that answer). Removing the seal is
/// checked, and a stored session without its matching seal is never returned,
/// so removal holds whatever the platform store later brings back.
struct SealedStore {
    store: Arc<dyn SecretStore>,
    seal: Seal,
}

impl SealedStore {
    /// The session as it was saved, if it carries this seal.
    fn unseal(stored: &[u8], seal: &str) -> Option<Zeroizing<Vec<u8>>> {
        let mut session = SecretJson(serde_json::from_slice(stored).ok()?);
        let nonce = session.0.as_object_mut()?.remove(SEAL_FIELD)?;
        if nonce.as_str() != Some(seal) {
            return None;
        }
        serde_json::to_vec(&session.0).ok().map(Zeroizing::new)
    }
}

impl SecretStore for SealedStore {
    fn backend(&self) -> &'static str {
        self.store.backend()
    }

    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, StoreError> {
        let stored = self.store.read()?;
        let seal = self.seal.read()?;
        let Some(stored) = stored else {
            return Ok(None);
        };
        let session = seal.and_then(|seal| Self::unseal(&stored, &seal));
        if session.is_none() {
            // Best effort: an entry without its seal is unusable either way.
            let _ = self.store.delete();
        }
        Ok(session)
    }

    /// The new seal comes first, so an entry that was stored earlier can never
    /// match it. Success means the seal reached the disk and the platform store
    /// reported no error. On Android that does not prove the entry reached the
    /// disk, because the store crate discards that answer; the next launch then
    /// finds nothing stored. A store that reports an error may still have kept
    /// the entry, so its seal is removed again.
    fn write(&self, secret: &[u8]) -> Result<(), StoreError> {
        let mut session =
            SecretJson(serde_json::from_slice(secret).map_err(|_| StoreError::Unavailable)?);
        let fields = session.0.as_object_mut().ok_or(StoreError::Unavailable)?;
        let nonce = self.seal.replace()?;
        fields.insert(SEAL_FIELD.to_owned(), nonce.into());
        let saved = serde_json::to_vec(&session.0)
            .map(Zeroizing::new)
            .map_err(|_| StoreError::Unavailable)
            .and_then(|sealed| self.store.write(&sealed));
        if saved.is_err() {
            let _ = self.seal.remove();
        }
        saved
    }

    /// Removing the seal decides the outcome. If it fails, the entry is left
    /// alone so that the owner can try again.
    fn delete(&self) -> Result<(), StoreError> {
        self.seal.remove()?;
        // Best effort: without its seal the entry is never returned, so an
        // error here is ignored. A platform delete that hangs or panics is
        // still reported as a failed removal, although the seal is gone.
        let _ = self.store.delete();
        Ok(())
    }
}

/// The store a native vault uses. On Android it must never run without a seal,
/// so without a private directory nothing can be remembered there.
fn guarded(store: Arc<dyn SecretStore>, seal: Option<Seal>, android: bool) -> Arc<dyn SecretStore> {
    match seal {
        Some(seal) => Arc::new(SealedStore { store, seal }),
        None if android => Arc::new(UnavailableStore),
        None => store,
    }
}

struct UnavailableStore;
impl SecretStore for UnavailableStore {
    fn backend(&self) -> &'static str {
        "unavailable"
    }
    fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, StoreError> {
        Err(StoreError::Unavailable)
    }
    fn write(&self, _: &[u8]) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    fn delete(&self) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
}

#[derive(Default)]
struct Health {
    available: bool,
    stored: bool,
    error: Option<&'static str>,
}

// A successful native write keeps the store gate until its async caller
// accepts the result. Dropping that caller cancels the write even if the OS I/O
// has already finished and the result has not yet been polled.
#[derive(Default)]
struct WriteAcknowledgement {
    accepted: StdMutex<Option<bool>>,
    ready: Condvar,
}
impl WriteAcknowledgement {
    fn decide(&self, accepted: bool) {
        let mut decision = self
            .accepted
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        decision.get_or_insert(accepted);
        self.ready.notify_one();
    }

    fn cancelled(&self) -> bool {
        *self
            .accepted
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            == Some(false)
    }

    fn wait_for_acceptance(&self) -> bool {
        let decision = self
            .accepted
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *self
            .ready
            .wait_while(decision, |decision| decision.is_none())
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            == Some(true)
    }
}

struct PendingWrite(Arc<WriteAcknowledgement>);
impl PendingWrite {
    fn accept(self) {
        self.0.decide(true);
    }
}
impl Drop for PendingWrite {
    fn drop(&mut self) {
        self.0.decide(false);
    }
}

pub(crate) struct Vault {
    store: Arc<dyn SecretStore>,
    gate: Arc<StdMutex<()>>,
    health: Arc<StdMutex<Health>>,
    io_timeout: Duration,
}

impl Vault {
    pub(crate) fn native() -> Self {
        Self::native_with(None)
    }

    /// The native vault, sealed by a file in a directory only this app can use.
    pub(crate) fn native_in(directory: &Path, nonce: NonceSource) -> Self {
        Self::native_with(Some(Seal::new(directory, nonce)))
    }

    fn native_with(seal: Option<Seal>) -> Self {
        static GATE: OnceLock<Arc<StdMutex<()>>> = OnceLock::new();
        Self {
            store: guarded(
                Arc::new(NativeStore::new()),
                seal,
                cfg!(target_os = "android"),
            ),
            gate: GATE.get_or_init(|| Arc::new(StdMutex::new(()))).clone(),
            health: Arc::new(StdMutex::new(Health::default())),
            io_timeout: IO_TIMEOUT,
        }
    }

    pub(crate) fn unavailable() -> Self {
        Self::with_store(Arc::new(UnavailableStore))
    }

    pub(crate) fn with_store(store: Arc<dyn SecretStore>) -> Self {
        Self {
            store,
            gate: Arc::new(StdMutex::new(())),
            health: Arc::new(StdMutex::new(Health::default())),
            io_timeout: IO_TIMEOUT,
        }
    }

    #[cfg(test)]
    pub(crate) fn set_io_timeout(&mut self, timeout: Duration) {
        self.io_timeout = timeout;
    }

    pub(crate) fn status(&self, remembering: bool) -> VaultStatus {
        match self.health.lock() {
            Ok(health) => VaultStatus {
                backend: self.store.backend(),
                available: health.available,
                remembering,
                stored: health.stored,
                error: health.error,
            },
            Err(_) => VaultStatus {
                backend: self.store.backend(),
                available: false,
                remembering: false,
                stored: false,
                error: Some("vault_unavailable"),
            },
        }
    }

    fn mark_error(&self, code: &'static str) {
        if let Ok(mut health) = self.health.lock() {
            health.available = false;
            health.error = Some(code);
        }
    }

    pub(crate) async fn read(
        &self,
        generation: watch::Sender<u64>,
        epoch: u64,
    ) -> Result<Option<Zeroizing<Vec<u8>>>, ApiError> {
        let store = self.store.clone();
        let gate = self.gate.clone();
        let health = self.health.clone();
        let operation = tokio::task::spawn_blocking(move || {
            let _guard = gate.lock().map_err(|_| unavailable())?;
            current(&generation, epoch)?;
            let result = store.read();
            current(&generation, epoch)?;
            let mut health = health.lock().map_err(|_| unavailable())?;
            match result {
                Ok(secret) => {
                    health.available = true;
                    health.stored = secret.is_some();
                    health.error = None;
                    current(&generation, epoch)?;
                    Ok(secret)
                }
                Err(_) => {
                    health.available = false;
                    health.error = Some("vault_unavailable");
                    Err(unavailable())
                }
            }
        });
        match tokio::time::timeout(self.io_timeout, operation).await {
            Ok(result) => result.map_err(|_| unavailable())?,
            Err(_) => {
                self.mark_error("vault_unavailable");
                Err(unavailable())
            }
        }
    }

    pub(crate) async fn write(
        &self,
        secret: Zeroizing<Vec<u8>>,
        generation: watch::Sender<u64>,
        epoch: u64,
    ) -> Result<(), ApiError> {
        let store = self.store.clone();
        let gate = self.gate.clone();
        let health = self.health.clone();
        let worker_generation = generation.clone();
        let pending = PendingWrite(Arc::new(WriteAcknowledgement::default()));
        let acknowledgement = pending.0.clone();
        let (completed, completion) = tokio::sync::oneshot::channel();
        tokio::task::spawn_blocking(move || {
            let mut completed = Some(completed);
            let result = (|| {
                let _guard = gate.lock().map_err(|_| unavailable())?;
                current(&worker_generation, epoch)?;
                if acknowledgement.cancelled() {
                    return Err(unavailable());
                }
                if store.write(&secret).is_err() {
                    let mut health = health.lock().map_err(|_| unavailable())?;
                    health.available = false;
                    health.error = Some("vault_unavailable");
                    return Err(unavailable());
                }
                let result = (|| {
                    current(&worker_generation, epoch)?;
                    if acknowledgement.cancelled() {
                        return Err(unavailable());
                    }
                    let mut health = health.lock().map_err(|_| unavailable())?;
                    health.available = true;
                    health.stored = true;
                    health.error = None;
                    Ok(())
                })();
                match result {
                    Ok(()) => {
                        let delivered = completed
                            .take()
                            .is_some_and(|completed| completed.send(Ok(())).is_ok());
                        if delivered && acknowledgement.wait_for_acceptance() {
                            Ok(())
                        } else {
                            remove_unaccepted_write(store.as_ref(), &health)?;
                            Err(unavailable())
                        }
                    }
                    Err(error) => {
                        remove_unaccepted_write(store.as_ref(), &health)?;
                        Err(error)
                    }
                }
            })();
            if let Some(completed) = completed {
                let _ = completed.send(result);
            }
        });
        match tokio::time::timeout(self.io_timeout, completion).await {
            Ok(result) => {
                result.map_err(|_| unavailable())??;
                current(&generation, epoch)?;
                pending.accept();
                Ok(())
            }
            Err(_) => {
                self.mark_error("vault_unavailable");
                Err(unavailable())
            }
        }
    }

    pub(crate) async fn delete(&self) -> Result<(), ApiError> {
        let store = self.store.clone();
        let gate = self.gate.clone();
        let health = self.health.clone();
        let operation = tokio::task::spawn_blocking(move || {
            let _guard = gate.lock().map_err(|_| deletion_failed())?;
            let result = store.delete();
            let mut health = health.lock().map_err(|_| deletion_failed())?;
            match result {
                Ok(()) => {
                    health.available = true;
                    health.stored = false;
                    health.error = None;
                    Ok(())
                }
                Err(_) => {
                    health.available = false;
                    health.error = Some("vault_delete_failed");
                    Err(deletion_failed())
                }
            }
        });
        match tokio::time::timeout(self.io_timeout, operation).await {
            Ok(result) => result.map_err(|_| deletion_failed())?,
            Err(_) => {
                self.mark_error("vault_delete_failed");
                Err(deletion_failed())
            }
        }
    }
}

fn remove_unaccepted_write(
    store: &dyn SecretStore,
    health: &StdMutex<Health>,
) -> Result<(), ApiError> {
    // The caller retains the serialized store gate. Native deletion may block;
    // keep the health mutex free so the async timeout remains bounded.
    let deleted = store.delete().is_ok();
    let mut health = health.lock().map_err(|_| unavailable())?;
    health.available = deleted;
    health.stored = !deleted;
    health.error = if deleted {
        None
    } else {
        Some("vault_delete_failed")
    };
    Ok(())
}

fn current(generation: &watch::Sender<u64>, epoch: u64) -> Result<(), ApiError> {
    if *generation.borrow() == epoch {
        Ok(())
    } else {
        Err(ApiError::new(
            "session_revoked",
            "This local session has ended. Reopen My Rivian Data.",
        ))
    }
}
fn unavailable() -> ApiError {
    ApiError::new(
        "vault_unavailable",
        "The operating-system vault is unavailable. You can sign in for this app session without remembering it.",
    )
}
fn deletion_failed() -> ApiError {
    ApiError::new(
        "vault_delete_failed",
        "Signed out locally, but the operating-system vault could not remove the remembered session. Unlock the vault and try signing out again.",
    )
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn native_entry_has_one_exclusive_writer_and_lock_file_contains_no_secret() {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let name = format!(
            "rivian-vault-lock-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::SeqCst)
        );
        let directory = std::env::temp_dir().join(name);
        std::fs::create_dir(&directory).unwrap();
        let path = directory.join("owner-session-vault.lock");
        let first = NativeLease::acquire_at(&path).unwrap();
        assert!(NativeLease::acquire_at(&path).is_none());
        // Windows mandatory byte-range locking also denies reads through a
        // second handle. Metadata is available without reading locked bytes.
        assert_eq!(std::fs::metadata(&path).unwrap().len(), 0);
        drop(first);
        let next = NativeLease::acquire_at(&path).unwrap();
        drop(next);
        assert_eq!(std::fs::read(&path).unwrap(), b"");
        std::fs::remove_dir_all(directory).unwrap();
    }

    // Android has no lease, so there `lease: None` does not refuse access.
    #[cfg(not(target_os = "android"))]
    #[test]
    fn process_without_exclusive_lease_never_accesses_native_entry() {
        let store = NativeStore { lease: None };
        assert!(store.read().is_err());
        assert!(store.write(b"test-secret").is_err());
        assert!(store.delete().is_err());
    }

    #[derive(Default)]
    pub(crate) struct WriteGate {
        pub(crate) entered: tokio::sync::Notify,
        released: StdMutex<bool>,
        ready: std::sync::Condvar,
    }
    impl WriteGate {
        pub(crate) fn release(&self) {
            *self.released.lock().unwrap() = true;
            self.ready.notify_all();
        }
        fn wait(&self) {
            self.entered.notify_one();
            let guard = self.released.lock().unwrap();
            drop(self.ready.wait_while(guard, |released| !*released).unwrap());
        }
    }
    use std::sync::atomic::{AtomicBool, Ordering};

    #[derive(Default)]
    pub(crate) struct MemoryStore {
        secret: StdMutex<Option<Zeroizing<Vec<u8>>>>,
        pub(crate) unavailable: AtomicBool,
        pub(crate) delete_fails: AtomicBool,
        /// Keep what is written, but report that the write failed.
        write_reports_failure: AtomicBool,
        pub(crate) write_gate: StdMutex<Option<Arc<WriteGate>>>,
    }
    impl MemoryStore {
        pub(crate) fn read_for_test(&self) -> Option<Zeroizing<Vec<u8>>> {
            self.secret.lock().unwrap().clone()
        }
        pub(crate) fn replace_for_test(&self, bytes: Vec<u8>) {
            *self.secret.lock().unwrap() = Some(Zeroizing::new(bytes));
        }
    }
    impl SecretStore for MemoryStore {
        fn backend(&self) -> &'static str {
            "test memory"
        }
        fn read(&self) -> Result<Option<Zeroizing<Vec<u8>>>, StoreError> {
            if self.unavailable.load(Ordering::SeqCst) {
                Err(StoreError::Unavailable)
            } else {
                Ok(self.read_for_test())
            }
        }
        fn write(&self, secret: &[u8]) -> Result<(), StoreError> {
            if let Some(gate) = self.write_gate.lock().unwrap().clone() {
                gate.wait();
            }
            if self.unavailable.load(Ordering::SeqCst) {
                Err(StoreError::Unavailable)
            } else {
                self.replace_for_test(secret.to_vec());
                if self.write_reports_failure.load(Ordering::SeqCst) {
                    return Err(StoreError::Unavailable);
                }
                Ok(())
            }
        }
        fn delete(&self) -> Result<(), StoreError> {
            if self.unavailable.load(Ordering::SeqCst) || self.delete_fails.load(Ordering::SeqCst) {
                Err(StoreError::Unavailable)
            } else {
                *self.secret.lock().unwrap() = None;
                Ok(())
            }
        }
    }

    async fn wait_for_native_write(vault: &Vault) {
        let gate = vault.gate.clone();
        tokio::task::spawn_blocking(move || drop(gate.lock().unwrap()))
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn accepted_native_write_retains_the_current_account_secret() {
        let store = Arc::new(MemoryStore::default());
        let vault = Vault::with_store(store.clone());
        let (generation, _) = watch::channel(0);
        vault
            .write(
                Zeroizing::new(b"test-secret".to_vec()),
                generation.clone(),
                0,
            )
            .await
            .unwrap();
        wait_for_native_write(&vault).await;
        assert_eq!(*generation.borrow(), 0);
        assert_eq!(store.read_for_test().unwrap().as_slice(), b"test-secret");
    }

    #[tokio::test]
    async fn timed_out_native_write_is_deleted_without_revoking_the_account() {
        let store = Arc::new(MemoryStore::default());
        let gate = Arc::new(WriteGate::default());
        *store.write_gate.lock().unwrap() = Some(gate.clone());
        let mut vault = Vault::with_store(store.clone());
        vault.io_timeout = Duration::from_millis(30);
        let vault = Arc::new(vault);
        let (generation, _) = watch::channel(0);
        let client = vault.clone();
        let write_generation = generation.clone();
        let write = tokio::spawn(async move {
            client
                .write(Zeroizing::new(b"test-secret".to_vec()), write_generation, 0)
                .await
        });
        tokio::time::timeout(Duration::from_secs(2), gate.entered.notified())
            .await
            .unwrap();
        let result = write.await.unwrap();
        gate.release();
        wait_for_native_write(&vault).await;
        assert_eq!(result.unwrap_err().code(), "vault_unavailable");
        assert_eq!(*generation.borrow(), 0);
        assert!(store.read_for_test().is_none());
    }

    #[tokio::test]
    async fn aborted_native_write_is_deleted_without_revoking_the_account() {
        let store = Arc::new(MemoryStore::default());
        let gate = Arc::new(WriteGate::default());
        *store.write_gate.lock().unwrap() = Some(gate.clone());
        let vault = Arc::new(Vault::with_store(store.clone()));
        let (generation, _) = watch::channel(0);
        let client = vault.clone();
        let write_generation = generation.clone();
        let write = tokio::spawn(async move {
            client
                .write(Zeroizing::new(b"test-secret".to_vec()), write_generation, 0)
                .await
        });
        tokio::time::timeout(Duration::from_secs(2), gate.entered.notified())
            .await
            .unwrap();
        write.abort();
        let result = write.await;
        gate.release();
        wait_for_native_write(&vault).await;
        assert!(result.unwrap_err().is_cancelled());
        assert_eq!(*generation.borrow(), 0);
        assert!(store.read_for_test().is_none());
    }

    #[tokio::test]
    async fn dropping_write_after_native_io_completes_removes_unaccepted_secret() {
        use std::future::Future;
        use std::task::{Context, Waker};

        let store = Arc::new(MemoryStore::default());
        let vault = Vault::with_store(store.clone());
        let (generation, _) = watch::channel(0);
        let mut write = Box::pin(vault.write(
            Zeroizing::new(b"test-secret".to_vec()),
            generation.clone(),
            0,
        ));
        // The worker takes this gate first, so it cannot answer before the first
        // poll returns. Polling never takes it.
        let held = vault.gate.lock().unwrap();
        assert!(
            write
                .as_mut()
                .poll(&mut Context::from_waker(Waker::noop()))
                .is_pending()
        );
        drop(held);
        // Leave the async result unpolled until native I/O has finished. A
        // cancellation in this handoff window must still remove the secret.
        tokio::time::timeout(Duration::from_secs(2), async {
            while !vault.status(false).stored {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        drop(write);
        wait_for_native_write(&vault).await;
        assert_eq!(*generation.borrow(), 0);
        assert!(store.read_for_test().is_none());
    }

    #[tokio::test]
    async fn revoked_account_native_write_is_deleted_and_cannot_be_adopted() {
        let store = Arc::new(MemoryStore::default());
        let gate = Arc::new(WriteGate::default());
        *store.write_gate.lock().unwrap() = Some(gate.clone());
        let vault = Arc::new(Vault::with_store(store.clone()));
        let (generation, _) = watch::channel(0);
        let client = vault.clone();
        let write_generation = generation.clone();
        let write = tokio::spawn(async move {
            client
                .write(Zeroizing::new(b"test-secret".to_vec()), write_generation, 0)
                .await
        });
        tokio::time::timeout(Duration::from_secs(2), gate.entered.notified())
            .await
            .unwrap();
        generation.send_replace(1);
        gate.release();
        assert_eq!(write.await.unwrap().unwrap_err().code(), "session_revoked");
        assert_eq!(*generation.borrow(), 1);
        assert!(store.read_for_test().is_none());
    }

    // ---- Seal ----

    /// A private directory of its own for one test, removed afterwards.
    pub(crate) struct PrivateDir(PathBuf);
    impl PrivateDir {
        pub(crate) fn new() -> Self {
            let path = std::env::temp_dir().join(format!("rivian-seal-{}", nonce().unwrap()));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn seal(&self) -> PathBuf {
            self.0.join("remembered-session.seal")
        }
        fn aside(&self) -> PathBuf {
            self.0.with_extension("aside")
        }
        /// Put a file where the directory was. Unlike permission bits, this
        /// also stops a test that runs as root.
        pub(crate) fn block(&self) {
            std::fs::rename(&self.0, self.aside()).unwrap();
            std::fs::write(&self.0, b"").unwrap();
        }
        pub(crate) fn unblock(&self) {
            std::fs::remove_file(&self.0).unwrap();
            std::fs::rename(self.aside(), &self.0).unwrap();
        }
    }
    impl Drop for PrivateDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
            let _ = std::fs::remove_dir_all(&self.0);
            let _ = std::fs::remove_dir_all(self.aside());
        }
    }

    /// Unique per call, which is all these tests need; hosts supply a random one.
    fn nonce() -> std::io::Result<String> {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let started = std::time::SystemTime::UNIX_EPOCH.elapsed().unwrap();
        Ok(format!(
            "{:032x}{:016x}{:016x}",
            started.as_nanos(),
            std::process::id(),
            NEXT.fetch_add(1, Ordering::SeqCst)
        ))
    }

    /// The store a phone uses, over the in-memory store.
    pub(crate) fn sealed(store: &Arc<MemoryStore>, directory: &PrivateDir) -> Arc<dyn SecretStore> {
        guarded(store.clone(), Some(Seal::new(&directory.0, nonce)), true)
    }

    const FIRST: &[u8] = br#"{"user_session":"first-secret","version":1}"#;
    const SECOND: &[u8] = br#"{"user_session":"second-secret","version":1}"#;

    fn restored(store: &Arc<dyn SecretStore>) -> Option<Vec<u8>> {
        store
            .read()
            .ok()
            .expect("the store is available")
            .map(|secret| secret.to_vec())
    }

    #[test]
    fn a_sealed_session_is_restored_and_the_seal_holds_only_a_random_value() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        assert_eq!(restored(&store).as_deref(), Some(FIRST));
        // A later launch reads the same seal from the disk.
        assert_eq!(
            restored(&sealed(&memory, &directory)).as_deref(),
            Some(FIRST)
        );

        let seal = std::fs::read_to_string(directory.seal()).unwrap();
        assert_eq!(seal.len(), 64);
        assert!(
            seal.bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
        );
        let files: Vec<_> = std::fs::read_dir(&directory.0).unwrap().collect();
        assert_eq!(files.len(), 1, "no temporary file remains");
        let stored: serde_json::Value =
            serde_json::from_slice(&memory.read_for_test().unwrap()).unwrap();
        assert_eq!(stored[SEAL_FIELD], seal);
    }

    #[tokio::test]
    async fn a_removed_session_stays_removed_when_the_platform_store_keeps_it() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        let kept = memory.read_for_test().unwrap();
        memory.delete_fails.store(true, Ordering::SeqCst);
        let vault = Vault::with_store(store.clone());
        vault.delete().await.unwrap();
        assert!(!directory.seal().exists());
        let status = vault.status(false);
        assert_eq!((status.stored, status.error), (false, None));
        assert!(memory.read_for_test().is_some(), "the entry was kept");
        assert!(restored(&store).is_none());
        // The platform brings the old file back after a restart.
        memory.replace_for_test(kept.to_vec());
        assert!(restored(&sealed(&memory, &directory)).is_none());
        // Removing again is a clean "nothing stored".
        vault.delete().await.unwrap();
    }

    #[tokio::test]
    async fn removal_fails_and_can_be_retried_when_the_seal_cannot_be_removed() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        let vault = Vault::with_store(store.clone());
        directory.block();
        assert!(store.delete().is_err());
        assert_eq!(
            vault.delete().await.unwrap_err().code(),
            "vault_delete_failed"
        );
        assert_eq!(vault.status(false).error, Some("vault_delete_failed"));
        // Nor may a read call the entry stale while the directory is gone.
        assert!(store.read().is_err());
        directory.unblock();
        assert_eq!(restored(&store).as_deref(), Some(FIRST));
        vault.delete().await.unwrap();
        assert!(restored(&store).is_none());
    }

    #[test]
    fn a_session_whose_seal_is_missing_unreadable_or_different_is_not_restored() {
        let other = nonce().unwrap();
        let too_long = "a".repeat(65);
        for seal in [
            None,
            Some(""),
            Some("not hexadecimal"),
            Some(&*too_long),
            Some(&*other),
        ] {
            let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
            let store = sealed(&memory, &directory);
            assert!(store.write(FIRST).is_ok());
            match seal {
                Some(seal) => std::fs::write(directory.seal(), seal).unwrap(),
                None => std::fs::remove_file(directory.seal()).unwrap(),
            }
            assert!(restored(&store).is_none(), "{seal:?}");
            assert!(
                memory.read_for_test().is_none(),
                "stale entry kept: {seal:?}"
            );
        }
        // Nor is an entry that names no seal, or is not a session at all.
        for entry in [FIRST, b"not json"] {
            let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
            let store = sealed(&memory, &directory);
            assert!(store.write(FIRST).is_ok());
            memory.replace_for_test(entry.to_vec());
            assert!(restored(&store).is_none());
            assert!(memory.read_for_test().is_none());
        }
    }

    #[test]
    fn a_save_without_a_seal_fails_and_leaves_the_store_alone() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        directory.block();
        assert!(store.write(FIRST).is_err());
        assert!(memory.read_for_test().is_none());
        directory.unblock();

        for broken in [
            (|| Err(std::io::Error::other("no random source"))) as NonceSource,
            || Ok("short".to_owned()),
        ] {
            let store = guarded(memory.clone(), Some(Seal::new(&directory.0, broken)), true);
            assert!(store.write(FIRST).is_err());
            assert!(memory.read_for_test().is_none());
            assert!(!directory.seal().exists());
        }
    }

    #[test]
    fn the_private_directory_must_be_a_directory() {
        let directory = PrivateDir::new();
        assert!(require_directory(&directory.0).is_ok());
        assert!(sync_directory(&directory.0).is_ok());
        let file = directory.0.join("file");
        std::fs::write(&file, b"").unwrap();
        for path in [file, directory.0.join("missing")] {
            assert!(require_directory(&path).is_err());
            assert!(sync_directory(&path).is_err());
            let seal = Seal::new(&path, nonce);
            assert!(seal.remove().is_err());
            assert!(seal.replace().is_err());
        }
    }

    #[test]
    fn a_failed_save_leaves_nothing_to_restore() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        memory.write_reports_failure.store(true, Ordering::SeqCst);
        assert!(store.write(FIRST).is_err());
        assert!(memory.read_for_test().is_some(), "the entry was kept");
        assert!(!directory.seal().exists());
        assert!(restored(&store).is_none());
    }

    #[test]
    fn an_unconfirmed_removal_is_not_reported_as_nothing_stored() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        let mut seal = Seal::new(&directory.0, nonce);
        seal.sync = |_| Err(std::io::Error::other("not synced"));
        let unsynced = guarded(memory.clone(), Some(seal), true);
        // The seal is there, so reading it needs no confirmation.
        assert_eq!(restored(&unsynced).as_deref(), Some(FIRST));
        // The seal goes, but that may not have reached the disk. A second
        // removal and a read must not call it done either.
        assert!(unsynced.delete().is_err());
        assert!(!directory.seal().exists());
        assert!(unsynced.delete().is_err());
        assert!(unsynced.read().is_err());
        assert!(memory.read_for_test().is_some());
        // Once the directory can be synced, both are.
        assert!(restored(&store).is_none());
        assert!(store.delete().is_ok());
    }

    #[test]
    fn a_save_whose_directory_cannot_be_synced_never_reaches_the_store() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        assert!(sealed(&memory, &directory).write(FIRST).is_ok());
        let entry = memory.read_for_test().unwrap();
        let first = std::fs::read(directory.seal()).unwrap();
        let mut seal = Seal::new(&directory.0, nonce);
        seal.sync = |_| Err(std::io::Error::other("not synced"));
        let unsynced = guarded(memory.clone(), Some(seal), true);
        assert!(unsynced.write(SECOND).is_err());
        // The new seal was in place before the sync, and the store was left alone.
        assert_ne!(std::fs::read(directory.seal()).unwrap(), first);
        assert_eq!(*memory.read_for_test().unwrap(), *entry);
    }

    /// Linux refuses to sync `/dev/null`, so a new seal written through it gets
    /// as far as the sync of the file and no further.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_save_whose_seal_cannot_be_synced_replaces_neither_seal_nor_entry() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        let pending = Seal::new(&directory.0, nonce).pending;
        std::os::unix::fs::symlink("/dev/null", &pending).unwrap();
        assert!(store.write(SECOND).is_err());
        assert!(pending.is_symlink(), "the unsynced file became the seal");
        assert_eq!(restored(&store).as_deref(), Some(FIRST));

        std::fs::remove_file(pending).unwrap();
        assert!(store.write(SECOND).is_ok());
    }

    /// Linux refuses to sync `/proc` as well, and no seal is ever there, so what
    /// fails is the sync that a real removal and a real read end with.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_directory_that_cannot_be_synced_confirms_no_removal() {
        let directory = Path::new("/proc");
        assert!(require_directory(directory).is_ok());
        assert!(sync_directory(directory).is_err());
        let seal = Seal::new(directory, nonce);
        assert!(seal.remove().is_err());
        assert!(seal.read().is_err());
    }

    /// A looser mode shows here only if the process umask lets the extra bits
    /// through: 0o644 would fail this under umask 022 and pass under 077.
    #[cfg(unix)]
    #[test]
    fn only_the_owner_may_read_or_write_the_seal_file() {
        use std::os::unix::fs::PermissionsExt;
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        for session in [FIRST, SECOND] {
            assert!(store.write(session).is_ok());
            let mode = std::fs::metadata(directory.seal()).unwrap().permissions();
            assert_eq!(mode.mode() & 0o777, 0o600);
        }
    }

    #[test]
    fn a_save_refuses_a_repeated_nonce() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let constant: NonceSource = || Ok("a".repeat(64));
        let store = guarded(
            memory.clone(),
            Some(Seal::new(&directory.0, constant)),
            true,
        );
        assert!(store.write(FIRST).is_ok());
        assert!(store.write(SECOND).is_err());
        assert_eq!(restored(&store).as_deref(), Some(FIRST));
    }

    #[test]
    fn a_second_save_makes_the_first_session_unusable() {
        let (memory, directory) = (Arc::new(MemoryStore::default()), PrivateDir::new());
        let store = sealed(&memory, &directory);
        assert!(store.write(FIRST).is_ok());
        let first = memory.read_for_test().unwrap();
        let seal = std::fs::read(directory.seal()).unwrap();
        assert!(store.write(SECOND).is_ok());
        assert_ne!(std::fs::read(directory.seal()).unwrap(), seal);
        assert_eq!(restored(&store).as_deref(), Some(SECOND));
        // The second write never reached the disk, so a restart finds the first.
        memory.replace_for_test(first.to_vec());
        assert!(restored(&store).is_none());
    }

    #[test]
    fn only_android_needs_a_private_directory() {
        let memory = Arc::new(MemoryStore::default());
        let desktop = guarded(memory.clone(), None, false);
        assert!(desktop.write(FIRST).is_ok());
        assert_eq!(memory.read_for_test().unwrap().as_slice(), FIRST);
        assert_eq!(restored(&desktop).as_deref(), Some(FIRST));

        let android = guarded(memory.clone(), None, true);
        assert!(android.read().is_err());
        assert!(android.write(SECOND).is_err());
        assert!(android.delete().is_err());
        assert_eq!(memory.read_for_test().unwrap().as_slice(), FIRST);

        assert!(desktop.delete().is_ok());
        assert!(memory.read_for_test().is_none());
        // Without a seal the platform store's own answer still decides.
        memory.delete_fails.store(true, Ordering::SeqCst);
        assert!(desktop.delete().is_err());
    }
}
