use crate::lifecycle::{Lifecycle, Visibility, follow};
use crate::{COMMANDS, Service, configure, install_and_open, private_dir};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager, WebviewWindow};
use tokio::sync::mpsc::unbounded_channel;

fn built() -> App<MockRuntime> {
    // The real configuration and capability file, so access control is enforced.
    configure(mock_builder())
        .build(tauri::generate_context!())
        .unwrap()
}

/// Start the app in the order the phone does.
fn start(service: Service) -> (App<MockRuntime>, WebviewWindow<MockRuntime>) {
    let app = built();
    install_and_open(app.handle(), service).unwrap();
    let window = app.get_webview_window("main").unwrap();
    (app, window)
}

/// Tauri creates configured windows before the setup hook runs, so the page
/// could invoke a command before the service exists.
#[test]
fn the_configuration_leaves_the_main_window_to_be_created_after_setup() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let windows = config["app"]["windows"].as_array().unwrap();
    assert_eq!(windows.len(), 1);
    assert_eq!(windows[0]["label"], "main");
    assert_eq!(windows[0]["create"], false);
}

#[test]
fn starting_installs_the_service_and_then_creates_the_main_window() {
    let app = built();
    assert!(app.get_webview_window("main").is_none());
    assert!(app.try_state::<Service>().is_none());
    install_and_open(app.handle(), Service::demo()).unwrap();
    assert!(app.try_state::<Service>().is_some());
    assert!(app.get_webview_window("main").is_some());
}

/// The page may invoke a command as soon as its window exists, so the probe
/// records what is managed at that moment, not once the start has returned.
#[test]
fn the_service_is_managed_before_the_window_exists() {
    let app = built();
    let seen = Arc::new(Mutex::new(None));
    let record = seen.clone();
    app.handle()
        .plugin(
            tauri::plugin::Builder::<MockRuntime>::new("probe")
                .on_webview_ready(move |webview| {
                    *record.lock().unwrap() = Some(webview.try_state::<Service>().is_some());
                })
                .build(),
        )
        .unwrap();
    install_and_open(app.handle(), Service::demo()).unwrap();
    assert_eq!(*seen.lock().unwrap(), Some(true));
}

#[test]
fn the_private_directory_is_created_and_a_failure_still_starts_the_app() {
    let name = rivian_app::random_secret().unwrap();
    let root = std::env::temp_dir().join(format!("rivian-mobile-{name}"));
    let wanted = root.join("data");
    assert_eq!(private_dir(Ok(wanted.clone())), Some(wanted.clone()));
    assert!(wanted.is_dir());
    assert_eq!(private_dir(Ok(wanted.clone())), Some(wanted.clone()));

    let file = root.join("file");
    std::fs::write(&file, b"").unwrap();
    assert_eq!(private_dir(Ok(file.join("data"))), None);
    assert_eq!(private_dir(Err(tauri::Error::UnknownPath)), None);
    std::fs::remove_dir_all(root).unwrap();
}

/// The phone's start runs only on a phone, so its choice of service is checked
/// in the source: a remembered sign-in there needs the private directory.
#[test]
fn live_mode_on_the_phone_uses_the_private_directory() {
    let source = include_str!("lib.rs");
    assert!(source.contains("private_dir(app.path().app_data_dir())"));
    assert!(source.contains("Some(directory) => Service::live_in(directory),"));
}

/// The origin Tauri serves the bundled interface from on this platform.
const LOCAL_ORIGIN: &str = if cfg!(any(windows, target_os = "android")) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

fn call(
    window: &WebviewWindow<MockRuntime>,
    command: &str,
    body: Option<Value>,
) -> Result<Value, Value> {
    call_from(window, LOCAL_ORIGIN, command, body)
}

