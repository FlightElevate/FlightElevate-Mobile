// Keeps SIDs / STARs in the route joined up: loads the procedure files for the departure and the
// destination, and once they are in, re-reads a route whose SID / STAR words have no points yet
// (typed before the files were loaded, or a plan opened from the website).
import { useEffect, useState } from 'react';

import { loadAirportIndex } from '../aviation/airportSearch';
import { getFlightPlan, setFlightPlan } from './store';
import { withApproachPoints, withParsedRoute, type FlightPlanState } from './flightPlan';
import { loadNavData } from './navData';
import { approachPoints, departureEnd, loadProcedures, type AirportProcedures } from './procedures';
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
/** Routes already read again for missing limits, so a route that still lacks them is not read in a loop. */
const refreshed = new Set<string>();

/**
 * Route words that should be procedures but have no points in the plan yet, or procedure points
 * saved before limits were kept as numbers (no `lim`): those are read again.
 */
function missing(plan: FlightPlanState, dep: AirportProcedures | null, arr: AirportProcedures | null): boolean {
  const w = words(plan.route);
  if (!refreshed.has(plan.route) && plan.waypoints.some((p) => p.proc && p.proc !== '@APP' && !('lim' in p))) {
    refreshed.add(plan.route);
    return true;
  }
  // A SID saved before the line ran along the runway (no climb-out to the far end yet).
  const [, rw, next] = plan.waypoints;
  const rwId = rw?.proc && /^RW\d/.test(rw.ident) ? rw.ident.slice(2) : null;
  if (rwId && next?.proc === rw.proc && !next.path && !next.arc && departureEnd(dep, rwId) && !refreshed.has(`${plan.route}#der`)) {
    refreshed.add(`${plan.route}#der`);
    return true;
  }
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
      if (!parsed.waypoints.some((w) => w.proc)) return;
      const next = withParsedRoute(current, current.route, parsed.waypoints);
      setFlightPlan({ ...next, activeLeg: current.activeLeg });
    })();
    return () => {
      live = false;
    };
  }, [dep, arr, plan]);

  // An approach saved before limits were kept as numbers: build its points again.
  useEffect(() => {
    const a = plan.approach;
    if (!arr || !a || a.airport !== last?.ident || refreshed.has(`@APP ${a.id}`) || !a.points.some((p) => !('lim' in p))) return;
    refreshed.add(`@APP ${a.id}`);
    const fresh = approachPoints(arr, a.id, a.transition);
    if (!fresh) return;
    const current = getFlightPlan();
    if (current.approach?.id !== a.id) return;
    const approach = { ...a, points: fresh.points, missed: fresh.missed };
    setFlightPlan({ ...current, approach, waypoints: withApproachPoints(current.waypoints, approach) });
  }, [arr, plan.approach, last?.ident]);

  return { dep, arr };
}
