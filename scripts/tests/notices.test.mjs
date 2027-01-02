import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { checkOrWrite, collect, collectNpm, declaredLicense, isNoticeFile, lockedNpmPackages, lockedRegistryPackages, npmPackagesToDownload, registrySourceDirectories, retainNotices } from '../lib/notices.mjs';
import { unpackNpmArchive } from '../lib/npm-archive.mjs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { ANDROID_HINTS, noticesIndex } from '../lib/android-notices.mjs';
import { collectRustLibrary, desktopIndex } from '../lib/desktop-notices.mjs';
import { lockedModules } from '../lib/maven-notices.mjs';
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
  const index = noticesIndex([{ name: 'aes', version: '0.8.4', license: 'MIT OR Apache-2.0', files: 2 }, { name: 'ndk', version: '0.9.0', license: 'MIT OR Apache-2.0', files: 0 }], [], []);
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

    const index = noticesIndex([], rows, []);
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

test('the checked-in index lists every package in the mobile locks and says what it leaves out', () => {
  const index = readFileSync(path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md'), 'utf8');
  const crates = lockedRegistryPackages(readFileSync(path.join(root, 'mobile/Cargo.lock'), 'utf8'));
  const tools = lockedNpmPackages(readFileSync(path.join(root, 'mobile/package-lock.json'), 'utf8'));
  const libraries = lockedModules(readFileSync(path.join(root, 'mobile/gen/android/app/gradle.lockfile'), 'utf8'));
  assert.equal(tools.length, 12);
  for (const row of crates) assert.ok(index.includes(`\n| ${row.name} | ${row.version} | `), row.name);
  for (const row of tools) assert.ok(index.includes(`\n| npm: ${row.name} | ${row.version} | ${row.license} | `), row.name);
  assert.equal(index.match(/^\| (?!Component|---)/gm).length, crates.length + tools.length + libraries.length);
  const header = index.slice(0, index.indexOf('\n| ')).replace(/\s+/g, ' ');
  assert.match(header, /every registry package in `mobile\/Cargo\.lock`/);
  assert.match(header, /every package in `mobile\/package-lock\.json`/);
  assert.match(header, /not linked into an APK/);
  assert.match(header, /every library that Gradle resolves for the runtime classpath of the release build/);
  assert.match(header, /Gradle, its plugins and the Android build tools are not put into the APK and are not listed/);
  assert.doesNotMatch(header, /not listed here yet/);
  assert.match(header, /\[the desktop notices\]\(THIRD-PARTY-NOTICES\.md\), which are generated and checked by `scripts\/notices\.mjs`/);
  // The About panel shows this text without the files it links to.
  assert.match(header, /In a delivery bundle of the app, that file, `THIRD-PARTY-NOTICES\.md`, is next to the APK/);
  assert.match(header, /texts that both indexes link to are in the source archive of the bundle, in `docs\/dependency-licenses\/`/);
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
    [toolName]: { ...entry, optionalDependencies: { [platform]: '1.2.3' } }, [platform]: { ...entry, optional: true, os: ['linux'], ...override } }))
    .find(row => row.name === platform).binaryOf;
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu'), 'rolldown');
  assert.equal(binaryOf('typescript', '@typescript/typescript-linux-x64'), 'typescript');
  assert.equal(binaryOf('rolldown', '@other/rolldown-linux'), undefined);
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu', { version: '1.2.4' }), undefined);
  assert.equal(binaryOf('rolldown', '@rolldown/binding-linux-x64-gnu', { license: 'ISC' }), undefined);
  // A processor limit counts as much as a system one.
  assert.equal(binaryOf('rolldown', '@rolldown/binding-wasm32-wasi', { os: undefined, cpu: ['wasm32'] }), 'rolldown');
  // A package that is not optional, or not limited to any system or processor, is no binary.
  assert.equal(binaryOf('vite', '@vite/some-plugin', { os: undefined, optional: undefined }), undefined);
  assert.equal(binaryOf('vite', 'vite-plugin-unrelated', { os: undefined }), undefined);
  assert.equal(binaryOf('types', '@types/node', { os: undefined }), undefined);
  assert.equal(binaryOf('vite', 'vite-linux', { optional: undefined }), undefined);
  // A scoped tool owns only names that begin with its own.
  assert.equal(binaryOf('@example/tool', '@example/other'), undefined);
});

