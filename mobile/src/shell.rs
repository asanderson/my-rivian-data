//! Bridge to the Kotlin `ShellPlugin` in the app's own package. It reports how
//! the app was launched and closes the app; it exposes nothing to the interface.

use rivian_app::Mode;
use serde::Deserialize;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

const PACKAGE: &str = "org.myriviandata.app";

pub struct Shell<R: Runtime>(PluginHandle<R>);

#[derive(Deserialize)]
struct LaunchMode {
    mode: String,
}

impl<R: Runtime> Shell<R> {
    /// Read once at startup. An unknown answer stops the app instead of guessing.
    pub fn launch_mode(&self) -> Result<Mode, &'static str> {
        let reply: LaunchMode = self
            .0
            .run_mobile_plugin("launchMode", ())
            .map_err(|_| "The launch mode is unavailable.")?;
        match reply.mode.as_str() {
            "live" => Ok(Mode::Live),
            "demo" => Ok(Mode::Demo),
            _ => Err("The launch mode is not supported."),
        }
    }

    pub fn close_app(&self) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin::<()>("closeApp", ())
            .map_err(|_| "The app could not be closed.")
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("shell")
        .setup(|app, api| {
            let handle = api.register_android_plugin(PACKAGE, "ShellPlugin")?;
            app.manage(Shell(handle));
            Ok(())
        })
        .build()
}
