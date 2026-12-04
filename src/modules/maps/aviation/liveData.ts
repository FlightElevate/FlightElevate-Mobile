// Live weather and airspace loaders for the map and the airport screen.
//
// METAR dots: every current METAR worldwide (about 5,000 stations) in one
// request, from our backend (GET /weather/metars/map), so the map never asks
// per area. There is no second source: when the backend can't be reached the
// last good copy is used (flagged stale), and with none saved the call throws
// so the screen can say "unavailable".
// Airport screen: the app's own /weather/stations/{icao} (METAR + TAF, the
// same data as the calendar's METAR badge), with aviationweather.gov as the
// fallback. TFRs: our backend first, then tfr.faa.gov directly.
//
// Offline: the last good answer is kept on the phone and returned with
// { stale: true, savedAt } when nothing fresh can be had. Station weather and
// NOTAMs are saved per airport in AsyncStorage; the (large) METAR and TFR
// maps are saved as files under aviation/live/.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

import { api, ApiError } from '@/modules/core/api';

/** Added to a result that is the last saved copy because nothing fresh could be had. */
export type StaleInfo = {
  /** True when this is an old saved copy (no signal or server down). */
  stale?: boolean;
  /** When the saved copy was fetched, ms since epoch. Set with stale. */
  savedAt?: number;
};

/* ---------- Small helpers ---------- */

// Answers are reused for a few minutes so flipping between tabs doesn't ask again.
const CACHE_MS = 5 * 60 * 1000;
type Cached<T> = { at: number; p: Promise<T> };

function cached<T>(cache: Map<string, Cached<T>>, key: string, make: () => Promise<T>, keep: (v: T) => boolean = () => true): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
  const p = make();
  const entry: Cached<T> = { at: Date.now(), p };
  cache.set(key, entry);
  p.then(
    (v) => {
      if (!keep(v) && cache.get(key) === entry) cache.delete(key);
    },
    () => {
      if (cache.get(key) === entry) cache.delete(key); // let Retry ask again
    },
  );
  return p;
}

type Saved<T> = { savedAt: number; data: T };

async function readSavedKey<T>(key: string): Promise<Saved<T> | null> {
  try {
    const text = await AsyncStorage.getItem(key);
    if (!text) return null;
    const saved = JSON.parse(text) as Saved<T>;
    return saved && typeof saved.savedAt === 'number' && saved.data ? saved : null;
  } catch {
    return null;
  }
}

async function writeSavedKey<T>(key: string, data: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data } satisfies Saved<T>));
  } catch {
    // Not critical.
  }
}

const liveFolder = () => new Directory(Paths.document, 'aviation', 'live');
const liveFile = (name: string) => new File(liveFolder(), name);

async function readLive<T>(name: string): Promise<Saved<T> | null> {
  try {
    const file = liveFile(name);
    if (!file.exists) return null;
    const saved = JSON.parse(await file.text()) as Saved<T>;
    return saved && typeof saved.savedAt === 'number' && saved.data ? saved : null;
  } catch {
    return null;
  }
}

function writeLive<T>(name: string, data: T): void {
  try {
    liveFolder().create({ intermediates: true, idempotent: true });
    liveFile(name).write(JSON.stringify({ savedAt: Date.now(), data } satisfies Saved<T>));
  } catch {
    // Not critical.
  }
}

const statusOf = (err: unknown): number | undefined => (err instanceof ApiError ? err.status : undefined);

/* ---------- METAR map ---------- */

/** One METAR dot. Everything but `id` can be missing; numbers may arrive as text. */
export type MetarProperties = {
  id: string;
  /** VFR, MVFR, IFR, LIFR or "". */
  cat?: string | null;
  raw?: string | null;
  /** Observation time as sent. */
  time?: string | null;
  temp?: string | number | null;
  dewp?: string | number | null;
  wdir?: string | number | null;
  wspd?: string | number | null;
  wgst?: string | number | null;
  vis?: string | number | null;
  altim?: string | number | null;
  wx?: string | null;
  /** 0 (always shown) to 3: how much you must zoom in before this dot shows. Set by rankStations. */
  rank?: number;
};

export type PointGeometry = { type: 'Point'; coordinates: [number, number] };

export type MetarFeature = { type: 'Feature'; geometry: PointGeometry; properties: MetarProperties };

export type MetarCollection = { type: 'FeatureCollection'; features: MetarFeature[] };

export type MetarMapResult = MetarCollection & StaleInfo;

