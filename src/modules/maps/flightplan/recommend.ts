// FlightElevate recommended planning: compares routes and cruise altitudes and suggests a few
// for the pilot to review. Candidates are the FAA preferred routes for the airport pair (what
// ATC expects), direct, and the pilot's own route; each is flown (profile.ts) at every legal
// cruise altitude for the direction of flight up to the aircraft's ceiling, in the forecast
// winds, following SID / STAR limits. Plain maths: no map, React, files or network.
//
//   aircraftClass(perf)        jet / fast prop / prop, from the cruise TAS
//   defaultCeiling(cls)        41,000 / 25,000 / 12,000 ft when the pilot hasn't set one
//   cruiseLevels(magCourse, minFt, maxFt)   IFR levels for the direction (91.179, RVSM)
//   prefRouteFit(route, cls, ceilingFt)     can this aircraft use it, and in which altitudes
//   evaluateCandidate(c, ctx)  every level -> time, fuel
//   pickOptions(results, yours)  ATC preferred, fastest, least fuel
//
// Planning reference only: ATC assigns the route and altitude. Terrain, MEAs, airspace,
// weather and NOTAMs are not checked here.
import { flyProfile, type AircraftInput, type CruiseRow, type Perf, type ProfilePoint, type WindAt } from './profile';
import { tasForIas } from './speedRules';

export type AircraftClass = 'jet' | 'fastProp' | 'prop';

/** A preferred route from the FAA file (routes/<xx>.json): [dest, route, type, alt, aircraft, direction, area, hours]. */
export type PrefRoute = { dest: string; route: string; type: string; alt: string; aircraft: string; direction: string; area: string; hours: string };

export function prefRouteFromRow(r: readonly string[]): PrefRoute {
  return { dest: r[0] ?? '', route: r[1] ?? '', type: r[2] ?? '', alt: r[3] ?? '', aircraft: r[4] ?? '', direction: r[5] ?? '', area: r[6] ?? '', hours: r[7] ?? '' };
}

export const TYPE_NAME: Record<string, string> = {
  H: 'high altitude',
  L: 'low altitude',
  TEC: 'tower enroute (TEC)',
  SHD: 'single direction, high',
  SLD: 'single direction, low',
  HPD: 'high, preferred direction',
};

export function aircraftClass(perf: Pick<Perf, 'tas'>): AircraftClass {
  return perf.tas >= 280 ? 'jet' : perf.tas >= 190 ? 'fastProp' : 'prop';
}

/** Highest cruise altitude to consider when the pilot hasn't set one (oxygen above 12,500 ft unpressurised, 91.211). */
export function defaultCeiling(cls: AircraftClass): number {
  return cls === 'jet' ? 41000 : cls === 'fastProp' ? 25000 : 12000;
}

/** Speed of sound, kt, in the standard atmosphere at an altitude (colder higher up, constant above 36,089 ft). */
export function speedOfSoundKt(altFt: number): number {
  const t = altFt < 36089 ? 288.15 - 0.0019812 * altFt : 216.65;
  return 38.967854 * Math.sqrt(t);
}

/**
 * Typical turbofan cruise by altitude, from one cruise TAS and fuel flow at a reference altitude:
 * the same Mach number at every level (so TAS follows the speed of sound), capped at 250 KIAS
 * below 10,000 ft and 300 KIAS above; fuel flow about 2 % lower per 1,000 ft higher. A rough
 * planning shape until the pilot types the AFM figures. 10,000 to 45,000 ft.
 */
export function typicalJetTable(tas: number, gph: number | null, refAltFt: number): CruiseRow[] {
  const mach = Math.min(0.9, tas / speedOfSoundKt(refAltFt));
  const rows: CruiseRow[] = [];
  for (let alt = 10000; alt <= 45000; alt += 1000) {
    const cap = tasForIas(alt < 10000 ? 250 : 300, alt);
    const factor = Math.min(1.6, Math.max(0.5, 1 - (0.02 * (alt - refAltFt)) / 1000));
    rows.push({ altFt: alt, tas: Math.round(Math.min(mach * speedOfSoundKt(alt), cap)), gph: gph == null ? null : Math.round(gph * factor * 10) / 10 });
  }
  return rows;
}

