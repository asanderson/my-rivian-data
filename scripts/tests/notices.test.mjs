import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect, collectNpm, declaredLicense, lockedNpmPackages, lockedRegistryPackages, registrySourceDirectories } from '../lib/notices.mjs';
import { ANDROID_HINTS, noticesIndex } from '../lib/android-notices.mjs';
import { collectRustLibrary, desktopIndex } from '../lib/desktop-notices.mjs';
import { root } from '../lib/process.mjs';
import { pinnedToolchain } from '../lib/toolchain-pin.mjs';

const hints = ANDROID_HINTS;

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
    assert.throws(() => collect({ lockText, registries: [registry], licenseRoot, write: false, hints }), /aes-0\.8\.4 are not checked in/);
    assert.deepEqual(readdirSync(licenseRoot), []);
    assert.deepEqual(collect({ lockText, registries: [registry], licenseRoot, hints }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.deepEqual(readdirSync(path.join(licenseRoot, 'aes-0.8.4')), ['LICENSE-MIT']);
    assert.deepEqual(collect({ lockText, registries: [registry], licenseRoot, write: false, hints }), [{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 1 }]);
    assert.throws(() => collect({ lockText: lock([['zeroize', '1.9.2']]), registries: [registry], licenseRoot, hints }), /Missing registry source for zeroize 1\.9\.2/);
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
    assert.throws(() => registrySourceDirectories(work, hints), /registry sources are missing/);
    const source = path.join(work, 'registry/src'), licenseRoot = path.join(work, 'licenses');
    for (const [index, name, license] of [['index.crates.io-2', 'aes-0.8.4', 'wrong'], ['index.crates.io-1', 'aes-0.8.4', 'MIT'], ['index.crates.io-2', 'zeroize-1.9.2', 'Apache-2.0'], ['other.example-0', 'aes-0.8.4', 'wrong']]) {
      mkdirSync(path.join(source, index, name), { recursive: true });
      writeFileSync(path.join(source, index, name, 'Cargo.toml'), `[package]\nlicense = "${license}"\n`);
    }
    const registries = registrySourceDirectories(work, hints);
    assert.deepEqual(registries, ['index.crates.io-1', 'index.crates.io-2'].map(name => path.join(source, name)));
    const rows = collect({ lockText: lock([['zeroize', '1.9.2'], ['aes', '0.8.4']]), registries, licenseRoot, hints });
    assert.deepEqual(rows.map(row => [row.name, row.license]), [['aes', 'MIT'], ['zeroize', 'Apache-2.0']]);
    assert.throws(() => collect({ lockText: lock([['missing', '1.0.0']]), registries, licenseRoot, hints }), /Missing registry source for missing 1\.0\.0/);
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
    const options = { lockText: npmLock(tool), modules, licenseRoot, hints };
    // Neither mode invents a notice: writing needs the package, checking needs its retained files.
    assert.throws(() => collectNpm(options), /@example\/tool 1\.2\.3 is not installed.*npm ci --prefix mobile/);
    assert.throws(() => collectNpm({ ...options, write: false }), /npm-example-tool-1\.2\.3 are not checked in/);
    const installed = path.join(modules, '@example/tool');
    mkdirSync(installed, { recursive: true });
    writeFileSync(path.join(installed, 'package.json'), '{"version":"1.2.2"}');
    writeFileSync(path.join(installed, 'LICENSE-MIT'), 'synthetic license text\n');
    assert.throws(() => collectNpm(options), /@example\/tool 1\.2\.3 is not installed/);
    writeFileSync(path.join(installed, 'package.json'), '{"version":"1.2.3"}');
    assert.throws(() => collectNpm({ ...options, write: false, hints }), /not checked in/);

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
    assert.throws(() => collectNpm({ lockText, modules: licenseRoot, licenseRoot, write: false, hints }), /not checked in/);
  }
  assert.equal(lockedNpmPackages(npmLock({ a: { version: '1.0.0' } }))[0].license, 'Not declared');
  assert.throws(() => lockedNpmPackages(npmLock({ a: { version: '1.0.0', resolved: 'https://example.test/a.tgz' } })), /Unsupported npm source for a/);
});

test('an installed npm package without a license file is reported, not listed', () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    mkdirSync(path.join(work, 'a'));
    writeFileSync(path.join(work, 'a/package.json'), '{"version":"1.0.0"}');
    assert.throws(() => collectNpm({ lockText: npmLock({ a: { version: '1.0.0', license: 'MIT' } }), modules: work, licenseRoot: path.join(work, 'licenses'), hints }), /a 1\.0\.0 publishes no notice file/);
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
  assert.match(header, /that index is generated and checked by `scripts\/notices\.mjs`/);
  assert.doesNotMatch(header, /broader than the code linked/);
});

