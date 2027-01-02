//! Reviewed-document admission and confirmed vehicle changes.

use super::{Admission, AppService, ErrorKind, Moment, ServiceError, Session, random_secret};
use crate::confirmations::Confirmations;
use serde_json::{Value, json};

impl<H> AppService<H> {
    /// The session's confirmations without those that have expired by the
    /// limits this service applies. Every issue and every use goes through it.
    pub(crate) fn current_confirmations<'a>(
        &self,
        session: &'a mut Session<H>,
        now: Moment,
    ) -> &'a mut Confirmations {
        session
            .confirmations
            .drop_older(|issued| self.between(issued, now));
        &mut session.confirmations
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
        self.release(
            admission,
            client.check_vehicle_access_at_epoch(vehicle, epoch),
        )
        .await?;
        let id = random_secret().map_err(|_| ServiceError::internal())?;
        let mut state = self.lock()?;
        let session = state
            .session
            .as_mut()
            .filter(|session| session.id == admission.session)
            .ok_or_else(ServiceError::unauthorized)?;
        let now = Moment::now();
        if !self.current_confirmations(session, now).issue(
            id.clone(),
            operation_id.to_owned(),
            variables.clone(),
            epoch,
            now,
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
            let session = state
                .session
                .as_mut()
                .filter(|session| session.id == admission.session)
                .ok_or_else(ServiceError::unauthorized)?;
            let now = Moment::now();
            self.current_confirmations(session, now)
                .consume(confirmation_id, epoch, now.monotonic)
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
                unknown_outcome(error.code()).unwrap_or_else(|| ServiceError::from_upstream(error))
            })?;
        self.still_open(admission)?;
        Ok(json!({"mode": "live", "data": data}))
    }
}

/// Native failures after which a sent change may still have taken effect. They
/// share one answer, so the owner checks before trying again. `None` leaves any
/// other failure to `ServiceError::from_upstream`.
fn unknown_outcome(code: &str) -> Option<ServiceError> {
    matches!(
        code,
        "command_outcome_unknown"
            | "upstream_unavailable"
            | "upstream_error"
            | "upstream_schema"
            | "response_too_large"
    )
    .then(|| ServiceError::new(
        ErrorKind::Upstream,
        "command_outcome_unknown",
        "The change's outcome could not be confirmed. Check the vehicle name before preparing another change; it will not be retried automatically.",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failure_that_may_follow_a_sent_change_reports_an_unknown_outcome() {
        for code in [
            "command_outcome_unknown",
            "upstream_unavailable",
            "upstream_error",
            "upstream_schema",
            "response_too_large",
        ] {
            let error = unknown_outcome(code).unwrap_or_else(|| panic!("{code}"));
            assert_eq!(
                (error.status(), error.code()),
                (502, "command_outcome_unknown"),
                "{code}"
            );
        }
        for code in [
            "rate_limited",
            "account_auth_required",
            "session_revoked",
            "vehicle_not_owned",
            "invalid_input",
        ] {
            assert_eq!(unknown_outcome(code), None, "{code}");
        }
    }
}
