// The green "banana" on the map, as on Garmin units: an arc across your track showing where you
// will reach an altitude.
//
//   planned   no live flight: the arc sits on the route at the planned top of descent (TOD).
//   live      flying (GPS): an arc centred on you, along your track,
//               - level in cruise: where to start down to fly the planned descent (live TOD),
//                 moved for your actual altitude and ground speed;
//               - climbing: where you will reach the planned cruise altitude at your climb rate;
//               - descending: where you will reach the next planned altitude below you
//                 (a crossing limit, else the destination) at your descent rate.
//
// No map or React in here: plain maths on [lon, lat] positions, distances in nm.
import { distanceNm, trueCourse } from '../aviation/navMath';

type Pos = [number, number];
const R_NM = 3440.065;
const rad = Math.PI / 180;

/** `n` + 1 points along the great circle from a to b (the line the route layer draws). */
function along(a: Pos, b: Pos, n: number): Pos[] {
  const [lon1, lat1, lon2, lat2] = [a[0] * rad, a[1] * rad, b[0] * rad, b[1] * rad];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2));
  if (!(d > 0)) return [a, b];
  const out: Pos[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const x1 = Math.sin((1 - f) * d) / Math.sin(d);
    const x2 = Math.sin(f * d) / Math.sin(d);
    const x = x1 * Math.cos(lat1) * Math.cos(lon1) + x2 * Math.cos(lat2) * Math.cos(lon2);
    const y = x1 * Math.cos(lat1) * Math.sin(lon1) + x2 * Math.cos(lat2) * Math.sin(lon2);
    const z = x1 * Math.sin(lat1) + x2 * Math.sin(lat2);
    out.push([Math.atan2(y, x) / rad, Math.atan2(z, Math.sqrt(x * x + y * y)) / rad]);
  }
  return out;
}

/** The route as one line with the distance flown at each vertex (same distances as the profile). */
export type RouteLine = { coords: Pos[]; cum: number[] };

export function routeLine(points: readonly { lon: number; lat: number }[]): RouteLine {
  const coords: Pos[] = [];
  const cum: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const legNm = distanceNm(a.lon, a.lat, b.lon, b.lat);
    const seg = along([a.lon, a.lat], [b.lon, b.lat], Math.min(64, Math.max(1, Math.ceil(legNm / 5))));
    seg.forEach((p, k) => {
      if (i > 1 && k === 0) return;
      coords.push(p);
      cum.push(total + (legNm * k) / Math.max(1, seg.length - 1));
    });
    total += legNm;
  }
  return { coords, cum };
}

/** The point `distNm` from `pos` on the given true bearing. */
export function destination(pos: Pos, bearingDeg: number, distNm: number): Pos {
  const d = distNm / R_NM;
  const b = bearingDeg * rad;
  const [lon1, lat1] = [pos[0] * rad, pos[1] * rad];
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [lon2 / rad, lat2 / rad];
}

/** Where the route is `s` nm from the start, and its course there. */
export function pointAt(line: RouteLine, s: number): { pos: Pos; course: number } | null {
  const { coords, cum } = line;
  if (coords.length < 2) return null;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const a = coords[i - 1];
  const b = coords[i];
  const span = cum[i] - cum[i - 1];
  const f = span > 0 ? Math.min(1, Math.max(0, (s - cum[i - 1]) / span)) : 0;
  return { pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], course: trueCourse(a[0], a[1], b[0], b[1]) };
}

/** Distance along the route of the point nearest `pos`, and how far off the route `pos` is. */
export function project(line: RouteLine, pos: Pos): { s: number; offNm: number } | null {
  const { coords, cum } = line;
  if (coords.length < 2) return null;
  // Flat-earth around `pos` (nm), good to a few tenths over a segment.
  const kx = 60 * Math.cos(pos[1] * rad);
  const xy = (p: Pos) => [(p[0] - pos[0]) * kx, (p[1] - pos[1]) * 60];
  let best = { s: 0, offNm: Infinity };
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = xy(coords[i - 1]);
    const [bx, by] = xy(coords[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + dx * t, ay + dy * t);
    if (off < best.offNm) best = { s: cum[i - 1] + (cum[i] - cum[i - 1]) * t, offNm: off };
  }
  return best;
}

/** An arc of the circle of `radiusNm` round `center`, across `bearingDeg`, about `widthNm` wide. */
export function arc(center: Pos, bearingDeg: number, radiusNm: number, widthNm: number): Pos[] {
  const half = Math.min(60, (widthNm / 2 / Math.max(0.1, radiusNm)) / rad);
  const steps = 16;
  const out: Pos[] = [];
  for (let k = 0; k <= steps; k++) out.push(destination(center, bearingDeg - half + (2 * half * k) / steps, radiusNm));
  return out;
}

