import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { ANDROID_HINTS as hints, noticesIndex } from '../lib/android-notices.mjs';
import { artifactNotices, collectMaven, gradleModuleCache, isArtifactNotice, lockedModules, mavenDirectory, readPom } from '../lib/maven-notices.mjs';
import { root } from '../lib/process.mjs';
import { zipFiles } from '../lib/zip.mjs';

const RUNTIME = 'universalReleaseRuntimeClasspath';
const lockText = modules => ['# This is a Gradle generated file for dependency locking.',
  ...modules.map(([module, configurations = `armDebugCompileClasspath,${RUNTIME}`]) => `${module}=${configurations}`), 'empty=lintChecks', ''].join('\n');

/** A zip archive; every other file is stored instead of deflated. */
function zip(entries) {
  const locals = [], directory = [];
  let offset = 0;
  for (const [index, [name, content]] of entries.entries()) {
    const body = Buffer.from(content), method = index % 2 ? 0 : 8, data = method ? deflateRawSync(body) : body, bytes = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(method, 4); common.writeUInt32LE(crc32(body), 10);
    common.writeUInt32LE(data.length, 14); common.writeUInt32LE(body.length, 18); common.writeUInt16LE(bytes.length, 22);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(offset, 10);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, bytes, data]);
    directory.push(Buffer.from('PK\x01\x02\x14\0'), common, end, bytes);
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory), tail = Buffer.alloc(22);
  tail.write('PK\x05\x06'); tail.writeUInt16LE(entries.length, 8); tail.writeUInt16LE(entries.length, 10);
  tail.writeUInt32LE(central.length, 12); tail.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, tail]);
}

const sum = text => createHash('sha256').update(text).digest('hex');

const withFixture = body => {
  const work = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-maven-test-'));
  const put = (file, content) => {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), content);
  };
  // Gradle keeps each file as GROUP/ARTIFACT/VERSION/DIGEST/FILE.
  const cache = (module, file, content, digest = 'd1') => put(`gradle/caches/modules-2/files-2.1/${module.replaceAll(':', '/')}/${digest}/${file}`, content);
  try { body({ work, cache, licenseRoot: path.join(work, 'licenses'), read: gradleModuleCache(hints, path.join(work, 'gradle')) }); } finally { rmSync(work, { recursive: true, force: true }); }
};

const license = (name, url) => `<licenses><license>${name ? `<name>${name}</name>` : ''}${url ? `<url>${url}</url>` : ''}</license></licenses>`;
const pom = (body = '') => `<?xml version="1.0"?>\n<!-- <licenses><license><name>wrong</name></license></licenses> -->\n<project xmlns="http://maven.apache.org/POM/4.0.0">${body}</project>\n`;

test('the lock file says which modules are on the release runtime classpath', () => {
  const text = lockText([['b.c:x:1.0'], ['a:y:2.0-alpha+1'], ['a:debug:1', 'some-action,universalDebugRuntimeClasspath'], ['a:near:1', `${RUNTIME}Copy`], ['a:B_z:1']]);
  const expected = [{ group: 'a', artifact: 'B_z', version: '1' }, { group: 'a', artifact: 'y', version: '2.0-alpha+1' }, { group: 'b.c', artifact: 'x', version: '1.0' }];
  assert.deepEqual(lockedModules(text), expected);
  assert.deepEqual(lockedModules(text.replaceAll('\n', '\r\n')), expected);
  assert.throws(() => lockedModules(lockText([['a:debug:1', 'other']])), /places no module on universalReleaseRuntimeClasspath/);
  for (const module of ['a:b', '../a:b:1', 'a:b:1/2']) assert.throws(() => lockedModules(lockText([[module]])), /Unreadable line/, module);
});

test('a POM states its own licenses, as written, and its parent', () => {
  assert.deepEqual(readPom(pom(`<parent><groupId>g</groupId><artifactId>p</artifactId><version>1</version><relativePath/></parent>
    <packaging>aar</packaging><licenses><license>
      <name>A &amp; B &#x2F; C</name><url>https://example.test/a</url><distribution>repo</distribution></license>
      <license><url><![CDATA[https://example.test/?a&b]]></url></license><license/></licenses>
    <dependencies><dependency><licenses><license><name>wrong</name></license></licenses></dependency></dependencies>`)), {
    packaging: 'aar', parent: { group: 'g', artifact: 'p', version: '1' },
    licenses: [{ name: 'A & B / C', url: 'https://example.test/a' }, { name: undefined, url: 'https://example.test/?a&b' }],
  });
  assert.deepEqual(readPom(pom()), { packaging: 'jar', parent: undefined, licenses: [] });
  assert.throws(() => readPom('<project><licenses></project>'), /unexpected <\/project>/);
  assert.throws(() => readPom('<project><licenses>'), /<licenses> is not closed/);
  assert.throws(() => readPom('<html></html>'), /no <project> element/);
});

