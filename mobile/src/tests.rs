use crate::lifecycle::{Lifecycle, Visibility, follow};
use crate::navigation::{HTTP_HOST, is_bundled_interface};
use crate::{COMMANDS, Service, configure, install_and_open, launch, private_dir};
use rivian_app::Mode;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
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

// ---- Launch ----

#[test]
fn sample_mode_never_asks_for_the_private_directory() {
    let service = launch::service(Mode::Demo, || panic!("the directory was requested"));
    assert_eq!(service.mode(), Mode::Demo);
    assert_eq!(service.private_dir(), None);
}

#[test]
fn live_mode_uses_the_private_directory_when_there_is_one() {
    let service = launch::service(Mode::Live, || Some("/private/data".into()));
    assert_eq!(service.mode(), Mode::Live);
    assert_eq!(service.private_dir(), Some(Path::new("/private/data")));

    let without = launch::service(Mode::Live, || None);
    assert_eq!(without.mode(), Mode::Live);
    assert_eq!(without.private_dir(), None);
}

#[test]
fn only_the_two_exact_launch_modes_are_accepted() {
    assert_eq!(launch::mode("live"), Ok(Mode::Live));
    assert_eq!(launch::mode("demo"), Ok(Mode::Demo));
    for other in [
        "", " ", "Live", "LIVE", "Demo", " live", "live ", "demo\n", "sample", "null",
    ] {
        assert!(launch::mode(other).is_err(), "{other:?}");
    }
}

/// A source-text check: the Kotlin side cannot run here. Its launcher entry
/// names contain a dot; its mode names are the remaining constants.
#[test]
fn the_kotlin_source_names_exactly_the_accepted_launch_modes() {
    let source =
        include_str!("../gen/android/app/src/main/java/org/myriviandata/app/LaunchMode.kt");
    let constants: Vec<(&str, &str)> = source
        .lines()
        .filter_map(|line| line.trim().strip_prefix("const val ")?.split_once(" = "))
        .map(|(name, value)| (name, value.trim_matches('"')))
        .filter(|(_, value)| !value.contains('.'))
        .collect();
    assert_eq!(constants, [("LIVE", "live"), ("DEMO", "demo")]);
}

/// A source-text check: the phone's start runs only on a phone. It must hand
/// its real directory and the shell's answer to the functions tested above.
#[test]
fn the_phone_start_passes_its_private_directory_to_the_launch_decision() {
    let source = include_str!("lib.rs");
    assert!(source.contains("launch::service(mode, || private_dir(app.path().app_data_dir()))"));
    assert!(include_str!("shell.rs").contains("crate::launch::mode(&reply.mode)"));
}

#[test]
fn an_installed_service_counts_wall_clock_time() {
    let app = built();
    let service = Service::demo();
    assert!(!service.wall_clock_limits());
    install_and_open(app.handle(), service).unwrap();
    assert!(app.state::<Service>().wall_clock_limits());
}

// ---- Navigation ----

fn allowed(url: &str, http_host: bool, use_https_scheme: bool) -> bool {
    is_bundled_interface(&url.parse().unwrap(), http_host, use_https_scheme)
}

#[test]
fn the_window_may_show_only_the_bundled_interface() {
    // The HTTP host form without and with `use_https_scheme`, then the platforms
    // with a scheme of their own, where that setting changes nothing.
    let forms = [
        (true, false, "http://tauri.localhost"),
        (true, true, "https://tauri.localhost"),
        (false, false, "tauri://localhost"),
        (false, true, "tauri://localhost"),
    ];
    for (http_host, https, origin) in forms {
        for page in [
            "",
            "/",
            "/index.html",
            "/a/b?q=1#part",
            "/#https://rivian.com/",
        ] {
            let url = format!("{origin}{page}");
            assert!(allowed(&url, http_host, https), "{url}");
        }
        for (_, _, other) in forms.iter().filter(|form| form.2 != origin) {
            assert!(!allowed(other, http_host, https), "{other} for {origin}");
        }
        let (scheme, host) = origin.split_once("://").unwrap();
        for url in [
            format!("{scheme}://{host}:8080/"),
            format!("{scheme}://{host}@example.com/"),
            format!("{scheme}://user@{host}/"),
            format!("{scheme}://user:secret@{host}/"),
            format!("{scheme}://:secret@{host}/"),
            format!("{scheme}://{host}.example.com/"),
            format!("{scheme}://{host}./"),
            format!("{scheme}://evil{host}/"),
            format!("{scheme}://evil.{host}/"),
        ] {
            assert!(!allowed(&url, http_host, https), "{url}");
        }
        for url in [
            "http://tauri.localhost:8080/",
            "http://tauri.localhost@example.com/",
            "http://tauri.localhost.example.com/",
            "http://eviltauri.localhost/",
            "http://ipc.localhost/",
            "http://localhost/",
            "https://rivian.com/",
            "https://rivian.com/?next=http://tauri.localhost/",
            "about:blank",
            "data:text/html,x",
            "file:///etc/hosts",
            "file://tauri.localhost/",
            "intent://x",
            "javascript:alert(1)",
        ] {
            assert!(!allowed(url, http_host, https), "{url} for {origin}");
        }
    }
}

