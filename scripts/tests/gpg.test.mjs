import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { signManifest } from '../lib/gpg.mjs';
import { gpgUnavailable, syntheticGpgKey } from './synthetic-gpg-key.mjs';

const skip = gpgUnavailable();
const failed = /signing\/verification failed/;

/** Runs `check` with an empty temporary directory of its own, and removes everything afterwards. */
function inTemporary(check) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'rivian-gpg-test-'));
  const before = process.env.TMPDIR;
  try {
    const bundle = path.join(work, 'bundle'), temporary = path.join(work, 't');
    for (const directory of [bundle, temporary]) mkdirSync(directory);
    const manifest = path.join(bundle, 'RELEASE-SHA256SUMS'), publicKeyFile = path.join(bundle, 'RELEASE-PUBLIC-KEY.asc');
    writeFileSync(manifest, `${'0'.repeat(64)}  example.apk\n`);
    process.env.TMPDIR = temporary;
    check({ work, bundle, temporary, manifest, publicKeyFile });
  } finally {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
    rmSync(work, { recursive: true, force: true });
  }
}

test('a checksum manifest is signed by the one key given and verifies with the exported public key alone', { skip }, () => {
  const { armoredKey, passphrase } = syntheticGpgKey();
  inTemporary(({ work, bundle, temporary, manifest, publicKeyFile }) => {
    const fingerprint = signManifest({ manifest, armoredKey, passphrase, publicKeyFile });
    assert.match(fingerprint, /^[A-F0-9]{40,64}$/);
    assert.match(readFileSync(`${manifest}.asc`, 'utf8'), /BEGIN PGP SIGNATURE/);
    assert.match(readFileSync(publicKeyFile, 'utf8'), /BEGIN PGP PUBLIC KEY BLOCK/);
    // The keyring is gone, and the bundle has nothing but the signature and the public key beside the manifest.
    assert.deepEqual(readdirSync(temporary), []);
    assert.deepEqual(readdirSync(bundle).sort(), ['RELEASE-PUBLIC-KEY.asc', 'RELEASE-SHA256SUMS', 'RELEASE-SHA256SUMS.asc']);
    for (const name of readdirSync(bundle)) {
      const text = readFileSync(path.join(bundle, name), 'utf8');
      assert.ok(!text.includes('PRIVATE KEY') && !text.includes(passphrase), name);
    }
    const home = path.join(work, 'h');
    mkdirSync(home, { mode: 0o700 });
    const gpg = (...args) => spawnSync('gpg', ['--homedir', home, '--batch', ...args], { encoding: 'utf8' });
    assert.equal(gpg('--import', publicKeyFile).status, 0);
    assert.equal(gpg('--verify', `${manifest}.asc`, manifest).status, 0);
    writeFileSync(manifest, 'changed\n');
    assert.notEqual(gpg('--verify', `${manifest}.asc`, manifest).status, 0);
  });
});

test('a wrong passphrase, something that is not a key and a second key are refused, and no keyring stays', { skip }, () => {
  const { armoredKey, passphrase } = syntheticGpgKey();
  const two = syntheticGpgKey({ keys: 2 });
  for (const [name, inputs, message] of [
    ['wrong passphrase', { armoredKey, passphrase: `${passphrase}x` }, failed],
    ['not a key', { armoredKey: 'not a key', passphrase }, failed],
    ['two keys', two, /Exactly one release signing key is required/],
  ]) {
    inTemporary(({ temporary, manifest, publicKeyFile }) => {
      assert.throws(() => signManifest({ manifest, publicKeyFile, ...inputs }), message, name);
      assert.deepEqual(readdirSync(temporary), [], name);
      assert.ok(!existsSync(`${manifest}.asc`) && !existsSync(publicKeyFile), name);
    });
  }
});
