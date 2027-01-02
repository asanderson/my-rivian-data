import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { main, root, run } from './lib/process.mjs';

// A development build is signed with a key made for that build and thrown away.
// It identifies no publisher and can never update a signed release candidate.
main(() => {
  const properties = path.join(root, 'mobile/gen/android/keystore.properties');
  if (existsSync(properties) && !readFileSync(properties, 'utf8').split(/\r?\n/).includes('channel=development')) {
    throw new Error('mobile/gen/android/keystore.properties exists and was not created by this script. Not overwriting a signing configuration.');
  }
  const keytool = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool')
    : 'keytool';
  const directory = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'my-rivian-data-dev-key-'));
  const store = path.join(directory, 'development.jks');
  const password = randomBytes(24).toString('hex');
  run(keytool, ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass', password, '-keypass', password,
    '-alias', 'development', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '30',
    '-dname', 'CN=My Rivian Data development build (no publisher identity)'], { capture: true });
  writeFileSync(properties,
    `storeFile=${store.replaceAll('\\', '/')}\npassword=${password}\nkeyAlias=development\nchannel=development\n`, { mode: 0o600 });
  console.log('Created a throwaway development signing key outside the repository.');
});
