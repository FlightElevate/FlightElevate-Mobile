// Flight plan: the data model and the engine that works it out (port of the website's flightPlan.js).
//
// The plan is one ordered list of waypoints (first = departure, last = destination) plus the route
// text the pilot typed ("KIND KMQJ V24 KCMH"). Typing a route text replaces the waypoints with what
// the parser found (airways expanded); editing the waypoints (add, remove, reorder, map taps)
// rewrites the route text from their identifiers.
//
// When an input is missing the matching outputs are null, never guessed.
// For planning reference only. Not for navigation.
import { distanceNm, trueCourse } from '../aviation/navMath';
import type { FuelInputsRaw } from './fuel';
import { groundSpeed, windCorrection, type AircraftInput, type Wind } from './profile';
import type { HoldInfo, LegInfo, PreLeg } from './legDetail';
import type { ProcLimit } from './procedures';

export type { AircraftInput, Wind } from './profile';

// Same version number as the website's saved plans, so a plan saved on the server opens on either.
export const PLAN_VERSION = 1;
export const WAYPOINT_TYPES = ['airport', 'navaid', 'fix', 'user'] as const;
export type WaypointType = (typeof WAYPOINT_TYPES)[number];

export type Waypoint = {
  type: WaypointType;
  ident: string;
  name: string;
  /** Airport size (L/M/S/W) or navaid type (VOR, NDB...). */
  kind?: string;
  /** Navaid frequency. */
  freq?: string;
  iata?: string;
  lon: number;
  lat: number;
  /** Field elevation, ft (airports). */
  elevation?: number | null;
  /** Altitude for the leg that ends here, ft; overrides the cruise altitude. */
  altFt?: number | null;
  /** Magnetic variation, degrees, east positive. */
  magvar?: number | null;
  /** Procedure points: the route word they came from (RW05.MAREO1.KLYNE), or "@APP" for the approach. */
  proc?: string;
  /** Charted altitude / speed limit at a procedure fix ("+3000 210 kt"). */
  limit?: string;
  /** The same limit as numbers: floors / ceilings for the profile and the briefing. */
  lim?: ProcLimit | null;
  /** RF leg ending here: a constant-radius arc around `center`. */
  arc?: { center: [number, number]; turn: 'L' | 'R' } | null;
  /** Points the line to this waypoint is drawn through: a SID's climb-out along the runway to its far end. */
  path?: [number, number][];
  /** Airway the leg to this point is flown on (V24, J45), for the LEGS page. */
  via?: string;
  /** Procedure points: how the leg to this point is flown, and its approach role (IAF, FAF...). */
  leg?: LegInfo | null;
  /** Legs before this point that end on an altitude, heading or vectors ("(1500)"). */
  pre?: PreLeg[];
  /** A charted hold at this point. */
  hold?: HoldInfo | null;
};

/** The approach to the destination, kept with the plan so the route can end at the runway. */
export type PlanApproach = {
  airport: string;
  id: string;
  name: string;
  transition: string | null;
  runway: string | null;
  points: Waypoint[];
  /** Missed approach, drawn dashed and not counted in the distance. */
  missed: Waypoint[];
};

export type FlightPlanState = {
  version: number;
  /** Set when the plan was saved under a name. */
  id?: string;
  serverId?: number | string;
  name: string;
  /** What the pilot typed, or the waypoint idents after an edit. */
  route: string;
  /** Departure first, destination last. */
  waypoints: Waypoint[];
  alternates: Waypoint[];
  /** The leg being flown (0 = first). Legs before it are flown, after it still ahead. */
  activeLeg: number;
  aircraft: AircraftInput;
  cruiseAltFt: number | null;
  fuel?: FuelInputsRaw;
  /** Runways picked for the SID / STAR / approach. */
  departureRunway?: string | null;
  arrivalRunway?: string | null;
  approach?: PlanApproach | null;
  /** Briefing LEGS rows ticked as checked against the cockpit FMS (fmsLegs.ts row keys). */
  legChecks?: string[];
};

export function emptyPlan(tas = 110): FlightPlanState {
  return { version: PLAN_VERSION, name: '', route: '', waypoints: [], alternates: [], activeLeg: 0, aircraft: { tas, fuelBurnGph: null }, cruiseAltFt: null };
}

type AirportLike = { ident: string; iata?: string | null; name?: string; kind?: string; lon: number; lat: number; elevation?: number | null };

export function waypointFromAirport(a: AirportLike): Waypoint {
  return { type: 'airport', ident: a.ident, iata: a.iata || '', name: a.name || '', kind: a.kind, lon: a.lon, lat: a.lat, elevation: a.elevation ?? null };
}