/// A source-text check: the mock runtime drops the navigation handler, so what
/// the window is built with can only be read from the source.
#[test]
fn the_source_builds_the_window_with_the_navigation_guard() {
    let source = include_str!("lib.rs");
    let (_, start) = source.split_once("pub fn install_and_open").unwrap();
    let (body, _) = start.split_once("\n}\n").unwrap();
    let code: String = body
        .lines()
        .filter(|line| !line.trim_start().starts_with("//"))
        .flat_map(str::split_whitespace)
        .collect();
    for part in [
        "letwindow=&app.config().app.windows[0];",
        "letuse_https_scheme=window.use_https_scheme;",
        ".on_navigation(move|url|{navigation::is_bundled_interface(url,navigation::HTTP_HOST,use_https_scheme)}).build()?;",
    ] {
        assert!(code.contains(part), "missing from install_and_open: {part}");
    }
}

/// The guard also sees the window's first page on a phone, so refusing that one
/// would leave the app blank.
#[test]
fn the_page_the_window_opens_with_is_allowed() {
    let (app, window) = start(Service::demo());
    let https = app.config().app.windows[0].use_https_scheme;
    let first: Url = window.url().unwrap();
    assert!(is_bundled_interface(&first, HTTP_HOST, https), "{first}");
    assert!(app.config().app.android_tauri_protocol_hostname.is_none());
}

// ---- Commands ----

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
    let (app, window) = start(Service::demo());
    let refused = call(&window, "catalog", None).unwrap_err();
    assert_eq!(refused["status"], 401);
    assert_eq!(refused["code"], "session_required");

    let session = call(&window, "local_session", None).unwrap();
    assert_eq!(session["mode"], "demo");
    // A reload recovers the same open session instead of replacing it.
    let opened = app.state::<Service>().admit().unwrap();
    assert_eq!(
        call(&window, "local_session", None).unwrap()["mode"],
        "demo"
    );
    assert_eq!(app.state::<Service>().admit().unwrap(), opened);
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

/// The commands that take no body. Every other command must have a body below.
const NO_BODY: [&str; 7] = [
    "about",
    "local_session",
    "catalog",
    "vehicles",
    "account",
    "account_vault",
    "telemetry_snapshot",
];

/// A complete body for each command that takes one.
fn complete_body(command: &str) -> Value {
    match command {
        "end_session" | "close_app" | "account_resend" | "account_logout" | "telemetry_stop" => {
            json!({})
        }
        "account_remember" => json!({"remember": true}),
        "account_login" => {
            json!({"email": "owner@example.com", "password": "not-a-real-password", "remember": true})
        }
        "account_otp" => json!({"code": "123456"}),
        "validate" | "execute" | "prepare_command" => {
            json!({"operation_id": "vehicle-state", "variables": {"vehicle_id": "demo-r1t-001"}})
        }
        "admit_document" => {
            json!({"endpoint": "gateway", "operation_name": "A", "document": "query A { a }", "variables": {}})
        }
        "execute_command" => json!({"confirmation_id": "0".repeat(64)}),
        "telemetry_start" => json!({"vehicle_id": "demo-r1t-001"}),
        other => panic!("{other} is a new command: give it a body here, or list it in NO_BODY"),
    }
}

#[test]
fn every_command_with_a_body_refuses_an_unknown_field() {
    // Which commands take a body is read from their signatures.
    let source = include_str!("commands.rs");
    let without: BTreeSet<&str> = COMMANDS
        .iter()
        .copied()
        .filter(|command| {
            let (_, rest) = source
                .split_once(&format!("fn {command}("))
                .or_else(|| source.split_once(&format!("fn {command}<")))
                .unwrap_or_else(|| panic!("{command} has no function"));
            !rest.split_once('{').unwrap().0.contains("body: Value")
        })
        .collect();
    assert_eq!(without, BTreeSet::from(NO_BODY));

    let (_app, window) = start(Service::demo());
    for command in COMMANDS.iter().filter(|command| !NO_BODY.contains(command)) {
        // An earlier command in the list may have ended the session.
        call(&window, "local_session", None).unwrap();
        let mut body = complete_body(command);
        body["unexpected"] = json!("value");
        let refused = call(&window, command, Some(body.clone())).unwrap_err();
        assert_eq!(
            (refused["status"].as_u64(), refused["code"].as_str()),
            (Some(400), Some("invalid_request")),
            "{command}: {refused}"
        );
        // Only the extra field was wrong with it.
        body.as_object_mut().unwrap().remove("unexpected");
        if let Err(refused) = call(&window, command, Some(body)) {
            assert_eq!(refused["code"], "demo_mode", "{command}: {refused}");
        }
    }
}

