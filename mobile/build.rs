// The fixed command set is shared with the crate so the access-control
// manifest, the handler list and the capability file cannot drift apart.
include!("src/command_names.rs");

fn main() {
    println!("cargo:rerun-if-changed=src/command_names.rs");
    println!("cargo:rerun-if-env-changed=RIVIAN_SOURCE_REVISION");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