/**
 * Performance for comparing altitudes: the pilot's numbers, with typical figures by aircraft type
 * where none are set. Climb / descent rates (the planner's 700 / 500 fpm defaults suit a piston
 * single, not a jet), and for a jet without its own cruise table, the typical jet table. Returns
 * what it filled in, to say so.
 */
export function planningPerf(perf: Perf, input: Partial<AircraftInput> | null | undefined, cls: AircraftClass, refAltFt: number | null = null): { perf: Perf; filled: string[] } {
  const typical = cls === 'jet' ? { climbFpm: 2000, descentFpm: 2000 } : cls === 'fastProp' ? { climbFpm: 1200, descentFpm: 1000 } : null;
  if (!typical) return { perf, filled: [] };
  const filled: string[] = [];
  const out = { ...perf };
  if (!(Number(input?.climbFpm) > 0)) (out.climbFpm = typical.climbFpm), filled.push(`climb ${typical.climbFpm.toLocaleString('en-US')} fpm`);
  if (!(Number(input?.descentFpm) > 0)) (out.descentFpm = typical.descentFpm), filled.push(`descent ${typical.descentFpm.toLocaleString('en-US')} fpm`);
  if (cls === 'jet' && !perf.table) {
    const ref = refAltFt && refAltFt >= 20000 ? refAltFt : 35000;
    out.table = typicalJetTable(perf.tas, perf.cruiseGph, ref);
    filled.push(`typical jet cruise by altitude (${Math.round(perf.tas)} kt at FL${Math.round(ref / 100)} held as the same Mach, about 2 % less fuel per 1,000 ft higher)`);
  }
  return { perf: out, filled };
}

/**
 * Lowest cruise altitude worth comparing: with a cruise table (the pilot's, or the typical jet one)
 * every level is compared on its own figures. Without one, speed and fuel are the same at every
 * level, so a fast turboprop is compared from 10,000 ft up. Pistons: no floor.
 */
export function efficientFloor(cls: AircraftClass, hasTable = false): number {
  if (hasTable) return 0;
  return cls === 'jet' ? 25000 : cls === 'fastProp' ? 10000 : 0;
}

/**
 * IFR cruising altitudes for a magnetic course (14 CFR 91.179, RVSM up to FL410): 0-179° odd
 * thousands (3,000, 5,000 ... FL190, FL210 ...), 180-359° even (4,000, 6,000 ... FL180, FL200 ...).
 */
export function cruiseLevels(magCourse: number, minFt: number, maxFt: number): number[] {
  const east = ((magCourse % 360) + 360) % 360 < 180;
  const out: number[] = [];
  for (let ft = east ? 3000 : 4000; ft <= Math.min(maxFt, 41000); ft += 2000) if (ft >= minFt) out.push(ft);
  return out;
}

const AIRCRAFT_LETTER: Record<AircraftClass, string[]> = { jet: ['J'], fastProp: ['M', 'P'], prop: ['Q'] };

/**
 * The altitude band a preferred route allows this aircraft, from the FAA's altitude note:
 * "FL240-FL330", "110-170 INCL" (hundreds of ft), "10000", or TEC codes such as "J100M80" (jets
 * 10,000, turboprops 8,000) and "PQ60" (non-jets 6,000). null min / max = no limit. `ok` false
 * when the note leaves this aircraft out.
 */
