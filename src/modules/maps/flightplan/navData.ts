// Navaids, fixes and airways for the route parser, read once from the files the map already keeps
// on the phone (aviation/navaids.geojson, fixes.geojson, airways.geojson, saved by aviationData.ts)
// so routes can be typed without signal. A missing file is downloaded from the website instead.
// Loaded on first use (about 10 MB, so not with the map).
import { File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import type { Waypoint } from './flightPlan';
import type { NavData } from './routeParser';

type Feature = { properties?: Record<string, unknown> | null; geometry?: { type?: string; coordinates?: unknown } | null };
type FeatureCollection = { features: Feature[] };

const EMPTY: FeatureCollection = { features: [] };

async function readDataset(name: string): Promise<FeatureCollection> {
  try {
    const file = new File(Paths.document, 'aviation', `${name}.geojson`);
    if (file.exists) {
      const body = JSON.parse(await file.text()) as FeatureCollection;
      if (Array.isArray(body?.features)) return body;
    }
  } catch {
    // Fall through to the website copy.
  }
  try {
    const res = await fetch(`${WEB_URL}/aviation/${name}.geojson`);
    if (!res.ok) return EMPTY;
    const body = (await res.json()) as FeatureCollection;
    return Array.isArray(body?.features) ? body : EMPTY;
  } catch {
    return EMPTY;
  }
}

const key3 = (lon: number, lat: number) => `${lon.toFixed(3)},${lat.toFixed(3)}`;
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Build the parser's lookup tables from the three datasets. */
export function buildNavData(nav: FeatureCollection, fix: FeatureCollection, awy: FeatureCollection): NavData {
  const byIdent = new Map<string, Waypoint[]>();
  const byPoint = new Map<string, Waypoint>();
  const add = (f: Feature, type: 'navaid' | 'fix') => {
    const p = f.properties || {};
    const c = f.geometry?.coordinates as [number, number] | undefined;
    const ident = str(p.ident);
    const lon = c?.[0];
    const lat = c?.[1];
    if (!ident || typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) return;
    const wp: Waypoint = {
      type,
      ident,
      name: str(p.name),
      kind: str(p.kind) || str(p.type),
      freq: str(p.freq),
      lon,
      lat,
      magvar: typeof p.magvar === 'number' ? p.magvar : null,
    };
    const list = byIdent.get(ident);
    if (list) list.push(wp);
    else byIdent.set(ident, [wp]);
    // A navaid wins the point name over a fix at the same spot.
    const k = key3(lon, lat);
    if (!byPoint.has(k) || type === 'navaid') byPoint.set(k, wp);
  };
  nav.features.forEach((f) => add(f, 'navaid'));
  fix.features.forEach((f) => add(f, 'fix'));
  // Airways: ident -> segments [[lon, lat] start, [lon, lat] end].
  const airways: NavData['airways'] = new Map();
  for (const f of awy.features) {
    const id = str(f.properties?.ident);
    const c = f.geometry?.type === 'LineString' ? (f.geometry.coordinates as [number, number][]) : null;
    if (!id || !c || c.length < 2) continue;
    const seg: [[number, number], [number, number]] = [c[0], c[c.length - 1]];
    const list = airways.get(id);
    if (list) list.push(seg);
    else airways.set(id, [seg]);
  }
  return { byIdent, byPoint, airways };
}

let navData: Promise<NavData> | undefined;
/** Loaded once; tried again next time if nothing could be read at all. */
export function loadNavData(): Promise<NavData> {
  navData ??= Promise.all([readDataset('navaids'), readDataset('fixes'), readDataset('airways')]).then(([nav, fix, awy]) => {
    if (!nav.features.length && !fix.features.length && !awy.features.length) navData = undefined;
    return buildNavData(nav, fix, awy);
  });
  return navData;
}
