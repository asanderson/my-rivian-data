//! Live updates are foreground-only. Window events reach the shared service
//! through one ordered channel drained by one task, so a suspension and a
//! resumption take effect in the order they arrived, each run to completion.

use crate::Service;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

/// Whether the owner can see the interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Visibility {
    Hidden,
    Shown,
}

/// The sending end of the channel, kept in managed state.
pub struct Lifecycle(UnboundedSender<Visibility>);

impl Lifecycle {
    /// Start the one task that applies events to this service.
    pub fn start(service: Service) -> Self {
        let (sender, receiver) = unbounded_channel();
        tauri::async_runtime::spawn(follow(service, receiver));
        Self(sender)
    }

    /// Queue an event and return at once; window handlers must not block.
    pub fn notify(&self, visibility: Visibility) {
        // The task ends only when this sender is dropped.
        let _ = self.0.send(visibility);
    }
}

/// Apply events one at a time until the channel closes.
pub async fn follow(service: Service, mut events: UnboundedReceiver<Visibility>) {
    while let Some(visibility) = events.recv().await {
        match visibility {
            Visibility::Hidden => service.suspend_telemetry().await,
            Visibility::Shown => service.resume_telemetry().await,
        }
    }
}
