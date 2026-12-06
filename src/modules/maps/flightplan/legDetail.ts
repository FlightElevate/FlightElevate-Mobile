// How each procedure leg is flown, kept with the route points so the briefing LEGS page can show
// what the cockpit FMS / G5000 shows: heading-to-altitude legs as "(1500)", vectors, holds, and the
// IAF / IF / FAF / MAP labels. Pure (no app imports) so it can be tested with node.
//
// A leg is the FAA CIFP row: [fix, lon, lat, pathTerm, altDesc, alt1, alt2, speedKt, magCourse,
// distOrTimeNm, turn, descCode, centerLon, centerLat, speedDesc] (see procedures.ts).

export type LegRow = readonly unknown[];

/** How the leg to a point is flown (ARINC 424 path terminator) and the point's role on an approach. */
export type LegInfo = {
  /** TF, CF, DF, IF, RF, AF, HM... */
  path: string;
  /** Charted magnetic course, degrees, or null. */
  course: number | null;
  turn: 'L' | 'R' | null;
  role: 'IAF' | 'IF' | 'FAF' | 'MAP' | null;
};

/** A leg that ends on an altitude, a heading or vectors, not on a fix: shown as its own LEGS row. */
export type PreLeg = {
  /** As the FMS writes it: "(1500)", "(VECTORS)", "(INTC)", "(DME)". */
  ident: string;
  path: string;
  /** Course or heading flown, magnetic. */
  course: number | null;
  /** True when it is a heading (V..) rather than a course. */
  heading: boolean;
  /** The altitude it ends at, ft, for "(1500)" legs. */
  altFt: number | null;
  turn: 'L' | 'R' | null;
};

/** A charted hold at a point. */
export type HoldInfo = {
  /** HA: to an altitude, HF: one circuit (course reversal), HM: until told (missed approach / arrival). */
  path: 'HA' | 'HF' | 'HM';
  /** Inbound course, magnetic. */
  course: number | null;
  turn: 'L' | 'R';
  /** Leg length, NM, when charted as a distance; null when timed. */
  legNm: number | null;
  altFt: number | null;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** "FL180" or 1500 -> feet. */
export function feetOf(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const fl = v.match(/^FL(\d{2,3})$/i);
    if (fl) return Number(fl[1]) * 100;
    const n = Number(v);
    return Number.isFinite(n) && v.trim() !== '' ? n : null;
  }
  return null;
}

const turnOf = (v: unknown): 'L' | 'R' | null => (v === 'L' ? 'L' : v === 'R' ? 'R' : null);

/** Waypoint description code, 4th character (ARINC 424 5.17): the point's role on an approach. */
export function roleOf(desc: unknown): LegInfo['role'] {
  const c = typeof desc === 'string' ? desc[3] : undefined;
  if (c === 'A' || c === 'C' || c === 'D') return 'IAF';
  if (c === 'B' || c === 'I') return 'IF';
  if (c === 'F') return 'FAF';
  if (c === 'M') return 'MAP';
  return null;
}

export const isHoldPath = (pt: unknown): pt is 'HA' | 'HF' | 'HM' => pt === 'HA' || pt === 'HF' || pt === 'HM';

export function legInfo(leg: LegRow): LegInfo {
  return { path: String(leg[3] || ''), course: num(leg[8]), turn: turnOf(leg[10]), role: roleOf(leg[11]) };
}

export function holdOf(leg: LegRow): HoldInfo | null {
  const pt = leg[3];
  if (!isHoldPath(pt)) return null;
  return { path: pt, course: num(leg[8]), turn: turnOf(leg[10]) ?? 'R', legNm: num(leg[9]), altFt: feetOf(leg[5]) };
}

/** A leg with no fix at its end -> its LEGS row; null for legs that end at a fix. */
export function preLegOf(leg: LegRow): PreLeg | null {
  if (leg[0] && leg[1] != null && leg[2] != null) return null;
  const path = String(leg[3] || '');
  const course = num(leg[8]);
  const altFt = feetOf(leg[5]);
  const heading = path.startsWith('V');
  const turn = turnOf(leg[10]);
  let ident: string;
  if (path.endsWith('A')) ident = altFt != null ? `(${Math.round(altFt)})` : '(ALT)'; // CA, FA, VA
  else if (path.endsWith('M')) ident = '(VECTORS)'; // VM, FM
  else if (path.endsWith('I')) ident = '(INTC)'; // CI, VI
  else if (path.endsWith('D')) ident = '(DME)'; // CD, FD, VD
  else if (path.endsWith('R')) ident = '(RADIAL)'; // CR, VR
  else ident = `(${path || 'LEG'})`;
  return { ident, path, course, heading, altFt, turn };
}

/** The procedure a route point came from, from its route word: "RW05.MAREO1.KLYNE" -> "MAREO1". */
export function procName(proc: string | undefined): string | null {
  if (!proc) return null;
  if (proc === '@APP') return 'APPR';
  const parts = proc.split('.');
  if (parts.length === 1) return parts[0];
  // RWY.SID.TRANS or TRANS.STAR.RWY: the procedure is the part that is not a runway or a transition fix.
  const named = parts.find((p) => /\d$/.test(p) && !/^RW\d/.test(p));
  return named || parts[1] || parts[0];
}
