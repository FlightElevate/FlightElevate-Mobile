// Everything the map-side planner views (route strip, profile, nav log) show, computed once from
// the plan: legs and totals, the climb / cruise / descent profile, winds aloft and the ground
// along the route. Same maths as the RoutePlanner panel.
import { useEffect, useMemo, useState } from 'react';

import { computePlanSafe, type FlightPlanState } from './flightPlan';
import { flyProfile, performanceOf } from './profile';
import { useRouteWinds } from './routeWinds';
import { terrainAlong, type TerrainProfile } from './terrain';

/** `active`: only then are winds aloft and terrain fetched (the strip and profile are showing). */
export function usePlanModel(plan: FlightPlanState, { active = true, terrain: wantTerrain = true }: { active?: boolean; terrain?: boolean } = {}) {
  const wps = plan.waypoints;
  const winds = useRouteWinds(active && wps.length > 1 && plan.cruiseAltFt != null);
  const perf = useMemo(() => performanceOf(plan.aircraft), [plan.aircraft]);
  const elev = useMemo(() => ({ dep: wps[0]?.elevation ?? 0, arr: wps.at(-1)?.elevation ?? 0 }), [wps]);
  const windAt = plan.cruiseAltFt ? winds.windAt : null;
  const result = useMemo(() => computePlanSafe(plan, { windAt }), [plan, windAt]);
  const profile = useMemo(() => {
    if (!plan.cruiseAltFt || wps.length < 2) return null;
    try {
      const r = flyProfile({ points: wps, cruiseAltFt: plan.cruiseAltFt, depElevFt: elev.dep, arrElevFt: elev.arr, perf, windAt: winds.windAt });
      return r && { ...r, withWind: Boolean(winds.windAt) };
    } catch {
      return null;
    }
  }, [plan.cruiseAltFt, wps, elev, perf, winds.windAt]);

  // Ground along the route, recomputed only when the waypoints move.
  const key = wps.map((w) => `${w.lon.toFixed(4)},${w.lat.toFixed(4)}`).join(';');
  const [terrain, setTerrain] = useState<{ key: string; value: TerrainProfile | null | undefined }>({ key: '', value: undefined });
  useEffect(() => {
    if (!active || !wantTerrain || wps.length < 2) return undefined;
    let live = true;
    setTerrain({ key, value: undefined });
    terrainAlong(wps).then(
      (value) => live && setTerrain({ key, value }),
      () => live && setTerrain({ key, value: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wantTerrain, active]);

  return {
    result,
    profile,
    perf,
    elev,
    winds,
    /** undefined while loading, null when it could not be had. */
    terrain: terrain.key === key ? terrain.value : undefined,
  };
}

export type PlanModel = ReturnType<typeof usePlanModel>;
