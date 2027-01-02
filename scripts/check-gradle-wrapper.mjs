import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkPublished, checkWrapper } from './lib/gradle-wrapper.mjs';
import { main, root } from './lib/process.mjs';

// node scripts/check-gradle-wrapper.mjs           compare the wrapper with the recorded checksums
// node scripts/check-gradle-wrapper.mjs --online  also compare those with the ones Gradle publishes
main(async () => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--online')) throw new Error('Usage: node scripts/check-gradle-wrapper.mjs [--online]');
  const directory = path.join(root, 'mobile/gen/android/gradle/wrapper');
  const version = checkWrapper({
    propertiesText: readFileSync(path.join(directory, 'gradle-wrapper.properties'), 'utf8'),
    jarSum: createHash('sha256').update(readFileSync(path.join(directory, 'gradle-wrapper.jar'))).digest('hex'),
  });
  console.log(`The Gradle wrapper and its distribution checksum match the values recorded for Gradle ${version}.`);
  if (args.includes('--online')) {
    await checkPublished(version);
    console.log(`The recorded values match the checksums that services.gradle.org publishes for Gradle ${version}.`);
  }
});
