//! Which pages the app's window may show: only the bundled interface. A page
//! from anywhere else would fill an app that asks for account details, with no
//! address bar to tell it apart and no way back. Tauri's runtime lets through a
//! URL it cannot parse without asking this guard; the interface's own links all
//! parse, and a page from any other origin is still refused every command.

use tauri::Url;

/// Whether Tauri serves the bundled interface from an HTTP host name on this
/// platform. Elsewhere it uses a URL scheme of its own.
pub const HTTP_HOST: bool = cfg!(any(windows, target_os = "android"));

/// Whether `url` belongs to the one origin Tauri serves the bundled interface
/// from, given the platform's form and the window's `use_https_scheme` setting.
/// The configuration sets no `androidTauriProtocolHostname`, which would move
/// that origin and make this refuse the interface itself.
pub fn is_bundled_interface(url: &Url, http_host: bool, use_https_scheme: bool) -> bool {
    let (scheme, host) = match (http_host, use_https_scheme) {
        (true, true) => ("https", "tauri.localhost"),
        (true, false) => ("http", "tauri.localhost"),
        (false, _) => ("tauri", "localhost"),
    };
    url.scheme() == scheme
        && url.host_str() == Some(host)
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}