/** The arc's width: a short bar close in, wider further out, like the Garmin one. */
const widthFor = (distNm: number) => Math.min(6, Math.max(1.6, distNm * 0.45));

export type Banana = { coords: Pos[]; label: string; kind: 'tod' | 'toc' | 'alt' };

/** Planned TOD: an arc across the route at the top of descent (bulging the way you fly). */
export function plannedBanana(line: RouteLine, todDist: number | null | undefined): Banana | null {
  if (todDist == null || !(todDist > 0)) return null;
  const at = pointAt(line, todDist);
  if (!at) return null;
  const r = 3;
  return { coords: arc(destination(at.pos, at.course + 180, r), at.course, r, 3), label: 'TOD', kind: 'tod' };
}

export type LivePlan = {
  line: RouteLine;
  todDist: number | null;
  topAltFt: number;
  /** Distance along the route and planned altitude of each waypoint. */
  pointDist: readonly number[];
  pointAlt: readonly number[];
  arrElevFt: number;
  /** Shown on the arc when it marks reaching the destination (its identifier). */
  arrLabel?: string;
  descentFpm: number;
};

export type LiveFix = {
  pos: Pos;
  /** GPS altitude, ft (null when the GPS gives none: the planned cruise altitude is assumed). */
  altFt: number | null;
  gsKt: number;
  /** Course over ground, deg true. */
  courseDeg: number;
  /** Vertical speed from GPS altitude, ft/min (null until known). */
  vsFpm: number | null;
};

/** Below this rate of climb / descent you are "level". */
const LEVEL_FPM = 300;
/** Off the route by more than this: no TOD from the plan. */
const OFF_ROUTE_NM = 10;
const altText = (ft: number) => `${(Math.round(ft / 100) * 100).toLocaleString('en-US')}`;

/** The live arc, or null when there is nothing to show. */
export function liveBanana(plan: LivePlan, fix: LiveFix): Banana | null {
  if (!(fix.gsKt > 30) || !Number.isFinite(fix.courseDeg)) return null;
  const where = project(plan.line, fix.pos);
  if (!where || where.offNm > OFF_ROUTE_NM) return null;
  const alt = fix.altFt ?? plan.topAltFt;
  const nmPerMin = fix.gsKt / 60;
  const vs = fix.vsFpm;
  let dist: number;
  let label: string;
  let kind: Banana['kind'];

  if (vs != null && vs > LEVEL_FPM) {
    // Climbing: where you reach the planned cruise altitude.
    if (!(plan.topAltFt > alt + 100)) return null;
    dist = ((plan.topAltFt - alt) / vs) * nmPerMin;
    label = altText(plan.topAltFt);
    kind = 'toc';
  } else if (vs != null && vs < -LEVEL_FPM) {
    // Descending: where you reach the next planned altitude below you, else the destination.
    let target = plan.arrElevFt;
    let toArrival = true;
    for (let i = 0; i < plan.pointDist.length - 1; i++) {
      if (plan.pointDist[i] > where.s + 0.5 && plan.pointAlt[i] < alt - 100 && plan.pointAlt[i] > plan.arrElevFt + 100) {
        target = plan.pointAlt[i];
        toArrival = false;
        break;
      }
    }
    if (!(alt > target + 100)) return null;
    dist = ((alt - target) / -vs) * nmPerMin;
    label = toArrival ? plan.arrLabel || 'Field' : altText(target);
    kind = 'alt';
  } else {
    // Level: the top of descent for the planned descent, from your altitude and ground speed.
    if (plan.todDist == null) return null;
    const descentNm = ((alt - plan.topAltFt) / Math.max(100, plan.descentFpm)) * nmPerMin;
    dist = plan.todDist - where.s - descentNm;
    label = 'TOD';
    kind = 'tod';
  }
  if (!(dist > 0.3 && dist < 200)) return null;
  return { coords: arc(fix.pos, fix.courseDeg, dist, widthFor(dist)), label, kind };
}

/** Vertical speed (ft/min) from recent GPS altitudes: the slope over the last ~20 s. */
export function verticalSpeed(samples: readonly { t: number; altFt: number }[]): number | null {
  if (samples.length < 3) return null;
  const t0 = samples[0].t;
  const span = (samples[samples.length - 1].t - t0) / 1000;
  if (span < 6) return null;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of samples) {
    const x = (p.t - t0) / 60000;
    sx += x;
    sy += p.altFt;
    sxx += x * x;
    sxy += x * p.altFt;
  }
  const n = samples.length;
  const den = n * sxx - sx * sx;
  return den > 0 ? (n * sxy - sx * sy) / den : null;
}
