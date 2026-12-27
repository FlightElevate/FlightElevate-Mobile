import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { hasCountry } from './countries';
import { BASEMAP_LAYERS } from './mapStyle';

/**
 * Map filters, matching the website's layers panel: aviation layers (saved on the phone for
 * offline use), live weather and TFRs, and the basemap.
 */
export type AviationFilterKey =
  | 'airports'
  | 'airspace'
  | 'sua'
  | 'navaids'
  | 'tfrs'
  | 'airwaysLow'
  | 'airwaysHigh'
  | 'fixes';

/** Live weather layers: need signal (the last METAR/TFR copy is kept for offline). */
export type WeatherFilterKey = 'metars' | 'radar' | 'sigwx';

export type FilterKey =
  | AviationFilterKey
  | WeatherFilterKey
  | 'sectional'
  | 'airfields'
  | 'roads'
  | 'places'
  | 'water'
  | 'landcover'
  | 'buildings'
  | 'boundaries';

/** Chart presets, like VFR / IFR Low / IFR High on a Garmin or EFB (same as the website). */
export type ChartKey = 'vfr' | 'ifr_low' | 'ifr_high';

export type Filters = Record<FilterKey, boolean> & {
  /** The chart preset last picked (layers can still be switched one by one after it). */
  chart: ChartKey;
  /** The Sectional switch before an IFR chart turned it off, put back on VFR. */
  sectionalVfr: boolean;
  sectionalOpacity: number;
  /** Use downloaded country maps even when online (saves data; blank outside them). */
  preferDownloaded: boolean;
};

export const AVIATION_ROWS: { key: AviationFilterKey; label: string }[] = [
  { key: 'airports', label: 'Airports' },
  { key: 'airspace', label: 'Airspace B/C/D/E' },
  { key: 'sua', label: 'Special use airspace' },
  { key: 'navaids', label: 'Navaids' },
  { key: 'tfrs', label: 'TFRs (live)' },
  { key: 'airwaysLow', label: 'Airways low (Victor, T)' },
  { key: 'airwaysHigh', label: 'Airways high (Jet, Q)' },
  { key: 'fixes', label: 'Fixes and waypoints' },
];

export const WEATHER_ROWS: { key: WeatherFilterKey; label: string }[] = [
  { key: 'metars', label: 'METAR flight category' },
  { key: 'radar', label: 'Radar (US NEXRAD)' },
  { key: 'sigwx', label: 'SIGMET / G-AIRMET' },
];

export const FILTER_ROWS: { key: FilterKey; label: string }[] = [
  { key: 'sectional', label: 'Sectional chart (FAA)' },
  { key: 'airfields', label: 'Airfield outlines' },
  { key: 'roads', label: 'Roads and railways' },
  { key: 'places', label: 'Towns and place names' },
  { key: 'water', label: 'Water' },
  { key: 'landcover', label: 'Land cover and parks' },
  { key: 'buildings', label: 'Buildings' },
  { key: 'boundaries', label: 'Borders' },
];


/**
 * The website's presets (aviationOverlays.js CHART_PRESETS). Picking one sets these layers;
 * weather, TFRs and the route keep the pilot's choice. The FAA sectional is a VFR chart, so an IFR
 * preset turns it off and VFR puts it back as it was.
 */
export const CHART_PRESETS: { key: ChartKey; label: string; set: Partial<Record<FilterKey, boolean>> }[] = [
  {
    key: 'vfr',
    label: 'VFR',
    set: { airports: true, airspace: true, sua: true, navaids: true, airwaysLow: false, airwaysHigh: false, fixes: false, airfields: true, roads: true, places: true, water: true, landcover: true, buildings: true, boundaries: true },
  },
  {
    key: 'ifr_low',
    label: 'IFR Low',
    set: { airports: true, airspace: true, sua: true, navaids: true, airwaysLow: true, airwaysHigh: false, fixes: true, airfields: true, roads: false, places: true, water: true, landcover: false, buildings: false, boundaries: true },
  },
  {
    key: 'ifr_high',
    label: 'IFR High',
    set: { airports: true, airspace: false, sua: true, navaids: true, airwaysLow: false, airwaysHigh: true, fixes: true, airfields: false, roads: false, places: true, water: true, landcover: false, buildings: false, boundaries: true },
  },
];

