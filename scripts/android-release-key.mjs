import path from 'node:path';
import { writeReleaseKey } from './lib/android-release.mjs';
import { main, root } from './lib/process.mjs';

// Writes the maintainer's keystore into DIRECTORY, which must be outside the repository,
// and mobile/gen/android/keystore.properties beside the Gradle project. Whoever runs this
// removes both files after the build.
main(() => {
  if (process.argv.length !== 3) throw new Error('Use android-release-key.mjs DIRECTORY, an existing directory outside the repository.');
  const store = writeReleaseKey({ env: process.env, directory: path.resolve(process.argv[2]), projectRoot: root });
  console.log(`Wrote ${store} and mobile/gen/android/keystore.properties. Remove both after the build.`);
});
