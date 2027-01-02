//! Sanitized, transport-neutral failures. Hosts map `ErrorKind` to their own
//! status representation; codes and messages are fixed strings, never upstream text.

use serde::{Serialize, Serializer, ser::SerializeStruct};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    Unauthorized,
    Forbidden,
    Invalid,
    RateLimited,
    Unavailable,
    Upstream,
    Internal,
}

impl ErrorKind {
    /// The HTTP status the desktop host returns and the UI already interprets.
    pub fn status(self) -> u16 {
        match self {
            Self::Unauthorized => 401,
            Self::Forbidden => 403,
            Self::Invalid => 400,
            Self::RateLimited => 429,
            Self::Unavailable => 503,
            Self::Upstream => 502,
            Self::Internal => 500,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ServiceError {
    kind: ErrorKind,
    code: &'static str,
    message: &'static str,
}

impl ServiceError {
    pub const fn new(kind: ErrorKind, code: &'static str, message: &'static str) -> Self {
        Self {
            kind,
            code,
            message,
        }
    }
    pub fn kind(&self) -> ErrorKind {
        self.kind
    }
    pub fn status(&self) -> u16 {
        self.kind.status()
    }
    pub fn code(&self) -> &'static str {
        self.code
    }
    pub fn message(&self) -> &'static str {
        self.message
    }

    pub fn unauthorized() -> Self {
        Self::new(
            ErrorKind::Unauthorized,
            "session_required",
            "Launch the application again to establish a local session.",
        )
    }
    pub fn forbidden() -> Self {
        Self::new(
            ErrorKind::Forbidden,
            "request_forbidden",
            "The request failed local security checks.",
        )
    }
    pub fn internal() -> Self {
        Self::new(
            ErrorKind::Internal,
            "internal_error",
            "The application could not complete this request.",
        )
    }
    pub fn invalid() -> Self {
        Self::new(
            ErrorKind::Invalid,
            "invalid_operation",
            "The operation or its variables are invalid or unavailable.",
        )
    }
    pub fn demo_mode() -> Self {
        Self::new(
            ErrorKind::Invalid,
            "demo_mode",
            "Rivian account access is unavailable in sample mode. Restart without --demo to sign in.",
        )
    }
    pub fn account_changed() -> Self {
        Self::new(
            ErrorKind::Unauthorized,
            "account_auth_required",
            "The account connection changed. Reconnect before trying again.",
        )
    }

    /// Native transport failures keep their fixed code and message.
    pub fn from_upstream(error: rivian_api::ApiError) -> Self {
        Self::from_native(error.code(), error.message())
    }

    /// The mapping of `from_upstream`. Only `rivian-api` can make its errors, so
    /// the tests give a code and message instead.
    fn from_native(code: &'static str, message: &'static str) -> Self {
        let kind = match code {
            "session_revoked" => return Self::account_changed(),
            "account_auth_required" => ErrorKind::Unauthorized,
            "rate_limited" | "login_throttled" => ErrorKind::RateLimited,
            "invalid_input"
            | "invalid_credentials"
            | "invalid_otp"
            | "mfa_required"
            | "mfa_expired"
            | "invalid_operation" => ErrorKind::Invalid,
            "vault_unavailable" => ErrorKind::Unavailable,
            "vehicle_not_owned" | "resource_not_owned" => ErrorKind::Forbidden,
            _ => ErrorKind::Upstream,
        };
        Self::new(kind, code, message)
    }
}

impl std::fmt::Display for ServiceError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.message)
    }
}
impl std::error::Error for ServiceError {}

/// In-process hosts return this shape to the interface in place of an HTTP status line.
impl Serialize for ServiceError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut row = serializer.serialize_struct("ServiceError", 3)?;
        row.serialize_field("status", &self.status())?;
        row.serialize_field("code", self.code)?;
        row.serialize_field("message", self.message)?;
        row.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vehicle_or_resource_the_account_does_not_own_is_forbidden() {
        for code in ["vehicle_not_owned", "resource_not_owned"] {
            let error = ServiceError::from_native(code, "Not on this account.");
            assert_eq!(
                (error.status(), error.code(), error.message()),
                (403, code, "Not on this account.")
            );
        }
    }

    #[test]
    fn every_other_native_failure_keeps_its_code_under_its_own_status() {
        for (code, status) in [
            ("account_auth_required", 401),
            ("rate_limited", 429),
            ("invalid_input", 400),
            ("vault_unavailable", 503),
            ("upstream_unavailable", 502),
            ("a_code_added_later", 502),
        ] {
            let error = ServiceError::from_native(code, "A fixed message.");
            assert_eq!(
                (error.status(), error.code(), error.message()),
                (status, code, "A fixed message.")
            );
        }
        // A revoked session is the one failure that gets another answer.
        assert_eq!(
            ServiceError::from_native("session_revoked", "A fixed message."),
            ServiceError::account_changed()
        );
    }
}
