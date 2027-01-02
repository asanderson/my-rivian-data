//! One-use, short-lived approval records bound to the native account generation.
use crate::Moment;
use serde_json::Value;
use std::time::{Duration, Instant};

const LIFETIME: Duration = Duration::from_secs(120);

pub(crate) struct Confirmation {
    pub id: String,
    pub operation_id: String,
    pub variables: Value,
    pub epoch: u64,
    pub expires: Instant,
    /// When the change was approved, on both clocks. See `drop_older`.
    issued: Moment,
}
#[derive(Default)]
pub(crate) struct Confirmations(Vec<Confirmation>);
impl Confirmations {
    pub fn issue(
        &mut self,
        id: String,
        operation_id: String,
        variables: Value,
        epoch: u64,
        now: Moment,
    ) -> bool {
        self.0.retain(|ticket| ticket.expires > now.monotonic);
        if self.0.len() >= 8 || self.0.iter().any(|ticket| ticket.id == id) {
            return false;
        }
        self.0.push(Confirmation {
            id,
            operation_id,
            variables,
            epoch,
            expires: now.monotonic + LIFETIME,
            issued: now,
        });
        true
    }
    pub fn consume(&mut self, id: &str, epoch: u64, now: Instant) -> Option<Confirmation> {
        let index = self.0.iter().position(|ticket| ticket.id == id)?;
        let ticket = self.0.remove(index);
        (ticket.epoch == epoch && ticket.expires > now).then_some(ticket)
    }
    /// Drop every approval that has reached its two minutes by the caller's
    /// measure of age, which may also count the time a device was asleep.
    pub fn drop_older(&mut self, age: impl Fn(Moment) -> Duration) {
        self.0.retain(|ticket| age(ticket.issued) < LIFETIME);
    }
    #[cfg(test)]
    pub fn issued_mut(&mut self) -> impl Iterator<Item = &mut Moment> {
        self.0.iter_mut().map(|ticket| &mut ticket.issued)
    }
    pub fn forget_epoch(&mut self, epoch: u64) {
        self.0.retain(|ticket| ticket.epoch != epoch);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::SystemTime;
    #[test]
    fn confirmation_runs_once_and_keeps_exact_variables() {
        let now = Moment::now();
        let mut book = Confirmations::default();
        let variables = json!({"vehicle_id":"vehicle-1","name":"Owner's truck"});
        assert!(book.issue(
            "nonce".into(),
            "rename-vehicle".into(),
            variables.clone(),
            3,
            now
        ));
        let ticket = book.consume("nonce", 3, now.monotonic).unwrap();
        assert_eq!(ticket.variables, variables);
        assert!(book.consume("nonce", 3, now.monotonic).is_none());
    }
    #[test]
    fn delayed_disconnect_preserves_a_newer_accounts_confirmations() {
        let now = Moment::now();
        let mut book = Confirmations::default();
        assert!(book.issue("older".into(), "rename-vehicle".into(), json!({}), 42, now));
        assert!(book.issue("newer".into(), "rename-vehicle".into(), json!({}), 43, now));
        book.forget_epoch(42);
        assert!(book.consume("older", 42, now.monotonic).is_none());
        assert!(book.consume("newer", 43, now.monotonic).is_some());
    }
    #[test]
    fn expiry_wrong_account_and_capacity_fail_closed() {
        let now = Moment::now();
        let mut book = Confirmations::default();
        assert!(book.issue("a".into(), "rename-vehicle".into(), json!({}), 3, now));
        assert!(book.consume("a", 4, now.monotonic).is_none());
        assert!(book.consume("a", 3, now.monotonic).is_none());
        assert!(book.issue("b".into(), "rename-vehicle".into(), json!({}), 3, now));
        assert!(
            book.consume("b", 3, now.monotonic + Duration::from_secs(120))
                .is_none()
        );
        for n in 0..8 {
            assert!(book.issue(n.to_string(), "rename-vehicle".into(), json!({}), 3, now));
        }
        assert!(!book.issue("excess".into(), "rename-vehicle".into(), json!({}), 3, now));
        assert!(book.issue(
            "renew".into(),
            "rename-vehicle".into(),
            json!({}),
            3,
            Moment {
                monotonic: now.monotonic + Duration::from_secs(120),
                ..now
            }
        ));
    }
    #[test]
    fn both_clocks_of_an_approval_come_from_the_callers_one_read() {
        // A wall time no clock would give now.
        let now = Moment {
            wall: SystemTime::UNIX_EPOCH,
            ..Moment::now()
        };
        let mut book = Confirmations::default();
        assert!(book.issue("a".into(), "rename-vehicle".into(), json!({}), 3, now));
        let issued = *book.issued_mut().next().unwrap();
        assert_eq!(
            (issued.monotonic, issued.wall),
            (now.monotonic, SystemTime::UNIX_EPOCH)
        );
    }
}