const withFixture = body => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), text);
  };
  try { body(work, put); } finally { rmSync(work, { recursive: true, force: true }); }
};

test('a tool also owns the platform packages in the scope that carries its name', () => {
  const entry = { version: '1.2.3', license: 'MIT' };
  const binaryOf = (toolName, platform, override = {}) => lockedNpmPackages(npmLock({
    [toolName]: { ...entry, optionalDependencies: { [platform]: '1.2.3' } }, [platform]: { ...entry, optional: true, ...override } }))
    .find(row => row.name === platform).binaryOf;
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu'), 'rolldown');
  assert.equal(binaryOf('typescript', '@typescript/typescript-linux-x64'), 'typescript');
  assert.equal(binaryOf('rolldown', '@other/rolldown-linux'), undefined);
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu', { version: '1.2.4' }), undefined);
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu', { license: 'ISC' }), undefined);
  // A scoped tool owns only names that begin with its own.
  assert.equal(binaryOf('@example/tool', '@example/other'), undefined);
});

test('only an absent optional build package for named platforms may be listed without notices', () => {
  withFixture((work, put) => {
    const options = { modules: path.join(work, 'node_modules'), licenseRoot: path.join(work, 'licenses'), hints, allowAbsent: true };
    const only = entry => npmLock({ a: { version: '1.0.0', license: 'MIT', ...entry } });
    const absent = { dev: true, optional: true, os: ['darwin'] };
    for (const write of [true, false]) {
      assert.deepEqual(collectNpm({ ...options, lockText: only(absent), write })[0].absent, ['darwin']);
    }
    for (const entry of [{ ...absent, optional: false }, { ...absent, os: undefined }, { ...absent, dev: false }]) {
      assert.throws(() => collectNpm({ ...options, lockText: only(entry), write: false }), /a-1\.0\.0 are not checked in/);
    }
    // Where it is installed, its notices are retained and the row follows them on every host.
    put('node_modules/a/package.json', '{"version":"0.9.0"}');
    assert.throws(() => collectNpm({ ...options, lockText: only(absent) }), /a 1\.0\.0 is not installed/);
    put('node_modules/a/package.json', '{"version":"1.0.0"}');
    put('node_modules/a/LICENSE', 'synthetic\n');
    assert.equal(collectNpm({ ...options, lockText: only(absent) })[0].absent, undefined);
    rmSync(options.modules, { recursive: true });
    assert.equal(collectNpm({ ...options, lockText: only(absent), write: false })[0].absent, undefined);
  });
});

test('the Rust library notices come from the pinned toolchain and are never invented', () => {
  withFixture((work, put) => {
    const licenseRoot = path.join(work, 'licenses'), sysroot = () => path.join(work, 'sysroot');
    const options = { toolchain: '1.2.3', licenseRoot, sysroot };
    assert.throws(() => collectRustLibrary({ ...options, write: false }), /rust-1\.2\.3.*not checked in.*node scripts\/notices\.mjs/);
    assert.throws(() => collectRustLibrary(options), /not installed.*rustup toolchain install 1\.2\.3/);
    put('sysroot/share/doc/rust/COPYRIGHT-library.html', '<p>synthetic</p>\n');
    assert.deepEqual(collectRustLibrary(options), { version: '1.2.3', directory: 'rust-1.2.3' });
    assert.equal(readFileSync(path.join(licenseRoot, 'rust-1.2.3/COPYRIGHT-library.html'), 'utf8'), '<p>synthetic</p>\n');
    // Checking never asks for the installed toolchain.
    assert.deepEqual(collectRustLibrary({ ...options, write: false, sysroot: () => assert.fail('read the toolchain') }), { version: '1.2.3', directory: 'rust-1.2.3' });
  });
});

