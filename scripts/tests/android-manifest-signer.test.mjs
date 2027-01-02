import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkReleaseBundle, signReleaseBundle } from '../lib/android-release.mjs';
import { root } from '../lib/process.mjs';
import { gpgUnavailable, syntheticGpgKey } from './synthetic-gpg-key.mjs';

const revision = 'a'.repeat(40), certificate = 'cd'.repeat(32), apk = 'my-rivian-data-0.1.0-android-release.apk';
const hash = text => createHash('sha256').update(text).digest('hex');
const build = { version: '0.1.0', revision, platform: 'android', channel: 'release', apk, sha256: hash('synthetic apk'),
  application: { id: 'org.myriviandata.app', debuggable: false }, signing: { certificate_sha256: certificate } };
const SIGNED = ['RELEASE-PUBLIC-KEY.asc', 'RELEASE-SHA256SUMS', 'RELEASE-SHA256SUMS.asc'];

/** Calls `check` with a small bundle in the layout of scripts/android-package.mjs. */
function bundle(check, { facts = build, files = {} } = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'rivian-bundle-test-'));
  const file = name => path.join(directory, name);
  const contents = { [apk]: 'synthetic apk', 'BUILD.json': JSON.stringify(facts), 'LICENSE': 'text', ...files };
  const seal = () => {
    const names = readdirSync(directory).filter(name => name !== 'SHA256SUMS').sort();
    writeFileSync(file('SHA256SUMS'), names.map(name => `${hash(readFileSync(file(name)))}  ${name}\n`).join(''));
  };
  try {
    for (const [name, content] of Object.entries(contents)) writeFileSync(file(name), content);
    seal();
    check({ directory, file, seal });
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
const source = { revision, changes: '', expectedCertificate: certificate };
const refused = (directory, message, changes = {}) => assert.throws(() => checkReleaseBundle({ directory, ...source, ...changes }), message);

test('a release bundle of this revision with the expected certificate is accepted', () => bundle(({ directory, file }) => {
  const lines = checkReleaseBundle({ directory, ...source });
  assert.equal(lines, ['BUILD.json', 'LICENSE', 'SHA256SUMS', apk].map(name => `${hash(readFileSync(file(name)))}  ${name}\n`).join(''));
  // The digest may be given as keytool prints it.
  checkReleaseBundle({ directory, ...source, expectedCertificate: certificate.toUpperCase().match(/../g).join(':') });
}));

test('another channel, revision, certificate or tree is refused', () => {
  const notRelease = /Only a release-channel Android bundle can be signed/;
  for (const facts of [{ ...build, channel: 'development' }, { ...build, channel: undefined }, { ...build, platform: 'linux' },
    { ...build, application: { ...build.application, debuggable: true } }, { ...build, application: { ...build.application, id: 'org.myriviandata.app.dev' } }, { ...build, application: undefined }, null]) {
    bundle(({ directory }) => refused(directory, notRelease), { facts });
  }
  bundle(({ directory }) => refused(directory, /not built from the current HEAD/), { facts: { ...build, revision: 'b'.repeat(40) } });
  bundle(({ directory }) => refused(directory, /certificate recorded in BUILD\.json is not the expected one/), { facts: { ...build, signing: { certificate_sha256: 'ef'.repeat(32) } } });
  bundle(({ directory }) => refused(directory, /certificate recorded in BUILD\.json is not the expected one/), { facts: { ...build, signing: undefined } });
  bundle(({ directory }) => {
    refused(directory, /uncommitted changes or untracked files/, { changes: ' M scripts/x.mjs' });
    for (const expectedCertificate of [undefined, '', 'x']) refused(directory, /requires RIVIAN_ANDROID_CERT_SHA256/, { expectedCertificate });
  });
});

test('a bundle that differs from its SHA256SUMS in any way is refused', () => {
  const cases = {
    'a changed file': [/LICENSE does not match SHA256SUMS/, ({ file }) => appendFileSync(file('LICENSE'), 'x')],
    'a changed APK': [/does not match SHA256SUMS/, ({ file }) => appendFileSync(file(apk), 'x')],
    'an unlisted file': [/not listed in SHA256SUMS: extra\.txt/, ({ file }) => writeFileSync(file('extra.txt'), 'x')],
    'a missing file': [/missing from the bundle: LICENSE/, ({ file }) => rmSync(file('LICENSE'))],
    'a file listed twice': [/SHA256SUMS lists LICENSE twice/, ({ file }) => appendFileSync(file('SHA256SUMS'), `${hash('text')}  LICENSE\n`)],
    'a list that names itself': [/SHA256SUMS has a line that cannot be read/, ({ file }) => appendFileSync(file('SHA256SUMS'), `${hash('x')}  SHA256SUMS\n`)],
    'a path in the list': [/SHA256SUMS has a line that cannot be read/, ({ file }) => appendFileSync(file('SHA256SUMS'), `${hash('x')}  ../LICENSE\n`)],
    'an empty list': [/SHA256SUMS has a line that cannot be read/, ({ file }) => writeFileSync(file('SHA256SUMS'), '')],
    'no list': [/has no SHA256SUMS/, ({ file }) => rmSync(file('SHA256SUMS'))],
    'no BUILD.json': [/has no BUILD\.json/, ({ file, seal }) => { rmSync(file('BUILD.json')); seal(); }],
    'a directory': [/Unexpected entry in the bundle: nested/, ({ file }) => mkdirSync(file('nested'))],
    'a strange name': [/Unexpected entry in the bundle/, ({ file }) => writeFileSync(file('a b'), 'x')],
  };
  if (process.platform !== 'win32') {
    cases['a link'] = [/Unexpected entry in the bundle: LICENSE/, ({ file }) => { renameSync(file('LICENSE'), `${file('LICENSE')}-target`); symlinkSync(`${file('LICENSE')}-target`, file('LICENSE')); }];
  }
  for (const [name, [message, change]] of Object.entries(cases)) {
    bundle(all => { change(all); assert.throws(() => checkReleaseBundle({ directory: all.directory, ...source }), message, name); });
  }
});

test('exactly one APK is signed, the one that BUILD.json describes', () => {
  const wrong = /exactly one APK, the one that BUILD\.json describes/;
  bundle(({ directory }) => refused(directory, wrong), { files: { 'other.apk': 'x' } });
  bundle(({ directory }) => refused(directory, wrong), { files: { 'OTHER.APK': 'x' } });
  bundle(({ directory }) => refused(directory, wrong), { files: { [apk]: 'another apk' } });
  bundle(({ directory }) => refused(directory, wrong), { facts: { ...build, apk: 'LICENSE', sha256: hash('text') } });
  bundle(({ directory, file, seal }) => { rmSync(file(apk)); seal(); refused(directory, wrong); });
});

test('a bundle that already has release signature files is refused', () => {
  for (const name of SIGNED) {
    bundle(({ directory }) => refused(directory, new RegExp(`already has ${name.replaceAll('.', '\\.')}`)), { files: { [name]: 'x' } });
  }
});

test('the signature covers every file of the bundle, and a failure leaves nothing behind', { skip: gpgUnavailable() }, () => {
  const { armoredKey, passphrase } = syntheticGpgKey();
  const env = { RIVIAN_ANDROID_CERT_SHA256: certificate, RIVIAN_RELEASE_GPG_KEY: armoredKey, RIVIAN_RELEASE_GPG_PASSPHRASE: passphrase };
  const sign = (directory, changes = {}) => signReleaseBundle({ directory, revision, changes: '', env: { ...env, ...changes } });
  bundle(({ directory, file }) => {
    const before = readdirSync(directory);
    for (const name of Object.keys(env)) assert.throws(() => sign(directory, { [name]: '' }), new RegExp(`${name} is missing or empty`));
    assert.throws(() => sign(directory, { RIVIAN_RELEASE_GPG_PASSPHRASE: 'wrong' }), /signing\/verification failed/);
    assert.throws(() => sign(directory, { GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/other', RIVIAN_DEFAULT_BRANCH: 'main' }), /only from the default branch/);
    assert.deepEqual(readdirSync(directory), before);

    assert.match(sign(directory), /^[A-F0-9]{40,64}$/);
    assert.deepEqual(readdirSync(directory).sort(), [...before, ...SIGNED].sort());
    const signed = readFileSync(file('RELEASE-SHA256SUMS'), 'utf8').trim().split('\n').map(line => line.split('  '));
    assert.deepEqual(signed.map(([, name]) => name), before.sort());
    for (const [digest, name] of signed) assert.equal(hash(readFileSync(file(name))), digest, name);
    assert.throws(() => sign(directory), /already has RELEASE-/);
  });
});

test('the signing script needs one directory and its three inputs', () => bundle(({ directory }) => {
  // Everything but what the script reads: Windows needs more than PATH to start a process.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:RIVIAN|GITHUB)_/.test(name)));
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'scripts/sign-android-manifest.mjs'), ...args], { encoding: 'utf8', env });
  assert.match(run().stderr, /Use sign-android-manifest\.mjs LOCAL_BUNDLE_DIRECTORY/);
  const result = run(directory);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /RIVIAN_ANDROID_CERT_SHA256 is missing or empty\n {2}RIVIAN_RELEASE_GPG_KEY is missing or empty\n {2}RIVIAN_RELEASE_GPG_PASSPHRASE is missing or empty/);
  assert.ok(!SIGNED.some(name => existsSync(path.join(directory, name))));
}));
