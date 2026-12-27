// Route string -> waypoints, like an EFB route box: "KIND KMQJ V24 KCMH".
//
// Knows: airports (KIMM, IMM, 3I4), navaids (BVT), fixes (HOBBI), airways between two points
// (V97, J45, T270, Q100), DCT, points you tapped on the map (USR1), and coordinates
// (4012N08630W or 40.2/-86.5), and SIDs / STARs at the first / last airport (RW34R.CGULL1.TWF,
// BROPH.SPUUD4.RW10R, or just CGULL1) from the FAA procedure files (procedures.ts), once those are
// loaded for the two airports; until then they are marked "soon". The parser only reads data;
// it never touches the map or React, and parseRouteSafe never throws.
//
// Same ident in several places (fixes reuse names worldwide): the one closest to the previous
// point wins, unless even that one is a continent away from the route (plausible.ts): then it is
// reported, not added.
import { distanceNm } from '../aviation/navMath';
import type { IndexedAirport } from '../aviation/airportSearch';
import { isUnofficial } from '../aviation/worldNavaids';
import { countriesText } from '../countries';
import type { Waypoint } from './flightPlan';
import { plausible, tooFarNote } from './plausible';
import { proceduresNow, resolveProcedureToken, type AirportProcedures } from './procedures';

const AIRWAY_RE = /^(V|J|T|Q|A|B|G|R|L|M|N|W|Y|UL|UN|UM|UT)\d{1,4}[A-Z]?$/;
const PROC_RE = /\./; // RW34R.CGULL1.TWF, BROPH.SPUUD4.RW10R
const ICAO_COORD_RE = /^(\d{2})(\d{2})?([NS])(\d{3})(\d{2})?([EW])$/; // 4012N08630W, 40N086W
const DECIMAL_COORD_RE = /^(-?\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)$/; // 40.2/-86.5
const key3 = (lon: number, lat: number) => `${lon.toFixed(3)},${lat.toFixed(3)}`;

/** Navaids, fixes and airways in a form the parser can search (built by navData.ts). */
export type NavData = {
  byIdent: Map<string, Waypoint[]>;
  byPoint: Map<string, Waypoint>;
  /** Airway ident -> segments [start, end], each [lon, lat]. */
  airways: Map<string, [[number, number], [number, number]][]>;
  /** Navaids of countries this person doesn't have on. */
  hidden?: Map<string, { lon: number; lat: number; country: string }[]>;
};

export type TokenStatus = 'ok' | 'notfound' | 'soon' | 'warn' | 'airway-error';

export type RouteToken = {
  text: string;
  status: TokenStatus;
  note?: string;
  points: Waypoint[];
  airway?: boolean;
};

export type ParsedRoute = { tokens: RouteToken[]; waypoints: Waypoint[] };

export type ParseContext = {
  nav?: NavData | null;
  airports?: readonly IndexedAirport[] | null;
  /** [lon, lat] to pick among duplicate idents for the first point (map centre or GPS). */
  near?: readonly [number, number] | null;
  /** Points already in the plan with no database entry (taps on the map: USR1). */
  user?: readonly Waypoint[] | null;
  /** SIDs / STARs of the departure and destination; by default whatever is loaded for the first and last word. */
  procs?: { dep: AirportProcedures | null; arr: AirportProcedures | null; depRunway?: string | null; arrRunway?: string | null } | null;
};

type Place = { lon: number; lat: number };
const SAME_PLACE_NM = 20;

function closest<T extends { lon: number; lat: number }>(list: readonly T[] | undefined, from: { lon: number; lat: number } | null): T | null {
  if (!list?.length) return null;
  if (!from) return list[0];
  let best = list[0];
  let bestD = Infinity;
  for (const w of list) {
    const d = distanceNm(from.lon, from.lat, w.lon, w.lat);
    if (d < bestD) {
      best = w;
      bestD = d;
    }
  }
  return best;
}

