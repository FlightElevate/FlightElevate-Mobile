// Building the route on the map: where a tapped point goes. Tapping near a leg puts the point into
// that leg (between its two waypoints); tapping elsewhere adds it at the end; with a waypoint
// picked in the route strip it goes right after that waypoint.
import { addWaypointFromMap, insertWaypoint, type FlightPlanState, type MapPoint } from './flightPlan';

const NM_PER_DEG = 60;

/** Distance (nm) from a point to the segment a-b, on a local flat projection (fine for taps). */
function toSegmentNm(p: [number, number], a: [number, number], b: [number, number]): number {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * k * NM_PER_DEG;
  const ay = (a[1] - p[1]) * NM_PER_DEG;
  const bx = (b[0] - p[0]) * k * NM_PER_DEG;
  const by = (b[1] - p[1]) * NM_PER_DEG;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** The leg (index of its first waypoint) nearest to a point, with its distance in nm. */
export function nearestLeg(plan: FlightPlanState, lon: number, lat: number): { index: number; nm: number } | null {
  const w = plan.waypoints;
  let best: { index: number; nm: number } | null = null;
  for (let i = 1; i < w.length; i++) {
    const nm = toSegmentNm([lon, lat], [w[i - 1].lon, w[i - 1].lat], [w[i].lon, w[i].lat]);
    if (!best || nm < best.nm) best = { index: i - 1, nm };
  }
  return best;
}

/** Nautical miles covered by one screen point at a zoom level and latitude (MapLibre, 512 px tiles). */
export function nmPerPoint(zoom: number, lat: number): number {
  return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom) / 1852;
}

/**
 * Put a tapped point into the route.
 * - `after` set (a waypoint picked in the strip): insert right after it.
 * - Within `legSlopNm` of a leg: insert into that leg.
 * - Otherwise: add at the end (the new destination).
 * Returns the new plan and the index the point landed at.
 */
export function placeFromMap(plan: FlightPlanState, p: MapPoint, { after, legSlopNm }: { after: number | null; legSlopNm: number }): { plan: FlightPlanState; index: number; existing?: boolean } {
  const appended = addWaypointFromMap(plan, p);
  const wp = appended.waypoints[appended.waypoints.length - 1];
  // Already on the route (same identifier): don't add it twice; the caller picks that waypoint instead.
  const existing = wp.type === 'user' ? -1 : plan.waypoints.findIndex((w) => w.ident.toUpperCase() === wp.ident.toUpperCase());
  if (existing >= 0) return { plan, index: existing, existing: true };
  if (after != null && after >= 0 && after < plan.waypoints.length - 1) {
    return { plan: insertWaypoint(plan, after + 1, wp), index: after + 1 };
  }
  const leg = nearestLeg(plan, p.lon, p.lat);
  if (leg && leg.nm <= legSlopNm) return { plan: insertWaypoint(plan, leg.index + 1, wp), index: leg.index + 1 };
  return { plan: appended, index: appended.waypoints.length - 1 };
}