test('notice files are recognised by name, and source files are not', () => {
  for (const name of ['LICENSE', 'license.md', 'LICENCE-MIT', 'COPYING', 'Copyright.txt', 'NOTICE.txt', 'AUTHORS', 'PATENTS', 'UNLICENSE',
    'ThirdPartyNotices.txt', 'THIRD-PARTY-LICENSE', 'THIRD_PARTY', 'THIRDPARTYNOTICES', 'third-party-licenses.md', 'expect.js.LICENSE', 'webp_codec.LICENSE',
    'COPYING.LIB', 'copying.lib', 'COPYING.LESSER', 'LICENSE.html', 'license.json.LICENSE']) {
    assert.ok(isNoticeFile(name), name);
  }
  for (const name of ['README.md', 'package.json', 'index.js', 'license.rs', 'licenses.ts', 'notice.c', 'authors.py', 'copyright.h',
    'third_party.rs', 'third_party_test.sh', 'v3_usernotice.c', 'libwinapi_oemlicense.a', 'gen_MemoryAttribution.rs', 'oemlicense.lib',
    'notice.lib', 'license.json', 'license-checker.yml', 'licenses.yaml', 'notice-icon.svg', 'authors.json', 'copyright.PNG', 'licenses.toml', 'license.xml', 'authors.csv']) {
    assert.ok(!isNoticeFile(name), name);
  }
});

test('nested notice files keep their paths, and a nested node_modules is left out', () => {
  withFixture((work, put) => {
    for (const file of ['src/LICENSE', 'src/vendor/rpc/License.txt', 'src/lib/a.js', 'src/node_modules/dep/LICENSE', 'src/vendor/node_modules/dep/LICENSE']) put(file, `${file}\n`);
    const destination = path.join(work, 'kept');
    assert.equal(retainNotices(path.join(work, 'src'), destination, true, hints), 2);
    assert.deepEqual(readdirSync(destination, { recursive: true }).map(name => name.replaceAll('\\', '/')).sort(), ['LICENSE', 'vendor', 'vendor/rpc', 'vendor/rpc/License.txt']);
    assert.equal(readFileSync(path.join(destination, 'vendor/rpc/License.txt'), 'utf8'), 'src/vendor/rpc/License.txt\n');
  });
});

test('an empty or missing notice directory fails the check', () => {
  withFixture((work, put) => {
    put('src/LICENSE', 'synthetic\n');
    const source = path.join(work, 'src'), destination = path.join(work, 'licenses/a-1.0.0');
    mkdirSync(path.join(destination, 'vendor'), { recursive: true });
    assert.throws(() => retainNotices(source, destination, false, hints), /a-1\.0\.0 are not checked in/);
    assert.equal(retainNotices(source, destination, true, hints), 1);
    mkdirSync(path.join(work, 'licenses/npm-a-1.0.0'));
    const lockText = npmLock({ a: { version: '1.0.0', license: 'MIT' } });
    assert.throws(() => collectNpm({ lockText, modules: work, licenseRoot: path.join(work, 'licenses'), write: false, hints }), /npm-a-1\.0\.0 are not checked in/);
  });
});

test('checking a stale index fails and leaves it untouched', () => {
  withFixture((work, put) => {
    put('INDEX.md', 'old\n');
    const target = path.join(work, 'INDEX.md'), options = { target, index: 'new\n', hints };
    assert.throws(() => checkOrWrite({ ...options, check: true }), /INDEX\.md is out of date\. Run: node scripts\/android-notices\.mjs/);
    assert.equal(readFileSync(target, 'utf8'), 'old\n');
    checkOrWrite({ ...options, check: false });
    assert.equal(readFileSync(target, 'utf8'), 'new\n');
    checkOrWrite({ ...options, check: true });
    assert.throws(() => checkOrWrite({ ...options, target: path.join(work, 'absent.md'), check: true }), /out of date/);
  });
});

