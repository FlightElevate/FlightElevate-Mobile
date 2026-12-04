// Keeps SIDs / STARs in the route joined up: loads the procedure files for the departure and the
// destination, and once they are in, re-reads a route whose SID / STAR words have no points yet
// (typed before the files were loaded, or a plan opened from the website).
import { useEffect, useState } from 'react';

import { loadAirportIndex } from '../aviation/airportSearch';
import { getFlightPlan, setFlightPlan } from './store';
import { withParsedRoute, type FlightPlanState } from './flightPlan';
import { loadNavData } from './navData';
import { loadProcedures, type AirportProcedures } from './procedures';
import { parseRouteSafe } from './routeParser';

/** Procedures of an airport: undefined while loading, null when it has none (or isn't in the US). */
export function useAirportProcedures(ident: string | null | undefined): AirportProcedures | null | undefined {
  const [state, setState] = useState<{ ident: string; data: AirportProcedures | null } | null>(null);
  useEffect(() => {
    if (!ident) return;
    let live = true;
    loadProcedures(ident)
      .catch(() => null)
      .then((data) => live && setState({ ident, data }));
    return () => {
      live = false;
    };
  }, [ident]);
  if (!ident) return null;
  return state?.ident === ident ? state.data : undefined;
}

const words = (route: string) => route.split(/\s+/).filter(Boolean);

/** Route words that should be procedures but have no points in the plan yet. */
function missing(plan: FlightPlanState, dep: AirportProcedures | null, arr: AirportProcedures | null): boolean {
  const w = words(plan.route);
  return w.some((x, i) => {
    if (i === 0 || i === w.length - 1) return false;
    const looks = x.includes('.') || Boolean(dep?.sids?.[x] || arr?.stars?.[x]);
    return looks && !plan.waypoints.some((p) => p.proc === x);
  });
}

export function useProcedureSync(plan: FlightPlanState): { dep: AirportProcedures | null | undefined; arr: AirportProcedures | null | undefined } {
  const first = plan.waypoints[0];
  const last = plan.waypoints[plan.waypoints.length - 1];
  const dep = useAirportProcedures(first?.type === 'airport' ? first.ident : null);
  const arr = useAirportProcedures(plan.waypoints.length > 1 && last?.type === 'airport' ? last.ident : null);

  useEffect(() => {
    if (dep === undefined || arr === undefined || (!dep && !arr)) return;
    if (!missing(plan, dep, arr)) return;
    let live = true;
    (async () => {
      const [nav, airports] = await Promise.all([loadNavData().catch(() => null), loadAirportIndex().catch(() => null)]);
      const current = getFlightPlan();
      if (!live || current.route !== plan.route) return;
      const parsed = parseRouteSafe(current.route, {
        nav,
        airports,
        user: current.waypoints.filter((w) => w.type === 'user'),
        procs: { dep, arr, depRunway: current.departureRunway ?? null, arrRunway: current.arrivalRunway ?? null },
      });
      if (parsed.waypoints.some((w) => w.proc)) setFlightPlan({ ...withParsedRoute(current, current.route, parsed.waypoints), activeLeg: current.activeLeg });
    })();
    return () => {
      live = false;
    };
  }, [dep, arr, plan]);

  return { dep, arr };
}
