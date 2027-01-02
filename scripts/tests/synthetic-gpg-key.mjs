import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Why the tests that sign cannot run here, or false. Manifests are signed only on Linux runners. */
export function gpgUnavailable() {
  if (process.platform !== 'linux') return 'release manifests are signed only on Linux';
  return spawnSync('gpg', ['--version']).status !== 0 && 'gpg is not installed';
}

/** Throwaway keys that expire in a day, in one armoured block. Their keyring is removed before this returns. */
export function syntheticGpgKey({ keys = 1 } = {}) {
  const work = mkdtempSync(path.join(os.tmpdir(), 'rivian-gpg-key-'));
  try {
    const home = path.join(work, 'h'), passphrase = randomBytes(12).toString('hex');
    mkdirSync(home, { mode: 0o700 });
    const gpg = args => {
      const result = spawnSync('gpg', ['--homedir', home, '--batch', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', ...args], { encoding: 'utf8', input: `${passphrase}\n` });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    for (let index = 1; index <= keys; index += 1) {
      gpg(['--quick-generate-key', `Synthetic test key ${index} <test${index}@example.invalid>`, 'ed25519', 'sign', '1d']);
    }
    return { armoredKey: gpg(['--armor', '--export-secret-keys']), passphrase };
  } finally { rmSync(work, { recursive: true, force: true }); }
}
