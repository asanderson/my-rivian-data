import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect, declaredLicense, lockedRegistryPackages, noticesIndex } from '../lib/android-notices.mjs';

const lock = (entries) => entries.map(([name, version]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}`).join('\n');

test('notices list every locked registry package and never invent a license', () => {
  const packages = lockedRegistryPackages(lock([['rivian-app', '0.2.0'], ['zeroize', '1.9.2'], ['aes', '0.8.4']]));
  assert.deepEqual(packages, [{ name: 'aes', version: '0.8.4' }, { name: 'zeroize', version: '1.9.2' }]);
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense = "MIT OR Apache-2.0"\n\n[dependencies.b]\nlicense = "wrong"\n'), 'MIT OR Apache-2.0');
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense-file = "LICENSE"\n'), 'See license file');
  assert.equal(declaredLicense('[package]\nname = "a"\n'), 'Not declared');
  const index = noticesIndex([{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 2 }, { name: 'ndk', version: '0.9.0', license: 'MIT OR Apache-2.0', files: 0 }]);
  assert.match(index, /\| aes \| 0\.8\.4 \| MIT OR Apache-2\.0 \| \[files\]\(dependency-licenses\/aes-0\.8\.4\/\) \|/);
  assert.match(index, /\| ndk \| 0\.9\.0 \| MIT OR Apache-2\.0 \| none published in the archive \|/);
});

test('checking notices never writes and reports license files that are not checked in', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    const registry = path.join(work, 'registry'), licenseRoot = path.join(work, 'licenses');
    mkdirSync(path.join(registry, 'aes-0.8.4'), { recursive: true });
    mkdirSync(licenseRoot);
    writeFileSync(path.join(registry, 'aes-0.8.4/Cargo.toml'), '[package]\nname = "aes"\nlicense = "MIT OR Apache-2.0"\n');
    writeFileSync(path.join(registry, 'aes-0.8.4/LICENSE-MIT'), 'synthetic license text\n');
    writeFileSync(path.join(registry, 'aes-0.8.4/README.md'), 'not a notice file\n');
    const lockText = lock([['aes', '0.8.4']]);
    assert.throws(() => collect({ lockText, registry, licenseRoot, write: false }), /aes-0\.8\.4 are not checked in/);
    assert.deepEqual(readdirSync(licenseRoot), []);
    assert.deepEqual(collect({ lockText, registry, licenseRoot }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.deepEqual(readdirSync(path.join(licenseRoot, 'aes-0.8.4')), ['LICENSE-MIT']);
    assert.deepEqual(collect({ lockText, registry, licenseRoot, write: false }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.throws(() => collect({ lockText: lock([['zeroize', '1.9.2']]), registry, licenseRoot }), /Missing registry source for zeroize 1\.9\.2/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});
