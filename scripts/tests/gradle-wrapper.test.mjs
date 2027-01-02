import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPublished, checkWrapper, wrapperPin } from '../lib/gradle-wrapper.mjs';

const ZIP = 'a'.repeat(64), JAR = 'b'.repeat(64), OTHER = 'c'.repeat(64);
const sums = { '1.2.3': { distribution: ZIP, wrapper: JAR } };
const url = 'https\\://services.gradle.org/distributions/gradle-1.2.3-bin.zip';
const file = (fields = {}) => ['#Generated', ...Object.entries({ distributionBase: 'GRADLE_USER_HOME', distributionPath: 'wrapper/dists',
  distributionSha256Sum: ZIP, distributionUrl: url, networkTimeout: '10000', retries: '0', retryBackOffMs: '500', validateDistributionUrl: 'true',
  zipStoreBase: 'GRADLE_USER_HOME', zipStorePath: 'wrapper/dists', ...fields })
  .filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${value}`), ''].join('\n');

test('a wrapper properties file names one exact release on services.gradle.org and its checksum', () => {
  assert.deepEqual(wrapperPin(file()), { version: '1.2.3', distribution: ZIP });
  assert.deepEqual(wrapperPin(file().replaceAll('\n', '\r\n')), { version: '1.2.3', distribution: ZIP });
  assert.throws(() => wrapperPin(file({ distributionUrl: undefined })), /has no distributionUrl/);
  assert.throws(() => wrapperPin(file({ distributionSha256Sum: undefined })), /has no distributionSha256Sum/);
  assert.throws(() => wrapperPin(file({ distributionSha256Sum: '' })), /has no distributionSha256Sum/);
  for (const sum of [ZIP.slice(1), `${ZIP}a`, 'g'.repeat(64)]) {
    assert.throws(() => wrapperPin(file({ distributionSha256Sum: sum })), /not 64 lowercase hexadecimal digits/);
  }
  for (const other of ['http\\://services.gradle.org/distributions/gradle-1.2.3-bin.zip', 'https\\://example.test/distributions/gradle-1.2.3-bin.zip',
    'https\\://services.gradle.org.example.test/distributions/gradle-1.2.3-bin.zip', 'https\\://services.gradle.org/distributions-snapshots/gradle-1.2.3-bin.zip']) {
    assert.throws(() => wrapperPin(file({ distributionUrl: other })), /must download from https:\/\/services\.gradle\.org\/distributions\//, other);
  }
  for (const name of ['gradle-latest-bin.zip', 'gradle-1.2.3-rc-1-bin.zip', 'gradle-1-bin.zip', 'gradle-1.2.3-all.zip', '../gradle-1.2.3-bin.zip', 'gradle-1.2.3-bin.zip?x']) {
    assert.throws(() => wrapperPin(file({ distributionUrl: `https\\://services.gradle.org/distributions/${name}` })), /one exact Gradle release/, name);
  }
});

test('every other field is the one the wrapper task writes', () => {
  for (const key of ['distributionBase', 'distributionPath', 'networkTimeout', 'retries', 'retryBackOffMs', 'validateDistributionUrl', 'zipStoreBase', 'zipStorePath']) {
    for (const value of [undefined, '', 'PROJECT']) assert.throws(() => wrapperPin(file({ [key]: value })), new RegExp(`must set ${key} to `), `${key}=${value}`);
  }
  // Java keeps a space at the end of a value.
  assert.throws(() => wrapperPin(file({ zipStorePath: 'wrapper/dists ' })), /must set zipStorePath/);
  assert.throws(() => wrapperPin(file({ distributionType: 'bin' })), /does not write: distributionType/);
});