export function altitudeBand(alt: string, cls: AircraftClass): { ok: boolean; min: number | null; max: number | null } {
  const s = (alt || '').toUpperCase().replace(/\s*INCL\.?/g, '').trim();
  if (!s) return { ok: true, min: null, max: null };
  const ft = (v: string) => {
    const n = Number(v.replace(/^FL/, ''));
    return /^FL/.test(v) || n < 1000 ? n * 100 : n;
  };
  const range = /^(FL\d{2,3}|\d{2,5})\s*-\s*(FL\d{2,3}|\d{2,5})$/.exec(s);
  if (range) {
    const a = ft(range[1]);
    const b = ft(range[2]);
    return { ok: true, min: Math.min(a, b), max: Math.max(a, b) };
  }
  if (/^(FL\d{2,3}|\d{3,5})$/.test(s)) return { ok: true, min: null, max: ft(s) };
  // TEC codes: letters for aircraft groups, then an altitude in hundreds of feet.
  const groups = [...s.matchAll(/([JMPQ]+)(\d{2,3})/g)];
  if (groups.length) {
    const mine = groups.find((g) => AIRCRAFT_LETTER[cls].some((l) => g[1].includes(l)));
    return mine ? { ok: true, min: null, max: Number(mine[2]) * 100 } : { ok: false, min: null, max: null };
  }
  return { ok: true, min: null, max: null };
}

/** Can this aircraft use the preferred route (FAA aircraft note, route type), and in which altitudes. */
export function prefRouteFit(r: PrefRoute, cls: AircraftClass, ceilingFt: number): { ok: boolean; min: number | null; max: number | null; why: string | null } {
  const ac = r.aircraft.toUpperCase();
  const jetsOnly = /\bJETS?\b|TURBOJET/.test(ac) && !/PROP|NON-?JET|PISTON/.test(ac);
  const propsOnly = /PROPS?\s*ONLY|NON-?JET|SINGLE ENGINE|PISTON|TURBOPROP/.test(ac) && !/\bJETS?\b|TURBOJET/.test(ac);
  if (jetsOnly && cls !== 'jet') return { ok: false, min: null, max: null, why: 'jets only' };
  if (propsOnly && cls === 'jet') return { ok: false, min: null, max: null, why: 'props only' };
  const high = r.type === 'H' || r.type === 'SHD' || r.type === 'HPD';
  if (high && ceilingFt < 18000) return { ok: false, min: null, max: null, why: 'high altitude route' };
  const band = altitudeBand(r.alt, cls);
  if (!band.ok) return { ok: false, min: null, max: null, why: 'not for this aircraft type' };
  const min = high ? Math.max(band.min ?? 0, 18000) : band.min;
  const max = !high && (r.type === 'L' || r.type === 'SLD') ? Math.min(band.max ?? 17999, 17999) : band.max;
  return { ok: true, min, max, why: null };
}

export type Candidate = {
  key: string;
  kind: 'pref' | 'direct' | 'yours';
  /** Route words between the departure and the destination ("HURCN4 KPASA Q118 ... VEECK5"). */
  text: string;
  /** The whole route as points, departure to destination. */
  points: readonly ProfilePoint[];
  pref?: PrefRoute;
  /** Altitude band allowed (preferred routes). */
  minFt?: number | null;
  maxFt?: number | null;
};

export type LevelResult = { altFt: number; minutes: number; fuel: number | null; dist: number; windComp: number | null };
export type CandidateResult = { candidate: Candidate; levels: LevelResult[] };

export type EvalContext = { perf: Perf; windAt?: WindAt | null; depElevFt: number; arrElevFt: number; levels: number[] };

