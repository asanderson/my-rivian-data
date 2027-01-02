#![forbid(unsafe_code)]

//! Mobile host. The native core is linked into the app and reached through
//! in-process commands; there is no HTTP listener on the phone.

mod command_names;
mod commands;
// Only the Android start calls it; host builds reach it through tests.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
mod launch;
// Only the mobile window events feed it; host builds reach it through tests.
#[cfg_attr(not(mobile), allow(dead_code))]
mod lifecycle;
mod navigation;
#[cfg(target_os = "android")]
mod shell;
#[cfg(test)]
mod tests;

use lifecycle::Lifecycle;
#[cfg(mobile)]
use lifecycle::Visibility;
use rivian_app::AppService;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};

pub use command_names::COMMANDS;

/// The in-process host keeps no transport secrets with the local session.
pub type Service = AppService<()>;

/// Register the fixed command set and lifecycle hooks on any runtime.
pub fn configure<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(commands::Opening::default())
        .on_window_event(|window, event| {
            // Live updates are foreground-only: leaving the app stops the
            // stream, and returning allows the interface to start it again.
            #[cfg(mobile)]
            {
                let visibility = match event {
                    tauri::WindowEvent::Suspended => Visibility::Hidden,
                    tauri::WindowEvent::Resumed => Visibility::Shown,
                    _ => return,
                };
                if let Some(lifecycle) = window.try_state::<Lifecycle>() {
                    lifecycle.notify(visibility);
                }
            }
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::about,
            commands::local_session,
            commands::end_session,
            commands::close_app,
            commands::catalog,
            commands::vehicles,
            commands::account,
            commands::account_vault,
            commands::account_remember,
            commands::account_login,
            commands::account_otp,
            commands::account_resend,
            commands::account_logout,
            commands::validate,
            commands::execute,
            commands::admit_document,
            commands::prepare_command,
            commands::execute_command,
            commands::telemetry_snapshot,
            commands::telemetry_start,
            commands::telemetry_stop,
        ])
}

/// Hand the launch-fixed service to the commands, follow the window's
/// visibility and release native credentials on expiry even when the interface
/// stops asking. Every installed service also counts its session and
/// confirmation limits by the wall clock, which keeps running while the phone
/// sleeps.
pub fn install<R: Runtime>(app: &AppHandle<R>, service: Service) {
    let service = service.with_wall_clock_limits();
    app.manage(service.clone());
    app.manage(Lifecycle::start(service.clone()));
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        loop {
            interval.tick().await;
            service.expire_sessions();
        }
    });
}

/// The one start order: manage the service first, then create the window the
/// configuration describes (`create: false` keeps Tauri from doing it earlier),
/// so the page can never invoke a command before its service exists. The window
/// stays on the bundled interface: see `navigation` for what its guard refuses.
pub fn install_and_open<R: Runtime>(app: &AppHandle<R>, service: Service) -> tauri::Result<()> {
    install(app, service);
    let window = &app.config().app.windows[0];
    let use_https_scheme = window.use_https_scheme;
    tauri::WebviewWindowBuilder::from_config(app, window)?
        // The mock runtime drops this handler, so the tests see that it is set
        // here in the source only. They run its decision, `is_bundled_interface`.
        .on_navigation(move |url| {
            navigation::is_bundled_interface(url, navigation::HTTP_HOST, use_https_scheme)
        })
        .build()?;
    Ok(())
}

/// The app's private data directory, created if needed. Without one the app
/// still starts, and the owner can sign in without being remembered.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn private_dir(resolved: tauri::Result<PathBuf>) -> Option<PathBuf> {
    let directory = resolved.ok()?;
    std::fs::create_dir_all(&directory).ok()?;
    Some(directory)
}

#[cfg(target_os = "android")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    configure(tauri::Builder::default())
        .plugin(shell::init())
        .setup(|app| {
            // The launcher entry chose the mode before this process had an interface.
            let mode = app.state::<shell::Shell<tauri::Wry>>().launch_mode()?;
            let service = launch::service(mode, || private_dir(app.path().app_data_dir()));
            install_and_open(app.handle(), service)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("My Rivian Data could not start");
}
