// Ground height along the route, for the 2D profile. Same source as the website
// (src/modules/map/elevation/dem.js): AWS Open Data "Terrain Tiles", Terrarium PNG, metres MSL,
// no key. Tiles are saved on the device the first time (Documents/terrain/z/x/y.png), so a
// route's profile works again without signal, and decoded tiles stay in memory while in use.
import { Directory, File, Paths } from 'expo-file-system';
import { decode } from 'fast-png';

import { distanceNm } from '../aviation/navMath';
import { yieldToUi } from '../aviation/derivedCache';
import type { Waypoint } from './flightPlan';
import { greatCircle } from './routeGeo';

const DEM_TILES = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
/** Zoom 10: about 150 m per pixel at mid latitudes, plenty for a profile and few tiles per route. */
const Z = 10;
const SIZE = 256;
const MAX_LAT = 85.0511287798;
const KEEP_TILES = 48;
const M_TO_FT = 3.28084;

type Tile = { data: ArrayLike<number>; channels: number };
const memory = new Map<string, Promise<Tile | null>>();

const dir = (x: number) => new Directory(Paths.document, 'terrain', String(Z), String(x));

async function readTile(x: number, y: number): Promise<Tile | null> {
  const file = new File(dir(x), `${y}.png`);
  try {
    if (!file.exists || !(file.size > 0)) {
      dir(x).create({ intermediates: true, idempotent: true });
      const url = DEM_TILES.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y));
      const temp = new File(dir(x), `${y}.download`);
      if (temp.exists) temp.delete();
      // Give up after 20 s so one stalled download can't hold up the whole profile.
      await Promise.race([
        File.downloadFileAsync(url, temp, { idempotent: true }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('terrain tile timeout')), 20000)),
      ]);
      if (file.exists) file.delete();
      temp.move(file);
    }
    const png = decode(await file.bytes());
    return { data: png.data, channels: png.channels };
  } catch {
    return null; // No signal and not saved yet: that stretch draws without terrain.
  }
}

function tile(x: number, y: number): Promise<Tile | null> {
  const key = `${x}/${y}`;
  let p = memory.get(key);
  if (!p) {
    p = readTile(x, y);
    memory.set(key, p);
    p.then((t) => t ?? memory.delete(key));
    if (memory.size > KEEP_TILES) memory.delete(memory.keys().next().value as string);
  }
  return p;
}

function pixelOf(lon: number, lat: number) {
  const n = 2 ** Z;
  const la = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  const xf = (((((lon + 180) / 360) % 1) + 1) % 1) * n;
  const yf = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n;
  const x = Math.min(n - 1, Math.floor(xf));
  const y = Math.min(n - 1, Math.max(0, Math.floor(yf)));
  const px = Math.min(SIZE - 1, Math.floor((xf - x) * SIZE));
  const py = Math.min(SIZE - 1, Math.max(0, Math.floor((yf - y) * SIZE)));
  return { x, y, px, py };
}

/** Ground height in feet MSL (open sea reads 0), or null when the tile can't be had. */
export async function groundFtAt(lon: number, lat: number): Promise<number | null> {
  const { x, y, px, py } = pixelOf(lon, lat);
  const t = await tile(x, y);
  if (!t) return null;
  const i = (py * SIZE + px) * t.channels;
  const m = t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
  return Math.max(0, m) * M_TO_FT;
}

export type TerrainProfile = {
  /** Distance from departure (nm) of each sample. */
  dist: number[];
  /** Ground height (ft MSL) of each sample; null where the tile was missing. */
  ft: (number | null)[];
  /** Distance from departure of each waypoint. */
  pointDist: number[];
  total: number;
};

/**
 * Ground heights along the route's great-circle legs, about `samples` points in all (at least
 * one every 2 nm on short routes). Yields to the UI between tiles so the map stays smooth.
 */
export async function terrainAlong(waypoints: readonly Waypoint[], samples = 240): Promise<TerrainProfile | null> {
  if (waypoints.length < 2) return null;
  const pointDist = [0];
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    pointDist.push(pointDist[i - 1] + distanceNm(a.lon, a.lat, b.lon, b.lat));
  }
  const total = pointDist[pointDist.length - 1];
  if (!(total > 0)) return null;
  const step = Math.max(0.25, Math.min(2, total / samples));
  const pts: { lon: number; lat: number; dist: number }[] = [];
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    const line = greatCircle([a.lon, a.lat], [b.lon, b.lat], step);
    let d = pointDist[i - 1];
    line.forEach(([lon, lat], k) => {
      if (k > 0) d += distanceNm(line[k - 1][0], line[k - 1][1], lon, lat);
      if (k > 0 || i === 1) pts.push({ lon, lat, dist: d });
    });
  }
  const dist: number[] = [];
  const ft: (number | null)[] = [];
  let lastTile = '';
  for (const p of pts) {
    const { x, y } = pixelOf(p.lon, p.lat);
    const key = `${x}/${y}`;
    if (key !== lastTile) {
      lastTile = key;
      await yieldToUi();
    }
    dist.push(p.dist);
    ft.push(await groundFtAt(p.lon, p.lat));
  }
  return { dist, ft, pointDist, total };
}
