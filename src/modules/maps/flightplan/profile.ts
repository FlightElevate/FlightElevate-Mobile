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
import type { AircraftRef } from './aircraft';
import { distanceNm, trueCourse } from '../aviation/navMath';
import type { ProcLimit } from './procedures';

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
  /** Cruise by altitude from the POH / AFM: TAS and fuel flow at each altitude (blended between rows). */
  cruiseTable?: CruiseRow[] | null;
  /** The aircraft picked for the plan (aircraft.ts), if any. */
  ref?: AircraftRef | null;
  /** Aircraft ID (registration): from the pick, or typed. */
  registration?: string | null;
};

/** One row of a cruise-by-altitude table. */
export type CruiseRow = { altFt: number; tas: number; gph: number | null };

export type Perf = {
  tas: number;
  climbTas: number;
  climbFpm: number;
  climbGph: number | null;
  descentTas: number;
  descentFpm: number;
  descentGph: number | null;
  cruiseGph: number | null;
  /** Cruise by altitude, lowest first; null = the same TAS and fuel flow at every altitude. */
  table: CruiseRow[] | null;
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
    table: tableOf(ac?.cruiseTable),
  };
}

/** Valid rows (altitude and TAS set), lowest first, one per altitude; null when fewer than one. */
export function tableOf(rows: readonly Partial<CruiseRow>[] | null | undefined): CruiseRow[] | null {
  const ok = (rows || [])
    .map((r) => ({ altFt: Number(r?.altFt), tas: Number(r?.tas), gph: pos(r?.gph) }))
    .filter((r) => r.altFt > 0 && r.tas > 0)
    .sort((a, b) => a.altFt - b.altFt)
    .filter((r, i, a) => i === 0 || r.altFt !== a[i - 1].altFt);
  return ok.length ? ok : null;
}

/**
 * Cruise TAS and fuel flow at an altitude: from the table (straight-line between rows, the end
 * rows beyond them), else the single cruise figures. A row without fuel flow uses the cruise flow.
 */
export function cruiseAt(perf: Perf, altFt: number): { tas: number; gph: number | null } {
  const t = perf.table;
  if (!t?.length) return { tas: perf.tas, gph: perf.cruiseGph };
  const gphOf = (r: CruiseRow) => r.gph ?? perf.cruiseGph;
  if (altFt <= t[0].altFt) return { tas: t[0].tas, gph: gphOf(t[0]) };
  const last = t[t.length - 1];
  if (altFt >= last.altFt) return { tas: last.tas, gph: gphOf(last) };
  let i = 1;
  while (t[i].altFt < altFt) i++;
  const a = t[i - 1];
  const b = t[i];
  const f = (altFt - a.altFt) / (b.altFt - a.altFt);
  const ga = gphOf(a);
  const gb = gphOf(b);
  return { tas: a.tas + (b.tas - a.tas) * f, gph: ga == null || gb == null ? null : ga + (gb - ga) * f };
}

export type ProfilePoint = { lon: number; lat: number; ident?: string; lim?: ProcLimit | null };