/** A gzipped tar like the ones npm publishes. */
function archive(entries) {
  const blocks = [];
  for (const [name, content, type = '0'] of entries) {
    const header = Buffer.alloc(512), body = Buffer.from(content);
    header.write(name, 0, 100);
    header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write(type, 156);
    header.write('ustar\0', 257);
    blocks.push(header, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const integrityOf = bytes => `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
const serving = bytes => async () => new Response(bytes);

test('a package that is not installed is read from the archive the lock names, after its digest', async () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    const long = `package/${'d'.repeat(120)}/LICENSE`;
    const bytes = archive([
      ['package/LICENSE', 'synthetic license\n'], ['package/package.json', '{}'], ['package/vendor/x/NOTICE', 'nested\n'],
      ['package/node_modules/y/LICENSE', 'another package\n'], ['package/../LICENSE', 'escapes\n'],
      ['package/LICENSE-link', '', '2'], ['././@LongLink', `${long}\0`, 'L'], ['package/truncated', 'long name\n'],
    ]);
    const entry = { name: 'a', version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: integrityOf(bytes) };
    const destination = path.join(work, 'unpacked');
    await unpackNpmArchive(entry, destination, { fetch: serving(bytes) });
    const files = readdirSync(destination, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
      .map(item => path.relative(destination, path.join(item.parentPath, item.name)).replaceAll('\\', '/')).sort();
    assert.deepEqual(files, ['LICENSE', `${'d'.repeat(120)}/LICENSE`, 'vendor/x/NOTICE']);
    assert.ok(!existsSync(path.join(work, 'LICENSE')));

    const refused = path.join(work, 'refused');
    await assert.rejects(unpackNpmArchive({ ...entry, integrity: integrityOf(Buffer.from('other')) }, refused, { fetch: serving(bytes) }), /a 1\.0\.0.*does not match the lock's integrity/);
    await assert.rejects(unpackNpmArchive({ ...entry, integrity: undefined }, refused, { fetch: serving(bytes) }), /a 1\.0\.0 has no sha512 digest/);
    for (const resolved of ['http://registry.npmjs.org/a.tgz', 'https://example.test/a.tgz', 'https://registry.npmjs.org.example.test/a.tgz']) {
      await assert.rejects(unpackNpmArchive({ ...entry, resolved }, refused, { fetch: () => assert.fail('fetched') }), /only https:\/\/registry\.npmjs\.org\//);
    }
    await assert.rejects(unpackNpmArchive(entry, refused, { fetch: serving(bytes), maxBytes: 16 }), /a 1\.0\.0.*larger than/);
    await assert.rejects(unpackNpmArchive(entry, refused, { fetch: async () => new Response('no', { status: 404 }) }), /a 1\.0\.0.*404/);
    assert.ok(!existsSync(refused));
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('the archive download refuses redirects and bounds the unpacked size', async () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  const bytes = archive([['package/LICENSE', 'synthetic license\n'], ['package/padding', Buffer.alloc(1_048_576)]]);
  const entry = { name: 'a', version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: integrityOf(bytes) };
  const server = createServer((request, response) => (request.url === '/moved'
    ? response.end(bytes) : response.writeHead(302, { location: '/moved' }).end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const local = file => (_, options) => fetch(`http://127.0.0.1:${server.address().port}${file}`, options);
    await unpackNpmArchive(entry, path.join(work, 'direct'), { fetch: local('/moved') });
    await assert.rejects(unpackNpmArchive(entry, path.join(work, 'redirected'), { fetch: local('/a') }), /Cannot download a 1\.0\.0: .*redirect/);
    assert.ok(!existsSync(path.join(work, 'redirected')));
    // Far smaller than the download limit as an archive, far larger than it allows unpacked.
    assert.ok(bytes.length < 8192);
    await assert.rejects(unpackNpmArchive(entry, path.join(work, 'bomb'), { fetch: serving(bytes), maxBytes: 8192 }), /Cannot unpack a 1\.0\.0: .*larger than 32768 bytes/);
    assert.ok(!existsSync(path.join(work, 'bomb')));
  } finally {
    server.close();
    rmSync(work, { recursive: true, force: true });
  }
});