test('spellings that Gradle reads and its wrapper task does not write are refused', () => {
  for (const line of ['distributionUrl:https\\://example.test/x.zip', ' distributionUrl=x', 'distributionUrl x', 'distribution\\u0055rl=x', 'networkTimeout=1\\', 'zipStorePath=\\u0061']) {
    assert.throws(() => wrapperPin(`${file()}${line}\n`), /does not write/, line);
  }
  assert.throws(() => wrapperPin(`${file()}distributionUrl=${url}\n`), /sets distributionUrl more than once/);
  // Java ends a line at a lone carriage return, so this names another address and sum.
  const hidden = `\rdistributionUrl=https\\://evil.example/x.zip\rdistributionSha256Sum=${'0'.repeat(64)}`;
  for (const text of [`${file().trimEnd()}${hidden}\n`, `${file()}#comment${hidden}\n`, `${file()}\r${hidden}`]) {
    assert.throws(() => checkWrapper({ propertiesText: text, jarSum: JAR, sums }), /holds the character U\+000D/);
  }
  for (const [text, code] of [[`${file()}\fretries=1\n`, '000C'], [`${file()}\tretries=1\n`, '0009'], [`${file()}retries\t1\n`, '0009'], [`\ufeff${file()}`, 'FEFF'],
    [`${file()}\u00a0retries=1\n`, '00A0'], [`${file()}#\u2028retries=1\n`, '2028'], [`${file()}#\u0085retries=1\n`, '0085'], [`${file()}\0`, '0000']]) {
    assert.throws(() => wrapperPin(text), new RegExp(`U\\+${code}`), code);
  }
  for (const line of ['!comment', 'retries =1', '=1', 'distribution\\', '\\u0072etries=1', 'retries=\\', '#comment\nretr\\\nies=1']) {
    assert.throws(() => wrapperPin(`${file()}${line}\n`), /does not write/, line);
  }
});

test('the jar and the distribution checksum must be the recorded ones', () => {
  assert.equal(checkWrapper({ propertiesText: file(), jarSum: JAR, sums }), '1.2.3');
  assert.throws(() => checkWrapper({ propertiesText: file(), jarSum: OTHER, sums }), /SHA-256 of gradle-wrapper\.jar is c+, but .* is b+\./);
  assert.throws(() => checkWrapper({ propertiesText: file({ distributionSha256Sum: OTHER }), jarSum: JAR, sums }), /distributionSha256Sum .* is c+, but .* is a+\./);
  assert.throws(() => checkWrapper({ propertiesText: file(), jarSum: JAR, sums: {} }), /No checksums are recorded for Gradle 1\.2\.3/);
});

test('the online check compares both recorded sums and follows only the expected redirect', async () => {
  const base = 'https://services.gradle.org/distributions/', moved = 'https://downloads.gradle.org/distributions/';
  const server = (published, { location = name => `${moved}${name}`, status = 200 } = {}) => async (address, options) => {
    assert.equal(options.redirect, 'manual');
    const name = address.slice(address.lastIndexOf('/') + 1);
    if (address.startsWith(base)) return new Response(null, { status: 301, headers: { location: location(name) } });
    assert.ok(address.startsWith(moved), address);
    return new Response(status === 200 ? published[name] : 'no', { status });
  };
  const published = { 'gradle-1.2.3-bin.zip.sha256': `${ZIP}\n`, 'gradle-1.2.3-wrapper.jar.sha256': JAR };
  await checkPublished('1.2.3', { sums, fetch: server(published) });
  await checkPublished('1.2.3', { sums, fetch: async address => new Response(published[address.slice(base.length)]) });
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: server({ ...published, 'gradle-1.2.3-bin.zip.sha256': OTHER }) }), /gradle-1\.2\.3-bin\.zip is a+, but the one Gradle publishes is c+/);
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: server({ ...published, 'gradle-1.2.3-wrapper.jar.sha256': OTHER }) }), /gradle-1\.2\.3-wrapper\.jar is b+, but/);
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: server({ ...published, 'gradle-1.2.3-bin.zip.sha256': '<html>' }) }), /does not hold a SHA-256 sum/);
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: server(published, { location: name => `https://example.test/${name}` }) }), /redirects to an unexpected address: https:\/\/example\.test/);
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: server(published, { status: 404 }) }), /the server answered 404/);
  await assert.rejects(checkPublished('1.2.3', { sums, fetch: async () => { throw new TypeError('fetch failed', { cause: new Error('no route') }); } }), /Cannot fetch .*: no route/);
});
