// What the route editor wants shown on the map while you work, shared by the main map and the
// small map inset: legs the parser could not join (an airway that doesn't connect two points)
// and a dashed preview of where a typed waypoint would go before you add it.
import { useSyncExternalStore } from 'react';

import type { Waypoint } from './flightPlan';
import type { RouteToken } from './routeParser';

export type Preview = { point: Waypoint; from: Waypoint | null; to: Waypoint | null };

type Hints = {
  /** The route text the bad legs belong to; they're ignored once the route changes. */
  route: string;
  /** Legs as [from ident, to ident]. */
  badLegs: [string, string][];
  preview: Preview | null;
};

let state: Hints = { route: '', badLegs: [], preview: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function setBadLegs(route: string, badLegs: [string, string][]) {
  state = { ...state, route, badLegs };
  emit();
}

export function setPreview(preview: Preview | null) {
  if (!preview && !state.preview) return;
  state = { ...state, preview };
  emit();
}

export const useRouteHints = () => useSyncExternalStore(subscribe, () => state);

/**
 * Legs to flag from a parse: an airway token that could not be followed sits between two points;
 * the leg drawn between those points is the one to show in red.
 */
export function badLegsFrom(tokens: readonly RouteToken[]): [string, string][] {
  const out: [string, string][] = [];
  tokens.forEach((t, i) => {
    if (t.status !== 'airway-error') return;
    const before = [...tokens.slice(0, i)].reverse().find((x) => !x.airway && x.points.length);
    const after = tokens.slice(i + 1).find((x) => !x.airway && x.points.length);
    const a = before?.points[before.points.length - 1]?.ident;
    const b = after?.points[0]?.ident;
    if (a && b) out.push([a, b]);
  });
  return out;
}