test('a broken download or archive is reported with the package it belongs to', async () => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-notices-test-'));
  try {
    const unpack = (bytes, directory, fetch = serving(bytes)) => unpackNpmArchive({ name: '@b/a', version: '1.0.0',
      resolved: 'https://registry.npmjs.org/a.tgz', integrity: integrityOf(bytes) }, path.join(work, directory), { fetch });
    const bytes = archive([['package/LICENSE', 'synthetic\n']]);
    const lost = async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(bytes.subarray(0, 10)); },
      pull(controller) { controller.error(new TypeError('terminated')); },
    }));
    await assert.rejects(unpack(bytes, 'lost', lost), /Cannot download @b\/a 1\.0\.0: terminated/);
    await assert.rejects(unpack(Buffer.from('not gzip'), 'bad'), /Cannot unpack @b\/a 1\.0\.0: incorrect header check/);
    await assert.rejects(unpack(gzipSync(Buffer.alloc(1024, 'z')), 'tar'), /Cannot unpack @b\/a 1\.0\.0: Unreadable tar entry/);
    for (const [directory, names] of [['file-first', ['package/LICENSE', 'package/LICENSE/NOTICE']], ['directory-first', ['package/LICENSE/NOTICE', 'package/LICENSE']]]) {
      await assert.rejects(unpack(archive(names.map(name => [name, 'synthetic\n'])), directory), /Cannot unpack @b\/a 1\.0\.0: /, directory);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('an absent package is retained from its archive, and one that publishes nothing is recorded as such', () => {
  withFixture((work, put) => {
    const licenseRoot = path.join(work, 'licenses'), modules = path.join(work, 'node_modules');
    const lockText = npmLock({ mac: { version: '1.0.0', license: 'MIT', optional: true, os: ['darwin'], integrity: 'sha512-one' },
      bare: { version: '1.0.0', license: 'MIT', integrity: 'sha512-two' } });
    assert.deepEqual(npmPackagesToDownload({ lockText, modules, licenseRoot }).map(row => [row.name, row.integrity]), [['bare', 'sha512-two'], ['mac', 'sha512-one']]);
    put('unpacked/mac/LICENSE', 'synthetic\n');
    mkdirSync(path.join(work, 'unpacked/bare'), { recursive: true });
    const options = { lockText, modules, licenseRoot, hints, allowNone: true };
    assert.throws(() => collectNpm({ ...options, write: false }), /npm-bare-1\.0\.0 are not checked in/);
    const rows = collectNpm({ ...options, archives: row => path.join(work, 'unpacked', row.name) });
    assert.deepEqual(rows.map(row => [row.name, row.files]), [['bare', 0], ['mac', undefined]]);
    assert.equal(readFileSync(path.join(licenseRoot, 'npm-mac-1.0.0/LICENSE'), 'utf8'), 'synthetic\n');
    // Checking reads neither node_modules nor an archive.
    assert.deepEqual(collectNpm({ ...options, write: false, archives: () => assert.fail('downloaded') }), rows);
    assert.deepEqual(npmPackagesToDownload({ lockText, modules, licenseRoot }), []);
    // The record speaks for one archive only.
    const changed = { ...options, lockText: lockText.replace('sha512-two', 'sha512-new') };
    assert.throws(() => collectNpm({ ...changed, write: false }), /npm-bare-1\.0\.0 are not checked in/);
    // Writing reads the new archive, which may hold a notice file by now.
    assert.deepEqual(npmPackagesToDownload(changed).map(row => row.name), ['bare']);
    assert.throws(() => collectNpm({ ...changed, archives: () => undefined }), /The archive of npm package bare 1\.0\.0 was not downloaded/);
    collectNpm({ ...changed, archives: row => path.join(work, 'unpacked', row.name) });
    assert.equal(JSON.parse(readFileSync(path.join(licenseRoot, 'npm-bare-1.0.0/NO-NOTICE-FILES.json'), 'utf8')).integrity, 'sha512-new');
    put('unpacked/bare/LICENSE', 'synthetic\n');
    assert.equal(collectNpm({ ...options, archives: row => path.join(work, 'unpacked', row.name) })[0].files, undefined);
    assert.deepEqual(readdirSync(path.join(licenseRoot, 'npm-bare-1.0.0')), ['LICENSE']);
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
      quiet: { ...dev, integrity: 'sha512-q' },
    }));
    put('docs/dependency-licenses/npm-runtime-2.0.0/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/npm-tool-1.2.3/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/npm-mac-1.2.3/LICENSE', 'synthetic\n');
    put('docs/dependency-licenses/npm-quiet-1.2.3/NO-NOTICE-FILES.json', '{"integrity":"sha512-q"}\n');
    const generate = () => desktopIndex({ projectRoot: work, registries: [registry], write: false });
    const index = generate();
    for (const row of [
      '| aes | 0.8.4 | MIT | [files](dependency-licenses/aes-0.8.4/) |',
      '| bare | 1.0.0 | ISC | none published in the archive |',
      '| jni | 1.0.0 | Apache-2.0 | [files](dependency-licenses/jni-1.0.0/) (upstream/owning-project license with pinned provenance) |',
      "| npm: @tool/linux | 1.2.3 | MIT | platform binary of npm: tool; that package's [files](dependency-licenses/npm-tool-1.2.3/) are retained once |",
      '| npm: mac | 1.2.3 | MIT | [files](dependency-licenses/npm-mac-1.2.3/) |',
      '| npm: quiet | 1.2.3 | MIT | none published in the archive |',
      '| npm: runtime | 2.0.0 | MIT | [files](dependency-licenses/npm-runtime-2.0.0/) |',
      '| Rust standard library | 1.2.3 | Apache-2.0 OR MIT, with the exceptions its notices list | [files](dependency-licenses/rust-1.2.3/) |',
    ]) assert.ok(index.includes(`\n${row}\n`), row);
    assert.equal(index.match(/^\| (?!Component|---)/gm).length, 9);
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
  // The header's claims: runtime packages have notices.
  const lines = index.split('\n');
  for (const row of packages) {
    const line = lines.find(text => text.startsWith(`| npm: ${row.name} | ${row.version} | ${row.license} | `));
    assert.ok(line, row.name);
    assert.ok(!line.includes('none retained'), row.name);
    if (!row.dev) assert.ok(line.includes('[files]'), row.name);
  }
  for (const [, directory] of index.matchAll(/\]\(dependency-licenses\/([^)]+)\/\)/g)) {
    const entries = readdirSync(path.join(root, 'docs/dependency-licenses', directory), { recursive: true, withFileTypes: true });
    assert.ok(entries.some(entry => entry.isFile()), directory);
  }
  const header = index.slice(0, index.indexOf('\n| ')).replace(/\s+/g, ' ');
  assert.match(header, /every registry package in `Cargo\.lock`/);
  assert.match(header, /every package in `ui\/package-lock\.json`/);
  assert.match(header, /not linked into a desktop executable/);
  assert.ok(header.includes(`\`dependency-licenses/rust-${toolchain}/\``));
});

