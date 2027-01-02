// Read the notice files of a locked npm package that is not installed here, from
// the archive that the lock names. Only write mode of the desktop notices uses
// it. The archive is checked against the lock's digest before it is unpacked,
// only notice files are written, and nothing in it is run.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { isNoticeFile } from './notices.mjs';

const REGISTRY = 'https://registry.npmjs.org/';
const MAX_BYTES = 64 * 1_048_576;

async function download({ name, version, resolved }, fetch, maxBytes) {
  const lost = hint => error => {
    throw new Error(`Cannot download ${name} ${version}: ${error.cause?.message ?? error.message}.${hint}`, { cause: error });
  };
  const response = await fetch(resolved, { redirect: 'error', signal: AbortSignal.timeout(120_000) })
    .catch(lost(' Behind a proxy, set NODE_USE_ENV_PROXY=1.'));
  if (!response.ok) throw new Error(`Cannot download ${name} ${version}: the registry answered ${response.status}.`);
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(lost(''));
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(`The archive of ${name} ${version} is larger than ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The regular files of a tar archive, with GNU and pax long names. */
function* tarFiles(tar) {
  const text = (start, end) => tar.toString('utf8', start, end).split('\0')[0];
  let longName;
  for (let offset = 0; offset + 512 <= tar.length && tar[offset] !== 0;) {
    const size = Number.parseInt(text(offset + 124, offset + 136).trim(), 8);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('Unreadable tar entry');
    const type = text(offset + 156, offset + 157);
    const prefix = text(offset + 345, offset + 500);
    const name = longName ?? (prefix ? `${prefix}/` : '') + text(offset, offset + 100);
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    longName = undefined;
    if (type === 'L') longName = body.toString('utf8').split('\0')[0];
    else if (type === 'x') longName = body.toString('utf8').match(/^\d+ path=(.*)$/m)?.[1];
    else if (type === '' || type === '0') yield { name, body };
  }
}

/** Write the notice files of a gzipped tar whose content is at most `maxBytes` bytes. */
function unpack(archive, destination, maxBytes) {
  const tar = gunzipSync(archive, { maxOutputLength: maxBytes });
  mkdirSync(destination, { recursive: true });
  for (const file of tarFiles(tar)) {
    // The first segment is the archive's own top folder.
    const segments = file.name.split('/').slice(1);
    const unsafe = segments.some(part => part === '' || part === '.' || part === '..' || part === 'node_modules' || /[\\:]/.test(part));
    if (segments.length === 0 || unsafe || !isNoticeFile(segments.at(-1))) continue;
    const target = path.join(destination, ...segments);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.body);
  }
}

/** Write the archive's notice files into `destination`, a directory that does not exist yet. */
export async function unpackNpmArchive(entry, destination, { fetch = globalThis.fetch, maxBytes = MAX_BYTES } = {}) {
  const { name, version, resolved, integrity } = entry;
  if (!resolved?.startsWith(REGISTRY)) throw new Error(`Refusing ${name} ${version}: only ${REGISTRY} archives are downloaded.`);
  const expected = integrity?.split(/\s+/).find(digest => digest.startsWith('sha512-'));
  if (!expected) throw new Error(`The lock for ${name} ${version} has no sha512 digest, so its archive cannot be checked.`);
  const archive = await download(entry, fetch, maxBytes);
  if (`sha512-${createHash('sha512').update(archive).digest('base64')}` !== expected) {
    throw new Error(`The archive of ${name} ${version} does not match the lock's integrity digest.`);
  }
  const limit = 4 * maxBytes; // What an archive within the download limit may unpack to.
  try { unpack(archive, destination, limit); } catch (error) {
    const reason = error.code === 'ERR_BUFFER_TOO_LARGE' ? `its content is larger than ${limit} bytes` : error.message;
    throw new Error(`Cannot unpack ${name} ${version}: ${reason}.`, { cause: error });
  }
}
