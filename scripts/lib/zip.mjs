// The files of a zip archive, such as a JAR or an AAR, read from memory.
import { crc32, inflateRawSync } from 'node:zlib';

const END = 0x06054b50, ENTRY = 0x02014b50, LOCAL = 0x04034b50;
const MAX_BYTES = 64 * 1_048_576;

function inflate(name, data, maxBytes) {
  try { return inflateRawSync(data, { maxOutputLength: maxBytes }); } catch (error) {
    throw new Error(`Cannot unpack zip entry ${name}: ${error.message}.`, { cause: error });
  }
}

/** Yields `{ name, body }` for every file whose name `wanted` accepts. */
export function* zipFiles(zip, wanted = () => true, maxBytes = MAX_BYTES) {
  try { yield* entries(zip, wanted, maxBytes); } catch (error) {
    // An offset that points outside the archive.
    if (error instanceof RangeError) throw new Error('Unreadable zip directory.', { cause: error });
    throw error;
  }
}

function* entries(zip, wanted, maxBytes) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== END) end -= 1;
  if (end < 0) throw new Error('Not a zip archive.');
  const count = zip.readUInt16LE(end + 10);
  let offset = zip.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new Error('Zip64 archives are not supported.');
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(offset) !== ENTRY) throw new Error('Unreadable zip directory.');
    const method = zip.readUInt16LE(offset + 10), sum = zip.readUInt32LE(offset + 16);
    const packed = zip.readUInt32LE(offset + 20), local = zip.readUInt32LE(offset + 42);
    const nameEnd = offset + 46 + zip.readUInt16LE(offset + 28);
    const name = zip.toString('utf8', offset + 46, nameEnd);
    offset = nameEnd + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
    if (name.endsWith('/') || !wanted(name)) continue;
    if (zip.readUInt32LE(local) !== LOCAL) throw new Error(`Unreadable zip entry ${name}.`);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + packed);
    if (method !== 0 && method !== 8) throw new Error(`Zip entry ${name} uses an unsupported compression method.`);
    const body = method === 0 ? data : inflate(name, data, maxBytes);
    if (crc32(body) !== sum) throw new Error(`Zip entry ${name} is damaged.`);
    yield { name, body };
  }
}
