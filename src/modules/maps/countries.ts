// Whose map data a person sees: the country of their Primary location plus the ones they added in
// Settings on the website (`map_countries` on the signed-in user; the rule itself is in the
// backend's app/Support/MapCountries.php). Port of the website's src/modules/map/countries.
//
// Data belongs to the country it comes from, not to the ground it lies on: everything from the FAA
// (navaids, fixes, airways, airspace, SUA, procedures, preferred routes, sectional and IFR charts)
// is US. Navaids elsewhere carry their own country (aviation/worldNavaids.ts).
// Not limited: airports (worldwide), weather, TFRs, terrain, the basemap.
//
// Development builds also have a testing switch (Settings) that replaces the account's countries on
// this device only. Release builds ignore it, so it can't get round countries a person hasn't got.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** Countries offered on the website. Keep in step with MapCountries::AVAILABLE in the backend. */
export const MAP_COUNTRIES = ['US', 'CA', 'IN'];
/** The testing switch's "Everywhere". */
export const EVERYWHERE = '*';

const TEST_KEY = 'map.testCountries.v1';
export const canTestCountries = __DEV__;

// null = no list from the backend (one older than this feature): no limit, like the website.
let account: string[] | null = null;
// null = follow the account.
let testing: string[] | null = null;
let ready = !canTestCountries;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const chosen = (): string[] | null => {
  const list = testing ?? account;
  return !list || list.includes(EVERYWHERE) ? null : list;
};

export function setAccountCountries(list: string[] | null | undefined): void {
  account = Array.isArray(list) && list.length ? [...new Set(list)] : null;
}

/** Testing switch: a list of countries, [EVERYWHERE], or null to follow the account again. */
export function setTestCountries(list: string[] | null): void {
  if (!canTestCountries) return;
  testing = list?.length ? list : null;
  emit();
  (testing ? AsyncStorage.setItem(TEST_KEY, JSON.stringify(testing)) : AsyncStorage.removeItem(TEST_KEY)).catch(() => {});
}

/** Is this country's data on? */
export const hasCountry = (code: string): boolean => {
  const list = chosen();
  return !list || list.includes(code);
};

/** Different for each choice: a key for caches and for starting the map again. */
export const countriesKey = (): string => {
  const list = chosen();
  return list ? [...list].sort().join(',') : 'all';
};

const NAMES: Record<string, string> = { US: 'United States', CA: 'Canada', IN: 'India' };
export const countryName = (code: string): string => NAMES[code] ?? code;
/** "India, United States", or "" when there is no limit. */
export const countriesText = (key: string = countriesKey()): string => (key === 'all' ? '' : key.split(',').map(countryName).join(', '));

/** A navaid's `country`: a code, or "US,CA" for the ones in Canada that the FAA lists itself. */
export const BOTH = 'US,CA';
export const navaidShown = (country: string): boolean => country.split(',').some(hasCountry);

/** The same rule as a map layer filter; undefined when there is no limit. */
export function navaidFilter(): unknown[] | undefined {
  const list = chosen();
  if (!list) return undefined;
  const values = list.includes('US') || list.includes('CA') ? [...list, BOTH] : list;
  return ['any', ...values.map((v) => ['==', ['get', 'country'], v])];
}

/** Why something from the FAA isn't there, or "" when it is another reason. */
export const usDataOffNote = (key: string = countriesKey()): string => (key === 'all' || key.split(',').includes('US') ? '' : 'United States map data is off.');

function subscribe(l: () => void) {
  listeners.add(l);
  if (!started && canTestCountries) {
    started = true;
    AsyncStorage.getItem(TEST_KEY)
      .then((raw) => {
        const list = raw ? (JSON.parse(raw) as unknown) : null;
        if (!testing && Array.isArray(list) && list.length) testing = list as string[];
      })
      .catch(() => {})
      .finally(() => {
        ready = true;
        emit();
      });
  }
  return () => {
    listeners.delete(l);
  };
}

const snapshot = () => (ready ? countriesKey() : null);

/**
 * Sets the account's countries and gives the current choice. `key` is null until the testing
 * choice has been read, so the map doesn't start twice. Screens that stay open pass `key` to the
 * functions above: the React Compiler keeps the result of a call with no arguments for good.
 * (Inside the map that is fine: a different key starts a new map.)
 */
export function useMapCountries(accountList: string[] | null | undefined): { key: string | null; testing: string[] | null } {
  setAccountCountries(accountList);
  const test = useSyncExternalStore(subscribe, () => testing, () => testing);
  const key = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { key, testing: test };
}
