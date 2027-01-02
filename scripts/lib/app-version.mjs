// One version for the desktop workspace, the mobile crate (shown in the About
// panel) and the Android package (written by the Tauri CLI from its configuration).
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The version all three files carry, or an error that names each one. */
export function sharedVersion({ workspace, crate, tauri }) {
  const versions = {
    'Cargo.toml': workspace.match(/^\[workspace\.package\]$(?:\r?\n(?!\[).*)*?\r?\nversion = "([^"]+)"/m)?.[1],
    'mobile/Cargo.toml': crate.match(/^\[package\]$(?:\r?\n(?!\[).*)*?\r?\nversion = "([^"]+)"/m)?.[1],
    'mobile/tauri.conf.json': JSON.parse(tauri).version,
  };
  const values = Object.values(versions);
  if (!values[0] || values.some(value => value !== values[0])) {
    throw new Error(`These files must carry the same version: ${Object.entries(versions).map(([file, value]) => `${file} has ${value ?? 'none'}`).join(', ')}.`);
  }
  return values[0];
}

export function readSharedVersion(root) {
  const read = file => readFileSync(path.join(root, file), 'utf8');
  return sharedVersion({ workspace: read('Cargo.toml'), crate: read('mobile/Cargo.toml'), tauri: read('mobile/tauri.conf.json') });
}

/**
 * The version code the Tauri CLI derives when the configuration sets none:
 * major * 1000000 + minor * 1000 + patch.
 */
export function androidVersionCode(version) {
  const [, major, minor, patch] = version.match(/^(\d+)\.(\d+)\.(\d+)$/) ?? [];
  // From 1000 on, two versions would share a code. Google Play's limit is 2100000000.
  if (major === undefined || Number(minor) > 999 || Number(patch) > 999 || Number(major) > 2099) {
    throw new Error(`Version ${version} has no distinct Android version code. Use MAJOR.MINOR.PATCH with minor and patch below 1000.`);
  }
  return Number(major) * 1_000_000 + Number(minor) * 1000 + Number(patch);
}
