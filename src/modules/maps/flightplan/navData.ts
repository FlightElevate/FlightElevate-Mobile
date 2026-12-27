// Navaids, fixes and airways for the route parser, read once from the files the map already keeps
// on the phone (aviation/navaids.geojson, fixes.geojson, airways.geojson, saved by aviationData.ts)
// so routes can be typed without signal. A missing file is downloaded from the website instead.
// Loaded on first use (about 10 MB, so not with the map).
import { File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import { derived, yieldToUi } from '../aviation/derivedCache';
import { withWorldNavaids, worldNavaids } from '../aviation/worldNavaids';
import { countriesKey, countryName, hasCountry, navaidShown } from '../countries';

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
    const text = await res.text();
    const body = JSON.parse(name === 'navaids' ? withWorldNavaids(text, worldNavaids()) : text) as FeatureCollection;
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

// Compact copy of the three files, saved on the device (aviation/navindex.json): about a
// third of the size and no GeoJSON nesting, so later loads parse quickly and typing stays smooth.
type NavPoint = [ident: string, type: 0 | 1, lon: number, lat: number, name: string, kind: string, freq: string, magvar: number | null, country: string];
type NavSeg = [ident: string, lon1: number, lat1: number, lon2: number, lat2: number];
type CompactNav = { p: NavPoint[]; a: NavSeg[] };

function toCompact(nav: FeatureCollection, fix: FeatureCollection, awy: FeatureCollection): CompactNav {
  const p: NavPoint[] = [];
  const add = (f: Feature, type: 0 | 1) => {
    const q = f.properties || {};
    const c = f.geometry?.coordinates as [number, number] | undefined;
    const ident = str(q.ident);
    if (!ident || typeof c?.[0] !== 'number' || typeof c?.[1] !== 'number') return;
    p.push([ident, type, c[0], c[1], str(q.name), str(q.kind) || str(q.type), str(q.freq), typeof q.magvar === 'number' ? q.magvar : null, str(q.country)]);
  };
  nav.features.forEach((f) => add(f, 0));
  fix.features.forEach((f) => add(f, 1));
  const a: NavSeg[] = [];
  for (const f of awy.features) {
    const id = str(f.properties?.ident);
    const c = f.geometry?.type === 'LineString' ? (f.geometry.coordinates as [number, number][]) : null;
    if (!id || !c || c.length < 2) continue;
    a.push([id, c[0][0], c[0][1], c[c.length - 1][0], c[c.length - 1][1]]);
  }
  return { p, a };
}

/** Only the countries this person sees; fixes and airways are the FAA's. */
function fromCompact({ p, a }: CompactNav): FeatureCollection[] {
  const us = hasCountry('US');
  const nav: Feature[] = [];
  const fix: Feature[] = [];
  for (const [ident, type, lon, lat, name, kind, freq, magvar, country] of p) {
    if (type === 0 ? !navaidShown(country) : !us) continue;
    (type === 0 ? nav : fix).push({ properties: { ident, name, kind, freq, magvar }, geometry: { type: 'Point', coordinates: [lon, lat] } });
  }
  const awy: Feature[] = (us ? a : []).map(([ident, x1, y1, x2, y2]) => ({
    properties: { ident },
    geometry: { type: 'LineString', coordinates: [[x1, y1], [x2, y2]] },
  }));
  return [{ features: nav }, { features: fix }, { features: awy }];
}

/** The navaids left out, so the parser can say so instead of taking another place's short code. */
function hiddenNavaids({ p }: CompactNav): NonNullable<NavData['hidden']> {
  const hidden: NonNullable<NavData['hidden']> = new Map();
  for (const [ident, type, lon, lat, , , , , country] of p) {
    if (type !== 0 || navaidShown(country)) continue;
    const at = { lon, lat, country: countryName(country.split(',')[0]) };
    const list = hidden.get(ident);
    if (list) list.push(at);
    else hidden.set(ident, [at]);
  }
  return hidden;
}

let navData: Promise<NavData> | undefined;
let navDataFor = '';
/** Loaded once for the countries chosen; tried again next time if nothing could be read at all. */
export function loadNavData(): Promise<NavData> {
  if (navDataFor !== countriesKey()) {
    navData = undefined;
    navDataFor = countriesKey();
  }
  navData ??= (async () => {
    const compact = await derived('navindex-countries', ['navaids.geojson', 'fixes.geojson', 'airways.geojson'], async () => {
      const nav = await readDataset('navaids');
      await yieldToUi();
      const fix = await readDataset('fixes');
      await yieldToUi();
      const awy = await readDataset('airways');
      await yieldToUi();
      return toCompact(nav, fix, awy);
    });
    await yieldToUi();
    if (!compact.p.length && !compact.a.length) navData = undefined;
    const [nav, fix, awy] = fromCompact(compact);
    return { ...buildNavData(nav, fix, awy), hidden: hiddenNavaids(compact) };
  })();
  return navData;
}

/** Start loading in the background (e.g. when the planner opens) so the first route parses at once. */
export function preloadNavData() {
  void loadNavData().catch(() => {});
}