/** How the planned profile meets one charted SID / STAR / approach limit. */
export type LimitCheck = {
  /** Index of the point in the route. */
  index: number;
  ident: string;
  lim: ProcLimit;
  /** Planned altitude at the fix, ft. */
  altFt: number;
  /** Speed flown there (TAS of the phase), kt. */
  speedKt: number;
  ok: boolean;
  /** Why not, in plain words. */
  note: string | null;
};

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
  /** Planned altitude at each point, ft. */
  pointAlt: number[];
  /** Each charted procedure limit along the route and whether the plan meets it. */
  limits: LimitCheck[];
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

    // Cruise speed and fuel flow at the level actually flown (the cruise table, when there is one).
    const cruise = cruiseAt(perf, top);
    // Cruise between the top of climb and the top of descent, in chunks so the wind can change along the way.
    const cruiseDist = Math.max(0, D - c.dist - d.dist);
    const chunks: Step[] = [];
    let cruiseMinutes = 0;
    if (cruiseDist > 1e-9) {
      const n = Math.max(1, Math.ceil(cruiseDist / CRUISE_CHUNK_NM));
      const len = cruiseDist / n;
      for (let k = 0; k < n; k++) {
        const gs = gsAt(c.dist + (k + 0.5) * len, top, cruise.tas);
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
      cruise: stats(cruiseDist, cruiseMinutes, cruise.gph, cruise.tas),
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
    chunks.forEach((s) => push(s.dist, s.alt, c.minutes + s.minutes, cruise.gph));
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

    const shaped = followLimits({ track, pts, pointDist, top, perf, D, climbEnd: c.dist });

    return {
      cruiseAltFt,
      topAltFt: Math.round(top / 10) * 10,
      reachedCruise: reached,
      tocDist: shaped.tocDist ?? c.dist,
      todDist: shaped.changed ? shaped.todDist : d.dist > 0 ? D - d.dist : null,
      phases,
      totals,
      track: shaped.track,
      pointDist,
      pointMinutes,
      pointAlt: shaped.pointAlt,
      limits: shaped.checks,
    };
  } catch (e) {
    if (e instanceof TooWindy) return null;
    throw e;
  }
}

const fmtFt = (ft: number) => Math.round(ft).toLocaleString('en-US');

/**
 * Bends the planned altitude to the charted limits of SIDs, STARs and approaches:
 *  - climbing (SID): level off under an "at or below" until past the fix, then climb on;
 *    an "at or above" the climb rate cannot make is flagged, not faked;
 *  - descending (STAR / approach): start down early enough to be under an "at or below" at the
 *    fix, and stay up to an "at or above" until the fix;
 *  - speed: flagged when the phase's TAS is outside the limit.
 * Time and fuel stay those of the plain climb / cruise / descent (close enough for planning).
 */