fn call_from(
    window: &WebviewWindow<MockRuntime>,
    origin: &str,
    command: &str,
    body: Option<Value>,
) -> Result<Value, Value> {
    get_ipc_response(
        window,
        InvokeRequest {
            cmd: command.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: origin.parse().unwrap(),
            body: InvokeBody::Json(match body {
                Some(body) => json!({ "body": body }),
                None => json!({}),
            }),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|reply| reply.deserialize::<Value>().unwrap())
}

#[test]
fn every_listed_command_is_registered_and_capability_matches_the_list() {
    let (_app, window) = start(Service::demo());
    for command in COMMANDS {
        let reply = call(&window, command, Some(json!({})));
        let text = reply
            .as_ref()
            .map_or_else(Value::to_string, Value::to_string);
        assert!(
            !text.contains("not allowed") && !text.contains("not found"),
            "{command} is not registered or not granted: {text}"
        );
    }
    let unknown = call(&window, "read_token", None).unwrap_err().to_string();
    assert!(unknown.contains("not allowed"), "{unknown}");
    // Only the bundled interface may invoke commands; any other origin is refused.
    for origin in [
        "https://rivian.com",
        "https://example.invalid",
        "http://127.0.0.1:43127",
    ] {
        let refused = call_from(&window, origin, "catalog", None)
            .unwrap_err()
            .to_string();
        assert!(refused.contains("not allowed"), "{origin}: {refused}");
    }

    let capability: Value =
        serde_json::from_str(include_str!("../capabilities/main.json")).unwrap();
    let granted: Vec<String> = capability["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|permission| permission.as_str().unwrap().to_owned())
        .collect();
    let expected: Vec<String> = COMMANDS
        .iter()
        .map(|command| format!("allow-{}", command.replace('_', "-")))
        .collect();
    assert_eq!(granted, expected);
    assert_eq!(capability["windows"], json!(["main"]));
    assert_eq!(capability["local"], true);
    assert!(capability.get("remote").is_none());
}

#[test]
fn commands_need_a_local_session_and_sample_mode_never_signs_in() {
    let (_app, window) = start(Service::demo());
    let refused = call(&window, "catalog", None).unwrap_err();
    assert_eq!(refused["status"], 401);
    assert_eq!(refused["code"], "session_required");

    let session = call(&window, "local_session", None).unwrap();
    assert_eq!(session["mode"], "demo");
    // A reload recovers the same open session instead of replacing it.
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "demo"
    );
    assert_eq!(
        call(&window, "catalog", None)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        10
    );
    let vehicles = call(&window, "vehicles", None).unwrap();
    let vehicle = vehicles[0]["id"].as_str().unwrap();
    let state = call(
        &window,
        "execute",
        Some(json!({"operation_id": "vehicle-state", "variables": {"vehicle_id": vehicle}})),
    )
    .unwrap();
    assert_eq!(state["mode"], "demo");
    assert_eq!(state["data"]["synthetic"], true);

    let login = call(
        &window,
        "account_login",
        Some(json!({"email": "owner@example.com", "password": "not-a-real-password", "remember": true})),
    )
    .unwrap_err();
    assert_eq!(
        (login["status"].as_u64(), login["code"].as_str()),
        (Some(400), Some("demo_mode"))
    );
    for command in ["account", "account_vault", "telemetry_snapshot"] {
        assert_eq!(
            call(&window, command, None).unwrap_err()["code"],
            "demo_mode"
        );
    }
    let rename = json!({"operation_id": "rename-vehicle", "variables": {"vehicle_id": vehicle, "name": "Adventure truck"}});
    for (command, body) in [
        ("account_remember", json!({"remember": true})),
        ("account_otp", json!({"code": "123456"})),
        ("account_resend", json!({})),
        ("account_logout", json!({})),
        ("telemetry_start", json!({"vehicle_id": vehicle})),
        ("telemetry_stop", json!({})),
        ("prepare_command", rename),
        (
            "execute_command",
            json!({"confirmation_id": "0".repeat(64)}),
        ),
    ] {
        let refused = call(&window, command, Some(body)).unwrap_err();
        assert_eq!(refused["code"], "demo_mode", "{command}: {refused}");
    }
}

#[test]
fn bodies_are_strict_and_ending_a_session_revokes_earlier_access() {
    let (_app, window) = start(Service::demo());
    call(&window, "local_session", None).unwrap();
    let unknown_field = call(
        &window,
        "validate",
        Some(json!({"operation_id": "vehicle-state", "variables": {}, "url": "https://example.invalid"})),
    )
    .unwrap_err();
    assert_eq!(unknown_field["code"], "invalid_request");
    assert_eq!(
        call(&window, "end_session", Some(json!({"force": true}))).unwrap_err()["code"],
        "invalid_request"
    );

    let ended = call(&window, "end_session", Some(json!({}))).unwrap();
    assert_eq!(
        ended,
        json!({"state": "ended", "remembered_session_removed": true})
    );
    assert_eq!(
        call(&window, "vehicles", None).unwrap_err()["code"],
        "session_required"
    );
    // The owner may open a fresh local session without restarting the app.
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "demo"
    );
    assert!(call(&window, "vehicles", None).is_ok());
}

#[test]
fn live_mode_starts_signed_out_and_refuses_unconfirmed_changes() {
    let (_app, window) = start(Service::live_session_only());
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "live"
    );
    assert_eq!(
        call(&window, "account", None).unwrap()["state"],
        "signed_out"
    );
    assert_eq!(
        call(&window, "catalog", None)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        244
    );
    let bad = call(
        &window,
        "account_login",
        Some(json!({"email": "nope", "password": "x"})),
    )
    .unwrap_err();
    assert_eq!(bad["code"], "invalid_credentials");
    let rename = json!({"operation_id": "rename-vehicle", "variables": {"vehicle_id": "vehicle-1", "name": "Adventure truck"}});
    assert_eq!(
        call(&window, "execute", Some(rename)).unwrap_err()["code"],
        "confirmation_required"
    );
    let about = call(&window, "about", None).unwrap();
    assert_eq!(about["license"], "GPL-3.0-only");
    assert_eq!(about["version"], env!("CARGO_PKG_VERSION"));
}

