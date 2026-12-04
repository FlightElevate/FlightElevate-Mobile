// Which runway to plan on, for arrival (approaches later) or departure.
//
// Order, as a pilot would:
//   1. Runway in use from D-ATIS, when we have it (loadAtisRunways below is
//      the slot; it returns null until a D-ATIS feed exists).
//   2. Otherwise the wind: the runway direction with the most headwind
//      (ties: less crosswind, then the longer runway).
//   3. Calm or no report: arriving, the runway that lines up best with the
//      inbound course (straight-in); departing, the one toward the first leg;
//      with nothing to go on, the longest.
//   4. Parallel runways (23L / 23R): the one on the side you come from
//      (arriving) or go to (departing).
// The pilot always confirms; this only suggests. Pure functions, no map or
// React. Planning reference only.

import type { Runway } from './airportInfo';
import { distanceNm, trueCourse } from './navMath';

/** [lon, lat] */
export type LonLat = readonly [number, number];

export type AtisRunways = {
  runways?: string[];
  landing?: string[];
  departing?: string[];
  letter?: string;
  time?: string;
};

// D-ATIS slot: return { runways: ["23L", "23R"], landing: [...], departing: [...], letter, time } when a feed exists.
export async function loadAtisRunways(_ident?: string): Promise<AtisRunways | null> {
  return null;
}

const diff = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const compass = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export type RunwayEnd = {
  ident: string;
  /** Degrees true. */
  hdg: number;
  threshold: [number, number] | null;
  far: [number, number] | null;
  /** Middle of the runway, [lon, lat]. */
  mid: [number, number] | null;
  length: number;
  /** "05/23" */
  runway: string;
  surface: string;
};

export type PickWind = { dir: number | null; speed: number; gust?: number | null; variable?: boolean };

// Every usable runway end: { ident, hdg, threshold, far, mid, length, runway }.
export function runwayEnds(runways: Runway[] | null | undefined): RunwayEnd[] {
  const ends: RunwayEnd[] = [];
  for (const r of runways || []) {
    const mid: [number, number] | null = r.leEnd && r.heEnd ? [(r.leEnd[0] + r.heEnd[0]) / 2, (r.leEnd[1] + r.heEnd[1]) / 2] : null;
    const pairs: [string | null, number | null, Runway['leEnd'], Runway['heEnd']][] = [
      [r.le, r.leHdg, r.leEnd, r.heEnd],
      [r.he, r.heHdg, r.heEnd, r.leEnd],
    ];
    for (const [ident, hdg, threshold, far] of pairs) {
      if (!ident || hdg === null || !Number.isFinite(hdg) || /^H/.test(ident)) continue; // helipads out
      ends.push({ ident, hdg, threshold: threshold || null, far: far || null, mid, length: r.length || 0, runway: r.name, surface: r.surface || '' });
    }
  }
  return ends;
}

export type WindOnRunway = {
  /** Headwind in kt; negative = tailwind. */
  head: number | null;
  cross: number | null;
  side: 'left' | 'right' | null;
};

// Head- and crosswind on one runway end (kt); headwind negative = tailwind.
export function windOn(end: { hdg: number }, wind: PickWind | null | undefined): WindOnRunway {
  if (!wind || wind.variable || wind.dir === null || !Number.isFinite(wind.dir) || !Number.isFinite(wind.speed)) return { head: null, cross: null, side: null };
  const rad = ((wind.dir - end.hdg) * Math.PI) / 180;
  return { head: Math.round(Math.cos(rad) * wind.speed), cross: Math.round(Math.abs(Math.sin(rad)) * (wind.gust || wind.speed)), side: Math.sin(rad) >= 0 ? 'right' : 'left' };
}

// Ends pointing the same way (within 20°) are one direction: 23L, 23R, 23.
function sameDirection(ends: RunwayEnd[], end: RunwayEnd): RunwayEnd[] {
  return ends.filter((e) => diff(e.hdg, end.hdg) <= 20);
}

export type PickRunwayArgs = {
  /** from loadAirportInfo(...).runways */
  runways: Runway[] | null | undefined;
  /** [lon, lat] */
  airport: LonLat | null | undefined;
  /** decoded METAR wind, or null */
  wind?: PickWind | null;
  /** loadAtisRunways(...) result, or null */
  atis?: AtisRunways | null;
  /** [lon, lat] of the route point before the airport (arrival) or after it (departure) */
  toward?: LonLat | null;
  mode?: 'arrival' | 'departure';
};

export type RunwayOption = { ident: string; hdg: number; length: number; suggested: boolean } & WindOnRunway;