test('notice files in an artifact are recognised by name', () => {
  for (const name of ['META-INF/LICENSE', 'META-INF/a/b/LICENSE.txt', 'NOTICE', 'META-INF/FastDoubleParser-LICENSE', 'META-INF/FastDoubleParser-NOTICE',
    'META-INF/bigint-LICENSE.txt', 'META-INF/licenses/asm/COPYING', 'META-INF/licenses/LGPL-3.0.txt', 'META-INF/licenses/Apache']) assert.ok(isArtifactNotice(name), name);
  for (const name of ['a/LicenseActivity.class', 'a/license/Key.class', 'META-INF/licenses/index.json', 'META-INF/MANIFEST.MF', 'res/drawable/notice-icon.png',
    'classes.jar', 'license.jar', 'a/notice_view.xml']) assert.ok(!isArtifactNotice(name), name);
});

test('zip archives are read from their directory and checked', () => {
  const archive = zip([['a/', ''], ['a/LICENSE', 'deflated '.repeat(50)], ['b', 'x'], ['c', 'stored']]);
  assert.deepEqual([...zipFiles(archive)].map(({ name, body }) => [name, body.toString()]), [['a/LICENSE', 'deflated '.repeat(50)], ['b', 'x'], ['c', 'stored']]);
  assert.throws(() => [...zipFiles(Buffer.from('not a zip archive, nor anything like one'))], /Not a zip archive/);
  const damaged = Buffer.from(archive);
  damaged[damaged.indexOf('stored')] ^= 1;
  assert.throws(() => [...zipFiles(damaged)], /Zip entry c is damaged/);
  assert.deepEqual([...zipFiles(damaged, name => name === 'b')].length, 1);
  assert.throws(() => [...zipFiles(zip([['big', Buffer.alloc(10_000)]]), () => true, 1000)], /larger than 1000 bytes/);
});

test('an AAR is searched together with the JARs inside it', () => {
  const classes = zip([['META-INF/NOTICE', 'inner\n'], ['a/License.class', 'code']]);
  assert.deepEqual(artifactNotices(zip([['classes.jar', classes], ['META-INF/a/LICENSE.txt', 'outer\n'], ['R.txt', '']]), 'a.aar').map(({ name, body }) => [name, body.toString()]),
    [['classes.jar/META-INF/NOTICE', 'inner\n'], ['META-INF/a/LICENSE.txt', 'outer\n']]);
  const nested = levels => (levels === 0 ? zip([['LICENSE', 'deep\n']]) : zip([['in.jar', nested(levels - 1)]]));
  assert.deepEqual(artifactNotices(nested(3), 'a.aar').map(file => file.name), ['in.jar/in.jar/in.jar/LICENSE']);
  assert.throws(() => artifactNotices(nested(4), 'a.aar'), /a\.aar!\/in\.jar!\/in\.jar!\/in\.jar!\/in\.jar: JARs are nested more than 3 deep/);
  assert.throws(() => artifactNotices(zip([['classes.jar', 'not a zip archive, nor anything like one']]), 'a.aar'), /^Error: a\.aar!\/classes\.jar: Not a zip archive/);
});

test('an unreadable artifact is reported with its module and file', () => {
  const good = zip([['LICENSE', 'text '.repeat(50)]]), offset = Buffer.from(good), data = Buffer.from(good), local = Buffer.from(good);
  offset.writeUInt32LE(0xfffffff0, good.length - 6);
  data.fill(0xff, 37, 45);
  local.writeUInt32LE(0xfffffff0, good.indexOf('PK\x01\x02') + 42);
  for (const [bytes, reason] of [[Buffer.alloc(0), 'Not a zip archive'], [offset, 'Unreadable zip directory'], [local, 'Unreadable zip directory'],
    [good.subarray(10), 'Unreadable zip'], [data, 'Cannot unpack zip entry LICENSE: ']]) {
    withFixture(({ cache, licenseRoot, read }) => {
      cache('g:a:1', 'a-1.pom', pom());
      cache('g:a:1', 'a-1.jar', bytes);
      assert.throws(() => collectMaven({ lockText: lockText([['g:a:1']]), licenseRoot, read, hints }), new RegExp(`Cannot read the artifact of g:a:1: a-1\\.jar: ${reason}`));
    });
  }
});

