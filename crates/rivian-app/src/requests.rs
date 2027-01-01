//! Request bodies accepted by every host. Unknown fields are always rejected.

use crate::{ErrorKind, ServiceError};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// The desktop host applies this bound to the HTTP body; in-process hosts apply
/// it to the parsed value through [`parse`].
pub const MAX_BODY_BYTES: usize = 32 * 1024;

// These type names appear in the desktop host's 422 text for a body that is not
// an object, so they must keep these names.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EmptyRequest {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OtpRequest {
    pub code: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OperationRequest {
    pub operation_id: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RememberRequest {
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TelemetryRequest {
    pub vehicle_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentRequest {
    pub endpoint: String,
    pub operation_name: String,
    pub document: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConfirmationRequest {
    pub confirmation_id: String,
}

/// Strict, bounded decoding for hosts that receive an already-parsed value.
pub fn parse<T: DeserializeOwned>(body: Value) -> Result<T, ServiceError> {
    let refused = || {
        ServiceError::new(
            ErrorKind::Invalid,
            "invalid_request",
            "The request is not supported by this version of the app.",
        )
    };
    if serde_json::to_vec(&body).map_or(true, |bytes| bytes.len() > MAX_BODY_BYTES) {
        return Err(refused());
    }
    serde_json::from_value(body).map_err(|_| refused())
}
