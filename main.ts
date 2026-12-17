// robot-baker-20261217 — writes the entry image to the output directory.
//
// The artwork ships beside this file as entry.png. This program locates
// it relative to its own module URL (never the process working
// directory, which the grader may set anywhere), checks that it is a
// whole PNG of exactly 1024x1024 pixels and at most 1,048,576 bytes,
// then copies it to $MAKEFUN_OUTPUT_DIR/entry.png (default /output)
// and proves the copy is byte-identical with SHA-256.
//
// Node 22 standard library only; no network access.

import { createHash } from "node:crypto";
import {
  access,
  constants,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const MAX_BYTES = 1_048_576;
// The competition gate reads exactly this filename from the output
// directory, and the artwork ships beside this program under the same
// name. Naming it once keeps the source lookup and the output write
// from drifting apart if the name ever has to change.
const ENTRY_FILENAME = "entry.png";

// PNG files begin with this fixed 8-byte signature.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fail(message: string): never {
  console.error(`robot-baker: ${message}`);
  process.exit(1);
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// CRC-32 (IEEE 802.3 polynomial, as used by PNG chunk checksums).
// The table is built once so the per-chunk walk stays cheap.
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Walk every chunk in the file: each chunk's declared length must fit
// inside the file, its stored CRC must match the CRC computed over
// type+data, and the walk must end exactly at a final IEND chunk with
// no trailing bytes. This rejects truncated or corrupted PNGs that a
// header-only check would wave through.
function checkPngChunks(bytes: Buffer): void {
  let offset = 8; // just past the signature
  let sawIend = false;
  let idatCount = 0;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) {
      fail(`entry.png is truncated inside a chunk header at byte ${offset}`);
    }
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcEnd = dataEnd + 4;
    if (crcEnd > bytes.length) {
      fail(
        `entry.png chunk ${type} at byte ${offset} claims ${length} data ` +
          `bytes but the file ends early (truncated)`,
      );
    }
    // Chunk type codes are four ASCII letters by definition; anything
    // else means the walk has lost sync with the real chunk layout.
    if (!/^[A-Za-z]{4}$/.test(type)) {
      fail(`entry.png chunk at byte ${offset} has invalid type "${type}"`);
    }
    if (type === "IDAT") {
      idatCount += 1;
    }
    const storedCrc = bytes.readUInt32BE(dataEnd);
    const computedCrc = crc32(bytes.subarray(offset + 4, dataEnd));
    if (storedCrc !== computedCrc) {
      fail(
        `entry.png chunk ${type} at byte ${offset} fails its CRC check ` +
          `(stored ${storedCrc.toString(16)}, computed ${computedCrc.toString(16)})`,
      );
    }
    offset = crcEnd;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) {
    fail("entry.png has no IEND chunk; the file is incomplete");
  }
  // A PNG with only IHDR+IEND passes every structural check above but
  // carries no pixels at all. Require at least one IDAT chunk so the
  // file is a whole image, not just a well-formed envelope.
  if (idatCount === 0) {
    fail("entry.png has no IDAT chunk; it contains no image data");
  }
  if (offset !== bytes.length) {
    fail(
      `entry.png has ${bytes.length - offset} trailing bytes after IEND`,
    );
  }
}

