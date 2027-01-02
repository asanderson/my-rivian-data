import { androidVersionCode, readSharedVersion } from './lib/app-version.mjs';
import { main, root } from './lib/process.mjs';

main(() => {
  const version = readSharedVersion(root);
  console.log(`The workspace, the mobile crate and the Android package carry version ${version} (version code ${androidVersionCode(version)}).`);
});
