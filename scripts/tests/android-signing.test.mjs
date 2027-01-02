import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { buildChannel, keystoreChannel, refuseArguments, requireDevelopmentKey, requireMatchingChannel, sourceRevision } from '../lib/android-signing.mjs';
import { root } from '../lib/process.mjs';

const properties = (...channels) => ['storeFile=/keys/a.jks', 'password=x', 'keyAlias=a', ...channels, ''].join('\n');
const duplicate = /keystore\.properties has more than one channel line/;

test('the key channel is read from exactly one line, as Gradle reads it', () => {
  for (const line of ['channel=release', 'channel: release', '  channel = release', '\tchannel\trelease']) {
    assert.equal(keystoreChannel(properties(line)), 'release', line);
  }
  assert.equal(keystoreChannel('channel=development\r\npassword=x\r\n'), 'development');
  // Trailing spaces belong to the value, and an empty value is still a value.
  assert.equal(keystoreChannel(properties('channel=release ')), 'release ');
  assert.equal(keystoreChannel(properties('channel=')), '');
  for (const line of ['', '#channel=release', '! channel=release', 'channels=release', 'my.channel=release', 'Channel=release']) {
    assert.equal(keystoreChannel(properties(line)), undefined, line);
  }
  // Gradle would take the last of these.
  for (const lines of [['channel=development', 'channel=release'], ['channel=release', 'channel = release'], ['channel', 'channel:release']]) {
    assert.throws(() => keystoreChannel(properties(...lines)), duplicate);
  }
});

test('a key signs only the channel it names', () => {
  for (const channel of ['development', 'release']) requireMatchingChannel(properties(`channel=${channel}`), channel);
  assert.throws(() => requireMatchingChannel(properties('channel=release'), 'development'),
    { message: "keystore.properties has channel=release, but this build's channel is development. They must match." });
  assert.throws(() => requireMatchingChannel(properties(), 'release'),
    { message: "keystore.properties has channel=(not set), but this build's channel is release. They must match." });
  assert.throws(() => requireMatchingChannel(properties('channel=release', 'channel=development'), 'development'), duplicate);
  assert.throws(() => requireMatchingChannel(properties('channel=release', 'channel=development'), 'release'), duplicate);
});

test('only a development signing configuration may be overwritten', () => {
  requireDevelopmentKey(properties('channel=development'));
  for (const lines of [[], ['channel=release'], ['channel=development '], ['#channel=development']]) {
    assert.throws(() => requireDevelopmentKey(properties(...lines)), /was not created by this script\. Not overwriting a signing configuration/);
  }
  assert.throws(() => requireDevelopmentKey(properties('channel=development', 'channel=release')), duplicate);
  assert.throws(() => requireDevelopmentKey(properties('channel=release', 'channel=development')), duplicate);
});

test('the build channel is development unless it is one of the two names', () => {
  assert.equal(buildChannel(undefined), 'development');
  assert.equal(buildChannel('development'), 'development');
  assert.equal(buildChannel('release'), 'release');
  for (const value of ['', 'Release', ' release', 'debug']) {
    assert.throws(() => buildChannel(value), /RIVIAN_ANDROID_CHANNEL must be development or release/);
  }
});

test('a build with uncommitted changes never carries a clean revision', () => {
  const revision = 'a'.repeat(40), changes = ' M mobile/src/lib.rs\n';
  assert.equal(sourceRevision({ revision, changes: '', channel: 'development' }), revision);
  assert.equal(sourceRevision({ revision, changes: '', channel: 'release' }), revision);
  const dirty = sourceRevision({ revision, changes, channel: 'development' });
  assert.equal(dirty, `${revision}-dirty`);
  assert.ok(dirty.length <= 80, 'the About panel accepts at most 80 characters');
  assert.throws(() => sourceRevision({ revision, changes, channel: 'release' }), /uncommitted changes to tracked files.*Commit them/);
});

test('the build script refuses unknown arguments and channels before anything else', () => {
  assert.doesNotThrow(() => refuseArguments([]));
  // No JAVA_HOME here: a later check would name that instead.
  const build = (args, channel) => {
    const env = { ...process.env, RIVIAN_ANDROID_CHANNEL: channel, JAVA_HOME: '' };
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/android-build.mjs'), ...args], { encoding: 'utf8', env });
    assert.equal(result.status, 1);
    return result.stderr;
  };
  assert.match(build(['--release'], 'development'), /Unknown argument: --release/);
  assert.match(build([], 'Release'), /RIVIAN_ANDROID_CHANNEL must be development or release/);
  assert.match(build([], 'release'), /Set JAVA_HOME/);
});
