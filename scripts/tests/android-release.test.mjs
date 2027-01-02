import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { requireMatchingChannel } from '../lib/android-signing.mjs';
import { KEYSTORE_INPUTS, RELEASE_INPUTS, releaseInputProblems, releaseKeyProperties, releaseRefProblems, writeReleaseKey } from '../lib/android-release.mjs';
import { root } from '../lib/process.mjs';

const CERT = 'RIVIAN_ANDROID_CERT_SHA256', STORE = 'RIVIAN_ANDROID_KEYSTORE_BASE64', PASSWORD = 'RIVIAN_ANDROID_KEYSTORE_PASSWORD',
  ALIAS = 'RIVIAN_ANDROID_KEY_ALIAS', GPG_KEY = 'RIVIAN_RELEASE_GPG_KEY', PASSPHRASE = 'RIVIAN_RELEASE_GPG_PASSPHRASE';

// Random bytes in the right shapes. None of them is a key.
const armour = (body, kind = 'PRIVATE') => [`-----BEGIN PGP ${kind} KEY BLOCK-----`, '', ...body, `-----END PGP ${kind} KEY BLOCK-----`, ''].join('\n');
const wrapped = bytes => bytes.toString('base64').match(/.{1,64}/g);
const keystore = randomBytes(1000);
const inputs = { [STORE]: keystore.toString('base64'), [PASSWORD]: 'pass\\word #1 é', [ALIAS]: 'release key', [CERT]: 'ab'.repeat(32),
  [GPG_KEY]: armour(wrapped(randomBytes(300))), [PASSPHRASE]: 'pass phrase' };

function inTemporary(check) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'rivian-release-test-'));
  try { return check(work); } finally { rmSync(work, { recursive: true, force: true }); }
}

test('every missing release input is named, and only the ones asked for', () => {
  assert.deepEqual(RELEASE_INPUTS, [STORE, PASSWORD, ALIAS, CERT, GPG_KEY, PASSPHRASE]);
  assert.deepEqual(releaseInputProblems(inputs), []);
  assert.deepEqual(releaseInputProblems({}), RELEASE_INPUTS.map(name => `${name} is missing or empty`));
  for (const name of RELEASE_INPUTS) {
    for (const value of [undefined, '']) assert.deepEqual(releaseInputProblems({ ...inputs, [name]: value }), [`${name} is missing or empty`]);
  }
  assert.deepEqual(KEYSTORE_INPUTS, [STORE, PASSWORD, ALIAS]);
  assert.deepEqual(releaseInputProblems({}, KEYSTORE_INPUTS), KEYSTORE_INPUTS.map(name => `${name} is missing or empty`));
});

test('a malformed release input is named without any part of its value', () => {
  const base64 = inputs[STORE], body = wrapped(randomBytes(300));
  const malformed = {
    [CERT]: ['ab'.repeat(31), `${'ab'.repeat(32)}\n`, ` ${'ab'.repeat(32)}`, 'zz'.repeat(32), `ab:${'ab'.repeat(31)}`, 'SHA256: '.concat('ab'.repeat(32)), 'ab'.repeat(20)],
    [STORE]: ['marker!', `${base64.slice(0, 100)} ${base64.slice(100)}`, base64.slice(0, -1), `${base64}=`, base64.replace(/.$/, '-'), `data:;base64,${base64}`,
      randomBytes(100).toString('base64'), '\n', `${randomBytes(1000).toString('base64').slice(0, -2)}B=`],
    [PASSWORD]: ['marker\nsecond', 'marker\n', 'mar\tker', 'marker\u0000', 'marker\u0085', 'marker\u007f'],
    [ALIAS]: ['marker\r\nchannel=development', 'marker\n'],
    [PASSPHRASE]: ['marker\nsecond', 'marker\r'],
    [GPG_KEY]: ['marker', armour(body, 'PUBLIC'), armour(body).replaceAll('\n', ' '), armour(body).replace(/-----END[^]*/, ''), armour([]), armour(['marker!']), armour(body) + armour(body)],
  };
  for (const [name, values] of Object.entries(malformed)) {
    for (const value of values) {
      const problems = releaseInputProblems({ ...inputs, [name]: value });
      assert.equal(problems.length, 1, `${name} ${JSON.stringify(value.slice(0, 20))}`);
      assert.ok(problems[0].startsWith(`${name} `) && !problems[0].includes('missing'), problems[0]);
      // The same words for every value of an input cannot carry a part of one.
      assert.equal(problems[0], releaseInputProblems({ ...inputs, [name]: values[0] })[0]);
      assert.ok(!problems[0].includes('marker'));
    }
  }
});

