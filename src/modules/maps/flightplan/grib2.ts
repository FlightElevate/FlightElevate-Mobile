// A small GRIB2 reader, just enough for the NOAA GFS fields the winds aloft use: a regular lat/lon
// grid (grid template 3.0) packed with simple packing (5.0) or complex packing, with or without
// spatial differencing (5.2 / 5.3, what GFS uses). Other templates throw, so a format change at
// NOAA shows up as "unavailable" rather than wrong winds. Port of the website's winds/grib2.js.
//
// decodeGrib2(arrayBuffer) -> [{ discipline, category, number, grid, values }]
//   grid:   { ni, nj, lat1, lon1, lat2, lon2, di, dj, scan }
//   values: Float32Array of ni * nj values in file order (NaN = missing)

const SIGN16 = 0x8000;
const SIGN32 = 0x80000000;

// GRIB2 stores signed numbers as sign bit + magnitude, not two's complement.
const s16 = (v: number): number => (v & SIGN16 ? -(v & 0x7fff) : v);
const s32 = (v: number): number => (v >= SIGN32 ? -(v - SIGN32) : v);

class BitReader {
  private b: Uint8Array;
  private pos: number;
  constructor(bytes: Uint8Array, byteOffset: number) {
    this.b = bytes;
    this.pos = byteOffset * 8;
  }
  read(n: number): number {
    if (n === 0) return 0;
    let v = 0;
    let pos = this.pos;
    const b = this.b;
    // Up to 32 bits; kept in plain numbers (no >>> 0 overflow above 31 bits).
    for (let left = n; left > 0; ) {
      const byte = b[pos >> 3];
      const bitInByte = pos & 7;
      const take = Math.min(8 - bitInByte, left);
      const bits = (byte >> (8 - bitInByte - take)) & ((1 << take) - 1);
      v = v * (1 << take) + bits;
      left -= take;
      pos += take;
    }
    this.pos = pos;
    return v;
  }
  // Sign-magnitude integer in n bits.
  readSigned(n: number): number {
    const sign = this.read(1);
    const mag = this.read(n - 1);
    return sign ? -mag : mag;
  }
  align(): void {
    this.pos = Math.ceil(this.pos / 8) * 8;
  }
}

export type Grib2Grid = { ni: number; nj: number; lat1: number; lon1: number; lat2: number; lon2: number; di: number; dj: number; scan: number };
export type Grib2Field = { discipline: number; category: number; number: number; grid: Grib2Grid; values: Float32Array };

function readGrid(dv: DataView, o: number): Grib2Grid {
  const tpl = dv.getUint16(o + 12);
  if (tpl !== 0) throw new Error(`GRIB2 grid template 3.${tpl} not supported`);
  // Offsets below are the WMO octet numbers minus one.
  return {
    ni: dv.getUint32(o + 30),
    nj: dv.getUint32(o + 34),
    lat1: s32(dv.getUint32(o + 46)) / 1e6,
    lon1: s32(dv.getUint32(o + 50)) / 1e6,
    lat2: s32(dv.getUint32(o + 55)) / 1e6,
    lon2: s32(dv.getUint32(o + 59)) / 1e6,
    di: dv.getUint32(o + 63) / 1e6,
    dj: dv.getUint32(o + 67) / 1e6,
    scan: dv.getUint8(o + 71),
  };
}

type Packing = {
  n: number;
  tpl: number;
  ref: number;
  e: number;
  d: number;
  nbits: number;
  missingMgmt: number;
  ng: number;
  refWidth: number;
  widthBits: number;
  refLength: number;
  lengthInc: number;
  lastLength: number;
  lengthBits: number;
  order: number;
  extraBytes: number;
};

function readPacking(dv: DataView, o: number): Packing {
  const tpl = dv.getUint16(o + 9);
  const p: Packing = {
    n: dv.getUint32(o + 5),
    tpl,
    ref: dv.getFloat32(o + 11),
    e: s16(dv.getUint16(o + 15)),
    d: s16(dv.getUint16(o + 17)),
    nbits: dv.getUint8(o + 19),
    missingMgmt: 0,
    ng: 0,
    refWidth: 0,
    widthBits: 0,
    refLength: 0,
    lengthInc: 0,
    lastLength: 0,
    lengthBits: 0,
    order: 0,
    extraBytes: 0,
  };
  if (tpl === 2 || tpl === 3) {
    Object.assign(p, {
      missingMgmt: dv.getUint8(o + 22),
      ng: dv.getUint32(o + 31),
      refWidth: dv.getUint8(o + 35),
      widthBits: dv.getUint8(o + 36),
      refLength: dv.getUint32(o + 37),
      lengthInc: dv.getUint8(o + 41),
      lastLength: dv.getUint32(o + 42),
      lengthBits: dv.getUint8(o + 46),
      order: tpl === 3 ? dv.getUint8(o + 47) : 0,
      extraBytes: tpl === 3 ? dv.getUint8(o + 48) : 0,
    });
  } else if (tpl !== 0) {
    throw new Error(`GRIB2 data template 5.${tpl} not supported`);
  }
  return p;
}

// Simple packing: n values of nbits each.
function unpackSimple(bytes: Uint8Array, start: number, p: Packing): Float64Array {
  const out = new Float64Array(p.n);
  if (p.nbits === 0) return out; // constant field: every value is the reference
  const r = new BitReader(bytes, start);
  for (let i = 0; i < p.n; i++) out[i] = r.read(p.nbits);
  return out;
}