#[test]
fn closing_the_app_ends_the_local_session() {
    let (_app, window) = start(Service::demo());
    call(&window, "local_session", None).unwrap();
    assert!(call(&window, "vehicles", None).is_ok());
    assert_eq!(
        call(&window, "close_app", Some(json!({}))).unwrap(),
        json!({"state": "stopping"})
    );
    let refused = call(&window, "vehicles", None).unwrap_err();
    assert_eq!(
        (refused["status"].as_u64(), refused["code"].as_str()),
        (Some(401), Some("session_required"))
    );
}

/// Invoke a command that access control, and nothing later, must refuse.
fn refused_by_access_control(
    window: &WebviewWindow<MockRuntime>,
    origin: &str,
    command: &str,
) -> Result<(), String> {
    match call_from(window, origin, command, None) {
        Err(error) if error.to_string().contains("not allowed") => Ok(()),
        answer => Err(format!("{command} from {origin}: {answer:?}")),
    }
}

/// As `start`, with a stand-in for the phone's shell plugin that answers every
/// call, so that only access control can refuse one.
fn start_with_a_shell() -> (App<MockRuntime>, WebviewWindow<MockRuntime>) {
    let app = built();
    app.handle()
        .plugin(
            tauri::plugin::Builder::<MockRuntime>::new("shell")
                .invoke_handler(|invoke| {
                    invoke.resolver.resolve("reached");
                    true
                })
                .build(),
        )
        .unwrap();
    install_and_open(app.handle(), Service::demo()).unwrap();
    let window = app.get_webview_window("main").unwrap();
    (app, window)
}

#[test]
fn another_window_gets_no_command() {
    let (app, main) = start_with_a_shell();
    assert!(call(&main, "about", None).is_ok());
    let other = WebviewWindowBuilder::new(&app, "other", WebviewUrl::default())
        .build()
        .unwrap();
    for command in COMMANDS {
        refused_by_access_control(&other, LOCAL_ORIGIN, command).unwrap();
    }
}

#[test]
fn the_page_reaches_no_plugin_or_core_command() {
    let (_app, window) = start_with_a_shell();
    for command in [
        "plugin:shell|launchMode",
        "plugin:shell|closeApp",
        "plugin:event|listen",
        "plugin:event|emit",
        "plugin:app|version",
        "plugin:path|resolve_directory",
        "plugin:window|create",
        "plugin:window|close",
        "plugin:webview|create_webview_window",
        "plugin:webview|internal_toggle_devtools",
        "plugin:resources|close",
        "plugin:image|from_path",
    ] {
        refused_by_access_control(&window, LOCAL_ORIGIN, command).unwrap();
    }
}

#[test]
fn a_page_without_the_bundled_origin_gets_no_command() {
    let (_app, window) = start_with_a_shell();
    for origin in [
        "about:blank",
        "data:text/html,x",
        "file:///etc/hosts",
        "https://rivian.com",
    ] {
        for command in COMMANDS {
            refused_by_access_control(&window, origin, command).unwrap();
        }
    }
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

/// The whole policy, so that any change to it is made here too.
#[test]
fn the_content_security_policy_is_exactly_this_one() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let policy = config["app"]["security"]["csp"].as_str().unwrap();
    let directives: Vec<&str> = policy.split(';').map(str::trim).collect();
    assert_eq!(
        directives,
        [
            "default-src 'none'",
            "script-src 'self' 'wasm-unsafe-eval'",
            "style-src 'self'",
            "img-src 'self' data:",
            "font-src 'self'",
            // The bundle and the bridge to the native commands, nothing else.
            "connect-src 'self' ipc: http://ipc.localhost",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "base-uri 'none'",
            "form-action 'none'",
        ]
    );
    let security = config["app"]["security"].as_object().unwrap();
    let settings: Vec<&str> = security.keys().map(String::as_str).collect();
    assert_eq!(settings, ["capabilities", "csp"]);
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