const toWaypoint = (a: IndexedAirport): Waypoint => ({ type: 'airport', ident: a.ident, iata: a.iata, name: a.name, kind: a.kind, lon: a.lon, lat: a.lat, elevation: a.elevation });

// Airport lookups by code, built once per airport list (the list is about 70,000 rows).
type AirportMaps = { exact: Map<string, IndexedAirport[]>; alias: Map<string, IndexedAirport[]> };
const airportMapCache = new WeakMap<readonly IndexedAirport[], AirportMaps>();
function airportMaps(index: readonly IndexedAirport[]): AirportMaps {
  let m = airportMapCache.get(index);
  if (!m) {
    const exact = new Map<string, IndexedAirport[]>();
    const alias = new Map<string, IndexedAirport[]>();
    const add = (map: Map<string, IndexedAirport[]>, k: string, a: IndexedAirport) => {
      if (!k) return;
      const list = map.get(k);
      if (list) list.push(a);
      else map.set(k, [a]);
    };
    for (const a of index) {
      add(exact, a.id, a);
      // IATA code, or the ICAO code without its K (IMM for KIMM).
      add(alias, a.iataUp, a);
      if (a.id.length === 4 && a.id[0] === 'K') add(alias, a.id.slice(1), a);
    }
    m = { exact, alias };
    airportMapCache.set(index, m);
  }
  return m;
}

// Which place an ident means: a full airport code (KATL) first, then a navaid or fix (CTY is Cross
// City VOR, not KCTY), then an airport by its short code (IMM, MCO). Duplicates: the one nearest
// the point before.
// Unofficial navaids (outside the US) reuse hundreds of US codes: MCO and MIA are beacons abroad.
// One is only taken over an FAA point or an airport's short code when it is less of a detour.
function resolve(ident: string, ctx: ParseContext, near: Place | null, to: Place | null): Waypoint | null {
  const user = ctx.user?.find((w) => w.ident === ident);
  if (user) return user;
  const maps = ctx.airports ? airportMaps(ctx.airports) : null;
  const exact = maps?.exact.get(ident);
  if (exact?.length) return toWaypoint(closest(exact, near) as IndexedAirport);
  const navList = ctx.nav?.byIdent.get(ident);
  const alias = closest(maps?.alias.get(ident), near);
  const airport = alias ? toWaypoint(alias) : null;
  const known = closest(navList?.filter((w) => !isUnofficial(w.name)), near) ?? airport;
  const unofficial = closest(navList?.filter((w) => isUnofficial(w.name)), near);
  if (!known || !unofficial) return known ?? unofficial;
  if (!near) return known;
  const via = (w: Place) => distanceNm(near.lon, near.lat, w.lon, w.lat) + (to ? distanceNm(w.lon, w.lat, to.lon, to.lat) : 0);
  // An airport and the VOR on it: the VOR, as for US points.
  const slack = known.type === 'airport' ? SAME_PLACE_NM : 0;
  return via(unofficial) < via(known) + slack ? unofficial : known;
}

/**
 * Country of a switched-off navaid that `ident` most likely means, when all we found is nothing or an
 * airport by its short code that is clearly further out of the way.
 */
function switchedOff(ident: string, found: Waypoint | null, ctx: ParseContext, ends: { from: Place | null; to: Place | null; last: Place | null }): string | null {
  if (found && (found.type !== 'airport' || found.ident === ident)) return null;
  const { last, to } = ends;
  const h = closest(ctx.nav?.hidden?.get(ident), last);
  if (!h || !last || !plausible({ ...h, type: 'navaid', ident }, ends)) return null;
  const via = (w: Place) => distanceNm(last.lon, last.lat, w.lon, w.lat) + (to ? distanceNm(w.lon, w.lat, to.lon, to.lat) : 0);
  return !found || via(h) + 100 < via(found) ? h.country : null;
}

