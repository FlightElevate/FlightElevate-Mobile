// SIDs, STARs and approaches for one airport, from the website's files built from the FAA CIFP
// (aviation/procedures/<2 letters>.json). Each file is saved on the phone the first time an
// airport in it is planned, so procedures work offline afterwards; refreshed after 7 days.
// Port of the website's procedures.js. US only (the FAA publishes these for US airports).
// Planning reference only.
//
// Leg: [fix, lon, lat, pathTerm, altDesc, alt1, alt2, speedKt, magCourse, dist, turn, desc, centerLon, centerLat]
import { Directory, File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import type { Waypoint } from './flightPlan';

export type Leg = [
  string | null,
  number | null,
  number | null,
  string | null,
  string | null,
  number | string | null,
  number | string | null,
  number | null,
  number | null,
  number | null,
  string | null,
  string | null,
  number | null,
  number | null,
];
type Transitions = Record<string, Leg[]>;
export type Procedure = { rnav?: boolean; transitions: Transitions };
export type Approach = { name: string; type: string; runway: string | null; transitions: Transitions; missedFrom?: number };
export type AirportProcedures = {
  ident: string;
  name?: string;
  lat?: number;
  lon?: number;
  elev?: number;
  /** Runway -> [lon, lat, threshold elevation]. */
  runways?: Record<string, [number, number, number | null]>;
  sids?: Record<string, Procedure>;
  stars?: Record<string, Procedure>;
  approaches?: Record<string, Approach>;
};
type Shard = Record<string, Omit<AirportProcedures, 'ident'>>;

const MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const dir = () => new Directory(Paths.document, 'aviation', 'procedures');
const shards = new Map<string, Promise<Shard>>();
const ready = new Map<string, Shard>();

async function fetchShard(key: string): Promise<Shard> {
  const file = new File(dir(), `${key}.json`);
  let saved: Shard | null = null;
  try {
    if (file.exists) {
      saved = JSON.parse(await file.text()) as Shard;
      const age = Date.now() - (file.modificationTime ?? 0);
      if (age < MAX_AGE_MS) return saved;
    }
  } catch {
    saved = null;
  }
  try {
    const res = await fetch(`${WEB_URL}/aviation/procedures/${key}.json`);
    if (!res.ok) return saved ?? {};
    const text = await res.text();
    const body = JSON.parse(text) as Shard;
    try {
      if (!dir().exists) dir().create({ intermediates: true });
      file.write(text);
    } catch {
      // Not saved: still usable now.
    }
    return body;
  } catch {
    return saved ?? {};
  }
}

function loadShard(key: string): Promise<Shard> {
  let p = shards.get(key);
  if (!p) {
    p = fetchShard(key).then((s) => {
      if (Object.keys(s).length) ready.set(key, s);
      else shards.delete(key); // try again later
      return s;
    });
    shards.set(key, p);
  }
  return p;
}

const keysFor = (ident: string): string[] => {
  const id = ident.toUpperCase();
  const keys = [id];
  if (id.length === 4 && id[0] === 'K') keys.push(id.slice(1));
  if (id.length === 3) keys.push(`K${id}`);
  return keys;
};

/** Procedures for an airport (KIND, IND, 3I4...), or null. */
export async function loadProcedures(ident: string | null | undefined): Promise<AirportProcedures | null> {
  const id = String(ident || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(id)) return null;
  for (const key of keysFor(id)) {
    const shard = await loadShard(key.slice(0, 2));
    if (shard[key]) return { ident: key, ...shard[key] };
  }
  return null;
}

/** Same, only if its file is already loaded (the route parser is synchronous). */
export function proceduresNow(ident: string | null | undefined): AirportProcedures | null {
  const id = String(ident || '').toUpperCase();
  if (!id) return null;
  for (const key of keysFor(id)) {
    const a = ready.get(key.slice(0, 2))?.[key];
    if (a) return { ident: key, ...a };
  }
  return null;
}

/** "RW05L" fits runway 05L; "RW05B" (both) fits 05L / 05R / 05C; "RW05" fits 05. */
export function runwayFits(transKey: string, runway: string | null | undefined): boolean {
  if (!runway || !/^RW/.test(transKey || '')) return false;
  const t = transKey.slice(2);
  const r = String(runway).replace(/^RW/, '');
  if (t === r) return true;
  return t.endsWith('B') && t.slice(0, -1) === r.replace(/[LRC]$/, '');
}

const kindOf = (key: string) => (/^RW/.test(key) ? 'runway' : key === '' || key === 'ALL' ? 'common' : 'enroute');

/** Altitude limit as charted: "+3000" at or above, "-5000" at or below, "3000" at, "5000-3000" between. */
export function constraintText(leg: Leg): string {
  const [, , , , desc, a1, a2, speed] = leg;
  const f = (a: number | string | null) => (typeof a === 'number' ? String(a) : (a ?? ''));
  let alt = '';
  if (a1 !== null && a1 !== undefined) {
    if (desc === '+') alt = `+${f(a1)}`;
    else if (desc === '-') alt = `-${f(a1)}`;
    else if (desc === 'B' && a2 !== null) alt = `${f(a1)}-${f(a2)}`;
    else if (desc === 'J' || desc === 'H' || desc === 'G' || desc === 'I') alt = `+${f(a1)}`;
    else alt = f(a1);
  }
  const spd = speed ? `${speed} kt` : '';
  return [alt, spd].filter(Boolean).join(' ');
}

/** A procedure point: a fix with its altitude / speed limit, and the arc for RF legs. */
export type ProcPoint = Waypoint & { limit?: string; arc?: { center: [number, number]; turn: 'L' | 'R' } | null };

/** Legs -> points: only legs that end at a known position, no repeats. */
export function legsToPoints(legs: readonly Leg[] | undefined, source: string): ProcPoint[] {
  const out: ProcPoint[] = [];
  for (const leg of legs || []) {
    const [fix, lon, lat, pt, , , , , , , turn, , cLon, cLat] = leg;
    if (!fix || lon === null || lat === null) continue;
    // Runway fixes carry the threshold elevation, not a limit to fly.
    const limit = /^RW\d/.test(fix) ? '' : constraintText(leg);
    const prev = out[out.length - 1];
    if (prev && prev.ident === fix) {
      if (limit && !prev.limit) prev.limit = limit;
      continue;
    }
    out.push({
      type: 'fix',
      ident: fix,
      name: source,
      lon,
      lat,
      limit,
      arc: pt === 'RF' && cLon !== null && cLat !== null ? { center: [cLon, cLat], turn: turn === 'L' ? 'L' : 'R' } : null,
    });
  }
  return out;
}

const join = (...lists: ProcPoint[][]): ProcPoint[] => {
  const out: ProcPoint[] = [];
  for (const p of lists.flat()) {
    const prev = out[out.length - 1];
    if (prev && prev.ident === p.ident) {
      if (p.limit && !prev.limit) prev.limit = p.limit;
      if (p.arc) prev.arc = p.arc;
      continue;
    }
    out.push({ ...p });
  }
  return out;
};

export type ProcOption = { id: string; rnav: boolean; runways: string[]; fitsRunway: boolean; transitions: string[] };

/** What can be picked for a SID or STAR: runway transitions that fit, and enroute transitions. */
export function procedureOptions(apt: AirportProcedures | null, kind: 'sid' | 'star', runway: string | null): ProcOption[] {
  const list = (kind === 'sid' ? apt?.sids : apt?.stars) || {};
  return Object.entries(list)
    .map(([id, p]) => {
      const keys = Object.keys(p.transitions);
      const runways = keys.filter((k) => kindOf(k) === 'runway');
      return {
        id,
        rnav: Boolean(p.rnav),
        runways: runways.map((k) => k.slice(2)),
        fitsRunway: !runway || !runways.length || runways.some((k) => runwayFits(k, runway)),
        transitions: keys.filter((k) => kindOf(k) === 'enroute'),
      };
    })
    .sort((a, b) => Number(b.fitsRunway) - Number(a.fitsRunway) || a.id.localeCompare(b.id));
}

function pickRunwayTrans(proc: Procedure, id: string, runway: string | null): { key: string | null; mismatch?: string } {
  const keys = Object.keys(proc.transitions).filter((k) => kindOf(k) === 'runway');
  if (!keys.length) return { key: null };
  const fit = keys.find((k) => runwayFits(k, runway));
  return fit ? { key: fit } : { key: null, mismatch: runway ? `${id} has no transition for runway ${runway}` : 'Pick a runway to join it' };
}

export type ProcRoute = { points: ProcPoint[]; note: string };

/** SID: runway transition -> common route -> enroute transition. */
export function sidPoints(apt: AirportProcedures | null, id: string, runway: string | null = null, transition: string | null = null): ProcRoute | null {
  const proc = apt?.sids?.[id];
  if (!proc) return null;
  const t = proc.transitions;
  const rw = pickRunwayTrans(proc, id, runway);
  const common = t[''] || t.ALL || [];
  const enroute = transition && t[transition] ? t[transition] : [];
  const note = [rw.mismatch, transition && !t[transition] ? `${id} has no ${transition} transition` : null].filter(Boolean).join('; ');
  // Start at the runway threshold so the line leaves from the runway (SIDs begin with heading legs).
  const rwyPos = runway ? apt?.runways?.[runway] : null;
  const start: ProcPoint[] = rwyPos ? [{ type: 'fix', ident: `RW${runway}`, name: id, lon: rwyPos[0], lat: rwyPos[1] }] : [];
  return { points: join(start, legsToPoints(rw.key ? t[rw.key] : [], id), legsToPoints(common, id), legsToPoints(enroute, id)), note };
}

/** STAR: enroute transition -> common route -> runway transition. */
export function starPoints(apt: AirportProcedures | null, id: string, runway: string | null = null, transition: string | null = null): ProcRoute | null {
  const proc = apt?.stars?.[id];
  if (!proc) return null;
  const t = proc.transitions;
  const rw = pickRunwayTrans(proc, id, runway);
  const common = t[''] || t.ALL || [];
  const enroute = transition && t[transition] ? t[transition] : [];
  const note = [rw.mismatch, transition && !t[transition] ? `${id} has no ${transition} transition` : null].filter(Boolean).join('; ');
  return { points: join(legsToPoints(enroute, id), legsToPoints(common, id), legsToPoints(rw.key ? t[rw.key] : [], id)), note };
}

export type ApproachOption = { id: string; name: string; type: string; runway: string | null; transitions: string[] };
const ORDER = ['ILS', 'GLS', 'LOC', 'RNAV (GPS)', 'RNAV (RNP)', 'GPS', 'VOR/DME', 'VOR', 'LDA', 'SDF', 'LOC/BC', 'NDB/DME', 'NDB'];

/** Approaches for a runway (circling ones too), best first: ILS, RNAV, then the rest. */
export function approachOptions(apt: AirportProcedures | null, runway: string | null): ApproachOption[] {
  return Object.entries(apt?.approaches || {})
    .map(([id, a]) => ({ id, name: a.name, type: a.type, runway: a.runway, transitions: Object.keys(a.transitions).filter((k) => k !== '') }))
    .filter((a) => !runway || !a.runway || a.runway === runway)
    .sort(
      (x, y) =>
        Number(!x.runway) - Number(!y.runway) ||
        (ORDER.indexOf(x.type) + 1 || 99) - (ORDER.indexOf(y.type) + 1 || 99) ||
        x.name.localeCompare(y.name),
    );
}

/**
 * Approach: transition (or vectors to final) -> final to the missed approach point. The missed
 * approach comes back separately so it is drawn dashed and not added to the distance.
 */
export function approachPoints(apt: AirportProcedures | null, id: string, transition: string | null = null): { name: string; runway: string | null; points: ProcPoint[]; missed: ProcPoint[] } | null {
  const a = apt?.approaches?.[id];
  if (!a) return null;
  const fin = a.transitions[''] || [];
  const cut = a.missedFrom ?? fin.length;
  const trans = transition && a.transitions[transition] ? a.transitions[transition] : [];
  return {
    name: a.name,
    runway: a.runway,
    points: join(legsToPoints(trans, id), legsToPoints(fin.slice(0, cut), id)),
    missed: legsToPoints(fin.slice(Math.max(0, cut - 1)), id),
  };
}

export type ResolvedProcedure = ProcRoute & { kind: 'sid' | 'star'; id: string; transition: string | null; runway: string | null };

/**
 * "RW34R.CGULL1.TWF", "CGULL1.TWF", "CGULL1", "BROPH.SPUUD4.RW10R", "SPUUD4": a SID at the
 * departure or a STAR at the destination. Null when it isn't one.
 */
export function resolveProcedureToken(
  text: string,
  { dep = null, arr = null, depRunway = null, arrRunway = null }: { dep?: AirportProcedures | null; arr?: AirportProcedures | null; depRunway?: string | null; arrRunway?: string | null } = {},
): ResolvedProcedure | null {
  const parts = String(text || '').toUpperCase().split('.').filter(Boolean);
  const rwPart = parts.find((p) => /^RW\d/.test(p));
  const runwayOf = (fallback: string | null) => (rwPart ? rwPart.slice(2) : fallback);
  for (const p of parts) {
    if (dep?.sids?.[p]) {
      const trans = parts.find((x) => x !== p && x !== rwPart) || null;
      const r = sidPoints(dep, p, runwayOf(depRunway), trans) as ProcRoute;
      return { kind: 'sid', id: p, transition: trans, runway: runwayOf(depRunway), ...r };
    }
  }
  for (const p of parts) {
    if (arr?.stars?.[p]) {
      const trans = parts.find((x) => x !== p && x !== rwPart) || null;
      const r = starPoints(arr, p, runwayOf(arrRunway), trans) as ProcRoute;
      return { kind: 'star', id: p, transition: trans, runway: runwayOf(arrRunway), ...r };
    }
  }
  return null;
}

/** Runway idents at an airport, in heading order (01, 01L ... 36R). */
export function runwaysOf(apt: AirportProcedures | null): string[] {
  return Object.keys(apt?.runways || {}).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
}

/** Points along an RF arc from `a` to `b` around `center`, turning L or R (flat-earth: arcs are a few nm). */
export function arcPoints(a: [number, number], b: [number, number], center: [number, number], turn: 'L' | 'R', steps = 16): [number, number][] {
  const k = Math.cos((center[1] * Math.PI) / 180);
  const ang = (p: [number, number]) => Math.atan2(p[1] - center[1], (p[0] - center[0]) * k);
  const r1 = Math.hypot((a[0] - center[0]) * k, a[1] - center[1]);
  const r2 = Math.hypot((b[0] - center[0]) * k, b[1] - center[1]);
  const a1 = ang(a);
  let a2 = ang(b);
  // Right turn = clockwise = angle decreasing.
  if (turn === 'R') {
    while (a2 > a1) a2 -= 2 * Math.PI;
  } else {
    while (a2 < a1) a2 += 2 * Math.PI;
  }
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const t = a1 + (a2 - a1) * f;
    const r = r1 + (r2 - r1) * f;
    out.push([center[0] + (Math.cos(t) * r) / k, center[1] + Math.sin(t) * r]);
  }
  return out;
}