// Thinning for low zoom: each station gets a "rank". Rank 0 stations are
// spread about one per 3 degree cell, rank 1 one per 1.5 degrees, rank 2
// one per 0.75 degrees, rank 3 the rest. The map shows more ranks as you
// zoom in, so the zoomed-out view is an even sprinkle, not a carpet.
// US ICAO stations (K...) win a cell first so the dots favour real airports.
const RANK_CELLS = [3, 1.5, 0.75];
export function rankStations<T extends { features?: MetarFeature[] }>(fc: T): T {
  const feats = fc?.features || [];
  const order = [...feats].sort((a, b) => {
    const ka = /^K[A-Z0-9]{3}$/.test(a.properties?.id || '') ? 0 : 1;
    const kb = /^K[A-Z0-9]{3}$/.test(b.properties?.id || '') ? 0 : 1;
    return ka - kb;
  });
  const taken = RANK_CELLS.map(() => new Set<string>());
  for (const f of order) {
    const [lon, lat] = f.geometry?.coordinates || [0, 0];
    let rank = RANK_CELLS.length;
    RANK_CELLS.forEach((size, i) => {
      const cell = `${Math.floor(lon / size)},${Math.floor(lat / size)}`;
      if (rank === RANK_CELLS.length && !taken[i].has(cell)) rank = i;
      if (i >= rank) taken[i].add(cell);
    });
    f.properties = { ...f.properties, rank };
  }
  return fc;
}

let backendMetars = true; // stop asking our backend after a 404

/** Every current METAR as map dots. Throws when there is no fresh copy and none saved. */
export async function loadMetars(): Promise<MetarMapResult> {
  let failure: unknown = new Error('METAR unavailable');
  if (backendMetars) {
    try {
      const { data } = await api<MetarCollection>('/weather/metars/map');
      if (data?.type === 'FeatureCollection') {
        const ranked = rankStations(data);
        writeLive('metars.json', ranked);
        return ranked;
      }
    } catch (err) {
      failure = err;
      const status = statusOf(err);
      if (status === 404 || status === 405) backendMetars = false;
    }
  }
  const saved = await readLive<MetarCollection>('metars.json');
  if (saved) return { ...saved.data, stale: true, savedAt: saved.savedAt };
  throw failure;
}

/* ---------- Airport screen weather ---------- */

export type StationMetar = {
  raw: string;
  /** The reporting station (may be a neighbour of the airport). */
  station: string;
  /** Set when the report comes from a nearby station because the airport has none. */
  distanceKm: number | null;
  /** VFR, MVFR, IFR, LIFR; null when unknown (use categoryFrom on the decoded METAR). */
  category: string | null;
  /** ISO time. */
  observedAt: string | null;
};

export type StationTaf = {
  raw: string;
  station: string;
  distanceKm: number | null;
};

/** METAR and TAF for one airport; use decodeMetar(metar.raw) and parseTaf(taf.raw) for the decoded parts. */
export type StationWeather = {
  metar: StationMetar | null;
  taf: StationTaf | null;
} & StaleInfo;

type BackendStation = {
  metar?: { raw?: string; station?: string; distance_km?: number | null; category?: string | null; observed_at?: string | null } | null;
  taf?: { raw?: string; station?: string; distance_km?: number | null } | null;
};

type AwcMetar = { rawOb?: string; icaoId?: string; fltCat?: string; obsTime?: number | string };
type AwcTaf = { rawTAF?: string; icaoId?: string };

const AWC = 'https://aviationweather.gov/api/data';

let backendStation = true;
const stationCache = new Map<string, Cached<StationWeather>>();

// aviationweather.gov, the same source our backend uses. ok is false when it could not be reached.
async function awcGet<T>(kind: 'metar' | 'taf', ident: string): Promise<{ ok: boolean; item: T | null }> {
  try {
    const res = await fetch(`${AWC}/${kind}?ids=${encodeURIComponent(ident)}&format=json`);
    if (!res.ok) return { ok: false, item: null };
    const data = (await res.json().catch(() => null)) as T[] | null;
    return { ok: true, item: Array.isArray(data) ? (data[0] ?? null) : null };
  } catch {
    return { ok: false, item: null };
  }
}

