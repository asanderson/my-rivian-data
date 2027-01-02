import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { requireDevelopmentKey } from './lib/android-signing.mjs';
import { main, root, run } from './lib/process.mjs';

// A development build is signed with a key that is valid for 30 days. It identifies
// no publisher and can never update a signed release candidate. Every run makes a new
// key store in the temporary directory and points keystore.properties at it. Earlier
// key stores stay there, without their passwords, until that directory is cleared.
main(() => {
  const properties = path.join(root, 'mobile/gen/android/keystore.properties');
  if (existsSync(properties)) requireDevelopmentKey(readFileSync(properties, 'utf8'));
  const keytool = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool')
    : 'keytool';
  const directory = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'my-rivian-data-dev-key-'));
  const store = path.join(directory, 'development.jks');
  const password = randomBytes(24).toString('hex');
  // Other local users can read a command line, so the password goes through the environment.
  run(keytool, ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12',
    '-storepass:env', 'RIVIAN_DEV_KEY_PASSWORD', '-keypass:env', 'RIVIAN_DEV_KEY_PASSWORD',
    '-alias', 'development', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '30',
    '-dname', 'CN=My Rivian Data development build (no publisher identity)'], { capture: true, env: { RIVIAN_DEV_KEY_PASSWORD: password } });
  writeFileSync(properties,
    `storeFile=${store.replaceAll('\\', '/')}\npassword=${password}\nkeyAlias=development\nchannel=development\n`, { mode: 0o600 });
  console.log('Created a throwaway development signing key outside the repository.');
});
