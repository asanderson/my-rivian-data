import { buildApk } from './lib/android-build.mjs';
import { buildChannel, refuseArguments } from './lib/android-signing.mjs';
import { main } from './lib/process.mjs';

main(() => {
  refuseArguments(process.argv.slice(2));
  const { apk } = buildApk(buildChannel(process.env.RIVIAN_ANDROID_CHANNEL));
  console.log(`\nAPK built: ${apk}\nTo make a bundle, run node scripts/android-package.mjs. It builds again, from a clean tree.`);
});