async function fetchStationWeather(ident: string): Promise<StationWeather> {
  const saveKey = `@fe/aviation/weather/${ident}`;
  // The backend takes four-character codes only.
  if (backendStation && /^[A-Z0-9]{4}$/.test(ident)) {
    try {
      const { data: w } = await api<BackendStation>(`/weather/stations/${encodeURIComponent(ident)}`);
      if (w && (w.metar || w.taf)) {
        const result: StationWeather = {
          metar: w.metar?.raw
            ? { raw: w.metar.raw, station: w.metar.station || ident, distanceKm: w.metar.distance_km ?? null, category: w.metar.category || null, observedAt: w.metar.observed_at || null }
            : null,
          taf: w.taf?.raw ? { raw: w.taf.raw, station: w.taf.station || ident, distanceKm: w.taf.distance_km ?? null } : null,
        };
        if (result.metar || result.taf) void writeSavedKey(saveKey, result);
        return result;
      }
    } catch (err) {
      const status = statusOf(err);
      if (status === 404 || status === 405) backendStation = false;
    }
  }
  // Fallback: aviationweather.gov directly (same source).
  const [m, t] = await Promise.all([awcGet<AwcMetar>('metar', ident), awcGet<AwcTaf>('taf', ident)]);
  if (!m.ok && !t.ok) {
    // Nothing could be reached: show the last known report.
    const saved = await readSavedKey<StationWeather>(saveKey);
    if (saved) return { metar: saved.data.metar ?? null, taf: saved.data.taf ?? null, stale: true, savedAt: saved.savedAt };
  }
  const result: StationWeather = {
    metar: m.item?.rawOb
      ? { raw: m.item.rawOb, station: m.item.icaoId || ident, distanceKm: null, category: m.item.fltCat || null, observedAt: Number(m.item.obsTime) > 0 ? new Date(Number(m.item.obsTime) * 1000).toISOString() : null }
      : null,
    taf: t.item?.rawTAF ? { raw: t.item.rawTAF, station: t.item.icaoId || ident, distanceKm: null } : null,
  };
  if (result.metar || result.taf) void writeSavedKey(saveKey, result);
  return result;
}

// METAR and TAF for one airport, for the airport screen. Never rejects: with
// nothing found and nothing saved it answers { metar: null, taf: null }.
export function loadStationWeather(id: string | null | undefined): Promise<StationWeather> {
  const ident = String(id || '').toUpperCase();
  return cached(stationCache, ident, () => fetchStationWeather(ident), (v) => !v.stale && Boolean(v.metar || v.taf));
}

/* ---------- TFRs ---------- */

/** What the map's TFR layer knows about each TFR. */
export type TfrProperties = {
  /** NOTAM number, e.g. "6/9800". */
  notam: string;
  type: string;
  title: string;
  /** ARTCC / facility. */
  facility: string;
  state: string;
};

/** GeoJSON geometry as the backend sends it (Polygon or MultiPolygon, [lon, lat]). */
export type TfrGeometry = { type: string; coordinates: unknown };

export type TfrFeature = { type: 'Feature'; geometry: TfrGeometry; properties: TfrProperties };

export type TfrCollection = { type: 'FeatureCollection'; features: TfrFeature[] };

export type TfrMapResult = TfrCollection & StaleInfo;

// Shapes come from the FAA's TFR map service; type and description from the TFR list.
const TFR = 'https://tfr.faa.gov';
const TFR_SHAPES = '/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsname=EPSG:4326';
let backendTfrs = true;

type FaaShapes = { features?: { id?: string; geometry?: TfrGeometry | null; properties?: { NOTAM_KEY?: string; LEGAL?: string; TITLE?: string; CNS_LOCATION_ID?: string; STATE?: string } | null }[] };
type FaaListItem = { notam_id?: string; type?: string; description?: string; facility?: string; state?: string };