const isWaypoint = (w: unknown): w is Waypoint => {
  const x = w as Partial<Waypoint> | null;
  return !!x && typeof x === 'object' && Number.isFinite(x.lon) && Number.isFinite(x.lat);
};
const cleanWaypoint = (w: Waypoint): Waypoint => ({ ...w, ident: String(w.ident ?? ''), name: String(w.name ?? ''), type: WAYPOINT_TYPES.includes(w.type) ? w.type : 'user' });

const words = (route: string): string[] => String(route || '').split(/\s+/).filter(Boolean);

// Saved JSON -> plan. Unknown or broken input gives an empty plan. Also reads the website's format
// (from / to as separate airports and a route that holds only what is between them).
export function parsePlan(raw: unknown): FlightPlanState {
  try {
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as (Partial<FlightPlanState> & { from?: Waypoint | null; to?: Waypoint | null }) | null;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.waypoints)) return emptyPlan();
    const { from, to, ...p } = parsed;
    const base = emptyPlan();
    const waypoints = p.waypoints!.filter(isWaypoint).map(cleanWaypoint);
    const alternates = Array.isArray(p.alternates) ? p.alternates.filter(isWaypoint).map(cleanWaypoint) : [];
    const websiteFormat = from !== undefined || to !== undefined;
    const route =
      typeof p.route === 'string' && !websiteFormat
        ? p.route
        : [from?.ident, ...words(typeof p.route === 'string' ? p.route : waypoints.slice(1, -1).map((w) => w.ident).join(' ')), to?.ident].filter(Boolean).join(' ');
    return {
      ...base,
      ...p,
      version: PLAN_VERSION,
      name: typeof p.name === 'string' ? p.name : '',
      route,
      waypoints,
      alternates,
      activeLeg: Math.max(0, Math.floor(Number(p.activeLeg) || 0)),
      aircraft: { ...base.aircraft, ...(p.aircraft || {}) },
      cruiseAltFt: Number(p.cruiseAltFt) > 0 ? Number(p.cruiseAltFt) : null,
    };
  } catch {
    return emptyPlan();
  }
}

export const serializePlan = (plan: FlightPlanState): string => JSON.stringify(plan);

/** AsyncStorage keys: the current plan, and the named flights saved on this device. */
export const PLAN_STORAGE_KEY = 'fe.map.route';
export const FLIGHTS_STORAGE_KEY = 'fe.map.flights';

export type SavedFlight = { id: string; name: string; savedAt: string; plan: FlightPlanState };

