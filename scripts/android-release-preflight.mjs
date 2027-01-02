import { refuseProblems, RELEASE_INPUTS, releaseInputProblems, releaseRefProblems } from './lib/android-release.mjs';
import { main } from './lib/process.mjs';

// Fails unless everything a signed release candidate needs is present and well formed,
// so that nothing is built without it. Whether the keystore, its password and the
// certificate belong together shows only when the APK is signed and checked.
main(() => {
  if (process.argv.length !== 2) throw new Error('android-release-preflight.mjs takes no arguments. It reads the environment.');
  refuseProblems([...releaseRefProblems(process.env), ...releaseInputProblems(process.env)]);
  console.log(`All ${RELEASE_INPUTS.length} release signing inputs are present and well formed.`);
});
