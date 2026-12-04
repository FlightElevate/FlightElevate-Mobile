// Winds aloft data: NOAA's GFS forecast model, read straight from NOAA's free open-data copy on
// Amazon S3 (NOAA Open Data Dissemination, public domain, no key). No backend is involved: the
// app reads only the few fields it needs with HTTP range requests and decodes them itself
// (./grib2.ts). Port of the website's winds/windsData.js.
//
//   https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.YYYYMMDD/HH/atmos/gfs.tHHz.pgrb2.1p00.fFFF
//
// 1 degree global grid (360 x 181), runs at 00/06/12/18Z, 3-hourly steps. Each file has an ".idx"
// text index (byte offset of every field), so one level at one time costs two small reads: U+V
// wind (~150 KB) and temperature (~70 KB).
//
// Altitudes are the ones pilots know from the winds aloft forecast (3,000, 6,000, 9,000 ft ...).
// GFS gives winds on pressure levels, so each altitude is blended from the two pressure levels
// around it, using the standard atmosphere (pressure altitude).
import { decodeGrib2, type Grib2Field } from './grib2';

const BASE = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const STEP_H = 3;
const MAX_FH = 48;
// Frames offered: from the step before now to this far ahead.
const AHEAD_H = 36;
// How far back to look for a finished run (a run is complete to 48 h about 3.5-4 hours after its nominal time).
const RUNS_BACK = 5;
const META_MAX_AGE_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 48;

export const MS_TO_KT = 1.943844;

// GFS pressure levels (mb) in the 1 degree file, low to high altitude.
const PRESSURE_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200];

// Standard atmosphere: pressure (mb) -> pressure altitude (ft).
const altitudeOf = (mb: number): number => 145366.45 * (1 - (mb / 1013.25) ** 0.190284);

export type WindLevel = { id: string; label: string; short: string; ft?: number };

export const LEVELS: WindLevel[] = [
  { id: 'sfc', label: 'Surface', short: 'SFC' },
  { id: '3000', label: '3,000 ft', short: '3,000', ft: 3000 },
  { id: '6000', label: '6,000 ft', short: '6,000', ft: 6000 },
  { id: '9000', label: '9,000 ft', short: '9,000', ft: 9000 },
  { id: '12000', label: '12,000 ft', short: '12,000', ft: 12000 },
  { id: '18000', label: '18,000 ft', short: '18,000', ft: 18000 },
  { id: '24000', label: 'FL240', short: 'FL240', ft: 24000 },
  { id: '30000', label: 'FL300', short: 'FL300', ft: 30000 },
  { id: '34000', label: 'FL340', short: 'FL340', ft: 34000 },
  { id: '39000', label: 'FL390', short: 'FL390', ft: 39000 },
];
export const DEFAULT_LEVEL = '6000';

type Recipe = { u: string; v: string; t: string; weight: number };