test('library notices come from the Gradle cache once, and checking needs only the lock and the retained files', () => {
  withFixture(({ work, cache, licenseRoot, read }) => {
    const modules = [['g:own:1'], ['g:parented:1'], ['g:silent:1'], ['g:bom:1'], ['g:split:1'], ['g:named:1'], ['g:debug:1', 'other']];
    const options = { lockText: lockText(modules), licenseRoot, hints };
    assert.throws(() => collectMaven({ ...options, write: false }), /maven-g-bom-1 are not checked in\. Run: node scripts\/android-notices\.mjs/);
    assert.ok(!existsSync(licenseRoot));
    assert.throws(() => collectMaven({ ...options, read }), /The POM of g:bom:1 is not in the Gradle cache\. Run: node scripts\/android-build\.mjs/);

    cache('g:own:1', 'own-1.pom', pom(license('Apache 2.0', 'https://example.test/a')));
    cache('g:own:1', 'own-1.jar', zip([['META-INF/LICENSE', 'text\r\n'], ['META-INF/x-NOTICE', 'notice\n'], ['a.class', '']]), 'd2');
    cache('g:own:1', 'own-1-sources.jar', zip([['LICENSE', 'not read\n']]), 'd3');
    const parent = (artifact, version) => `<parent><groupId>g</groupId><artifactId>${artifact}</artifactId><version>${version}</version></parent>`;
    cache('g:parented:1', 'parented-1.pom', pom(parent('middle', 2)));
    cache('g:parented:1', 'parented-1.aar', zip([['R.txt', '']]));
    cache('g:middle:2', 'middle-2.pom', pom(parent('top', 3)));
    cache('g:silent:1', 'silent-1.pom', pom());
    cache('g:silent:1', 'silent-1.jar', zip([['a.class', '']]));
    cache('g:bom:1', 'bom-1.pom', pom(`<packaging>pom</packaging>${license('MIT | X')}`));
    // Module metadata decides where the artifact is, whatever else the cache holds.
    const variant = (fields, usage = 'java-runtime') => ({ attributes: { 'org.gradle.usage': usage, 'org.gradle.category': 'library' }, ...fields });
    cache('g:split:1', 'split-1.pom', pom(license(undefined, 'https://example.test/only')));
    cache('g:split:1', 'split-1.module', JSON.stringify({ variants: [variant({ 'available-at': { module: 'split-jvm' } }), variant({ files: [{ name: 'split-1.jar' }] }, 'kotlin-metadata')] }));
    cache('g:split:1', 'split-1.jar', zip([['LICENSE', 'not read\n']]));
    cache('g:named:1', 'named-1.pom', pom(license('MIT')));
    cache('g:named:1', 'named-1.module', JSON.stringify({ variants: [variant({ files: [{ name: 'other-name.aar' }] })] }));
    assert.throws(() => collectMaven({ ...options, read }), /The artifact of g:named:1 is not in the Gradle cache/);
    cache('g:named:1', 'other-name.aar', zip([['classes.jar', zip([['LICENSE', 'inner\n']])]]));
    assert.throws(() => collectMaven({ ...options, read }), /The POM of g:top:3 is not in the Gradle cache/);
    cache('g:top:3', 'top-3.pom', pom(license('The License')));

    const rows = collectMaven({ ...options, read });
    assert.deepEqual(rows.map(row => [row.name, row.licenses.map(item => item.name), row.files, row.hasArtifact, row.parent]), [
      ['g:bom', ['MIT | X'], 0, false, undefined],
      ['g:named', ['MIT'], 1, true, undefined],
      ['g:own', ['Apache 2.0'], 2, true, undefined],
      ['g:parented', ['The License'], 0, true, 'g:top:3'],
      ['g:silent', [], 0, true, undefined],
      ['g:split', [undefined], 0, false, undefined],
    ]);
    assert.equal(readFileSync(path.join(licenseRoot, 'maven-g-own-1/META-INF/LICENSE'), 'utf8'), 'text\r\n');
    assert.deepEqual(JSON.parse(readFileSync(path.join(licenseRoot, 'maven-g-own-1/POM-LICENSES.json'), 'utf8')), {
      module: 'g:own:1', licenses: [{ name: 'Apache 2.0', url: 'https://example.test/a' }], declaredBy: 'g:own:1',
      artifacts: ['own-1.jar'], noticeFiles: { 'META-INF/LICENSE': sum('text\r\n'), 'META-INF/x-NOTICE': sum('notice\n') },
    });
    assert.ok(existsSync(path.join(licenseRoot, 'maven-g-named-1/classes.jar/LICENSE')));
    assert.ok(!existsSync(path.join(licenseRoot, 'maven-g-debug-1')));

    const index = noticesIndex([], [], rows);
    for (const row of [
      '| maven: g:bom | 1 | MIT \\| X | adds no artifact to this classpath; [POM record](dependency-licenses/maven-g-bom-1/) |',
      '| maven: g:own | 1 | Apache 2.0 | [files](dependency-licenses/maven-g-own-1/) |',
      '| maven: g:parented | 1 | The License (declared by its parent POM g:top:3) | no license or notice file in the artifact; [POM record](dependency-licenses/maven-g-parented-1/) |',
      '| maven: g:silent | 1 | Not declared | no license or notice file in the artifact; [POM record](dependency-licenses/maven-g-silent-1/) |',
      '| maven: g:split | 1 | https://example.test/only | adds no artifact to this classpath; [POM record](dependency-licenses/maven-g-split-1/) |',
    ]) assert.ok(index.includes(`\n${row}\n`), row);

    // No Gradle cache, and nothing is read from it.
    rmSync(path.join(work, 'gradle'), { recursive: true });
    assert.deepEqual(collectMaven({ ...options, write: false }), rows);
    assert.deepEqual(collectMaven({ ...options, read: () => assert.fail('read the cache') }), rows);
    // Another version, a lost file or an added one is reported.
    assert.throws(() => collectMaven({ ...options, lockText: options.lockText.replace('g:own:1', 'g:own:2'), write: false }), /maven-g-own-2 are not checked in/);
    writeFileSync(path.join(licenseRoot, 'maven-g-silent-1/LICENSE'), 'added by hand\n');
    assert.throws(() => collectMaven({ ...options, write: false }), /maven-g-silent-1 are not those its POM-LICENSES\.json lists/);
    rmSync(path.join(licenseRoot, 'maven-g-silent-1/LICENSE'));
    // So is a changed one, but not the line ends Git gives a text file on Windows.
    const notice = path.join(licenseRoot, 'maven-g-own-1/META-INF/x-NOTICE');
    writeFileSync(notice, 'notice\r\n');
    assert.deepEqual(collectMaven({ ...options, write: false }), rows);
    writeFileSync(notice, 'Notice\n');
    assert.throws(() => collectMaven({ ...options, write: false }), /maven-g-own-1 are not those its POM-LICENSES\.json lists/);
    writeFileSync(notice, 'notice\n');
    rmSync(path.join(licenseRoot, 'maven-g-own-1/META-INF/LICENSE'));
    assert.throws(() => collectMaven({ ...options, write: false }), /maven-g-own-1 are not those its POM-LICENSES\.json lists/);
  });
});