/// The interface's About panel refuses a longer notices text.
const ABOUT_NOTICES_LIMIT: usize = 262_144;

#[test]
fn about_needs_no_session_and_its_notices_fit_the_about_panel() {
    let (_app, window) = start(Service::demo());
    let about = call(&window, "about", None).unwrap();
    let notices = about["notices"].as_str().unwrap();
    assert!(notices.starts_with("# Third-party notices for the Android app"));
    assert!(
        notices.len() <= ABOUT_NOTICES_LIMIT,
        "notices are {} bytes",
        notices.len()
    );
}

#[test]
fn the_content_security_policy_connects_only_to_the_bundle_and_the_bridge() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let policy = config["app"]["security"]["csp"].as_str().unwrap();
    let connect: Vec<&str> = policy
        .split(';')
        .map(str::trim)
        .filter(|directive| directive.split_whitespace().next() == Some("connect-src"))
        .collect();
    assert_eq!(connect, ["connect-src 'self' ipc: http://ipc.localhost"]);
    let network: Vec<&str> = policy
        .split([';', ' '])
        .filter(|source| source.starts_with("http") || source.starts_with("https"))
        .collect();
    assert_eq!(network, ["http://ipc.localhost"]);
}

// ---- Suspend and resume ----

/// Apply a run of window events in order, to the last one, without a window.
fn deliver(service: &Service, events: impl IntoIterator<Item = Visibility>) {
    let (sender, receiver) = unbounded_channel();
    for event in events {
        sender.send(event).unwrap();
    }
    drop(sender);
    tauri::async_runtime::block_on(follow(service.clone(), receiver));
}

/// The code a stream start is refused with. The tests have no account, so a
/// start always fails and never reaches Rivian.
fn start_refusal(service: &Service) -> &'static str {
    let (_, admission, ()) = service.authorize(|_| Ok(())).unwrap();
    tauri::async_runtime::block_on(service.telemetry_start(admission, "vehicle-1"))
        .unwrap_err()
        .code()
}

fn signed_out_service() -> Service {
    let service = Service::live_session_only();
    service.open_session(()).unwrap();
    service
}

#[test]
fn a_hidden_app_refuses_stream_starts_until_it_is_shown_again() {
    let service = signed_out_service();
    assert_ne!(start_refusal(&service), "telemetry_suspended");
    deliver(&service, [Visibility::Hidden]);
    assert_eq!(start_refusal(&service), "telemetry_suspended");
    deliver(&service, [Visibility::Shown]);
    assert_ne!(start_refusal(&service), "telemetry_suspended");
}

#[test]
fn a_burst_of_window_events_ends_in_the_state_of_the_last_one() {
    let alternating = [Visibility::Hidden, Visibility::Shown].into_iter().cycle();
    let service = signed_out_service();
    deliver(&service, alternating.clone().take(101));
    assert_eq!(start_refusal(&service), "telemetry_suspended");
    deliver(&service, alternating.take(100));
    assert_ne!(start_refusal(&service), "telemetry_suspended");
}

#[test]
fn the_installed_app_passes_window_events_to_the_service() {
    let (app, window) = start(Service::live_session_only());
    call(&window, "local_session", None).unwrap();
    let refused_as_suspended = || {
        let body = json!({"vehicle_id": "vehicle-1"});
        call(&window, "telemetry_start", Some(body)).unwrap_err()["code"] == "telemetry_suspended"
    };
    // Events are applied by a background task, so wait for each to land.
    let becomes = |suspended: bool| {
        (0..200).any(|_| {
            let reached = refused_as_suspended() == suspended;
            if !reached {
                std::thread::sleep(Duration::from_millis(10));
            }
            reached
        })
    };
    let lifecycle = app.state::<Lifecycle>();
    lifecycle.notify(Visibility::Hidden);
    assert!(becomes(true), "hiding the app did not suspend live updates");
    lifecycle.notify(Visibility::Shown);
    assert!(
        becomes(false),
        "showing the app did not resume live updates"
    );
}

/// Tauri compiles these window events for mobile targets only, so no host
/// build can run the handler. Its two arms and the call that forwards them are
/// checked in the source instead.
#[test]
fn both_mobile_window_events_are_forwarded() {
    let source = include_str!("lib.rs");
    for arm in [
        "tauri::WindowEvent::Suspended => Visibility::Hidden,",
        "tauri::WindowEvent::Resumed => Visibility::Shown,",
        "lifecycle.notify(visibility);",
    ] {
        assert!(
            source.contains(arm),
            "missing from the window handler: {arm}"
        );
    }
}