// Complex packing (WMO 5.2 / 5.3, same as NCEP g2clib's comunpack).
function unpackComplex(bytes: Uint8Array, start: number, p: Packing): { out: Float64Array; missing: Uint8Array | null } {
  const r = new BitReader(bytes, start);
  let ival1 = 0;
  let ival2 = 0;
  let minsd = 0;
  if (p.tpl === 3 && p.order > 0) {
    const nb = p.extraBytes * 8;
    ival1 = r.readSigned(nb);
    if (p.order === 2) ival2 = r.readSigned(nb);
    minsd = r.readSigned(nb);
  }
  const ng = p.ng;
  const gref = new Float64Array(ng);
  for (let g = 0; g < ng; g++) gref[g] = r.read(p.nbits);
  r.align();
  const gwidth = new Uint8Array(ng);
  for (let g = 0; g < ng; g++) gwidth[g] = r.read(p.widthBits) + p.refWidth;
  r.align();
  const glen = new Uint32Array(ng);
  for (let g = 0; g < ng; g++) glen[g] = r.read(p.lengthBits) * p.lengthInc + p.refLength;
  r.align();
  if (ng > 0) glen[ng - 1] = p.lastLength;

  const out = new Float64Array(p.n);
  const missing = p.missingMgmt ? new Uint8Array(p.n) : null;
  let k = 0;
  for (let g = 0; g < ng && k < p.n; g++) {
    const w = gwidth[g];
    const len = glen[g];
    const allOnes = w > 0 ? 2 ** w - 1 : 0;
    const refMissing = p.missingMgmt && gref[g] === 2 ** p.nbits - 1;
    for (let j = 0; j < len && k < p.n; j++, k++) {
      if (w === 0) {
        if (refMissing && missing) missing[k] = 1;
        out[k] = gref[g];
      } else {
        const x = r.read(w);
        if (missing && x === allOnes) missing[k] = 1;
        else out[k] = gref[g] + x;
      }
    }
  }

  // Undo spatial differencing, over the non-missing values in order.
  if (p.tpl === 3 && p.order > 0) {
    let n = 0;
    let prev1 = 0;
    let prev2 = 0;
    for (let i = 0; i < p.n; i++) {
      if (missing && missing[i]) continue;
      let v: number;
      if (n === 0) v = ival1;
      else if (n === 1 && p.order === 2) v = ival2;
      else if (p.order === 1) v = out[i] + minsd + prev1;
      else v = out[i] + minsd + 2 * prev1 - prev2;
      prev2 = prev1;
      prev1 = v;
      out[i] = v;
      n++;
    }
  }
  return { out, missing };
}

export function decodeGrib2(buffer: ArrayBuffer | Uint8Array): Grib2Field[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fields: Grib2Field[] = [];
  let msg = 0;
  while (msg + 16 <= bytes.length) {
    if (dv.getUint32(msg) !== 0x47524942) throw new Error('Not a GRIB message'); // "GRIB"
    if (dv.getUint8(msg + 7) !== 2) throw new Error('Only GRIB edition 2 is supported');
    const discipline = dv.getUint8(msg + 6);
    // 64-bit total length; GFS messages are far below 2^32.
    const total = dv.getUint32(msg + 8) * 2 ** 32 + dv.getUint32(msg + 12);
    const end = msg + total;
    if (end > bytes.length) throw new Error('GRIB message cut short');
    let o = msg + 16;
    let grid: Grib2Grid | null = null;
    let pack: Packing | null = null;
    let category = 0;
    let number = 0;
    let bitmap: Uint8Array | null = null;
    while (o < end - 4) {
      const len = dv.getUint32(o);
      const sec = dv.getUint8(o + 4);
      if (sec === 3) grid = readGrid(dv, o);
      else if (sec === 4) {
        category = dv.getUint8(o + 9);
        number = dv.getUint8(o + 10);
      } else if (sec === 5) pack = readPacking(dv, o);
      else if (sec === 6) {
        const ind = dv.getUint8(o + 5);
        if (ind === 0) bitmap = bytes.subarray(o + 6, o + len);
        else if (ind !== 255) throw new Error('GRIB2 predefined bitmaps not supported');
      } else if (sec === 7) {
        if (!grid || !pack) throw new Error('GRIB2 data before grid / packing');
        const start = o + 5;
        let packed: Float64Array;
        let missing: Uint8Array | null = null;
        if (pack.tpl === 0) packed = unpackSimple(bytes, start, pack);
        else ({ out: packed, missing } = unpackComplex(bytes, start, pack));
        const bscale = 2 ** pack.e;
        const dscale = 10 ** -pack.d;
        const count = grid.ni * grid.nj;
        const values = new Float32Array(count);
        let k = 0;
        for (let i = 0; i < count; i++) {
          if (bitmap && !(bitmap[i >> 3] & (0x80 >> (i & 7)))) {
            values[i] = NaN;
            continue;
          }
          values[i] = missing && missing[k] ? NaN : (pack.ref + packed[k] * bscale) * dscale;
          k++;
        }
        fields.push({ discipline, category, number, grid, values });
      }
      o += len;
    }
    msg = end;
  }
  return fields;
}