test('the desktop index is checked from the locks, registry sources and retained files alone', () => {
  withFixture((work, put) => {
    const registry = path.join(work, 'registry');
    put('rust-toolchain.toml', '[toolchain]\r\nchannel = "1.2.3"\r\n');
    put('Cargo.lock', lock([['rivian-app', '0.2.0'], ['aes', '0.8.4'], ['jni', '1.0.0'], ['bare', '1.0.0']]).replaceAll('\n', '\r\n'));
    put('registry/aes-0.8.4/Cargo.toml', '[package]\r\nlicense = "MIT"\r\n');
    put('registry/jni-1.0.0/Cargo.toml', '[package]\nlicense = "Apache-2.0"\n');
    put('registry/bare-1.0.0/Cargo.toml', '[package]\nlicense = "ISC"\n');
    put('docs/dependency-licenses/aes-0.8.4/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/jni-1.0.0/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/jni-1.0.0/UPSTREAM-SOURCE.json', '{}\n');
    put('docs/dependency-licenses/rust-1.2.3/COPYRIGHT-library.html', 'synthetic\n');
    const dev = { version: '1.2.3', license: 'MIT', dev: true };
    put('ui/package-lock.json', npmLock({
      runtime: { version: '2.0.0', license: 'MIT' },
      tool: { ...dev, optionalDependencies: { '@tool/linux': '1.2.3' } },
      '@tool/linux': { ...dev, optional: true, os: ['linux'] },
      mac: { ...dev, optional: true, os: ['darwin'] },
    }));
    put('docs/dependency-licenses/npm-runtime-2.0.0/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/npm-tool-1.2.3/LICENSE', 'synthetic\n');
    const generate = () => desktopIndex({ projectRoot: work, registries: [registry], write: false });
    const index = generate();
    for (const row of [
      '| aes | 0.8.4 | MIT | [files](dependency-licenses/aes-0.8.4/) |',
      '| bare | 1.0.0 | ISC | none published in the archive |',
      '| jni | 1.0.0 | Apache-2.0 | [files](dependency-licenses/jni-1.0.0/) (upstream/owning-project license with pinned provenance) |',
      "| npm: @tool/linux | 1.2.3 | MIT | platform binary of npm: tool; that package's [files](dependency-licenses/npm-tool-1.2.3/) are retained once |",
      '| npm: mac | 1.2.3 | MIT | none retained: optional build package for darwin, not installed where this index was generated |',
      '| npm: runtime | 2.0.0 | MIT | [files](dependency-licenses/npm-runtime-2.0.0/) |',
      '| Rust standard library | 1.2.3 | Apache-2.0 OR MIT, with the exceptions its notices list | [files](dependency-licenses/rust-1.2.3/) |',
    ]) assert.ok(index.includes(`\n${row}\n`), row);
    assert.equal(index.match(/^\| (?!Component|---)/gm).length, 8);
    assert.ok(!index.includes('\r'));
    assert.match(index, /\n## API research attribution\n/);
    // Another platform package, or any node_modules at all, changes nothing.
    put('ui/node_modules/@tool/linux/LICENSE', 'not read\n');
    put('ui/node_modules/mac/package.json', '{"version":"1.2.3"}');
    assert.equal(generate(), index);
    // A runtime package is never listed without notices.
    rmSync(path.join(work, 'docs/dependency-licenses/npm-runtime-2.0.0'), { recursive: true });
    assert.throws(generate, /npm-runtime-2\.0\.0 are not checked in\. Run: node scripts\/notices\.mjs/);
  });
});

test('the checked-in desktop index lists every package in both desktop locks and the pinned Rust library', () => {
  const index = readFileSync(path.join(root, 'docs/THIRD-PARTY-NOTICES.md'), 'utf8');
  const crates = lockedRegistryPackages(readFileSync(path.join(root, 'Cargo.lock'), 'utf8'));
  const packages = lockedNpmPackages(readFileSync(path.join(root, 'ui/package-lock.json'), 'utf8'));
  const toolchain = pinnedToolchain(root);
  for (const row of crates) assert.ok(index.includes(`\n| ${row.name} | ${row.version} | `), row.name);
  assert.ok(index.includes(`\n| Rust standard library | ${toolchain} | `));
  assert.equal(index.match(/^\| (?!Component|---)/gm).length, crates.length + packages.length + 1);
  // The header's claims: runtime packages have notices, and only build packages go without.
  const lines = index.split('\n');
  for (const row of packages) {
    const line = lines.find(text => text.startsWith(`| npm: ${row.name} | ${row.version} | ${row.license} | `));
    assert.ok(line, row.name);
    if (!row.dev) assert.ok(line.includes('[files]'), row.name);
    if (line.includes('none retained')) assert.ok(row.dev && row.platforms, row.name);
  }
  for (const [, directory] of index.matchAll(/\]\(dependency-licenses\/([^)]+)\/\)/g)) {
    assert.ok(readdirSync(path.join(root, 'docs/dependency-licenses', directory)).length > 0, directory);
  }
  const header = index.slice(0, index.indexOf('\n| ')).replace(/\s+/g, ' ');
  assert.match(header, /every registry package in `Cargo\.lock`/);
  assert.match(header, /every package in `ui\/package-lock\.json`/);
  assert.match(header, /not linked into a desktop executable/);
  assert.ok(header.includes(`\`dependency-licenses/rust-${toolchain}/\``));
});

test('both generators reject an unknown argument', () => {
  for (const script of ['notices.mjs', 'android-notices.mjs']) {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts', script), '--chek'], { encoding: 'utf8' });
    assert.equal(result.status, 1, script);
    assert.match(result.stderr, /Usage: node scripts/);
  }
});
