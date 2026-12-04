// Flight profile: climb, cruise and descent worked out leg by leg with the wind at the altitude
// flown. Plain maths, no map or React. Port of the website's modules/map/flightplan/profile.js
// (that file was not in the read-only copy, so this is rebuilt from the website's tests and from
// how the Profile / Altitudes / Fuel screens use it).
//
//   groundSpeed(tc, tas, wind)  wind triangle -> ground speed, or null if the wind beats the aircraft
//   performanceOf(aircraft)     the aircraft's numbers with defaults filled in
//   flyProfile({...})           the whole flight: phases, totals, a track for the side view
//
// Constant climb / descent rates, no taxi, run-up or pattern. Very approximate.
// For planning reference only. Not for navigation.
import { distanceNm, trueCourse } from '../aviation/navMath';

const RAD = Math.PI / 180;

/** Wind: direction it blows FROM (degrees true), speed (kt), optional temperature (deg C). */
export type Wind = { dir: number; speed: number; temp?: number };
export type WindAt = (lon: number, lat: number, altFt: number) => Wind | null;

/** What the pilot typed about the aircraft. Empty (null / undefined) means "use the default". */
export type AircraftInput = {
  tas: number;
  /** Cruise fuel flow, gallons per hour. */
  fuelBurnGph: number | null;
  climbTas?: number | null;
  climbFpm?: number | null;
  climbGph?: number | null;
  descentTas?: number | null;
  descentFpm?: number | null;
  descentGph?: number | null;
};

export type Perf = {
  tas: number;
  climbTas: number;
  climbFpm: number;
  climbGph: number | null;
  descentTas: number;
  descentFpm: number;
  descentGph: number | null;
  cruiseGph: number | null;
};

const pos = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);

/** Wind triangle: true course, TAS, wind -> ground speed (kt), or null if the wind is stronger than the aircraft. */
export function groundSpeed(tc: number, tas: number, wind: Wind | null | undefined): number | null {
  if (!(tas > 0)) return null;
  if (!wind) return tas;
  const angle = (wind.dir - tc) * RAD;
  const s = (wind.speed / tas) * Math.sin(angle);
  if (Math.abs(s) >= 1) return null;
  const wca = Math.asin(s);
  const gs = tas * Math.cos(wca) - wind.speed * Math.cos(angle);
  return gs > 0 ? gs : null;
}

/** Wind correction angle (degrees, + = turn right) for the course, or null. */
export function windCorrection(tc: number, tas: number, wind: Wind | null | undefined): number | null {
  if (!wind || !(tas > 0)) return null;
  const s = (wind.speed / tas) * Math.sin((wind.dir - tc) * RAD);
  return Math.abs(s) >= 1 ? null : Math.asin(s) / RAD;
}

export function performanceOf(ac: Partial<AircraftInput> | null | undefined): Perf {
  const tas = pos(ac?.tas) ?? 110;
  const cruiseGph = pos(ac?.fuelBurnGph);
  return {
    tas,
    climbTas: pos(ac?.climbTas) ?? Math.round(tas * 0.75),
    climbFpm: pos(ac?.climbFpm) ?? 700,
    climbGph: pos(ac?.climbGph) ?? cruiseGph,
    descentTas: pos(ac?.descentTas) ?? tas,
    descentFpm: pos(ac?.descentFpm) ?? 500,
    descentGph: pos(ac?.descentGph) ?? cruiseGph,
    cruiseGph,
  };
}

export type ProfilePoint = { lon: number; lat: number };

export type PhaseStats = {
  dist: number;
  minutes: number;
  /** Gallons, null without a fuel flow. */
  fuel: number | null;
  gs: number | null;
  /** Average ground speed minus TAS: negative is headwind. */
  windComp: number | null;
};

export type TrackPoint = { dist: number; alt: number; minutes: number; fuel: number | null };

export type Profile = {
  cruiseAltFt: number;
  /** Highest altitude reached (below cruiseAltFt on a short route). */
  topAltFt: number;
  reachedCruise: boolean;
  /** Distance from departure to the top of climb. */
  tocDist: number;
  /** Distance from departure to the top of descent, null when there is no descent. */
  todDist: number | null;
  phases: { climb: PhaseStats; cruise: PhaseStats; descent: PhaseStats };
  totals: { dist: number; minutes: number; fuel: number | null };
  track: TrackPoint[];
  /** Distance along the route of each point, minutes elapsed at each point. */
  pointDist: number[];
  pointMinutes: number[];
  /** Set by the caller: were forecast winds used. */
  withWind?: boolean;
};

export type FlyInput = {
  points: readonly ProfilePoint[];
  cruiseAltFt: number;
  depElevFt?: number | null;
  arrElevFt?: number | null;
  perf: Perf;
  windAt?: WindAt | null;
};

