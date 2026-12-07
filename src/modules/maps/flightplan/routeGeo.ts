// The planned route as GeoJSON for the map: great-circle legs (densified so long legs draw as the
// curve the aircraft flies) and the waypoints. No map or React in here.
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';

import { courseText, distanceNm, nmText, trueCourse } from '../aviation/navMath';
import type { Waypoint } from './flightPlan';
import { arcPoints } from './procedures';

type Pos = [number, number];

/** Points along the great circle between two [lon, lat] positions. */
export function greatCircle(from: Pos, to: Pos, maxStepNm = 20): Pos[] {
  const rad = Math.PI / 180;
  const [lon1, lat1] = [from[0] * rad, from[1] * rad];
  const [lon2, lat2] = [to[0] * rad, to[1] * rad];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2));
  if (!(d > 0)) return [from, to];
  const steps = Math.min(64, Math.max(2, Math.ceil((d * 3440.065) / maxStepNm)));
  const pts: Pos[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = Math.sin((1 - f) * d) / Math.sin(d);
    const b = Math.sin(f * d) / Math.sin(d);
    const x = a * Math.cos(lat1) * Math.cos(lon1) + b * Math.cos(lat2) * Math.cos(lon2);
    const y = a * Math.cos(lat1) * Math.sin(lon1) + b * Math.cos(lat2) * Math.sin(lon2);
    const z = a * Math.sin(lat1) + b * Math.sin(lat2);
    pts.push([Math.atan2(y, x) / rad, Math.atan2(z, Math.sqrt(x * x + y * y)) / rad]);
  }
  // Keep the line continuous across the date line (MapLibre draws longitudes beyond +-180).
  for (let i = 1; i < pts.length; i++) {
    while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360;
    while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360;
  }
  return pts;
}

/** One leg's line: the RF arc when the leg is one, else the great circle. */
export function legLine(a: Waypoint, b: Waypoint): Pos[] {
  if (b.arc) return arcPoints([a.lon, a.lat], [b.lon, b.lat], b.arc.center, b.arc.turn);
  if (b.path?.length) {
    // Through the given points (a SID's climb-out along the runway), then on to b.
    const stops: Pos[] = [[a.lon, a.lat], ...b.path, [b.lon, b.lat]];
    return stops.slice(1).flatMap((p, i) => greatCircle(stops[i], p).slice(i ? 1 : 0));
  }
  return greatCircle([a.lon, a.lat], [b.lon, b.lat]);
}

/** The stub between the airport's reference point and a runway threshold: not drawn, it is not flown. */
const runwayStub = (a: Waypoint, b: Waypoint) => (a.type === 'airport' && Boolean(b.proc) && /^RW\d/.test(b.ident)) || (b.type === 'airport' && Boolean(a.proc) && /^RW\d/.test(a.ident));

/** The missed approach as one dashed line (empty without an approach). */
export function missedLine(missed: readonly Waypoint[] | null | undefined): FeatureCollection<LineString> {
  const pts = missed ?? [];
  const coords: Pos[] = [];
  for (let i = 1; i < pts.length; i++) coords.push(...legLine(pts[i - 1], pts[i]));
  return { type: 'FeatureCollection', features: coords.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] };
}

export type RouteGeo = {
  legs: FeatureCollection<LineString>;
  points: FeatureCollection<Point>;
};

/**
 * Legs carry `state` ("past" | "active" | "next") and a label ("84 nm · 112°T"); points carry
 * `name` and `state` (the point the active leg flies to is "active").
 */
export function buildRouteGeo(waypoints: readonly Waypoint[], activeLeg = 0): RouteGeo {
  const legCount = Math.max(0, waypoints.length - 1);
  const active = Math.min(Math.max(0, Math.floor(activeLeg) || 0), Math.max(0, legCount - 1));
  const legState = (i: number) => (i < active ? 'past' : i === active ? 'active' : 'next');
  // Point i ends leg i-1: behind us, the one we fly to now, or ahead.
  const pointState = (i: number) => (i <= active ? 'past' : i === active + 1 ? 'active' : 'next');
  const points: Feature<Point>[] = waypoints.map((w, i) => ({
    type: 'Feature',
    properties: { name: w.limit ? `${w.ident}\n${w.limit}` : w.ident, state: legCount > 0 ? pointState(i) : 'next', proc: w.proc ? 1 : 0 },
    geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
  }));
  const legs: Feature<LineString>[] = [];
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    if (runwayStub(a, b)) continue;
    legs.push({
      type: 'Feature',
      // Procedure legs are short and many: no distance / course label on them.
      properties: { from: a.ident, to: b.ident, state: legState(i - 1), label: a.proc && b.proc ? '' : `${nmText(distanceNm(a.lon, a.lat, b.lon, b.lat))} · ${courseText(trueCourse(a.lon, a.lat, b.lon, b.lat))}T` },
      geometry: { type: 'LineString', coordinates: legLine(a, b) },
    });
  }
  return { legs: { type: 'FeatureCollection', features: legs }, points: { type: 'FeatureCollection', features: points } };
}
