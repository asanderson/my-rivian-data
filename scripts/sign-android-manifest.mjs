import path from 'node:path';
import { headRevision, treeChanges } from './lib/android-build.mjs';
import { signReleaseBundle } from './lib/android-release.mjs';
import { main, root } from './lib/process.mjs';

// Signs the checksums of a release-channel bundle made by scripts/android-package.mjs with
// the project's release GPG key. Publishes nothing. The signature proves something only to a
// reader who got the key's fingerprint some other way than with the bundle.
main(() => {
  if (process.argv.length !== 3) throw new Error('Use sign-android-manifest.mjs LOCAL_BUNDLE_DIRECTORY.');
  const fingerprint = signReleaseBundle({ directory: path.resolve(root, process.argv[2]), revision: headRevision(), changes: treeChanges(), env: process.env });
  console.log(`Signed and verified RELEASE-SHA256SUMS; GPG fingerprint ${fingerprint}. Nothing was published.`);
});
