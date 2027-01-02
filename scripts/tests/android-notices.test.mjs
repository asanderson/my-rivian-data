import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect, collectNpm, declaredLicense, lockedNpmPackages, lockedRegistryPackages, noticesIndex, registrySourceDirectories } from '../lib/android-notices.mjs';
import { root } from '../lib/process.mjs';

const lock = (entries) => entries.map(([name, version]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}`).join('\n');

test('notices list every locked registry package and never invent a license', () => {
  const packages = lockedRegistryPackages(lock([['rivian-app', '0.2.0'], ['zeroize', '1.9.2'], ['aes', '0.8.4']]));
  assert.deepEqual(packages, [{ name: 'aes', version: '0.8.4' }, { name: 'zeroize', version: '1.9.2' }]);
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense = "MIT OR Apache-2.0"\n\n[dependencies.b]\nlicense = "wrong"\n'), 'MIT OR Apache-2.0');
  assert.equal(declaredLicense('[package]\nname = "a"\nlicense-file = "LICENSE"\n'), 'See license file');
  assert.equal(declaredLicense('[package]\nname = "a"\n'), 'Not declared');
  const index = noticesIndex([{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 2 }, { name: 'ndk', version: '0.9.0', license: 'MIT OR Apache-2.0', files: 0 }], []);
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
    assert.throws(() => collect({ lockText, registries: [registry], licenseRoot, write: false }), /aes-0\.8\.4 are not checked in/);
    assert.deepEqual(readdirSync(licenseRoot), []);
    assert.deepEqual(collect({ lockText, registries: [registry], licenseRoot }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.deepEqual(readdirSync(path.join(licenseRoot, 'aes-0.8.4')), ['LICENSE-MIT']);
    assert.deepEqual(collect({ lockText, registries: [registry], licenseRoot, write: false }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.throws(() => collect({ lockText: lock([['zeroize', '1.9.2']]), registries: [registry], licenseRoot }), /Missing registry source for zeroize 1\.9\.2/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('packages are sorted by code units, whatever the locale', () => {
  const packages = lockedRegistryPackages(lock([['b', '1.0.0'], ['a_b', '1.0.0'], ['a-b', '10.0.0'], ['a-b', '2.0.0'], ['ab', '1.0.0'], ['B', '1.0.0'], ['a', '1.0.0']]));
  assert.deepEqual(packages.map(row => `${row.name} ${row.version}`),
    ['B 1.0.0', 'a 1.0.0', 'a-b 10.0.0', 'a-b 2.0.0', 'a_b 1.0.0', 'ab 1.0.0', 'b 1.0.0']);
});

test('every registry directory is searched in a fixed order', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    assert.throws(() => registrySourceDirectories(work), /registry sources are missing/);
    const source = path.join(work, 'registry/src'), licenseRoot = path.join(work, 'licenses');
    for (const [index, name, license] of [['index.crates.io-2', 'aes-0.8.4', 'wrong'], ['index.crates.io-1', 'aes-0.8.4', 'MIT'], ['index.crates.io-2', 'zeroize-1.9.2', 'Apache-2.0'], ['other.example-0', 'aes-0.8.4', 'wrong']]) {
      mkdirSync(path.join(source, index, name), { recursive: true });
      writeFileSync(path.join(source, index, name, 'Cargo.toml'), `[package]\nlicense = "${license}"\n`);
    }
    const registries = registrySourceDirectories(work);
    assert.deepEqual(registries, ['index.crates.io-1', 'index.crates.io-2'].map(name => path.join(source, name)));
    const rows = collect({ lockText: lock([['zeroize', '1.9.2'], ['aes', '0.8.4']]), registries, licenseRoot });
    assert.deepEqual(rows.map(row => [row.name, row.license]), [['aes', 'MIT'], ['zeroize', 'Apache-2.0']]);
    assert.throws(() => collect({ lockText: lock([['missing', '1.0.0']]), registries, licenseRoot }), /Missing registry source for missing 1\.0\.0/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});

const npmLock = (packages) => JSON.stringify({ packages: { '': { name: 'project', version: '0.2.0' }, ...Object.fromEntries(
  Object.entries(packages).map(([name, entry]) => [`node_modules/${name}`, { resolved: `https://registry.npmjs.org/${name}.tgz`, ...entry }])) } });
const tool = {
  '@example/tool-win32': { version: '1.2.3', license: 'MIT', optional: true, os: ['win32'] },
  '@example/tool': { version: '1.2.3', license: 'MIT', optionalDependencies: { '@example/tool-win32': '1.2.3', '@example/tool-linux': '1.2.3' } },
  '@example/tool-linux': { version: '1.2.3', license: 'MIT', optional: true, os: ['linux'] },
};

test('npm notices retain the tool license once and never depend on the installed platform package', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    const modules = path.join(work, 'node_modules'), licenseRoot = path.join(work, 'licenses');
    const options = { lockText: npmLock(tool), modules, licenseRoot };
    // Neither mode invents a notice: writing needs the package, checking needs its retained files.
    assert.throws(() => collectNpm(options), /@example\/tool 1\.2\.3 is not installed.*npm ci --prefix mobile/);
    assert.throws(() => collectNpm({ ...options, write: false }), /npm-example-tool-1\.2\.3 are not checked in/);
    const installed = path.join(modules, '@example/tool');
    mkdirSync(installed, { recursive: true });
    writeFileSync(path.join(installed, 'package.json'), '{"version":"1.2.2"}');
    writeFileSync(path.join(installed, 'LICENSE-MIT'), 'synthetic license text\n');
    assert.throws(() => collectNpm(options), /@example\/tool 1\.2\.3 is not installed/);
    writeFileSync(path.join(installed, 'package.json'), '{"version":"1.2.3"}');
    assert.throws(() => collectNpm({ ...options, write: false }), /not checked in/);

    const rows = collectNpm(options);
    assert.deepEqual(readdirSync(licenseRoot), ['npm-example-tool-1.2.3']);
    assert.equal(readFileSync(path.join(licenseRoot, 'npm-example-tool-1.2.3/LICENSE-MIT'), 'utf8'), 'synthetic license text\n');
    assert.deepEqual(rows, [
      { name: '@example/tool', version: '1.2.3', license: 'MIT', directory: 'npm-example-tool-1.2.3', binaryOf: undefined },
      { name: '@example/tool-linux', version: '1.2.3', license: 'MIT', directory: 'npm-example-tool-1.2.3', binaryOf: '@example/tool' },
      { name: '@example/tool-win32', version: '1.2.3', license: 'MIT', directory: 'npm-example-tool-1.2.3', binaryOf: '@example/tool' },
    ]);
    // Another host has another platform package, or no node_modules at all.
    mkdirSync(path.join(modules, '@example/tool-linux'));
    writeFileSync(path.join(modules, '@example/tool-linux/LICENSE'), 'not read\n');
    assert.deepEqual(collectNpm({ ...options, write: false }), rows);
    rmSync(modules, { recursive: true });
    assert.deepEqual(collectNpm({ ...options, write: false }), rows);

    const index = noticesIndex([], rows);
    assert.match(index, /\| npm: @example\/tool \| 1\.2\.3 \| MIT \| \[files\]\(dependency-licenses\/npm-example-tool-1\.2\.3\/\) \|/);
    assert.match(index, /\| npm: @example\/tool-win32 \| 1\.2\.3 \| MIT \| platform binary of npm: @example\/tool; that package's \[files\]\(dependency-licenses\/npm-example-tool-1\.2\.3\/\) are retained once \|/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('an npm package that is no platform binary of a locked tool needs notices of its own', () => {
  const licenseRoot = path.join(os.tmpdir(), 'my-rivian-data-notices-absent');
  const other = (name, entry) => npmLock({ ...tool, [name]: { version: '1.2.3', license: 'MIT', optional: true, os: ['linux'], ...entry } });
  // Another name, another version or another license is not the same project's binary.
  for (const [name, entry] of [['@example/other', {}], ['@example/tool-linux', { version: '1.2.4' }], ['@example/tool-linux', { license: 'ISC' }]]) {
    const lockText = other(name, entry);
    const packages = lockedNpmPackages(lockText);
    assert.equal(packages.find(row => row.name === name).binaryOf, undefined, `${name} ${JSON.stringify(entry)}`);
    assert.throws(() => collectNpm({ lockText, modules: licenseRoot, licenseRoot, write: false }), /not checked in/);
  }
  assert.equal(lockedNpmPackages(npmLock({ a: { version: '1.0.0' } }))[0].license, 'Not declared');
  assert.throws(() => lockedNpmPackages(npmLock({ a: { version: '1.0.0', resolved: 'https://example.test/a.tgz' } })), /Unsupported npm source for a/);
});

test('an installed npm package without a license file is reported, not listed', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    mkdirSync(path.join(work, 'a'));
    writeFileSync(path.join(work, 'a/package.json'), '{"version":"1.0.0"}');
    assert.throws(() => collectNpm({ lockText: npmLock({ a: { version: '1.0.0', license: 'MIT' } }), modules: work, licenseRoot: path.join(work, 'licenses') }), /a 1\.0\.0 publishes no notice file/);
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('the checked-in index lists every package in both mobile locks and says what it leaves out', () => {
  const index = readFileSync(path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md'), 'utf8');
  const crates = lockedRegistryPackages(readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'));
  const tools = lockedNpmPackages(readFileSync(path.join(root, 'mobile/package-lock.json'), 'utf8'));
  assert.equal(tools.length, 12);
  for (const row of crates) assert.ok(index.includes(`\n| ${row.name} | ${row.version} | `), row.name);
  for (const row of tools) assert.ok(index.includes(`\n| npm: ${row.name} | ${row.version} | ${row.license} | `), row.name);
  assert.equal(index.match(/^\| (?!Component|---)/gm).length, crates.length + tools.length);
  const header = index.slice(0, index.indexOf('\n| ')).replace(/\s+/g, ' ');
  assert.match(header, /every registry package in `mobile\/Cargo\.lock`/);
  assert.match(header, /every package in `mobile\/package-lock\.json`/);
  assert.match(header, /not linked into an APK/);
  assert.match(header, /does not cover the libraries that Gradle resolves/);
  assert.match(header, /does not check that list against the interface's lock/);
  assert.doesNotMatch(header, /broader than the code linked/);
});