test('the forms that keytool, base64 and gpg print are accepted', () => {
  const pairs = Array(32).fill('AB').join(':');
  for (const value of [pairs, pairs.toLowerCase(), 'AB'.repeat(32)]) assert.deepEqual(releaseInputProblems({ ...inputs, [CERT]: value }), [], value);
  for (const end of ['\n', '\r\n']) assert.deepEqual(releaseInputProblems({ ...inputs, [STORE]: wrapped(keystore).join(end) + end }), []);
  const body = wrapped(randomBytes(300)), block = armour(body);
  for (const value of [block.trim(), block.replaceAll('\n', '\r\n'), block.replace('\n\n', '\nComment: synthetic\n\n'), armour([...body, '=AbC1'])]) {
    assert.deepEqual(releaseInputProblems({ ...inputs, [GPG_KEY]: value }), []);
  }
});

test('on GitHub only the default branch may make a release candidate', () => {
  const run = { GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main', RIVIAN_DEFAULT_BRANCH: 'main' };
  assert.deepEqual(releaseRefProblems({}), []);
  assert.deepEqual(releaseRefProblems(run), []);
  for (const change of [{ GITHUB_REF: 'refs/heads/other' }, { GITHUB_REF: 'refs/tags/main' }, { GITHUB_REF: undefined }, { RIVIAN_DEFAULT_BRANCH: undefined },
    { RIVIAN_DEFAULT_BRANCH: '' }, { RIVIAN_DEFAULT_BRANCH: '', GITHUB_REF: 'refs/heads/' }]) {
    assert.match(releaseRefProblems({ ...run, ...change }).join(), /only from the default branch/, JSON.stringify(change));
  }
});

const awkward = ['plain', 'back\\slash', 'ends\\', 'ends\\\\', '\\u0041', '\\', '#first', '!first', 'a#b!c', 'a=b', 'a:b', '=', ':', ' leading', 'trailing ', '   ', 'two  spaces',
  'é', 'pass\\word #1 é', 'ÿ', '\u00a0', '密码', '😀', '\u2028x', '\ufeff', '"quoted"', "it's", '$HOME ${x} %PATH%', 'channel=development', '\\nchannel=development', '~`@^&*()_+-[]{}|;<>,.?/'];

test('the release key file has one plain line for each setting, whatever the values', () => {
  for (const value of awkward) {
    const text = releaseKeyProperties({ storeFile: `/keys/${value}/release.jks`, password: value, keyAlias: value });
    assert.match(text, /^storeFile=[ -~]*\npassword=[ -~]*\nkeyAlias=[ -~]*\nchannel=release\n$/, JSON.stringify(value));
    // The reader in the build script must see the channel that Gradle sees.
    requireMatchingChannel(text, 'release');
    assert.throws(() => requireMatchingChannel(text, 'development'), /They must match/);
  }
  const good = { storeFile: '/keys/release.jks', password: 'x', keyAlias: 'a' };
  for (const key of Object.keys(good)) {
    for (const value of ['marker\nchannel=development', 'marker\r', 'mar\tker', 'marker\f', 'marker\u0000', 'marker\u009f']) {
      assert.throws(() => releaseKeyProperties({ ...good, [key]: value }), error => error.message.includes(`The ${key} `) && !error.message.includes('mark'), key);
    }
    for (const value of ['', undefined]) assert.throws(() => releaseKeyProperties({ ...good, [key]: value }), new RegExp(`The ${key} is empty`));
  }
});

// Java 8 has no --version and cannot run a source file.
const javaMissing = spawnSync('java', ['--version']).status !== 0 && 'no Java 11 or newer on the path';
const READER = `
import java.io.*;
import java.util.*;
public class ReadKeyFiles {
  public static void main(String[] files) throws Exception {
    for (String file : files) {
      Properties read = new Properties();
      try (InputStream in = new FileInputStream(file)) { read.load(in); }
      StringBuilder line = new StringBuilder();
      for (String key : new TreeSet<>(read.stringPropertyNames())) {
        line.append(key).append('=');
        for (char unit : read.getProperty(key).toCharArray()) line.append(String.format("%04x", (int) unit));
        line.append(' ');
      }
      System.out.println(line.toString().trim());
    }
  }
}
`;

test('java.util.Properties reads back exactly the values of the release key file', { skip: javaMissing }, () => inTemporary(work => {
  const units = value => Array.from({ length: value.length }, (_, index) => value.charCodeAt(index).toString(16).padStart(4, '0')).join('');
  const program = path.join(work, 'ReadKeyFiles.java');
  writeFileSync(program, READER);
  const cases = awkward.map((value, index) => ({ storeFile: index % 2 ? `/keys/${value}/release.jks` : `C:\\keys\\${value}\\release.jks`, password: value, keyAlias: awkward.at(-1 - index) }));
  const files = cases.map((values, index) => {
    const file = path.join(work, `${index}.properties`);
    writeFileSync(file, releaseKeyProperties(values));
    return file;
  });
  const result = spawnSync('java', [program, ...files], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), cases.map(({ storeFile, password, keyAlias }) =>
    `channel=${units('release')} keyAlias=${units(keyAlias)} password=${units(password)} storeFile=${units(storeFile)}`));
}));