test('an ambiguous cache, an unusable file name or a shared directory is an error', () => {
  withFixture(({ cache, licenseRoot, read }) => {
    const options = { lockText: lockText([['g:a:1']]), licenseRoot, read, hints };
    cache('g:a:1', 'a-1.pom', pom());
    cache('g:a:1', 'a-1.jar', zip([['../LICENSE', 'escapes\n']]));
    assert.throws(() => collectMaven(options), /g:a:1 has a notice file with an unusable name: \.\.\/LICENSE/);
    assert.ok(!existsSync(path.join(licenseRoot, 'LICENSE')));
    cache('g:a:1', 'a-1.jar', 'other', 'd2');
    assert.throws(() => collectMaven(options), /two different files a-1\.jar for g:a:1/);
    assert.throws(() => collectMaven({ ...options, read: () => ({ licenses: [], declaredBy: null, artifacts: [] }), lockText: lockText([['g:b-c:1'], ['g-b:c:1']]) }), /would share dependency-licenses\/maven-g-b-c-1/);
  });
});

test('the checked-in index lists every locked runtime library with its license and retained files', () => {
  const index = readFileSync(path.join(root, 'docs/ANDROID-THIRD-PARTY-NOTICES.md'), 'utf8');
  const modules = lockedModules(readFileSync(path.join(root, 'mobile/gen/android/app/gradle.lockfile'), 'utf8'));
  const licenses = path.join(root, 'docs/dependency-licenses');
  assert.equal(index.match(/^\| maven: /gm).length, modules.length);
  for (const module of modules) {
    const name = `${module.group}:${module.artifact}`;
    const line = index.split('\n').find(text => text.startsWith(`| maven: ${name} | ${module.version} | `));
    assert.ok(line, name);
    const { noticeFiles } = JSON.parse(readFileSync(path.join(licenses, mavenDirectory(module), 'POM-LICENSES.json'), 'utf8'));
    assert.equal(line.includes(`[files](dependency-licenses/${mavenDirectory(module)}/)`), Object.keys(noticeFiles).length > 0, name);
  }
  // No record of a version that is no longer locked is left behind.
  assert.deepEqual(readdirSync(licenses).filter(name => name.startsWith('maven-')).sort(), modules.map(mavenDirectory).sort());
  assert.match(index, /at the versions locked in `mobile\/gen\/android\/app\/gradle\.lockfile`/);
});
