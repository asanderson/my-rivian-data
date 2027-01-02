//! What the launcher entry decides: the mode, and the service that goes with it.

use crate::Service;
use rivian_app::Mode;
use std::path::PathBuf;

/// The mode named by the Kotlin shell. Anything but an exact name stops the
/// app instead of guessing.
pub fn mode(reply: &str) -> Result<Mode, &'static str> {
    match reply {
        "live" => Ok(Mode::Live),
        "demo" => Ok(Mode::Demo),
        _ => Err("The launch mode is not supported."),
    }
}

/// The service for a mode. Sample mode never asks for the private directory,
/// so it neither resolves nor creates one.
pub fn service(mode: Mode, private_dir: impl FnOnce() -> Option<PathBuf>) -> Service {
    match mode {
        Mode::Demo => Service::demo(),
        Mode::Live => match private_dir() {
            Some(directory) => Service::live_in(directory),
            None => Service::live(),
        },
    }
}