// The fields to read for one altitude and how to blend them (idx names like "UGRD:850 mb").
export function levelRecipe(id: string): Recipe[] {
  if (id === 'sfc') return [{ u: 'UGRD:10 m above ground', v: 'VGRD:10 m above ground', t: 'TMP:2 m above ground', weight: 1 }];
  const ft = Number(id);
  const of = (mb: number) => ({ u: `UGRD:${mb} mb`, v: `VGRD:${mb} mb`, t: `TMP:${mb} mb` });
  for (let i = 0; i < PRESSURE_LEVELS.length - 1; i++) {
    const lo = PRESSURE_LEVELS[i];
    const hi = PRESSURE_LEVELS[i + 1];
    const a = altitudeOf(lo);
    const b = altitudeOf(hi);
    if (ft < a || ft > b) continue;
    const w = (ft - a) / (b - a); // 0 = at lo, 1 = at hi
    if (w < 0.03) return [{ ...of(lo), weight: 1 }];
    if (w > 0.97) return [{ ...of(hi), weight: 1 }];
    return [
      { ...of(lo), weight: 1 - w },
      { ...of(hi), weight: w },
    ];
  }
  // Just above the top level (FL390 is ~400 ft above 200 mb): use the top level.
  const top = PRESSURE_LEVELS[PRESSURE_LEVELS.length - 1];
  if (ft > altitudeOf(top) && ft - altitudeOf(top) < 1500) return [{ ...of(top), weight: 1 }];
  throw new Error(`No pressure level for ${id}`);
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const runDir = (run: number): string => {
  const d = new Date(run);
  return `gfs.${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}/${pad(d.getUTCHours())}/atmos`;
};
const fileUrl = (run: number, fh: number): string => `${BASE}/${runDir(run)}/gfs.t${pad(new Date(run).getUTCHours())}z.pgrb2.1p00.f${pad(fh, 3)}`;

/* ---------- Which run, which times ---------- */

export type WindFrame = { fh: number; time: number };
export type WindsMeta = { run: number; frames: WindFrame[]; nowIndex: number };

let metaCache: { at: number; promise: Promise<WindsMeta> } | null = null;

// Is this file published yet? Asked through the bucket listing, because S3's "not found" answers
// carry no CORS header.
async function exists(url: string): Promise<boolean> {
  const key = url.slice(BASE.length + 1);
  const res = await fetch(`${BASE}/?list-type=2&max-keys=1&prefix=${encodeURIComponent(key)}`, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`GFS listing HTTP ${res.status}`);
  return /<KeyCount>[1-9]/.test(await res.text());
}

// Newest run that has reached 48 h, and the frames to offer from it.
export function loadWindsMeta({ force = false }: { force?: boolean } = {}): Promise<WindsMeta> {
  if (!force && metaCache && Date.now() - metaCache.at < META_MAX_AGE_MS) return metaCache.promise;
  const promise = (async () => {
    const now = Date.now();
    const six = 6 * 3600 * 1000;
    let run = Math.floor(now / six) * six;
    for (let i = 0; i < RUNS_BACK; i++, run -= six) {
      if (await exists(`${fileUrl(run, MAX_FH)}.idx`)) return framesFor(run, now);
    }
    throw new Error('No recent GFS run found');
  })();
  metaCache = { at: Date.now(), promise };
  promise.catch(() => {
    if (metaCache?.promise === promise) metaCache = null;
  });
  return promise;
}

export function framesFor(run: number, now = Date.now()): WindsMeta {
  const hoursIn = (now - run) / 3600000;
  const first = Math.max(0, Math.min(MAX_FH, Math.floor(hoursIn / STEP_H) * STEP_H));
  const last = Math.min(MAX_FH, first + AHEAD_H);
  const frames: WindFrame[] = [];
  for (let fh = first; fh <= last; fh += STEP_H) frames.push({ fh, time: run + fh * 3600000 });
  let nowIndex = 0;
  frames.forEach((f, i) => {
    if (Math.abs(f.time - now) < Math.abs(frames[nowIndex].time - now)) nowIndex = i;
  });
  return { run, frames, nowIndex };
}

/* ---------- Reading fields ---------- */

type IdxRow = { name: string; start: number; end: number | null };
const idxCache = new Map<string, Promise<IdxRow[]>>();

export function parseIdx(text: string): IdxRow[] {
  const rows = text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(':');
      return { start: Number(parts[1]), name: `${parts[3]}:${parts[4]}` };
    });
  return rows.map((r, i) => ({ ...r, end: i + 1 < rows.length ? rows[i + 1].start - 1 : null }));
}

function loadIdx(url: string): Promise<IdxRow[]> {
  let p = idxCache.get(url);
  if (!p) {
    p = fetch(`${url}.idx`).then((res) => {
      if (!res.ok) throw new Error(`GFS index HTTP ${res.status}`);
      return res.text().then(parseIdx);
    });
    idxCache.set(url, p);
    p.catch(() => idxCache.delete(url));
    if (idxCache.size > 40) idxCache.delete(idxCache.keys().next().value as string);
  }
  return p;
}

// Merge fields that sit next to each other in the file into one range read.
export function rangesFor(index: IdxRow[], names: string[]): { start: number; end: number }[] {
  const picks = names.map((n) => {
    const row = index.find((r) => r.name === n);
    if (!row || row.end == null) throw new Error(`GFS field ${n} not found`);
    return row as IdxRow & { end: number };
  });
  picks.sort((a, b) => a.start - b.start);
  const ranges: { start: number; end: number }[] = [];
  for (const p of picks) {
    const last = ranges[ranges.length - 1];
    if (last && p.start === last.end + 1) last.end = p.end;
    else ranges.push({ start: p.start, end: p.end });
  }
  return ranges;
}