// Read the width/height out of the IHDR chunk. In a valid PNG the
// IHDR chunk is always first: 8 signature bytes, then a 4-byte chunk
// length, the 4-byte type "IHDR", then width and height as big-endian
// uint32 values at offsets 16 and 20.
function checkPngHeader(bytes: Buffer): void {
  if (bytes.length < 33) {
    fail(`entry.png is only ${bytes.length} bytes; too short to be a PNG`);
  }
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail("entry.png does not start with the PNG signature");
  }
  const ihdrLength = bytes.readUInt32BE(8);
  const ihdrType = bytes.toString("ascii", 12, 16);
  if (ihdrType !== "IHDR" || ihdrLength !== 13) {
    fail(`first PNG chunk is ${ihdrType}/${ihdrLength}, expected IHDR/13`);
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    fail(
      `entry.png is ${width}x${height}, expected ${EXPECTED_WIDTH}x${EXPECTED_HEIGHT}`,
    );
  }
  // The rest of IHDR: bit depth, colour type, compression, filter,
  // interlace. Dimensions alone do not make a decodable image — an
  // impossible bit-depth/colour-type pairing or a non-zero
  // compression/filter byte is a corrupt header that decoders reject.
  const bitDepth = bytes[24];
  const colourType = bytes[25];
  const compression = bytes[26];
  const filter = bytes[27];
  const interlace = bytes[28];
  const validDepths: Record<number, number[]> = {
    0: [1, 2, 4, 8, 16], // greyscale
    2: [8, 16], // truecolour
    3: [1, 2, 4, 8], // indexed
    4: [8, 16], // greyscale + alpha
    6: [8, 16], // truecolour + alpha
  };
  if (!validDepths[colourType]?.includes(bitDepth)) {
    fail(
      `entry.png IHDR has invalid bit depth ${bitDepth} for colour type ${colourType}`,
    );
  }
  if (compression !== 0 || filter !== 0) {
    fail(
      `entry.png IHDR compression/filter bytes are ${compression}/${filter}, expected 0/0`,
    );
  }
  if (interlace !== 0 && interlace !== 1) {
    fail(`entry.png IHDR interlace byte is ${interlace}, expected 0 or 1`);
  }
}

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  const sourcePath = join(here, ENTRY_FILENAME);
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const outputPath = join(outputDir, ENTRY_FILENAME);

  let source: Buffer;
  try {
    source = await readFile(sourcePath);
  } catch {
    fail(`cannot read entry.png beside main.ts (${sourcePath})`);
  }

  if (source.length > MAX_BYTES) {
    fail(`entry.png is ${source.length} bytes; limit is ${MAX_BYTES}`);
  }
  checkPngHeader(source);
  checkPngChunks(source);
  const sourceHash = sha256(source);

  // Safety guard: the clear-and-copy below empties the output
  // directory. If MAKEFUN_OUTPUT_DIR ever pointed at (or above) the
  // directory holding this program, that clear would delete the
  // source entry.png — and main.ts itself — before the copy. Refuse
  // to run rather than destroy the entry.
  const resolvedOutputDir = resolve(outputDir);
  if (
    resolvedOutputDir === here ||
    sourcePath.startsWith(resolvedOutputDir + sep)
  ) {
    fail(
      `output directory ${outputDir} contains the source entry.png; ` +
        `refusing to clear it`,
    );
  }

  // Prepare the output directory. The directory itself must survive
  // (the grader may mount it read-only-parent / writable-dir), so we
  // only remove its contents, never the directory.
  await mkdir(outputDir, { recursive: true });
  // Preflight: fail early with a clear message if the output
  // directory is not writable, instead of dying midway through the
  // clear-and-copy sequence with a raw errno.
  try {
    await access(outputDir, constants.W_OK);
  } catch {
    fail(`output directory ${outputDir} is not writable`);
  }
  for (const name of await readdir(outputDir)) {
    await rm(join(outputDir, name), { recursive: true, force: true });
  }

  await copyFile(sourcePath, outputPath);

  const written = await readFile(outputPath);
  if (!written.equals(source) || sha256(written) !== sourceHash) {
    fail("copied entry.png does not match the source byte-for-byte");
  }

  const info = await stat(outputPath);
  // Re-check the gate on the file as written, not just as read: the
  // output must still satisfy the size cap and the dimension rule.
  if (info.size !== source.length || info.size > MAX_BYTES) {
    fail(
      `written entry.png is ${info.size} bytes; expected ${source.length} ` +
        `and at most ${MAX_BYTES}`,
    );
  }
  checkPngHeader(written);
  console.log(
    `robot-baker: wrote ${outputPath} (${info.size} bytes, ` +
      `${EXPECTED_WIDTH}x${EXPECTED_HEIGHT}, sha256 ${sourceHash})`,
  );
}

await main();