export type RunwayPick = {
  ident: string;
  hdg: number;
  threshold: [number, number] | null;
  source: 'atis' | 'wind' | 'course' | 'length';
  reasons: string[];
  options: RunwayOption[];
} & WindOnRunway;

/** Returns the suggested runway with the reasons and every other end, or null when the airport has no usable runway. */
export function pickRunway({ runways, airport, wind = null, atis = null, toward = null, mode = 'arrival' }: PickRunwayArgs): RunwayPick | null {
  const ends = runwayEnds(runways);
  if (!ends.length) return null;
  const reasons: string[] = [];
  let source: RunwayPick['source'] = 'length';
  let group: RunwayEnd[] | undefined;

  const atisList = (mode === 'arrival' ? atis?.landing : atis?.departing) || atis?.runways;
  if (atisList?.length) {
    const found = ends.filter((e) => atisList.includes(e.ident));
    if (found.length) {
      group = found;
      source = 'atis';
      reasons.push(`D-ATIS: ${atisList.join(', ')} in use${atis?.letter ? ` (information ${atis.letter})` : ''}`);
    }
  }

  const calm = !wind || wind.variable || wind.dir === null || !Number.isFinite(wind.dir) || !(wind.speed >= 3);
  if (!group && !calm && wind) {
    const best = ends
      .map((e) => ({ e, ...windOn(e, wind) }))
      .sort((x, y) => (y.head ?? 0) - (x.head ?? 0) || (x.cross ?? 0) - (y.cross ?? 0) || y.e.length - x.e.length)[0];
    group = sameDirection(ends, best.e);
    source = 'wind';
    const w = `${String(Math.round(wind.dir as number)).padStart(3, '0')}° at ${wind.speed}${wind.gust ? ` gusting ${wind.gust}` : ''} kt`;
    reasons.push(`Wind ${w}: most headwind (${best.head} kt), ${best.cross} kt crosswind`);
  }

  // Course from the route: arriving, inbound to the field; departing, outbound.
  const course =
    toward && airport
      ? mode === 'arrival'
        ? trueCourse(toward[0], toward[1], airport[0], airport[1])
        : trueCourse(airport[0], airport[1], toward[0], toward[1])
      : null;

  if (!group) {
    if (course !== null) {
      const best = [...ends].sort((x, y) => diff(x.hdg, course) - diff(y.hdg, course) || y.length - x.length)[0];
      group = sameDirection(ends, best);
      source = 'course';
      reasons.push(
        `${wind?.variable ? 'Variable wind' : calm && wind ? 'Calm wind' : 'No wind report'}: lines up best with your ${mode === 'arrival' ? 'arrival' : 'departure'} (${Math.round(course)}°T)`,
      );
    } else {
      const longest = [...ends].sort((x, y) => y.length - x.length)[0];
      group = sameDirection(ends, longest);
      source = 'length';
      reasons.push(`${wind ? 'Calm wind' : 'No wind report'}: longest runway`);
    }
  }

  // Parallels: the one on the side of the route.
  let pick = group[0];
  if (group.length > 1) {
    if (toward) {
      const dist = (e: RunwayEnd): number => {
        const p = e.mid || e.threshold || airport;
        return p ? distanceNm(toward[0], toward[1], p[0], p[1]) : 0;
      };
      pick = [...group].sort((x, y) => dist(x) - dist(y))[0];
      const side = airport ? compass(trueCourse(airport[0], airport[1], toward[0], toward[1])) : '';
      reasons.push(`Parallel runways (${group.map((e) => e.ident).join(', ')}): ${pick.ident} is nearest the ${side} side, where you ${mode === 'arrival' ? 'come in from' : 'head out'}`);
    } else {
      pick = [...group].sort((x, y) => y.length - x.length)[0];
      reasons.push(`Parallel runways: ${pick.ident} is the longest`);
    }
  }

  // Every end, best first, for the "other runway" list.
  const options: RunwayOption[] = ends
    .map((e) => ({ ident: e.ident, hdg: e.hdg, length: e.length, ...windOn(e, wind), suggested: e.ident === pick.ident }))
    .sort((x, y) => Number(y.suggested) - Number(x.suggested) || (y.head ?? 0) - (x.head ?? 0) || y.length - x.length);

  return { ident: pick.ident, hdg: pick.hdg, threshold: pick.threshold, source, reasons, options, ...windOn(pick, wind) };
}

export function pickRunwaySafe(args: PickRunwayArgs): RunwayPick | null {
  try {
    return pickRunway(args);
  } catch (err) {
    console.error('[map] runway pick failed', err);
    return null;
  }
}