/** One candidate at every level it allows. Levels it can't be flown at (wind, too short) are left out. */
export function evaluateCandidate(c: Candidate, ctx: EvalContext): CandidateResult {
  const levels: LevelResult[] = [];
  for (const altFt of ctx.levels) {
    if (c.minFt != null && altFt < c.minFt) continue;
    if (c.maxFt != null && altFt > c.maxFt) continue;
    const r = flyProfile({ points: c.points, cruiseAltFt: altFt, depElevFt: ctx.depElevFt, arrElevFt: ctx.arrElevFt, perf: ctx.perf, windAt: ctx.windAt || undefined });
    if (!r || !(r.totals.minutes > 0)) continue;
    // A level the route is too short to reach is no different from the highest one it reaches.
    if (!r.reachedCruise && levels.some((l) => l.altFt < altFt)) continue;
    levels.push({ altFt, minutes: r.totals.minutes, fuel: r.totals.fuel, dist: r.totals.dist, windComp: r.phases.cruise.windComp });
  }
  return { candidate: c, levels };
}

export type OptionId = 'atc' | 'fastest' | 'fuel' | 'shortest';
export type Option = {
  id: OptionId;
  title: string;
  candidate: Candidate;
  level: LevelResult;
  /** Also the fastest / least fuel / shortest (when one option is several at once). */
  also: Exclude<OptionId, 'atc'>[];
  /** Against the pilot's route at its cruise altitude, when there is one. */
  vsYours: { minutes: number; fuel: number | null } | null;
};

const fastestOf = (levels: LevelResult[]) => levels.reduce<LevelResult | null>((a, b) => (!a || b.minutes < a.minutes ? b : a), null);
const leanestOf = (levels: LevelResult[]) => levels.filter((l) => l.fuel != null).reduce<LevelResult | null>((a, b) => (!a || (b.fuel as number) < (a.fuel as number) ? b : a), null);

const TITLES: Record<OptionId, string> = { atc: 'ATC preferred', fastest: 'Fastest', fuel: 'Least fuel', shortest: 'Shortest' };

/**
 * The options to show: ATC preferred (the quickest preferred route at its best level), fastest,
 * least fuel and shortest (the shortest route at its quickest level). An option that is also
 * another (same route and level) is shown once, with both names.
 * `yours`: the pilot's route at the planned cruise altitude, for the comparison.
 */
export function pickOptions(results: CandidateResult[], yours: LevelResult | null): Option[] {
  type Pick = { candidate: Candidate; level: LevelResult };
  const vs = (l: LevelResult) => (yours ? { minutes: l.minutes - yours.minutes, fuel: l.fuel != null && yours.fuel != null ? l.fuel - yours.fuel : null } : null);
  const all: Pick[] = results.flatMap((r) => r.levels.map((level) => ({ candidate: r.candidate, level })));
  const best = (list: Pick[], score: (p: Pick) => number | null) =>
    list.reduce<Pick | null>((a, b) => {
      const sb = score(b);
      if (sb == null) return a;
      const sa = a ? score(a) : null;
      return sa == null || sb < sa ? b : a;
    }, null);
  // Shortest: the route with the least distance, at its quickest level.
  const shortRoute = results.filter((r) => r.levels.length).reduce<CandidateResult | null>((a, b) => (!a || b.levels[0].dist < a.levels[0].dist - 0.05 ? b : a), null);
  const picks: [OptionId, Pick | null][] = [
    ['atc', best(all.filter((x) => x.candidate.kind === 'pref'), (p) => p.level.minutes)],
    ['fastest', best(all, (p) => p.level.minutes)],
    ['fuel', best(all, (p) => p.level.fuel)],
    ['shortest', shortRoute ? { candidate: shortRoute.candidate, level: fastestOf(shortRoute.levels) as LevelResult } : null],
  ];
  const same = (a: Pick, b: Pick) => a.candidate.key === b.candidate.key && a.level.altFt === b.level.altFt;
  const out: Option[] = [];
  for (const [id, p] of picks) {
    if (!p) continue;
    const shown = out.find((o) => same(o, p));
    if (shown) {
      if (id !== 'atc' && !shown.also.includes(id)) shown.also.push(id);
      continue;
    }
    out.push({ id, title: TITLES[id], candidate: p.candidate, level: p.level, also: [], vsYours: vs(p.level) });
  }
  return out;
}

export { fastestOf, leanestOf };
