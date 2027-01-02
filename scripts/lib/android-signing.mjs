// The rules that keep a signing key to the channel it names, and a build to the
// source revision it shows. Gradle checks the channel again before signing.

/**
 * The `channel` of a keystore.properties text, or undefined without one. Gradle
 * reads the file with Java's `Properties`, which takes the last of several lines,
 * decodes backslashes in keys and joins a line ending in one with the next. All
 * three are refused here. A backslash elsewhere in a value is not decoded, so a
 * channel written with one matches neither name.
 */
export function keystoreChannel(text) {
  const lines = text.split(/\r\n|\r|\n/).filter(line => !/^[ \t\f]*[#!]/.test(line));
  if (lines.some(line => /^[ \t\f]*[^=: \t\f]*\\/.test(line) || line.match(/\\*$/)[0].length % 2 === 1)) {
    throw new Error('keystore.properties has a backslash in a key or at the end of a line, which Gradle would read differently. Write each setting on one plain line.');
  }
  const channels = lines.map(line => line.match(/^[ \t\f]*channel(?:[ \t\f]*[=:][ \t\f]*|[ \t\f]+|$)(.*)$/s))
    .filter(Boolean).map(match => match[1]);
  if (channels.length > 1) throw new Error('keystore.properties has more than one channel line. Keep exactly one.');
  return channels[0];
}

/** A key signs only the channel it names. */
export function requireMatchingChannel(text, channel) {
  const keyChannel = keystoreChannel(text);
  if (keyChannel !== channel) {
    throw new Error(`keystore.properties has channel=${keyChannel ?? '(not set)'}, but this build's channel is ${channel}. They must match.`);
  }
}

/** Only a development signing configuration may be replaced by a new one. */
export function requireDevelopmentKey(text) {
  if (keystoreChannel(text) !== 'development') {
    throw new Error('mobile/gen/android/keystore.properties exists and was not created by this script. Not overwriting a signing configuration.');
  }
}

/** The channel named by RIVIAN_ANDROID_CHANNEL. */
export function buildChannel(value = 'development') {
  if (value !== 'development' && value !== 'release') throw new Error('RIVIAN_ANDROID_CHANNEL must be development or release.');
  return value;
}

export function refuseArguments(args) {
  if (args.length > 0) throw new Error(`Unknown argument: ${args[0]}. This script takes none; RIVIAN_ANDROID_CHANNEL selects the channel.`);
}

/**
 * The revision shown in the app. `changes` is what git reports as changed or
 * untracked: a development build says so, and a release build stops.
 */
export function sourceRevision({ revision, changes, channel }) {
  if (changes.trim() === '') return revision;
  if (channel === 'release') throw new Error('There are uncommitted changes or untracked files. Commit or remove them before a release-channel build.');
  return `${revision}-dirty`;
}
