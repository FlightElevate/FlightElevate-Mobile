// Airport search for the map's search box.
//
// The list comes from the airports file the map already keeps on the phone
// (aviation/airports.geojson, saved by aviationData.ts), so search works
// without signal. If that file is not there yet, the website's
// airport-points.json is downloaded instead (same data, compact rows).
import { File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import { derived, yieldToUi } from './derivedCache';
import { distanceNm } from './navMath';

/** L large, M medium, S small, W seaplane base. */
export type AirportKind = 'L' | 'M' | 'S' | 'W' | (string & {});

export type AirportEntry = {
  ident: string;
  /** "" when the airport has no IATA code. */
  iata: string;
  name: string;
  kind: AirportKind;
  lon: number;
  lat: number;
  elevation: number | null;
};

/** An airport with the upper-case text prepared once so each keystroke is a cheap scan. */
export type IndexedAirport = AirportEntry & {
  /** Identifier pilots type (ident), upper case. */
  id: string;
  iataUp: string;
  /** Name, upper case. */
  nm: string;
};

export type AirportHit = IndexedAirport & {
  score: number;
  weight: number;
  /** Nautical miles from `near`, or null. */
  dist: number | null;
};

export type SearchOptions = {
  limit?: number;
  /** [lon, lat]; closer airports win ties. */
  near?: readonly [number, number] | null;
  /** Only these kinds, e.g. ["L", "M"]. */
  kinds?: readonly string[] | null;
};

// Properties of the saved airports.geojson features.
type SavedFeature = {
  properties?: { ident?: string; code?: string; name?: string; kind?: string; elevation?: number | null };
  geometry?: { coordinates?: [number, number] };
};

// airport-points.json rows: [ident, iata, name, kind, lon, lat, elevation ft]
type AirportRow = [string, string | null, string, string, number, number, number | null];

const toIndexed = (a: AirportEntry): IndexedAirport => ({
  ...a,
  id: String(a.ident || '').toUpperCase(),
  iataUp: String(a.iata || '').toUpperCase(),
  nm: String(a.name || '').toUpperCase(),
});

async function fromSavedFile(): Promise<AirportEntry[] | null> {
  try {
    const file = new File(Paths.document, 'aviation', 'airports.geojson');
    if (!file.exists) return null;
    const body = JSON.parse(await file.text()) as { features?: SavedFeature[] };
    const list: AirportEntry[] = [];
    for (const f of body.features || []) {
      const p = f.properties;
      const c = f.geometry?.coordinates;
      if (!p?.ident || !c) continue;
      list.push({
        ident: p.ident,
        iata: p.code && p.code !== p.ident ? p.code : '',
        name: p.name || '',
        kind: p.kind || 'S',
        lon: c[0],
        lat: c[1],
        elevation: p.elevation ?? null,
      });
    }
    return list.length ? list : null;
  } catch {
    return null;
  }
}

async function fromWebsite(): Promise<AirportEntry[] | null> {
  try {
    const res = await fetch(`${WEB_URL}/aviation/airport-points.json`);
    if (!res.ok) return null;
    const body = (await res.json()) as { airports?: AirportRow[] };
    const rows = Array.isArray(body?.airports) ? body.airports : [];
    if (!rows.length) return null;
    return rows.map(([ident, iata, name, kind, lon, lat, elevation]) => ({ ident, iata: iata || '', name, kind, lon, lat, elevation: elevation ?? null }));
  } catch {
    return null;
  }
}

// Airports as a flat list for search. Built once; empty (and tried again next
// time) when there is no saved file and no signal.
let airportIndex: Promise<IndexedAirport[]> | undefined;
export function loadAirportIndex(): Promise<IndexedAirport[]> {
  airportIndex ??= (async () => {
    // Compact rows saved on the device (aviation/airportindex.json), rebuilt when airports.geojson
    // changes: much smaller than the GeoJSON, so search is ready quickly without blocking typing.
    const rows = await derived<AirportRow[]>('airportindex', ['airports.geojson'], async () => {
      const list = (await fromSavedFile()) ?? (await fromWebsite());
      return (list ?? []).map((a): AirportRow => [a.ident, a.iata || null, a.name, a.kind, a.lon, a.lat, a.elevation ?? null]);
    });
    if (!rows.length) airportIndex = undefined;
    await yieldToUi();
    return rows.map(([ident, iata, name, kind, lon, lat, elevation]) => toIndexed({ ident, iata: iata || '', name, kind, lon, lat, elevation: elevation ?? null }));
  })();
  return airportIndex;
}

export const KIND_WEIGHT: Record<string, number> = { L: 6, M: 4, S: 0, W: -2 };

// Find airports by identifier (KIMM, IMM, 3I4, JFK) or by words in the name.
// Best matches first: exact code, code prefix, name starts with, name contains.
// Ties go to bigger airports, then to the closest one to `near` ([lon, lat]).
// `kinds` limits to some airport kinds, e.g. ["L", "M"].
/**
 * Airports renamed with a new code: pilots still type the old code and name, so they find them.
 * KDJT was Palm Beach International (KPBI / PBI) until 2025.
 */
const ALIASES: Record<string, { codes: string[]; names: string[] }> = {
  KDJT: { codes: ['KPBI', 'PBI'], names: ['PALM BEACH INTERNATIONAL', 'PB'] },
};

/** First letters of the words of a name: "PALM BEACH INTERNATIONAL AIRPORT" -> "PBIA". */
const initials = (name: string): string =>
  name
    .split(/[\s\-/]+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('');

export function searchAirports(index: readonly IndexedAirport[] | null | undefined, query: string | null | undefined, { limit = 30, near = null, kinds = null }: SearchOptions = {}): AirportHit[] {
  const q = String(query || '').trim().toUpperCase();
  if (!q || !index?.length) return [];
  const words = q.split(/\s+/);
  const hits: AirportHit[] = [];
  for (const a of index) {
    if (kinds && !kinds.includes(a.kind)) continue;
    let score = 0;
    // US fields are often typed without the K: IMM for KIMM.
    const noK = a.id.length === 4 && a.id[0] === 'K' ? a.id.slice(1) : null;
    const alias = ALIASES[a.id];
    if (a.id === q || a.iataUp === q || alias?.codes.includes(q)) score = 100;
    else if (alias && (alias.codes.some((c) => c.startsWith(q)) || alias.names.some((n) => n.startsWith(q)))) score = 80;
    else if (noK === q) score = 100;
    else if (a.id.startsWith(q) || a.iataUp.startsWith(q) || (noK !== null && noK.startsWith(q))) score = 80;
    else if (words.every((w) => a.nm.startsWith(w) || a.nm.includes(` ${w}`))) score = 60;
    // Initials of the name: "PB" for Palm Beach, "FLL" style shorthand for longer names.
    else if (q.length >= 2 && words.length === 1 && initials(a.nm).startsWith(q)) score = 50;
    else if (a.nm.includes(q)) score = 40;
    if (!score) continue;
    hits.push({ ...a, score, weight: KIND_WEIGHT[a.kind] ?? 0, dist: near ? distanceNm(near[0], near[1], a.lon, a.lat) : null });
  }
  hits.sort((x, y) => {
    if (x.score !== y.score) return y.score - x.score;
    // Same code on two airports (MQJ is a US field and a Russian one): the closer wins.
    if (x.score === 100) return (x.dist ?? 0) - (y.dist ?? 0) || y.weight - x.weight;
    return y.weight - x.weight || (x.dist ?? 0) - (y.dist ?? 0) || x.id.localeCompare(y.id);
  });
  return hits.slice(0, limit);
}
