//! Request bodies accepted by every host. Unknown fields are always rejected.

use crate::{ErrorKind, ServiceError};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// The desktop host applies this bound to the HTTP body; in-process hosts apply
/// it to the parsed value through [`parse`].
pub const MAX_BODY_BYTES: usize = 32 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Empty {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Login {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Otp {
    pub code: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Operation {
    pub operation_id: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Remember {
    pub remember: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Telemetry {
    pub vehicle_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub endpoint: String,
    pub operation_name: String,
    pub document: String,
    pub variables: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Confirmation {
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