test('git keeps every retained notice file, whatever directory it is in', { skip: !existsSync(path.join(root, '.git')) }, () => {
  for (const nested of ['lib/a.js.LICENSE', 'dist/LICENSE', 'build/NOTICE', 'var/parts/COPYING', 'downloads/x.spec.LICENSE']) {
    const file = `docs/dependency-licenses/npm-a-1.0.0/${nested}`;
    const { status } = spawnSync('git', ['check-ignore', '--no-index', '--quiet', file], { cwd: root });
    assert.equal(status, 1, `${file} is ignored`);
  }
  // The exception is for directories: local files stay out.
  for (const local of ['.DS_Store', 'vendor/.DS_Store', 'lib/.env', 'build/a.so', 'debug.log']) {
    const file = `docs/dependency-licenses/npm-a-1.0.0/${local}`;
    assert.equal(spawnSync('git', ['check-ignore', '--no-index', '--quiet', file], { cwd: root }).status, 0, `${file} is not ignored`);
  }
});

test('both generators reject an unknown argument', () => {
  for (const script of ['notices.mjs', 'android-notices.mjs']) {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts', script), '--chek'], { encoding: 'utf8' });
    assert.equal(result.status, 1, script);
    assert.match(result.stderr, /Usage: node scripts/);
  }
});
