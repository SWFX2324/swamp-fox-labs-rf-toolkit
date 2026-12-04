// The ITU's monthly ionosphere maps (ionosMM.bin, from ITU-R P.1239) packed
// to download: each is 10.7 MB as shipped, and this format plus gzip brings it
// to about 6.4 MB, with every value exactly as the ITU ships it.
//
// A map file holds foF2 and M(3000)F2 as 32-bit floats, each for
// [SSN 0, 100][241 longitudes][121 latitudes][24 hours], hour innermost, in
// Fortran records: 5 bytes before foF2, 10 between the two, 5 at the end. The
// ITU reader skips those bytes, so unpacking writes zeros there.
//
// Packing is lossless: each float's 32 bits, read as an integer, stored as its
// change from the hour before (the first hour of a series from the latitude
// before); then each of the four bytes in its own run, which gzip shrinks far
// better than interleaved. Neighbouring values share sign, exponent and top
// mantissa bits, so most changes are small. (Rounding the values instead, even
// to 0.00001 MHz, moved a few of the engine's printed answers by a last digit.)

/** Values in each of the two arrays: hours × latitudes × longitudes × sunspot levels. */
export const MAP_VALUES = 24 * 121 * 241 * 2;
const HOURS = 24;
const SERIES_PER_LON = 121;
/** The ITU file's size, bytes. */
export const MAP_FILE_BYTES = 5 + MAP_VALUES * 4 + 10 + MAP_VALUES * 4 + 5;
const PLANES = 4;

/** Packs a map file's bytes (before gzip). */
export function packIonos(file: Uint8Array): Uint8Array {
  if (file.length !== MAP_FILE_BYTES) throw new Error(`ionosphere map should be ${MAP_FILE_BYTES} bytes, not ${file.length}`);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const total = MAP_VALUES * 2;
  const q = new Int32Array(total);
  for (let a = 0; a < 2; a++) {
    const start = a === 0 ? 5 : 5 + MAP_VALUES * 4 + 10;
    for (let i = 0; i < MAP_VALUES; i++) q[a * MAP_VALUES + i] = view.getInt32(start + i * 4, true);
  }
  const out = new Uint8Array(total * PLANES);
  for (let b = 0; b < total; b += HOURS) {
    for (let h = 0; h < HOURS; h++) {
      const i = b + h;
      const prev = h > 0 ? q[i - 1] : (b / HOURS) % SERIES_PER_LON === 0 ? 0 : q[i - HOURS];
      const d = (q[i] - prev) | 0;
      for (let p = 0; p < PLANES; p++) out[p * total + i] = (d >>> (8 * p)) & 0xff;
    }
  }
  return out;
}

/** Unpacks to the ITU file's layout, ready for the engine to read. */
export function unpackIonos(packed: Uint8Array): Uint8Array {
  const total = MAP_VALUES * 2;
  if (packed.length !== total * PLANES) throw new Error("packed ionosphere map is the wrong size");
  const file = new Uint8Array(MAP_FILE_BYTES);
  const view = new DataView(file.buffer);
  const q = new Int32Array(total);
  for (let b = 0; b < total; b += HOURS) {
    for (let h = 0; h < HOURS; h++) {
      const i = b + h;
      const prev = h > 0 ? q[i - 1] : (b / HOURS) % SERIES_PER_LON === 0 ? 0 : q[i - HOURS];
      const d = packed[i] | (packed[total + i] << 8) | (packed[2 * total + i] << 16) | (packed[3 * total + i] << 24);
      q[i] = (prev + d) | 0;
    }
  }
  for (let a = 0; a < 2; a++) {
    const start = a === 0 ? 5 : 5 + MAP_VALUES * 4 + 10;
    for (let i = 0; i < MAP_VALUES; i++) view.setInt32(start + i * 4, q[a * MAP_VALUES + i], true);
  }
  return file;
}