/** Layers that are all FAA data: off, and greyed out in the panel, without US map data. */
const US_FILTERS: FilterKey[] = ['airspace', 'sua', 'airwaysLow', 'airwaysHigh', 'fixes', 'sectional'];
export const filterOff = (key: FilterKey) => US_FILTERS.includes(key) && !hasCountry('US');

/** What the map draws: the pilot's choices (kept as they are) less the layers they have no data for. */
export function drawnFilters(filters: Filters): Filters {
  if (hasCountry('US')) return filters;
  const off = Object.fromEntries(US_FILTERS.map((k) => [k, false]));
  return { ...filters, ...off, chart: 'vfr' };
}

/** The filter change for picking a chart preset. */
export function chartChange(filters: Filters, key: ChartKey): Partial<Filters> {
  const preset = CHART_PRESETS.find((p) => p.key === key);
  if (!preset) return {};
  const change: Partial<Filters> = { ...preset.set, chart: key };
  const wasIfr = filters.chart !== 'vfr';
  if (key === 'vfr') {
    if (wasIfr) change.sectional = filters.sectionalVfr;
  } else {
    if (!wasIfr) change.sectionalVfr = filters.sectional;
    change.sectional = false;
  }
  return change;
}

export const SECTIONAL_OPACITIES = [0.25, 0.5, 0.75, 1];

// Same defaults as the website.
const DEFAULTS: Filters = {
  airports: true,
  airspace: true,
  sua: true,
  navaids: true,
  tfrs: true,
  airwaysLow: false,
  airwaysHigh: false,
  fixes: false,
  metars: true,
  radar: false,
  sigwx: false,
  sectional: false,
  chart: 'vfr',
  sectionalVfr: false,
  sectionalOpacity: 1,
  preferDownloaded: false,
  airfields: true,
  roads: true,
  places: true,
  water: true,
  landcover: true,
  buildings: true,
  boundaries: true,
};

// Same rules the website uses to group the basemap's layers.
const AIRFIELD_LAYERS = ['landuse_aerodrome', 'landuse_runway', 'roads_runway', 'roads_taxiway'];
const startsWithAny = (id: string, prefixes: string[]) => prefixes.some((p) => id.startsWith(p));

/** Which basemap filter a layer belongs to (by its basemap id, without any "@country"). */
export function filterForLayer(id: string): FilterKey | null {
  if (AIRFIELD_LAYERS.includes(id)) return 'airfields';
  if (id.startsWith('roads_')) return 'roads';
  if (startsWithAny(id, ['places_', 'earth_label', 'address_label', 'pois'])) return 'places';
  if (id.startsWith('water')) return 'water';
  if (id === 'landcover' || id.startsWith('landuse_')) return 'landcover';
  if (id === 'buildings') return 'buildings';
  if (id.startsWith('boundaries')) return 'boundaries';
  return null;
}

/** Basemap layers that a filter can hide, each with the filter it belongs to. */
export const FILTERABLE_LAYERS = BASEMAP_LAYERS.flatMap((layer) => {
  const filter = filterForLayer(layer.id);
  return filter ? [{ layer, filter }] : [];
});

const STORAGE_KEY = 'map.filters.v1';

/** Filter choices, remembered on the device between app launches. */
export function useMapFilters() {
  const [filters, setFilters] = useState<Filters>(DEFAULTS);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => saved && setFilters({ ...DEFAULTS, ...JSON.parse(saved) }))
      .catch(() => {});
  }, []);

  const update = (change: Partial<Filters>) =>
    setFilters((current) => {
      const next = { ...current, ...change };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });

  const reset = () => update(DEFAULTS);

  return { filters, update, reset };
}