class TooWindy extends Error {}

const STEP_FT = 500;
const CRUISE_CHUNK_NM = 10;

type Step = { dist: number; alt: number; minutes: number };

export function flyProfile({ points, cruiseAltFt, depElevFt, arrElevFt, perf, windAt }: FlyInput): Profile | null {
  const pts = points.filter((p) => p && Number.isFinite(p.lon) && Number.isFinite(p.lat));
  if (pts.length < 2 || !(cruiseAltFt > 0)) return null;
  const dep = Math.max(0, depElevFt || 0);
  const arr = Math.max(0, arrElevFt || 0);

  // Legs and where each point sits along the route.
  const legTc: number[] = [];
  const pointDist: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    legTc.push(trueCourse(a.lon, a.lat, b.lon, b.lat));
    pointDist.push(pointDist[i - 1] + distanceNm(a.lon, a.lat, b.lon, b.lat));
  }
  const D = pointDist[pointDist.length - 1];
  if (!(D > 0)) return null;

  const at = (d: number) => {
    const x = Math.min(Math.max(d, 0), D);
    let i = 1;
    while (i < pointDist.length - 1 && pointDist[i] < x) i++;
    const a = pts[i - 1];
    const b = pts[i];
    const span = pointDist[i] - pointDist[i - 1];
    const f = span > 0 ? (x - pointDist[i - 1]) / span : 0;
    const dl = ((b.lon - a.lon + 540) % 360) - 180;
    return { lon: a.lon + dl * f, lat: a.lat + (b.lat - a.lat) * f, tc: legTc[i - 1] };
  };
  const gsAt = (d: number, alt: number, tas: number): number => {
    const p = at(d);
    const wind = windAt ? windAt(p.lon, p.lat, alt) : null;
    const gs = groundSpeed(p.tc, tas, wind);
    if (gs === null) throw new TooWindy();
    return gs;
  };

  // Climb from the departure up to `top`, forward along the route.
  const climb = (top: number): { dist: number; minutes: number; steps: Step[] } => {
    const gain = top - dep;
    if (!(gain > 0)) return { dist: 0, minutes: 0, steps: [] };
    const n = Math.max(1, Math.ceil(gain / STEP_FT));
    const stepFt = gain / n;
    const steps: Step[] = [];
    let dist = 0;
    let minutes = 0;
    for (let k = 0; k < n; k++) {
      const m = stepFt / perf.climbFpm;
      const gs = gsAt(dist, dep + (k + 0.5) * stepFt, perf.climbTas);
      dist += (gs * m) / 60;
      minutes += m;
      steps.push({ dist, alt: dep + (k + 1) * stepFt, minutes });
    }
    return { dist, minutes, steps };
  };
  // Descent from `top` down to the destination, worked backward from the end of the route.
  const descent = (top: number): { dist: number; minutes: number; steps: Step[] } => {
    const drop = top - arr;
    if (!(drop > 0)) return { dist: 0, minutes: 0, steps: [] };
    const n = Math.max(1, Math.ceil(drop / STEP_FT));
    const stepFt = drop / n;
    const steps: Step[] = []; // dist / minutes counted from the end; alt reached at the step's top
    let dist = 0;
    let minutes = 0;
    for (let k = 0; k < n; k++) {
      const m = stepFt / perf.descentFpm;
      const gs = gsAt(D - dist, arr + (k + 0.5) * stepFt, perf.descentTas);
      dist += (gs * m) / 60;
      minutes += m;
      steps.push({ dist, alt: arr + (k + 1) * stepFt, minutes });
    }
    return { dist, minutes, steps };
  };

  try {
    let top = cruiseAltFt;
    let c = climb(top);
    let d = descent(top);
    let reached = true;
    if (c.dist + d.dist > D) {
      // Not enough room: find the highest altitude where climb and descent just meet.
      reached = false;
      let lo = Math.max(dep, arr);
      let hi = cruiseAltFt;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (climb(mid).dist + descent(mid).dist <= D) lo = mid;
        else hi = mid;
      }
      top = lo;
      c = climb(top);
      d = descent(top);
      const over = c.dist + d.dist;
      if (over > D) {
        // Even the lowest case does not fit (very short route, high field): squeeze it in.
        const f = D / over;
        const scale = (s: Step[]) => s.map((x) => ({ ...x, dist: x.dist * f, minutes: x.minutes * f }));
        c = { dist: c.dist * f, minutes: c.minutes * f, steps: scale(c.steps) };
        d = { dist: d.dist * f, minutes: d.minutes * f, steps: scale(d.steps) };
      }
    }

    // Cruise between the top of climb and the top of descent, in chunks so the wind can change along the way.
    const cruiseDist = Math.max(0, D - c.dist - d.dist);
    const chunks: Step[] = [];
    let cruiseMinutes = 0;
    if (cruiseDist > 1e-9) {
      const n = Math.max(1, Math.ceil(cruiseDist / CRUISE_CHUNK_NM));
      const len = cruiseDist / n;
      for (let k = 0; k < n; k++) {
        const gs = gsAt(c.dist + (k + 0.5) * len, top, perf.tas);
        cruiseMinutes += (len / gs) * 60;
        chunks.push({ dist: c.dist + (k + 1) * len, alt: top, minutes: cruiseMinutes });
      }
    }

    const fuelOf = (minutes: number, gph: number | null): number | null => (minutes <= 0 ? 0 : gph && gph > 0 ? (minutes * gph) / 60 : null);
    const stats = (dist: number, minutes: number, gph: number | null, tas: number): PhaseStats => {
      const gs = minutes > 0 ? (dist / minutes) * 60 : null;
      return { dist, minutes, fuel: fuelOf(minutes, gph), gs, windComp: gs === null ? null : gs - tas };
    };
    const phases = {
      climb: stats(c.dist, c.minutes, perf.climbGph, perf.climbTas),
      cruise: stats(cruiseDist, cruiseMinutes, perf.cruiseGph, perf.tas),
      descent: stats(d.dist, d.minutes, perf.descentGph, perf.descentTas),
    };
    const fuels = [phases.climb.fuel, phases.cruise.fuel, phases.descent.fuel];
    const totalMinutes = c.minutes + cruiseMinutes + d.minutes;
    const totals = { dist: D, minutes: totalMinutes, fuel: fuels.every((f) => f !== null) ? (fuels as number[]).reduce((s, f) => s + f, 0) : null };

    // The track, in flying order: departure, climb steps, cruise chunks, descent steps.
    const raw: { dist: number; alt: number; minutes: number; gph: number | null }[] = [];
    const push = (dist: number, alt: number, minutes: number, gph: number | null) => {
      raw.push({ dist, alt, minutes, gph });
    };
    c.steps.forEach((s) => push(s.dist, s.alt, s.minutes, perf.climbGph));
    chunks.forEach((s) => push(s.dist, s.alt, c.minutes + s.minutes, perf.cruiseGph));
    // Descent: stored from the end, so walk it back to front.
    const baseMin = c.minutes + cruiseMinutes;
    const dSteps = d.steps;
    for (let k = dSteps.length - 1; k >= 0; k--) {
      // Arrive at the altitude one step lower than dSteps[k].alt, which is the point dSteps[k-1] (or the end).
      const lowerDist = k > 0 ? dSteps[k - 1].dist : 0;
      const lowerMin = k > 0 ? dSteps[k - 1].minutes : 0;
      const alt = k > 0 ? dSteps[k - 1].alt : arr;
      push(D - lowerDist, alt, baseMin + (d.minutes - lowerMin), perf.descentGph);
    }
    // Cumulative fuel, each segment at its phase's flow.
    const track: TrackPoint[] = [{ dist: 0, alt: dep, minutes: 0, fuel: 0 }];
    let lastMin = 0;
    let fuel: number | null = 0;
    for (const r of raw) {
      const dm = r.minutes - lastMin;
      const part = fuelOf(dm, r.gph);
      fuel = fuel === null || part === null ? null : fuel + part;
      track.push({ dist: r.dist, alt: r.alt, minutes: r.minutes, fuel });
      lastMin = r.minutes;
    }
    // Close the track exactly on the destination.
    const end = track[track.length - 1];
    if (Math.abs(end.dist - D) > 1e-6) track.push({ dist: D, alt: arr, minutes: totalMinutes, fuel: end.fuel });
    else Object.assign(end, { dist: D, minutes: totalMinutes });
    if (totals.fuel !== null) track[track.length - 1].fuel = totals.fuel;

    const minutesAt = (dist: number): number => {
      let i = 1;
      while (i < track.length - 1 && track[i].dist < dist) i++;
      const a = track[i - 1];
      const b = track[i];
      const f = b.dist > a.dist ? Math.min(1, Math.max(0, (dist - a.dist) / (b.dist - a.dist))) : 1;
      return a.minutes + (b.minutes - a.minutes) * f;
    };
    const pointMinutes = pointDist.map((x) => minutesAt(x));
    pointMinutes[pointMinutes.length - 1] = totalMinutes;

    return {
      cruiseAltFt,
      topAltFt: Math.round(top / 10) * 10,
      reachedCruise: reached,
      tocDist: c.dist,
      todDist: d.dist > 0 ? D - d.dist : null,
      phases,
      totals,
      track,
      pointDist,
      pointMinutes,
    };
  } catch (e) {
    if (e instanceof TooWindy) return null;
    throw e;
  }
}