function followLimits({
  track,
  pts,
  pointDist,
  top,
  perf,
  D,
  climbEnd,
}: {
  /** Where the plain climb ends: arrival floors don't hold the climb out of the departure up. */
  climbEnd: number;
  track: TrackPoint[];
  pts: readonly ProfilePoint[];
  pointDist: number[];
  top: number;
  perf: Perf;
  D: number;
}): { track: TrackPoint[]; pointAlt: number[]; checks: LimitCheck[]; changed: boolean; tocDist: number | null; todDist: number | null } {
  const baseAt = (d: number): TrackPoint => {
    if (d <= track[0].dist) return track[0];
    for (let i = 1; i < track.length; i++) {
      if (d <= track[i].dist) {
        const a = track[i - 1];
        const b = track[i];
        const f = b.dist > a.dist ? (d - a.dist) / (b.dist - a.dist) : 0;
        const mix = (x: number | null, y: number | null) => (x === null || y === null ? null : x + (y - x) * f);
        return { dist: d, alt: a.alt + (b.alt - a.alt) * f, minutes: a.minutes + (b.minutes - a.minutes) * f, fuel: mix(a.fuel, b.fuel) };
      }
    }
    return track[track.length - 1];
  };
  // Feet per nm in still air.
  const climbGrad = (perf.climbFpm * 60) / Math.max(1, perf.climbTas);
  const descGrad = (perf.descentFpm * 60) / Math.max(1, perf.descentTas);

  const limited = pts.map((p, i) => ({ p, i, d: pointDist[i] })).filter((x) => x.p.lim && (x.p.lim.altLo != null || x.p.lim.altHi != null || x.p.lim.spd));
  const ceil = (x: number): number => {
    let c = Infinity;
    for (const { p, d } of limited) {
      const hi = p.lim!.altHi;
      if (hi == null) continue;
      if (p.lim!.phase === 'climb') c = Math.min(c, x <= d ? hi : hi + climbGrad * (x - d));
      else c = Math.min(c, x <= d ? hi + descGrad * (d - x) : hi);
    }
    return c;
  };
  const floor = (x: number): number => {
    if (x < climbEnd) return -Infinity;
    let f = -Infinity;
    for (const { p, d } of limited) {
      const lo = p.lim!.altLo;
      if (lo == null || p.lim!.phase === 'climb') continue; // climbing: can't climb faster than the aircraft does
      f = Math.max(f, x <= d ? lo : lo - descGrad * (x - d));
    }
    return Math.min(f, top);
  };
  const shape = (x: number, base: number) => (x <= 0 || x >= D ? base : Math.min(Math.max(base, floor(x)), ceil(x)));

  let changed = false;
  let out: TrackPoint[] = track;
  if (limited.some(({ p }) => p.lim!.altLo != null || p.lim!.altHi != null)) {
    // Sample every nm plus the fixes and the original corners, so level-offs show sharply.
    const ds = new Set<number>(track.map((t) => t.dist));
    for (let x = 0; x < D; x += 1) ds.add(x);
    for (const { d } of limited) {
      ds.add(d);
      ds.add(Math.max(0, d - 0.01));
      ds.add(Math.min(D, d + 0.01));
    }
    out = [...ds]
      .filter((x) => x >= 0 && x <= D)
      .sort((a, b) => a - b)
      .map((x) => {
        const b = baseAt(x);
        const alt = shape(x, b.alt);
        if (Math.abs(alt - b.alt) > 1) changed = true;
        return { ...b, dist: x, alt };
      });
  }
  const altAt = (x: number) => {
    if (out === track) return baseAt(x).alt;
    let i = 1;
    while (i < out.length - 1 && out[i].dist < x) i++;
    const a = out[i - 1];
    const b = out[i];
    const f = b.dist > a.dist ? Math.min(1, Math.max(0, (x - a.dist) / (b.dist - a.dist))) : 1;
    return a.alt + (b.alt - a.alt) * f;
  };
  const pointAlt = pointDist.map((x) => altAt(x));

  const checks: LimitCheck[] = limited.map(({ p, i }) => {
    const lim = p.lim!;
    const alt = pointAlt[i];
    const speedKt = lim.phase === 'climb' ? perf.climbTas : perf.descentTas;
    const notes: string[] = [];
    if (lim.altLo != null && alt < lim.altLo - 50) {
      notes.push(
        lim.phase === 'climb'
          ? `climb reaches about ${fmtFt(alt)} ft, needs ${fmtFt(lim.altLo)} ft or higher`
          : `cruise ${fmtFt(top)} ft is below the ${fmtFt(lim.altLo)} ft floor`,
      );
    }
    if (lim.altHi != null && alt > lim.altHi + 50) notes.push(`planned ${fmtFt(alt)} ft, must be at or below ${fmtFt(lim.altHi)} ft`);
    if (lim.spdHi != null && speedKt > lim.spdHi) notes.push(`slow to ${lim.spdHi} kt (planned ${Math.round(speedKt)} kt)`);
    if (lim.spdLo != null && speedKt < lim.spdLo) notes.push(`needs ${lim.spdLo} kt or faster (planned ${Math.round(speedKt)} kt)`);
    return { index: i, ident: p.ident ?? '', lim, altFt: alt, speedKt, ok: notes.length === 0, note: notes.length ? notes.join('; ') : null };
  });

  let tocDist: number | null = null;
  let todDist: number | null = null;
  if (changed) {
    const atTop = out.filter((t) => t.alt >= top - 1);
    tocDist = atTop.length ? atTop[0].dist : null;
    todDist = atTop.length && atTop[atTop.length - 1].dist < D ? atTop[atTop.length - 1].dist : null;
  }
  return { track: out, pointAlt, checks, changed, tocDist, todDist };
}