async function loadTfrsFromFaa(): Promise<TfrCollection> {
  const [shapesRes, listRes] = await Promise.all([fetch(`${TFR}${TFR_SHAPES}`), fetch(`${TFR}/tfrapi/exportTfrList`)]);
  if (!shapesRes.ok) throw new Error(`TFR ${shapesRes.status}`);
  const shapes = (await shapesRes.json()) as FaaShapes;
  const list: unknown = listRes.ok ? await listRes.json().catch(() => []) : [];
  const byId = new Map((Array.isArray(list) ? (list as FaaListItem[]) : []).map((t) => [t.notam_id, t]));
  const features: TfrFeature[] = [];
  for (const f of shapes.features || []) {
    if (!f.geometry) continue;
    const p = f.properties || {};
    const notam = String(f.id || '').split('.').pop() || (p.NOTAM_KEY || '').split('-')[0];
    const info: FaaListItem = byId.get(notam) || {};
    features.push({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        notam,
        type: info.type || p.LEGAL || 'TFR',
        title: p.TITLE || info.description || '',
        facility: info.facility || p.CNS_LOCATION_ID || '',
        state: info.state || p.STATE || '',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Every TFR as map shapes. Throws when there is no fresh copy and none saved. */
export async function loadTfrs(): Promise<TfrMapResult> {
  let failure: unknown = new Error('TFR unavailable');
  if (backendTfrs) {
    try {
      const { data } = await api<TfrCollection>('/airspace/tfrs/map');
      if (data?.type === 'FeatureCollection') {
        writeLive('tfrs.json', data);
        return data;
      }
    } catch (err) {
      failure = err;
      const status = statusOf(err);
      if (status === 404 || status === 405) backendTfrs = false;
    }
  }
  try {
    const fc = await loadTfrsFromFaa();
    writeLive('tfrs.json', fc);
    return fc;
  } catch (err) {
    failure = err;
  }
  const saved = await readLive<TfrCollection>('tfrs.json');
  if (saved) return { ...saved.data, stale: true, savedAt: saved.savedAt };
  throw failure;
}

export type TfrAltitude = { floor?: string | number | null; ceiling?: string | number | null; name?: string | null };

/** One TFR's details for the TFR screen. Only `found: true` answers carry the rest. */
export type TfrDetail = {
  notam: string;
  found: boolean;
  /** "notam_store" (FAA NOTAM service) or the tfr.faa.gov detail file. */
  source?: string | null;
  text?: string | null;
  name?: string | null;
  /** ISO times. */
  starts_at?: string | null;
  ends_at?: string | null;
  issued_at?: string | null;
  estimated_end?: boolean | null;
  permanent?: boolean | null;
  schedule?: string | null;
  /** e.g. "Daily 1400-2200 UTC" */
  active_hours?: string | null;
  altitudes?: TfrAltitude[] | null;
  /** Regulation, e.g. "91.137" with its name. */
  rule?: string | null;
  rule_name?: string | null;
  purpose?: string | null;
  radius_nm?: number[] | null;
  uas_only?: boolean | null;
  fetched_at?: string | null;
};

const detailCache = new Map<string, Cached<TfrDetail>>();

// One TFR's details, from our backend (read from our own copy of the FAA's
// NOTAMs, or tfr.faa.gov's detail file as a fallback). Rejects when the backend can't be reached.
export function loadTfrDetail(notam: string | null | undefined): Promise<TfrDetail> {
  const key = String(notam || '');
  return cached(detailCache, key, async () => (await api<TfrDetail>(`/airspace/tfrs/detail?notam=${encodeURIComponent(key)}`)).data);
}

/* ---------- NOTAMs ---------- */

export type Notam = {
  id: string | number;
  number?: string | null;
  /** e.g. "Runway", "Airspace", "Obstruction". */
  category: string;
  /** Short text. */
  text?: string | null;
  full_text?: string | null;
  /** ISO times. */
  starts_at?: string | null;
  ends_at?: string | null;
  permanent?: boolean | null;
  estimated_end?: boolean | null;
  schedule?: string | null;
};

export type NotamsResult = {
  available: boolean;
  /** Reason the list is missing, e.g. "notams_url_not_found". */
  reason?: string | null;
  fetched_at?: string | null;
  notams: Notam[] | null;
} & StaleInfo;

const notamCache = new Map<string, Cached<NotamsResult>>();

// Current NOTAMs for the airport screen's NOTAMs tab, from our backend (which asks
// the FAA NOTAM Management Service and caches a few minutes). `stale: true` with
// `savedAt` means the last saved list is shown because the backend couldn't be reached.
// With no saved list the call rejects.
export function loadNotams(id: string | null | undefined): Promise<NotamsResult> {
  const ident = String(id || '').toUpperCase();
  const saveKey = `@fe/aviation/notams/${ident}`;
  return cached(
    notamCache,
    ident,
    async () => {
      try {
        const { data } = await api<NotamsResult>(`/weather/stations/${encodeURIComponent(ident)}/notams`);
        if (data?.available && Array.isArray(data.notams)) void writeSavedKey(saveKey, data);
        return data;
      } catch (err) {
        const saved = await readSavedKey<NotamsResult>(saveKey);
        if (saved) return { ...saved.data, stale: true, savedAt: saved.savedAt };
        throw err;
      }
    },
    (v) => !v.stale,
  );
}
