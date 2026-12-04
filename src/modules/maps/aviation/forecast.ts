// Forecasts for the airport screen's MOS and Forecast tabs. Ported from the website's
// weatherData.js (loadMos, loadDaily, loadDailyFromNws).
//   MOS:      backend GET /weather/stations/{ID}/mos
//   Forecast: backend GET /weather/stations/{ID}/daily, and when the backend has nothing,
//             the NWS API (api.weather.gov points -> forecast) directly from the device.
// The last good answer for each airport is kept in AsyncStorage and returned with
// { stale: true, savedAt } when nothing fresh can be had (no signal).
import AsyncStorage from '@react-native-async-storage/async-storage';

import { api } from '@/modules/core/api';

import type { StaleInfo } from './liveData';

/* ---------- Types ---------- */

export type MosHour = {
  time: string;
  category?: string | null;
  wind?: { direction?: number | null; speed_kt?: number | null } | null;
  ceiling?: { code?: number | null } | null;
  visibility?: { code?: number | null } | null;
  clouds?: { code?: string | null } | null;
  obstruction?: { code?: string | null } | null;
  temp_f?: number | null;
  dewpoint_f?: number | null;
  precip_6h?: { chance?: number | null } | null;
  tstorm_6h?: { chance?: number | null } | null;
  high_f?: number | null;
  low_f?: number | null;
};

export type MosResult = StaleInfo & {
  available: boolean;
  mos: { station: string; model: string; issued_at: string; distance_km?: number | null; hours: MosHour[] } | null;
};

export type DailyPeriod = {
  name: string;
  starts_at: string | null;
  ends_at: string | null;
  is_daytime: boolean;
  temperature: number | null;
  temperature_unit: string;
  precip_chance: number | null;
  wind_speed: string | null;
  wind_direction: string | null;
  summary: string | null;
  detail: string | null;
};

export type DailyResult = StaleInfo & {
  available: boolean;
  covered?: boolean;
  /** 'browser' when fetched straight from the NWS API. */
  via?: string;
  daily: { updated_at: string | null; periods: DailyPeriod[] } | null;
};

/* ---------- Saved copies ---------- */

type Saved<T> = { savedAt: number; data: T };

async function readSaved<T>(key: string): Promise<Saved<T> | null> {
  try {
    const text = await AsyncStorage.getItem(key);
    if (!text) return null;
    const saved = JSON.parse(text) as Saved<T>;
    return saved && typeof saved.savedAt === 'number' && saved.data ? saved : null;
  } catch {
    return null;
  }
}

async function writeSaved<T>(key: string, data: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data } satisfies Saved<T>));
  } catch {
    // Not critical.
  }
}

const CACHE_MS = 5 * 60 * 1000;
const memo = new Map<string, { at: number; p: Promise<unknown> }>();
function cached<T>(key: string, make: () => Promise<T>, keep: (v: T) => boolean): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p as Promise<T>;
  const entry = { at: Date.now(), p: make() as Promise<unknown> };
  memo.set(key, entry);
  entry.p.then(
    (v) => {
      if (!keep(v as T) && memo.get(key) === entry) memo.delete(key);
    },
    () => {
      if (memo.get(key) === entry) memo.delete(key);
    },
  );
  return entry.p as Promise<T>;
}

const upper = (id: string | null | undefined) => String(id || '').toUpperCase();

/* ---------- MOS ---------- */

/** Rejects only when the backend can't be reached and there is no saved copy. */
export function loadMos(id: string | null | undefined): Promise<MosResult> {
  const ident = upper(id);
  const saveKey = `@fe/aviation/mos/${ident}`;
  return cached(
    `mos:${ident}`,
    async () => {
      try {
        const { data } = await api<MosResult>(`/weather/stations/${encodeURIComponent(ident)}/mos`);
        if (data?.available && data.mos?.hours?.length) void writeSaved(saveKey, data);
        return data;
      } catch (err) {
        const saved = await readSaved<MosResult>(saveKey);
        if (saved) return { ...saved.data, stale: true, savedAt: saved.savedAt };
        throw err;
      }
    },
    (v) => !v.stale,
  );
}

/* ---------- Daily forecast ---------- */

const NWS = 'https://api.weather.gov';

type NwsPeriod = {
  name?: string;
  startTime?: string;
  endTime?: string;
  isDaytime?: boolean;
  temperature?: number;
  temperatureUnit?: string;
  probabilityOfPrecipitation?: { value?: number | null };
  windSpeed?: string;
  windDirection?: string;
  shortForecast?: string;
  detailedForecast?: string;
};
type NwsForecast = { properties?: { updateTime?: string; generatedAt?: string; periods?: NwsPeriod[] } };

/** Same shape as the backend's /daily answer. */
export async function loadDailyFromNws(lon: number, lat: number): Promise<DailyResult | null> {
  const get = async <T>(url: string) => {
    const res = await fetch(url, { headers: { Accept: 'application/geo+json' } });
    return { status: res.status, json: res.ok ? ((await res.json()) as T) : null };
  };
  const point = await get<{ properties?: { forecast?: string } }>(`${NWS}/points/${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`);
  if (point.status === 404) return { available: true, covered: false, daily: null, via: 'browser' };
  const url = point.json?.properties?.forecast;
  if (!url || !String(url).startsWith(`${NWS}/`)) return null;
  const fc = await get<NwsForecast>(url);
  const props = fc.json?.properties;
  const periods = props?.periods;
  if (!props || !Array.isArray(periods)) return null;
  return {
    available: true,
    covered: true,
    via: 'browser',
    daily: {
      updated_at: props.updateTime || props.generatedAt || null,
      periods: periods.map((p) => ({
        name: p.name || '',
        starts_at: p.startTime || null,
        ends_at: p.endTime || null,
        is_daytime: p.isDaytime !== false,
        temperature: p.temperature ?? null,
        temperature_unit: p.temperatureUnit || 'F',
        precip_chance: p.probabilityOfPrecipitation?.value ?? null,
        wind_speed: p.windSpeed || null,
        wind_direction: p.windDirection || null,
        summary: p.shortForecast || null,
        detail: p.detailedForecast || null,
      })),
    },
  };
}

/**
 * Backend first, then the NWS API directly (needs `pos`), then the saved copy.
 * Rejects only when all three have nothing.
 */
export function loadDaily(id: string | null | undefined, pos?: [number, number] | null): Promise<DailyResult> {
  const ident = upper(id);
  const saveKey = `@fe/aviation/daily/${ident}`;
  return cached(
    `daily:${ident}`,
    async () => {
      let answer: DailyResult | undefined;
      let failure: unknown;
      try {
        const { data } = await api<DailyResult>(`/weather/stations/${encodeURIComponent(ident)}/daily`);
        answer = data;
        if (answer?.available) {
          if (answer.covered && answer.daily?.periods?.length) void writeSaved(saveKey, answer);
          return answer;
        }
      } catch (err) {
        failure = err;
      }
      if (pos) {
        const direct = await loadDailyFromNws(pos[0], pos[1]).catch(() => null);
        if (direct) {
          if (direct.covered && direct.daily?.periods?.length) void writeSaved(saveKey, direct);
          return direct;
        }
      }
      const saved = await readSaved<DailyResult>(saveKey);
      if (saved) return { ...saved.data, stale: true, savedAt: saved.savedAt };
      if (failure) throw failure;
      if (answer) return answer;
      throw new Error('Daily forecast unavailable');
    },
    (v) => !v.stale,
  );
}