function coordinate(text: string): Waypoint | null {
  const icao = ICAO_COORD_RE.exec(text);
  if (icao) {
    const lat = (Number(icao[1]) + Number(icao[2] || 0) / 60) * (icao[3] === 'S' ? -1 : 1);
    const lon = (Number(icao[4]) + Number(icao[5] || 0) / 60) * (icao[6] === 'W' ? -1 : 1);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { type: 'user', ident: text, name: 'Coordinates', lon, lat };
  }
  const dec = DECIMAL_COORD_RE.exec(text);
  if (dec) {
    const lat = Number(dec[1]);
    const lon = Number(dec[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { type: 'user', ident: text, name: 'Coordinates', lon, lat };
  }
  return null;
}

// Points along an airway from `a` to `b` (both excluded), or null.
function alongAirway(nav: NavData, ident: string, a: { lon: number; lat: number }, b: { lon: number; lat: number }): Waypoint[] | null {
  const segs = nav.airways.get(ident);
  if (!segs) return null;
  type Node = { k: string; lon: number; lat: number; next: Set<string> };
  const nodes = new Map<string, Node>();
  const node = ([lon, lat]: [number, number]): Node => {
    const k = key3(lon, lat);
    let n = nodes.get(k);
    if (!n) {
      n = { k, lon, lat, next: new Set() };
      nodes.set(k, n);
    }
    return n;
  };
  for (const [s, e] of segs) {
    const n1 = node(s);
    const n2 = node(e);
    n1.next.add(n2.k);
    n2.next.add(n1.k);
  }
  const nearest = (p: { lon: number; lat: number }): Node | null => {
    let best: Node | null = null;
    let bestD = 2; // nm: the point must be on the airway
    for (const n of nodes.values()) {
      const d = distanceNm(p.lon, p.lat, n.lon, n.lat);
      if (d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };
  const start = nearest(a);
  const end = nearest(b);
  if (!start || !end) return null;
  // Breadth-first: airways are chains, so this is the airway order.
  const prev = new Map<string, string | null>([[start.k, null]]);
  const queue = [start.k];
  while (queue.length) {
    const k = queue.shift() as string;
    if (k === end.k) break;
    for (const n of (nodes.get(k) as Node).next) {
      if (!prev.has(n)) {
        prev.set(n, k);
        queue.push(n);
      }
    }
  }
  if (!prev.has(end.k)) return null;
  const path: Node[] = [];
  for (let k = prev.get(end.k) ?? null; k && k !== start.k; k = prev.get(k) ?? null) path.unshift(nodes.get(k) as Node);
  return path.map((n) => nav.byPoint.get(n.k) ?? { type: 'user' as const, ident: '', name: `${ident} point`, lon: n.lon, lat: n.lat });
}

/**
 * text -> { tokens: [{ text, status, note?, points }], waypoints }.
 * The first and last words are the departure and the destination; airways between two points are
 * expanded to the points along them.
 */
export function parseRoute(text: string, ctx: ParseContext = {}): ParsedRoute {
  const words = String(text || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  const tokens: RouteToken[] = words.map((w) => ({ text: w, status: 'ok', points: [] }));
  const procs = ctx.procs ?? (words.length ? { dep: proceduresNow(words[0]), arr: words.length > 1 ? proceduresNow(words[words.length - 1]) : null } : null);
  // Pass 1: fixed points, each chosen nearest the point before it.
  let last: Waypoint | { lon: number; lat: number } | null = ctx.near ? { lon: ctx.near[0], lat: ctx.near[1] } : null;
  // The ends of the route, to judge what lies between: the destination is known before its turn when
  // it is a full airport code.
  const airports = ctx.airports ? airportMaps(ctx.airports).exact : null;
  const to: Place | null = words.length > 1 ? (airports?.get(words[words.length - 1])?.[0] ?? null) : null;
  let from: Waypoint | null = null;
  let before: Waypoint | null = null;
  for (const t of tokens) {
    if (t.text === 'DCT') continue;
    before = tokens.slice(0, tokens.indexOf(t)).reverse().find((x) => x.points.length)?.points.at(-1) ?? null;
    from ??= before;
    const coord = coordinate(t.text);
    if (coord) {
      t.points = [coord];
      last = coord;
      continue;
    }
    const dotted = PROC_RE.test(t.text);
    if (dotted || procs?.dep?.sids?.[t.text] || procs?.arr?.stars?.[t.text]) {
      const p = procs ? resolveProcedureToken(t.text, procs) : null;
      if (p?.points.length) {
        t.points = p.points.map((w) => ({ ...w, proc: t.text }));
        if (p.note) {
          t.status = 'warn';
          t.note = p.note;
        }
        last = t.points[t.points.length - 1];
        continue;
      }
      if (dotted) {
        const haveData = Boolean(procs?.dep || procs?.arr);
        t.status = haveData ? 'notfound' : 'soon';
        t.note = haveData
          ? `Not a SID at ${words[0]} or a STAR at ${words[words.length - 1]}`
          : 'Loading SIDs and STARs (US airports only)';
        continue;
      }
    }
    if (AIRWAY_RE.test(t.text) && ctx.nav?.airways.has(t.text) && !ctx.user?.some((w) => w.ident === t.text)) {
      t.airway = true;
      continue;
    }
    const w: Waypoint | null = resolve(t.text, ctx, last, to);
    const off = before ? switchedOff(t.text, w, ctx, { from, to, last: before }) : null;
    if (off) {
      t.status = 'notfound';
      t.note = `${t.text} is a navaid in ${off}, and that map data is off`;
      continue;
    }
    if (!w) {
      t.status = 'notfound';
      t.note = AIRWAY_RE.test(t.text) && !ctx.nav ? 'Airways are still loading' : countriesText() ? `Not found. Your map data covers ${countriesText()}` : 'Not found';
      continue;
    }
    if (before && w.type !== 'user' && !plausible(w, { from, to, last: before }, t.text)) {
      t.status = 'notfound';
      t.note = tooFarNote(w, before);
      continue;
    }
    t.points = [w];
    last = w;
  }
  // Pass 2: airways between the points around them.
  tokens.forEach((t, i) => {
    if (!t.airway) return;
    const before = [...tokens.slice(0, i)].reverse().find((x) => x.points.length)?.points.at(-1) ?? null;
    const after = tokens.slice(i + 1).find((x) => x.points.length)?.points[0] ?? null;
    if (!before || !after) {
      t.status = 'airway-error';
      t.note = 'Airway needs a point before and after it';
      return;
    }
    const path = ctx.nav ? alongAirway(ctx.nav, t.text, before, after) : null;
    if (!path) {
      t.status = 'airway-error';
      t.note = `${before.ident || 'Point'} and ${after.ident || 'point'} are not both on ${t.text}`;
      return;
    }
    t.points = path.map((w) => ({ ...w, via: t.text }));
    // The point the airway ends at is flown on the airway too.
    const nextTok = tokens.slice(i + 1).find((x) => x.points.length);
    if (nextTok) nextTok.points = [{ ...nextTok.points[0], via: t.text }, ...nextTok.points.slice(1)];
  });
  // The same point twice in a row (the airway's end and the typed fix) is one point.
  const flat = tokens.flatMap((t) => t.points);
  const waypoints = flat.filter((w, i) => i === 0 || !(w.ident && w.ident === flat[i - 1].ident && distanceNm(w.lon, w.lat, flat[i - 1].lon, flat[i - 1].lat) < 0.5));
  return { tokens, waypoints };
}

export function parseRouteSafe(text: string, ctx?: ParseContext): ParsedRoute {
  try {
    return parseRoute(text, ctx);
  } catch (err) {
    console.error('[map] route parser failed', err);
    return { tokens: [{ text: String(text || ''), status: 'notfound', note: 'Could not read this route', points: [] }], waypoints: [] };
  }
}