/** A directory shaped like the repository, and one outside it for the keystore. */
function project(check) {
  inTemporary(work => {
    const projectRoot = path.join(work, 'repository'), directory = path.join(work, 'keys');
    mkdirSync(path.join(projectRoot, 'mobile/gen/android'), { recursive: true });
    mkdirSync(directory);
    check({ work, projectRoot, directory, properties: path.join(projectRoot, 'mobile/gen/android/keystore.properties') });
  });
}

test('the release key is written outside the repository, for its owner only', () => project(({ projectRoot, directory, properties }) => {
  const env = { ...inputs, [CERT]: undefined, [GPG_KEY]: undefined, [PASSPHRASE]: undefined };
  const store = writeReleaseKey({ env, directory, projectRoot });
  assert.equal(path.basename(store), 'my-rivian-data-release.jks');
  assert.deepEqual(readFileSync(store), keystore);
  assert.equal(readFileSync(properties, 'utf8'), releaseKeyProperties({ storeFile: store, password: inputs[PASSWORD], keyAlias: inputs[ALIAS] }));
  if (process.platform !== 'win32') for (const file of [store, properties]) assert.equal(statSync(file).mode & 0o777, 0o600);
}));

test('a release key is not written over another, into the repository or from malformed inputs', () => project(({ work, projectRoot, directory, properties }) => {
  const write = (changes = {}) => () => writeReleaseKey({ env: inputs, directory, projectRoot, ...changes });
  const nothingWritten = () => { assert.deepEqual(readdirSync(directory), []); assert.ok(!existsSync(properties)); };
  for (const name of KEYSTORE_INPUTS) assert.throws(write({ env: { ...inputs, [name]: '' } }), new RegExp(`${name} is missing or empty`));
  assert.throws(write({ env: { ...inputs, [PASSWORD]: 'marker\n' } }), error => error.message.includes(PASSWORD) && !error.message.includes('marker'));
  nothingWritten();

  for (const inside of [projectRoot, path.join(projectRoot, 'mobile')]) assert.throws(write({ directory: inside }), /outside the repository/);
  if (process.platform !== 'win32') {
    symlinkSync(path.join(projectRoot, 'mobile'), path.join(work, 'link'));
    assert.throws(write({ directory: path.join(work, 'link') }), /outside the repository/);
  }
  assert.throws(write({ directory: path.join(work, 'none') }), /is not an existing directory/);
  nothingWritten();

  writeFileSync(properties, 'channel=development\n');
  assert.throws(write(), /keystore\.properties already exists/);
  assert.equal(readFileSync(properties, 'utf8'), 'channel=development\n');
  assert.deepEqual(readdirSync(directory), []);
  rmSync(properties);

  const store = path.join(directory, 'my-rivian-data-release.jks');
  writeFileSync(store, 'other');
  assert.throws(write(), /already exists/);
  assert.equal(readFileSync(store, 'utf8'), 'other');
  assert.ok(!existsSync(properties));
  rmSync(store);

  // Without its settings file the keystore does not stay either.
  rmSync(path.dirname(properties), { recursive: true });
  assert.throws(write(), /ENOENT/);
  assert.deepEqual(readdirSync(directory), []);
}));

/** Runs a script with only the given release inputs in its environment. */
function script(name, args, env) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !RELEASE_INPUTS.includes(key) && !/^GITHUB_|^RIVIAN_DEFAULT_BRANCH$/.test(key)));
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', name), ...args], { encoding: 'utf8', env: { ...clean, ...env } });
  for (const input of [PASSWORD, ALIAS, PASSPHRASE]) assert.ok(!(result.stdout + result.stderr).includes(inputs[input]), `${name} printed ${input}`);
  return result;
}

test('the preflight script fails unless all six inputs are well formed, and prints no value', () => {
  const passed = script('android-release-preflight.mjs', [], inputs);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /All 6 release signing inputs are present and well formed/);
  const missing = script('android-release-preflight.mjs', [], { ...inputs, [ALIAS]: '', [CERT]: 'marker' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Android release signing blocked:\n {2}RIVIAN_ANDROID_KEY_ALIAS is missing or empty\n {2}RIVIAN_ANDROID_CERT_SHA256 is not /);
  assert.ok(!missing.stderr.includes('marker'));
  const branch = script('android-release-preflight.mjs', [], { ...inputs, GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/other', RIVIAN_DEFAULT_BRANCH: 'main' });
  assert.equal(branch.status, 1);
  assert.match(branch.stderr, /only from the default branch/);
  assert.equal(script('android-release-preflight.mjs', ['x'], inputs).status, 1);
});

test('the key script needs one directory outside the repository', () => {
  for (const args of [[], ['a', 'b']]) assert.match(script('android-release-key.mjs', args, inputs).stderr, /Use android-release-key\.mjs DIRECTORY/);
  const inside = script('android-release-key.mjs', [path.join(root, 'scripts')], inputs);
  assert.equal(inside.status, 1);
  assert.match(inside.stderr, /outside the repository/);
});
