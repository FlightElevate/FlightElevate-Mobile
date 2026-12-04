// The current flight plan, kept on the phone (AsyncStorage) so it survives restarts, and shared by
// everything that calls useFlightPlan(): the map, the planner panel, the route layers.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { emptyPlan, parseFlights, parsePlan, PLAN_STORAGE_KEY, FLIGHTS_STORAGE_KEY, serializePlan, type FlightPlanState, type SavedFlight } from './flightPlan';

let current: FlightPlanState = emptyPlan();
let hydrated = false;
let touched = false; // changed before the saved copy was read: keep the change
let started = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    AsyncStorage.setItem(PLAN_STORAGE_KEY, serializePlan(current)).catch(() => {});
  }, 300);
}

function hydrate() {
  if (started) return;
  started = true;
  AsyncStorage.getItem(PLAN_STORAGE_KEY)
    .then((raw) => {
      if (!touched && raw) {
        current = parsePlan(raw);
        emit();
      }
    })
    .catch(() => {})
    .finally(() => {
      hydrated = true;
    });
}

/** Replace the current plan (saved to the phone a moment later). */
export function setFlightPlan(next: FlightPlanState): void {
  if (!hydrated) touched = true;
  current = next;
  emit();
  persist();
}

export function getFlightPlan(): FlightPlanState {
  return current;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  hydrate();
  return () => {
    listeners.delete(l);
  };
};

/** [plan, setPlan]: the persisted current plan. Every caller sees the same plan. */
export function useFlightPlan(): [FlightPlanState, (s: FlightPlanState) => void] {
  const plan = useSyncExternalStore(subscribe, getFlightPlan, getFlightPlan);
  return [plan, setFlightPlan];
}

/* ---------- Named flights saved on this phone ---------- */

export async function loadSavedFlights(): Promise<SavedFlight[]> {
  try {
    return parseFlights(await AsyncStorage.getItem(FLIGHTS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export async function storeSavedFlights(list: SavedFlight[]): Promise<void> {
  try {
    await AsyncStorage.setItem(FLIGHTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Not critical: the flight is still the current plan.
  }
}