export function parseFlights(raw: string | null): SavedFlight[] {
  try {
    const list = JSON.parse(raw || '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((f): f is SavedFlight => !!f && typeof f === 'object' && typeof (f as SavedFlight).id === 'string' && !!(f as SavedFlight).plan)
      .map((f) => ({ ...f, plan: parsePlan(f.plan) }));
  } catch {
    return [];
  }
}

/* ---------- Editing the waypoint list ---------- */

/**
 * The route word for each waypoint: its identifier, or for a SID / STAR the procedure word on its
 * first point and '' on the rest; approach points have none (the approach is kept apart).
 */
export function routeWordsOf(waypoints: readonly Waypoint[]): string[] {
  return waypoints.map((w, i) => {
    if (w.proc === '@APP') return '';
    if (w.proc) return waypoints[i - 1]?.proc === w.proc ? '' : w.proc;
    return w.ident;
  });
}

/** Replace the waypoints (keeps everything else), rewriting the route text from their identifiers. */
export function withWaypoints(plan: FlightPlanState, waypoints: Waypoint[]): FlightPlanState {
  const legs = Math.max(0, waypoints.length - 1);
  return { ...plan, waypoints, route: routeWordsOf(waypoints).filter(Boolean).join(' '), activeLeg: Math.min(plan.activeLeg, Math.max(0, legs - 1)) };
}

/**
 * The approach points go in before the destination when the route ends at the approach's airport
 * (a fix repeated where the route meets the approach counts once).
 */
export function withApproachPoints(waypoints: readonly Waypoint[], approach: PlanApproach | null | undefined): Waypoint[] {
  const list = waypoints.filter((w) => w.proc !== '@APP');
  const last = list[list.length - 1];
  if (!approach?.points.length || !last || last.type !== 'airport' || last.ident !== approach.airport) return list;
  const body = list.slice(0, -1);
  const app = approach.points.map((w) => ({ ...w, proc: '@APP' }));
  const out = [...body];
  for (const p of app) if (out[out.length - 1]?.ident !== p.ident) out.push(p);
  out.push(last);
  return out;
}

/** Replace the waypoints and the route text together (what the route parser found). */
export function withParsedRoute(plan: FlightPlanState, route: string, waypoints: Waypoint[]): FlightPlanState {
  const last = waypoints[waypoints.length - 1];
  const approach = plan.approach && last?.ident === plan.approach.airport ? plan.approach : null;
  return { ...plan, route, waypoints: withApproachPoints(waypoints, approach), approach, activeLeg: 0 };
}

export function removeWaypoint(plan: FlightPlanState, index: number): FlightPlanState {
  return withWaypoints(plan, plan.waypoints.filter((_, i) => i !== index));
}

/** Move a waypoint up (-1) or down (+1). */
export function moveWaypoint(plan: FlightPlanState, index: number, delta: -1 | 1): FlightPlanState {
  const j = index + delta;
  if (j < 0 || j >= plan.waypoints.length || index < 0 || index >= plan.waypoints.length) return plan;
  const list = [...plan.waypoints];
  [list[index], list[j]] = [list[j], list[index]];
  return withWaypoints(plan, list);
}

/**
 * Set the departure (From): it replaces the first airport, and the SID that belonged to the old
 * one goes with it, as does its runway.
 */
export function withFrom(plan: FlightPlanState, a: Waypoint): FlightPlanState {
  const rest = plan.waypoints.slice();
  if (rest[0]?.type === 'airport') {
    rest.shift();
    while (rest.length && rest[0].proc && rest[0].proc !== '@APP') rest.shift();
  }
  return withWaypoints({ ...plan, departureRunway: null }, [a, ...rest]);
}

/** Set the destination (To): replaces the last airport and drops its STAR, approach and runway. */
export function withTo(plan: FlightPlanState, a: Waypoint): FlightPlanState {
  const rest = plan.waypoints.slice();
  if (rest.length > 1 && rest[rest.length - 1].type === 'airport') {
    rest.pop();
    while (rest.length > 1 && rest[rest.length - 1].proc) rest.pop();
  }
  return withWaypoints({ ...plan, arrivalRunway: null, approach: null }, [...rest, a]);
}

export function insertWaypoint(plan: FlightPlanState, index: number, wp: Waypoint): FlightPlanState {
  const list = [...plan.waypoints];
  list.splice(Math.min(Math.max(0, index), list.length), 0, wp);
  return withWaypoints(plan, list);
}

export function reverseRoute(plan: FlightPlanState): FlightPlanState {
  // SIDs, STARs and the approach belong to their airports: they don't fly backwards.
  const plain = plan.waypoints.filter((w) => !w.proc).reverse();
  return { ...withWaypoints(plan, plain), activeLeg: 0, departureRunway: null, arrivalRunway: null, approach: null };
}

/**
 * A new empty plan that keeps the aircraft and its numbers and the fuel settings. FOB, the weight
 * and balance load and the planned landing fuel belong to one flight: the pilot enters FOB again.
 */
export function newFlight(plan: FlightPlanState): FlightPlanState {
  const fuel = plan.fuel ? { ...plan.fuel } : undefined;
  if (fuel) {
    delete fuel.fobGal;
    delete fuel.wb;
    delete fuel.landingGal;
    delete fuel.peopleLb;
    delete fuel.bagsLb;
  }
  return { ...emptyPlan(plan.aircraft.tas), aircraft: plan.aircraft, fuel, cruiseAltFt: plan.cruiseAltFt };
}

export type MapPoint = {
  ident?: string;
  lon: number;
  lat: number;
  name?: string;
  /** What was tapped. Default: a named point is a fix, an unnamed one a user point. */
  type?: WaypointType;
  kind?: string;
  elevation?: number | null;
};

/** Append a point the pilot tapped on the map to the end of the route. */
export function addWaypointFromMap(plan: FlightPlanState, p: MapPoint): FlightPlanState {
  const ident = (p.ident || '').trim().toUpperCase();
  let n = 1;
  const taken = new Set(plan.waypoints.map((w) => w.ident));
  let made = `USR${n}`;
  while (taken.has(made)) made = `USR${++n}`;
  const wp: Waypoint = {
    type: p.type ?? (ident ? 'fix' : 'user'),
    ident: ident || made,
    name: p.name || (ident ? '' : `Point ${n}`),
    kind: p.kind,
    lon: p.lon,
    lat: p.lat,
    elevation: p.elevation ?? null,
  };
  return withWaypoints(plan, [...plan.waypoints, wp]);
}

/** [west, south, east, north] around the route (and nothing when it has fewer than 2 points). */
export function routeBounds(waypoints: readonly Waypoint[]): [number, number, number, number] | null {
  if (waypoints.length < 1) return null;
  const lons = waypoints.map((w) => w.lon);
  const lats = waypoints.map((w) => w.lat);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/* ---------- The engine ---------- */

export type LegState = 'past' | 'active' | 'next';

export type Leg = {
  from: string;
  to: string;
  dist: number;
  /** True course. */
  tc: number;
  /** Magnetic course, when the variation is known. */
  mc: number | null;
  wind: Wind | null;
  /** Wind correction angle, degrees. */
  wca: number | null;
  /** True heading. */
  th: number | null;
  mh: number | null;
  variation: number | null;
  altFt: number | null;
  gs: number | null;
  minutes: number | null;
  fuel: number | null;
  state: LegState;
};

export type Totals = { dist: number; minutes: number | null; fuel: number | null };

export type PlanResult = {
  points: Waypoint[];
  legs: Leg[];
  activeLeg: number;
  totals: Totals;
  /** From the start of the active leg to the destination. */
  remaining: Totals;
  error: unknown;
};

export type Env = {
  windAt?: ((lon: number, lat: number, altFt: number) => Wind | null) | null;
  variationAt?: ((lon: number, lat: number) => number | null) | null;
};

const norm = (d: number) => ((d % 360) + 360) % 360;

// Wind triangle: true course, TAS, wind from -> wind correction angle and ground speed.
export function windTriangle(tc: number, tas: number, wind: Wind | null | undefined): { wca: number | null; gs: number | null } {
  if (!wind || !(tas > 0)) return { wca: null, gs: null };
  return { wca: windCorrection(tc, tas, wind), gs: groundSpeed(tc, tas, wind) };
}

// plan -> legs and totals. Without wind a leg is flown at the TAS.
export function computePlan(plan: Pick<FlightPlanState, 'waypoints' | 'aircraft' | 'cruiseAltFt' | 'activeLeg'>, env: Env = {}): Omit<PlanResult, 'error'> {
  const points = (plan?.waypoints || []).filter(Boolean);
  const tas = plan?.aircraft?.tas > 0 ? plan.aircraft.tas : null;
  const burn = plan?.aircraft?.fuelBurnGph && plan.aircraft.fuelBurnGph > 0 ? plan.aircraft.fuelBurnGph : null;
  const legs: Leg[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dist = distanceNm(a.lon, a.lat, b.lon, b.lat);
    const tc = trueCourse(a.lon, a.lat, b.lon, b.lat);
    const midLon = (a.lon + b.lon) / 2;
    const midLat = (a.lat + b.lat) / 2;
    const alt = b.altFt ?? plan?.cruiseAltFt ?? null;
    const wind = env.windAt && alt !== null ? env.windAt(midLon, midLat, alt) : null;
    const { wca, gs: windGs } = windTriangle(tc, tas ?? 0, wind);
    const variation = env.variationAt ? env.variationAt(midLon, midLat) : null;
    const th = wca !== null ? norm(tc + wca) : wind ? null : tc;
    const mc = variation !== null ? norm(tc - variation) : null;
    const mh = variation !== null && th !== null ? norm(th - variation) : null;
    const gs = wind ? windGs : tas;
    const minutes = gs ? (dist / gs) * 60 : null;
    legs.push({ from: a.ident, to: b.ident, dist, tc, mc, wind, wca, th, mh, variation, altFt: alt, gs, minutes, fuel: burn && minutes !== null ? (burn * minutes) / 60 : null, state: 'next' });
  }
  const active = Math.min(Math.max(0, Math.floor(plan?.activeLeg || 0)), Math.max(0, legs.length - 1));
  legs.forEach((l, i) => (l.state = i < active ? 'past' : i === active ? 'active' : 'next'));
  const ahead = legs.slice(active);
  const total = (list: Leg[], k: 'minutes' | 'fuel'): number | null => (list.length && list.every((l) => l[k] !== null) ? list.reduce((s, l) => s + (l[k] as number), 0) : null);
  return {
    points,
    legs,
    activeLeg: active,
    totals: { dist: legs.reduce((s, l) => s + l.dist, 0), minutes: total(legs, 'minutes'), fuel: total(legs, 'fuel') },
    remaining: { dist: ahead.reduce((s, l) => s + l.dist, 0), minutes: total(ahead, 'minutes'), fuel: total(ahead, 'fuel') },
  };
}

// computePlan that never throws: a bug in the engine gives an empty plan and an error flag.
export function computePlanSafe(plan: Pick<FlightPlanState, 'waypoints' | 'aircraft' | 'cruiseAltFt' | 'activeLeg'>, env?: Env): PlanResult {
  try {
    return { ...computePlan(plan, env), error: null };
  } catch (error) {
    console.error('[map] flight plan engine failed', error);
    return { points: (plan?.waypoints || []).filter(Boolean), legs: [], activeLeg: 0, totals: { dist: 0, minutes: null, fuel: null }, remaining: { dist: 0, minutes: null, fuel: null }, error };
  }
}
