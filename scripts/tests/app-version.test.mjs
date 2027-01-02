import assert from 'node:assert/strict';
import { test } from 'node:test';
import { androidVersionCode, readSharedVersion, sharedVersion } from '../lib/app-version.mjs';
import { root } from '../lib/process.mjs';

const files = {
  workspace: '[workspace]\nmembers = []\n\n[workspace.package]\nedition = "2024"\nversion = "0.2.0"\n\n[workspace.dependencies]\nserde = "1"\n',
  crate: '[package]\nname = "rivian-mobile"\nversion = "0.2.0"\n\n[dependencies]\n',
  tauri: '{ "version": "0.2.0" }',
};

test('the workspace, the mobile crate and the Android package have one version', () => {
  assert.equal(sharedVersion(files), '0.2.0');
  const all = /These files must carry the same version: Cargo\.toml has .+, mobile\/Cargo\.toml has .+, mobile\/tauri\.conf\.json has .+\.$/;
  for (const name of Object.keys(files)) {
    assert.throws(() => sharedVersion({ ...files, [name]: files[name].replace('0.2.0', '0.3.0') }), all, name);
  }
  // Without this entry the Tauri CLI writes no version and Gradle falls back to 1.0.
  assert.throws(() => sharedVersion({ ...files, tauri: '{}' }), /mobile\/tauri\.conf\.json has none/);
  // A version of another table is not the version of the package.
  assert.throws(() => sharedVersion({ ...files, crate: '[package]\nname = "x"\n\n[other]\nversion = "0.2.0"\n' }), /mobile\/Cargo\.toml has none/);
  assert.throws(() => sharedVersion({ workspace: '', crate: '', tauri: '{}' }), /Cargo\.toml has none/);
});

test('the files of this repository agree', () => assert.match(readSharedVersion(root), /^\d+\.\d+\.\d+$/));

test('the version code follows the rule of the Tauri CLI and is never shared by two versions', () => {
  assert.equal(androidVersionCode('0.2.0'), 2000);
  assert.equal(androidVersionCode('1.12.3'), 1_012_003);
  for (const version of ['0.1000.0', '0.0.1000', '2100.0.0', '0.2', '0.2.0-beta.1']) assert.throws(() => androidVersionCode(version), /no distinct Android version code/, version);
});
