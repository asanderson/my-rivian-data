import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Detach-signs `manifest` with the single private key in `armoredKey`, verifies the
 * signature and writes the public key to `publicKeyFile`. The key lives only in a
 * temporary keyring that is removed afterwards. Returns the key fingerprint.
 */
export function signManifest({ manifest, armoredKey, passphrase, publicKeyFile }) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'my-rivian-data-release-key-'));
  const gpg = (args, input) => {
    const result = spawnSync('gpg', ['--homedir', temporary, '--batch', ...args], { shell: false, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
    if (result.error || result.status !== 0) throw new Error('Release manifest signing/verification failed; no publishable candidate.');
    return result.stdout;
  };
  try {
    const key = path.join(temporary, 'private-key.asc');
    writeFileSync(key, armoredKey, { mode: 0o600 });
    gpg(['--import', key]);
    const keys = gpg(['--with-colons', '--list-secret-keys']);
    if (keys.split('\n').filter(line => line.startsWith('sec:')).length !== 1) throw new Error('Exactly one release signing key is required.');
    const fingerprint = keys.split('\n').find(line => line.startsWith('fpr:'))?.split(':')[9];
    if (!/^[A-F0-9]{40,64}$/.test(fingerprint ?? '')) throw new Error('No release signing key fingerprint.');
    gpg(['--yes', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--local-user', fingerprint, '--armor', '--detach-sign', '--output', `${manifest}.asc`, manifest], `${passphrase}\n`);
    gpg(['--verify', `${manifest}.asc`, manifest]);
    writeFileSync(publicKeyFile, gpg(['--armor', '--export', fingerprint]));
    return fingerprint;
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