async function readFields(url: string, names: string[]): Promise<Grib2Field[]> {
  const index = await loadIdx(url);
  const ranges = rangesFor(index, names);
  const parts = await Promise.all(
    ranges.map(async (r) => {
      const res = await fetch(url, { headers: { Range: `bytes=${r.start}-${r.end}` } });
      if (res.status !== 206 && res.status !== 200) throw new Error(`GFS data HTTP ${res.status}`);
      return decodeGrib2(await res.arrayBuffer());
    }),
  );
  return parts.flat();
}

// Field identity: discipline 0, category 2 number 2/3 = U/V wind, category 0 number 0 = temperature.
const pickField = (fields: Grib2Field[], category: number, number: number): Grib2Field | undefined =>
  fields.find((f) => f.discipline === 0 && f.category === category && f.number === number);

/** One altitude at one time: wind U / V (m/s) and temperature (deg C) on a regular grid. */
export type WindGrid = { u: Float32Array; v: Float32Array; t: Float32Array; ni: number; nj: number; lat1: number; lon1: number; dLat: number; dLon: number };

async function buildGrid(run: number, fh: number, levelId: string): Promise<WindGrid> {
  const url = fileUrl(run, fh);
  const recipe = levelRecipe(levelId);
  let grid: WindGrid | null = null;
  for (const part of recipe) {
    const fields = await readFields(url, [part.u, part.v, part.t]);
    const u = pickField(fields, 2, 2);
    const v = pickField(fields, 2, 3);
    const t = pickField(fields, 0, 0);
    if (!u || !v || !t) throw new Error('GFS fields missing');
    const g = u.grid;
    if (!grid) {
      const n = g.ni * g.nj;
      grid = { u: new Float32Array(n), v: new Float32Array(n), t: new Float32Array(n), ni: g.ni, nj: g.nj, lat1: g.lat1, lon1: g.lon1, dLat: (g.lat2 - g.lat1) / (g.nj - 1), dLon: g.di };
    }
    const w = part.weight;
    for (let i = 0; i < grid.u.length; i++) {
      grid.u[i] += u.values[i] * w;
      grid.v[i] += v.values[i] * w;
      grid.t[i] += (t.values[i] - 273.15) * w;
    }
  }
  if (!grid) throw new Error('GFS: no fields');
  return grid;
}

const gridCache = new Map<string, Promise<WindGrid>>();

export function loadWindGrid(run: number, fh: number, levelId: string): Promise<WindGrid> {
  const key = `${run}/${fh}/${levelId}`;
  const hit = gridCache.get(key);
  if (hit) {
    gridCache.delete(key); // keep most recently used last
    gridCache.set(key, hit);
    return hit;
  }
  const p = buildGrid(run, fh, levelId);
  gridCache.set(key, p);
  p.catch(() => gridCache.delete(key));
  while (gridCache.size > CACHE_LIMIT) gridCache.delete(gridCache.keys().next().value as string);
  return p;
}

// Wind at a point, bilinear between the four grid points around it: { u, v } in m/s plus t in
// deg C, or null off the grid.
export function sampleGrid(grid: WindGrid, lon: number, lat: number): { u: number; v: number; t: number } | null {
  const { ni, nj, lat1, lon1, dLat, dLon } = grid;
  const fj = (lat - lat1) / dLat;
  if (!(fj >= 0 && fj <= nj - 1)) return null;
  let fi = (((lon - lon1) % 360) + 360) % 360;
  fi /= dLon;
  const i0 = Math.floor(fi);
  const j0 = Math.min(Math.floor(fj), nj - 2);
  const i1 = (i0 + 1) % ni; // wraps across the date line
  const x = fi - i0;
  const y = fj - j0;
  const a = j0 * ni + (i0 % ni);
  const b = j0 * ni + i1;
  const c = (j0 + 1) * ni + (i0 % ni);
  const d = (j0 + 1) * ni + i1;
  const mix = (arr: Float32Array) => (arr[a] * (1 - x) + arr[b] * x) * (1 - y) + (arr[c] * (1 - x) + arr[d] * x) * y;
  return { u: mix(grid.u), v: mix(grid.v), t: mix(grid.t) };
}

// Direction the wind blows FROM (degrees true, 1..360) and speed (knots).
export function windOf(u: number, v: number): { dir: number; kt: number } {
  const kt = Math.hypot(u, v) * MS_TO_KT;
  let dir = (Math.atan2(-u, -v) * 180) / Math.PI;
  if (dir <= 0) dir += 360;
  return { dir: kt < 0.5 ? 0 : Math.round(dir), kt };
}
