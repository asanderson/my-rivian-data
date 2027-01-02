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

/// Counts down the bytes a body may still take and keeps none of them. The
/// first write past the limit fails, which stops serialization.
struct Remaining(usize);

impl std::io::Write for Remaining {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 = self
            .0
            .checked_sub(bytes.len())
            .ok_or(std::io::ErrorKind::FileTooLarge)?;
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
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
    if serde_json::to_writer(Remaining(MAX_BODY_BYTES), &body).is_err() {
        return Err(refused());
    }
    serde_json::from_value(body).map_err(|_| refused())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Write;

    fn body_of(bytes: usize) -> Value {
        let row = |text: String| json!({"operation_id": "a", "variables": text});
        let fixed = row(String::new()).to_string().len();
        // Escaped and multi-byte text counts as it is written, not as characters.
        let body = row(format!("\n\u{e9}{}", "v".repeat(bytes - fixed - 4)));
        assert_eq!(body.to_string().len(), bytes);
        body
    }

    #[test]
    fn a_body_at_the_limit_is_accepted_and_one_byte_more_is_refused() {
        assert!(parse::<OperationRequest>(body_of(MAX_BODY_BYTES)).is_ok());
        let refused = parse::<OperationRequest>(body_of(MAX_BODY_BYTES + 1));
        let refused = refused.err().unwrap();
        assert_eq!((refused.status(), refused.code()), (400, "invalid_request"));
    }

    #[test]
    fn measuring_stops_when_the_limit_is_passed() {
        let mut writer = Remaining(4);
        assert_eq!(writer.write(b"abc").unwrap(), 3);
        assert_eq!(writer.write(b"d").unwrap(), 1);
        assert!(writer.write(b"e").is_err());
        assert!(Remaining(4).write(b"abcde").is_err());
    }
}
