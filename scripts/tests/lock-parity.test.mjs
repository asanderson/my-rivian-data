import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closure, parseLock, sharedMismatches } from '../lib/lock-parity.mjs';

const lock = (entries) => entries.map(([name, version, dependencies = []]) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n${name.startsWith('rivian-') ? '' : 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'}${dependencies.length ? `dependencies = [\n${dependencies.map(dependency => ` "${dependency}",\n`).join('')}]\n` : ''}`).join('\n');

test('shared crates must resolve to the same versions in the desktop and mobile locks', () => {
  const desktop = lock([['rivian-app', '0.2.0', ['rivian-api']], ['rivian-api', '0.2.0', ['tokio', 'keyring']], ['tokio', '1.55.1', ['bytes']], ['bytes', '1.12.1'], ['keyring', '3.6.3'], ['axum', '0.8.9']]);
  const aligned = lock([['rivian-app', '0.2.0', ['rivian-api']], ['rivian-api', '0.2.0', ['tokio']], ['tokio', '1.55.1', ['bytes']], ['bytes', '1.12.1'], ['tauri', '2.13.1', ['bytes']]]);
  assert.deepEqual(sharedMismatches(desktop, aligned), []);
  const drifted = aligned.replace('version = "1.12.1"', 'version = "1.12.2"');
  assert.deepEqual(sharedMismatches(desktop, drifted), [{ name: 'bytes', desktop: ['1.12.1'], mobile: ['1.12.2'] }]);
  assert.deepEqual([...closure(parseLock(desktop), 'rivian-app').keys()].sort(), ['bytes', 'keyring', 'rivian-api', 'tokio']);
  assert.throws(() => closure(parseLock(desktop), 'missing'), /exactly one missing package/);
});
